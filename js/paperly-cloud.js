// PaperLy — Google Sign in / Sign up + AUTOMATIC cloud backup + session history, plus an offline Guest mode.
// ES module, loaded AFTER the classic app scripts. Needs js/firebase-config.js and js/paperly-vault.js.
//
//  * Signed-in account: backup is always on (no off switch).
//      - API keys are END-TO-END ENCRYPTED with a 6-digit PIN (mandatory, set once per account). The PIN is asked on every
//        fresh sign-in; a device that is already signed in keeps a non-extractable key and never asks again.
//        On the device the keys are never plain text in localStorage either (see js/paperly-keyguard.js).
//      - History and preferences are stored as plain text. Access is limited to the owner by the Firestore rules.
//  * Guest: 100% offline. Firebase is never loaded, nothing is uploaded, API keys stay in this browser only.
//
// Backed up: API keys / model config (every model setting + the selected model), ALL Settings-panel switches
// (Use AI Vision, Keep figures as images, Show quotes, Auto-switch ...), preferences (theme, language, Instruction ...)
// AND the sessions you create.
// A saved session carries CONTENT only — no per-session theme / format copies — so a session opened from History
// always picks up the CURRENT settings and every app update, instead of the look it was saved with.
// Uploaded files bigger than 5 MB are not saved to the cloud.
//
// Model: ONE working session at a time (no tabs). Starting a new session or opening one from History
// archives the outgoing session to the cloud history first (see TAB_MANAGER.createTab).
const CFG = window.PAPERLY_FIREBASE_CONFIG || {};
const SDK_VER = window.PAPERLY_FIREBASE_SDK_VERSION || '10.14.1';
const V = window.PaperlyVault;
const $ = (s, r) => (r || document).querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isLocalHost = ['localhost', '127.0.0.1'].includes(location.hostname);
const configured = !!(CFG.apiKey && CFG.projectId && CFG.appId);

// ---------- what gets backed up ----------
const SECRET_KEYS = ['aiModelsConfig_v1', 'OCR_PREFERRED_MODEL_ID'];   // holds API keys
const PREF_KEYS = ['aiPdfStudio.visualFormat', 'aiPdfStudio.textFormat', 'aiPdfStudio.languageFormat', 'aiStudioCreationMode_v1',
  'atCommandRecents_v1', 'aipdf_slide_auto_background_mode', 'aipdf_slide_auto_background_enabled', 'paperly_theme',
  'paperly_instruction_v1',   // "Instruction" (how the AI should answer) — backed up with the other preferences
  'aiModelAutoSwitchEnabled_v1',   // Settings > Auto-switch on error (default ON) — plain pref, so it is backed up without the PIN
  'paperly_studio_settings_v1',   // Settings panel switches: Use AI Vision, Keep figures as images, Show quotes (see tab-manager.js)
  'studio_theme'];
const SYNC_KEYS = SECRET_KEYS.concat(PREF_KEYS);
const WIPE_KEYS = SYNC_KEYS.concat(['aiDocTabs_v1', 'aiDocProState_v22', 'aiModelDailyResetDate_v1', 'studio_theme', 'paperly_sync_state', 'paperly_local_owner', 'paperly_keys_enc', 'paperly_keys_on', 'paperly_pin_fail','paperly_skills_v1','paperly_instruction_v1','paperly_chat_history_v1','paperly_pdf_setup_v1']);
// Every per-model setting is backed up EXCEPT live, per-device runtime values (status text, failure counters ...).
// (Exclusion list instead of an allow-list, so any model setting / switch added in the future is backed up automatically.)
const MODEL_RUNTIME_RE = /^(status|statusMessage|fail|failure|failures|consecutive|error|lastError|last|usage|used|today|test)/i;
const modelStable = m => Object.keys(m || {}).reduce((o, f) => (m[f] !== undefined && !MODEL_RUNTIME_RE.test(f) && (o[f] = m[f]), o), {});
// Keys added to the backup after launch: an older cloud copy lacks them, so a download must NOT erase the local value.
const KEEP_IF_MISSING = ['paperly_studio_settings_v1', 'studio_theme', 'aiModelAutoSwitchEnabled_v1'];
const MAX_INDEX = 300, MAX_UPLOAD_CHARS = 8000000, PLAIN_CHUNK = 250000;
// An uploaded file bigger than this is NOT saved to the cloud (set to 0 to never save uploaded files at all).
const MAX_ATTACHED_FILE_BYTES = 5 * 1024 * 1024;

// ---------- state / helpers ----------
const G = { fb: null, auth: null, db: null, user: null, uid: null, started: false, verifying: false, session: null, meta: null,
  index: null, hashes: {}, chunkCount: {}, pre: null, preAt: 0, timer: null, running: false, status: 'off', lastAt: 0, err: '', engineOn: false };
const lsGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
const lsDel = k => { try { localStorage.removeItem(k); } catch (_) {} };
const isGuest = () => lsGet('paperly_mode') === 'guest';
const toast = m => { try { (window.displayToastNotification || console.log)(m); } catch (_) {} };
const readSync = () => { try { return JSON.parse(lsGet('paperly_sync_state') || '{}'); } catch (_) { return {}; } };
const writeSync = o => lsSet('paperly_sync_state', JSON.stringify(o));
// Every cloud call gets a timeout, so a bad network / missing database can never hang the UI forever.
const T = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), ms || 15000))]);
function explain(e) {
  const c = String((e && e.code) || '').replace(/^(firestore|auth)\//, ''), m = String((e && e.message) || e || '');
  if (c === 'permission-denied') return 'Firestore-এ অনুমতি পাওয়া যায়নি। Firebase Console → Firestore Database → Rules-এ গিয়ে firestore.rules বসিয়ে Publish করো।';
  if (c === 'not-found' || /does not exist/i.test(m)) return 'Firestore database এখনো তৈরি করা হয়নি। Firebase Console → Firestore Database → Create database-এ যাও।';
  if (c === 'unavailable' || c === 'timeout' || /offline|didn't respond|timeout/i.test(m)) return 'ক্লাউড database-এ পৌঁছানো যাচ্ছে না। তোমার internet দেখো — আর নিশ্চিত হও Firestore database তৈরি আছে (Firebase Console → Firestore Database → Create database) এবং rules publish করা হয়েছে।';
  if (c === 'network-request-failed') return 'Network-এ সমস্যা। তোমার internet সংযোগ দেখো।';
  return 'ক্লাউডে সমস্যা: ' + (c || m);
}

// ---------- CSS: modal + history drawer (gate CSS is inline in index.html) ----------
(function injectCss() {
  const st = document.createElement('style');
  st.textContent = `
#paperly-modal{position:fixed;inset:0;z-index:2147481500;display:none;align-items:center;justify-content:center;padding:14px;background:rgba(15,23,42,.55);backdrop-filter:blur(6px)}
#paperly-modal.show{display:flex}
#paperly-modal .pm-card{width:100%;max-width:460px;max-height:86vh;display:flex;flex-direction:column;background:#fff;color:#0f172a;border-radius:20px;box-shadow:0 24px 70px rgba(0,0,0,.35);overflow:hidden}
html.dark #paperly-modal .pm-card{background:#111827;color:#f1f5f9}
#paperly-modal .pm-head{display:flex;align-items:center;gap:8px;padding:16px 18px;border-bottom:1px solid rgba(148,163,184,.25)}
#paperly-modal .pm-head h3{margin:0;font-size:17px;flex:1}
#paperly-modal .pm-x{border:0;background:transparent;color:inherit;font-size:22px;cursor:pointer;line-height:1}
#paperly-modal .pm-body{padding:14px 18px 18px;overflow:auto;font-size:14px;line-height:1.6}
#paperly-modal .pm-actions{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px}
#paperly-modal .pm-b{border:0;border-radius:11px;padding:9px 13px;font:600 13.5px Inter,Arial,sans-serif;cursor:pointer;background:rgba(148,163,184,.2);color:inherit}
#paperly-modal .pm-b.pri{background:#1d4ed8;color:#fff}
#paperly-modal .pm-b.danger{background:rgba(239,68,68,.14);color:#ef4444}
#paperly-drawer{position:fixed;inset:0;z-index:2147481200;display:none;--pd-bg:#fff;--pd-ink:#0f172a;--pd-muted:#64748b;--pd-line:#e2e8f0;--pd-soft:#f8fafc;--pd-brand:#1d4ed8;--pd-brand-soft:#eff6ff;--pd-danger:#dc2626}
html.dark #paperly-drawer{--pd-bg:#111827;--pd-ink:#f1f5f9;--pd-muted:#94a3b8;--pd-line:#263145;--pd-soft:#16202f;--pd-brand-soft:rgba(59,110,246,.16)}
#paperly-drawer.show{display:block}
#paperly-drawer .pd-scrim{position:absolute;inset:0;background:rgba(15,23,42,.45);animation:pdfade .2s}
#paperly-drawer .pd-panel{position:absolute;left:0;top:0;bottom:0;width:min(372px,94vw);box-sizing:border-box;display:flex;flex-direction:column;gap:14px;background:var(--pd-bg);color:var(--pd-ink);border-right:1px solid var(--pd-line);
 box-shadow:12px 0 44px rgba(15,23,42,.18);padding:calc(18px + env(safe-area-inset-top,0px)) 16px calc(14px + env(safe-area-inset-bottom,0px));animation:pdslide .22s ease;font-family:Inter,"Hind Siliguri",system-ui,Arial,sans-serif}
#paperly-drawer button{font-family:inherit}
#paperly-drawer .pd-ic{width:19px;height:19px;flex:none;display:block}
#paperly-drawer .pd-head{display:flex;align-items:center;gap:12px;padding-bottom:14px;border-bottom:1px solid var(--pd-line)}
#paperly-drawer .pd-av{width:46px;height:46px;border-radius:50%;overflow:hidden;background:var(--pd-brand);color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700;flex:none}
#paperly-drawer .pd-av img{width:100%;height:100%;object-fit:cover}
#paperly-drawer .pd-av .pd-ic{width:24px;height:24px}
#paperly-drawer .pd-who{flex:1;min-width:0}
#paperly-drawer .pd-who b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:16px;font-weight:700;line-height:1.35}
#paperly-drawer .pd-who small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;color:var(--pd-muted);line-height:1.4}
#paperly-drawer .pd-x{width:34px;height:34px;flex:none;display:flex;align-items:center;justify-content:center;border:1px solid var(--pd-line);border-radius:10px;background:transparent;color:var(--pd-muted);cursor:pointer}
#paperly-drawer .pd-x:hover{color:var(--pd-ink);background:var(--pd-soft)}
#paperly-drawer .pd-x .pd-ic{width:16px;height:16px}
#paperly-drawer .pd-new{width:100%;min-height:48px;display:flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:13px;background:var(--pd-brand);color:#fff;font-size:15px;font-weight:700;cursor:pointer;box-shadow:0 6px 16px rgba(29,78,216,.22)}
#paperly-drawer .pd-new:hover{background:#1e40af}
#paperly-drawer .pd-new:active{transform:scale(.99)}
#paperly-drawer .pd-card{border:1px solid var(--pd-line);border-radius:16px;background:var(--pd-bg);overflow:hidden;flex:none}
#paperly-drawer .pd-item{width:100%;box-sizing:border-box;display:flex;align-items:center;gap:12px;padding:12px 14px;background:transparent;border:0;color:inherit;text-align:left}
#paperly-drawer .pd-item + .pd-item{border-top:1px solid var(--pd-line)}
#paperly-drawer button.pd-item{cursor:pointer}
#paperly-drawer button.pd-item:hover{background:var(--pd-soft)}
#paperly-drawer .pd-tile{width:36px;height:36px;flex:none;display:flex;align-items:center;justify-content:center;border-radius:11px;background:var(--pd-brand-soft);color:var(--pd-brand)}
#paperly-drawer .pd-tile.grey{background:var(--pd-soft);color:var(--pd-muted)}
#paperly-drawer .pd-it{flex:1;min-width:0}
#paperly-drawer .pd-it b{display:block;font-size:14px;font-weight:650;line-height:1.4}
#paperly-drawer .pd-it small{display:block;font-size:12px;color:var(--pd-muted);line-height:1.45;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#paperly-drawer #pd-stat{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;}
#paperly-drawer .pd-search-clear{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:44px;height:44px;border:0;background:transparent;color:var(--pd-muted);cursor:pointer;font-size:18px;display:none;align-items:center;justify-content:center;}
#paperly-drawer .pd-search-wrap.has-q .pd-search-clear{display:flex;}
#paperly-drawer .pd-search{padding-right:48px;}
#paperly-drawer .pd-row.loading{opacity:.65;pointer-events:none;}
#paperly-drawer .pd-inst small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal}
#paperly-drawer .pd-chev{color:var(--pd-muted);flex:none;display:flex}
#paperly-drawer .pd-chev .pd-ic{width:16px;height:16px}
#paperly-drawer .pd-pill{flex:none;display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--pd-brand-soft);color:var(--pd-brand);font-size:12px;font-weight:700}
#paperly-drawer .pd-pill i{width:7px;height:7px;border-radius:50%;background:currentColor}
#paperly-drawer .pd-pill.busy i{animation:pdPulse 1.1s ease-in-out infinite}
#paperly-drawer .pd-pill.err{background:rgba(220,38,38,.1);color:var(--pd-danger)}
#paperly-drawer .pd-pill.off{background:var(--pd-soft);color:var(--pd-muted)}
@keyframes pdPulse{50%{opacity:.3}}
#paperly-drawer .pd-hist-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:2px 2px -4px}
#paperly-drawer .pd-hist-head b{font-size:13px;font-weight:700}
#paperly-drawer .pd-hist-head small{font-size:12px;color:var(--pd-muted)}
#paperly-drawer .pd-search-wrap{position:relative;flex:none}
#paperly-drawer .pd-search-wrap .pd-ic{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:17px;height:17px;color:var(--pd-muted);pointer-events:none}
#paperly-drawer .pd-search{width:100%;box-sizing:border-box;padding:11px 12px 11px 38px;border-radius:12px;border:1px solid var(--pd-line);background:var(--pd-soft);color:inherit;font:500 14px Inter,"Hind Siliguri",Arial,sans-serif;outline:none}
#paperly-drawer .pd-search:focus{border-color:var(--pd-brand);background:var(--pd-bg);box-shadow:0 0 0 3px rgba(29,78,216,.14)}
#paperly-drawer .pd-list{flex:1;min-height:0;overflow:auto;margin:0 -4px;padding:2px 4px 6px;scrollbar-width:thin}
#paperly-drawer .pd-day{font-size:12px;font-weight:700;color:var(--pd-muted);margin:14px 4px 7px}
#paperly-drawer .pd-day:first-child{margin-top:2px}
#paperly-drawer .pd-row{display:flex;align-items:center;gap:11px;padding:10px 8px 10px 10px;border:1px solid transparent;border-radius:14px;cursor:pointer;margin-bottom:4px}
#paperly-drawer .pd-row:hover{background:var(--pd-soft);border-color:var(--pd-line)}
#paperly-drawer .pd-row:focus-visible{outline:2px solid var(--pd-brand);outline-offset:1px}
#paperly-drawer .pd-row.cur{background:var(--pd-brand-soft);border-color:rgba(29,78,216,.25)}
#paperly-drawer .pd-t{flex:1;min-width:0}
#paperly-drawer .pd-t b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;font-weight:650;line-height:1.4}
#paperly-drawer .pd-t small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--pd-muted);line-height:1.45}
#paperly-drawer .pd-cur{flex:none;padding:3px 8px;border-radius:999px;background:var(--pd-brand);color:#fff;font-size:11px;font-weight:700}
#paperly-drawer .pd-del{width:32px;height:32px;flex:none;display:flex;align-items:center;justify-content:center;border:0;border-radius:9px;background:transparent;color:var(--pd-muted);cursor:pointer}
#paperly-drawer .pd-del .pd-ic{width:16px;height:16px}
#paperly-drawer .pd-del:hover{background:rgba(220,38,38,.1);color:var(--pd-danger)}
#paperly-drawer .pd-empty{padding:28px 16px;text-align:center;color:var(--pd-muted);font-size:13.5px;line-height:1.65;border:1px dashed var(--pd-line);border-radius:14px}
#paperly-drawer .pd-foot{flex:none;border-top:1px solid var(--pd-line);padding-top:10px}
#paperly-drawer .pd-out{width:100%;min-height:42px;display:flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:12px;background:transparent;color:var(--pd-danger);font-size:14px;font-weight:650;cursor:pointer}
#paperly-drawer .pd-out:hover{background:rgba(220,38,38,.07)}
#paperly-drawer .pd-login{width:100%;min-height:46px;border:1.5px solid var(--pd-brand);border-radius:13px;background:transparent;color:var(--pd-brand);font-size:14.5px;font-weight:700;cursor:pointer}
#paperly-drawer .pd-login:hover{background:var(--pd-brand-soft)}
@media (prefers-reduced-motion:reduce){#paperly-drawer .pd-panel,#paperly-drawer .pd-scrim{animation:none}}
#paperly-gate .pg-or{display:flex;align-items:center;gap:10px;margin:14px 0 10px;font-size:12px;opacity:.55}
#paperly-gate .pg-or::before,#paperly-gate .pg-or::after{content:"";flex:1;height:1px;background:rgba(148,163,184,.5)}
#paperly-gate .pg-guest{background:rgba(148,163,184,.18);color:inherit}
#paperly-gate .pg-note{margin:8px 2px 0;font-size:12px;line-height:1.5;color:#64748b}
html.dark #paperly-gate .pg-note{color:#94a3b8}
@keyframes pdslide{from{transform:translateX(-100%)}to{transform:none}}@keyframes pdfade{from{opacity:0}to{opacity:1}}`;
  document.head.appendChild(st);
})();

// ---------- gate UI ----------
const gate = $('#paperly-gate'), gbody = $('#pg-body');
const APP_IDS = ['topbar', 'mobile-nav-bar', 'main-container'];
let waitTimer = null;
function inertApp(on) { APP_IDS.forEach(id => { const el = document.getElementById(id); if (el) on ? el.setAttribute('inert', '') : el.removeAttribute('inert'); }); }
function view(html) { if (!gate) return; clearTimeout(waitTimer); gbody.innerHTML = html; gate.hidden = false; gate.classList.add('pg-on'); inertApp(true); }
function closeGate() { if (!gate) return; clearTimeout(waitTimer); gate.classList.remove('pg-on'); gate.hidden = true; inertApp(false); }
function wait(msg, escape) {
  view(`<div class="pg-spin"></div><p class="pg-muted">${esc(msg)}</p>`);
  if (escape) waitTimer = setTimeout(() => {
    if (!gbody.querySelector('.pg-spin')) return;
    const b = document.createElement('button'); b.className = 'pg-link'; b.textContent = escape.label; b.onclick = escape.fn; gbody.appendChild(b);
  }, 12000);
}
const setErr = m => { const e = $('#pg-err'); if (e) e.textContent = m || ''; };
const GOOGLE_SVG = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.2 5.5-4.7 7.2l7.3 5.7c4.3-4 6.7-9.9 6.7-17.4z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.9-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.3-5.7c-2 1.4-4.9 2.3-8.6 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';

// Separate Sign in / Sign up (both use Google; "Sign in" refuses to silently create an account) + Guest mode.
function showAuth(mode, err) {
  mode = mode === 'signup' ? 'signup' : 'signin';
  const webview = /FBAN|FBAV|Instagram|Line\/|MicroMessenger|; wv\)/i.test(navigator.userAgent);
  view(`<div class="pg-tabs" role="tablist"><button role="tab" data-m="signin" class="${mode === 'signin' ? 'on' : ''}">লগইন</button><button role="tab" data-m="signup" class="${mode === 'signup' ? 'on' : ''}">নতুন অ্যাকাউন্ট</button></div>
    ${mode === 'signin'
      ? '<h2>আবার স্বাগতম</h2><p class="pg-muted">আগে যে Google account ব্যবহার করেছিলে সেটা দিয়ে লগইন করো। তোমার API key আর ইতিহাস নিজে থেকেই ফিরে আসবে।</p>'
      : '<h2>তোমার অ্যাকাউন্ট খোলো</h2><p class="pg-muted">Google account দিয়ে অ্যাকাউন্ট খোলো — password লাগবে না, সেটআপও লাগবে না।</p><ul class="pg-list"><li>নিজে থেকেই ব্যাকআপ — সবসময় চালু</li><li>API key আর সেটিংসও ব্যাকআপ হয়</li><li>প্রতিটা সেশন তোমার ইতিহাসে থাকে</li><li>যেকোনো device-এ ফিরিয়ে আনো</li></ul>'}
    ${webview ? '<p class="pg-warn">অন্য app-এর ভেতরের browser-এ Google লগইন আটকে দেয়। এই page-টা Chrome বা Safari-তে খোলো।</p>' : ''}
    <button class="pg-btn pg-google" id="pg-go">${GOOGLE_SVG}<span>${mode === 'signin' ? 'Google দিয়ে লগইন করো' : 'Google দিয়ে অ্যাকাউন্ট খোলো'}</span></button>
    <div id="pg-err" class="pg-err" role="alert">${esc(err || '')}</div>
    <button class="pg-link" data-m="${mode === 'signin' ? 'signup' : 'signin'}">${mode === 'signin' ? "নতুন এসেছো? অ্যাকাউন্ট খোলো" : 'আগেই অ্যাকাউন্ট আছে? লগইন করো'}</button>
    <div class="pg-or"><span>অথবা</span></div>
    <button class="pg-btn pg-guest" id="pg-guest">👤 অতিথি হিসেবে চালাও</button>
    <p class="pg-note">অতিথি মোড পুরোপুরি offline: কোনো অ্যাকাউন্ট নেই, ব্যাকআপ নেই, আমাদের server-এ কিছুই পাঠানো হয় না। তোমার API key আর সেশন শুধু এই device-এই থাকে।</p>`);
  gbody.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => showAuth(b.dataset.m); });
  $('#pg-go').onclick = () => signIn(mode);
  $('#pg-guest').onclick = startGuest;
}
function showUnconfigured() {
  view(`<h2>সেটআপ দরকার</h2><p class="pg-muted">Firebase এখনো সেটআপ করা হয়নি। তোমার Firebase web config <code>js/firebase-config.js</code>-এ বসিয়ে reload করো — অথবা অতিথি হিসেবে offline-এ app-টা ব্যবহার করো।</p>
    <button class="pg-btn pg-guest" id="pg-guest">👤 অতিথি হিসেবে চালাও</button>
    ${isLocalHost ? '<button class="pg-link" id="pg-dev">সেটআপ মোডে চালাও (লগইন ছাড়া)</button>' : ''}`);
  $('#pg-guest').onclick = startGuest;
  const d = $('#pg-dev'); if (d) d.onclick = closeGate;
}
// offerGuest = also show "Continue as Guest" (used when the cloud can't be reached at all).
function showError(title, msg, retry, skip, offerGuest) {
  view(`<h2>${esc(title)}</h2><p class="pg-muted">${esc(msg)}</p><button class="pg-btn" id="pg-retry">আবার চেষ্টা করো</button>
    ${skip ? '<button class="pg-link" id="pg-skip">চালিয়ে যাও — পেছনে ব্যাকআপ আবার চেষ্টা করতে থাকবে</button>' : ''}
    ${offerGuest ? '<button class="pg-link" id="pg-guest">অতিথি হিসেবে offline-এ চালাও</button>' : ''}`);
  $('#pg-retry').onclick = retry;
  const s = $('#pg-skip'); if (s) s.onclick = skip;
  const g = $('#pg-guest'); if (g) g.onclick = startGuest;
}

// ---------- Guest mode: 100% offline, Firebase is never loaded, nothing is ever uploaded ----------
function startGuest() {
  if (lsGet('paperly_local_owner') && !confirm('এই device-এ এখনো লগইন করা অ্যাকাউন্টের data আছে। অতিথি মোডে সেটা শুধু এই device-এই থাকবে, কখনো sync হবে না। চালিয়ে যাবে?')) return;
  lsSet('paperly_mode', 'guest');
  enterGuest();
}
function enterGuest() {
  G.guest = true; G.user = null; G.uid = null; G.ready = false;
  window.__paperlyGuest = true;
  document.documentElement.classList.add('paperly-guest');
  closeGate(); mountAvatar(); setStatus('guest');
}
function leaveGuest() {
  if (!confirm('অতিথি মোড ছেড়ে Google দিয়ে লগইন করবে? তোমার API key আর এখনকার কাজ এই device-এই থাকবে, লগইন করার পর তোমার অ্যাকাউন্টে ব্যাকআপ হয়ে যাবে।')) return;
  lsDel('paperly_mode'); location.reload();
}

// ---------- Firebase loading + auth ----------
async function loadFirebase() {
  ['https://www.gstatic.com', 'https://firestore.googleapis.com', 'https://identitytoolkit.googleapis.com'].forEach(h => { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = h; l.crossOrigin = ''; document.head.appendChild(l); });
  const base = `https://www.gstatic.com/firebasejs/${SDK_VER}/`;
  const [app, auth, fs] = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
  const fbApp = app.initializeApp(CFG);
  G.fb = { app, auth, fs };
  try {   // persistence fallbacks: some mobile browsers block IndexedDB or localStorage, and a plain getAuth() then loses the login
    G.auth = auth.initializeAuth(fbApp, { persistence: [auth.indexedDBLocalPersistence, auth.browserLocalPersistence, auth.browserSessionPersistence], popupRedirectResolver: auth.browserPopupRedirectResolver });
  } catch (_) { G.auth = auth.getAuth(fbApp); }
  // Auto-detect long-polling: makes Firestore work on networks/ISPs that break WebChannel streaming.
  try { G.db = fs.initializeFirestore(fbApp, { experimentalAutoDetectLongPolling: true }); } catch (_) { G.db = fs.getFirestore(fbApp); }
}
// Optional, most reliable on GitHub Pages / phones: Google's own sign-in popup hands the token straight to this page
// (no firebaseapp.com iframe, so browsers can't block it). Enabled when window.PAPERLY_GOOGLE_CLIENT_ID is set.
const gisReady = () => !!(window.PAPERLY_GOOGLE_CLIENT_ID && window.google && window.google.accounts && window.google.accounts.oauth2);
function preloadGis() {
  if (!window.PAPERLY_GOOGLE_CLIENT_ID || document.getElementById('gsi-client')) return;
  const sc = document.createElement('script'); sc.id = 'gsi-client'; sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; document.head.appendChild(sc);
}
function gisToken() {                                         // must be called synchronously from the tap (popup rule)
  return new Promise((resolve, reject) => {
    const c = window.google.accounts.oauth2.initTokenClient({ client_id: window.PAPERLY_GOOGLE_CLIENT_ID, scope: 'openid email profile',
      callback: r => (r && r.access_token ? resolve(r.access_token) : reject({ code: 'gis/' + ((r && r.error) || 'failed') })),
      error_callback: e => reject({ code: 'gis/' + ((e && e.type) || 'error') }) });
    c.requestAccessToken({ prompt: 'select_account' });
  });
}
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
async function signIn(mode) {
  const { auth } = G.fb;
  const provider = new auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  G.verifying = true;                                       // ignore auth-state events until we've checked sign-in vs sign-up
  try { sessionStorage.setItem('paperly_auth_intent', mode); } catch (_) {}
  wait('Google লগইনের জন্য অপেক্ষা করছি…', { label: 'বেশি সময় লাগছে? ফিরে যাও', fn: () => { G.verifying = false; showAuth(mode); } });
  let result;
  try {
    if (gisReady()) {
      const tok = await gisToken();
      result = await auth.signInWithCredential(G.auth, auth.GoogleAuthProvider.credential(null, tok));
    } else result = await auth.signInWithPopup(G.auth, provider);
  } catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e && e.code)) {
      try { lsSet('paperly_redirect_pending', '1'); await auth.signInWithRedirect(G.auth, provider); return; } catch (e2) { e = e2; lsDel('paperly_redirect_pending'); }
    }
    G.verifying = false;
    if (e && (e.code === 'auth/cancelled-popup-request' || e.code === 'gis/popup_closed')) return showAuth(mode);
    if (e && e.code === 'gis/popup_failed_to_open') return showAuth(mode, 'তোমার browser Google-এর window-টা আটকে দিয়েছে। এই site-এর জন্য pop-up-এর অনুমতি দিয়ে আবার চেষ্টা করো।');
    if (e && e.code === 'auth/invalid-credential') return showAuth(mode, 'Google লগইন গ্রহণ করা হয়নি। দেখো firebase-config.js-এর Web client ID-টা Firebase → Authentication → Google-এ দেখানো ID-টাই কিনা।');
    if (e && /^gis\//.test(e.code || '')) return showAuth(mode, 'Google লগইন হয়নি (' + e.code.slice(4) + ')। Web client ID আর তার authorized JavaScript origin-গুলো দেখো।');
    if (e && e.code === 'auth/popup-closed-by-user') return showAuth(mode, 'লগইন শেষ হওয়ার আগেই Google-এর window বন্ধ হয়ে গেছে। তুমি যদি account বেছে নিয়েই থাকো, তাহলে তোমার browser ফেরত আসাটা আটকে দিয়েছে — app-টা Chrome/Safari-তে খোলো (অন্য app-এর ভেতরের browser-এ না) আর আবার চেষ্টা করো।');
    const map = { 'auth/unauthorized-domain': 'এই domain-টা Firebase → Authentication → Settings → Authorized domains-এ নেই।',
      'auth/network-request-failed': 'Network-এ সমস্যা। তোমার internet সংযোগ দেখো।',
      'auth/web-storage-unsupported': 'এই browser storage আটকে দিচ্ছে, কিন্তু লগইনের জন্য সেটা দরকার। private/incognito মোড বন্ধ করো অথবা site data-র অনুমতি দাও, তারপর আবার চেষ্টা করো।',
      'auth/missing-initial-state': 'তোমার browser লগইনের ফেরত আসাটা আটকে দিয়েছে। app-টা Chrome/Safari-তে খোলো (অন্য app-এর ভেতরের browser বা home-screen app-এ না) আর আবার চেষ্টা করো।',
      'auth/operation-not-allowed': 'Firebase → Authentication → Sign-in method-এ Google provider-টা চালু করো।' };
    return showAuth(mode, map[e && e.code] || ('লগইন হয়নি (' + ((e && e.code) || (e && e.message)) + ')।'));
  }
  await finishAuth(result, mode);
}
async function finishAuth(result, mode) {
  const { auth } = G.fb, user = result.user, info = auth.getAdditionalUserInfo(result), isNew = !!(info && info.isNewUser);
  try { sessionStorage.removeItem('paperly_auth_intent'); } catch (_) {}
  const mail = user.email || 'এই Google account';
  if (mode === 'signin' && isNew) {                          // Google just created an account the person never signed up for → undo it
    G.holdAuthUi = Date.now() + 2500;                        // keep the sign-out event below from redrawing the panel over our message
    try { await auth.deleteUser(user); } catch (_) { try { await auth.signOut(G.auth); } catch (__) {} }
    G.verifying = false;
    return showAuth('signup', `${mail}-এর জন্য কোনো Paperly অ্যাকাউন্ট পাওয়া যায়নি। আগে অ্যাকাউন্ট খোলো।`);
  }
  if (mode === 'signup' && !isNew) {                         // already registered → ask them to use Sign in instead
    G.holdAuthUi = Date.now() + 2500;
    try { await auth.signOut(G.auth); } catch (_) {}
    G.verifying = false;
    return showAuth('signin', `${mail}-এর আগেই Paperly অ্যাকাউন্ট আছে। লগইন করো।`);
  }
  G.verifying = false;
  await V.clearCache(); clearRuntimeKeys();                  // a fresh sign-in always asks for the PIN, even on a device used before
  afterLogin(user);
}

// ---------- firestore refs ----------
// v2 = automatic backup (no passphrase). "old" = the previous passphrase vault, only ever READ, to migrate it once.
const R = {
  d: (...p) => G.fb.fs.doc(G.db, 'users', G.uid, ...p),
  vault: () => R.d('vault3', 'meta'), secrets2: () => R.d('sync', 'secrets2'), secrets: () => R.d('sync', 'secrets3'), prefs: () => R.d('sync', 'prefs2'), index: () => R.d('sync', 'index2'),
  hist: id => R.d('h2', id), chunk: (id, i) => R.d('h2', id + '_c' + i),
  old: {
    meta: () => R.d('vault', 'meta'), secrets: () => R.d('sync', 'secrets'), prefs: () => R.d('sync', 'prefs'), index: () => R.d('sync', 'index'),
    hist: id => R.d('hist', id), chunk: (id, i) => R.d('hist', id + '_c' + i)
  }
};
async function getData(ref) { const s = await T(G.fb.fs.getDoc(ref), 15000); return s.exists() ? s.data() : null; }
const setData = (ref, data) => T(G.fb.fs.setDoc(ref, data), 15000);
const patchSync = o => writeSync(Object.assign(readSync(), o));
// Start every cloud read we know we will need AT THE SAME TIME as soon as the person is signed in, so the restore
// waits for ONE round-trip instead of four in a row (old-vault check, API keys, settings, history list).
function prefetchCloud() {
  const grab = f => { const p = f(); p.catch(() => {}); return p; };
  G.preAt = Date.now();
  G.pre = { meta: grab(() => getData(R.old.meta())), vault: grab(() => getData(R.vault())), secrets: grab(() => getData(R.secrets())), sec2: grab(() => getData(R.secrets2())), prefs: grab(() => getData(R.prefs())), index: grab(() => loadIndex()) };
}
async function takePre(key, fetcher) {
  const p = G.pre && G.pre[key]; if (G.pre) delete G.pre[key];
  if (p && Date.now() - G.preAt < 60000) { try { return await p; } catch (_) {} }
  return fetcher();
}

// ---------- one-time upgrade of an OLD passphrase-protected backup ----------
// New accounts never see any of this. It only runs for accounts that created the old vault.
const LEGACY_MSG = 'তোমার অ্যাকাউন্টে passphrase দিয়ে সুরক্ষিত একটা পুরোনো ব্যাকআপ আছে। একবার সেটা দাও, তাহলে সেটা নতুন নিজে-থেকে-ব্যাকআপে চলে যাবে — তারপর আর কখনো passphrase লাগবে না।';
function promptUnlock(msg, skipLabel) {
  return new Promise(resolve => {
    view(`<h2>তোমার পুরোনো ব্যাকআপ আপগ্রেড করো</h2>
      <p class="pg-muted">${esc(msg || LEGACY_MSG)}</p>
      <input class="pg-in" id="pg-p1" type="password" autocomplete="current-password" placeholder="পুরোনো ব্যাকআপের passphrase">
      <div id="pg-err" class="pg-err" role="alert"></div>
      <button class="pg-btn" id="pg-go">খুলে আপগ্রেড করো</button>
      <button class="pg-link" id="pg-rec">passphrase ভুলে গেছো? রিকভারি key ব্যবহার করো</button>
      <button class="pg-link" id="pg-skip">${esc(skipLabel || 'বাদ দাও')}</button>`);
    $('#pg-skip').onclick = () => resolve(false);
    $('#pg-rec').onclick = () => resolve(promptRecovery(skipLabel));
    const go = async () => {
      const btn = $('#pg-go'); btn.disabled = true; btn.textContent = 'খুলছি…';
      try { const r = await V.unlockWithPassphrase(G.uid, G.meta, $('#pg-p1').value); G.legacy = r.session; resolve(true); }
      catch (e) { btn.disabled = false; btn.textContent = 'খুলে আপগ্রেড করো'; setErr(e.message === 'wrong-passphrase' ? 'ভুল passphrase। আবার চেষ্টা করো।' : 'খোলা যায়নি: ' + e.message); }
    };
    $('#pg-go').onclick = go; $('#pg-p1').onkeydown = e => { if (e.key === 'Enter') go(); };
    setTimeout(() => { const i = $('#pg-p1'); if (i) i.focus(); }, 50);
  });
}
function promptRecovery(skipLabel) {
  return new Promise(resolve => {
    view(`<h2>রিকভারি key ব্যবহার করো</h2>
      <input class="pg-in" id="pg-rk" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false">
      <div id="pg-err" class="pg-err" role="alert"></div>
      <button class="pg-btn" id="pg-go">খুলে আপগ্রেড করো</button>
      <button class="pg-link" id="pg-skip">ফিরে যাও</button>`);
    $('#pg-skip').onclick = () => resolve(promptUnlock(LEGACY_MSG, skipLabel));
    $('#pg-go').onclick = async () => {
      try { const r = await V.unlockWithRecovery(G.uid, G.meta, $('#pg-rk').value); r.dek.fill(0); G.legacy = r.session; resolve(true); }
      catch (e) { setErr(/recovery/.test(e.message) ? "ওই রিকভারি key-টা মিলছে না।" : explain(e)); }
    };
  });
}
async function readLegacyEntry(id) {
  const head = await getData(R.old.hist(id)); if (!head) throw new Error('missing');
  const parts = await Promise.all(Array.from({ length: head.n }, (_, i) => getData(R.old.chunk(id, i))));
  return V.open(G.legacy, 'history', G.uid, id, { v: 1, z: head.z, iv: head.iv, ct: parts.map(p => p.d).join('') });
}
// Returns true when settings were restored locally (caller must reload the page).
async function migrateLegacy(force) {
  const st = readSync();
  if (st.legacyDone || (st.legacySkipped && !force)) return false;
  if (!V || !(window.crypto && window.crypto.subtle)) return false;   // only needed to open an OLD passphrase backup
  G.meta = await takePre('meta', () => getData(R.old.meta()));
  if (!G.meta) { patchSync({ legacyDone: true }); return false; }
  G.legacyPending = true;
  G.legacy = await V.sessionFromCache(G.uid);                 // devices that were already unlocked need no passphrase
  if (!G.legacy && !(await promptUnlock(LEGACY_MSG, 'বাদ দাও — নতুন করে শুরু করো (পুরোনো ব্যাকআপে হাত দেওয়া হবে না)'))) { patchSync({ legacySkipped: true }); renderDrawerHead(); return false; }
  let applied = false, failed = 0;
  wait('তোমার ব্যাকআপ আপগ্রেড করছি…');
  try {
    const openOld = async (purpose, ref) => { const d = await getData(ref); return d ? V.open(G.legacy, purpose, G.uid, purpose, d) : null; };
    const sec = await openOld('secrets', R.old.secrets());
    if (sec && groupIsEmpty('secrets', collectGroup('secrets'))) { applyGroup('secrets', sec.values || {}); applied = true; }
    const pr = await openOld('prefs', R.old.prefs());
    if (pr && groupIsEmpty('prefs', collectGroup('prefs'))) { applyGroup('prefs', pr.values || {}); applied = true; }
    const oldIdx = await openOld('index', R.old.index()), entries = (oldIdx && oldIdx.entries) || [];
    if (entries.length) await serial(async () => {
      const byId = new Map((await loadIndex()).map(e => [e.id, e])); let n = 0;
      for (const e of entries) {
        wait(`তোমার ইতিহাস আপগ্রেড করছি… ${++n}/${entries.length}`);
        if (byId.has(e.id)) continue;
        try { await writeEntry(e.id, await readLegacyEntry(e.id)); byId.set(e.id, e); }
        catch (err) { if (err.message === 'decrypt-failed') throw err; failed++; console.warn('[cloud] old entry skipped', e.id, err); }
      }
      await saveIndex([...byId.values()]);
    });
  } catch (e) {
    if (e.message === 'decrypt-failed') { await V.clearCache(); G.legacy = null; patchSync({ legacySkipped: true }); toast('⚠️ পুরোনো ব্যাকআপ খোলা যায়নি — passphrase-টা দেখো'); return false; }
    throw e;
  }
  patchSync({ legacyDone: true, legacySkipped: false });
  G.legacyPending = false; G.legacy = null; G.index = null; renderDrawerHead();
  if (failed) toast(`⚠️ ${failed}টা পুরোনো সেশন সরানো যায়নি`);
  return applied;
}
async function runLegacyRestore() {
  try { if (await migrateLegacy(true)) { wait('ফিরিয়ে আনা সেটিংস চালু করছি…'); location.reload(); return; } toast('✅ পুরোনো ব্যাকআপ দেখা হয়েছে'); }
  catch (e) { console.warn('[cloud] legacy restore failed', e); toast('⚠️ ' + explain(e)); }
  closeGate();
}

// ---------- 6-digit PIN: mandatory encryption of API keys ----------
// Cloud: users/{uid}/vault3/meta holds the Data Key wrapped by the PIN. sync/secrets3 holds the API keys sealed with it.
// Device: the unlocked key is cached as a NON-EXTRACTABLE CryptoKey (IndexedDB), so an already signed-in device never asks again.
// Sign-out and every fresh sign-in clear that cache, so signing in again always needs the PIN.
const KG = () => window.__paperlyKeyguard || null;
const KEYS_ENC = 'paperly_keys_enc', CFG_KEY = 'aiModelsConfig_v1';
async function persistLocalKeys() {
  const kg = KG(); if (!kg || !kg.on() || !G.session || !G.uid) return;
  const keys = kg.rt(); if (!keys) return;
  lsSet(KEYS_ENC, JSON.stringify(await V.seal(G.session, 'secrets', G.uid, 'local', { keys })));
}
const flushKeys = () => { clearTimeout(G.kt); return persistLocalKeys().catch(e => console.warn('[cloud] local key save failed', e)); };
window.addEventListener('paperly:keys-changed', () => { clearTimeout(G.kt); G.kt = setTimeout(flushKeys, 400); });
// Takes the API keys out of localStorage (once per device) / loads them into this tab. Returns true when the page must reload.
async function protectLocalKeys() {
  const kg = KG(), marker = lsGet('paperly_keys_on') === '1';
  if (!kg) {
    if (marker) {                                              // the guard script was removed: put the keys back so the app keeps working
      try {
        const keys = (await V.open(G.session, 'secrets', G.uid, 'local', JSON.parse(lsGet(KEYS_ENC)))).keys || {};
        const cfg = JSON.parse(lsGet(CFG_KEY) || '{}'); (cfg.models || []).forEach(m => { if (keys[m.id]) m.apiKey = keys[m.id]; });
        lsSet(CFG_KEY, JSON.stringify(cfg));
      } catch (_) {}
      lsSet('paperly_keys_on', '0');
    } else if (!G.kgWarned) { G.kgWarned = true; console.warn('[cloud] js/paperly-keyguard.js is not loaded — API keys stay readable in localStorage on this device.'); toast('⚠️ এই device-এও API key সুরক্ষিত রাখতে index.html-এ js/paperly-keyguard.js যোগ করো'); }
    return false;
  }
  if (!marker) {                                               // first time on this device: move plaintext keys out of localStorage
    let cfg = {}; try { cfg = JSON.parse(kg.rawGet(CFG_KEY) || '{}'); } catch (_) {}
    const map = {}; (cfg.models || []).forEach(m => { if (m && m.id && m.apiKey) map[m.id] = m.apiKey; });
    kg.setRt(map); kg.setOn(true);
    await persistLocalKeys();
    (cfg.models || []).forEach(m => { if (m) m.apiKey = ''; });
    if (cfg.models) kg.rawSet(CFG_KEY, JSON.stringify(cfg));
    return false;
  }
  if (kg.rt() === null) {                                      // new tab / restarted browser: decrypt the device copy into this tab
    let map = {};
    try { const raw = lsGet(KEYS_ENC); if (raw) map = (await V.open(G.session, 'secrets', G.uid, 'local', JSON.parse(raw))).keys || {}; } catch (_) { /* unreadable → the cloud restore refills it */ }
    kg.setRt(map);
    let recent = false; try { recent = Date.now() - +(sessionStorage.getItem('paperly_kg_reload') || 0) < 30000; } catch (_) {}
    if (!kg.loadedWithKeys && !recent && Object.keys(map).length) { try { sessionStorage.setItem('paperly_kg_reload', String(Date.now())); } catch (_) {} return true; }   // the app already loaded without them
  }
  return false;
}
function clearRuntimeKeys() { try { sessionStorage.removeItem('paperly_keys_rt'); sessionStorage.removeItem('paperly_kg_reload'); } catch (_) {} }

const pinFail = () => { try { return JSON.parse(lsGet('paperly_pin_fail') || '{}'); } catch (_) { return {}; } };
function pinInputHtml(id, ph, auto) { return `<input class="pg-in" id="${id}" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="${auto}" placeholder="${ph}" style="text-align:center;letter-spacing:.4em;font-size:20px">`; }
const digitsOnly = id => { const i = $('#' + id); if (i) i.oninput = () => { i.value = i.value.replace(/\D/g, '').slice(0, 6); }; };
function signOutFromGate() { return Promise.resolve(G.fb.auth.signOut(G.auth)).catch(() => {}).then(() => { V.clearCache(); clearRuntimeKeys(); location.reload(); }); }
function promptPinSetup(note) {
  return new Promise(resolve => {
    view(`<h2>🔐 তোমার API key সুরক্ষিত রাখো</h2>
      <p class="pg-muted">${esc(note || '৬ সংখ্যার একটা PIN বানাও। তোমার API key ক্লাউডে বা এই device-এ রাখার আগে সেটা দিয়ে এনক্রিপ্ট করা হয় — PIN ছাড়া কেউ, এমনকি app-এর মালিকও, সেগুলো পড়তে পারবে না।')}</p>
      <p class="pg-muted">আবার লগইন করলেই তোমাকে এই PIN দিতে হবে। ভুলে গেলে রাখা API key আর ফিরিয়ে আনা যাবে না (reset করে আবার লিখে দিতে পারবে)।</p>
      ${pinInputHtml('pg-p1', '৬ সংখ্যার PIN', 'new-password')}${pinInputHtml('pg-p2', 'আবার PIN দাও', 'new-password')}
      <div id="pg-err" class="pg-err" role="alert"></div>
      <button class="pg-btn" id="pg-go">এনক্রিপশন চালু করো</button><button class="pg-link" id="pg-out">লগআউট করো</button>`);
    digitsOnly('pg-p1'); digitsOnly('pg-p2'); $('#pg-out').onclick = signOutFromGate;
    const go = async () => {
      const a = $('#pg-p1').value, b = $('#pg-p2').value, issue = V.pinIssue(a);
      if (issue) return setErr(issue);
      if (a !== b) return setErr('দুটো PIN মিলছে না।');
      const btn = $('#pg-go'); btn.disabled = true; btn.textContent = 'এনক্রিপ্ট করছি…';
      try {
        const again = await getData(R.vault());                // another device may have finished setup a moment ago
        if (again) return resolve(promptPinUnlock(again, 'অন্য device-এ এইমাত্র এনক্রিপশন সেটআপ হয়েছে। ওই PIN-টা দাও।'));
        const { meta, session } = await V.createPinVault(G.uid, a);
        await setData(R.vault(), meta); await V.cachePinSession(G.uid, session);
        resolve(session);
      } catch (e) { btn.disabled = false; btn.textContent = 'এনক্রিপশন চালু করো'; setErr(explain(e)); }
    };
    $('#pg-go').onclick = go; $('#pg-p2').onkeydown = e => { if (e.key === 'Enter') go(); };
    setTimeout(() => { const i = $('#pg-p1'); if (i) i.focus(); }, 50);
  });
}
function promptPinUnlock(meta, note) {
  return new Promise(resolve => {
    view(`<h2>🔐 তোমার PIN দাও</h2>
      <p class="pg-muted">${esc(note || 'তোমার API key এনক্রিপ্ট করা আছে। এই device-এ সেগুলো খুলতে তোমার ৬ সংখ্যার PIN দাও।')}</p>
      ${pinInputHtml('pg-p1', '৬ সংখ্যার PIN', 'current-password')}
      <div id="pg-err" class="pg-err" role="alert"></div>
      <button class="pg-btn" id="pg-go">খোলো</button>
      <button class="pg-link" id="pg-forgot">PIN ভুলে গেছো?</button><button class="pg-link" id="pg-out">লগআউট করো</button>`);
    digitsOnly('pg-p1'); $('#pg-out').onclick = signOutFromGate;
    $('#pg-forgot').onclick = async () => {
      if (!confirm('এনক্রিপশন reset করবে? PIN ছাড়া তোমার রাখা API key ফিরিয়ে আনা যাবে না, তাই সেগুলো ক্লাউড থেকে মুছে যাবে আর তোমাকে আবার লিখে দিতে হবে। ইতিহাস আর সেটিংস থেকে যাবে।')) return;
      try {
        const b = G.fb.fs.writeBatch(G.db); [R.vault(), R.secrets(), R.secrets2()].forEach(r => b.delete(r)); await T(b.commit(), 15000);
        lsDel(KEYS_ENC); lsDel('paperly_pin_fail'); patchSync({ secrets: undefined });
        resolve(promptPinSetup('এনক্রিপশন reset হয়েছে। নতুন ৬ সংখ্যার PIN বানাও।'));
      } catch (e) { setErr(explain(e)); }
    };
    const go = async () => {
      const f = pinFail();
      if (f.until && Date.now() < f.until) return setErr(`অনেকবার ভুল হয়েছে। ${Math.ceil((f.until - Date.now()) / 1000)} সেকেন্ড পর আবার চেষ্টা করো।`);
      const pin = $('#pg-p1').value; if (!/^\d{6}$/.test(pin)) return setErr('৬টা সংখ্যাই দাও।');
      const btn = $('#pg-go'); btn.disabled = true; btn.textContent = 'খুলছি…';
      try { const r = await V.unlockPin(G.uid, meta, pin); lsDel('paperly_pin_fail'); await V.cachePinSession(G.uid, r.session); resolve(r.session); }
      catch (e) {
        btn.disabled = false; btn.textContent = 'খোলো';
        if (e.message !== 'wrong-pin') return setErr(explain(e));
        const n = (f.n || 0) + 1; lsSet('paperly_pin_fail', JSON.stringify({ n, until: n >= 5 ? Date.now() + Math.min(900, 30 * 2 ** (n - 5)) * 1000 : 0 }));
        setErr('ভুল PIN।' + (n >= 5 ? ' আবার চেষ্টা করার আগে একটু অপেক্ষা করো।' : ''));
      }
    };
    $('#pg-go').onclick = go; $('#pg-p1').onkeydown = e => { if (e.key === 'Enter') go(); };
    setTimeout(() => { const i = $('#pg-p1'); if (i) i.focus(); }, 50);
  });
}
// Returns 'ok' | 'reload'. Never returns until the account has an unlocked PIN session (encryption is mandatory).
async function ensureVault() {
  wait('এনক্রিপশন দেখছি…');
  const cached = await V.pinSessionFromCache(G.uid);
  let meta, offline = false;
  try { meta = await takePre('vault', () => getData(R.vault())); }
  catch (e) { if (!cached) throw e; offline = true; }                                          // signed-in device without internet: keep working
  let session = null;
  if (offline) session = cached;
  else if (cached && meta && await V.pinSessionValid(G.uid, cached, meta)) session = cached;      // already signed in on this device → no PIN
  else if (cached) await V.clearCache();                                                       // PIN was reset elsewhere
  if (!session) session = meta ? await promptPinUnlock(meta) : await promptPinSetup();
  G.session = session;
  wait('তোমার key সুরক্ষিত করছি…');
  return (await protectLocalKeys()) ? 'reload' : 'ok';
}

// ---------- settings sync (API keys + prefs) ----------
function collectGroup(g) {
  const keys = g === 'secrets' ? SECRET_KEYS : PREF_KEYS, values = {};
  keys.forEach(k => { const v = lsGet(k); if (v != null) values[k] = v; });
  if (g === 'secrets' && values.aiModelsConfig_v1) {
    // Only stable fields — status / failure counters / active model change constantly and are per-device.
    try {
      const cfg = JSON.parse(values.aiModelsConfig_v1);
      values.aiModelsConfig_v1 = JSON.stringify((cfg.models || []).map(modelStable));
      if (cfg.activeModelId) values.__activeModelId = cfg.activeModelId;   // the selected model is a setting too
    } catch (_) { delete values.aiModelsConfig_v1; }
  }
  return values;
}
const groupIsEmpty = (g, v) => g === 'secrets' ? !v.aiModelsConfig_v1 || v.aiModelsConfig_v1 === '[]' : !Object.keys(v).length;
function applyGroup(g, values) {
  if (g === 'secrets') {
    let cfg = {}; try { cfg = JSON.parse(lsGet('aiModelsConfig_v1') || '{}'); } catch (_) {}
    const oldById = {}; (cfg.models || []).forEach(m => { oldById[m.id] = m; });
    let incoming = []; try { incoming = JSON.parse(values.aiModelsConfig_v1 || '[]'); } catch (_) {}
    const models = incoming.map(m => Object.assign({ status: 'idle', statusMessage: '' }, oldById[m.id] || {}, m));
    const want = values.__activeModelId || cfg.activeModelId;
    const active = models.some(m => m.id === want) ? want : (models[0] && models[0].id) || null;
    lsSet('aiModelsConfig_v1', JSON.stringify(Object.assign({}, cfg, { models, activeModelId: active })));
    SECRET_KEYS.slice(1).forEach(k => (values[k] != null ? lsSet(k, values[k]) : lsDel(k)));
  } else PREF_KEYS.forEach(k => (values[k] != null ? lsSet(k, values[k]) : (KEEP_IF_MISSING.includes(k) ? 0 : lsDel(k))));
}
function askChoice(title, text, choices) {
  return new Promise(resolve => {
    const m = openModal(title, `<p style="margin:0 0 6px">${esc(text)}</p><div class="pm-actions">${choices.map((c, i) => `<button class="pm-b ${c.cls || ''}" data-i="${i}">${esc(c.label)}</button>`).join('')}</div>`, { locked: true });
    m.body.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => { closeModal(); resolve(choices[+b.dataset.i].value); }; });
  });
}
// API keys and preferences are both stored as plain values.
const refOf = g => (g === 'secrets' ? R.secrets() : R.prefs());
const encodeGroup = async (g, values, rev) => g === 'secrets'
  ? Object.assign(await V.seal(G.session, 'secrets', G.uid, 'secrets3', { values }), { v: 4, rev })      // API keys: encrypted with the PIN key
  : { v: 3, values, rev };
// Writes a group; once the encrypted API-key copy is saved, the old plain-text copy is deleted from the cloud.
async function writeGroup(g, values, rev) {
  await setData(refOf(g), await encodeGroup(g, values, rev));
  if (g === 'secrets') G.fb.fs.deleteDoc(R.secrets2()).catch(() => {});
}
const decodeGroup = async (g, cloud) => {
  if (g === 'secrets' && cloud.v === 4 && cloud.ct) return (await V.open(G.session, 'secrets', G.uid, 'secrets3', cloud)).values || {};
  if (cloud.ct && V) {                                           // a backup written by the earlier encrypted version: read it once, next upload is plain
    const sess = await V.autoSession(G.uid);
    return (await V.open(sess, g, G.uid, g, cloud)).values || {};
  }
  return cloud.values || {};
};
async function reconcileSettings() {
  const st = readSync(); let reload = false;
  for (const g of ['secrets', 'prefs']) {
    const ref = refOf(g), cloud = await takePre(g, () => getData(ref));
    const local = collectGroup(g), lh = V.hash(JSON.stringify(local)), s = st[g] || {};
    const upload = async (vals) => { vals = vals || local; const rev = Date.now(); await writeGroup(g, vals, rev); st[g] = { hash: V.hash(JSON.stringify(vals)), rev }; };
    const download = async () => {
      const incoming = await decodeGroup(g, cloud);
      applyGroup(g, incoming); await flushKeys();
      st[g] = { hash: V.hash(JSON.stringify(collectGroup(g))), rev: cloud.rev }; reload = true;
      // The cloud copy predates some synced keys (e.g. the new switches): push this device's values up so they get backed up too.
      if (g === 'prefs' && KEEP_IF_MISSING.some(k => incoming[k] == null && lsGet(k) != null)) { const after = collectGroup(g), rev = Date.now(); await setData(ref, await encodeGroup(g, after, rev)); st[g] = { hash: V.hash(JSON.stringify(after)), rev }; }
    };
    if (!cloud) {
      const old = g === 'secrets' ? await takePre('sec2', () => getData(R.secrets2())) : null;   // plain-text keys saved by the previous version → move them into the encrypted copy
      if (old && groupIsEmpty(g, local)) { applyGroup(g, await decodeGroup(g, old)); await flushKeys(); reload = true; await upload(collectGroup(g)); }
      else if (!groupIsEmpty(g, local)) await upload();
      continue;
    }
    if (cloud.rev === s.rev) { if (lh !== s.hash && !groupIsEmpty(g, local)) await upload(); continue; }
    const untouched = s.hash !== undefined && lh === s.hash;
    try {
      if (groupIsEmpty(g, local) || untouched || g === 'prefs') await download();
      else {
        const pick = await askChoice(g === 'secrets' ? 'API key মিলছে না' : 'সেটিংস মিলছে না', 'এই device আর তোমার ক্লাউড ব্যাকআপে আলাদা data আছে। কোনটা থাকবে?',
          [{ label: 'ক্লাউড ব্যাকআপ ব্যবহার করো', value: 'cloud', cls: 'pri' }, { label: 'এই device-এরটা রাখো', value: 'local' }]);
        pick === 'cloud' ? await download() : await upload();
      }
    } catch (e) {
      if (e.message !== 'decrypt-failed') throw e;              // cloud copy unreadable → replace it with this device's copy
      console.warn('[cloud] cloud keys unreadable, replacing with local copy');
      if (!groupIsEmpty(g, local)) await upload();
    }
  }
  st.synced = 1; writeSync(st);
  return reload;
}
async function pushSettingsIfChanged() {
  const st = readSync();
  for (const g of ['secrets', 'prefs']) {
    const local = collectGroup(g), lh = V.hash(JSON.stringify(local));
    if ((st[g] || {}).hash === lh || groupIsEmpty(g, local)) continue;
    const rev = Date.now();
    await writeGroup(g, local, rev);
    st[g] = { hash: lh, rev };
  }
  writeSync(st);
}


// ---------- session history ----------
function tabHasContent(t) {
  if (t.slideDeck && t.slideDeck.slides && t.slideDeck.slides.length > 0 && (t.slideDeck.slides.length > 1 || (t.slideDeck.slides[0].bullets || []).length)) return true;
  if (t.chatHistory && t.chatHistory.length) return true;
  const h = String(t.htmlContent || '');
  if (!h || h.includes('Start typing here') || h.includes('এখানে লেখা শুরু করো')) return false;
  return h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().length > 30 || /<(svg|img|table)/i.test(h);
}
// True when an uploaded file is over the cloud limit (5 MB) -> it is left out of the backup.
function attachedFileTooBig(f) {
  if (MAX_ATTACHED_FILE_BYTES <= 0) return true;
  const n = [f.size, f.fileSize, f.bytes, f.byteLength, f.file && f.file.size].find(v => typeof v === 'number' && v >= 0);
  if (n !== undefined) return n > MAX_ATTACHED_FILE_BYTES;
  const c = f.content;
  if (typeof c !== 'string') return false;
  if (c.length * 3 <= MAX_ATTACHED_FILE_BYTES) return false;           // cannot exceed the limit, skip the exact count
  return new TextEncoder().encode(c).length > MAX_ATTACHED_FILE_BYTES;
}
// A session is saved as CONTENT only. The per-session theme / PDF visual / text / language format are deliberately
// NOT stored: they are copies of settings, and restoring them later would bring back an outdated look.
function tabPayload(t) {
  const files = {};
  Object.entries(t.attachedFiles || {}).forEach(([id, f]) => {
    if (!f || attachedFileTooBig(f)) return;
    files[id] = { name: f.name, content: String(f.content || '').slice(0, 60000), status: f.status, order: f.order, sent: !!f.sent };
  });
  return { name: t.name || 'শিরোনামহীন', htmlContent: t.htmlContent || '', chatHistory: t.chatHistory || [], attachedFiles: files, projectVersion: t.projectVersion || 0,
    photocopyMode: !!t.photocopyMode, slideDeck: t.slideDeck || null };
}
function sessionTitle(p) {
  const n = String(p.name || '').trim();
  if (n && !/^(untitled|blank|loaded|untitled deck|শিরোনামহীন|শিরোনামহীন Slide|নামহীন|খালি)$/i.test(n)) return n.slice(0, 80);
  const m = (p.chatHistory || []).find(x => x && x.role === 'user');
  const t = m && (typeof m.content === 'string' ? m.content : (m.text || m.message || ''));
  return t ? String(t).replace(/\s+/g, ' ').trim().slice(0, 70) : (n || 'শিরোনামহীন');
}
const newId = () => 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
let chain = Promise.resolve();                     // serialise cloud writes so the index never races itself
const serial = fn => { const run = chain.then(() => fn()); chain = run.catch(() => {}); return run; };
// History is stored as PLAIN text (fast: no encryption, no compression).
// Split on a UTF-8-safe size (Bengali = 3 bytes/char → 250k chars ≈ 750 KB < Firestore's 1 MiB/doc) and never inside an emoji pair.
function chunkText(s, size) {
  const out = []; let i = 0;
  while (i < s.length) {
    let e = Math.min(i + size, s.length);
    if (e < s.length) { const c = s.charCodeAt(e - 1); if (c >= 0xD800 && c <= 0xDBFF) e--; }
    out.push(s.slice(i, e)); i = e;
  }
  return out.length ? out : [''];
}
async function loadIndex() { const d = await getData(R.index()); return d ? (d.entries || []) : []; }
async function saveIndex(entries) {
  entries.sort((a, b) => b.updatedAt - a.updatedAt); entries = entries.slice(0, MAX_INDEX);
  await G.fb.fs.setDoc(R.index(), { v: 2, entries, rev: Date.now() });
  G.index = entries;
}
// Chunks are written first, the head document LAST — so a half-finished upload never looks like a valid entry.
async function writeEntry(id, payload) {
  const text = JSON.stringify(payload);
  if (text.length > MAX_UPLOAD_CHARS) throw new Error('too-large');
  const chunks = chunkText(text, PLAIN_CHUNK), fs = G.fb.fs;
  const old = await getData(R.hist(id)), oldN = old ? old.n : 0;
  for (let i = 0; i < chunks.length; i += 6) {                 // ≤ 6 chunks per batch keeps every commit far below the 10 MB limit
    const batch = fs.writeBatch(G.db);
    chunks.slice(i, i + 6).forEach((c, j) => batch.set(R.chunk(id, i + j), { d: c }));
    await batch.commit();
  }
  await G.fb.fs.setDoc(R.hist(id), { v: 2, n: chunks.length, rev: Date.now() });
  if (oldN > chunks.length) { const batch = fs.writeBatch(G.db); for (let i = chunks.length; i < oldN; i++) batch.delete(R.chunk(id, i)); await batch.commit(); }
  G.chunkCount[id] = chunks.length;
  return text.length;
}
async function readEntry(id, nHint) {
  const load = async n => {
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => getData(R.chunk(id, i))));
    return JSON.parse(parts.map(p => p.d).join(''));
  };
  if (nHint > 0) { try { return await load(nHint); } catch (_) { /* stale hint → read the real chunk count below */ } }
  const head = await getData(R.hist(id)); if (!head) throw new Error('missing');
  return load(head.n);
}
function pushHistory(tabs) {
  return serial(async () => {
    const changed = [];
    for (const t of tabs || []) {
      if (!tabHasContent(t)) continue;
      t.__cid = t.__cid || newId();
      const p = tabPayload(t), h = V.hash(JSON.stringify(p));
      if (G.hashes[t.__cid] !== h) changed.push({ id: t.__cid, p, h });
    }
    if (!changed.length) return false;
    const byId = new Map((await loadIndex()).map(e => [e.id, e]));
    for (const c of changed) {
      const size = await writeEntry(c.id, c.p);
      byId.set(c.id, { id: c.id, title: sessionTitle(c.p), kind: c.p.slideDeck ? 'slides' : 'doc', updatedAt: Date.now(), chats: c.p.chatHistory.length, kb: Math.round(size / 1024), n: G.chunkCount[c.id] });
      G.hashes[c.id] = c.h;
    }
    await saveIndex([...byId.values()]);
    return true;
  });
}
// Called by TAB_MANAGER.createTab() just before the current session is replaced.
window.__paperlyArchiveTabs = tabs => { if (G.ready) T(pushHistory(tabs), 120000).catch(e => console.warn('[cloud] archive failed', e)); };

// ---------- backup engine ----------
function setStatus(s, err) {
  G.status = s; G.err = err || '';
  const b = $('#paperly-avatar-btn'); if (b) b.className = 'logo-img ' + ({ ok: 'ok', busy: 'busy', err: 'err' }[s] || '');
  window.__paperlyBackupOn = !!G.user; renderDrawerHead();
}
function liveTabs() {
  const tm = window.TAB_MANAGER; if (!tm || !Array.isArray(tm.tabs)) return [];
  try { if (tm.activeId) tm._captureCurrentState(tm.activeId); } catch (_) {}
  return tm.tabs;
}
async function runBackup(manual) {
  if (!G.ready || !G.user) return;
  if (G.running) { if (manual) toast('⏳ ব্যাকআপ আগেই চলছে…'); return; }
  if (!navigator.onLine) { setStatus('err', 'Offline আছো — আবার online হলে চেষ্টা করবে'); return; }
  G.running = true; setStatus('busy');
  try {
    if (!G.reconciled) {                          // first sync on this device: pull anything newer from the cloud BEFORE pushing
      const reload = await T(reconcileSettings(), 60000);
      G.reconciled = true;
      if (reload) { toast('☁️ তোমার সবশেষ সেটিংস ফিরিয়ে আনা হয়েছে…'); setTimeout(() => location.reload(), 600); return; }
    }
    await T(pushSettingsIfChanged(), 30000);
    await T(pushHistory(liveTabs()), 90000);
    G.lastAt = Date.now(); setStatus('ok'); if (manual) toast('☁️ ব্যাকআপ হয়েছে');
  } catch (e) {
    console.warn('[cloud] backup failed', e);
    setStatus('err', e.message === 'too-large' ? 'একটা সেশন ব্যাকআপ করার জন্য বেশি বড়' : explain(e));
    if (manual) toast('⚠️ ব্যাকআপ হয়নি — ' + (G.err || ''));
  } finally { G.running = false; }
}
function schedule(ms) { if (!G.ready || G.timer) return; G.timer = setTimeout(() => { G.timer = null; runBackup(false); }, ms || 8000); }
function startEngine() {
  if (G.engineOn || !G.ready) return; G.engineOn = true;
  const tm = window.TAB_MANAGER;
  if (tm && !tm._paperlyWrapped) { const orig = tm._persist; tm._persist = function () { const r = orig.apply(this, arguments); schedule(); return r; }; tm._paperlyWrapped = true; }
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k) { const r = setItem.apply(this, arguments); if (SYNC_KEYS.includes(k)) schedule(4000); return r; };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { clearTimeout(G.timer); G.timer = null; runBackup(false); } });
  window.addEventListener('online', () => runBackup(false));
  setInterval(() => runBackup(false), 60000);
}

// ---------- modal + avatar + history drawer ----------
function openModal(title, html, o) {
  let m = $('#paperly-modal'); if (!m) { m = document.createElement('div'); m.id = 'paperly-modal'; document.body.appendChild(m); }
  m.innerHTML = `<div class="pm-card"><div class="pm-head"><h3>${esc(title)}</h3>${o && o.locked ? '' : '<button class="pm-x" aria-label="বন্ধ করো">×</button>'}</div><div class="pm-body">${html}</div></div>`;
  m.classList.add('show'); const x = $('.pm-x', m); if (x) x.onclick = closeModal;
  return { root: m, body: $('.pm-body', m) };
}
function closeModal() { const m = $('#paperly-modal'); if (m) m.classList.remove('show'); }
function faceHtml(u) {
  if (u && u.photoURL) return `<img referrerpolicy="no-referrer" alt="" src="${esc(u.photoURL)}">`;   // no-referrer: Google can't see which site loaded it
  const ch = ((u && (u.displayName || u.email)) || '?').trim().charAt(0).toUpperCase();
  return esc(ch);
}
function mountAvatar() {
  if (G.guest) { const gb = $('#paperly-avatar-btn'); if (gb) gb.title = 'অতিথি মোড (offline) — অ্যাকাউন্ট'; return; }
  const f = $('#paperly-avatar-btn .pa-face'); if (f && G.user) f.innerHTML = faceHtml(G.user);
  const b = $('#paperly-avatar-btn'); if (b && G.user) b.title = (G.user.email || 'অ্যাকাউন্ট') + ' — ইতিহাস';
}
function ago(t) { if (!t) return 'কখনো না'; const s = Math.round((Date.now() - t) / 1000); return s < 10 ? 'এইমাত্র' : s < 60 ? s + ' সেকেন্ড আগে' : s < 3600 ? Math.round(s / 60) + ' মিনিট আগে' : new Date(t).toLocaleString('bn-BD'); }
const GUEST_MSG = 'অতিথি মোড — offline, শুধু এই device-এ থাকে; ব্যাকআপ আর ইতিহাস নেই।';
function statusText() {
  if (G.guest) return GUEST_MSG;
  if (!G.user) return 'সেটআপ মোড — লগইন করা হয়নি';
  if (G.status === 'busy') return 'ব্যাকআপ হচ্ছে…';
  if (G.status === 'err') return (G.err || 'ব্যাকআপে সমস্যা') + ' — আবার চেষ্টা করছে';
  return 'নিজে থেকে ব্যাকআপ হয় · শেষ: ' + ago(G.lastAt);
}
// Clean line icons for the drawer (no emoji). Stroke follows currentColor.
const pdIc = paths => `<svg class="pd-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const PD_ICON = {
  x: pdIc('<path d="M6 6l12 12M18 6L6 18"/>'),
  plus: pdIc('<path d="M12 5v14M5 12h14"/>'),
  cloud: pdIc('<path d="M7 18h9.5a4 4 0 0 0 .9-7.9A6 6 0 0 0 5.7 12 3.6 3.6 0 0 0 7 18z"/>'),
  backupNow: pdIc('<path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v4h-4"/>'),
  note: pdIc('<path d="M6 3.5h9l3 3V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20z"/><path d="M14.5 3.5V7H18M9 12h6M9 15.5h4"/>'),
  lock: pdIc('<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  search: pdIc('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'),
  doc: pdIc('<path d="M6 3.5h9l3 3V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20z"/><path d="M14.5 3.5V7H18"/>'),
  slide: pdIc('<rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M12 16.5V20M8.5 20h7M8 12.5l2.5-2.5 2 2 3.5-3.5"/>'),
  trash: pdIc('<path d="M4.5 6.5h15M9.5 6V4.5A.5.5 0 0 1 10 4h4a.5.5 0 0 1 .5.5V6M6.5 6.5l.8 12A1.5 1.5 0 0 0 8.8 20h6.4a1.5 1.5 0 0 0 1.5-1.5l.8-12M10 10.5v6M14 10.5v6"/>'),
  chev: pdIc('<path d="M9.5 5.5L16 12l-6.5 6.5"/>'),
  out: pdIc('<path d="M14.5 4.5h3A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5h-3M10 8l-4 4 4 4M6.5 12H15"/>'),
  user: pdIc('<circle cx="12" cy="8.5" r="3.8"/><path d="M4.8 20c1.3-3.7 4-5.4 7.2-5.4s5.9 1.7 7.2 5.4"/>')
};
function ensureDrawer() {
  let d = $('#paperly-drawer'); if (d) return d;
  d = document.createElement('div'); d.id = 'paperly-drawer';
  d.innerHTML = `<div class="pd-scrim"></div><aside class="pd-panel" role="dialog" aria-modal="true" aria-label="অ্যাকাউন্ট আর ইতিহাস">
    <div class="pd-head"><div class="pd-av" id="pd-av"></div><div class="pd-who"><b id="pd-name"></b><small id="pd-mail"></small></div><button class="pd-x" aria-label="বন্ধ করো">${PD_ICON.x}</button></div>
    <button class="pd-new" id="pd-new" type="button">${PD_ICON.plus}<span>নতুন সেশন</span></button>
    <div class="pd-card">
      <div class="pd-item"><span class="pd-tile">${PD_ICON.cloud}</span><div class="pd-it"><b>ব্যাকআপ</b><small id="pd-stat"></small></div><span class="pd-pill" id="pd-pill"><i></i><span id="pd-pill-t"></span></span></div>
      <button class="pd-item" id="pd-backup" type="button"><span class="pd-tile grey">${PD_ICON.backupNow}</span><div class="pd-it"><b>এখনই ব্যাকআপ নাও</b></div><span class="pd-chev">${PD_ICON.chev}</span></button>
      <button class="pd-item pd-inst" id="pd-inst" type="button"><span class="pd-tile grey">${PD_ICON.note}</span><div class="pd-it"><b>নির্দেশনা</b><small id="pd-inst-sub"></small></div><span class="pd-chev">${PD_ICON.chev}</span></button>
      <button class="pd-item" id="pd-legacy" type="button" style="display:none"><span class="pd-tile grey">${PD_ICON.lock}</span><div class="pd-it"><b>পুরোনো passphrase ব্যাকআপ</b><small>ফিরিয়ে আনো</small></div><span class="pd-chev">${PD_ICON.chev}</span></button>
    </div>
    <div class="pd-hist-head" id="pd-hist-head"><b>আগের কাজ</b><small id="pd-count"></small></div>
    <div class="pd-search-wrap" id="pd-search-wrap">${PD_ICON.search}<input class="pd-search" id="pd-search" type="search" placeholder="ইতিহাসে খুঁজো…" aria-label="ইতিহাসে খুঁজো"><button class="pd-search-clear" id="pd-search-clear" type="button" aria-label="খোঁজা মুছে ফেলো">×</button></div>
    <div class="pd-list" id="pd-list"></div>
    <div class="pd-foot">
      <button class="pd-login" id="pd-login" type="button" style="display:none">Google দিয়ে লগইন করো</button>
      <button class="pd-out" id="pd-out" type="button">${PD_ICON.out}<span>লগআউট করো</span></button>
    </div></aside>`;
  document.body.appendChild(d);
  $('.pd-scrim', d).onclick = $('.pd-x', d).onclick = closeDrawer;
  $('#pd-new', d).onclick = () => { closeDrawer(); if (typeof window.startNewProject === 'function') window.startNewProject(); };
  $('#pd-inst', d).onclick = () => { closeDrawer(); if (window.PaperlyInstruction) window.PaperlyInstruction.open(); };
  window.addEventListener('paperly:instruction-changed', renderInstructionSub);
  $('#pd-backup', d).onclick = () => runBackup(true);
  $('#pd-legacy', d).onclick = () => { closeDrawer(); runLegacyRestore(); };
  $('#pd-login', d).onclick = leaveGuest;
  $('#pd-out', d).onclick = signOutFlow;
  $('#pd-search', d).oninput = () => {
    $('#pd-search-wrap', d).classList.toggle('has-q', !!$('#pd-search', d).value);
    renderList();
  };
  $('#pd-search-clear', d).onclick = () => {
    const inp = $('#pd-search', d); inp.value = '';
    $('#pd-search-wrap', d).classList.remove('has-q');
    renderList(); inp.focus();
  };
  // Focus trap while the drawer is open.
  d.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || !d.classList.contains('show')) return;
    const f = Array.from(d.querySelectorAll('button,input,[tabindex]:not([tabindex="-1"])'))
      .filter(el => !el.disabled && el.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !(window.paperlyEscDepth && window.paperlyEscDepth())) closeDrawer(); });
  return d;
}
function renderInstructionSub() {
  const el = $('#pd-inst-sub'); if (!el) return;
  const P = window.PaperlyInstruction; if (!P) { el.textContent = ''; return; }
  const t = P.getText();
  el.textContent = (P.isDefault() ? 'ডিফল্ট • ' : (t ? 'নিজের দেওয়া • ' : 'বন্ধ')) + (t ? t.replace(/\s*\n+\s*/g, ' · ') : '');
}
function renderDrawerHead() {
  const d = $('#paperly-drawer'); if (!d) return;
  $('#pd-av', d).innerHTML = G.guest ? PD_ICON.user : faceHtml(G.user);
  $('#pd-name', d).textContent = G.guest ? 'অতিথি' : (G.user ? (G.user.displayName || 'অ্যাকাউন্ট') : 'লগইন করা হয়নি');
  $('#pd-mail', d).textContent = G.guest ? GUEST_MSG : (G.user ? (G.user.email || '') : '');
  $('#pd-stat', d).textContent = statusText();
  const pill = $('#pd-pill', d), state = (G.guest || !G.user) ? 'off' : G.status === 'busy' ? 'busy' : G.status === 'err' ? 'err' : 'ok';
  pill.className = 'pd-pill' + (state === 'ok' ? '' : ' ' + state);
  $('#pd-pill-t', d).textContent = state === 'ok' ? 'চালু' : state === 'busy' ? 'হচ্ছে' : state === 'err' ? 'সমস্যা' : 'বন্ধ';
  renderInstructionSub();
  $('#pd-backup', d).style.display = G.user ? '' : 'none';
  $('#pd-out', d).style.display = G.user ? '' : 'none';
  $('#pd-login', d).style.display = G.guest ? '' : 'none';
  $('.pd-foot', d).style.display = (G.user || G.guest) ? '' : 'none';
  $('#pd-legacy', d).style.display = (G.user && G.legacyPending) ? '' : 'none';
}
let _drawerReturnFocus = null;
async function openDrawer() {
  const d = ensureDrawer();
  _drawerReturnFocus = document.activeElement;
  d.classList.add('show'); renderDrawerHead();
  setTimeout(() => { const x = $('.pd-x', d); if (x) x.focus(); }, 30);
  const list = $('#pd-list', d);
  if (G.guest) {
    $('#pd-search-wrap', d).style.display = 'none'; $('#pd-hist-head', d).style.display = 'none';
    list.innerHTML = '<div class="pd-empty">' + GUEST_MSG + '<br>ব্যাকআপ আর ইতিহাস পেতে যেকোনো সময় Google দিয়ে লগইন করো — তোমার API key আর এখনকার কাজ তোমার সাথেই যাবে।</div>';
    return;
  }
  if (!G.user) { $('#pd-search-wrap', d).style.display = 'none'; $('#pd-hist-head', d).style.display = 'none'; list.innerHTML = '<div class="pd-empty">সেটআপ মোডে লগইন চালু নেই।</div>'; return; }
  $('#pd-search-wrap', d).style.display = ''; $('#pd-hist-head', d).style.display = '';
  if (!G.ready) { list.innerHTML = '<div class="pd-empty">তোমার ব্যাকআপ সেটআপ করছি…</div>'; return; }
  if (G.index) renderList(); else list.innerHTML = '<div class="pd-empty">ইতিহাস আনছি…</div>';
  try { G.index = await T(serial(() => takePre('index', loadIndex)), 20000); renderList(); }
  catch (e) { if (!G.index) list.innerHTML = `<div class="pd-empty">${esc(explain(e))}</div>`; }
  T(pushHistory(liveTabs()), 60000).then(changed => { if (changed) renderList(); }).catch(() => {});   // list the current session too, without making the person wait
}
function closeDrawer() {
  const d = $('#paperly-drawer');
  if (d && d.classList.contains('show')) {
    d.classList.remove('show');
    if (_drawerReturnFocus && _drawerReturnFocus.focus) { try { _drawerReturnFocus.focus(); } catch (_) {} }
  }
}
const currentCid = () => { const tm = window.TAB_MANAGER; const a = tm && tm.getActive && tm.getActive(); return a && a.__cid; };
function dayLabel(t) {
  const d = new Date(t), n = new Date(), y = new Date(Date.now() - 864e5);
  return d.toDateString() === n.toDateString() ? 'আজ' : d.toDateString() === y.toDateString() ? 'গতকাল' : 'আগের';
}
function renderList() {
  const d = $('#paperly-drawer'); if (!d) return;
  const list = $('#pd-list', d), q = ($('#pd-search', d).value || '').trim().toLowerCase(), cur = currentCid();
  const rows = (G.index || []).filter(e => !q || String(e.title).toLowerCase().includes(q));
  const cnt = $('#pd-count', d); if (cnt) cnt.textContent = rows.length ? rows.length + 'টা সেশন' : '';
  if (!rows.length) { list.innerHTML = `<div class="pd-empty">${q ? 'মিলে এমন কোনো সেশন নেই।' : 'এখনো কোনো সেশন নেই। তুমি যা বানাবে সব নিজে থেকেই এখানে থাকবে।'}</div>`; return; }
  let last = '';
  list.innerHTML = rows.map(e => {
    const lab = dayLabel(e.updatedAt), head = lab !== last ? `<div class="pd-day">${esc(lab)}</div>` : ''; last = lab;
    const when = (lab === 'আগের' ? new Date(e.updatedAt).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' : '') +
      new Date(e.updatedAt).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
    return `${head}<div class="pd-row ${e.id === cur ? 'cur' : ''}" data-id="${esc(e.id)}" role="button" tabindex="0" aria-label="${esc(e.title)} খোলো">
      <span class="pd-tile ${e.id === cur ? '' : 'grey'}">${e.kind === 'slides' ? PD_ICON.slide : PD_ICON.doc}</span>
      <div class="pd-t"><b>${esc(e.title)}</b><small>${e.kind === 'slides' ? 'Slide · ' : ''}${esc(when)} · ${e.chats || 0}টা মেসেজ</small></div>
      ${e.id === cur ? '<span class="pd-cur">এখনকার</span>' : ''}
      <button class="pd-del" data-del type="button" title="ক্লাউড থেকে মুছে ফেলো" aria-label="মুছে ফেলো">${PD_ICON.trash}</button></div>`;
  }).join('');
  list.querySelectorAll('.pd-row').forEach(row => {
    const id = row.dataset.id;
    row.onclick = async ev => {
      if (ev.target.closest('[data-del]')) return;
      if (id === cur) return closeDrawer();
      // এখনকার কাজ ব্যাকআপ না হয়ে থাকলে পুরোনো সেশন খোলার আগে জিজ্ঞেস করো।
      const tm = window.TAB_MANAGER, active = tm && tm.getActive && tm.getActive();
      const hasWork = !!(active && ((active.chatHistory || []).length ||
        String(active.htmlContent || '').replace(/<[^>]*>/g, '').trim().length > 20));
      const unsaved = hasWork && !active.__cid && G.status !== 'ok';
      if (unsaved && !confirm('এখনকার কাজটা এখনো ব্যাকআপ হয়নি। পুরোনো সেশন খুললে এখনকার কাজটা হারিয়ে যেতে পারে — তবুও খুলবে?')) return;
      row.classList.add('loading');
      row.setAttribute('aria-busy', 'true');
      const small = row.querySelector('.pd-t small');
      const prevSmall = small ? small.textContent : '';
      if (small) small.textContent = 'খুলছি…';
      try { await openEntry(id); closeDrawer(); }
      catch (e) {
        row.classList.remove('loading'); row.removeAttribute('aria-busy');
        if (small) small.textContent = prevSmall;
        toast('খোলা যায়নি (' + (e.message || 'সমস্যা') + ')');
      }
    };
    row.onkeydown = ev => { if ((ev.key === 'Enter' || ev.key === ' ') && !ev.target.closest('[data-del]')) { ev.preventDefault(); row.onclick(ev); } };
    row.querySelector('[data-del]').onclick = async () => {
      if (!confirm('এই সেশনটা তোমার ক্লাউড ইতিহাস থেকে মুছে ফেলবে? এটা আর ফেরানো যাবে না।')) return;
      try { await deleteEntry(id); renderList(); } catch (e) { toast('মোছা যায়নি'); }
    };
  });
}
async function openEntry(id) {
  const known = (G.index || []).find(e => e.id === id), p = await readEntry(id, known && known.n), tm = window.TAB_MANAGER;
  // createTab() archives + REPLACES the current session (single-session model)
  const tab = tm.createTab(p.name, p.htmlContent, { chatHistory: p.chatHistory || [], attachedFiles: p.attachedFiles || {}, undoStack: [], redoStack: [],
    projectVersion: p.projectVersion || 0, photocopyMode: !!p.photocopyMode, slideDeck: p.slideDeck || null }, true);
  // Old backups still carry theme / format copies: ignore them and use what the person has selected NOW,
  // so an opened session looks and behaves like the current version of the app.
  const now = fn => { try { return typeof fn === 'function' ? fn() : undefined; } catch (_) { return undefined; } };
  const vis = now(window.getActivePDFVisualFormat), txt = now(window.getActivePDFTextFormat), lang = now(window.getActivePDFLanguageFormat);
  if (vis) tab.pdfVisualFormat = vis; if (txt) tab.pdfTextFormat = txt; if (lang) tab.pdfLanguageFormat = lang;
  tab.__cid = id;                        // further edits update THIS history entry instead of creating a duplicate
  tm.switchTo(tab.id);
  // Hook for the app: lets it re-render / upgrade the opened content with the current code.
  try { window.dispatchEvent(new CustomEvent('paperly:session-opened', { detail: { id, tabId: tab.id, savedAt: known && known.updatedAt } })); } catch (_) {}
}
async function deleteEntry(id) {
  await serial(async () => {
    const head = await getData(R.hist(id)), batch = G.fb.fs.writeBatch(G.db);
    if (head) for (let i = 0; i < head.n; i++) batch.delete(R.chunk(id, i));
    batch.delete(R.hist(id)); await batch.commit();
    await saveIndex((await loadIndex()).filter(e => e.id !== id));
  });
  delete G.hashes[id];
  ((window.TAB_MANAGER || {}).tabs || []).forEach(t => { if (t.__cid === id) delete t.__cid; });
}
async function signOutFlow() {
  closeDrawer();
  if (G.ready) await Promise.race([runBackup(false), new Promise(r => setTimeout(r, 10000))]);
  const ok = G.status === 'ok';
  const pick = await askChoice('লগআউট করবে?', (ok ? '' : 'তোমার সবশেষ বদলগুলো ব্যাকআপ করা যায়নি। ') +
    'লগআউট করলে এই device থেকে API key, ইতিহাস আর সেটিংস সরে যাবে। তোমার ক্লাউড ব্যাকআপ নিরাপদে থাকবে আর আবার লগইন করলেই ফিরে আসবে।',
    [{ label: 'লগআউট করো', value: true, cls: 'danger' }, { label: 'বাদ দাও', value: false }]);
  if (!pick) return;
  WIPE_KEYS.forEach(lsDel); await V.clearCache(); clearRuntimeKeys();
  try { await G.fb.auth.signOut(G.auth); } catch (_) {}
  location.reload();
}

// ---------- login / backup orchestration ----------
// Backup is automatic and always on for signed-in accounts: there is no setup screen, no passphrase and no off switch.
// If the cloud can't be reached the app still opens, and the backup engine keeps retrying by itself.
function continueAnyway() { closeGate(); setStatus('err', 'ক্লাউডে যোগাযোগ করছি…'); startEngine(); runBackup(false); }
async function setupBackupFlow() {
  let escaped = false;
  wait('তোমার ব্যাকআপ সেটআপ করছি…', { label: 'বেশি সময় লাগছে? চালিয়ে যাও (ব্যাকআপ আবার চেষ্টা করতে থাকবে)', fn: () => { escaped = true; continueAnyway(); } });
  try {
    if (await migrateLegacy(false)) { if (!escaped) { wait('ফিরিয়ে আনা সেটিংস চালু করছি…'); location.reload(); } return; }
    if (escaped) return;
    wait('তোমার ব্যাকআপ ফিরিয়ে আনছি…');
    if (await reconcileSettings()) { wait('ফিরিয়ে আনা সেটিংস চালু করছি…'); location.reload(); return; }
    G.reconciled = true;
    closeGate(); setStatus('busy'); startEngine(); runBackup(false);
  } catch (e) {
    if (escaped) return;
    console.warn('[cloud] backup setup failed', e);
    showError("ব্যাকআপ শুরু করা যায়নি", explain(e), setupBackupFlow, continueAnyway);
  }
}
async function afterLogin(user) {
  if (G.started && G.uid === user.uid) return;
  G.user = user; G.uid = user.uid; G.started = true;
  mountAvatar();
  const owner = lsGet('paperly_local_owner');
  if (owner && owner !== user.uid) { WIPE_KEYS.forEach(lsDel); clearRuntimeKeys(); await V.clearCache(); lsSet('paperly_local_owner', user.uid); location.reload(); return; }   // never mix two accounts' data
  lsSet('paperly_local_owner', user.uid);
  prefetchCloud();
  try {
    if (await ensureVault() === 'reload') { wait('খুলছি…'); location.reload(); return; }
  } catch (e) {
    console.warn('[cloud] encryption check failed', e); G.started = false;
    return showError("এনক্রিপশন দেখা যাচ্ছে না", explain(e), () => afterLogin(user), null, true);
  }
  G.ready = true;
  { const st = readSync(); if (!st.v5) { st.v5 = 1; if (st.secrets) st.secrets.hash = '__reupload'; writeSync(st); } }   // one-time: re-upload API keys as an encrypted copy
  { const st = readSync(); if (!st.v4) { st.v4 = 1; ['secrets', 'prefs'].forEach(g => { if (st[g]) st[g].hash = '__reupload'; }); writeSync(st); } }   // one-time: re-upload so the switches / full model settings are backed up
  { const st = readSync(); if (!st.v3) { st.v3 = 1; if (st.secrets) st.secrets.hash = '__reupload'; writeSync(st); } }   // one-time: re-upload API keys as plain text
  if (readSync().synced) { closeGate(); setStatus('busy'); startEngine(); runBackup(false); return; }   // known device: never make the person wait
  await setupBackupFlow();
}
async function boot() {
  const av = $('#paperly-avatar-btn'); if (av) av.onclick = () => openDrawer();
  if (!gate) return;
  if (isGuest()) return enterGuest();                           // Guest: Firebase is never even loaded → zero network contact with the backend
  if (!configured) return showUnconfigured();
    wait('আনছি…'); preloadGis();
  try { await loadFirebase(); } catch (e) { return showError("যোগাযোগ করা যাচ্ছে না", 'ক্লাউডে পৌঁছানো যায়নি। তোমার internet সংযোগ দেখো — অথবা অতিথি হিসেবে offline-এ চালাও।', boot, null, true); }
  // Finish a redirect-based sign-in (installed PWA / popup blocked) before listening for auth changes.
  let rr = null; G.verifying = true;
  try { rr = await G.fb.auth.getRedirectResult(G.auth); } catch (e) { G.verifying = false; showAuth('signin', 'লগইন হয়নি (' + (e.code || e.message) + ')।'); }
  const pendingRedirect = lsGet('paperly_redirect_pending'); lsDel('paperly_redirect_pending');
  if (rr && rr.user) { let mode = 'signin'; try { mode = sessionStorage.getItem('paperly_auth_intent') || 'signin'; } catch (_) {} await finishAuth(rr, mode); } else {
    G.verifying = false;
    if (pendingRedirect && !G.auth.currentUser) { showAuth('signin', 'Google লগইন app-এ ফিরে আসতে পারেনি। home-screen app আর অন্য app-এর ভেতরের browser-এ এমন হয়। site-টা Chrome/Safari-তে খুলে সেখানে লগইন করো।'); return listenAuth(true); }
  }
  listenAuth(false);
}
function listenAuth(keepMessage) {
  G.fb.auth.onAuthStateChanged(G.auth, user => {
    if (G.verifying) return;
    if (user) afterLogin(user);
    else if (G.holdAuthUi && Date.now() < G.holdAuthUi) return;     // we just showed a Sign in / Sign up hint — don't wipe it
    else { G.started = false; G.uid = null; G.user = null; G.ready = false; G.reconciled = false; G.session = null; V.clearCache(); clearRuntimeKeys(); setStatus('off'); if (keepMessage) { keepMessage = false; return; } showAuth('signin'); }
  });
}
boot();
