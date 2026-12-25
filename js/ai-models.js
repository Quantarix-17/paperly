// ========================================================================
// AI MODELS MANAGER - Manage AI model configurations, testing, and selection
// ========================================================================

let AI_MODELS_STATE = { version: 1, models: [], activeModelId: null };
let _aiModelsStorageAvailable = true;
let _draggedModelId = null;
let _pendingFailedModelSave = null;
let _removeMode = { active: false, selected: new Set() };
let _modelAddDialogOverlay = null;
let _infoDialogOverlay = null;

// ===== LOAD / SAVE STATE =====
function loadAIModelsState() {
  try {
    const raw = localStorage.getItem(AI_MODELS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.models)) {
        const models = parsed.models.map(m => m.status === 'testing' ? { ...m, status: 'idle', statusMessage: '' } : m);
        models.forEach(m => { if (m && m.status !== 'ok' && m.apiUrl) { const f = normalizeAIModelApiUrl(m.apiUrl, m.apiType, m.modelId); if (f.changed) m.apiUrl = f.url; } });
        AI_MODELS_STATE = { version: 1, models, activeModelId: parsed.activeModelId || (models[0] && models[0].id) || null };
      }
    }
  } catch (e) { console.error('Failed to load AI models state:', e); }
  _applyDailyModelReset();
  // Simple-key card may have rendered before models loaded: refresh it.
  if (typeof window !== 'undefined' && typeof window.paperlyRenderModelCards === 'function') {
    try { window.paperlyRenderModelCards(); } catch (_) {}
  }
}

// ===== DAILY RESET TO FIRST MODEL =====
const AI_MODEL_DAILY_RESET_KEY = 'aiModelDailyResetDate_v1';
function _applyDailyModelReset() {
  try {
    if (!AI_MODELS_STATE.models.length) return;
    const todayStr = new Date().toDateString();
    if (localStorage.getItem(AI_MODEL_DAILY_RESET_KEY) === todayStr) return;
    AI_MODELS_STATE.activeModelId = AI_MODELS_STATE.models[0].id;
    localStorage.setItem(AI_MODEL_DAILY_RESET_KEY, todayStr);
    saveAIModelsState();
  } catch (_) { /* best-effort only */ }
}

function saveAIModelsState() {
  try {
    const payload = JSON.stringify(AI_MODELS_STATE);
    localStorage.setItem(AI_MODELS_STORAGE_KEY, payload);
    _aiModelsStorageAvailable = localStorage.getItem(AI_MODELS_STORAGE_KEY) === payload;
    return _aiModelsStorageAvailable;
  } catch (e) { return false; }
}

// ===== GET ACTIVE MODEL =====
function getActiveAIModel() {
  if (!AI_MODELS_STATE.activeModelId) return null;
  return AI_MODELS_STATE.models.find(m => m.id === AI_MODELS_STATE.activeModelId) || null;
}

// A model entry without a key must never shadow an entry that has one:
// slide generation reset its locked config and then hit a keyless active
// entry, reporting "missing API key" while PDF generation (locked to the
// keyed decision model) worked in the same session. Resolve to a usable
// entry: the given/active one when it has a key, else a same-type keyed
// entry, else any keyed entry. Null only when no key exists anywhere.
function resolveUsableAIModel(cfg) {
  const list = AI_MODELS_STATE.models || [];
  const hasKey = m => !!(m && String(m.apiKey || '').trim());
  if (hasKey(cfg)) return cfg;
  const type = cfg ? resolveAIModelApiType(cfg) : '';
  return list.find(m => hasKey(m) && type && resolveAIModelApiType(m) === type)
      || list.find(hasKey) || cfg || null;
}
window.resolveUsableAIModel = resolveUsableAIModel;

// ===== ONE USABLE-GEMINI RESOLUTION (2026-12-25 hunt) =====
// Root cause of the false "Gemini API key পাওয়া যায়নি": entries that
// chat happily uses were invisible to the old lookup, which only
// accepted resolveAIModelApiType() === 'gemini'. That misses a keyed
// entry saved as apiType 'auto'/'openai' against Gemini's
// OpenAI-compatible endpoint (generativelanguage.googleapis.com/.../
// openai/... guesses 'openai'), an entry known only by its gemini-*
// modelId, and a remote-controlled entry. It also missed keys the
// keyguard holds only in sessionStorage (by entry id) while the
// in-state copy still has apiKey ''. Recognition is therefore by
// SHAPE, in two strengths:
//   2 (strong) apiType 'gemini', generativelanguage.googleapis.com
//      host on ANY path, or _remoteControlled — certainly Gemini.
//   1 (weak)   modelId starting 'gemini-' only — probably Gemini,
//      but could be a third-party gateway, so it never outranks a
//      strong entry's key.
// Keys are read in-memory only: never logged, never written back.
function geminiModelShape(m) {
  if (!m || typeof m !== 'object') return 0;
  const type = String(m.apiType || '').trim().toLowerCase();
  let host = '';
  try { host = new URL(completeAIBareUrl(m.apiUrl || '')).hostname.toLowerCase(); } catch (_) {}
  if (type === 'gemini' || m._remoteControlled ||
      /(^|\.)generativelanguage\.googleapis\.com$/.test(host)) return 2;
  const id = String(m.modelId || '').trim().toLowerCase().replace(/^models\//, '');
  return /^gemini-/.test(id) ? 1 : 0;
}
function isGeminiShapedAIModel(m) { return geminiModelShape(m) > 0; }
function _sessionModelKeys() {
  try {
    const kg = (typeof window !== 'undefined') && window.__paperlyKeyguard;
    const map = kg && typeof kg.rt === 'function' ? kg.rt() : null;
    return (map && typeof map === 'object') ? map : null;
  } catch (_) { return null; }
}
// Effective key for an entry: its own, else the keyguard session copy
// keyed by entry id. Whitespace/zero-width paste artefacts stripped
// (the Gemini branch puts the key in the URL, where they would break it).
function effectiveAIModelKey(m, sessionKeys) {
  const clean = v => String(v || '').replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, '');
  const own = clean(m && m.apiKey);
  if (own) return own;
  const map = sessionKeys === undefined ? _sessionModelKeys() : sessionKeys;
  return (m && m.id && map) ? clean(map[m.id]) : '';
}
// Native Gemini URL for a model id. An already-correct v1beta
// generateContent URL is kept; anything else (OpenAI-compatible path,
// foreign/missing host, stale model in the path, embedded ?key=) is
// normalized to the canonical native endpoint Decision 2 needs.
function paperlyNativeGeminiUrl(rawUrl, modelId) {
  const id = String(modelId || '').trim().replace(/^models\//i, '');
  const canonical = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(id) + ':generateContent';
  if (!id) return canonical;
  try {
    const u = new URL(completeAIBareUrl(rawUrl || ''));
    if (/(^|\.)generativelanguage\.googleapis\.com$/i.test(u.hostname)) {
      const f = normalizeAIModelApiUrl(u.toString(), 'gemini', id);
      const fu = new URL(f.url);
      fu.searchParams.delete('key');
      if (fu.pathname === '/v1beta/models/' + id + ':generateContent') return fu.toString();
    }
  } catch (_) {}
  return canonical;
}
// The single usable keyed-Gemini resolution. Decision routing and its
// unavailable-reason both go through this (via decision-model.js), so
// they can never disagree about whether a Gemini key exists.
// Preference: strong shape over weak, proven-ok status over a stale
// সমস্যা entry, then the active entry, then list order. Returns a
// synthesized COPY (apiType 'gemini', native URL, effective key) —
// state entries are never mutated. Null only when no keyed
// Gemini-shaped entry exists anywhere.
function findGeminiModelConfig() {
  const list = AI_MODELS_STATE.models || [];
  const sessionKeys = _sessionModelKeys();
  const activeId = AI_MODELS_STATE.activeModelId;
  const candidates = list
    .map((m, i) => ({ m, i, shape: geminiModelShape(m), key: effectiveAIModelKey(m, sessionKeys) }))
    .filter(c => c.shape > 0 && c.key);
  candidates.sort((a, b) =>
    (b.shape - a.shape) ||
    ((b.m.status === 'ok') - (a.m.status === 'ok')) ||
    ((b.m.id === activeId) - (a.m.id === activeId)) ||
    (a.i - b.i));
  if (!candidates.length) return null;
  const pick = candidates[0];
  return Object.assign({}, pick.m, {
    apiType: 'gemini',
    apiKey: pick.key,
    apiUrl: paperlyNativeGeminiUrl(pick.m.apiUrl, pick.m.modelId)
  });
}

function generateModelId() {
  return 'model_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ===== SET ACTIVE MODEL =====
function setActiveAIModel(id) {
  if (id === '__add_new__') {
    if (typeof openAIModelsModal === 'function') openAIModelsModal();
    if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
    return;
  }
  if (!AI_MODELS_STATE.models.some(m => m.id === id)) {
    // Invalid/stale id (deleted model, empty select): never point active
    // at nothing — keep the current model and re-sync the UI.
    if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
    return;
  }
  AI_MODELS_STATE.activeModelId = id;
  saveAIModelsState();
  if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  const m = getActiveAIModel();
  if (m && typeof displayToastNotification === 'function') {
    const dn = aiModelDisplayName(m);
    displayToastNotification(`এখন এই model চলবে: ${dn}${m.modelId && m.modelId !== dn ? ' (' + m.modelId + ')' : ''}`);
  }
}

// ===== DELETE MODEL =====
async function deleteAIModel(id) {
  const m = AI_MODELS_STATE.models.find(x => x.id === id);
  if (!m) return;
  // In-app confirmation, not native confirm(): the native dialog is
  // invisible in some embedded/automated browsers, so the tap looked
  // like it did nothing at all.
  const ok = typeof window.paperlyConfirmDialog === 'function'
    ? await window.paperlyConfirmDialog(`"${m.name}" model-টা মুছে ফেলবে?`, 'মুছে ফেললে এই entry-র API key-ও চলে যাবে।', 'মুছে ফেলো')
    : confirm(`"${m.name}" model-টা মুছে ফেলবে?`);
  if (!ok) return;
  AI_MODELS_STATE.models = AI_MODELS_STATE.models.filter(x => x.id !== id);
  if (AI_MODELS_STATE.activeModelId === id) {
    AI_MODELS_STATE.activeModelId = AI_MODELS_STATE.models.length ? AI_MODELS_STATE.models[0].id : null;
  }
  saveAIModelsState();
  if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  if (typeof displayToastNotification === 'function') displayToastNotification(`"${m.name}" মুছে ফেলা হয়েছে`);
}

// ========================================================================
// UNIVERSAL MODEL ADAPTER
// ========================================================================
const AI_API_TYPES = ['auto', 'openai', 'gemini', 'anthropic', 'ollama'];
const AI_ADAPTER_VERSION = 'v4-local-network-access';
window.AI_ADAPTER_VERSION = AI_ADAPTER_VERSION;

function _aiIsLocalHost(h) {
  h = String(h || '').toLowerCase();
  return h === 'localhost' || h === '0.0.0.0' || h === '[::1]' || h.endsWith('.local') ||
    /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);
}

function completeAIBareUrl(raw) {
  const s = String(raw || '').trim().replace(/^["'`]+|["'`,;]+$/g, '');
  if (!s || /^https?:\/\//i.test(s)) return s;
  const host = s.split(/[/:?#]/)[0];
  return (_aiIsLocalHost(host) ? 'http://' : 'https://') + s;
}

function guessAIApiTypeFromUrl(url) {
  let u; try { u = new URL(url); } catch (_) { return 'openai'; }
  const h = u.hostname.toLowerCase(), p = u.pathname.toLowerCase().replace(/\/+$/, '');
  if (/(^|\.)generativelanguage\.googleapis\.com$/.test(h) && !/\/openai(\/|$)/.test(p)) return 'gemini';
  if (/:(stream)?generatecontent$/.test(p)) return 'gemini';
  if (/(^|\.)anthropic\.com$/.test(h) || /\/messages$/.test(p)) return 'anthropic';
  if (/\/api\/(chat|generate)$/.test(p)) return 'ollama';
  return 'openai';
}

function resolveAIModelApiType(cfg) {
  const t = cfg && cfg.apiType;
  if (t === 'gemini' || t === 'openai' || t === 'anthropic' || t === 'ollama') return t;
  return guessAIApiTypeFromUrl(completeAIBareUrl(cfg && cfg.apiUrl));
}

function autoModelName(f) {
  if (f && f.modelId) return f.modelId;
  let host = '';
  try { host = new URL(completeAIBareUrl(f && f.apiUrl)).host; } catch (_) {}
  return host ? `${host}-এর model` : 'নিজের model';
}

function _aiParseJsonObject(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  const s = String(v == null ? '' : v).trim();
  if (!s) return null;
  try { const o = JSON.parse(s); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : null; } catch (_) { return null; }
}

function _aiTextOf(content) {
  if (!Array.isArray(content)) return String(content == null ? '' : content);
  return content.map(p => typeof p === 'string' ? p : (p && p.type === 'text' ? String(p.text || '') : '')).join('');
}

function _aiSplitDataUrl(url) {
  const m = /^data:([^;]+);base64,(.*)$/s.exec(String(url || ''));
  return m ? { mime: m[1], data: m[2] } : null;
}

function _aiNetworkHint(url) {
  try {
    const u = new URL(url);
    const pageIsHttps = typeof location !== 'undefined' && location.protocol === 'https:';
    if (pageIsHttps && u.protocol === 'http:' && !/^(localhost|127\.|\[::1\])/.test(u.hostname)) {
      return ' পরামর্শ: এই page HTTPS, কিন্তু URL-টা http:// — browser এটা আটকে দেয়। https URL/tunnel ব্যবহার করো, অথবা app-টা http দিয়ে খোলো।';
    }
    if (_aiIsLocalHost(u.hostname)) return ' পরামর্শ: তোমার computer-এর server-টা চলছে তো? এই page থেকে CORS অনুমতি দিয়েছে তো? না হলে local-proxy.js চালিয়ে ওর ঠিকানাটা ব্যবহার করো (app-এর সাথে দেওয়া নির্দেশনা দেখো)।';
  } catch (_) {}
  return '';
}

function _aiLocalFetchOpts(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    if (h === 'localhost' || h === '[::1]' || /^127\./.test(h)) return { targetAddressSpace: 'loopback' };
    if (_aiIsLocalHost(h)) return { targetAddressSpace: 'local' };
  } catch (_) {}
  return {};
}

async function _aiExplainNetworkFailure(url) {
  let u; try { u = new URL(url); } catch (_) { return ''; }
  const sync = _aiNetworkHint(url);
  if (/HTTPS but the URL is http|এই page HTTPS/.test(sync)) return sync;
  try {
    await fetch(u.origin + '/', Object.assign({ mode: 'no-cors', signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined }, _aiLocalFetchOpts(url)));
    return ' Server চলছে ঠিকই, কিন্তু browser ওর উত্তর আটকে দিয়েছে (CORS বা local network-এর অনুমতি)। সমাধান:  node local-proxy.js ' + u.origin + '  চালিয়ে http://127.0.0.1:31416 ব্যবহার করো; browser local device-এর অনুমতি চাইলে Allow বেছে নাও।';
  } catch (_) {
    return _aiIsLocalHost(u.hostname) ? ' ' + u.origin + ' থেকে কোনো উত্তর আসেনি। হয় server-টা চলছে না / port-টা ভুল, নয়তো এই browser এই website-এর জন্য "Local network access" আটকে দিয়েছে (Chrome: address bar-এর পাশের lock icon > Site settings > Local network access > Allow, তারপর reload করো)। Safari এটা পুরোপুরি আটকে দেয় — Chrome বা Edge ব্যবহার করো।' : sync;
  }
}

function buildAIRequestHeaders(cfg, type) {
  const h = { 'Content-Type': 'application/json' };
  const key = (typeof _cleanApiKeyForHeader === 'function') ? _cleanApiKeyForHeader(cfg) : String((cfg && cfg.apiKey) || '').trim();
  const auth = (cfg && cfg.authType) || 'auto';
  if (type === 'anthropic') {
    if (key && auth !== 'none') { if (auth === 'bearer') h['Authorization'] = 'Bearer ' + key; else h['x-api-key'] = key; }
    h['anthropic-version'] = '2023-06-01';
    h['anthropic-dangerous-direct-browser-access'] = 'true';
  } else if (key && auth !== 'none') {
    if (auth === 'x-api-key') h['x-api-key'] = key;
    else if (auth === 'api-key') h['api-key'] = key;
    else h['Authorization'] = 'Bearer ' + key;
  }
  const extra = _aiParseJsonObject(cfg && cfg.extraHeaders);
  if (extra) Object.keys(extra).forEach(k => { if (extra[k] != null) h[k] = String(extra[k]); });
  return h;
}

function buildAIRequest(cfg, type, messages, o = {}) {
  const headers = buildAIRequestHeaders(cfg, type);
  const modelId = String(cfg.modelId || '').trim();
  const temp = typeof o.temperature === 'number' ? o.temperature : undefined;
  let body;
  if (type === 'anthropic') {
    const sys = messages.filter(m => m.role === 'system').map(m => _aiTextOf(m.content)).filter(Boolean).join('\n\n');
    const msgs = messages.filter(m => m.role !== 'system').map(m => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: Array.isArray(m.content) ? m.content.flatMap(p => {
        if (!p) return [];
        if (p.type === 'text') return [{ type: 'text', text: String(p.text || '') }];
        if (p.type === 'image_url') {
          const d = _aiSplitDataUrl(p.image_url && p.image_url.url);
          return d ? [{ type: 'image', source: { type: 'base64', media_type: d.mime, data: d.data } }] : [];
        }
        return [];
      }) : String(m.content == null ? '' : m.content)
    }));
    body = { max_tokens: o.maxTokens || 8192, messages: msgs };
    if (modelId) body.model = modelId;
    if (sys) body.system = sys;
    if (temp !== undefined) body.temperature = temp;
  } else if (type === 'ollama') {
    body = {
      stream: false,
      messages: messages.map(m => {
        const out = { role: m.role, content: _aiTextOf(m.content) };
        if (Array.isArray(m.content)) {
          const imgs = m.content.filter(p => p && p.type === 'image_url').map(p => _aiSplitDataUrl(p.image_url && p.image_url.url)).filter(Boolean).map(d => d.data);
          if (imgs.length) out.images = imgs;
        }
        return out;
      })
    };
    if (modelId) body.model = modelId;
    const opts = {};
    if (temp !== undefined) opts.temperature = temp;
    if (o.maxTokens) opts.num_predict = o.maxTokens;
    if (Object.keys(opts).length) body.options = opts;
    if (o.json) body.format = 'json';
  } else {
    body = { messages };
    if (modelId) body.model = modelId;
    if (temp !== undefined) body.temperature = temp;
    if (o.json) body.response_format = { type: 'json_object' };
    if (o.maxTokens) body.max_tokens = o.maxTokens;
    if (o.fastParams) Object.assign(body, o.fastParams);
  }
  const extra = _aiParseJsonObject(cfg.extraBody);
  if (extra) Object.keys(extra).forEach(k => { if (extra[k] === null) delete body[k]; else body[k] = extra[k]; });
  return { url: String(cfg.apiUrl || '').trim(), headers, body };
}

function _aiNormContent(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(p => typeof p === 'string' ? p : (p && typeof p.text === 'string' ? p.text : '')).join('');
  return c == null ? '' : String(c);
}

function extractAIResponseText(data, depth = 0) {
  if (data == null || depth > 3) return null;
  if (typeof data === 'string') return { content: data, finishReason: 'stop' };
  if (Array.isArray(data)) {
    const first = data[0];
    if (first && typeof first === 'object') return extractAIResponseText(first, depth + 1);
    return typeof first === 'string' ? { content: first, finishReason: 'stop' } : null;
  }
  if (typeof data !== 'object') return null;
  const ch = Array.isArray(data.choices) ? data.choices[0] : null;
  if (ch) {
    const c = ch.message ? ch.message.content : (ch.delta ? ch.delta.content : undefined);
    return { content: _aiNormContent(c != null ? c : ch.text), finishReason: ch.finish_reason || 'stop' };
  }
  if (Array.isArray(data.content)) {
    return { content: data.content.filter(p => p && p.type === 'text').map(p => p.text || '').join(''), finishReason: data.stop_reason === 'max_tokens' ? 'length' : 'stop' };
  }
  if (data.message && data.message.content != null) {
    return { content: _aiNormContent(data.message.content), finishReason: data.done_reason === 'length' ? 'length' : 'stop' };
  }
  if (typeof data.response === 'string') return { content: data.response, finishReason: data.done_reason === 'length' ? 'length' : 'stop' };
  if (typeof data.output_text === 'string') return { content: data.output_text, finishReason: 'stop' };
  if (Array.isArray(data.output)) {
    const t = data.output.flatMap(it => Array.isArray(it && it.content) ? it.content : []).map(p => (p && typeof p.text === 'string') ? p.text : '').join('');
    return { content: t, finishReason: 'stop' };
  }
  if (Array.isArray(data.candidates) && data.candidates.length) {
    const parts = (data.candidates[0].content && data.candidates[0].content.parts) || [];
    return { content: parts.map(p => p.text || '').join(''), finishReason: data.candidates[0].finishReason === 'MAX_TOKENS' ? 'length' : 'stop' };
  }
  for (const k of ['text', 'result', 'answer', 'reply', 'output', 'generated_text', 'completion', 'content']) {
    if (typeof data[k] === 'string') return { content: data[k], finishReason: 'stop' };
  }
  if (data.data && typeof data.data === 'object') return extractAIResponseText(data.data, depth + 1);
  if (typeof data.data === 'string') return { content: data.data, finishReason: 'stop' };
  return null;
}

function parseAIResponseText(raw) {
  const t = String(raw == null ? '' : raw).trim();
  if (!t) return null;
  let parsed; try { parsed = JSON.parse(t); } catch (_) { parsed = undefined; }
  if (parsed !== undefined) return extractAIResponseText(parsed);
  let acc = '', fin = 'stop', any = false;
  for (let line of t.split(/\r?\n/)) {
    line = line.trim();
    if (!line) continue;
    if (line.startsWith('data:')) line = line.slice(5).trim(); else if (line[0] !== '{') continue;
    if (!line || line === '[DONE]') continue;
    let j; try { j = JSON.parse(line); } catch (_) { continue; }
    let piece = '';
    const ch = Array.isArray(j.choices) ? j.choices[0] : null;
    if (ch) { piece = (ch.delta && ch.delta.content != null) ? ch.delta.content : ((ch.message && ch.message.content) || ch.text || ''); if (ch.finish_reason) fin = ch.finish_reason; }
    else if (j.delta && typeof j.delta.text === 'string') piece = j.delta.text;
    else if (j.message && typeof j.message.content === 'string') piece = j.message.content;
    else if (typeof j.response === 'string') piece = j.response;
    else if (Array.isArray(j.candidates) && j.candidates[0] && j.candidates[0].content) piece = (j.candidates[0].content.parts || []).map(p => p.text || '').join('');
    piece = _aiNormContent(piece);
    if (piece) { acc += piece; any = true; }
  }
  return any ? { content: acc, finishReason: fin } : null;
}

async function fetchAIModelList(cfg) {
  const type = resolveAIModelApiType(cfg);
  let u; try { u = new URL(completeAIBareUrl(cfg.apiUrl)); } catch (_) { throw new Error('API URL-টা ঠিক নেই।'); }
  const path = u.pathname.replace(/\/+$/, '');
  let listUrl;
  if (type === 'ollama') listUrl = u.origin + '/api/tags';
  else if (type === 'anthropic') listUrl = u.origin + '/v1/models';
  else if (type === 'gemini') listUrl = u.origin + '/v1beta/models?pageSize=200&key=' + encodeURIComponent(String(cfg.apiKey || '').trim());
  else listUrl = u.origin + (path.replace(/\/(chat\/completions|completions|responses|messages|embeddings)$/i, '') || '/v1') + '/models';
  const headers = type === 'gemini' ? {} : buildAIRequestHeaders(cfg, type);
  delete headers['Content-Type'];
  let res;
  try { res = await fetch(listUrl, Object.assign({ headers, signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined }, _aiLocalFetchOpts(listUrl))); }
  catch (e) { throw new Error(u.origin + '-এ পৌঁছানো যায়নি।' + await _aiExplainNetworkFailure(u.href)); }
  if (!res.ok) throw new Error(`Model-এর তালিকা চাইতে server HTTP ${res.status} উত্তর দিয়েছে।`);
  const j = await res.json();
  const arr = Array.isArray(j) ? j : (j.data || j.models || j.results || []);
  const ids = (Array.isArray(arr) ? arr : []).map(x => typeof x === 'string' ? x : (type === 'gemini' && Array.isArray(x.supportedGenerationMethods) && !x.supportedGenerationMethods.includes('generateContent') ? '' : (x.id || x.name || x.model || '')))
    .filter(Boolean).map(s => String(s).replace(/^models\//, ''));
  return Array.from(new Set(ids));
}

function _aiChatCapableFirst(ids) {
  return (ids || []).filter(id => !/embed|whisper|tts|rerank|moderat|dall-?e|stable-?diffusion|image-gen/i.test(id));
}

function _aiMapTypeName(v) {
  const s = String(v || '').toLowerCase();
  if (/gemini|google/.test(s)) return 'gemini';
  if (/anthropic|claude/.test(s)) return 'anthropic';
  if (/ollama/.test(s)) return 'ollama';
  if (/openai|compat|groq|openrouter|deepseek|together|mistral|lmstudio|litellm/.test(s)) return 'openai';
  return '';
}

function coerceImportedModel(m) {
  if (!m || typeof m !== 'object') return null;
  const pick = (...ks) => { for (const k of ks) if (m[k] != null && typeof m[k] !== 'object' && String(m[k]).trim() !== '') return String(m[k]).trim(); return ''; };
  const out = Object.assign({}, m);
  out.apiUrl = completeAIBareUrl(pick('apiUrl', 'api_url', 'baseUrl', 'base_url', 'baseURL', 'url', 'endpoint'));
  out.apiKey = pick('apiKey', 'api_key', 'apikey', 'key', 'token').replace(/^Bearer\s+/i, '');
  out.modelId = pick('modelId', 'model_id', 'model', 'modelName', 'model_name');
  out.name = pick('name', 'label', 'title');
  const at = pick('authType', 'auth_type');
  if (at) out.authType = at;
  const hdr = m.extraHeaders != null ? m.extraHeaders : m.headers;
  if (hdr != null && hdr !== '') out.extraHeaders = typeof hdr === 'string' ? hdr : JSON.stringify(hdr);
  const bdy = m.extraBody != null ? m.extraBody : m.extra_body;
  if (bdy != null && bdy !== '') out.extraBody = typeof bdy === 'string' ? bdy : JSON.stringify(bdy);
  const t = pick('apiType', 'api_type', 'type', 'provider');
  out.apiType = AI_API_TYPES.includes(t) && t !== 'auto' ? t : _aiMapTypeName(t);
  return out;
}

function parseModelPasteText(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    const first = Array.isArray(j) ? j[0] : (Array.isArray(j && j.models) ? j.models[0] : j);
    const c = coerceImportedModel(first);
    if (c && c.apiUrl) return c;
  } catch (_) {}
  const out = {};
  if (/\bcurl\s/i.test(raw)) {
    const flat = raw.replace(/\\\r?\n/g, ' ');
    let url = (flat.match(/https?:\/\/[^\s'"\\]+/) || [])[0] || '';
    try {
      const u = new URL(url);
      const k = u.searchParams.get('key');
      if (k) { out.apiKey = k; u.searchParams.delete('key'); url = u.toString().replace(/\?$/, ''); }
    } catch (_) {}
    out.apiUrl = url;
    let m;
    if ((m = /authorization:\s*bearer\s+([^\s'"]+)/i.exec(flat))) out.apiKey = m[1];
    if ((m = /x-api-key:\s*([^\s'"]+)/i.exec(flat))) { out.apiKey = m[1]; out.authType = 'x-api-key'; }
    if ((m = /(?:^|['"\s])api-key:\s*([^\s'"]+)/i.exec(flat))) { out.apiKey = m[1]; out.authType = 'api-key'; }
    if ((m = /x-goog-api-key:\s*([^\s'"]+)/i.exec(flat))) out.apiKey = m[1];
    if ((m = /"model"\s*:\s*"([^"]+)"/.exec(flat))) out.modelId = m[1];
    else if ((m = /\/models\/([^/:?]+)/.exec(url))) out.modelId = m[1];
    const extra = {}; const re = /-H\s+(['"])(.*?)\1/g;
    while ((m = re.exec(flat))) {
      const i = m[2].indexOf(':'); if (i < 1) continue;
      const k = m[2].slice(0, i).trim(), v = m[2].slice(i + 1).trim();
      if (!/^(content-type|authorization|x-api-key|api-key|x-goog-api-key|accept|user-agent)$/i.test(k)) extra[k] = v;
    }
    if (Object.keys(extra).length) out.extraHeaders = JSON.stringify(extra);
    out.apiType = '';
    return out.apiUrl ? out : null;
  }
  let kv = 0;
  raw.split(/\r?\n/).forEach(line => {
    if (/^\s*https?:\/\//i.test(line)) return;
    const m = /^\s*(?:export\s+)?["']?([A-Za-z][\w .\-]*?)["']?\s*[=:]\s*["']?(.+?)["']?\s*,?\s*$/.exec(line);
    if (!m) return;
    const k = m[1].toLowerCase().replace(/[\s_.\-]+/g, ''), v = m[2].trim();
    if (/(base|api)?url$|endpoint$/.test(k)) { out.apiUrl = v; kv++; }
    else if (/apikey$|token$|secret$|^key$/.test(k)) { out.apiKey = v.replace(/^Bearer\s+/i, ''); kv++; }
    else if (/model(id|name)?$/.test(k)) { out.modelId = v; kv++; }
    else if (/^(name|label)$/.test(k)) { out.name = v; kv++; }
    else if (/^(type|apitype|provider)$/.test(k)) { out.apiType = _aiMapTypeName(v); kv++; }
  });
  if (kv && out.apiUrl) { out.apiUrl = completeAIBareUrl(out.apiUrl); return out; }
  const rest = [];
  raw.split(/[\s,|;]+/).filter(Boolean).forEach(tok => {
    const t = tok.replace(/^["'`]+|["'`]+$/g, '');
    if (!out.apiUrl && (/^https?:\/\//i.test(t) || /^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/\S*)?$/i.test(t) || /^[\w-]+(\.[\w-]+)+(:\d+)?\/\S*$/.test(t))) out.apiUrl = completeAIBareUrl(t);
    else if (!out.apiKey && (/^(sk-|sk_|AIza|gsk_|xai-|pplx-|nvapi-|hf_|csk-|r8_)/.test(t) || /^[A-Za-z0-9._\-]{28,}$/.test(t))) out.apiKey = t;
    else rest.push(t);
  });
  if (!out.modelId && rest.length) out.modelId = rest[0];
  return out.apiUrl ? out : null;
}

function _normalizeGeminiApiUrl(original, modelId) {
  const same = { url: original, changed: false };
  let u;
  try { u = new URL(original); } catch (_) { return same; }
  if (!/(^|\.)generativelanguage\.googleapis\.com$/i.test(u.hostname)) return same;
  const path = u.pathname.replace(/\/+$/, '');
  const lower = path.toLowerCase();
  const id = String(modelId || '').trim().replace(/^models\//i, '');
  let newPath = null;
  if (/:generatecontent$/.test(lower)) { if(id && /\/models\/[^/:]+:generatecontent$/i.test(path)){newPath=path.replace(/\/models\/[^/:]+(:generateContent)$/i,'/models/'+id+'$1'); if(newPath===path) return same;} else return same; }
  if (/:streamgeneratecontent$/.test(lower)) { newPath = path.replace(/:streamGenerateContent$/i, ':generateContent'); u.searchParams.delete('alt'); }
  else if (/\/openai(\/|$)/.test(lower)) { if (id) newPath = `/v1beta/models/${id}:generateContent`; }
  else if (/\/models\/[^/:]+$/.test(lower)) newPath = path + ':generateContent';
  else if (!path || /^\/v1(beta)?$/.test(lower) || /^\/v1(beta)?\/models$/.test(lower)) {
    if (id) newPath = `${path.replace(/\/models$/i, '') || '/v1beta'}/models/${id}:generateContent`;
  }
  if (!newPath) return same;
  u.pathname = newPath;
  return { url: u.toString(), changed: true };
}

function normalizeAIModelApiUrl(rawUrl, apiType, modelId) {
  const trimmed = String(rawUrl || '').trim();
  const original = completeAIBareUrl(trimmed);
  const same = { url: original, changed: original !== trimmed };
  if (!original) return same;
  const type = resolveAIModelApiType({ apiType, apiUrl: original });
  if (type === 'gemini') { const g = _normalizeGeminiApiUrl(original, modelId); return g.changed ? g : same; }
  let u;
  try { u = new URL(original); } catch (_) { return same; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return same;
  const path = u.pathname.replace(/\/+$/, '');
  const lower = path.toLowerCase();
  if (type === 'anthropic') {
    if (/\/messages$/.test(lower)) return same;
    if (!path || /^\/v\d+$/.test(lower)) { u.pathname = (path || '/v1') + '/messages'; return { url: u.toString(), changed: true }; }
    return same;
  }
  if (type === 'ollama') {
    if (/\/api\/(chat|generate)$/.test(lower)) return same;
    if (!path || lower === '/api') { u.pathname = '/api/chat'; return { url: u.toString(), changed: true }; }
    return same;
  }
  if (/\/(chat\/completions|completions|responses|messages|embeddings)$/.test(lower) || /:(stream)?generatecontent$/.test(lower)) return same;
  let newPath = null;
  if (!path) newPath = '/v1/chat/completions';
  else if (/\/chat$/.test(lower)) newPath = path + '/completions';
  else {
    const last = lower.split('/').pop();
    if (/^v\d+[a-z]*\d*$/.test(last) || last === 'openai') newPath = path + '/chat/completions';
  }
  if (!newPath) return same;
  u.pathname = newPath;
  return { url: u.toString(), changed: true };
}

// ===== TEST MODEL CONNECTION =====
async function _testWithModelAutoPick(cfg) {
  let r = await _testAIModelConnectionOnce(cfg);
  const type = resolveAIModelApiType(cfg);
  if (!r.ok && /HTTP (401|403)\b/.test(r.message) && String(cfg.apiKey || '').trim() && type === 'openai' && (!cfg.authType || cfg.authType === 'auto')) {
    for (const alt of ['api-key', 'x-api-key']) {
      cfg.authType = alt;
      const r2 = await _testAIModelConnectionOnce(cfg);
      if (r2.ok) return Object.assign({}, r2, { message: `${r2.message} — "${alt}" auth header ব্যবহার করা হয়েছে` });
    }
    cfg.authType = 'auto';
  }
  if (!r.ok && !String(cfg.modelId || '').trim() && /HTTP (400|404|422)\b|model/i.test(r.message)) {
    let ids = [];
    try { ids = _aiChatCapableFirst(await fetchAIModelList(cfg)).slice(0, 4); } catch (_) {}
    for (const id of ids) {
      cfg.modelId = id;
      const r2 = await _testAIModelConnectionOnce(cfg);
      if (r2.ok) return Object.assign({}, r2, { message: `${r2.message} — model নিজে বেছে নেওয়া হয়েছে: ${id}` });
    }
    cfg.modelId = '';
  }
  return r;
}

async function testAIModelConnection(cfg) {
  if (!cfg) return _testAIModelConnectionOnce(cfg);
  cfg.apiUrl = completeAIBareUrl(cfg.apiUrl);
  const original = String(cfg.apiUrl || '').trim();
  let typeNote = '';
  if (!cfg.apiType || cfg.apiType === 'auto') {
    cfg.apiType = resolveAIModelApiType(cfg);
    typeNote = ` — ধরন বোঝা গেছে: ${cfg.apiType}`;
  } else if (cfg.apiType !== 'gemini' && /generativelanguage\.googleapis\.com/i.test(original) && /:(stream)?generatecontent/i.test(original)) {
    cfg.apiType = 'gemini';
    typeNote = ' — ধরন Gemini করে দেওয়া হয়েছে (URL-টা Gemini-র)';
  }
  const fixed = normalizeAIModelApiUrl(original, cfg.apiType, cfg.modelId);
  if (!fixed.changed) {
    const r0 = await _testWithModelAutoPick(cfg);
    return typeNote && r0.ok ? Object.assign({}, r0, { message: r0.message + typeNote }) : r0;
  }
  cfg.apiUrl = fixed.url;
  const r = await _testWithModelAutoPick(cfg);
  if (r.ok) return Object.assign({}, r, { urlFixed: true, message: `${r.message} — URL নিজে ঠিক করা হয়েছে${typeNote}` });
  cfg.apiUrl = original;
  const r2 = await _testWithModelAutoPick(cfg);
  if (r2.ok) return r2;
  cfg.apiUrl = fixed.url;
  return Object.assign({}, r, { message: `${r.message} (URL নিজে পূরণ করা হয়েছে)` });
}

async function _testAIModelConnectionOnce(cfg) {
  if (cfg?.apiType === 'gemini') {
    const geminiUrl = cfg.apiUrl.endsWith('?key=') ? cfg.apiUrl : cfg.apiUrl + (cfg.apiUrl.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(cfg.apiKey);
    try {
      const response = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
          generationConfig: { temperature: 0 }
        })
      });
      if (!response.ok) {
        let detail = '';
        try { const j = await response.json(); detail = j.error?.message || JSON.stringify(j); } catch (e) { try { detail = await response.text(); } catch (e2) {} }
        let hint = '';
        if (/api key not valid|api_key_invalid|invalid api key/i.test(detail)) hint = ' — পরামর্শ: Gemini বলছে API key-টা ঠিক নেই; key-টা দেখো।';
        else if (/invalid json payload|unknown name|cannot find field/i.test(detail)) hint = ' — পরামর্শ: এই URL-টা OpenAI-compatible ঠিকানার মতো লাগছে, আসল Gemini ঠিকানা না।';
        else if (/is not found|not supported for generatecontent|not found for api version/i.test(detail)) hint = ' — পরামর্শ: Model ID-টা দেখো (আর URL-এ models/<model-id>:generateContent আছে কিনা দেখো)।';
        return { ok: false, message: `HTTP ${response.status}: ${detail || 'আর কোনো তথ্য পাওয়া যায়নি'}${hint}` };
      }
      const data = await response.json();
      if (!data?.candidates?.length) {
        return { ok: false, message: 'Gemini উত্তর দিয়েছে, কিন্তু যেমন format আশা করা হয়েছিল তেমন না।' };
      }
      return { ok: true, message: 'Gemini-র সাথে সংযোগ হয়েছে' };
    } catch (networkError) {
      return { ok: false, message: 'Network/CORS সমস্যা: এই Gemini URL-এ পৌঁছানো যায়নি।' };
    }
  }

  const type = resolveAIModelApiType(cfg);
  let req;
  try { req = buildAIRequest(cfg, type, [{ role: 'user', content: 'Hi' }], { temperature: 0, maxTokens: 5, json: false }); }
  catch (cfgErr) { return { ok: false, message: cfgErr.message || 'Model-এর সেটিং ঠিক নেই।' }; }
  try {
    const response = await fetch(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout ? AbortSignal.timeout(60000) : undefined,
      ..._aiLocalFetchOpts(req.url)
    });
    if (!response.ok) {
      let detail = '';
      try { const j = await response.json();
        detail = (j.error && (j.error.message || j.error.type || (typeof j.error === 'string' ? j.error : ''))) || j.message || j.detail || JSON.stringify(j); } catch (e) { try {
          detail = await response.text(); } catch (e2) {} }
      return { ok: false, message: `HTTP ${response.status}: ${detail || 'আর কোনো তথ্য পাওয়া যায়নি'}` };
    }
    let rawText = '';
    try { rawText = await response.text(); } catch (_) {}
    const parsed = parseAIResponseText(rawText);
    if (!parsed) {
      return { ok: false, message: `API উত্তর দিয়েছে, কিন্তু উত্তরের format বোঝা যায়নি: ${String(rawText).slice(0, 140)}` };
    }
    const label = { openai: 'API', anthropic: 'Anthropic', ollama: 'Ollama' }[type] || 'API';
    return { ok: true, message: `${label} সংযোগ হয়েছে` };
  } catch (networkError) {
    if (networkError && networkError.name === 'TimeoutError') return { ok: false, message: 'সময় শেষ: ৬০ সেকেন্ডেও এই URL থেকে কোনো উত্তর আসেনি।' };
    return { ok: false, message: 'Network/CORS সমস্যা: এই URL-এ পৌঁছানো যায়নি।' + await _aiExplainNetworkFailure(req.url) };
  }
}

async function probeAIModelHealth(cfg) {
  if (!cfg) return { ok: false, message: 'কোনো model বেছে নেওয়া হয়নি।' };
  try {
    const result = await testAIModelConnection(cfg);
    if (result?.ok) return { ok: true, message: result.message || 'Model ঠিকমতো চলছে' };
    return { ok: false, message: result?.message || 'Model যাচাই করা যায়নি' };
  } catch (err) {
    return { ok: false, message: err?.message || 'Model যাচাই করা যায়নি' };
  }
}

async function handleTestExistingModel(id) {
  const m = AI_MODELS_STATE.models.find(x => x.id === id);
  if (!m) return;
  m.status = 'testing';
  m.statusMessage = '';
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  const result = await testAIModelConnection(m);
  m.status = result.ok ? 'ok' : 'error';
  m.statusMessage = result.message;
  m.lastTestedAt = Date.now();
  saveAIModelsState();
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
}

// ===== SMALL DIALOG HELPERS (built in JS, no HTML needed) =====
const _AI_DLG_INPUT = 'width:100%;padding:9px 11px;border:1.5px solid var(--border-color);border-radius:var(--radius-sm);background:var(--bg-color);color:var(--text-primary);box-sizing:border-box;font-size:.92rem;';
const _AI_DLG_LABEL = 'display:block;font-size:.78rem;font-weight:600;color:var(--text-secondary);margin:12px 0 5px;';

// Centralized dialog factory.
//  - Fully opaque backdrop (no page content visible).
//  - Clicking the backdrop (outside the card) auto-closes the dialog.
//  - An optional `onClose` callback fires exactly once, whether closed
//    by the user, by an internal button, or by outside-click.
function _createAIDialog(innerHTML, onClose) {
  const overlay = document.createElement('div');
  overlay.className = 'ai-models-dialog-overlay';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:10050;' +
    'display:flex;align-items:center;justify-content:center;' +
    'padding:14px;box-sizing:border-box;' +
    'background:var(--bg-color,#0a0a0a);' +
    'backdrop-filter:none;' +
    '-webkit-backdrop-filter:none;';
  overlay.innerHTML =
    `<div style="` +
      `background:var(--surface-color);` +
      `color:var(--text-primary);` +
      `border:1px solid var(--border-color);` +
      `border-radius:var(--radius-lg);` +
      `box-shadow:0 24px 60px rgba(0,0,0,.55);` +
      `padding:22px 24px;` +
      `max-width:430px;width:100%;` +
      `max-height:90vh;overflow:auto;box-sizing:border-box;` +
    `">${innerHTML}</div>`;

  const card = overlay.firstElementChild;
  if (card) { card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); }
  // Snapshot field values so outside-click / Escape can warn about unsaved edits.
  const _snapshot = () => Array.from(overlay.querySelectorAll('input,textarea,select'))
    .map(el => (el.type === 'checkbox' || el.type === 'radio') ? String(el.checked) : el.value).join('\u0001');
  setTimeout(() => { overlay._initialSnapshot = _snapshot(); }, 0);
  overlay._isDirty = () => overlay._initialSnapshot !== undefined && _snapshot() !== overlay._initialSnapshot;
  overlay._confirmDiscard = () => !overlay._isDirty() ||
    confirm('Save না করা বদল আছে। বন্ধ করলে সেগুলো হারিয়ে যাবে — তবুও বন্ধ করবে?');
  overlay.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { e.preventDefault(); if (overlay._confirmDiscard()) overlay._closeFn(); }
    if (e.key === 'Tab') {   // basic focus trap
      const f = Array.from(overlay.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])'))
        .filter(el => !el.disabled && el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  let closing = false;
  if (typeof window !== 'undefined' && window.paperlyPushEsc) {
    overlay._popEsc = window.paperlyPushEsc(function () {
      if (overlay._confirmDiscard()) overlay._closeFn();
    });
  }
  overlay._closeFn = function () {
    if (closing) return;
    closing = true;
    if (overlay._popEsc) { overlay._popEsc(); overlay._popEsc = null; }
    try { if (typeof onClose === 'function') onClose(); } catch (_) { /* swallow */ }
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  };

  // Outside-click auto-close: only when the click lands on the backdrop,
  // never when it lands inside the card.
  overlay.addEventListener('click', function (e) {
    if (e.target === overlay && overlay._confirmDiscard()) overlay._closeFn();
  });

  document.body.appendChild(overlay);
  return overlay;
}

// ===== IMPORT: ASK THE API TYPE =====
function askImportApiType(models) {
  return new Promise(resolve => {
    const valid = (models || []).filter(m => m && m.apiUrl);
    const typed = valid.filter(m => AI_API_TYPES.includes(m.apiType) && m.apiType !== 'auto');
    const allTyped = valid.length > 0 && typed.length === valid.length;
    const radio = (val, label, hint, checked) => `
      <label style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1.5px solid var(--border-color);border-radius:var(--radius-sm);margin-top:8px;cursor:pointer;">
        <input type="radio" name="ai-import-type" value="${val}" ${checked ? 'checked' : ''} style="margin-top:3px;">
        <span><b>${label}</b>${hint ? `<span style="display:block;font-size:.8rem;color:var(--text-secondary);margin-top:2px;">${hint}</span>` : ''}</span>
      </label>`;

    let resolved = false;
    const finish = (v) => { if (resolved) return; resolved = true; resolve(v); };

    const overlay = _createAIDialog(`
      <h3 style="margin:0 0 4px;font-size:1.05rem;">${valid.length}টা model আনো</h3>
      <div style="font-size:.85rem;color:var(--text-secondary);">এই model-গুলোর API কোন ধরনের?</div>
      ${radio('auto', 'নিজে বুঝে নেবে', 'প্রতিটা URL দেখে আন্দাজ করবে (এটাই ভালো)', !allTyped)}
      ${radio('openai', 'OpenAI-compatible', 'OpenAI, Groq, OpenRouter, DeepSeek, নিজের server আর অন্যান্য', false)}
      ${radio('gemini', 'Google Gemini', 'generateContent-সহ Gemini API URL', false)}
      ${radio('anthropic', 'Anthropic (Claude)', 'সরাসরি /v1/messages ঠিকানা', false)}
      ${radio('ollama', 'Ollama (সরাসরি)', '/api/chat ঠিকানা', false)}
      ${typed.length ? radio('file', 'ফাইলে যেমন ধরন দেওয়া আছে তেমনই রাখো', allTyped ? 'ফাইলের প্রতিটা model-এর নিজের ধরন দেওয়া আছে' : `${valid.length}টার মধ্যে ${typed.length}টার ধরন দেওয়া আছে; বাকিগুলো নিজে বুঝে নেবে`, allTyped) : ''}
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px;">
        <button type="button" class="topbar-btn" data-act="cancel">বাদ দাও</button>
        <button type="button" class="topbar-btn btn-primary" data-act="ok">আনো</button>
      </div>`, () => finish(null));

    overlay.querySelector('[data-act="cancel"]').onclick = () => { finish(null); overlay._closeFn(); };
    overlay.querySelector('[data-act="ok"]').onclick = () => {
      const sel = overlay.querySelector('input[name="ai-import-type"]:checked');
      finish(sel ? sel.value : 'auto');
      overlay._closeFn();
    };
  });
}

// ===== EDIT A MODEL =====
function openAIModelEditDialog(id) {
  const m = AI_MODELS_STATE.models.find(x => x.id === id);
  if (!m) return;
  const type = AI_API_TYPES.includes(m.apiType) ? m.apiType : 'auto';
  const auth = m.authType || 'auto';
  const overlay = _createAIDialog(`
    <h3 style="margin:0 0 2px;font-size:1.05rem;">Model বদলাও</h3>
    <div style="font-size:.8rem;color:var(--text-secondary);">API key এখান থেকে বদলাতে পারো। API URL বদলাতে হলে নতুন model যোগ করো।</div>

    <label style="${_AI_DLG_LABEL}">নাম (না দিলেও চলবে)</label>
    <input type="text" id="edit-ai-name" value="${escapeHTML(m.name)}" style="${_AI_DLG_INPUT}">

    <label style="${_AI_DLG_LABEL}">Model ID (না দিলেও চলবে — খালি রাখলে server ঠিক করবে)</label>
    <input type="text" id="edit-ai-modelid" value="${escapeHTML(m._remoteControlled ? (m._userModelId || '') : m.modelId)}" style="${_AI_DLG_INPUT}">
    ${m._remoteControlled ? `<div style="font-size:.8rem;color:var(--text-secondary);margin-top:6px;line-height:1.5;">Paperly model চালু আছে — এখন <b>${escapeHTML(m.modelId)}</b> চলছে। উপরের ঘরে তোমার নিজের পছন্দটা থাকবে; নিজের model চালাতে চাইলে তালিকার উপরে “নিজে বেছে নাও” চাপ দাও, তখন এই পছন্দটাই ফিরে আসবে।</div>` : ''}

    <label style="${_AI_DLG_LABEL}">API URL (বদলানো যাবে না)</label>
    <div style="${_AI_DLG_INPUT}opacity:.65;word-break:break-all;">${escapeHTML(m.apiUrl)}</div>
    <label style="${_AI_DLG_LABEL}">API key (বদলাতে পারো)</label>
    <div style="display:flex;gap:6px;flex-wrap:wrap;">
      <input type="password" id="edit-ai-key" value="${escapeHTML(m.apiKey || '')}" autocomplete="off" style="${_AI_DLG_INPUT}flex:1;min-width:180px;">
      <button type="button" class="topbar-btn" data-act="key-show" style="min-height:44px;">দেখাও</button>
      <button type="button" class="topbar-btn" data-act="key-paste" style="min-height:44px;">Paste করো</button>
    </div>
    <div id="edit-ai-key-preview" style="font-size:.78rem;color:var(--text-secondary);margin-top:4px;"></div>

    <details id="edit-ai-more" style="margin-top:16px;border-top:1px solid var(--border-color);padding-top:10px;">
      <summary style="cursor:pointer;font-size:.88rem;font-weight:600;color:var(--text-secondary);padding:4px 0;">আরো option</summary>

      <label style="${_AI_DLG_LABEL}">API-এর ধরন</label>
      <select id="edit-ai-type" style="${_AI_DLG_INPUT}">
        <option value="auto" ${type === 'auto' ? 'selected' : ''}>URL দেখে নিজে বুঝে নেবে</option>
        <option value="openai" ${type === 'openai' ? 'selected' : ''}>OpenAI-compatible</option>
        <option value="gemini" ${type === 'gemini' ? 'selected' : ''}>Google Gemini</option>
        <option value="anthropic" ${type === 'anthropic' ? 'selected' : ''}>Anthropic (Claude)</option>
        <option value="ollama" ${type === 'ollama' ? 'selected' : ''}>Ollama (সরাসরি)</option>
      </select>

      <label style="${_AI_DLG_LABEL}">Key পাঠানোর নিয়ম</label>
      <select id="edit-ai-auth" style="${_AI_DLG_INPUT}">
        <option value="auto" ${auth === 'auto' ? 'selected' : ''}>নিজে বুঝে নেবে (Bearer দিয়ে; key না থাকলে কিছু পাঠাবে না)</option>
        <option value="bearer" ${auth === 'bearer' ? 'selected' : ''}>Authorization: Bearer</option>
        <option value="x-api-key" ${auth === 'x-api-key' ? 'selected' : ''}>x-api-key header</option>
        <option value="api-key" ${auth === 'api-key' ? 'selected' : ''}>api-key header (Azure)</option>
        <option value="none" ${auth === 'none' ? 'selected' : ''}>কোনো key পাঠাবে না</option>
      </select>

      <label style="${_AI_DLG_LABEL}">বাড়তি header (JSON, না দিলেও চলবে)</label>
      <textarea id="edit-ai-headers" rows="2" placeholder='{"X-Custom": "value"}' style="${_AI_DLG_INPUT}font-family:monospace;">${escapeHTML(m.extraHeaders || '')}</textarea>
      <label style="${_AI_DLG_LABEL}">বাড়তি body field (JSON, না দিলেও চলবে)</label>
      <textarea id="edit-ai-body" rows="2" placeholder='{"max_tokens": 16000}' style="${_AI_DLG_INPUT}font-family:monospace;">${escapeHTML(m.extraBody || '')}</textarea>

      <label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-size:.88rem;"><input type="checkbox" id="edit-ai-json" ${m.supportsJson !== false ? 'checked' : ''}> JSON উত্তরের format চলবে</label>
      <label id="edit-ai-search-row" style="display:${type === 'gemini' ? 'flex' : 'none'};gap:8px;align-items:center;margin-top:8px;font-size:.88rem;"><input type="checkbox" id="edit-ai-search" ${m.enableGoogleSearch !== false ? 'checked' : ''}> Google Search দিয়ে যাচাই চালু রাখো (শুধু Gemini-তে)</label>
    </details>

    <div id="edit-ai-error" style="color:var(--danger-color);font-size:.82rem;margin-top:10px;min-height:1em;"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
      <button type="button" class="topbar-btn" data-act="cancel">বাদ দাও</button>
      <button type="button" class="topbar-btn btn-primary" data-act="save">Save করো</button>
    </div>`);

  const $ = sel => overlay.querySelector(sel);
  const _keyPreview = () => {
    const v = $('#edit-ai-key').value.trim();
    $('#edit-ai-key-preview').textContent = v
      ? 'এখনকার key: ' + v.slice(0, 4) + '••••••' + (v.length > 8 ? v.slice(-4) : '') + ' (' + v.length + ' অক্ষর)'
      : 'কোনো key বসানো নেই।';
  };
  _keyPreview();
  $('#edit-ai-key').addEventListener('input', _keyPreview);
  $('[data-act="key-show"]').onclick = (e) => {
    const inp = $('#edit-ai-key');
    inp.type = inp.type === 'password' ? 'text' : 'password';
    e.currentTarget.textContent = inp.type === 'password' ? 'দেখাও' : 'লুকাও';
  };
  $('[data-act="key-paste"]').onclick = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { $('#edit-ai-key').value = t.trim(); _keyPreview(); } }
    catch (_) { $('#edit-ai-key').focus(); $('#edit-ai-error').textContent = 'Paste করা গেল না — ঘরে চাপ দিয়ে নিজে paste করো।'; }
  };
  $('#edit-ai-type').onchange = () => { $('#edit-ai-search-row').style.display = $('#edit-ai-type').value === 'gemini' ? 'flex' : 'none'; };
  $('[data-act="cancel"]').onclick = () => overlay._closeFn();
  $('[data-act="save"]').onclick = () => {
    const modelId = $('#edit-ai-modelid').value.trim();
    const name = $('#edit-ai-name').value.trim() || autoModelName({ apiUrl: m.apiUrl, modelId });
    const hdrs = $('#edit-ai-headers').value.trim(), bdy = $('#edit-ai-body').value.trim();
    if ((hdrs && !_aiParseJsonObject(hdrs)) || (bdy && !_aiParseJsonObject(bdy))) { const _more = $('#edit-ai-more'); if (_more) _more.open = true; $('#edit-ai-error').textContent = 'বাড়তি header / body ঠিক JSON object হতে হবে, যেমন {"key": "value"}।'; return; }
    const newType = AI_API_TYPES.includes($('#edit-ai-type').value) ? $('#edit-ai-type').value : 'auto';
    const newAuth = $('#edit-ai-auth').value || 'auto';
    const newJson = $('#edit-ai-json').checked;
    const newKey = $('#edit-ai-key').value.trim();
    const coreChanged = modelId !== (m._remoteControlled ? (m._userModelId || '') : m.modelId) || newType !== type || newJson !== (m.supportsJson !== false) || newAuth !== auth || hdrs !== (m.extraHeaders || '') || bdy !== (m.extraBody || '') || newKey !== (m.apiKey || '');
    m.apiKey = newKey;
    m.name = name;
    if (m._remoteControlled) {
      // Paperly model stays in force; the edit is the user's own choice,
      // restored when they opt out. (Before, the edit overwrote modelId
      // and was then silently lost on opt-out.)
      m._userModelId = modelId;
      m.modelId = m._remoteControlled;
    } else {
      m.modelId = modelId;
    }
    m.apiType = newType;
    m.authType = newAuth;
    m.extraHeaders = hdrs;
    m.extraBody = bdy;
    { const f = normalizeAIModelApiUrl(m.apiUrl, newType, m.modelId); if (f.changed) m.apiUrl = f.url; }
    m.supportsJson = newJson;
    m.enableGoogleSearch = $('#edit-ai-search').checked;
    if (coreChanged) { m.status = 'idle'; m.statusMessage = 'সেটিং বদলেছে — আবার test করো'; }
    saveAIModelsState();
    overlay._closeFn();
    if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
    if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
    if (typeof displayToastNotification === 'function') displayToastNotification(`"${m.name}" বদলানো হয়েছে${coreChanged ? ' — আবার test করে নাও' : ''}`);
  };
  setTimeout(() => { const el = $('#edit-ai-name'); if (el) el.focus(); }, 40);
}

// ===== REMOVE MODE =====
function toggleAIModelsRemoveMode() {
  if (!AI_MODELS_STATE.models.length) return;
  _removeMode.active = !_removeMode.active;
  _removeMode.selected.clear();
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
}

function toggleModelRemoveMark(id) {
  if (!_removeMode.active) return;
  if (_removeMode.selected.has(id)) _removeMode.selected.delete(id); else _removeMode.selected.add(id);
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
}

function markAllModelsForRemove() {
  if (!_removeMode.active) return;
  const all = AI_MODELS_STATE.models.map(m => m.id);
  if (all.length && all.every(id => _removeMode.selected.has(id))) _removeMode.selected.clear();
  else all.forEach(id => _removeMode.selected.add(id));
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
}

function removeMarkedAIModels() {
  const ids = AI_MODELS_STATE.models.map(m => m.id).filter(id => _removeMode.selected.has(id));
  if (!ids.length) return;
  const everything = ids.length === AI_MODELS_STATE.models.length;
  if (!confirm(everything ? `সব ${ids.length}টা model সরিয়ে ফেলবে? এটা আর ফেরানো যাবে না।` : `বেছে নেওয়া ${ids.length}টা model সরিয়ে ফেলবে? এটা আর ফেরানো যাবে না।`)) return;
  const idSet = new Set(ids);
  AI_MODELS_STATE.models = AI_MODELS_STATE.models.filter(m => !idSet.has(m.id));
  if (!AI_MODELS_STATE.models.some(m => m.id === AI_MODELS_STATE.activeModelId)) {
    AI_MODELS_STATE.activeModelId = AI_MODELS_STATE.models.length ? AI_MODELS_STATE.models[0].id : null;
  }
  _removeMode.active = false;
  _removeMode.selected.clear();
  saveAIModelsState();
  if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  if (typeof displayToastNotification === 'function') displayToastNotification(`${ids.length}টা model সরানো হয়েছে`);
}

// ===== TEST ALL MODELS =====
let _testAllState = { running: false, done: 0, total: 0, summary: '' };

async function handleTestAllModels() {
  if (_testAllState.running) return;
  const models = AI_MODELS_STATE.models.slice();
  if (!models.length) {
    if (typeof displayToastNotification === 'function') displayToastNotification('Test করার মতো কোনো model নেই।');
    return;
  }
  _testAllState = { running: true, done: 0, total: models.length, summary: '' };
  models.forEach(m => { m.status = 'testing'; m.statusMessage = ''; });
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();

  let okCount = 0, failCount = 0, next = 0;
  const lanes = Math.min(4, models.length);
  async function lane() {
    while (next < models.length) {
      const m = models[next++];
      let result;
      try { result = await testAIModelConnection(m); }
      catch (err) { result = { ok: false, message: (err && err.message) || 'Test করা যায়নি' }; }
      if (AI_MODELS_STATE.models.some(x => x.id === m.id)) {
        m.status = result.ok ? 'ok' : 'error';
        m.statusMessage = result.message;
        m.lastTestedAt = Date.now();
        saveAIModelsState();
      }
      result.ok ? okCount++ : failCount++;
      _testAllState.done++;
      if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
    }
  }
  try { await Promise.all(Array.from({ length: lanes }, lane)); }
  finally {
    _testAllState.running = false;
    _testAllState.summary = `${models.length}টা test করা হয়েছে: ${okCount}টা চলছে, ${failCount}টা চলছে না`;
    if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
    if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
    if (typeof displayToastNotification === 'function') displayToastNotification(_testAllState.summary);
  }
}

function _syncTestAllButton() {
  const btn = document.getElementById('ai-models-testall-btn');
  const none = AI_MODELS_STATE.models.length === 0;
  if (btn) {
    const label = document.getElementById('ai-models-testall-label');
    btn.disabled = _testAllState.running || none;
    if (label) label.textContent = _testAllState.running ? `Test হচ্ছে ${_testAllState.done}/${_testAllState.total}…` : 'সব test করো';
  }
  const rbtn = document.getElementById('ai-models-remove-btn');
  if (rbtn) {
    const rlabel = document.getElementById('ai-models-remove-label');
    rbtn.disabled = none || _testAllState.running;
    if (rlabel) rlabel.textContent = _removeMode.active ? 'বাদ দাও' : 'সরাও';
  }
}

// ========================================================================
// MODEL-ADD FORM HELPERS
// ========================================================================
function _addFormEl(id) {
  if (_modelAddDialogOverlay && _modelAddDialogOverlay.parentNode) {
    const el = _modelAddDialogOverlay.querySelector('#dlg-' + id) ||
      _modelAddDialogOverlay.querySelector('#' + id);
    if (el) return el;
  }
  return document.getElementById(id);
}

// ===== READ MODEL FORM =====
function readAIModelForm() {
  const name = _addFormEl('ai-model-name-input')?.value.trim() || '';
  const apiUrl = _addFormEl('ai-model-url-input')?.value.trim() || '';
  const apiKey = _addFormEl('ai-model-key-input')?.value.trim() || '';
  const modelId = _addFormEl('ai-model-id-input')?.value.trim() || '';
  const supportsJson = _addFormEl('ai-model-json-checkbox')?.checked !== false;
  const enableGoogleSearch = _addFormEl('ai-model-search-checkbox')?.checked !== false;
  const apiType = _addFormEl('ai-model-api-type-select')?.value || 'auto';
  const authType = _addFormEl('ai-model-auth-select')?.value || 'auto';
  const extraHeaders = _addFormEl('ai-model-headers-input')?.value.trim() || '';
  const extraBody = _addFormEl('ai-model-body-input')?.value.trim() || '';
  return { name, apiUrl, apiKey, modelId, supportsJson, supportsVision: false, enableGoogleSearch, apiType, authType, extraHeaders, extraBody };
}

function clearAIModelForm() {
  ['ai-model-name-input', 'ai-model-url-input', 'ai-model-key-input', 'ai-model-id-input', 'ai-model-headers-input', 'ai-model-body-input', 'ai-model-paste-input'].forEach(id => {
    const el = _addFormEl(id);
    if (el) el.value = '';
  });
  const typeSel = _addFormEl('ai-model-api-type-select'); if (typeSel) typeSel.value = 'auto';
  const authSel = _addFormEl('ai-model-auth-select'); if (authSel) authSel.value = 'auto';
  const jsonCheckbox = _addFormEl('ai-model-json-checkbox');
  if (jsonCheckbox) jsonCheckbox.checked = true;
  const searchCheckbox = _addFormEl('ai-model-search-checkbox');
  if (searchCheckbox) searchCheckbox.checked = true;
  const statusEl = _addFormEl('ai-model-add-status');
  if (statusEl) { statusEl.innerHTML = '';
    statusEl.className = 'ai-model-add-status'; }
  _pendingFailedModelSave = null;
}

// ===== ADD NEW MODEL (centered dialog) =====
function toggleAIModelAddForm() {
  if (_modelAddDialogOverlay && _modelAddDialogOverlay.parentNode) {
    closeAIModelAddDialog();
  } else {
    openAIModelAddDialog();
  }
}

function openAIModelAddDialog() {
  if (_modelAddDialogOverlay && _modelAddDialogOverlay.parentNode) return;

  _modelAddDialogOverlay = _createAIDialog(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h3 style="margin:0;font-size:1.05rem;">নতুন model যোগ করো</h3>
      <button type="button" data-act="close" aria-label="বন্ধ করো" style="background:none;border:none;font-size:1.5rem;cursor:pointer;color:var(--text-secondary);line-height:1;padding:0 4px;">&times;</button>
    </div>

    <label style="${_AI_DLG_LABEL}">API URL (দিতেই হবে)</label>
    <input type="text" id="dlg-ai-model-url-input" placeholder="https://api.example.com/v1/chat/completions" style="${_AI_DLG_INPUT}" autocomplete="off">

    <label style="${_AI_DLG_LABEL}">API key</label>
    <input type="password" id="dlg-ai-model-key-input" placeholder="sk-..." style="${_AI_DLG_INPUT}" autocomplete="off">

    <label style="${_AI_DLG_LABEL}">Model ID</label>
    <input type="text" id="dlg-ai-model-id-input" list="dlg-ai-model-id-list" placeholder="gpt-4o" style="${_AI_DLG_INPUT}" autocomplete="off">
    <datalist id="dlg-ai-model-id-list"></datalist>

    <label style="${_AI_DLG_LABEL}">নাম</label>
    <input type="text" id="dlg-ai-model-name-input" placeholder="আমার model" style="${_AI_DLG_INPUT}" autocomplete="off">

    <details style="margin-top:16px;border-top:1px solid var(--border-color);padding-top:10px;">
      <summary style="cursor:pointer;font-size:.88rem;font-weight:600;color:var(--text-secondary);padding:4px 0;">আরো option</summary>

      <label style="${_AI_DLG_LABEL}">API-এর ধরন</label>
      <select id="dlg-ai-model-api-type-select" style="${_AI_DLG_INPUT}">
        <option value="auto">URL দেখে নিজে বুঝে নেবে</option>
        <option value="openai">OpenAI-compatible</option>
        <option value="gemini">Google Gemini</option>
        <option value="anthropic">Anthropic (Claude)</option>
        <option value="ollama">Ollama (সরাসরি)</option>
      </select>

      <label style="${_AI_DLG_LABEL}">Key পাঠানোর নিয়ম</label>
      <select id="dlg-ai-model-auth-select" style="${_AI_DLG_INPUT}">
        <option value="auto">নিজে বুঝে নেবে (Bearer দিয়ে; key না থাকলে কিছু পাঠাবে না)</option>
        <option value="bearer">Authorization: Bearer</option>
        <option value="x-api-key">x-api-key header</option>
        <option value="api-key">api-key header (Azure)</option>
        <option value="none">কোনো key পাঠাবে না</option>
      </select>

      <label style="${_AI_DLG_LABEL}">বাড়তি header (JSON)</label>
      <textarea id="dlg-ai-model-headers-input" rows="2" placeholder='{"X-Custom": "value"}' style="${_AI_DLG_INPUT}font-family:monospace;"></textarea>

      <label style="${_AI_DLG_LABEL}">বাড়তি body field (JSON)</label>
      <textarea id="dlg-ai-model-body-input" rows="2" placeholder='{"max_tokens": 16000}' style="${_AI_DLG_INPUT}font-family:monospace;"></textarea>

      <label style="${_AI_DLG_LABEL}">লেখা paste করে ভরো</label>
      <textarea id="dlg-ai-model-paste-input" rows="2" placeholder="curl / JSON / .env লাইন / url key model" style="${_AI_DLG_INPUT}font-family:monospace;"></textarea>
      <button type="button" class="topbar-btn" data-act="paste" style="margin-top:6px;">Paste করা লেখা বসাও</button>

      <label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-size:.88rem;">
        <input type="checkbox" id="dlg-ai-model-json-checkbox" checked> JSON উত্তরের format চলবে
      </label>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-size:.88rem;">
        <input type="checkbox" id="dlg-ai-model-search-checkbox" checked> Google Search দিয়ে যাচাই চালু রাখো (শুধু Gemini-তে)
      </label>
    </details>

    <div id="dlg-ai-model-add-status" class="ai-model-add-status" style="margin-top:14px;"></div>

    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;flex-wrap:wrap;">
      <button type="button" class="topbar-btn" data-act="cancel">বাদ দাও</button>
      <button type="button" class="topbar-btn" data-act="detect">Model খুঁজে দেখো</button>
      <button type="button" class="topbar-btn btn-primary" data-act="add" id="dlg-ai-model-add-btn">যাচাই করে যোগ করো</button>
    </div>
  `, () => {
    _modelAddDialogOverlay = null;
    _pendingFailedModelSave = null;
  });

  const close = () => { if (_modelAddDialogOverlay) _modelAddDialogOverlay._closeFn(); };
  _modelAddDialogOverlay.querySelector('[data-act="close"]').onclick = close;
  _modelAddDialogOverlay.querySelector('[data-act="cancel"]').onclick = close;
  _modelAddDialogOverlay.querySelector('[data-act="detect"]').onclick = () => handleDetectAIModels();
  _modelAddDialogOverlay.querySelector('[data-act="paste"]').onclick = () => handleSmartPasteModel();
  _modelAddDialogOverlay.querySelector('[data-act="add"]').onclick = () => handleAddNewAIModel();

  setTimeout(() => {
    const el = _addFormEl('ai-model-url-input');
    if (el) el.focus();
  }, 60);
}

function closeAIModelAddDialog() {
  if (_modelAddDialogOverlay && _modelAddDialogOverlay._closeFn) {
    _modelAddDialogOverlay._closeFn();
  } else {
    _modelAddDialogOverlay = null;
    _pendingFailedModelSave = null;
  }
}

async function handleAddNewAIModel() {
  const form = readAIModelForm();
  const statusEl = _addFormEl('ai-model-add-status');
  if (!form.apiUrl) {
    statusEl.className = 'ai-model-add-status error';
    statusEl.innerHTML = 'API URL-টা দাও — শুধু এটাই দিতে হবে। নাম, API key আর Model ID না দিলেও চলবে।';
    return;
  }
  if ((form.extraHeaders && !_aiParseJsonObject(form.extraHeaders)) || (form.extraBody && !_aiParseJsonObject(form.extraBody))) {
    statusEl.className = 'ai-model-add-status error';
    statusEl.innerHTML = 'বাড়তি header / বাড়তি body ঠিক JSON object হতে হবে, যেমন {"key": "value"}।';
    return;
  }
  form.apiUrl = completeAIBareUrl(form.apiUrl);
  statusEl.className = 'ai-model-add-status testing';
  statusEl.innerHTML = '<span class="ai-model-mini-spinner"></span>একটু অপেক্ষা করো… সংযোগ যাচাই করছি।';
  const addBtn = _addFormEl('ai-model-add-btn');
  if (addBtn) addBtn.disabled = true;

  const dialogAtStart = _modelAddDialogOverlay;
  const result = await testAIModelConnection(form);

  // User closed the dialog while we were verifying — don't save behind their back.
  if (_modelAddDialogOverlay !== dialogAtStart) return;

  if (addBtn) addBtn.disabled = false;

  if (result.ok) {
    _pendingFailedModelSave = null;
    statusEl.className = 'ai-model-add-status success';
    statusEl.innerHTML = `${result.message} — save করছি…`;
    saveNewAIModel(form, 'ok', result.message);
  } else {
    _pendingFailedModelSave = { form, message: result.message };
    const urlEl = _addFormEl('ai-model-url-input');
    if (urlEl && form.apiUrl) urlEl.value = form.apiUrl;
    const idEl = _addFormEl('ai-model-id-input');
    if (idEl && form.modelId) idEl.value = form.modelId;
    statusEl.className = 'ai-model-add-status error';
    statusEl.innerHTML =
      `Test করা যায়নি: ${escapeHTML(result.message)}<br><button type="button" class="topbar-btn" style="margin-top:8px;" onclick="handleAddNewAIModel()">আবার চেষ্টা করো</button> <button type="button" class="topbar-btn" style="margin-top:8px;" onclick="saveFailedModelAnyway()">তবুও save করো</button>`;
  }
}

function saveFailedModelAnyway() {
  if (!_pendingFailedModelSave) return;
  saveNewAIModel(_pendingFailedModelSave.form, 'error', _pendingFailedModelSave.message);
  _pendingFailedModelSave = null;
}

function saveNewAIModel(form, status, statusMessage) {
  const newModel = {
    id: generateModelId(),
    name: form.name || autoModelName(form),
    apiUrl: form.apiUrl,
    apiKey: form.apiKey || '',
    modelId: form.modelId || '',
    supportsJson: form.supportsJson !== false,
    supportsVision: form.supportsVision !== false,
    enableGoogleSearch: form.enableGoogleSearch !== false,
    apiType: form.apiType || 'auto',
    authType: form.authType || 'auto',
    extraHeaders: form.extraHeaders || '',
    extraBody: form.extraBody || '',
    status: status || 'idle',
    statusMessage: statusMessage || '',
    lastTestedAt: Date.now()
  };
  AI_MODELS_STATE.models.push(newModel);
  if (!AI_MODELS_STATE.activeModelId) AI_MODELS_STATE.activeModelId = newModel.id;
  saveAIModelsState();
  clearAIModelForm();
  closeAIModelAddDialog();
  if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  if (typeof displayToastNotification === 'function') displayToastNotification(`"${newModel.name}" যোগ করা হয়েছে।`);
}

// ===== SMART PASTE + MODEL DETECTION (add form) =====
function handleSmartPasteModel() {
  const statusEl = _addFormEl('ai-model-add-status');
  const text = _addFormEl('ai-model-paste-input')?.value || '';
  const c = parseModelPasteText(text);
  if (!c || !c.apiUrl) {
    if (statusEl) { statusEl.className = 'ai-model-add-status error'; statusEl.innerHTML = 'Paste করা লেখায় কোনো URL পাওয়া যায়নি। curl command, JSON, .env লাইন, অথবা "url key model" paste করো।'; }
    return;
  }
  const set = (id, v) => { const el = _addFormEl(id); if (el && v != null) el.value = v; };
  set('ai-model-url-input', c.apiUrl); set('ai-model-key-input', c.apiKey || ''); set('ai-model-id-input', c.modelId || '');
  if (c.name) set('ai-model-name-input', c.name);
  set('ai-model-api-type-select', AI_API_TYPES.includes(c.apiType) && c.apiType ? c.apiType : 'auto');
  set('ai-model-auth-select', c.authType || 'auto');
  if (c.extraHeaders) set('ai-model-headers-input', c.extraHeaders);
  if (c.extraBody) set('ai-model-body-input', c.extraBody);
  if (statusEl) {
    const found = ['URL', c.apiKey && 'API key', c.modelId && 'Model ID', c.authType && 'key পাঠানোর নিয়ম', c.extraHeaders && 'header'].filter(Boolean).join(', ');
    statusEl.className = 'ai-model-add-status success';
    statusEl.innerHTML = `ভরা হয়েছে: ${found}। ঘরগুলো দেখে নাও, তারপর "যাচাই করে যোগ করো" চাপ দাও।`;
  }
}

async function handleDetectAIModels() {
  const form = readAIModelForm();
  const statusEl = _addFormEl('ai-model-add-status');
  if (!form.apiUrl) { statusEl.className = 'ai-model-add-status error'; statusEl.innerHTML = 'আগে API URL-টা দাও।'; return; }
  form.apiUrl = completeAIBareUrl(form.apiUrl);
  statusEl.className = 'ai-model-add-status testing';
  statusEl.innerHTML = '<span class="ai-model-mini-spinner"></span>Server-কে জিজ্ঞেস করছি ওর কাছে কোন কোন model আছে…';

  const dialogAtStart = _modelAddDialogOverlay;
  try {
    const ids = await fetchAIModelList(form);
    if (_modelAddDialogOverlay !== dialogAtStart) return;

    const dl = _addFormEl('ai-model-id-list');
    if (dl) dl.innerHTML = ids.map(id => `<option value="${escapeHTML(id)}"></option>`).join('');
    const idEl = _addFormEl('ai-model-id-input');
    if (!ids.length) { statusEl.className = 'ai-model-add-status error'; statusEl.innerHTML = 'Server উত্তর দিয়েছে, কিন্তু কোনো model-এর নাম বলেনি। Model ID খালি রেখে "যাচাই করে যোগ করো" চাপ দিতে পারো।'; return; }
    if (idEl && !idEl.value.trim()) idEl.value = _aiChatCapableFirst(ids)[0] || ids[0];
    statusEl.className = 'ai-model-add-status success';
    statusEl.innerHTML = `${ids.length}টা model পাওয়া গেছে। অন্য একটা বেছে নিতে Model ID-র ঘরে চাপ দাও।`;
  } catch (e) {
    if (_modelAddDialogOverlay !== dialogAtStart) return;
    statusEl.className = 'ai-model-add-status error';
    statusEl.innerHTML = `${escapeHTML(e.message || 'Model-এর তালিকা আনা যায়নি')} — সমস্যা নেই; Model ID খালি রাখো অথবা নিজে লিখে দাও।`;
  }
}

// ===== EXPORT / IMPORT MODELS =====
function exportAIModels() {
  if (AI_MODELS_STATE.models.length === 0) {
    if (typeof displayToastNotification === 'function') displayToastNotification("ফাইলে রাখার মতো কোনো model নেই।");
    return;
  }
  const hasKeys = AI_MODELS_STATE.models.some(m => (m.apiKey || '').trim());
  const overlay = _createAIDialog(`
    <h3 style="margin:0 0 6px;font-size:1.05rem;">Model ফাইলে রাখো</h3>
    <div style="font-size:.88rem;line-height:1.6;color:var(--text-secondary);">
      ${hasKeys ? '⚠️ <b>সতর্কতা:</b> key-সহ export করলে ফাইলের ভেতরে তোমার API key থাকবে। ফাইলটা অন্য কাউকে পাঠালে সে তোমার key ব্যবহার করতে পারবে।' : 'তোমার model-গুলোতে কোনো API key নেই।'}
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;margin-top:16px;">
      <button type="button" class="topbar-btn btn-primary" data-act="nokey" style="min-height:44px;">key ছাড়া export করো (নিরাপদ)</button>
      ${hasKeys ? '<button type="button" class="topbar-btn" data-act="withkey" style="min-height:44px;">key-সহ export করো</button>' : ''}
      <button type="button" class="topbar-btn" data-act="cancel" style="min-height:44px;">বাদ দাও</button>
    </div>`);
  const doExport = (stripKeys) => {
    const _secretKey = /authorization|api[-_]?key|apikey|token|secret|password|credential|bearer/i;
    const _scrubValue = (v) => {
      if (Array.isArray(v)) return v.map(_scrubValue);
      if (v && typeof v === 'object') {
        const out = {};
        Object.keys(v).forEach(k => { if (!_secretKey.test(k)) out[k] = _scrubValue(v[k]); });
        return out;
      }
      if (typeof v === 'string' && /^(bearer\s+|sk-|AIza|gsk_|xai-)/i.test(v.trim())) return '';
      return v;
    };
    const stripJsonSecrets = (h) => {
      if (!stripKeys || !h) return h || '';
      try {
        const o = _scrubValue(JSON.parse(h));
        return o && Object.keys(o).length ? JSON.stringify(o) : '';
      } catch (_) { return ''; } // unparseable: drop rather than leak
    };
    const stripUrlSecrets = (u) => {
      if (!stripKeys || !u) return u || '';
      try {
        const url = new URL(u);
        [...url.searchParams.keys()].forEach(k => { if (_secretKey.test(k) || k === 'key') url.searchParams.delete(k); });
        if (url.username || url.password) { url.username = ''; url.password = ''; }
        return url.toString();
      } catch (_) { return String(u).replace(/([?&](?:key|api[-_]?key|token|secret)=)[^&]*/gi, '$1'); }
    };
    const data = {
      version: AI_MODELS_STATE.version || 1,
      models: AI_MODELS_STATE.models.map(m => ({
        id: m.id, name: m.name, apiUrl: stripUrlSecrets(m.apiUrl),
        apiKey: stripKeys ? '' : (m.apiKey || ''),
        modelId: m.modelId,
        supportsJson: m.supportsJson !== false,
        supportsVision: m.supportsVision !== false,
        enableGoogleSearch: m.enableGoogleSearch !== false,
        apiType: m.apiType || 'auto', authType: m.authType || 'auto',
        extraHeaders: stripJsonSecrets(m.extraHeaders), extraBody: stripJsonSecrets(m.extraBody),
        status: m.status || 'idle', statusMessage: m.statusMessage || '',
        lastTestedAt: m.lastTestedAt || Date.now()
      })),
      activeModelId: AI_MODELS_STATE.activeModelId
    };
    if (typeof window.getStudioSettingsBackup === 'function') {
      try { data.studioSettings = window.getStudioSettingsBackup().studioSettings; } catch (_) {}
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = stripKeys ? 'ai_models_backup_no_keys.json' : 'ai_models_backup.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    if (typeof displayToastNotification === 'function') {
      displayToastNotification(stripKeys
        ? `${data.models.length}টা model key ছাড়া ফাইলে রাখা হয়েছে।`
        : `${data.models.length}টা model key-সহ ফাইলে রাখা হয়েছে — ফাইলটা সাবধানে রাখো।`);
    }
    overlay._closeFn();
  };
  overlay.querySelector('[data-act="nokey"]').onclick = () => doExport(true);
  const wk = overlay.querySelector('[data-act="withkey"]');
  if (wk) wk.onclick = () => doExport(false);
  overlay.querySelector('[data-act="cancel"]').onclick = () => overlay._closeFn();
}

function importAIModels(fileList) {
  if (!fileList || fileList.length === 0) return;
  const reader = new FileReader();
  reader.onload = async function(e) {
    try {
      const data = JSON.parse(e.target.result);
      const rawList = Array.isArray(data) ? data : (Array.isArray(data && data.models) ? data.models : (data && typeof data === 'object' ? [data] : null));
      const list = (rawList || []).map(coerceImportedModel).filter(m => m && m.apiUrl);
      if (!list.length) {
        if (typeof displayToastNotification === 'function') displayToastNotification("ফাইলটা ঠিক নেই — API URL-সহ কোনো model পাওয়া যায়নি।");
        return;
      }
      const importType = await askImportApiType(list);
      if (!importType) {
        if (typeof displayToastNotification === 'function') displayToastNotification('আনা বাদ দেওয়া হয়েছে।');
        return;
      }
      let added = 0;
      for (const m of list) {
        const ownType = AI_API_TYPES.includes(m.apiType) && m.apiType ? m.apiType : 'auto';
        const typeForModel = importType === 'file' ? ownType : (importType === 'auto' ? ownType : importType);
        if (m.status !== 'ok') { const f = normalizeAIModelApiUrl(m.apiUrl, typeForModel, m.modelId); if (f.changed) m.apiUrl = f.url; }
        const exists = AI_MODELS_STATE.models.some(ex => ex.apiUrl === m.apiUrl && (ex.modelId || '') === (m.modelId || '') && (ex.apiKey || '') === (m.apiKey || ''));
        if (exists) continue;
        // Imported ids may collide with existing models or repeat inside
        // the file: regenerate on any collision so cards/active/delete
        // never target the wrong model.
        const _idTaken = (id) => AI_MODELS_STATE.models.some(ex => ex.id === id);
        const newModel = {
          id: (m.id && !_idTaken(m.id)) ? m.id : generateModelId(),
          name: m.name || autoModelName(m),
          apiUrl: m.apiUrl,
          apiKey: m.apiKey || '',
          modelId: m.modelId || '',
          supportsJson: m.supportsJson !== false,
          supportsVision: m.supportsVision !== false,
          enableGoogleSearch: m.enableGoogleSearch !== false,
          apiType: typeForModel,
          authType: m.authType || 'auto',
          extraHeaders: m.extraHeaders || '',
          extraBody: m.extraBody || '',
          status: m.status || 'idle',
          statusMessage: m.statusMessage || '',
          lastTestedAt: m.lastTestedAt || Date.now()
        };
        AI_MODELS_STATE.models.push(newModel);
        added++;
      }
      if (data.activeModelId && AI_MODELS_STATE.models.some(m => m.id === data.activeModelId)) {
        AI_MODELS_STATE.activeModelId = data.activeModelId;
      } else if (AI_MODELS_STATE.models.length > 0 && !AI_MODELS_STATE.activeModelId) {
        AI_MODELS_STATE.activeModelId = AI_MODELS_STATE.models[0].id;
      }
      saveAIModelsState();
      if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
      if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
      if (typeof displayToastNotification === 'function') displayToastNotification(`${added}টা নতুন model আনা হয়েছে।`);
    } catch (err) {
      if (typeof displayToastNotification === 'function') displayToastNotification("আনা যায়নি: " + err.message);
    }
  };
  reader.readAsText(fileList[0]);
  const input = document.getElementById('ai-models-import-input');
  if (input) input.value = '';
}

// ========================================================================
// AUTO-SWITCH PREFERENCE
// - Controlled from Settings > Preference (tab-manager.js proxies the hidden
//   #ai-model-autoswitch-checkbox). No toggle is rendered in AI Configuration.
// - DEFAULT = ON. Always saved to localStorage first (works for guests and when
//   the cloud is unreachable); the cloud backup (paperly-cloud.js) syncs the
//   SAME key, so the value is backed up and restored with the other settings.
// ========================================================================
// Same key the cloud backup (paperly-cloud.js) syncs. Declared on window (not as a top-level
// const) so it can never clash with another script and break this file's loading.
window.AI_MODEL_AUTOSWITCH_KEY = 'aiModelAutoSwitchEnabled_v1';
var _AI_AUTOSWITCH_LEGACY_KEY = 'aiModelAutoSwitch_v1';   // old key that was never backed up

// One-time migration: keep the user's old choice if they had one.
(function _migrateAutoSwitchKey() {
  try {
    if (localStorage.getItem(window.AI_MODEL_AUTOSWITCH_KEY) === null) {
      const legacy = localStorage.getItem(_AI_AUTOSWITCH_LEGACY_KEY);
      if (legacy === 'true' || legacy === 'false') localStorage.setItem(window.AI_MODEL_AUTOSWITCH_KEY, legacy);
    }
  } catch (e) {}
})();

function getAutoSwitchEnabled() {
  try {
    const stored = localStorage.getItem(window.AI_MODEL_AUTOSWITCH_KEY);
    if (stored === null) return true;          // default ON
    return stored === 'true';
  } catch (e) {
    return true;
  }
}

function setAutoSwitchEnabled(enabled) {
  try { localStorage.setItem(window.AI_MODEL_AUTOSWITCH_KEY, enabled ? 'true' : 'false'); } catch (e) {}
}

// Keeps the hidden native checkbox (used by the Settings proxy switch) in step with the saved value.
function _syncAutoSwitchCheckbox() {
  const cb = document.getElementById('ai-model-autoswitch-checkbox');
  if (cb) cb.checked = getAutoSwitchEnabled();
}

function handleAutoSwitchToggle(checked) {
  const enabled = !!checked;
  setAutoSwitchEnabled(enabled);
  _syncAutoSwitchCheckbox();
  if (typeof displayToastNotification === 'function') {
    displayToastNotification(enabled
      ? 'নিজে model বদলানো চালু — ভুল হলে পরের model-এ যাবে।'
      : 'নিজে model বদলানো বন্ধ — ভুল হলেও এখনকার model-এই থাকবে।');
  }
}

try {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _syncAutoSwitchCheckbox);
  else _syncAutoSwitchCheckbox();
} catch (e) {}

// ===== DRAG & DROP REORDERING =====
function handleModelDragStart(evt, id) {
  _draggedModelId = id;
  try { evt.dataTransfer.effectAllowed = 'move';
    evt.dataTransfer.setData('text/plain', id); } catch (e) {}
  evt.currentTarget.classList.add('dragging');
}

function handleModelDragEnd(evt) {
  evt.currentTarget.classList.remove('dragging');
  _draggedModelId = null;
}

function handleModelDragOver(evt) {
  evt.preventDefault();
  try { evt.dataTransfer.dropEffect = 'move'; } catch (e) {}
}

function moveAIModel(id, dir) {
  const models = AI_MODELS_STATE.models;
  const i = models.findIndex(m => m.id === id);
  if (i < 0) return;
  // Move past the neighbouring VISIBLE card, not a hidden identical
  // duplicate (swapping with one of those changed nothing on screen).
  const groups = aiModelDisplayGroups(models, AI_MODELS_STATE.activeModelId);
  const gi = groups.findIndex(g => g.rep.id === id);
  const target = groups[gi + dir];
  if (!target) return;
  // Move the whole identical-entry group together: group order follows
  // the first member, so moving only the representative could leave a
  // hidden duplicate behind and the visible order would not change.
  const memberIds = new Set(groups[gi].members.map(m => m.id));
  const block = models.filter(m => memberIds.has(m.id));
  const rest = models.filter(m => !memberIds.has(m.id));
  let insertAt = rest.findIndex(m => m.id === target.members[0].id);
  if (dir > 0) insertAt += target.members.length;
  rest.splice(insertAt, 0, ...block);
  AI_MODELS_STATE.models = rest;
  saveAIModelsState();
  renderAIModelsListInModal();
  if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
  // Keep keyboard focus on the moved card's reorder button.
  setTimeout(() => {
    const b = document.querySelector(`.ai-model-card[data-model-id="${id}"] [data-move="${dir}"]`);
    if (b) b.focus();
  }, 0);
}
window.moveAIModel = moveAIModel;

function handleModelDrop(evt, targetId) {
  evt.preventDefault();
  const draggedId = _draggedModelId || (evt.dataTransfer && evt.dataTransfer.getData('text/plain'));
  if (!draggedId || draggedId === targetId) return;
  const models = AI_MODELS_STATE.models;
  const fromIdx = models.findIndex(m => m.id === draggedId);
  const toIdx = models.findIndex(m => m.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return;
  const [moved] = models.splice(fromIdx, 1);
  models.splice(toIdx, 0, moved);
  saveAIModelsState();
  if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
}

// ===== DISPLAY NAME + DE-DUPLICATION (Batch B, 2026-12-20) =====
// Root cause of the confusing Settings list: remote model control
// (js/remote-model-control.js) rewrites modelId on EVERY Gemini entry,
// so a user with many saved Gemini entries saw 14 cards whose names
// ("Gemini 2.5 Flash") no longer matched the model actually running
// (gemini-3.5-flash-lite), including exact duplicates. The entries
// themselves are the user's and must never be deleted or merged in
// state — so de-duplication is display-only:
//   * a remote-controlled entry is titled by the model really running,
//     with the user's own entry name / chosen model shown underneath;
//   * entries that are identical in every functional field (same
//     effective model, URL, key and options) render as ONE card with a
//     count note; "সরাও" (remove) mode still lists every entry, so
//     nothing becomes unreachable or lost.
function paperlyPrettyModelName(modelId) {
  const id = String(modelId || '').trim();
  if (!id) return 'Model';
  const known = {
    'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
    'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite',
    'gemini-3-flash-preview': 'Gemini 3 Flash Preview',
    'gemini-2.5-flash': 'Gemini 2.5 Flash',
    'gemini-2.5-pro': 'Gemini 2.5 Pro',
    'gemini-decision-2': 'Gemini Decision 2'
  };
  if (known[id]) return known[id];
  return id.split(/[-_]+/).filter(Boolean).map(w =>
    /^[0-9]/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
function aiModelDisplayName(m) {
  if (m && m._remoteControlled) return paperlyPrettyModelName(m.modelId);
  return (m && m.name) || paperlyPrettyModelName(m && m.modelId);
}
function _aiModelGroupKey(m, remoteModelIds) {
  // Remote Gemini entries: the running model is the identity, full
  // stop. The old key also split on apiType, so the same running
  // model saved once as 'gemini' and once as 'auto'/'openai' (the
  // OpenAI-compatible endpoint) rendered as two cards — one সমস্যা,
  // one ঠিক আছে (2026-12-25 hunt). URL, key, status and options are
  // likewise NOT part of the identity. A Gemini-shaped entry whose
  // modelId is one of the remote-controlled models joins that group
  // even if its own _remoteControlled flag is missing/stale.
  // Display-only grouping; state entries untouched, remove mode
  // still lists every entry.
  const modelId = String((m && m.modelId) || '').trim().toLowerCase().replace(/^models\//, '');
  if (m && modelId && geminiModelShape(m) > 0 &&
      (m._remoteControlled || (remoteModelIds && remoteModelIds.has(modelId)))) {
    return 'remote-gemini\n' + modelId;
  }
  return [
    m.apiType || '', String(m.apiUrl || '').trim().replace(/\/+$/, ''),
    m.apiKey || '', m.modelId || '', m.authType || 'auto',
    m.supportsJson === false ? '0' : '1',
    m.supportsVision === false ? '0' : '1',
    m.enableGoogleSearch === false ? '0' : '1',
    m.extraHeaders || '', m.extraBody || ''
  ].join('\n');
}
// Groups in list order. Representative: keyed+ok first (a সমস্যা entry
// must never shadow the ঠিক আছে one for the same model), then keyed,
// then ok, then the active entry, then list order. Keyed means an
// effective key (own or keyguard session copy). The group also
// carries activeMember so "এখন চলছে" stays truthful when the
// representative is a healthier sibling of the active entry.
function aiModelDisplayGroups(models, activeModelId) {
  const list = models || [];
  const remoteModelIds = new Set(list
    .filter(m => m && m._remoteControlled && geminiModelShape(m) > 0)
    .map(m => String(m.modelId || '').trim().toLowerCase().replace(/^models\//, ''))
    .filter(Boolean));
  const sessionKeys = _sessionModelKeys();
  const rank = m => {
    const keyed = !!effectiveAIModelKey(m, sessionKeys);
    const ok = m.status === 'ok';
    return [(keyed && ok) ? 1 : 0, keyed ? 1 : 0, ok ? 1 : 0,
            m.id === activeModelId ? 1 : 0];
  };
  const groups = [];
  const byKey = new Map();
  list.forEach(m => {
    const key = _aiModelGroupKey(m, remoteModelIds);
    let g = byKey.get(key);
    if (!g) {
      g = { rep: m, members: [], activeMember: null,
            kind: key.indexOf('remote-gemini\n') === 0 ? 'remote-gemini' : 'exact' };
      byKey.set(key, g); groups.push(g);
    }
    g.members.push(m);
    if (m.id === activeModelId) g.activeMember = m;
    const a = rank(m), b = rank(g.rep);
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) { if (a[i] > b[i]) g.rep = m; break; }
    }
  });
  return groups;
}
if (typeof window !== 'undefined') {
  window.paperlyPrettyModelName = paperlyPrettyModelName;
  window.aiModelDisplayName = aiModelDisplayName;
  window.aiModelDisplayGroups = aiModelDisplayGroups;
}

// ===== STATUS BADGE HTML =====
function aiModelStatusBadgeHTML(m) {
  if (m.status === 'testing') {
    return `<span class="ai-model-badge testing"><span class="ai-model-mini-spinner"></span>Test হচ্ছে</span>`;
  }
  if (m.status === 'ok') {
    // "ঠিক আছে" = connection tested OK. "চলছে" alone read as "this is the
    // active model", which is the separate এখন চলছে badge on the card.
    return `<span class="ai-model-badge ok" title="${(m.statusMessage || '').replace(/"/g, '&quot;')}">ঠিক আছে</span>`;
  }
  if (m.status === 'error') {
    return `<span class="ai-model-badge error" title="${(m.statusMessage || '').replace(/"/g, '&quot;')}">সমস্যা</span>`;
  }
  return `<span class="ai-model-badge idle">Test করা হয়নি</span>`;
}

// ===== RENDER MODELS LIST IN MODAL =====
function renderAIModelsListInModal() {
  if (typeof window !== 'undefined' && typeof window.paperlyRenderModelCards === 'function' &&
      !renderAIModelsListInModal._inCardHook) {
    renderAIModelsListInModal._inCardHook = true;
    try { window.paperlyRenderModelCards(); } catch (_) {}
    renderAIModelsListInModal._inCardHook = false;
  }
  // Card/button sizing lives in css/styles.css ("Settings compact" block).
  // Do NOT force 44x44 here: that made every card huge and wrapped the
  // action buttons into a right-aligned grid.
  const listEl = document.getElementById('ai-models-list');
  if (!listEl) return;
  if (AI_MODELS_STATE.models.length === 0) { _removeMode.active = false; _removeMode.selected.clear(); }
  _syncTestAllButton();
  if (AI_MODELS_STATE.models.length === 0) {
    listEl.innerHTML = `<div class="ai-model-empty">এখনো কোনো model যোগ করা হয়নি। <b>Model যোগ করো</b> দিয়ে একটা যোগ করো।</div>`;
    return;
  }

  const gripIcon = `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><circle cx="8" cy="6" r="1.5"/><circle cx="16" cy="6" r="1.5"/><circle cx="8" cy="12" r="1.5"/><circle cx="16" cy="12" r="1.5"/><circle cx="8" cy="18" r="1.5"/><circle cx="16" cy="18" r="1.5"/></svg>`;
  const checkIcon = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>`;
  const testIcon = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.7"/><path d="M20 12a8 8 0 0 1-13.7 5.7"/><path d="M17 3v4h-4M7 21v-4h4"/></svg>`;
  const trashIcon = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h14M9 7V4h6v3M8 10v7M12 10v7M16 10v7M7 7l1 14h8l1-14"/></svg>`;
  const infoIcon = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 10v6"/><circle cx="12" cy="7.2" r=".8" fill="currentColor" stroke="none"/></svg>`;

  const _running = _testAllState.running;
  const _testAllBar = (_testAllState.summary && !_running)
    ? `<div class="ai-models-testall-bar" style="margin-bottom:10px;font-size:.85em;opacity:.8;">${escapeHTML(_testAllState.summary)}</div>`
    : '';

  if (_removeMode.active) {
    const total = AI_MODELS_STATE.models.length;
    _removeMode.selected.forEach(id => { if (!AI_MODELS_STATE.models.some(m => m.id === id)) _removeMode.selected.delete(id); });
    const n = _removeMode.selected.size;
    const allMarked = total > 0 && n === total;
    listEl.innerHTML = `
      <div class="ai-models-remove-bar" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;">
        <button type="button" class="topbar-btn" onclick="markAllModelsForRemove()"><span>${allMarked ? 'সব বাছাই তুলে দাও' : 'সব বেছে নাও'}</span></button>
        <button type="button" class="topbar-btn" style="color:var(--danger-color);" onclick="removeMarkedAIModels()" ${n ? '' : 'disabled'}>${trashIcon}<span>বেছে নেওয়াগুলো সরাও (${n})</span></button>
        <span style="font-size:.85em;opacity:.8;">${total}টার মধ্যে ${n}টা বেছে নেওয়া</span>
      </div>` + AI_MODELS_STATE.models.map((m, idx) => {
        const marked = _removeMode.selected.has(m.id);
        return `
      <div class="ai-model-card" data-model-id="${m.id}" onclick="toggleModelRemoveMark('${m.id}')" style="cursor:pointer;${marked ? 'outline:2px solid var(--danger-color);outline-offset:-2px;' : ''}">
        <input type="checkbox" ${marked ? 'checked' : ''} style="margin:0 8px 0 4px;width:18px;height:18px;pointer-events:none;flex:none;" aria-label="সরানোর জন্য বেছে নাও">
        <span class="ai-model-order-badge">${idx + 1}</span>
        <div class="ai-model-card-main">
          <div class="ai-model-card-title"><strong>${escapeHTML(m.name)}</strong> ${aiModelStatusBadgeHTML(m)}</div>
          <div class="ai-model-card-sub">${escapeHTML(m.modelId)}${m._remoteControlled ? ' · Paperly-র model' : ''}${m.id === AI_MODELS_STATE.activeModelId ? ' · এখন চলছে' : ''}</div>
        </div>
      </div>`;
      }).join('');
    return;
  }

  const editIcon = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14 7 3 3"/></svg>`;
  const keyIcon = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4.5"/><path d="m11.2 11.8 8.3-8.3"/><path d="m16 7 3 3"/></svg>`;
  const _groups = aiModelDisplayGroups(AI_MODELS_STATE.models, AI_MODELS_STATE.activeModelId);
  listEl.innerHTML = _testAllBar + _groups.map((g, idx) => { const m = g.rep;
    // Representative may be a healthier sibling of the active entry:
    // "এখন চলছে" belongs to the group, not only to the rep's own id.
    const groupActive = !!g.activeMember;
    const hidden = g.members.length - 1;
    const hiddenNote = hidden > 0
      ? (g.kind === 'remote-gemini'
          ? `এই একই model-এর আরো ${hidden}টা entry এই card-এর আড়ালে আছে (মোট ${g.members.length}টা entry) — সবগুলো দেখতে উপরের “সরাও” চাপ দাও। কোনোটাই মোছা হয়নি।`
          : `আরো ${hidden}টা হুবহু একই entry আছে — সবগুলো দেখতে উপরের “সরাও” চাপ দাও। কোনোটাই মোছা হয়নি।`)
      : '';
    return `
    <div class="ai-model-card ${groupActive ? 'active' : ''}"
      draggable="true"
      data-model-id="${m.id}"
      ondragstart="handleModelDragStart(event, '${m.id}')"
      ondragend="handleModelDragEnd(event)"
      ondragover="handleModelDragOver(event)"
      ondrop="handleModelDrop(event, '${m.id}')">
      <button class="ai-model-drag-handle" title="টেনে ক্রম বদলাও" aria-label="টেনে ক্রম বদলাও">${gripIcon}</button>
      <span class="ai-model-order-badge">${idx + 1}</span>
      <div class="ai-model-card-main">
        <div class="ai-model-card-title">
          ${groupActive ? '<span class="ai-model-active-dot" title="এখন এই model চলছে"></span>' : ''}
          <strong>${escapeHTML(g.kind === 'remote-gemini' ? paperlyPrettyModelName(m.modelId) : aiModelDisplayName(m))}</strong>
          ${groupActive ? '<span class="ai-model-badge ok">এখন চলছে</span>' : ''}
          ${(m._remoteControlled || g.kind === 'remote-gemini') ? '<span class="ai-model-badge idle" title="Paperly থেকে ঠিক করা model">Paperly-র model</span>' : ''}
          ${aiModelStatusBadgeHTML(m)}
          <button class="ai-model-info-btn" onclick="toggleModelInfoPopover('${m.id}')" title="Model-এর তথ্য" aria-label="Model-এর তথ্য">${infoIcon}</button>
        </div>
        <div class="ai-model-card-sub">${escapeHTML(m.modelId)}</div>
        ${m._remoteControlled && (m.name !== aiModelDisplayName(m) || (m._userModelId && m._userModelId !== m.modelId)) ?
          `<div class="ai-model-card-sub" style="opacity:.75">তোমার entry: ${escapeHTML(m.name)}${m._userModelId && m._userModelId !== m.modelId ? ' · তোমার বাছাই: ' + escapeHTML(m._userModelId) : ''}</div>` : ''}
        ${hiddenNote ?
          `<div class="ai-model-card-sub" style="opacity:.75">${hiddenNote}</div>` : ''}
        <div class="ai-model-info-popover" id="popover-${m.id}">
          <span class="info-label">Model ID</span><span class="info-value">${escapeHTML(m.modelId)}</span>
          <span class="info-label">API URL</span><span class="info-value">${escapeHTML(m.apiUrl)}</span>
          <span class="info-label">API-এর ধরন</span><span class="info-value">${escapeHTML(m.apiType || 'openai')}</span>
          ${m.apiType === 'gemini' ? `<span class="info-label">Google Search</span><span class="info-value">${m.enableGoogleSearch !== false ? 'চালু' : 'বন্ধ'}</span>` : ''}
          <span class="info-label">অবস্থা</span><span class="info-value">${escapeHTML(m.statusMessage || 'ঠিক আছে')}</span>
        </div>
      </div>
      <div class="ai-model-card-actions">
        <button type="button" class="topbar-btn" data-move="-1" ${idx === 0 ? 'disabled' : ''} onclick="moveAIModel('${m.id}',-1)" title="আগে নাও (আগে চেষ্টা হবে)" aria-label="আগে নাও">↑</button>
        <button type="button" class="topbar-btn" data-move="1" ${idx === _groups.length - 1 ? 'disabled' : ''} onclick="moveAIModel('${m.id}',1)" title="পরে নাও" aria-label="পরে নাও">↓</button>
        <button type="button" class="topbar-btn" onclick="openAIModelEditDialog('${m.id}')" title="API key বদলাও">${keyIcon}<span class="label-desktop">key বদলাও</span></button>
        ${m.id !== AI_MODELS_STATE.activeModelId ?
          `<button type="button" class="topbar-btn" onclick="setActiveAIModel('${m.id}')">${checkIcon}<span class="label-desktop">ব্যবহার করো</span></button>` :
          `<span class="topbar-btn" style="opacity:.65;cursor:default;">${checkIcon}<span class="label-desktop">এখন চলছে</span></span>`}
        <button type="button" class="topbar-btn" onclick="handleTestExistingModel('${m.id}')">${testIcon}<span class="label-desktop">Test করো</span></button>
        <button type="button" class="topbar-btn" onclick="openAIModelEditDialog('${m.id}')">${editIcon}<span class="label-desktop">বদলাও</span></button>
        <button type="button" class="topbar-btn" style="color:var(--danger-color);" onclick="deleteAIModel('${m.id}')">${trashIcon}<span class="label-desktop">মুছে ফেলো</span></button>
      </div>
    </div>
  `; }).join('');
}

// ===== MODEL INFO POPOVER =====
function toggleModelInfoPopover(modelId) {
  const popover = document.getElementById('popover-' + modelId);
  if (!popover) return;
  document.querySelectorAll('.ai-model-info-popover.open').forEach(el => {
    if (el.id !== 'popover-' + modelId) el.classList.remove('open');
  });
  popover.classList.toggle('open');
}

document.addEventListener('click', function(e) {
  if (!e.target.closest('.ai-model-info-btn')) {
    document.querySelectorAll('.ai-model-info-popover.open').forEach(el => el.classList.remove('open'));
  }
});

// ===== AI MODEL SELECT BAR =====
function sizeAIModelSelect() {
  const select = document.getElementById('active-model-select');
  if (!select) return;
  try {
    const styles = getComputedStyle(select);
    const canvas = sizeAIModelSelect._canvas || (sizeAIModelSelect._canvas = document.createElement('canvas'));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.font = `${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
      let maxTextWidth = 0;
      Array.from(select.options).forEach(opt => {
        maxTextWidth = Math.max(maxTextWidth, ctx.measureText(opt.textContent || '').width);
      });
      const extra = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0) + 36;
      const minWidth = (typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout()) ? 150 : 180;
      select.style.width = `${Math.ceil(Math.max(minWidth, maxTextWidth + extra))}px`;
    } else {
      select.style.width = 'max-content';
    }
    select.style.maxWidth = 'none';
  } catch (_) {
    select.style.width = 'max-content';
    select.style.maxWidth = 'none';
  }
}

function syncActiveModelVisualTheme() {
  const select = document.getElementById('active-model-select');
  const isDark = !!document.body.classList.contains('dark') || !!document.documentElement.classList.contains('dark');

  if (select) {
    select.style.setProperty('background', isDark ? 'rgba(10, 15, 24, 0.97)' : 'rgba(255, 255, 255, 0.92)', 'important');
    select.style.setProperty('border-color', isDark ? 'rgba(155, 167, 206, 0.22)' : 'rgba(128, 135, 170, 0.28)', 'important');
    select.style.setProperty('color', isDark ? '#edf2ff' : '#141a2d', 'important');
    select.style.setProperty('box-shadow', isDark ? 'inset 0 1px 0 rgba(255,255,255,0.03)' : 'inset 0 1px 0 rgba(255,255,255,0.2)', 'important');
  }

  document.querySelectorAll('.ai-model-card.active').forEach(card => {
    card.style.setProperty('background', isDark ?
      'linear-gradient(180deg, rgba(118,102,255,0.37), rgba(8,12,20,0.98))' :
      'linear-gradient(180deg, rgba(87,81,232,0.10), rgba(87,81,232,0.04))', 'important');
    card.style.setProperty('border-color', isDark ? 'rgba(176,165,255,0.95)' : 'rgba(87,81,232,0.75)', 'important');
    card.style.setProperty('color', isDark ? '#edf2ff' : '#141a2d', 'important');
    card.style.setProperty('box-shadow', isDark ?
      '0 0 0 3px rgba(143,130,255,0.22), inset 0 1px 0 rgba(255,255,255,0.04)' :
      '0 0 0 3px rgba(87,81,232,0.08), inset 0 1px 0 rgba(255,255,255,0.06)', 'important');
  });
}

function renderAIModelSelectBar() {
  const select = document.getElementById('active-model-select');
  if (!select) return;
  if (AI_MODELS_STATE.models.length === 0) {
    select.innerHTML = `<option value="">কোনো model যোগ করা হয়নি</option>`;
  } else {
    // Same de-duplication as the Settings list: one option per distinct
    // effective model, labelled by the model really running.
    select.innerHTML = aiModelDisplayGroups(AI_MODELS_STATE.models, AI_MODELS_STATE.activeModelId).map(g => {
      // Value/selected follow the group's active member when there is
      // one (the representative may be a healthier sibling); the label
      // is the model really running either way.
      const shown = g.activeMember || g.rep;
      return `<option value="${shown.id}" ${shown.id === AI_MODELS_STATE.activeModelId ? 'selected' : ''}>${escapeHTML(g.kind === 'remote-gemini' ? paperlyPrettyModelName(g.rep.modelId) : aiModelDisplayName(g.rep))}</option>`;
    }).join('');
  }
  sizeAIModelSelect();
  syncActiveModelVisualTheme();
}

// ========================================================================
// MODEL INFO DIALOG
// ========================================================================
function toggleAIModelsInfo() {
  if (_infoDialogOverlay && _infoDialogOverlay.parentNode) {
    closeAIModelsInfoDialog();
  } else {
    openAIModelsInfoDialog();
  }
}

function openAIModelsInfoDialog() {
  const panel = document.getElementById('ai-model-info-panel');
  let contentHTML = '';

  if (panel) {
    const clone = panel.cloneNode(true);
    // Remove any legacy auto-switch row from the cloned info panel
    const cb = clone.querySelector('#ai-model-autoswitch-checkbox');
    if (cb) {
      const row = cb.closest('label') || cb.parentElement;
      if (row) row.remove();
    }
    clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    contentHTML = clone.innerHTML;
  }

  if (!contentHTML.trim()) {
    contentHTML = '<p style="color:var(--text-secondary);font-size:.9rem;">কোনো তথ্য নেই।</p>';
  }

  _infoDialogOverlay = _createAIDialog(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <h3 style="margin:0;font-size:1.05rem;">Model-এর তথ্য</h3>
      <button type="button" data-act="close" aria-label="বন্ধ করো" style="background:none;border:none;font-size:1.5rem;cursor:pointer;color:var(--text-secondary);line-height:1;padding:0 4px;">&times;</button>
    </div>
    <div>${contentHTML}</div>
  `, () => { _infoDialogOverlay = null; });

  const close = () => { if (_infoDialogOverlay) _infoDialogOverlay._closeFn(); };
  _infoDialogOverlay.querySelector('[data-act="close"]').onclick = close;
}

function closeAIModelsInfoDialog() {
  if (_infoDialogOverlay && _infoDialogOverlay._closeFn) {
    _infoDialogOverlay._closeFn();
  } else {
    _infoDialogOverlay = null;
  }
}

// ========================================================================
// MODAL OPEN/CLOSE
// The main models modal also auto-closes when the user clicks its backdrop.
// ========================================================================
let _settingsEscPop = null;
function openAIModelsModal() {
  const modal = document.getElementById('ai-models-modal');
  if (!modal) return;
  modal.style.display = 'flex';
  // Escape closes Settings. Goes through the shared escape stack, so a
  // dialog opened on top of Settings (edit/add/info) still closes first
  // and Settings only closes on the next Escape.
  if (!_settingsEscPop && typeof window !== 'undefined' && window.paperlyPushEsc) {
    _settingsEscPop = window.paperlyPushEsc(function () {
      _settingsEscPop = null;
      closeAIModelsModal();
    });
  }

  // Bind outside-click → close. Idempotent, so re-opening never double-binds.
  if (!modal.dataset.outsideClickBound) {
    modal.dataset.outsideClickBound = '1';
    modal.addEventListener('click', function (e) {
      // Only close when the click lands on the modal backdrop itself,
      // never when it bubbles up from the card or its children.
      if (e.target === modal) closeAIModelsModal();
    });
  }

  const info = document.getElementById('ai-model-info-panel');
  if (info) info.classList.remove('open');
  const legacyForm = document.getElementById('ai-model-add-form');
  if (legacyForm) {
    legacyForm.classList.remove('open');
    legacyForm.style.display = 'none';
  }

  _syncAutoSwitchCheckbox();

  _removeMode.active = false; _removeMode.selected.clear();
  renderAIModelsListInModal();
  setTimeout(_paperlyArrangeApiKeyTab, 60);
}

function closeAIModelsModal() {
  if (_settingsEscPop) { const pop = _settingsEscPop; _settingsEscPop = null; pop(); }
  _removeMode.active = false; _removeMode.selected.clear();
  closeAIModelsInfoDialog();
  closeAIModelAddDialog();
  const modal = document.getElementById('ai-models-modal');
  if (modal) modal.style.display = 'none';
}

// ===== MARK MODEL SUCCESS/FAILURE =====
function markModelFailure(cfg, err) {
  try {
    const stateModel = AI_MODELS_STATE.models.find(m => m.id === cfg.id);
    if (!stateModel) return;
    stateModel.status = 'error';
    stateModel.statusMessage = describeAIErrorForToast(err);
    stateModel.lastErrorAt = Date.now();
    stateModel.failureCount = (stateModel.failureCount || 0) + 1;
    saveAIModelsState();
    if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
    if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  } catch (e) {}
}

function markModelSuccess(cfg) {
  try {
    const stateModel = AI_MODELS_STATE.models.find(m => m.id === cfg.id);
    if (!stateModel) return;
    stateModel.status = 'ok';
    stateModel.statusMessage = 'সংযোগ হয়েছে';
    stateModel.lastSuccessAt = Date.now();
    stateModel.failureCount = 0;
    saveAIModelsState();
    if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
    if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  } catch (e) {}
}

function switchActiveModelTo(cfg, previousCfg) {
  if (!cfg) return;
  try {
    AI_MODELS_STATE.activeModelId = cfg.id;
    saveAIModelsState();
    if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
    if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
  } catch (e) {}
  if (cfg.id !== (previousCfg && previousCfg.id)) {
    if (typeof displayToastNotification === 'function') {
      displayToastNotification(`"${cfg.name}" model-এ চলে গেছে`);
    }
  }
}

function describeAIErrorForToast(err) {
  if (!err) return 'API-তে সমস্যা';
  const status = Number(err.status) || 0;
  const detail = String((err.detail || err.message) || '').toLowerCase();
  const kind = err.kind || '';

  if (detail.includes('quota') || /rate.?limit|too many requests|insufficient_quota|billing|payment|required.*balance|exceeded.*limit|usage.?limit|credits?\b/.test(detail) || status === 429) {
    return 'quota/সীমা শেষ';
  }
  if (/model.*(not found|unavailable|does not exist|deprecated|retired)|unknown model|invalid model/.test(detail)) {
    return 'model পাওয়া যাচ্ছে না';
  }
  if (status === 401 || status === 403) return `HTTP ${status}`;
  if (kind === 'network' || /network|cors|timeout|timed out|fetch failed|gateway|temporarily|overloaded|server error|service unavailable|bad gateway|connection/.test(detail)) {
    return `সাময়িক/API সমস্যা${status ? ` (${status})` : ''}`;
  }
  return status ? `HTTP ${status}` : 'API-তে সমস্যা';
}

function classifyAIError(err) {
  if (!err) return { shouldFallback: true, retryableLocally: false };
  const status = Number(err.status) || 0;
  const detail = String((err.detail || err.message) || '').toLowerCase();
  const kind = err.kind || '';

  const quota = /quota|rate.?limit|too many requests|insufficient_quota|billing|payment|required.*balance|exceeded.*limit|usage.?limit|credits?\b/.test(detail);
  const unavailable = /model.*(not found|unavailable|does not exist|deprecated|retired)|unknown model|invalid model/.test(detail);
  const transient = kind === 'network' || /network|cors|timeout|timed out|fetch failed|gateway|temporarily|overloaded|server error|service unavailable|bad gateway|connection/.test(detail);
  const httpRetryable = status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
  const authOrConfig = status === 401 || status === 403;
  const emptyOrMalformed = kind === 'empty_response' || kind === 'malformed_response';
  const retryableLocally = !authOrConfig && !unavailable && !quota && (transient || httpRetryable || emptyOrMalformed);
  return { status, detail, kind, quota, unavailable, transient, httpRetryable, authOrConfig, emptyOrMalformed, retryableLocally, shouldFallback: true };
}

// ============================================================
// WINDOW EXPOSURE – AI Models
// ============================================================

// ===== API key tab layout: simple key card first, advanced collapsed =====
// The simple key card + picture guide live in remote-model-control.js; this
// only rearranges/enhances what is already in the DOM (no key logic here).
let _paperlyArranging = false;
function _paperlyHasAnyKey() {
  return (AI_MODELS_STATE.models || []).some(m => (m.apiKey || '').trim());
}
function _paperlyArrangeApiKeyTab() {
  if (_paperlyArranging) return;
  const panel = document.querySelector('.settings-tab-panel[data-panel="ai-models"]');
  if (!panel) return;
  _paperlyArranging = true;
  try {
    const card = document.getElementById('paperly-simple-key-card');
    const hasKey = _paperlyHasAnyKey();
    let details = document.getElementById('paperly-advanced-options');
    if (!hasKey) {
      if (card && panel.firstElementChild !== card) panel.insertBefore(card, panel.firstChild);
      if (!details) {
        details = document.createElement('details');
        details.id = 'paperly-advanced-options';
        details.style.cssText = 'margin-top:6px;border-top:1px solid var(--border-color,rgba(0,0,0,.12));padding-top:10px;';
        const sum = document.createElement('summary');
        sum.textContent = 'আরো option';
        sum.style.cssText = 'cursor:pointer;font-weight:700;font-size:.92rem;padding:10px 2px;min-height:44px;box-sizing:border-box;';
        details.appendChild(sum);
        // Everything except the simple key card is advanced: info, add-model
        // form/toolbar, model list toolbar.
        Array.from(panel.children).forEach(ch => { if (ch !== card) details.appendChild(ch); });
        panel.appendChild(details);
      }
    } else if (details) {
      // Key আছে: advanced খুলে স্বাভাবিক অবস্থায় ফেরত নাও।
      Array.from(details.children).forEach(ch => { if (ch.tagName !== 'SUMMARY') panel.insertBefore(ch, details); });
      details.remove();
    }
    _paperlyEnhanceSimpleKeyCard(card, hasKey);
    _paperlyEnhanceKeyGuide();
  } catch (e) { console.warn('[Paperly] api-key tab arrange failed', e); }
  finally { _paperlyArranging = false; }
}

function _paperlyEnhanceSimpleKeyCard(card, hasKey) {
  if (!card) return;
  const input = card.querySelector('#paperly-simple-key-input');
  if (input && !card.querySelector('[data-paperly-key-tools]')) {
    const tools = document.createElement('span');
    tools.setAttribute('data-paperly-key-tools', '1');
    tools.style.cssText = 'display:inline-flex;gap:6px;flex-wrap:wrap;';
    const mk = (label, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'topbar-btn'; b.textContent = label;
      b.style.minHeight = '44px'; b.onclick = fn; tools.appendChild(b); return b;
    };
    mk('দেখাও', (e) => {
      input.type = input.type === 'password' ? 'text' : 'password';
      e.currentTarget.textContent = input.type === 'password' ? 'দেখাও' : 'লুকাও';
    });
    mk('Paste করো', async () => {
      try { const t = await navigator.clipboard.readText(); if (t) { input.value = t.trim(); input.focus(); } }
      catch (_) { input.focus(); }
    });
    if (hasKey) mk('key বদলাও', () => { input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
    input.parentElement.appendChild(tools);
    const preview = document.createElement('div');
    preview.setAttribute('data-paperly-key-preview', '1');
    preview.style.cssText = 'font-size:.8rem;opacity:.75;margin-top:6px;';
    card.appendChild(preview);
  }
  const preview = card.querySelector('[data-paperly-key-preview]');
  if (preview) {
    const m = (AI_MODELS_STATE.models || []).find(x => (x.apiKey || '').trim());
    const v = m ? m.apiKey.trim() : '';
    const txt = v
      ? 'এখনকার key: ' + v.slice(0, 4) + '••••••' + (v.length > 8 ? v.slice(-4) : '') + ' — বদলাতে নতুন key বসিয়ে Save করো।'
      : '';
    if (preview.textContent !== txt) preview.textContent = txt;
  }
  // Error state gets a retry hint (Save button itself retries).
  const status = card.querySelector('#paperly-simple-key-status');
  if (status && /কাজ করলো না|আগে key/.test(status.textContent) && !status.querySelector('[data-paperly-key-retry]')) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'topbar-btn'; b.textContent = 'আবার চেষ্টা করো';
    b.setAttribute('data-paperly-key-retry', '1');
    b.style.cssText = 'margin-top:8px;min-height:44px;';
    b.onclick = () => { if (input) input.focus(); };
    status.appendChild(document.createElement('br')); status.appendChild(b);
  }
}

const _PAPERLY_GUIDE_CAPTIONS = [
  'ধাপ ১: AI Studio খুলে Google account দিয়ে লগইন করো।',
  'ধাপ ২: “Create API key” বাটনে চাপ দাও।',
  'ধাপ ৩: তৈরি key-টা copy করো — পুরোটা copy হয়েছে কিনা দেখো।',
  'ধাপ ৪: Paperly-তে ফিরে key বসানোর ঘরে paste করে Save করো।'
];
function _paperlyEnhanceKeyGuide() {
  const guide = document.getElementById('paperly-key-guide');
  if (!guide) return;
  const img = guide.querySelector('img');
  const stepMatch = /ধাপ\s*(\d+)/.exec(guide.textContent || '');
  const step = stepMatch ? parseInt(stepMatch[1], 10) : 1;
  let cap = guide.querySelector('[data-paperly-guide-caption]');
  if (!cap) {
    cap = document.createElement('div');
    cap.setAttribute('data-paperly-guide-caption', '1');
    cap.style.cssText = 'font-size:.9rem;line-height:1.55;margin-top:6px;opacity:.85;';
    const anchor = img && img.parentElement;
    if (anchor) anchor.appendChild(cap);
  }
  const _capTxt = _PAPERLY_GUIDE_CAPTIONS[step - 1] || '';
  if (cap.textContent !== _capTxt) cap.textContent = _capTxt;
  if (img && !img.dataset.paperlyGuideBound) {
    img.dataset.paperlyGuideBound = '1';
    img.addEventListener('error', () => {
      cap.textContent = 'ছবিটা লোড হয়নি। internet দেখে আবার চেষ্টা করো।';
      if (!guide.querySelector('[data-paperly-guide-retry]')) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'topbar-btn'; b.textContent = 'আবার চেষ্টা করো';
        b.setAttribute('data-paperly-guide-retry', '1');
        b.style.cssText = 'margin-top:8px;min-height:44px;';
        b.onclick = () => { const src = img.src; img.src = ''; img.src = src; };
        cap.parentElement.appendChild(b);
      }
    });
  }
  if (!guide.querySelector('[data-paperly-guide-goto]')) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'topbar-btn btn-primary';
    b.textContent = 'key বসানোর ঘরে যাও';
    b.setAttribute('data-paperly-guide-goto', '1');
    b.style.cssText = 'margin-top:10px;min-height:44px;';
    b.onclick = () => {
      guide.remove();
      if (typeof openAIModelsModal === 'function') openAIModelsModal();
      if (typeof window.showSettingsTab === 'function') window.showSettingsTab('ai-models');
      setTimeout(() => {
        _paperlyArrangeApiKeyTab();
        const input = document.getElementById('paperly-simple-key-input');
        if (input) { input.scrollIntoView({ block: 'center' }); input.focus(); }
      }, 120);
    };
    const host = (img && img.parentElement) || guide;
    host.appendChild(b);
  }
}
window.paperlyArrangeApiKeyTab = _paperlyArrangeApiKeyTab;
(function _watchApiKeyTab() {
  let timer = null;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(_paperlyArrangeApiKeyTab, 250); };
  const start = () => {
    try { new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true }); } catch (_) {}
    schedule();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

window.openAIModelsModal = openAIModelsModal;
window.closeAIModelsModal = closeAIModelsModal;
window.toggleAIModelsInfo = toggleAIModelsInfo;
window.openAIModelsInfoDialog = openAIModelsInfoDialog;
window.closeAIModelsInfoDialog = closeAIModelsInfoDialog;
window.handleAutoSwitchToggle = handleAutoSwitchToggle;
window.getAutoSwitchEnabled = getAutoSwitchEnabled;
window.setAutoSwitchEnabled = setAutoSwitchEnabled;
window.importAIModels = importAIModels;
window.exportAIModels = exportAIModels;
window.toggleAIModelAddForm = toggleAIModelAddForm;
window.openAIModelAddDialog = openAIModelAddDialog;
window.closeAIModelAddDialog = closeAIModelAddDialog;
window.clearAIModelForm = clearAIModelForm;
window.handleAddNewAIModel = handleAddNewAIModel;
window.loadAIModelsState = loadAIModelsState;
window.saveAIModelsState = saveAIModelsState;
window.getActiveAIModel = getActiveAIModel;
window.findGeminiModelConfig = findGeminiModelConfig;
window.geminiModelShape = geminiModelShape;
window.isGeminiShapedAIModel = isGeminiShapedAIModel;
window.effectiveAIModelKey = effectiveAIModelKey;
window.paperlyNativeGeminiUrl = paperlyNativeGeminiUrl;
window.setActiveAIModel = setActiveAIModel;
window.testAIModelConnection = testAIModelConnection;
window.handleTestAllModels = handleTestAllModels;
window.openAIModelEditDialog = openAIModelEditDialog;
window.toggleAIModelsRemoveMode = toggleAIModelsRemoveMode;
window.toggleModelRemoveMark = toggleModelRemoveMark;
window.markAllModelsForRemove = markAllModelsForRemove;
window.removeMarkedAIModels = removeMarkedAIModels;
window.askImportApiType = askImportApiType;
window.normalizeAIModelApiUrl = normalizeAIModelApiUrl;
window.renderAIModelSelectBar = renderAIModelSelectBar;
window.sizeAIModelSelect = sizeAIModelSelect;
window.switchActiveModelTo = switchActiveModelTo;
window.markModelSuccess = markModelSuccess;
window.markModelFailure = markModelFailure;
window.classifyAIError = classifyAIError;
window.describeAIErrorForToast = describeAIErrorForToast;
window.probeAIModelHealth = probeAIModelHealth;
window.handleSmartPasteModel = handleSmartPasteModel;
window.handleDetectAIModels = handleDetectAIModels;
window.resolveAIModelApiType = resolveAIModelApiType;
window.buildAIRequest = buildAIRequest;
window.parseAIResponseText = parseAIResponseText;
window.fetchAIModelList = fetchAIModelList;
window.completeAIBareUrl = completeAIBareUrl;
window.parseModelPasteText = parseModelPasteText;
window._aiNetworkHint = _aiNetworkHint;
window._aiLocalFetchOpts = _aiLocalFetchOpts;
window._aiExplainNetworkFailure = _aiExplainNetworkFailure;
