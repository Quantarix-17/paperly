// ========================================================================
// UI HELPERS - Toast, Progress, Theme, and General UI Utilities
// ========================================================================

// ===== TOAST NOTIFICATION =====
let toastHideTimer = null;

function displayToastNotification(msg) {
  const toast = document.getElementById('toast-notification');
  if (!toast) return;
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.textContent = msg;
  clearTimeout(toastHideTimer);
  if (toast.classList.contains('show')) {
    // already visible: let it slide down and rise again so the new message is noticed
    toast.classList.remove('show');
    void toast.offsetWidth;
    setTimeout(() => toast.classList.add('show'), 60);
  } else {
    toast.classList.add('show');
  }
  toastHideTimer = setTimeout(() => toast.classList.remove('show'), 3200);
}

// ===== Escape stack: ONE layer closes per Escape press =====
// Overlays/menus push a close fn when they open and pop it when they
// close; the topmost layer wins and the event never reaches lower
// layers (drawer, menus, dialogs) underneath.
(function () {
  var stack = [];
  window.paperlyPushEsc = function (fn) {
    var entry = { fn: fn };
    stack.push(entry);
    return function pop() {
      var i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  };
  window.paperlyEscDepth = function () { return stack.length; };
  // One floating panel at a time: opening theme/+/⋮/export closes the
  // others instead of stacking them (background panel used to stay
  // visible under the new one, and Esc then closed the wrong layer).
  window.paperlyClosePanels = function (exceptId) {
    ['paperly-theme-picker', 'paperly-plus-menu'].forEach(function (id) {
      if (id === exceptId) return;
      var el = document.getElementById(id);
      if (!el) return;
      if (el._closePanel) el._closePanel();
      else { if (el._popEsc) el._popEsc(); el.remove(); }
    });
    if (exceptId !== 'export-menu-panel' && typeof window.closeExportMenu === 'function') {
      var ex = document.getElementById('export-menu-panel');
      if (ex && ex.classList.contains('open')) window.closeExportMenu();
    }
    if (exceptId !== 'topbar-actions' && typeof closeTopbarMenu === 'function') closeTopbarMenu();
  };
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !stack.length) return;
    e.preventDefault();
    e.stopPropagation();
    var top = stack[stack.length - 1];
    try { top.fn(); } catch (_) {}
  }, true);
})();

// ===== In-app confirmation dialog =====
// Native confirm() is invisible in some embedded/automated browsers
// (auto-dismissed, returns false), so actions guarded by it looked
// completely dead — e.g. "Remove page" with 2 pages did nothing and
// showed no toast or confirmation. This dialog is always visible,
// closes on Escape/backdrop (cancel), and resolves true only on an
// explicit tap of the confirm button.
window.paperlyConfirmDialog = function (title, body, confirmLabel) {
  return new Promise(function (resolve) {
    var old = document.getElementById('paperly-confirm-dialog');
    if (old) old.remove();
    var wrap = document.createElement('div');
    wrap.id = 'paperly-confirm-dialog';
    wrap.setAttribute('role', 'alertdialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.style.cssText = 'position:fixed;inset:0;z-index:200002;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:20px';
    wrap.innerHTML =
      '<div style="background:var(--glass-bg-strong,#fff);color:var(--text-primary,#111);border-radius:18px;padding:22px;max-width:380px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35)">' +
      '<div data-role="title" style="font-weight:800;font-size:1.02rem;line-height:1.45"></div>' +
      (body ? '<div data-role="body" style="font-size:.9rem;line-height:1.55;opacity:.8;margin-top:8px"></div>' : '') +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px;flex-wrap:wrap">' +
      '<button type="button" class="topbar-btn" data-act="cancel">বাদ দাও</button>' +
      '<button type="button" class="topbar-btn btn-primary" data-act="ok"></button></div></div>';
    wrap.querySelector('[data-role="title"]').textContent = title || '';
    if (body) wrap.querySelector('[data-role="body"]').textContent = body;
    wrap.querySelector('[data-act="ok"]').textContent = confirmLabel || 'ঠিক আছে';
    var done = false;
    function finish(v) {
      if (done) return;
      done = true;
      if (wrap._popEsc) wrap._popEsc();
      wrap.remove();
      resolve(v);
    }
    wrap.querySelector('[data-act="cancel"]').onclick = function () { finish(false); };
    wrap.querySelector('[data-act="ok"]').onclick = function () { finish(true); };
    wrap.addEventListener('click', function (e) { if (e.target === wrap) finish(false); });
    document.body.appendChild(wrap);
    if (window.paperlyPushEsc) wrap._popEsc = window.paperlyPushEsc(function () { finish(false); });
    var okBtn = wrap.querySelector('[data-act="ok"]');
    if (okBtn) okBtn.focus();
  });
};

// ============================================================
// QUOTES — এখন সব উক্তি ai-quotes.js (AIQuote) থেকে আসে।
// প্রতিবার নতুন করে AI তৈরি করে; কিছুই সেভ/ক্যাশ হয় না।
// ============================================================
// আগের সংস্করণের সেভ করা পুরোনো উক্তি একবার মুছে ফেলা হচ্ছে
try {
  localStorage.removeItem('ai_bengali_quotes_cache');
  localStorage.removeItem('ai_bengali_quotes_timestamp');
} catch (_) {}
// প্রতিটি উক্তি কত সেকেন্ড দেখানো হবে
const QUOTE_ROTATION_INTERVAL_MS = 18000;

// ============================================================
// GLOBAL PROGRESS UI (ENHANCED)
// ============================================================

const ProgressUI = {
  _interval: null,
  _startTime: 0,
  _estimatedMs: 0,
  _stepStartTime: 0,
  _totalSteps: 0,
  _stepDone: 0,
  _lastPct: 0,
  _mode: 'idle',
  _stageStartPct: 0,
  _stageEndPct: 0,
  _stageStartedAt: 0,
  _previewContainer: null,
  _fileProgressItems: new Map(),

  // ---- Live activity (real events only: labels the app reports + measured time) ----
  _activity: [],
  _activityDirty: false,
  _lastEventAt: 0,
  _finished: false,
  _modelName: '',
  _pageCount: 0,
  _totalPages: 0,

  // ---- Quote Engine (কোনো তালিকা/ইতিহাস রাখা হয় না) ----
  _quoteInterval: null,
  _quoteRunId: 0, // পুরোনো দেরিতে-আসা উত্তর বাদ দিতে
  _quoteBuffer: null,
  _quoteBusy: false,
  _aiQuoteLoading: null,

  _els() {
    return {
      overlay: document.getElementById('global-progress-overlay'),
      title: document.getElementById('progress-overlay-title'),
      subtitle: document.getElementById('progress-overlay-subtitle'),
      fill: document.getElementById('progress-bar-fill'),
      time: document.getElementById('progress-bar-time'),
      preview: document.getElementById('progress-live-preview-scroll'),
      previewWrap: document.getElementById('progress-live-preview-wrap'),
      badge: document.getElementById('progress-model-badge'),
      scope: document.getElementById('progress-scope'),
      steps: document.getElementById('progress-steps'),
      pageCount: document.getElementById('progress-page-count'),
      ringFill: document.getElementById('progress-ring-fill'),
      ringIcon: document.getElementById('progress-ring-icon'),
      quoteText: document.getElementById('progress-quote-text'),
      quoteContent: document.getElementById('progress-quote-content'),
      quoteAttribution: document.getElementById('progress-quote-attribution'),
      previewPageLabel: document.getElementById('progress-preview-page-label')
    };
  },

  _RING_CIRC: 2 * Math.PI * 27,

  _formatTime(ms) {
    const sec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    if (sec < 60) return sec + 's';
    return Math.floor(sec / 60) + 'm ' + String(sec % 60).padStart(2, '0') + 's';
  },

  _elapsed() {
    return this._formatTime(Date.now() - this._startTime);
  },

  // No percentage numbers are shown anymore — the bar and ring stay in a
  // continuous "Play Store"-style indeterminate motion for the whole
  // operation. We still track _lastPct internally (used by the time
  // estimator), but it never drives a visible width or number.
  _setPercent(p, force = false) {
    p = Math.max(0, Math.min(100, Number(p) || 0));
    if (!force && p < this._lastPct) p = this._lastPct;
    this._lastPct = p;
    const { fill, ringFill } = this._els();
    if (fill) fill.classList.add('indeterminate');
    if (ringFill) ringFill.classList.add('indeterminate');
  },

  _setIndeterminate() {
    const { fill, ringFill } = this._els();
    if (fill) fill.classList.add('indeterminate');
    if (ringFill) ringFill.classList.add('indeterminate');
  },

  _setVisualStage(n) {
    const wrap = this._els().steps;
    if (!wrap) return;
    const spans = Array.from(wrap.querySelectorAll('[data-step]'));
    const lines = Array.from(wrap.querySelectorAll('i'));
    spans.forEach(el => {
      const step = Number(el.dataset.step || 0);
      el.classList.toggle('done', step < n);
      el.classList.toggle('active', step === n);
    });
    lines.forEach((el, i) => el.classList.toggle('done', i + 1 < n));
  },


  // ===== GREEN THEME + LIVE ACTIVITY PANEL =====
  // The old "plan / read / write / ..." step chips are removed. In their place the modal shows a
  // live activity timeline that is built ONLY from real events: the status labels the app reports
  // (setLabel / setStage), measured elapsed time, real page counts, real step counts and the model
  // actually in use. Nothing is simulated; if a number is unknown it is simply not shown.
  //
  // IMPORTANT (scroll fix): the modal was growing taller without bound because (a) the activity
  // timeline was stacking items and (b) the file-progress / live preview list kept appending rows
  // with no cap. The live areas below now have a max-height and scroll internally, so the modal
  // stays a fixed, compact size no matter how many files / updates come through.
  _ensureProgressStyle() {
    if (document.getElementById('progress-green-style')) return;
    const st = document.createElement('style');
    st.id = 'progress-green-style';
    st.textContent =
      '#progress-steps{display:none!important}' +
      '#global-progress-overlay{--pg-1:var(--primary-color);--pg-2:var(--primary-color);--pg-3:var(--text-secondary);--pg-soft:rgba(var(--ink-rgb),.08);--pg-line:rgba(var(--ink-rgb),.20)}' +
      '#global-progress-overlay #progress-bar-fill{background-color:transparent!important;background-image:none!important;background-color:var(--primary-color)!important;box-shadow:none}' +
      '#global-progress-overlay #progress-ring-fill{stroke:var(--primary-color)!important}' +
      '#global-progress-overlay #progress-ring-icon{color:var(--primary-color)!important}' +
      '#global-progress-overlay .progress-file-fill{background:var(--primary-color)!important}' +
      '#global-progress-overlay .progress-file-status.done{color:var(--text-secondary)!important}' +
      'html.dark #global-progress-overlay #progress-ring-icon{color:var(--primary-color)!important}' +
      'html.dark #global-progress-overlay .progress-file-status.done{color:var(--text-secondary)!important}' +
      // activity panel
      '.pa-wrap{width:100%;box-sizing:border-box;margin:10px 0 4px;padding:12px 14px;border-radius:14px;border:1px solid var(--pg-line);background:var(--pg-soft);text-align:left}' +
      '.pa-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}' +
      '.pa-live{width:8px;height:8px;border-radius:50%;background:var(--pg-2);box-shadow:0 0 0 0 rgba(var(--ink-rgb),.55);animation:pa-pulse 1.6s infinite}' +
      '.pa-wrap.pa-done .pa-live{animation:none;box-shadow:none}' +
      '.pa-title{font-size:12px;font-weight:700;letter-spacing:.02em;color:var(--text-primary)}' +
      '.pa-beat{margin-left:auto;font-size:11px;opacity:.7;font-variant-numeric:tabular-nums}' +
      '.pa-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}' +
      '.pa-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;border:1px solid var(--pg-line);background:var(--surface-strong);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      // live timeline — capped height, scrolls internally (kept compact)
      '.pa-log{list-style:none;margin:0;padding:0;padding-right:4px;position:relative;max-height:140px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}' +
      '.pa-log::-webkit-scrollbar{width:6px}' +
      '.pa-log::-webkit-scrollbar-track{background:transparent}' +
      '.pa-log::-webkit-scrollbar-thumb{background:rgba(var(--ink-rgb),.35);border-radius:999px}' +
      '.pa-log li{position:relative;display:flex;gap:10px;align-items:flex-start;padding:0 0 9px 18px;font-size:12.5px;line-height:1.45;opacity:.62;animation:pa-in .28s ease both}' +
      '.pa-log li:last-child{padding-bottom:0}' +
      '.pa-log li::before{content:"";position:absolute;left:3px;top:6px;width:8px;height:8px;border-radius:50%;background:var(--pg-1)}' +
      '.pa-log li::after{content:"";position:absolute;left:6.5px;top:15px;bottom:-2px;width:1px;background:var(--pg-line)}' +
      '.pa-log li:last-child::after{display:none}' +
      '.pa-log li.active{opacity:1;font-weight:600}' +
      '.pa-log li.active::before{background:var(--pg-2);box-shadow:0 0 0 3px rgba(var(--ink-rgb),.25);animation:pa-pulse 1.6s infinite}' +
      '.pa-wrap.pa-done .pa-log li.active::before{animation:none;box-shadow:none}' +
      '.pa-log .pa-t{flex:0 0 auto;min-width:38px;font-size:11px;opacity:.65;font-variant-numeric:tabular-nums}' +
      '.pa-log .pa-x{flex:1 1 auto;min-width:0;word-break:break-word}' +
      'html.dark .pa-title{color:var(--text-primary)}' +
      'html.dark .pa-chip{background:var(--surface-strong)}' +
      // file-progress / live preview list — capped height, scrolls internally
      '#progress-live-preview-scroll{max-height:150px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding-right:4px}' +
      '#progress-live-preview-scroll::-webkit-scrollbar{width:6px}' +
      '#progress-live-preview-scroll::-webkit-scrollbar-track{background:transparent}' +
      '#progress-live-preview-scroll::-webkit-scrollbar-thumb{background:rgba(var(--ink-rgb),.35);border-radius:999px}' +
      // AI quote box — capped so a long quote can't stretch the modal
      '#global-progress-overlay .progress-quote-container{max-height:150px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}' +
      '@keyframes pa-pulse{0%{box-shadow:0 0 0 0 rgba(var(--ink-rgb),.55)}70%{box-shadow:0 0 0 7px rgba(var(--ink-rgb),0)}100%{box-shadow:0 0 0 0 rgba(var(--ink-rgb),0)}}' +
      '@keyframes pa-in{from{opacity:0;transform:translateY(4px)}to{opacity:inherit;transform:none}}' +
      '@media (prefers-reduced-motion:reduce){.pa-live,.pa-log li,.pa-log li.active::before{animation:none!important}}';
    document.head.appendChild(st);
  },

  _ensureActivityPanel() {
    this._ensureProgressStyle();
    let panel = document.getElementById('progress-activity');
    const steps = document.getElementById('progress-steps');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'progress-activity';
      panel.className = 'pa-wrap';
      panel.innerHTML =
        '<div class="pa-head"><span class="pa-live"></span><span class="pa-title">এখন যা হচ্ছে</span><span class="pa-beat" id="pa-beat"></span></div>' +
        '<div class="pa-chips" id="pa-chips"></div>' +
        '<ol class="pa-log" id="pa-log"></ol>';
      if (steps && steps.parentNode) {
        steps.parentNode.insertBefore(panel, steps);
      } else {
        const { subtitle } = this._els();
        if (subtitle && subtitle.parentNode) subtitle.parentNode.insertBefore(panel, subtitle.nextSibling);
        else return null;
      }
    }
    if (steps) steps.remove(); // plan / read / write ... chips are gone for good
    return panel;
  },

  _logActivity(text) {
    text = String(text == null ? '' : text).trim();
    if (!text) return;
    const last = this._activity[this._activity.length - 1];
    if (last && last.text === text) return;
    this._activity.push({ at: Date.now(), text });
    if (this._activity.length > 5) this._activity.shift();
    this._lastEventAt = Date.now();
    this._activityDirty = true;
    this._renderActivity();
  },

  _resetActivity(first) {
    this._activity = [];
    this._activityDirty = true;
    this._finished = false;
    this._modelName = '';
    this._lastEventAt = Date.now();
    this._ensureActivityPanel();
    const panel = document.getElementById('progress-activity');
    if (panel) panel.classList.remove('pa-done');
    this._logActivity(first);
    this._renderActivity();
  },

  _finishActivity() {
    this._finished = true;
    this._logActivity('শেষ হয়েছে');
    const panel = document.getElementById('progress-activity');
    if (panel) panel.classList.add('pa-done');
    this._activityDirty = true;
    this._renderActivity();
  },

  _clearActivity() {
    this._activity = [];
    this._activityDirty = false;
    this._finished = false;
    const log = document.getElementById('pa-log');
    if (log) log.innerHTML = '';
  },

  _renderActivity() {
    const chips = document.getElementById('pa-chips');
    const log = document.getElementById('pa-log');
    const beat = document.getElementById('pa-beat');
    if (!chips || !log) return;
    const now = Date.now();

    // chips: only facts that are actually known (no emojis)
    const items = [];
    items.push('সময় কেটেছে ' + this._formatTime(this._finished ? (this._lastEventAt - this._startTime) : (now - this._startTime)));
    if (this._totalPages > 0) items.push(`পৃষ্ঠা ${this._pageCount}/${this._totalPages}`);
    if (this._totalSteps > 0) items.push(`ধাপ ${this._stepDone}/${this._totalSteps}`);
    if (this._modelName) items.push(this._modelName);
    const sig = items.join('|');
    if (chips.dataset.sig !== sig) {
      chips.dataset.sig = sig;
      chips.innerHTML = '';
      items.forEach(tx => {
        const c = document.createElement('span');
        c.className = 'pa-chip';
        c.textContent = tx;
        chips.appendChild(c);
      });
    }

    // heartbeat: honest "last update" age, so a long wait never looks frozen
    if (beat) {
      if (this._finished) beat.textContent = '';
      else {
        const age = Math.max(0, Math.round((now - this._lastEventAt) / 1000));
        beat.textContent = age < 6 ? 'এইমাত্র আপডেট হয়েছে' : (age < 20 ? `শেষ আপডেট ${age} সেকেন্ড আগে` : `কাজ চলছে · শেষ আপডেট ${age} সেকেন্ড আগে`);
      }
    }

    // timeline: rebuilt only when something real happened (or pages changed)
    const pageSuffix = (!this._finished && this._totalPages > 0) ? ` - পৃষ্ঠা ${this._pageCount}/${this._totalPages}` : '';
    const logSig = this._activity.map(a => a.at + a.text).join('|') + '#' + pageSuffix + '#' + this._finished;
    if (!this._activityDirty && log.dataset.sig === logSig) return;
    this._activityDirty = false;
    log.dataset.sig = logSig;

    // remember scroll position — if the user was pinned to the bottom,
    // keep the newest item in view after the rebuild; if they scrolled up
    // to read history, leave it alone so we don't yank them around.
    const wasAtBottom = (log.scrollHeight - log.scrollTop - log.clientHeight) < 24;

    log.innerHTML = '';
    this._activity.forEach((a, i) => {
      const li = document.createElement('li');
      const isLast = i === this._activity.length - 1;
      if (isLast) li.className = 'active';
      const t = document.createElement('span');
      t.className = 'pa-t';
      t.textContent = '+' + this._formatTime(a.at - this._startTime);
      const x = document.createElement('span');
      x.className = 'pa-x';
      x.textContent = a.text + (isLast ? pageSuffix : '');
      li.append(t, x);
      log.appendChild(li);
    });

    if (wasAtBottom) log.scrollTop = log.scrollHeight;
  },

  _startTicker() {
    if (this._interval) clearInterval(this._interval);
    this._interval = setInterval(() => {
      if (typeof isCancellationRequested !== 'undefined' && isCancellationRequested) return;
      if (!this._startTime) return;
      const now = Date.now(),
        elapsed = now - this._startTime;
      const { time, fill } = this._els();

      if (this._mode === 'indeterminate') {
        if (fill) fill.classList.add('indeterminate');
        if (time) time.textContent = `সময় কেটেছে ${this._formatTime(elapsed)} • AI কাজ করছে…`;
      } else if (this._mode === 'steps') {
        const remain = Math.max(0, this._totalSteps - this._stepDone);
        if (this._stepDone > 0 && remain > 0) {
          const avg = (now - this._stepStartTime) / this._stepDone;
          if (time) time.textContent = `সময় কেটেছে ${this._formatTime(elapsed)} • আরো ~${this._formatTime(avg * remain)} বাকি`;
        } else if (time) {
          time.textContent = `সময় কেটেছে ${this._formatTime(elapsed)} • ${remain ? 'হিসাব করা হচ্ছে…' : 'শেষের দিকে…'}`;
        }
      } else if (this._mode === 'estimate') {
        const rem = Math.max(0, this._estimatedMs - elapsed);
        const span = Math.max(1, this._stageEndPct - this._stageStartPct);
        const target = this._stageStartPct + span * (1 - Math.exp(-elapsed / Math.max(6500, this._estimatedMs * 0.65)));
        this._setPercent(Math.max(this._lastPct, target));
        if (time) {
          time.textContent = rem > 1000 ?
            `সময় কেটেছে ${this._formatTime(elapsed)} • আনুমানিক আরো ~${this._formatTime(rem)} বাকি` :
            `সময় কেটেছে ${this._formatTime(elapsed)} • শেষ হচ্ছে…`;
        }
      } else {
        const span = Math.max(1, this._stageEndPct - this._stageStartPct);
        const stageElapsed = now - this._stageStartedAt;
        const target = this._stageStartPct + Math.min(span * 0.82, span * (1 - Math.exp(-stageElapsed / 9000)));
        this._setPercent(Math.max(this._lastPct, target));
        if (time) time.textContent = `সময় কেটেছে ${this._formatTime(elapsed)} • কাজ চলছে…`;
      }
      
      this._updatePageCountDisplay();
      this._renderActivity();
    }, 250);
  },

  _updatePageCountDisplay() {
    const el = this._els().pageCount;
    if (!el) return;
    if (this._totalPages > 0) {
      el.textContent = `পৃষ্ঠা ${this._pageCount} / ${this._totalPages}`;
      el.style.display = 'block';
    } else {
      el.style.display = 'none';
    }
  },

  // ===== QUOTE ENGINE — প্রতিবার নতুন AI উক্তি (ai-quotes.js) =====
  // কিছুই সেভ হয় না। শুধু "পরের উক্তি" আগে থেকে তৈরি করে মেমরিতে রাখা হয়,
  // একবার দেখানোর পর বা modal বন্ধ হলে ফেলে দেওয়া হয়।
  _setQuoteText(text, attribution) {
    const { quoteContent, quoteAttribution, quoteText } = this._els();
    if (!quoteContent || !quoteText) return;
    quoteContent.textContent = text || '';
    if (quoteAttribution) quoteAttribution.textContent = attribution || '';
    quoteText.classList.toggle('visible', !!text);
    // লেখা না থাকলে বক্সটাই লুকাই — নইলে ছবির মতো ফাঁকা বক্স পড়ে থাকে
    const box = quoteText.closest('.progress-quote-container');
    if (box) box.style.display = text ? '' : 'none';
  },

  _clearQuote() { this._setQuoteText('', ''); },

  _showQuote(quote) {
    const { quoteText } = this._els();
    if (!quote || !quote.text || !quoteText) return;
    quoteText.classList.remove('visible');
    const myRun = this._quoteRunId;
    setTimeout(() => { if (myRun === this._quoteRunId) this._setQuoteText(quote.text, 'AI'); }, 300);
  },

  // ai-quotes.js লোড না থাকলে নিজে থেকে লোড করার চেষ্টা (HTML-এ script tag ভুলে গেলেও কাজ করবে)
  _ensureAIQuote() {
    if (typeof AIQuote !== 'undefined' && AIQuote.generate) return Promise.resolve(true);
    if (!this._aiQuoteLoading) {
      this._aiQuoteLoading = new Promise(resolve => {
        const sc = document.createElement('script');
        sc.src = 'js/ai-quotes.js';
        sc.onload = () => resolve(typeof AIQuote !== 'undefined');
        sc.onerror = () => { console.warn('[Quotes] ai-quotes.js not loaded — keep the file next to index.html or add <script src="ai-quotes.js">.'); resolve(false); };
        document.head.appendChild(sc);
      });
    }
    return this._aiQuoteLoading;
  },

  async _generateQuote(runId) {
    if (!(await this._ensureAIQuote())) return null;
    for (let i = 0; i < 3; i++) {
      if (runId !== this._quoteRunId) return null;
      try {
        const q = await AIQuote.generate();
        if (runId !== this._quoteRunId) return null;
        if (q) return q;
      } catch (e) { console.warn('[Quotes] generation error:', e && e.message); }
      await new Promise(r => setTimeout(r, 1500 * (i + 1)));
    }
    return null;
  },

  // Preference switch "Show quotes" (Settings → Preference). Default: ON.
  _quotesEnabled() {
    try {
      if (typeof window.getStudioSetting === 'function') return window.getStudioSetting('showQuotes') !== false;
    } catch (_) {}
    return true;
  },

  // Switch flipped while the processing modal is open: apply it immediately.
  _onQuoteSettingChanged() {
    const ov = this._els().overlay;
    if (!ov || ov.style.display !== 'flex') return;
    if (!this._quotesEnabled()) {
      this._stopQuoteRotation();
      this._clearQuote();
    } else if (!this._finished && !this._quoteInterval) {
      this._startQuoteRotation();
    }
  },

  _startQuoteRotation() {
    this._stopQuoteRotation();
    // সুইচ অফ থাকলে উক্তি দেখানো হবে না, কোনো AI কলও হবে না
    if (!this._quotesEnabled()) { this._clearQuote(); return; }
    const runId = ++this._quoteRunId;
    // জায়গাটা ফাঁকা না রেখে অপেক্ষার লেখা দেখাই (পুরোনো উক্তি নয়)
    this._setQuoteText('নতুন উক্তি লেখা হচ্ছে…', '');
    this._quoteBuffer = null;
    this._quoteBusy = false;

    (async () => {
      let first = null;
      for (let round = 0; round < 4 && !first; round++) {
        first = await this._generateQuote(runId);
        if (runId !== this._quoteRunId) return;
        if (!first) await new Promise(r => setTimeout(r, 3000)); // লোডিং লেখা থাকে, বক্স ফাঁকা হয় না
        if (runId !== this._quoteRunId) return;
      }
      if (first) this._showQuote(first); else this._clearQuote();
      this._quoteBuffer = this._generateQuote(runId); // পরেরটা আগে থেকে তৈরি
    })();

    this._quoteInterval = setInterval(async () => {
      if (runId !== this._quoteRunId || this._quoteBusy || !this._quoteBuffer) return;
      this._quoteBusy = true;
      try {
        const next = await this._quoteBuffer;
        if (runId !== this._quoteRunId) return;
        this._quoteBuffer = this._generateQuote(runId);
        if (next) this._showQuote(next); // তৈরি না হলে আগেরটাই থাকে, ফাঁকা হয় না
      } finally { this._quoteBusy = false; }
    }, QUOTE_ROTATION_INTERVAL_MS);
  },

  _stopQuoteRotation() {
    this._quoteRunId++; // চলমান অনুরোধের ফল আর দেখানো হবে না
    this._quoteBuffer = null; // আগে থেকে তৈরি উক্তিও ফেলে দেওয়া হয়
    if (this._quoteInterval) {
      clearInterval(this._quoteInterval);
      this._quoteInterval = null;
    }
  },

  // ===== LIVE PAGE NUMBER UPDATE (NO CONTENT PREVIEW) =====
  updateLivePageNumber(pageNumber, totalPages) {
    this._pageCount = Math.max(0, Number(pageNumber) || 0);
    this._totalPages = Math.max(0, Number(totalPages) || 0);
    this._updatePageCountDisplay();
    const label = this._els().previewPageLabel;
    if (label) {
      label.textContent = totalPages ? `পৃষ্ঠা ${pageNumber || 1} / ${totalPages}` : `পৃষ্ঠা ${pageNumber || 1}`;
    }
  },

  // ===== SHOW =====
  show(title, subtitle) {
    const e = this._els();
    e.overlay.style.display = 'flex';
    e.title.textContent = title || 'কাজ চলছে…';
    e.subtitle.textContent = subtitle || '';
    if (e.badge) e.badge.textContent = '';
    if (e.scope) e.scope.textContent = '';
    if (e.time) e.time.textContent = 'সময় কেটেছে 0s';
    if (e.ringIcon) e.ringIcon.innerHTML = '';
    if (e.fill) { e.fill.classList.add('indeterminate'); e.fill.style.width = ''; }
    if (e.ringFill) e.ringFill.classList.add('indeterminate');

    this._startTime = Date.now();
    this._stepStartTime = this._startTime;
    this._estimatedMs = 0;
    this._totalSteps = 0;
    this._stepDone = 0;
    // প্রোগ্রেস বার ০% থেকে শুরু
    this._lastPct = 0;
    this._mode = 'stage';
    this._stageStartPct = 0;
    this._stageEndPct = 0;
    this._stageStartedAt = this._startTime;
    this._pageCount = 0;
    this._totalPages = 0;
    this._setPercent(0, true);
    this._fileProgressItems.clear();
    
    if (e.preview) e.preview.innerHTML = '';
    this._previewContainer = e.preview;
    if (e.previewWrap) e.previewWrap.classList.remove('has-items');

    this._setVisualStage(1);
    this._updatePageCountDisplay();
    this._resetActivity(subtitle || title || 'কাজ শুরু হয়েছে');

    // লাইভ কোটেশন শুরু
    this._startQuoteRotation();

    const cancel = document.getElementById('cancel-processing-btn');
    if (cancel) { cancel.disabled = false; cancel.textContent = 'বাতিল করো'; }
    // A writer showing this overlay after the user already pressed Stop
    // during the decision/clarify phase must not silently un-cancel the
    // run. Outside a chat send (OCR etc.) show() still resets as before.
    var _inSend = !!(window.APP_STATE && APP_STATE._sendInProgress);
    if (!_inSend && typeof resetCancellationState === 'function') resetCancellationState();

    this._startTicker();
  },

  setLabel(t) {
    const e = this._els().subtitle;
    if (e) e.textContent = t || '';
    if (t) this._logActivity(t);
  },

  setScope(t) {
    const e = this._els().scope;
    if (e) e.textContent = t || '';
  },

  setStage(label, startPct, endPct, { indeterminate = false } = {}) {
    this._mode = indeterminate ? 'indeterminate' : 'stage';
    this._stageStartPct = Math.max(0, Math.min(100, startPct || 0));
    this._stageEndPct = Math.max(this._stageStartPct, Math.min(100, endPct || 0));
    this._stageStartedAt = Date.now();
    const stage = this._stageStartPct < 25 ? 1 : (this._stageStartPct < 72 ? 2 : (this._stageStartPct < 94 ? 3 : 4));
    this._setVisualStage(stage);
    if (label) this.setLabel(label);
    this._setPercent(this._stageStartPct);
    if (indeterminate) this._setIndeterminate();
    this._startTicker();
  },

  startAutoEstimate(seconds) {
    this._setVisualStage(1);
    this._estimatedMs = Math.max(Number(seconds) || 1, 1) * 1000;
    this._totalSteps = 0;
    this._mode = 'estimate';
    this._stageStartPct = 0;
    this._stageEndPct = 92;
    this._stageStartedAt = this._startTime;
    this._startTicker();
  },

  startStepEstimate(total) {
    this._setVisualStage(2);
    if (this._interval) clearInterval(this._interval);
    this._totalSteps = Math.max(Number(total) || 1, 1);
    this._stepDone = 0;
    this._stepStartTime = Date.now();
    this._mode = 'steps';
    this._setPercent(0, true);
    this._startTicker();
  },

  reportStepComplete(done) {
    if (typeof isCancellationRequested !== 'undefined' && isCancellationRequested) return;
    if (Number(done) >= this._totalSteps) this._setVisualStage(3);
    this._stepDone = Math.max(0, Math.min(this._totalSteps, Number(done) || 0));
    this._setPercent((this._stepDone / this._totalSteps) * 100);
    const remain = this._totalSteps - this._stepDone;
    const now = Date.now(),
      elapsed = now - this._startTime;
    const e = this._els().time;
    if (e) {
      e.textContent = remain ?
        `সময় কেটেছে ${this._formatTime(elapsed)} • আরো ~${this._formatTime(((now - this._stepStartTime) / Math.max(this._stepDone, 1)) * remain)} বাকি` :
        `সময় কেটেছে ${this._formatTime(elapsed)} • শেষের দিকে…`;
    }
  },

  finish() {
    if (this._interval) { clearInterval(this._interval);
      this._interval = null; }
    this._setVisualStage(4);
    this._mode = 'done';
    this._lastPct = 100;
    const e = this._els();
    if (e.fill) {
      e.fill.classList.remove('indeterminate');
      e.fill.style.width = '100%';
    }
    if (e.ringFill) {
      e.ringFill.classList.remove('indeterminate');
      e.ringFill.style.strokeDasharray = this._RING_CIRC;
      e.ringFill.style.strokeDashoffset = 0;
    }
    if (e.ringIcon) {
      e.ringIcon.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    if (e.time) e.time.textContent = `শেষ হয়েছে • ${this._elapsed()}`;
    this._finishActivity();
    this._updatePageCountDisplay();
    this._stopQuoteRotation(); // শেষে বাড়তি AI কল নয়; যে উক্তিটা চলছিল সেটাই থাকে
  },

  // Shows the model badge as:  Model #N · <model name>
  // Falls back gracefully when the model can't be found in AI_MODELS_STATE.
  setActiveModel(modelOrName) {
    const e = this._els().badge;
    let badge = '';
    let name = '';
    try {
      let idx = -1;
      const models = (typeof AI_MODELS_STATE !== 'undefined' && Array.isArray(AI_MODELS_STATE.models)) ? AI_MODELS_STATE.models : [];
      if (modelOrName && typeof modelOrName === 'object') {
        if (modelOrName.id) idx = models.findIndex(m => m.id === modelOrName.id);
        if (idx < 0 && modelOrName.name) idx = models.findIndex(m => m.name === modelOrName.name);
        name = modelOrName.name || (idx >= 0 ? (models[idx].name || '') : '');
      } else if (typeof modelOrName === 'string' && modelOrName) {
        const activeId = (typeof AI_MODELS_STATE !== 'undefined') ? AI_MODELS_STATE.activeModelId : null;
        if (activeId) idx = models.findIndex(m => m.id === activeId);
        if (idx < 0) idx = models.findIndex(m => m.name === modelOrName);
        name = modelOrName || (idx >= 0 ? (models[idx].name || '') : '');
      }
      if (idx >= 0) {
        badge = `Model #${idx + 1}` + (name ? ` · ${name}` : '');
      } else {
        badge = name || (typeof modelOrName === 'string' ? modelOrName : (modelOrName && modelOrName.name) || '');
      }
    } catch (_) {
      name = typeof modelOrName === 'string' ? modelOrName : (modelOrName && modelOrName.name) || '';
      badge = name;
    }
    if (e) e.textContent = badge;
    // Chip inside the activity panel stays short — just the model name.
    this._modelName = name || badge;
  },

  setPageCount(current, total) {
    this._pageCount = Math.max(0, Number(current) || 0);
    this._totalPages = Math.max(0, Number(total) || 0);
    this._updatePageCountDisplay();
  },

  incrementPage() {
    if (this._totalPages > 0 && this._pageCount < this._totalPages) {
      this._pageCount++;
      this._updatePageCountDisplay();
      const label = this._els().previewPageLabel;
      if (label) {
        label.textContent = `পৃষ্ঠা ${this._pageCount} / ${this._totalPages}`;
      }
    }
  },

  // ===== FILE PROGRESS (for OCR) =====
  addFileProgress(key, fileName, phase = 'অপেক্ষায় আছে', meta = '') {
    if (!this._previewContainer) return null;
    const existing = this._fileProgressItems.get(key);
    if (existing) return existing;

    const div = document.createElement('div');
    div.className = 'progress-file-item';
    div.dataset.progressFileKey = String(key);
    div.innerHTML = `
      <div class="progress-file-head">
        <span class="progress-file-name"></span>
        <span class="progress-file-status">অপেক্ষায় আছে</span>
      </div>
      <div class="progress-file-meta"></div>
      <div class="progress-file-track"><div class="progress-file-fill"></div></div>
    `;
    div.querySelector('.progress-file-name').textContent = fileName || 'ফাইল';
    div.querySelector('.progress-file-status').textContent = phase || 'অপেক্ষায় আছে';
    div.querySelector('.progress-file-meta').textContent = meta || '';

    this._previewContainer.appendChild(div);
    this._fileProgressItems.set(key, div);
    this._previewContainer.scrollTop = this._previewContainer.scrollHeight;
    const wrap = this._els().previewWrap;
    if (wrap) wrap.classList.add('has-items');
    return div;
  },

  updateFileProgress(key, pct, phase, meta = '', state = 'working') {
    const div = this._fileProgressItems.get(key);
    if (!div) return;
    pct = Math.max(0, Math.min(100, Number(pct) || 0));

    const fill = div.querySelector('.progress-file-fill');
    const status = div.querySelector('.progress-file-status');
    const metaEl = div.querySelector('.progress-file-meta');

    if (fill) fill.style.width = pct + '%';
    if (status) {
      status.className = 'progress-file-status' +
        (state === 'done' ? ' done' : state === 'error' ? ' error' : state === 'fallback' ? ' fallback' : '');
      status.textContent = phase || (state === 'done' ? 'শেষ হয়েছে' : state === 'error' ? 'সমস্যা হয়েছে' : 'কাজ চলছে');
    }
    if (metaEl) metaEl.textContent = (meta || '') + (meta ? ' • ' : '') + Math.round(pct) + '%';
  },

  addPagePreview(label, content, status) {
    // আর ব্যবহার হচ্ছে না — শুধু পেজ নম্বর দেখানো হয়
  },

  clearPreview() {
    if (this._previewContainer) this._previewContainer.innerHTML = '';
    this._fileProgressItems.clear();
    const wrap = this._els().previewWrap;
    if (wrap) wrap.classList.remove('has-items');
  },

  hide() {
    if (this._interval) { clearInterval(this._interval);
      this._interval = null; }
    this._stopQuoteRotation();
    this._clearActivity();
    const e = this._els();
    e.overlay.style.display = 'none';
    if (e.badge) e.badge.textContent = '';
    if (e.scope) e.scope.textContent = '';
    if (e.fill) { e.fill.classList.remove('indeterminate'); e.fill.style.width = ''; }
    if (e.ringFill) e.ringFill.classList.remove('indeterminate');
    if (e.ringIcon) e.ringIcon.innerHTML = '';
    if (e.previewWrap) e.previewWrap.classList.remove('has-items');
    this._pageCount = 0;
    this._totalPages = 0;
    this._updatePageCountDisplay();
  }
};

// ===== THEME MANAGEMENT =====
// Keeps the mobile status bar / system navigation bar colour in step with the app theme.
function syncSystemBarTheme(isDark) {
  const color = isDark ? '#0B1220' : '#F4F7FC';
  try {
    let metas = Array.from(document.querySelectorAll('meta[name="theme-color"]'));
    if (!metas.length) {
      const m = document.createElement('meta');
      m.name = 'theme-color';
      document.head.appendChild(m);
      metas = [m];
    }
    // drop media-query variants (they follow the OS, not the in-app toggle) and keep one
    metas.slice(1).forEach(m => m.remove());
    metas[0].removeAttribute('media');
    metas[0].setAttribute('content', color);

    let cs = document.querySelector('meta[name="color-scheme"]');
    if (!cs) { cs = document.createElement('meta'); cs.name = 'color-scheme'; document.head.appendChild(cs); }
    cs.setAttribute('content', isDark ? 'dark' : 'light');

    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    document.documentElement.style.backgroundColor = color;
  } catch (_) { /* non-critical */ }
}
window.syncSystemBarTheme = syncSystemBarTheme;

function applyCurrentTheme() {
  const icon = document.getElementById('theme-toggle-icon');
  const themeState = (window.APP_STATE && APP_STATE.theme) || 'light';
  const finalDark = themeState === 'dark';
  document.body.classList.toggle('dark', finalDark);
  document.documentElement.classList.toggle('dark', finalDark);
  syncSystemBarTheme(finalDark);
  if (typeof syncActiveModelVisualTheme === 'function') syncActiveModelVisualTheme();
  if (icon) {
    icon.innerHTML = finalDark ?
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 2.5v2M12 19.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>' :
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  }
  // ⋮ menu-তে এটা app-এর ডার্ক মোড; পৃষ্ঠার থিম header-এর রঙের বাটনে।
  const darkBtn = document.getElementById('theme-toggle-btn');
  if (darkBtn) {
    darkBtn.setAttribute('aria-pressed', finalDark ? 'true' : 'false');
    darkBtn.title = finalDark ? 'ডার্ক মোড বন্ধ করো' : 'ডার্ক মোড চালু করো';
  }
  const darkLabel = document.getElementById('theme-toggle-label');
  if (darkLabel) darkLabel.textContent = finalDark ? 'ডার্ক মোড: চালু' : 'ডার্ক মোড: বন্ধ';
}

function toggleDarkMode() {
  if (typeof APP_STATE === 'undefined') {
    window.APP_STATE = window.APP_STATE || { theme: 'light' };
  }
  APP_STATE.theme = APP_STATE.theme === 'light' ? 'dark' : 'light';
  document.body.classList.toggle('dark', APP_STATE.theme === 'dark');
  document.documentElement.classList.toggle('dark', APP_STATE.theme === 'dark');
  applyCurrentTheme();
  if (typeof saveStateToLocalStorage === 'function') saveStateToLocalStorage();
  if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER.activeId) {
    TAB_MANAGER._captureCurrentState(TAB_MANAGER.activeId);
    TAB_MANAGER._persist();
  }
  if (typeof invalidatePDFPreviewCache === 'function') {
    invalidatePDFPreviewCache();
    const pdfView = document.getElementById('pdf-view-container');
    if (pdfView && pdfView.style.display !== 'none' && typeof generateLivePDFIframePreview === 'function') {
      generateLivePDFIframePreview();
    }
  }
}

// ===== MODE BUTTON =====
function updateModeButtonText() {
  const btn = document.getElementById('mode-toggle-btn');
  if (!btn) return;
  const isMono = document.body.classList.contains('photocopy-mode');
  const icon = document.getElementById('mode-toggle-icon');
  const label = document.getElementById('mode-toggle-label');

  if (icon) {
    icon.innerHTML = isMono ?
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 8l8 8M16 8l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' :
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="9" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/><path d="M8.5 14.5c2 1.8 5 1.8 7 0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  }
  // Label shows the CURRENT state (সাদা-কালো: চালু/বন্ধ); the title
  // says what a tap does. (Old label showed the target mode, so
  // "সাদা-কালো" could mean either state or action.)
  if (label) label.textContent = isMono ? 'সাদা-কালো: চালু' : 'সাদা-কালো: বন্ধ';
  btn.setAttribute('aria-pressed', isMono ? 'true' : 'false');
  btn.title = isMono ? 'রঙিন mode-এ যাও' : 'সাদা-কালো mode-এ যাও';
}

// সাদা-কালো/রঙিন একটা preference: document তৈরি হওয়ার আগেই বেছে রাখা যায়,
// পরে তৈরি PDF/document-এ সেটাই apply হয়। তাই option কখনো disabled নয়।
var PAPERLY_PHOTOCOPY_PREF_KEY = 'paperly_photocopy_pref';
function paperlyPhotocopyPref() {
  try { return localStorage.getItem(PAPERLY_PHOTOCOPY_PREF_KEY) === '1'; } catch (_) { return false; }
}
function paperlySavePhotocopyPref(on) {
  try { localStorage.setItem(PAPERLY_PHOTOCOPY_PREF_KEY, on ? '1' : '0'); } catch (_) {}
}
// আগেরবার বেছে রাখা preference ফিরিয়ে আনো (tab restore পরে নিজের মান বসাতে পারে)।
try {
  if (paperlyPhotocopyPref()) document.body.classList.add('photocopy-mode');
  updateModeButtonText();
} catch (_) {}

function togglePhotocopyMode() {
  const isNowMonochrome = !document.body.classList.contains('photocopy-mode');
  document.body.classList.toggle('photocopy-mode', isNowMonochrome);
  paperlySavePhotocopyPref(isNowMonochrome);

  updateModeButtonText();
  if (typeof window.paperlySyncHeader === 'function') window.paperlySyncHeader();
  if (typeof applyMonochromeDocumentStyles === 'function') applyMonochromeDocumentStyles();

  if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER.activeId) {
    TAB_MANAGER._captureCurrentState(TAB_MANAGER.activeId);
    TAB_MANAGER._persist();
  }
  if (typeof invalidatePDFPreviewCache === 'function') {
    invalidatePDFPreviewCache();
    const pdfView = document.getElementById('pdf-view-container');
    if (pdfView && pdfView.style.display !== 'none' && typeof generateLivePDFIframePreview === 'function') {
      generateLivePDFIframePreview();
    }
  }
  var _slidesMode = !!((window.APP_STATE && APP_STATE.creationMode === 'slides') ||
    (window.APP_STATE && APP_STATE.slideDeck && Array.isArray(APP_STATE.slideDeck.slides) && APP_STATE.slideDeck.slides.length));
  var _hasFile = window.__paperlyHeaderMade === true;
  displayToastNotification(_slidesMode
    ? (isNowMonochrome
      ? 'সাদা-কালো বেছে রাখা হলো — PDF/document-এ হবে, স্লাইড রঙিনই থাকবে'
      : 'রঙিন বেছে রাখা হলো — PDF/document রঙিন হবে, স্লাইড রঙিনই থাকবে')
    : !_hasFile
      ? (isNowMonochrome
        ? 'সাদা-কালো বেছে রাখা হলো — তৈরি PDF এমনই হবে'
        : 'রঙিন বেছে রাখা হলো — তৈরি PDF রঙিন হবে')
      : (isNowMonochrome ? 'সাদা-কালো mode চালু হলো' : 'রঙিন mode চালু হলো'));
}

// ===== TEXTAREA AUTO-RESIZE =====
function autoResizeTextarea(ta) {
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
}

// ===== DESKTOP WORKSPACE FIT =====
// This used to shrink the ENTIRE page with `document.body.style.zoom`
// whenever the window was narrower than a hardcoded 1180px — the same
// visual effect as the person hitting Ctrl/Cmd+"-" in their browser. That's
// a scaling hack, not a responsive layout: it blurs text, throws off click
// coordinates in some browsers, and still looks like a full desktop layout
// that's been shrunk to fit rather than a screen that was actually designed
// for its size — which is exactly the "forced to fit" feeling this was
// meant to solve, not fix.
//
// The desktop CSS (#sidebar, #preview-panel, #editor-toolbar, etc.) is now
// genuinely fluid down to the same <=850px breakpoint the mobile layout
// takes over at, so no artificial minimum width — and no zoom — is needed
// at any real desktop window size. This function is kept only so any
// leftover zoom from an old session/tab gets cleared once, and so existing
// calls to window.applyDesktopWorkspaceZoom() elsewhere don't break.
function applyDesktopWorkspaceZoom() {
  document.body.style.zoom = '';
}

if (typeof window !== 'undefined') {
  const runWorkspaceZoom = () => {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', applyDesktopWorkspaceZoom);
    } else {
      applyDesktopWorkspaceZoom();
    }
  };

  runWorkspaceZoom();
  window.addEventListener('resize', () => {
    window.setTimeout(applyDesktopWorkspaceZoom, 80);
  });
  window.applyDesktopWorkspaceZoom = applyDesktopWorkspaceZoom;
}

// ===== SIDEBAR RESIZE =====
function initializeSidebarResize(event) {
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  const startX = event.clientX;
  const startWidth = sidebar.offsetWidth;

  function onMouseMove(ev) {
    const newWidth = startWidth + (ev.clientX - startX);
    if (newWidth >= 300 && newWidth <= 720) sidebar.style.width = newWidth + 'px';
  }

  function onMouseUp() {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
  }
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);
}

// ===== MOBILE / DESKTOP TOPBAR MORE MENU =====
let __topbarMenuOpen = false;
let __topbarMenuPopEsc = null;

function setTopbarMenuOpen(open) {
  const menu = document.getElementById('topbar-actions');
  const btn = document.getElementById('topbar-more-btn');
  if (!menu || !btn) return;
  if (open && !__topbarMenuOpen && window.paperlyClosePanels) window.paperlyClosePanels('topbar-actions');
  __topbarMenuOpen = !!open;
  if (__topbarMenuOpen && window.paperlyPushEsc && !__topbarMenuPopEsc) {
    __topbarMenuPopEsc = window.paperlyPushEsc(function () { setTopbarMenuOpen(false); });
  }
  if (!__topbarMenuOpen && __topbarMenuPopEsc) { __topbarMenuPopEsc(); __topbarMenuPopEsc = null; }
  menu.classList.toggle('open', __topbarMenuOpen);
  btn.classList.toggle('active', __topbarMenuOpen);
  btn.setAttribute('aria-expanded', __topbarMenuOpen ? 'true' : 'false');
  menu.setAttribute('aria-hidden', __topbarMenuOpen ? 'false' : 'true');
  if (isMobileDeviceLayout()) document.body.classList.toggle('topbar-menu-open', __topbarMenuOpen);
}

function toggleTopbarMenu(forceClose) {
  if (forceClose === true) { setTopbarMenuOpen(false); return; }
  setTopbarMenuOpen(!__topbarMenuOpen);
}

function closeTopbarMenu() { setTopbarMenuOpen(false); }

// ===== MOBILE READING VIEW (reflow, not scale) =====
// On phones the A4 canvas is scaled to ~0.48x, making 12pt text unreadable.
// Reading mode reflows the document into a full-width, readable layout.
let _mobileReadingActive = false;

function _extractReadingHTML() {
  const pages = Array.from(document.querySelectorAll('#document-view-container .doc-page-canvas'));
  if (!pages.length) return '';
  const parts = [];
  pages.forEach(page => {
    const clone = page.cloneNode(true);
    // Strip page footers and any export-measure helper classes
    clone.querySelectorAll('.page-footer-number, .pdf-export-measure-page').forEach(f => f.remove());
    // Take the inner HTML (children) so the A4-canvas wrapper styles don't leak in
    const inner = (clone.innerHTML || '').trim();
    if (inner) parts.push(inner);
  });
  return parts.join('\n');
}

function _syncReadingPanel() {
  const panel = document.getElementById('mobile-reading-content');
  if (!panel) return;
  const html = _extractReadingHTML();
  panel.innerHTML = html || '<p style="color:var(--text-secondary);text-align:center;margin-top:40px;">এখনো কিছু নেই। বাঁয়ের চ্যাটে AI-কে বলো, নোট বানিয়ে দেবে।</p>';
}

function toggleMobileReadingView() {
  const isMobile = typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout();
  if (!isMobile) {
    // On desktop, just toggle the preview panel visibility (no-op)
    return;
  }
  _mobileReadingActive = !_mobileReadingActive;
  const docContainer = document.getElementById('document-view-container');
  const readingPanel = document.getElementById('mobile-reading-panel');
  const toggleBtn = document.getElementById('mobile-reading-toggle');
  const previewArea = document.getElementById('preview-content-area');

  if (_mobileReadingActive) {
    if (docContainer) docContainer.style.display = 'none';
    if (readingPanel) { readingPanel.style.display = 'flex'; _syncReadingPanel(); }
    if (toggleBtn) toggleBtn.classList.add('active');
    if (previewArea) { previewArea.style.flexDirection = 'column'; previewArea.style.overflow = 'hidden'; }
    displayToastNotification('পড়ার mode — পুরো চওড়া করে সাজানো');
  } else {
    if (docContainer) docContainer.style.display = '';
    if (readingPanel) readingPanel.style.display = 'none';
    if (toggleBtn) toggleBtn.classList.remove('active');
    if (previewArea) { previewArea.style.flexDirection = ''; previewArea.style.overflow = ''; }
    displayToastNotification('লেখার জায়গায় ফিরে এলে');
  }
}

function isMobileReadingActive() { return _mobileReadingActive; }

// Auto-show reading toggle only on mobile + editor view
function _maybeShowReadingToggle() {
  const toggleBtn = document.getElementById('mobile-reading-toggle');
  if (!toggleBtn) return;
  const isMobile = typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout();
  const isEditorView = (document.getElementById('main-container') || {}).className && document.getElementById('main-container').className.includes('mobile-view-editor');
  toggleBtn.style.display = (isMobile && isEditorView) ? 'flex' : 'none';
  if (!_mobileReadingActive) return;
  // If we switched away from editor view while reading, exit reading mode
  if (!isEditorView && _mobileReadingActive) { toggleMobileReadingView(); }
}

function bindTopbarMoreMenu() {
  const btn = document.getElementById('topbar-more-btn');
  const menu = document.getElementById('topbar-actions');
  if (!btn || !menu || btn.dataset.moreMenuBound === '1') return;
  btn.dataset.moreMenuBound = '1';
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  menu.setAttribute('aria-hidden', 'true');

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleTopbarMenu();
  }, false);

  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault();
      toggleTopbarMenu(); } else if (e.key === 'Escape') closeTopbarMenu();
  });

  document.addEventListener('pointerdown', (e) => {
    if (!__topbarMenuOpen) return;
    const target = e.target;
    if (target && (btn.contains(target) || menu.contains(target))) return;
    closeTopbarMenu();
  }, false);

  document.addEventListener('click', (e) => {
    if (!__topbarMenuOpen) return;
    const target = e.target;
    if (target && (btn.contains(target) || menu.contains(target))) return;
    closeTopbarMenu();
  }, false);

  window.addEventListener('resize', () => {
    if (!isMobileDeviceLayout()) closeTopbarMenu();
  }, { passive: true });
}

// ===== PAGE RANGE MODAL =====
let pageRangeResolve = null;

function promptForPageRange(totalPages) {
  return new Promise((resolve) => {
    const modal = document.getElementById('page-range-modal');
    if (!modal) {
      resolve(null);
      return;
    }
    const startInput = document.getElementById('range-start');
    const endInput = document.getElementById('range-end');
    const badge = document.getElementById('page-range-total-badge');
    if (startInput) startInput.value = 1;
    if (endInput) endInput.value = totalPages;
    if (badge) badge.textContent = `মোট: ${totalPages} পৃষ্ঠা`;
    modal.dataset.totalPages = totalPages;
    modal.style.display = 'flex';
    pageRangeResolve = resolve;
  });
}

function closePageRangeModal() {
  const modal = document.getElementById('page-range-modal');
  if (!modal) return;
  modal.style.display = 'none';
  if (pageRangeResolve) {
    pageRangeResolve(null);
    pageRangeResolve = null;
  }
}

function confirmPageRange() {
  const modal = document.getElementById('page-range-modal');
  if (!modal) return;
  const start = parseInt(document.getElementById('range-start').value) || 1;
  const end = parseInt(document.getElementById('range-end').value) || 1;
  const total = parseInt(modal.dataset.totalPages) || 1;
  const validStart = Math.max(1, Math.min(start, total));
  const validEnd = Math.max(validStart, Math.min(end, total));
  modal.style.display = 'none';
  if (pageRangeResolve) {
    pageRangeResolve({ start: validStart, end: validEnd });
    pageRangeResolve = null;
  }
}

// ===== EDIT PAGE MODAL =====
let _editModalResolve = null;

function openEditPageModal() {
  return new Promise((resolve) => {
    const modal = document.getElementById('edit-page-modal');
    if (!modal) {
      resolve(null);
      return;
    }
    const input = document.getElementById('edit-page-input');
    const hint = document.getElementById('edit-page-hint');
    const chips = document.getElementById('edit-page-chips');
    
    const totalPages = document.querySelectorAll('.doc-page-canvas').length || 0;
    if (hint) hint.textContent = `এই ফাইলে ${totalPages} পৃষ্ঠা আছে`;
    
    if (input) input.value = '';
    if (chips) chips.innerHTML = '';
    
    if (input) {
      input.oninput = function() {
        const raw = this.value.trim();
        if (!chips) return;
        chips.innerHTML = '';
        if (!raw) return;
        const numbers = raw.split(/\s+/).filter(p => p.length > 0).map(n => parseInt(n, 10)).filter(n => !isNaN(n) && n > 0);
        numbers.forEach(num => {
          const chip = document.createElement('span');
          chip.className = 'page-chip';
          chip.textContent = num;
          chips.appendChild(chip);
        });
      };
    }
    
    modal.style.display = 'flex';
    _editModalResolve = resolve;
    setTimeout(() => { if (input) input.focus(); }, 100);
  });
}

function closeEditPageModal() {
  const modal = document.getElementById('edit-page-modal');
  if (!modal) return;
  modal.style.display = 'none';
  if (_editModalResolve) {
    _editModalResolve(null);
    _editModalResolve = null;
  }
}

function confirmEditPages() {
  const input = document.getElementById('edit-page-input');
  if (!input) return;
  const raw = input.value.trim();
  if (!raw) {
    displayToastNotification('অন্তত একটা পৃষ্ঠার নম্বর দাও।');
    return;
  }
  const parts = raw.split(/\s+/).filter(p => p.length > 0);
  const numbers = parts.map(n => parseInt(n, 10)).filter(n => !isNaN(n) && n > 0);
  if (numbers.length === 0) {
    displayToastNotification('পৃষ্ঠার নম্বর ঠিক নেই। ফাঁক দিয়ে নম্বর লিখো (যেমন 9 10 11)।');
    return;
  }
  const modal = document.getElementById('edit-page-modal');
  if (modal) modal.style.display = 'none';
  if (_editModalResolve) {
    _editModalResolve(numbers);
    _editModalResolve = null;
  }
}

// ===== VIEW TOGGLES =====
let _desktopView = 'editor';

function switchPreviewTabDesktop(view) {
  _desktopView = view;
  const btnChat = document.getElementById('tab-chat-btn-desktop');
  const btnEditor = document.getElementById('tab-editor-btn-desktop');
  const btnPdf = document.getElementById('tab-pdf-btn-desktop');
  if (btnChat) btnChat.classList.toggle('active', view === 'chat');
  if (btnEditor) btnEditor.classList.toggle('active', view === 'editor');
  if (btnPdf) btnPdf.classList.toggle('active', view === 'pdf');
  if (typeof switchPreviewTab === 'function') switchPreviewTab(view);
}

function setMobileView(viewName) {
  // FIX: 'slides' was not a known view, and only chat/editor/pdf classes were
  // removed. After a slide deck / Slide Deck mode switched main-container to
  // "mobile-view-slides", tapping "AI Chat" ADDED mobile-view-chat but left
  // mobile-view-slides in place; the later CSS rule (slides hides #sidebar)
  // won, so the chat input disappeared and could not be brought back.
  const MOBILE_VIEWS = ['chat', 'editor', 'pdf', 'slides'];
  let safeView = MOBILE_VIEWS.includes(viewName) ? viewName : 'chat';
  const deck = (typeof APP_STATE !== 'undefined') ? APP_STATE.slideDeck : null;
  const hasDeck = !!(deck && Array.isArray(deck.slides) && deck.slides.length && !(typeof _isBlankSlideDeck === 'function' && _isBlankSlideDeck(deck)));
  if (safeView === 'editor' && hasDeck) safeView = 'slides';
  if (typeof APP_STATE !== 'undefined') APP_STATE.currentMobileView = safeView;
  const main = document.getElementById('main-container');
  if (!main) return;
  const applyClass = () => {
    MOBILE_VIEWS.forEach(v => main.classList.remove('mobile-view-' + v));
    main.classList.add('mobile-view-' + safeView);
    // Slides and the A4 editor share the "Editor" nav button.
    const navId = (safeView === 'slides') ? 'editor' : safeView;
    document.querySelectorAll('.mobile-nav-btn').forEach(btn => { btn.classList.remove('active'); btn.removeAttribute('aria-current'); });
    const activeBtn = document.getElementById('mob-btn-' + navId);
    if (activeBtn) { activeBtn.classList.add('active'); activeBtn.setAttribute('aria-current', 'page'); }
    // Nav label mode অনুযায়ী: স্লাইড থাকলে/স্লাইড mode-এ 'স্লাইড', নইলে 'লেখা'।
    const editorBtn = document.getElementById('mob-btn-editor');
    if (editorBtn) {
      const slidesMode = hasDeck || safeView === 'slides' ||
        (typeof APP_STATE !== 'undefined' && APP_STATE.creationMode === 'slides');
      editorBtn.textContent = slidesMode ? 'স্লাইড' : 'লেখা';
    }
  };
  applyClass();

  const backBtn = document.getElementById('mobile-back-to-chat-btn');
  if (backBtn) backBtn.style.display = (safeView === 'chat') ? 'none' : 'inline-flex';

  if (safeView === 'pdf' || safeView === 'slides') {
    if (typeof switchPreviewTab === 'function') switchPreviewTab(safeView);
  } else if (safeView === 'editor') {
    if (typeof switchPreviewTab === 'function') switchPreviewTab('editor');
    requestAnimationFrame(() => {
      try { if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen(); } catch (_) {}
      setTimeout(() => {
        try { if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen(); } catch (_) {}
      }, 200);
    });
  }
  // switchPreviewTab rewrites the mobile-view-* class itself; re-assert ours
  // so exactly one view class is ever present.
  if (isMobileDeviceLayout()) applyClass();

  if (!isMobileDeviceLayout()) {
    if (safeView === 'pdf') switchPreviewTabDesktop('pdf');
    else if (safeView === 'editor' || safeView === 'slides') switchPreviewTabDesktop('editor');
  }
}

// ===== CANCELLATION =====
let isCancellationRequested = false;
let activeRequestAbortController = null;
let lastCancellationAt = 0;

function requestCancelProcessing() {
  if (isCancellationRequested) return;
  isCancellationRequested = true;
  lastCancellationAt = Date.now();
  try { if (activeRequestAbortController) activeRequestAbortController.abort(); } catch (e) {}
  try {
    if (typeof terminateOcrWorkersForCancellation === 'function') terminateOcrWorkersForCancellation();
  } catch (e) {}
  const cancelBtn = document.getElementById('cancel-processing-btn');
  if (cancelBtn) { cancelBtn.disabled = true;
    cancelBtn.textContent = 'বাতিল করা হচ্ছে…'; }
  const stopBtn = document.getElementById('stop-generation-btn');
  if (stopBtn) { stopBtn.disabled = true;
    stopBtn.setAttribute('aria-label', 'বাতিল করা হচ্ছে');
    stopBtn.title = 'বাতিল করা হচ্ছে…'; }
  // The typing bubble must not linger as a fake "still generating" state.
  document.querySelectorAll('#chat-history .chat-message .loading-dots').forEach(function (el) {
    const bubble = el.closest('.chat-message');
    if (bubble) bubble.remove();
  });
  if (ProgressUI && typeof ProgressUI.hide === 'function') ProgressUI.hide();
  displayToastNotification('বাতিল হয়েছে — কাজ এখনই থামানো হয়েছে।');
}

// Visible Stop button next to Send for the whole send (decision phase
// included — before, only the progress overlay had a cancel button, so
// the typing-bubble phase had no way to stop a run).
function paperlySetStopVisible(visible) {
  const stopBtn = document.getElementById('stop-generation-btn');
  if (!stopBtn) return;
  stopBtn.style.display = visible ? 'inline-flex' : 'none';
  if (visible) {
    stopBtn.disabled = false;
    stopBtn.setAttribute('aria-label', 'থামাও');
    stopBtn.title = 'থামাও';
  }
}
window.paperlySetStopVisible = paperlySetStopVisible;

function resetCancellationState() {
  isCancellationRequested = false;
  lastCancellationAt = 0;
  activeRequestAbortController = null;
  const cancelBtn = document.getElementById('cancel-processing-btn');
  if (cancelBtn) { cancelBtn.disabled = false;
    cancelBtn.textContent = 'বাতিল করো'; }
  const stopBtn = document.getElementById('stop-generation-btn');
  if (stopBtn) { stopBtn.disabled = false;
    stopBtn.setAttribute('aria-label', 'থামাও');
    stopBtn.title = 'থামাও'; }
}

async function waitWhilePaused() {
  // No-op - kept for compatibility
  return;
}

// ============================================================
// WINDOW EXPOSURE – UI Helpers
// ============================================================
window.ProgressUI = ProgressUI;

// "Show quotes" switch changed (or settings reset) → update the open modal right away.
if (typeof window !== 'undefined') {
  window.addEventListener('studio-settings-changed', function (e) {
    const d = (e && e.detail) || {};
    if (d.key !== 'showQuotes' && d.key !== '*') return;
    try { ProgressUI._onQuoteSettingChanged(); } catch (_) {}
  });
}
window.toggleDarkMode = toggleDarkMode;
window.applyCurrentTheme = applyCurrentTheme;
window.displayToastNotification = displayToastNotification;
window.autoResizeTextarea = autoResizeTextarea;
window.initializeSidebarResize = initializeSidebarResize;
window.openEditPageModal = openEditPageModal;
window.closeEditPageModal = closeEditPageModal;
window.confirmEditPages = confirmEditPages;
window.promptForPageRange = promptForPageRange;
window.closePageRangeModal = closePageRangeModal;
window.confirmPageRange = confirmPageRange;
window.switchPreviewTabDesktop = switchPreviewTabDesktop;
window.setMobileView = setMobileView;
window.requestCancelProcessing = requestCancelProcessing;
window.resetCancellationState = resetCancellationState;
window.waitWhilePaused = waitWhilePaused;
window.bindTopbarMoreMenu = bindTopbarMoreMenu;
window.toggleTopbarMenu = toggleTopbarMenu;
window.closeTopbarMenu = closeTopbarMenu;
window.togglePhotocopyMode = togglePhotocopyMode;
window.updateModeButtonText = updateModeButtonText;
window.toggleMobileReadingView = toggleMobileReadingView;
window.isMobileReadingActive = isMobileReadingActive;
window._maybeShowReadingToggle = _maybeShowReadingToggle;
window._syncReadingPanel = _syncReadingPanel;

window._syncMobileTabFab = _syncMobileTabFab;
window.openMobileTabSheet = openMobileTabSheet;
window.closeMobileTabSheet = closeMobileTabSheet;

// ===== MOBILE TAB SWITCHER SHEET =====
function openMobileTabSheet() {
  const sheet = document.getElementById('mobile-tab-sheet');
  const list = document.getElementById('mobile-tab-list');
  if (!sheet || !list) return;
  list.innerHTML = '';
  const tabs = (TAB_MANAGER && TAB_MANAGER.tabs) || [];
  const activeId = (TAB_MANAGER && TAB_MANAGER.activeId) || null;
  tabs.forEach(tab => {
    const row = document.createElement('button');
    row.type = 'button';
    row.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; text-align:left; padding:11px 14px; border:1px solid var(--border-color); border-radius:var(--radius-sm); background:var(--surface-color); color:var(--text-primary); font:600 .88rem var(--font-ui); cursor:pointer; touch-action:manipulation;';
    if (tab.id === activeId) {
      row.style.background = 'var(--glass-active-bg), var(--glass-active-tint)';
      row.style.borderColor = 'var(--glass-active-border)';
      row.style.boxShadow = 'var(--glass-active-shadow)';
      row.style.backdropFilter = 'var(--glass-blur-sm)';
      row.style.webkitBackdropFilter = 'var(--glass-blur-sm)';
    }
    const name = document.createElement('span');
    name.textContent = tab.name || 'নাম ছাড়া';
    name.style.overflow = 'hidden';
    name.style.textOverflow = 'ellipsis';
    name.style.whiteSpace = 'nowrap';
    name.style.minWidth = '0';
    name.style.flex = '1';
    row.appendChild(name);
    if (tabs.length > 1) {
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '';
      close.style.cssText = 'width:26px; height:26px; border:none; background:transparent; color:var(--text-secondary); font-size:.9rem; cursor:pointer; border-radius:50%; flex-shrink:0;';
      close.title = 'tab বন্ধ করো';
      close.onclick = (e) => { e.stopPropagation(); TAB_MANAGER.deleteTab(tab.id); openMobileTabSheet(); };
      row.appendChild(close);
    }
    row.onclick = () => { closeMobileTabSheet(); TAB_MANAGER.switchTo(tab.id); };
    list.appendChild(row);
  });
  sheet.style.display = 'flex';
  sheet.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeMobileTabSheet() {
  const sheet = document.getElementById('mobile-tab-sheet');
  if (sheet) { sheet.style.display = 'none'; sheet.classList.remove('open'); }
  document.body.style.overflow = '';
}

function _syncMobileTabFab() {
  const fab = document.getElementById('topbar-tabs-fab-btn');
  if (!fab) return;
  const isMobile = typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout();
  const hasMultipleTabs = (TAB_MANAGER && TAB_MANAGER.tabs && TAB_MANAGER.tabs.length > 1);
  fab.style.display = (isMobile && hasMultipleTabs) ? 'flex' : 'none';
  if (hasMultipleTabs) document.body.classList.add('has-multiple-tabs');
  else document.body.classList.remove('has-multiple-tabs');
}


// ===== First-screen starter chips =====
// One tap only selects the mode and focuses the empty chat box with a
// placeholder hint — NO example text is ever prefilled. An existing draft
// is left untouched. 'সহজ করে বোঝাও' is a plain chat explanation, not a
// PDF flow. প্রশ্নপত্র first offers the type choice (MCQ / সৃজনশীল / মিশ্র)
// when that row exists; each type then just sets mode + hint.
function paperlyStarter(kind) {
  if (kind === 'exam') {
    var row = document.getElementById('starter-exam-types');
    var chip = document.getElementById('starter-exam-chip');
    if (row) {
      row.hidden = !row.hidden;
      if (chip) chip.setAttribute('aria-expanded', row.hidden ? 'false' : 'true');
      if (!row.hidden) { var first = row.querySelector('button'); if (first) first.focus(); }
      return;
    }
    // Restored empty state has no type row — fall through as generic exam.
    kind = 'exam-generic';
  }
  var starters = {
    note:           { mode: 'pdf',    hint: 'নোটের topic লেখো…' },
    slides:         { mode: 'slides', hint: 'স্লাইডের topic লেখো…' },
    'exam-generic': { mode: 'pdf',    hint: 'প্রশ্নপত্রের topic লেখো…' },
    'exam-mcq':     { mode: 'pdf',    hint: 'MCQ প্রশ্নপত্রের topic লেখো…' },
    'exam-creative':{ mode: 'pdf',    hint: 'সৃজনশীল প্রশ্নপত্রের topic লেখো…' },
    'exam-mixed':   { mode: 'pdf',    hint: 'মিশ্র প্রশ্নপত্রের topic লেখো…' },
    explain:        { mode: null,     hint: 'কী বুঝতে চাও লেখো…' }
  };
  var t = starters[kind] || starters.note;
  // Clear any pinned intent option (chat/copy/edit…) first: a starter tap
  // is a fresh choice and must never be trapped by an old option.
  try {
    if (window.APP_STATE && Array.isArray(APP_STATE.decisionOptions)) {
      APP_STATE.decisionOptions = APP_STATE.decisionOptions.filter(function (c) { return c.category !== 'intent'; });
      if (typeof renderDecisionOptions === 'function') renderDecisionOptions();
    }
  } catch (_) {}
  // Chip choice is final and always switches mode — even after a PDF/deck
  // session (a blank tab of the chosen format opens, old file untouched).
  if (t.mode && typeof paperlySwitchCreationMode === 'function') { try { paperlySwitchCreationMode(t.mode); } catch (_) {} }
  else if (t.mode && typeof setCreationMode === 'function') { try { setCreationMode(t.mode); } catch (_) {} }
  // Manual choice is FINAL over routing (see paperlyResolveManualChoice):
  // record it for the next send; a later toggle tap replaces it.
  try { if (window.APP_STATE) { APP_STATE._starterKind = kind; APP_STATE._manualToggleKind = null; } } catch (_) {}
  var row2 = document.getElementById('starter-exam-types');
  if (row2) row2.hidden = true;
  var chip2 = document.getElementById('starter-exam-chip');
  if (chip2) chip2.setAttribute('aria-expanded', 'false');
  var input = document.getElementById('chat-input-textarea');
  if (!input) return;
  // Hint only in the placeholder; the box itself stays as the user left it.
  input.placeholder = t.hint;
  input.focus();
  try {
    var end = (input.value || '').length;
    input.setSelectionRange(end, end);
  } catch (_) {}
}
window.paperlyStarter = paperlyStarter;

// Empty-state 'আগের কাজ' — avatar-এর side panel (ইতিহাস/অ্যাকাউন্ট) খোলে।
window.paperlyOpenHistory = function () {
  var av = document.getElementById('paperly-avatar-btn');
  if (av) { av.click(); return; }
  if (typeof displayToastNotification === 'function') displayToastNotification('আগের কাজ এখনো লোড হয়নি, একটু পরে আবার চেষ্টা করো');
};

// Editor থেকে এক চাপে চ্যাটে ফিরে AI-কে বলা।
window.paperlyAskAI = function () {
  if (typeof setMobileView === 'function') setMobileView('chat');
  var ta = document.getElementById('chat-input-textarea');
  if (ta) setTimeout(function () { ta.focus(); }, 60);
};

// Undo-সহ toast (paste chip সরালে ফিরিয়ে আনার জন্য)।
window.paperlyUndoToast = function (msg, undoFn) {
  var old = document.getElementById('paperly-undo-toast');
  if (old) old.remove();
  var box = document.createElement('div');
  box.id = 'paperly-undo-toast';
  box.setAttribute('role', 'status');
  var span = document.createElement('span');
  span.textContent = msg;
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'ফিরিয়ে আনো';
  btn.onclick = function () { box.remove(); if (undoFn) undoFn(); };
  box.appendChild(span);
  box.appendChild(btn);
  document.body.appendChild(box);
  setTimeout(function () { if (box.parentNode) box.remove(); }, 6000);
};


// ===== Editor ribbon: desktop shows the full ribbon; mobile compact
// (Bold/Italic/List up front, rest behind More). Ribbon labels are
// English in BOTH UI languages (markup in index.html; js/i18n.js also
// force-translates #editor-toolbar / #slide-edit-toolbar in Bangla UI). =====
(function () {
  function isMobile() { return window.matchMedia('(max-width: 760px)').matches; }
  function init() {
    var bar = document.getElementById('editor-toolbar');
    if (!bar) return;
    var groups = bar.querySelectorAll('.tool-group');
    // groups: 0 undo/paginate, 1 page, 2 font, 3 bold, 4 align, 5 list
    [0, 1, 2, 4].forEach(function (i) {
      if (groups[i]) groups[i].dataset.paperlyAdvanced = '1';
    });
    var btn = document.getElementById('paperly-toolbar-more');
    if (!isMobile()) {
      // Desktop: full ribbon, nothing hidden, no More button.
      bar.querySelectorAll('[data-paperly-advanced]').forEach(function (g) { g.style.display = ''; });
      if (btn) btn.remove();
      return;
    }
    if (btn) return;
    bar.querySelectorAll('[data-paperly-advanced]').forEach(function (g) { g.style.display = 'none'; });
    btn = document.createElement('button');
    btn.id = 'paperly-toolbar-more';
    btn.type = 'button'; btn.className = 'tool-btn'; btn.textContent = 'More ▾';
    btn.onclick = function () {
      var show = btn.dataset.open !== '1';
      btn.dataset.open = show ? '1' : '';
      btn.textContent = show ? 'Less ▴' : 'More ▾';
      bar.querySelectorAll('[data-paperly-advanced]').forEach(function (g) {
        g.style.display = show ? '' : 'none';
      });
    };
    bar.appendChild(btn);
  }
  window.addEventListener('resize', init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// ===== First-run tour: ঠিক ৩টা card = ৩ ধাপ, একবারই, login gate-এর পরে =====
(function () {
  var KEY = 'paperly_tour_done_v1';
  var steps = [
    { icon: '', title: 'স্বাগতম! ধাপ ১: API key বসাও', text: 'উপরে সেটিংস বাটনে চাপ দাও (মোবাইলে ⋮ মেনুতে পাবে) → API key-তে গিয়ে ফ্রি Gemini key-টা বসিয়ে সেভ করো। একবারই লাগবে।', action: 'key আনো / ছবি দেখো' },
    { icon: '', title: 'ধাপ ২: লিখো কী চাও', text: 'নিচের ঘরে সাধারণ ভাষায় লিখো, যেমন: "Probability-র উপর নোট বানাও"।' },
    { icon: '↓', title: 'ধাপ ৩: Download করো', text: 'তৈরি হয়ে গেলে উপরের Download বাটনে চাপ দিলেই PDF নেমে যাবে। ব্যস — মাত্র এই ৩ ধাপ!' }
  ];
  function finish() { try { localStorage.setItem(KEY, '1'); } catch (e) {} }
  function openKeyGuide() {
    finish();
    var old = document.getElementById('paperly-tour');
    if (old) old.remove();
    if (typeof openAIModelsModal === 'function') openAIModelsModal();
    setTimeout(function () {
      var tab = document.querySelector('.settings-tab[data-tab="ai-models"]');
      if (tab) tab.click();
    }, 80);
  }
  function show(i) {
    var old = document.getElementById('paperly-tour');
    if (old) old.remove();
    if (i >= steps.length) { finish(); return; }
    var st = steps[i];
    var wrap = document.createElement('div');
    wrap.id = 'paperly-tour';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:200000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:20px';
    var dots = steps.map(function (_, j) {
      return '<span style="width:8px;height:8px;border-radius:50%;display:inline-block;margin:0 3px;background:' +
        (j === i ? 'var(--primary-color,#2563eb)' : 'rgba(128,128,128,.4)') + '"></span>';
    }).join('');
    wrap.innerHTML =
      '<div style="background:var(--glass-bg-strong,#fff);color:var(--text-primary,#111);border-radius:20px;padding:26px 24px;max-width:360px;width:100%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
      '<div style="font-size:2.6rem;line-height:1">' + st.icon + '</div>' +
      '<div style="font-weight:800;font-size:1.15rem;margin:12px 0 6px">' + st.title + '</div>' +
      '<div style="font-size:.94rem;line-height:1.6;opacity:.85">' + st.text + '</div>' +
      (st.action ? '<div style="margin-top:14px"><button type="button" class="topbar-btn" id="paperly-tour-action">' + st.action + '</button></div>' : '') +
      '<div style="margin:16px 0 4px">' + dots + '</div>' +
      '<div style="font-size:.8rem;opacity:.6">ধাপ ' + ['১', '২', '৩'][i] + ' / ৩</div>' +
      '<div style="display:flex;gap:8px;justify-content:center;margin-top:14px">' +
      '<button type="button" class="topbar-btn" id="paperly-tour-skip">বাদ দাও</button>' +
      '<button type="button" class="topbar-btn btn-primary" id="paperly-tour-next">' +
      (i === steps.length - 1 ? 'শুরু করি' : 'পরের ধাপ →') + '</button></div></div>';
    document.body.appendChild(wrap);
    if (window.paperlyPushEsc) wrap._popEsc = window.paperlyPushEsc(function () { if (wrap._popEsc) wrap._popEsc(); show(steps.length); });
    wrap.querySelector('#paperly-tour-next').onclick = function () { if (wrap._popEsc) wrap._popEsc(); show(i + 1); };
    wrap.querySelector('#paperly-tour-skip').onclick = function () { if (wrap._popEsc) wrap._popEsc(); show(steps.length); };
    var act = wrap.querySelector('#paperly-tour-action');
    if (act) act.onclick = openKeyGuide;
  }
  window.paperlyShowTour = function () { show(0); };
  function gateOpen() {
    var gate = document.getElementById('paperly-gate');
    if (!gate || gate.hidden) return false;
    if (document.documentElement.classList.contains('paperly-guest')) return false;
    return getComputedStyle(gate).display !== 'none';
  }
  function init() {
    var done = false;
    try { done = !!localStorage.getItem(KEY); } catch (e) {}
    if (done) return;
    var tries = 0;
    (function waitGate() {
      // Gate খোলা থাকলে tour নয়; gate না সরলে এবার বাদ (পরের বার আবার সুযোগ)।
      if (!gateOpen()) { show(0); return; }
      if (++tries > 120) return;
      setTimeout(waitGate, 500);
    })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();


// Quick actions: only Skill / Copy / Copy & Refine stay as buttons.
window.paperlyQuickCopy = function (id) {
  if (typeof setDecisionOption === 'function') {
    setDecisionOption({ id: id, category: 'intent', label: id, icon: id });
  }
  // Copy mode: কোনো chip নয়, placeholder/toast দিয়েই বোঝানো হয়।
  if (typeof renderDecisionOptions === 'function') renderDecisionOptions();
  var ta = document.getElementById('chat-input-textarea');
  if (ta) {
    ta.placeholder = id === 'copy_refine'
      ? 'File attach করো, বা লেখা paste করে পাঠাও'
      : 'লেখা paste করে পাঠাও, হুবহু copy হবে';
    ta.focus();
  }
  if (typeof displayToastNotification === 'function') {
    displayToastNotification(id === 'copy_refine' ? 'Copy & Refine: file attach বা লেখা paste করো' : 'Copy: লেখা paste করে পাঠাও');
  }
};

// ===== PDF setup wizard: fine-tune + format, step by step, remembered =====
// promptText দিলে: topic + আনুমানিক পৃষ্ঠা title-এ দেখায়, আর prompt-এর
// শব্দ (সংক্ষেপে/বিস্তারিত/English/বাংলা) থেকে আগেই বেছে রাখে।
// Length option-এ চাপ দিলে পরের ধাপে যায়; language option শুধু select
// করে, শুরু করো চাপলেই তৈরি শুরু। 'আগের পছন্দেই বানাও' এক চাপে শেষ।
window.paperlyPdfSetup = function (promptText) {
  if (window.__paperlyPdfSetupPromise) return window.__paperlyPdfSetupPromise;
  var promise = new Promise(function (resolve) {
    var KEY = 'paperly_pdf_setup_v1';
    var saved = {};
    var hasSaved = false;
    try { var raw = localStorage.getItem(KEY); if (raw) { saved = JSON.parse(raw || '{}'); hasSaved = !!(saved.length || saved.language); } } catch (e) {}
    var choice = {
      length: saved.length || 'normal',
      // Language is NOT preselected from the saved preference: an
      // English pick once must not silently become the default for a
      // later Bangla topic. Saved language applies only via the
      // explicit 'আগের পছন্দেই বানাও' button. Preselect below comes
      // from the prompt itself.
      language: 'default',
      visual: (typeof getActivePDFVisualFormat==='function'&&getActivePDFVisualFormat())||saved.visual||'default'
    };
    var prompt = String(promptText || '');
    var low = prompt.toLowerCase();
    // Prompt-এর নিজের শব্দই আগের পছন্দের চেয়ে বড়।
    // Only explicit instruction phrasing preselects — a topic that merely
    // mentions English/Bangla/long/short ("English literature",
    // "বাংলা ব্যাকরণ", "long division", "short story") must not hijack.
    if (/সংক্ষেপে|ছোট করে|short\s+(note|notes|version|summary)|briefly|in\s+short|keep\s+it\s+short/.test(low)) choice.length = 'short_pdf';
    else if (/বিস্তারিতভাবে|বিস্তারিত\s*(নোট|করে|লেখো|বানাও)|লম্বা করে|বড় করে|detailed\s+(note|notes|version)|in\s+detail|long\s+(note|notes|version)/.test(low)) choice.length = 'long_pdf';
    if (/english\s*\+\s*বাংলা|ইংরেজি.*বাংলা ব্যাখ্যা|english.*bengali explain/.test(low)) choice.language = 'english_bengali_explain';
    else if (/ইংরেজিতে|ইংরেজি ভাষায়|in\s+english|english\s+(language|medium|version)|write\s+in\s+english/.test(low)) choice.language = 'english';
    else if (/বাংলায়\s*(লেখো|বানাও|দাও|হবে)|বাংলা ভাষায়|in\s+(bengali|bangla)|bengali\s+(language|medium|version)/.test(low)) choice.language = 'bengali';
    else {
      // No explicit language instruction: preselect from the prompt's
      // own script (Bangla topic -> বাংলা, English topic -> English).
      var bnChars = (prompt.match(/[\u0980-\u09FF]/g) || []).length;
      var enChars = (prompt.match(/[A-Za-z]/g) || []).length;
      if (bnChars > 0 && bnChars >= enChars) choice.language = 'bengali';
      else if (enChars > 0 && bnChars === 0) choice.language = 'english';
    }
    var topic = prompt.replace(/\s+/g, ' ').trim();
    if (topic.length > 64) topic = topic.slice(0, 63).trim() + '…';
    function approxPages() {
      return choice.length === 'short_pdf' ? 'আনুমানিক ২–৩ পৃষ্ঠা'
        : choice.length === 'long_pdf' ? 'আনুমানিক ৮–১২ পৃষ্ঠা' : 'আনুমানিক ৪–৬ পৃষ্ঠা';
    }
    function esc(x) { return String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    var steps = [
      { key: 'length', title: 'কতটা বিস্তারিত হবে?', options: [
        ['short_pdf', 'সংক্ষেপে', 'ছোট, মূল কথা'],
        ['normal', 'সাধারণ', 'মাঝারি আকার'],
        ['long_pdf', 'বিস্তারিত', 'লম্বা, সবকিছুসহ'] ] },
      { key: 'language', title: 'কোন ভাষায় হবে?', options: [
        ['default', 'যেভাবে লিখেছি', 'তোমার লেখার ভাষা'],
        ['english', 'English', 'সব English-এ'],
        ['bengali', 'বাংলা', 'সব বাংলায়'],
        ['english_bengali_explain', 'English + বাংলা ব্যাখ্যা', 'কঠিন জায়গায় বাংলা বোঝানো'] ] }
    ];
    var i = 0;
    var tapped = {};
    var wrap = document.createElement('div');
    wrap.id = 'paperly-pdf-setup';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:200002;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box';
    var popEsc = null;
    function cleanup() { if (popEsc) { popEsc(); popEsc = null; } wrap.remove(); }
    function finish(saveAll) {
      // Persist ONLY what the user explicitly confirmed: length when
      // tapped, language only when tapped AND confirmed with শুরু করো
      // (finish is never called from a language-option click), or via
      // 'আগের পছন্দেই বানাও' (saveAll). Prompt-derived preselects and
      // mere option clicks never become the saved preference.
      try {
        var toSave = Object.assign({}, saved);
        if (saveAll) { toSave.length = choice.length; toSave.language = choice.language; }
        else Object.keys(tapped).forEach(function (k) { toSave[k] = choice[k]; });
        if (toSave.length || toSave.language) localStorage.setItem(KEY, JSON.stringify(toSave));
      } catch (e) {}
      cleanup();
      resolve(choice);
    }
    function cancel() {
      cleanup();
      if (typeof displayToastNotification === 'function') displayToastNotification('বাতিল হলো — কিছু বানানো হয়নি');
      resolve('cancel');
    }
    function render() {
      var st = steps[i];
      var opts = st.options.map(function (o) {
        var on = choice[st.key] === o[0];
        return '<button type="button" data-v="' + o[0] + '" style="display:block;width:100%;text-align:left;padding:11px 13px;margin:7px 0;border-radius:12px;cursor:pointer;' +
          'border:1.5px solid ' + (on ? 'var(--brand,#1d4ed8)' : 'var(--line,#e5e7eb)') + ';' +
          'background:' + (on ? 'rgba(29,78,216,.07)' : 'transparent') + ';color:inherit">' +
          '<b>' + o[1] + '</b>' + (on ? ' ✓' : '') +
          '<div style="font-size:.84rem;opacity:.7;margin-top:2px">' + o[2] + '</div></button>';
      }).join('');
      wrap.innerHTML =
        '<div style="background:var(--glass-bg-strong,#fff);color:var(--text-primary,#111);border-radius:18px;padding:18px;max-width:400px;width:100%;max-height:92dvh;overflow-y:auto;box-sizing:border-box;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
        (topic ? '<div style="font-weight:700;font-size:.98rem;line-height:1.45">' + esc(topic) + '</div>' +
          '<div style="font-size:.82rem;opacity:.65;margin:2px 0 8px">' + approxPages() + '</div>' : '') +
        (i === 0 && hasSaved
          ? '<button type="button" class="topbar-btn btn-primary" id="pps-saved" style="width:100%;margin-bottom:12px">আগের পছন্দেই বানাও</button>' : '') +
        '<div style="font-size:.82rem;opacity:.65">ধাপ ' + (i + 1) + ' / ' + steps.length + '</div>' +
        '<div style="font-weight:800;font-size:1.18rem;margin:6px 0 10px">' + st.title + '</div>' + opts +
        '<div style="display:flex;gap:8px;justify-content:space-between;margin-top:16px;flex-wrap:wrap">' +
        '<button type="button" class="topbar-btn" id="pps-skip">বাদ দিয়ে শুরু করো</button>' +
        '<span>' + (i > 0 ? '<button type="button" class="topbar-btn" id="pps-prev">← পেছনে</button> ' : '') +
        '<button type="button" class="topbar-btn btn-primary" id="pps-next">' +
        (i === steps.length - 1 ? 'শুরু করো' : 'পরের ধাপ →') + '</button></span></div></div>';
      wrap.querySelectorAll('[data-v]').forEach(function (b) {
        b.setAttribute('aria-pressed', choice[st.key] === b.dataset.v ? 'true' : 'false');
        b.onclick = function () {
          choice[st.key] = b.dataset.v;
          tapped[st.key] = true;
          if (i === steps.length - 1) {
            // Language step: click SELECTS only — generation starts
            // only on শুরু করো, and পেছনে still goes back. (A language
            // click used to auto-start creation immediately.)
            render();
          } else { i++; render(); }
        };
      });
      var savedBtn = wrap.querySelector('#pps-saved');
      if (savedBtn) savedBtn.onclick = function () {
        // The ONLY path that applies the saved preference.
        if (saved.length) choice.length = saved.length;
        if (saved.language) choice.language = saved.language;
        finish(true);
      };
      wrap.querySelector('#pps-skip').onclick = function () { cleanup(); resolve(null); };
      wrap.onclick = function (e) { if (e.target === wrap) cancel(); };
      var prev = wrap.querySelector('#pps-prev');
      if (prev) prev.onclick = function () { i--; render(); };
      wrap.querySelector('#pps-next').onclick = function () {
        if (i === steps.length - 1) finish(); else { i++; render(); }
      };
    }
    document.body.appendChild(wrap);
    if (window.paperlyPushEsc) popEsc = window.paperlyPushEsc(cancel);
    render();
  });
  window.__paperlyPdfSetupPromise = promise;
  promise.then(function () { window.__paperlyPdfSetupPromise = null; });
  return promise;
};


// ===== Header theme icon: shows selected theme, tap to change =====
(function () {
  var THEMES = [
    ['default','ডিফল্ট'],['aurora','Aurora Flow'],['editorial','Editorial'],
    ['midnight','Midnight Canvas'],['blueprint','Blueprint Grid'],['sage','Sage Minimal'],
    ['minimal','Minimal Paper'],['rose','Rose Studio'],['ocean','Ocean Depth'],
    ['highcontrast','High Contrast']
  ];
  function current() {
    try { return (typeof getActivePDFVisualFormat === 'function' ? getActivePDFVisualFormat() : 'default') || 'default'; }
    catch (e) { return 'default'; }
  }
  // Background toggle: ON = coloured theme page, OFF = white page. Default ON
  // (preserves the existing themed look until the user turns it off).
  window.paperlyPageBackgroundOn = function () {
    try { return localStorage.getItem('paperly_page_background') !== 'off'; } catch (e) { return true; }
  };
  window.paperlyApplyPageBackground = function () {
    document.documentElement.classList.toggle('paperly-bg-off', !window.paperlyPageBackgroundOn());
  };
  window.paperlySetPageBackground = function (on) {
    try { localStorage.setItem('paperly_page_background', on ? 'on' : 'off'); } catch (e) {}
    window.paperlyApplyPageBackground();
    if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache(); if (typeof _refreshPdfPreviewIfVisible === 'function') _refreshPdfPreviewIfVisible();
  };
  window.paperlyApplyPageBackground();
  // Inline swatch colours: cached/old CSS থাকলেও header ও picker-এ রঙ দেখাবে।
  var SWATCH_BG = {
    default: 'linear-gradient(135deg,#1d4ed8,#60a5fa)',
    aurora: 'linear-gradient(135deg,#14b8a6,#06b6d4)',
    editorial: 'linear-gradient(135deg,#c2410c,#d97706)',
    midnight: 'linear-gradient(135deg,#6366f1,#a855f7)',
    blueprint: 'linear-gradient(135deg,#0284c7,#f97316)',
    sage: 'linear-gradient(135deg,#65a30d,#a3b18a)',
    minimal: 'linear-gradient(135deg,#f8fafc 0 55%,#111827 55% 100%)',
    rose: 'linear-gradient(135deg,#e11d48,#db2777)',
    ocean: 'linear-gradient(135deg,#0284c7,#06b6d4)',
    highcontrast: 'linear-gradient(135deg,#000000 0 55%,#facc15 55% 100%)'
  };
  function swatchBg(id) { return SWATCH_BG[id] || SWATCH_BG.default; }
  window.paperlySyncThemeIcon = function () {
    var id = current();
    var sw = document.getElementById('paperly-theme-swatch');
    if (sw) {
      sw.className = 'at-format-swatch ' + id;
      sw.style.background = swatchBg(id);
      sw.style.border = '1px solid rgba(127,140,160,.55)';
      sw.style.boxShadow = 'inset 0 0 0 1px rgba(255,255,255,.25),0 1px 3px rgba(0,0,0,.25)';
      sw.style.borderRadius = '50%';
      sw.style.width = '24px'; sw.style.height = '24px';
    }
    // Header shows the round swatch ONLY — no theme name beside it
    // (either language). The name lives in title/aria-label only.
    var nm = document.getElementById('paperly-theme-name');
    if (nm) nm.remove();
    var t = THEMES.filter(function (x) { return x[0] === id; })[0];
    var btn = document.getElementById('paperly-theme-btn');
    if (btn) {
      btn.title = 'পৃষ্ঠার থিম: ' + (t ? t[1] : id);
      btn.setAttribute('aria-label', 'পৃষ্ঠার থিম বেছে নাও: ' + (t ? t[1] : id));
    }
  };
  window.paperlyThemePicker = function () {
    var old = document.getElementById('paperly-theme-picker');
    if (old) { if (old._closePanel) old._closePanel(); else old.remove(); return; }
    if (window.paperlyClosePanels) window.paperlyClosePanels('paperly-theme-picker');
    var cur = current();
    var box = document.createElement('div');
    box.id = 'paperly-theme-picker';
    box.setAttribute('role', 'menu');
    box.setAttribute('aria-label', 'পৃষ্ঠার থিম');
    // Desktop: বাটনের নিচে anchored; mobile (<=760): bottom-sheet। দুটোতেই
    // max-height + scroll, যাতে লম্বা তালিকা পর্দার বাইরে না যায়।
    var anchor = document.getElementById('paperly-theme-btn');
    var r = anchor ? anchor.getBoundingClientRect() : { left: 12, bottom: 52 };
    var mobile = window.innerWidth <= 760;
    box.style.cssText = 'position:fixed;z-index:100002;padding:6px;overflow-y:auto;overscroll-behavior:contain;' +
      'background:var(--glass-bg-strong,#fff);color:var(--text-primary,#111);border:1px solid var(--line,#e5e7eb);' +
      'box-shadow:0 12px 32px rgba(17,24,39,.16);' +
      (mobile
        ? 'left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));max-height:70dvh;border-radius:18px'
        : 'top:' + Math.round(r.bottom + 6) + 'px;left:' + Math.max(8, Math.min(Math.round(r.left), window.innerWidth - 250)) +
          'px;min-width:230px;max-width:min(92vw,300px);max-height:min(70dvh,520px);border-radius:14px');
    var bgOn = window.paperlyPageBackgroundOn();
    var isDark = document.documentElement.classList.contains('dark') || document.body.classList.contains('dark');
    function bgDesc(on) {
      // Dark mode-এ background off মানে সাদা নয়, গাঢ় পৃষ্ঠা।
      return on ? 'থিমের রঙিন পৃষ্ঠা' : (isDark ? 'গাঢ় পৃষ্ঠা (রঙ ছাড়া)' : 'সাদা পৃষ্ঠা');
    }
    box.innerHTML =
      '<div style="font-weight:800;padding:9px 11px 4px">পৃষ্ঠার থিম</div>' +
      '<label style="display:flex;align-items:center;gap:10px;padding:10px 11px;border-bottom:1px solid var(--line,#e5e7eb);cursor:pointer">' +
      '<input type="checkbox" id="paperly-bg-toggle"' + (bgOn ? ' checked' : '') +
      ' style="width:18px;height:18px;accent-color:var(--brand,#1d4ed8);cursor:pointer">' +
      '<span><b>Background (পেছনের রঙ)</b><div style="font-size:.82rem;opacity:.65">' +
      bgDesc(bgOn) + '</div></span></label>' +
      THEMES.map(function (t) {
      return '<button type="button" role="menuitemradio" aria-checked="' + (t[0] === cur ? 'true' : 'false') + '" data-theme="' + t[0] + '" style="display:flex;align-items:center;gap:10px;width:100%;' +
        'text-align:left;padding:9px 11px;border:0;border-radius:9px;background:' +
        (t[0] === cur ? 'rgba(29,78,216,.08)' : 'transparent') + ';color:inherit;cursor:pointer;font-weight:' +
        (t[0] === cur ? '700' : '500') + '">' +
        '<span class="at-format-swatch ' + t[0] + '" style="width:22px;height:22px;border-radius:6px;display:inline-block;flex:0 0 auto;background:' + swatchBg(t[0]) + ';border:1px solid rgba(127,140,160,.55);box-shadow:inset 0 0 0 1px rgba(255,255,255,.25),0 1px 3px rgba(0,0,0,.25)"></span>' +
        t[1] + (t[0] === cur ? ' ✓' : '') + '</button>';
    }).join('');
    document.body.appendChild(box);
    box._closePanel = function () {
      if (box._popEsc) { box._popEsc(); box._popEsc = null; }
      var b = document.getElementById('paperly-theme-btn');
      if (b) b.setAttribute('aria-expanded', 'false');
      box.remove();
    };
    if (window.paperlyPushEsc) box._popEsc = window.paperlyPushEsc(box._closePanel);
    var themeBtn = document.getElementById('paperly-theme-btn');
    if (themeBtn) themeBtn.setAttribute('aria-expanded', 'true');
    var bgToggle = box.querySelector('#paperly-bg-toggle');
    if (bgToggle) bgToggle.onchange = function () {
      window.paperlySetPageBackground(bgToggle.checked);
      var desc = bgToggle.closest('label').querySelector('div');
      if (desc) desc.textContent = bgDesc(bgToggle.checked);
      if (typeof displayToastNotification === 'function') {
        displayToastNotification(bgToggle.checked ? 'Background চালু — রঙিন পৃষ্ঠা' : 'Background বন্ধ — ' + bgDesc(false));
      }
    };
    box.querySelectorAll('[data-theme]').forEach(function (b) {
      b.onclick = function () {
        var id = b.dataset.theme;
        if (typeof choosePDFVisualFormat === 'function') choosePDFVisualFormat(id);
        else if (typeof applyPDFVisualFormat === 'function') applyPDFVisualFormat(id);
        if (window.PaperlyMenuPrefs) window.PaperlyMenuPrefs.save({ visual: id });
        box._closePanel();
        window.paperlySyncThemeIcon();
        var picked = THEMES.filter(function (x) { return x[0] === id; })[0];
        if (typeof displayToastNotification === 'function') {
          displayToastNotification('পৃষ্ঠার থিম: ' + (picked ? picked[1] : id));
        }
      };
    });
    setTimeout(function () {
      document.addEventListener('click', function h(e) {
        if (!box.isConnected) { document.removeEventListener('click', h); return; }
        if (!box.contains(e.target) && e.target.id !== 'paperly-theme-btn' &&
            !e.target.closest('#paperly-theme-btn')) { box._closePanel(); document.removeEventListener('click', h); }
      });
    }, 0);
  };
  function init() {
    window.paperlySyncThemeIcon();
    document.addEventListener('click', function () { setTimeout(window.paperlySyncThemeIcon, 60); });
    setInterval(window.paperlySyncThemeIcon, 8000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();


// ===== + menu: file attach + Skill / Copy / Copy & Refine in one place =====
// Mobile: keyboard খোলা থাকলে + চাপলে input blur হয়ে keyboard বন্ধ হয়ে যেত।
// তাই textarea focused থাকলে pointerdown-এই preventDefault করে menu খোলা হয়,
// focus/caret input-এই থাকে; পরের synthetic click-টা ignore করা হয়।
var _plusSavedSel = null;
function _plusInput() { return document.getElementById('chat-input-textarea'); }
function _plusSaveSel() {
  var ta = _plusInput();
  if (ta && document.activeElement === ta) {
    try { _plusSavedSel = { s: ta.selectionStart, e: ta.selectionEnd }; } catch (_) { _plusSavedSel = null; }
    return true;
  }
  return false;
}
function _plusRestoreFocus() {
  var ta = _plusInput();
  if (!ta) return;
  try {
    ta.focus({ preventScroll: true });
    if (_plusSavedSel) ta.setSelectionRange(_plusSavedSel.s, _plusSavedSel.e);
  } catch (_) { try { ta.focus(); } catch (__) {} }
}
window.paperlyPlusMenu = function () {
  var old = document.getElementById('paperly-plus-menu');
  if (old) { if (old._closePanel) old._closePanel(); else old.remove(); return; }
  if (window.paperlyClosePanels) window.paperlyClosePanels('paperly-plus-menu');
  var btn = document.getElementById('paperly-plus-btn');
  var r = btn ? btn.getBoundingClientRect() : { left: 12, top: 100 };
  var box = document.createElement('div');
  box.id = 'paperly-plus-menu';
  box.setAttribute('role', 'menu');
  box.setAttribute('aria-label', 'যোগ করো');
  box.style.cssText = 'position:fixed;z-index:100002;min-width:220px;padding:6px;' +
    'left:' + Math.max(8, r.left) + 'px;bottom:' + (window.innerHeight - r.top + 8) + 'px;' +
    'background:var(--glass-bg-strong,#fff);color:var(--text-primary,#111);' +
    'border:1px solid var(--line,#e5e7eb);border-radius:14px;box-shadow:0 12px 32px rgba(17,24,39,.16)';
  var items = [
    ['file', 'ফাইল যোগ করো', 'PDF, ছবি বা ডকুমেন্ট'],
    ['skill', 'Skill', 'নিজের নির্দেশনা যোগ করো'],
    ['copy_text', 'Copy', 'লেখা হুবহু সাজিয়ে'],
    ['copy_refine', 'Copy & Refine', 'file বা লেখা সুন্দর করে']
  ];
  box.innerHTML = items.map(function (it) {
    return '<button type="button" role="menuitem" data-act="' + it[0] + '" style="display:block;width:100%;text-align:left;' +
      'padding:10px 12px;border:0;border-radius:9px;background:transparent;color:inherit;cursor:pointer">' +
      '<b>' + it[1] + '</b><div style="font-size:.82rem;opacity:.65">' + it[2] + '</div></button>';
  }).join('');
  document.body.appendChild(box);
  box._closePanel = function () {
    if (box._popEsc) { box._popEsc(); box._popEsc = null; }
    box.remove();
  };
  if (window.paperlyPushEsc) box._popEsc = window.paperlyPushEsc(box._closePanel);
  box.querySelectorAll('[data-act]').forEach(function (b) {
    var acted = false;
    function act() {
      if (acted) return; acted = true;
      var a = b.dataset.act;
      box._closePanel();
      if (a === 'file') {
        // File picker নিজেই keyboard সরাবে; এখানে focus ফেরানো হয় না।
        var inp = document.getElementById('file-upload-input');
        if (inp) inp.click();
      } else if (a === 'skill') {
        if (window.PaperlySkills) window.PaperlySkills.open();
      } else {
        window.paperlyQuickCopy(a);
        _plusRestoreFocus();
      }
    }
    // Menu item চাপলেও input blur যেন না হয় (keyboard থাকবে)।
    b.addEventListener('pointerdown', function (e) {
      if (_plusSaveSel()) { e.preventDefault(); act(); }
    });
    b.addEventListener('mousedown', function (e) { if (_plusInput() === document.activeElement) e.preventDefault(); });
    b.onclick = act;
  });
  setTimeout(function () {
    document.addEventListener('click', function h(e) {
      if (!box.isConnected) { document.removeEventListener('click', h); return; }
      if (!box.contains(e.target) && e.target.id !== 'paperly-plus-btn') {
        box._closePanel(); document.removeEventListener('click', h);
      }
    });
  }, 0);
};
(function () {
  function init() {
    var btn = document.getElementById('paperly-plus-btn');
    if (!btn || btn._plusKbGuard) return;
    btn._plusKbGuard = true;
    var suppressClick = false;
    btn.addEventListener('pointerdown', function (e) {
      if (_plusSaveSel()) {
        e.preventDefault(); // blur ঠেকাও -> keyboard খোলা থাকবে
        suppressClick = true;
        window.paperlyPlusMenu();
        setTimeout(function () { suppressClick = false; }, 400);
      }
    });
    btn.addEventListener('mousedown', function (e) {
      if (_plusInput() === document.activeElement) e.preventDefault();
    });
    btn.addEventListener('click', function (e) {
      if (suppressClick) { e.preventDefault(); suppressClick = false; return; }
      window.paperlyPlusMenu();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();


// ===== Manual PDF / Slide toggle in header =====
window.paperlySetMode = function (mode) {
  // Toggle click always works, content or not: with opposite-format
  // content loaded a blank tab of the chosen format opens (old file
  // stays in its tab, honest toast) — never a silent no-op.
  if (typeof paperlySwitchCreationMode === 'function') paperlySwitchCreationMode(mode);
  else if (typeof setCreationMode === 'function') setCreationMode(mode);
  // Explicit toggle tap: manual format choice for the next send, final
  // over automatic routing (a bare topic then creates in this format).
  try { if (window.APP_STATE) { APP_STATE._manualToggleKind = mode === 'slides' ? 'toggle-slides' : 'toggle-pdf'; APP_STATE._starterKind = null; } } catch (_) {}
  // Manual toggle is final: switching format abandons a pending clarify
  // for the other format, so it cannot flip the toggle back on next send.
  try {
    var _pc = JSON.parse(localStorage.getItem('paperly_pending_clarify') || 'null');
    if (_pc && ((_pc.intent === 'create_slides' && mode === 'pdf') || (_pc.intent === 'create_pdf' && mode === 'slides'))) {
      localStorage.removeItem('paperly_pending_clarify');
      if (window.APP_STATE) APP_STATE.pendingClarify = null;
    }
  } catch (_) {}
  // Placeholder follows the mode: switching PDF→Slide used to leave
  // "নোটের topic লেখো…" in slide mode (only starter chips set the hint).
  var _ta = document.getElementById('chat-input-textarea');
  if (_ta) _ta.placeholder = mode === 'slides' ? 'স্লাইডের topic লেখো…' : 'নোটের topic লেখো…';
  if (typeof paperlySyncModeIndicators === 'function') paperlySyncModeIndicators();
  window.paperlySyncModeToggle();
};
window.paperlySyncModeToggle = function () {
  var mode = (typeof paperlyEffectiveMode === 'function') ? paperlyEffectiveMode()
    : ((window.APP_STATE && APP_STATE.creationMode === 'slides') ? 'slides' : 'pdf');
  document.querySelectorAll('#paperly-mode-toggle [data-mode]').forEach(function (b) {
    var on = b.dataset.mode === mode;
    b.style.background = on ? 'var(--brand,#1d4ed8)' : 'transparent';
    b.style.color = on ? '#fff' : 'inherit';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
};
(function () {
  function init() {
    window.paperlySyncModeToggle();
    document.addEventListener('click', function () { setTimeout(window.paperlySyncModeToggle, 60); });
    setInterval(window.paperlySyncModeToggle, 8000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// ===== Header sync: PDF/Slide toggle, Download, avatar key status =====
// Breakpoint একটাই: 760 (CSS-এর সাথেও মিলিয়ে)। Polling-এর বদলে DOM change
// (MutationObserver, debounce) + resize/click; ধীর fallback শুধু tab বদলের জন্য।
// State না বদলালে DOM ছোঁয়া হয় না, তাই layout shift হয় না।
(function () {
  function hasDeck() {
    try {
      return !!(window.APP_STATE && APP_STATE.slideDeck && Array.isArray(APP_STATE.slideDeck.slides) &&
        APP_STATE.slideDeck.slides.length &&
        !(typeof _isBlankSlideDeck==='function'&&_isBlankSlideDeck(APP_STATE.slideDeck)));
    } catch (e) { return false; }
  }
  var _hasFileCache = null;      // {key, value}
  var _hasFileDirty = true;
  function hasFile() {
    try {
      if (hasDeck()) return true;
      var tabId = (typeof TAB_MANAGER!=='undefined' && TAB_MANAGER) ? TAB_MANAGER.activeId : '';
      var container = document.getElementById('document-view-container');
      var key = tabId + '|' + (container ? container.childElementCount : 0);
      if (!_hasFileDirty && _hasFileCache && _hasFileCache.key === key) return _hasFileCache.value;
      var pages=container
        ? container.querySelectorAll(':scope > .doc-page-canvas')
        : document.querySelectorAll('.doc-page-canvas:not(.pdf-export-measure-page)');
      var coverSquash='createdbytamimhossenemondepartmentofstatisticsanddatasciencesession20252026islamicuniversitykushtia';
      for(var i=0;i<pages.length;i++){
        if(pages[i].querySelector('[data-blank-cover]')) continue; // cover-only != file
        var _pt=(pages[i].textContent||'').replace(/[\s\u00a0\-:,]+/g,'').toLowerCase();
        if(_pt && coverSquash.indexOf(_pt)!==-1 && !pages[i].querySelector('img,table,svg,canvas')) continue; // ভাঙা cover-এর অংশ != file
        if(typeof pageHasContent==='function' && pageHasContent(pages[i])) { _hasFileCache={key:key,value:true}; _hasFileDirty=false; return true; }
        if(typeof pageHasContent==='function') continue;
        var t=(pages[i].textContent||'')
          .replace(/Start typing here[^\n]*/g,'').replace(/এখানে লেখা শুরু করো[^\n]*/g,'')
          .replace(/অথবা বাম পাশে AI-কে বলো[^\n]*/g,'')
          .replace(/Page \d+ of \d+|পৃষ্ঠা [\d০-৯]+ \/ [\d০-৯]+/g,'') /* cover pages already skipped by data-blank-cover above */
          .trim();
        if(t.length>0) { _hasFileCache={key:key,value:true}; _hasFileDirty=false; return true; }
        if(pages[i].querySelector('img,table,svg,canvas')) { _hasFileCache={key:key,value:true}; _hasFileDirty=false; return true; }
      }
      if (typeof TAB_MANAGER!=='undefined' && typeof _tabHasGeneratedContent==='function') {
        var tab=(TAB_MANAGER.tabs||[]).find(function(t){return t.id===TAB_MANAGER.activeId;});
        if(tab && _tabHasGeneratedContent(tab).hasContent) { _hasFileCache={key:key,value:true}; _hasFileDirty=false; return true; }
      }
      _hasFileCache={key:key,value:false}; _hasFileDirty=false;
    } catch(e){}
    return false;
  }
  function hasKey() {
    try {
      if (typeof AI_MODELS_STATE !== 'undefined' && Array.isArray(AI_MODELS_STATE.models)) {
        var active = typeof getActiveAIModel === 'function' ? getActiveAIModel() : null;
        if (active && String(active.apiKey || '').trim()) return 'active';
        if (AI_MODELS_STATE.models.some(function (m) { return m && String(m.apiKey || '').trim(); })) return 'other';
        return false;
      }
    } catch (e) {}
    return null; // জানা নেই — মিথ্যা status দেখিও না
  }
  var lastState = '';
  function sync() {
    var mobile = window.innerWidth <= 760;
    var toggle = document.getElementById('paperly-mode-toggle');
    var dl = document.getElementById('paperly-download-btn');
    if (!toggle || !dl) return;
    var made = hasFile();
    var deck = hasDeck();
    var key = hasKey();
    var slidesMode = (typeof paperlyEffectiveMode === 'function')
      ? paperlyEffectiveMode() === 'slides'
      : (deck || (window.APP_STATE && APP_STATE.creationMode === 'slides'));
    var av0 = document.getElementById('paperly-avatar-btn');
    var mono = document.body.classList.contains('photocopy-mode');
    var creationMode = (window.APP_STATE && APP_STATE.creationMode) || '';
    var state = [mobile, made, deck, key, slidesMode, creationMode, mono, av0 ? av0.title : ''].join('|');
    window.__paperlyHeaderMade = made;
    if (state === lastState) return;
    lastState = state;
    if (mobile) {
      // Mobile: ফাইল বানানোর আগে PDF/স্লাইড toggle, পরে icon-only Download।
      toggle.style.display = made ? 'none' : 'inline-flex';
    } else {
      toggle.style.display = 'inline-flex';
    }
    // Empty/new session (home empty state): Download লুকানো থাকবে,
    // PDF|স্লাইড toggle-ই দেখাবে — desktop-এও disabled Download নয়।
    dl.style.display = made ? 'inline-flex' : 'none';
    dl.disabled = !made;
    dl.title = made ? 'Download' : 'আগে ফাইল বানাও, তারপর Download করতে পারবে';
    dl.setAttribute('aria-disabled', made ? 'false' : 'true');
    // ⋮ menu: যা এখন প্রযোজ্য নয় তা hide/disable।
    // Slide mode-এ আলাদা "স্লাইড" button duplicate (toggle-ই যথেষ্ট);
    // PDF mode-এ deck থাকলেই শুধু দেখাও, যাতে deck-এ ফেরা যায়।
    var viewSlides = document.getElementById('view-slides-btn');
    if (viewSlides) viewSlides.style.display = (deck && creationMode !== 'slides') ? '' : 'none';
    var bw = document.getElementById('mode-toggle-btn');
    if (bw) {
      // Preference: document না থাকলেও/slide mode-এও সবসময় বেছে রাখা যায়,
      // পরে তৈরি PDF/document-এ apply হয়। কখনো disabled নয়।
      bw.disabled = false;
      bw.removeAttribute('disabled');
      bw.setAttribute('aria-disabled', 'false');
      bw.style.opacity = '';
      bw.title = slidesMode
        ? (mono
          ? 'সাদা-কালো PDF-এর জন্য বেছে রাখা আছে — স্লাইড রঙিনই থাকবে, রঙিন করতে চাপ দাও'
          : 'সাদা-কালো PDF-এর জন্য আগে থেকে বেছে রাখো — স্লাইড রঙিনই থাকবে')
        : !made
          ? (mono
            ? 'সাদা-কালো বেছে রাখা আছে — তৈরি PDF এমনই হবে, রঙিন করতে চাপ দাও'
            : 'আগে থেকে বেছে রাখো — তৈরি PDF সাদা-কালো হবে')
          : (mono ? 'রঙিন mode-এ যাও' : 'সাদা-কালো mode-এ যাও');
    }
    // Mobile nav label mode অনুযায়ী।
    var editorBtn = document.getElementById('mob-btn-editor');
    if (editorBtn) editorBtn.textContent = slidesMode ? 'স্লাইড' : 'লেখা';
    // Avatar dot-এর মানে লেখায়: key আছে কিনা title/aria-তে।
    var av = document.getElementById('paperly-avatar-btn');
    if (av && key !== null) {
      var keyText = key === 'active' ? 'key ঠিক আছে'
        : key === 'other' ? 'অন্য model-এ key আছে, এখনকারটায় নেই'
        : 'key নেই — সেটিংসে key বসাও';
      av.dataset.keyStatus = key === 'active' ? 'ok' : key === 'other' ? 'other' : 'none';
      av.setAttribute('aria-label', 'অ্যাকাউন্ট ও আগের কাজ — ' + keyText);
      // Rebuild from the cloud-owned base title (email/guest) each sync so
      // the key status is never lost or duplicated when that title changes.
      var base = (av.title || 'আগের কাজ ও অ্যাকাউন্ট').split(' · key')[0].split(' · অন্য model')[0];
      av.title = base + ' · ' + keyText;
    }
  }
  window.paperlySyncHeader = sync;
  var timer = null;
  function soon() { clearTimeout(timer); timer = setTimeout(sync, 250); }
  function init() {
    sync();
    var target = document.getElementById('document-view-container') || document.body;
    if (window.MutationObserver && target) {
      // ফাইল তৈরি হয়ে গেলে generation-এর প্রতিটা বদলে scan করার দরকার নেই;
      // click/resize/ধীর fallback-ই যথেষ্ট (নতুন ফাইল/মোছা ওখানেই ধরা পড়ে)।
      new MutationObserver(function (records) {
        // Ignore our own bookkeeping (caret markers, page footers, page
        // element style/class from fit/normalize): they never change
        // whether a file exists, and they fire on every reflow.
        var real = false;
        for (var i = 0; i < records.length; i++) {
          var r = records[i], t = r.target;
          var el = t && t.nodeType === 1 ? t : (t && t.parentElement);
          if (!el) continue;
          if (el.classList && el.classList.contains('doc-page-canvas') && r.type === 'attributes') continue;
          if (el.closest && el.closest('.page-footer-number')) continue;
          if (el.id && el.id.indexOf('caret-marker-') === 0) continue;
          if (r.type === 'childList') {
            var nodes = [].concat([].slice.call(r.addedNodes || []), [].slice.call(r.removedNodes || []));
            if (nodes.length && nodes.every(function (n) {
              return n.nodeType === 1 && ((n.id && n.id.indexOf('caret-marker-') === 0) ||
                (n.classList && n.classList.contains('page-footer-number')));
            })) continue;
          }
          real = true; break;
        }
        if (!real) return;
        _hasFileDirty = true;
        soon();
      }).observe(target, { childList: true, subtree: true, characterData: true });
    }
    window.addEventListener('resize', soon);
    document.addEventListener('click', function () { setTimeout(sync, 350); });
    setInterval(sync, 5000); // tab switch / key save-এর মতো বাইরের বদলের fallback
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// ===== Login gate সাজানো (gate-এর মূল code paperly-cloud.js-এ) =====
// একটাই Google বাটনের wording, অতিথি মোডের সীমা স্পষ্ট, আর gate-এই
// app-এর ভাষা বদলানোর toggle (শুধু app-এর ভাষা, লেখার ভাষা নয়)।
(function () {
  function augment() {
    var body = document.getElementById('pg-body');
    if (!body) return;
    var go = body.querySelector('#pg-go.pg-google span');
    if (go && go.textContent !== 'Google দিয়ে চালিয়ে যাও') go.textContent = 'Google দিয়ে চালিয়ে যাও';
    var note = body.querySelector('.pg-note');
    if (note && !note.dataset.limitsDone) {
      note.dataset.limitsDone = '1';
      note.textContent = 'অতিথি মোডের সীমা: ব্যাকআপ নেই, সেশন ইতিহাস নেই, অন্য device-এ কিছু যাবে না। ' +
        'API key আর কাজ শুধু এই device-এই থাকে — device বদলালে বা browser data মুছলে হারিয়ে যেতে পারে।';
    }
    if (body.querySelector('#pg-go') && !body.querySelector('#pg-lang-row')) {
      var row = document.createElement('div');
      row.id = 'pg-lang-row';
      row.style.cssText = 'margin-top:14px;font-size:13px';
      var lang = 'bn';
      try { lang = (window.PaperlyI18n && PaperlyI18n.getLanguage()) || localStorage.getItem('paperly_ui_language') || 'bn'; } catch (e) {}
      row.innerHTML =
        '<div style="display:flex;gap:8px;justify-content:center">' +
        '<button type="button" class="pg-btn pg-sec" data-pg-lang="bn" style="flex:0 1 130px' + (lang === 'bn' ? ';outline:2px solid currentColor' : '') + '">বাংলা</button>' +
        '<button type="button" class="pg-btn pg-sec" data-pg-lang="en" style="flex:0 1 130px' + (lang === 'en' ? ';outline:2px solid currentColor' : '') + '">English</button></div>' +
        '<p class="pg-note">এটা শুধু app-এর ভাষা বদলাবে — তুমি যে ভাষায় লিখবে, লেখা সেই ভাষাতেই হবে।</p>';
      body.appendChild(row);
      row.querySelectorAll('[data-pg-lang]').forEach(function (b) {
        b.onclick = function () {
          var next = b.dataset.pgLang;
          try {
            if (window.PaperlyI18n && PaperlyI18n.setLanguage) PaperlyI18n.setLanguage(next);
            else localStorage.setItem('paperly_ui_language', next);
          } catch (e) {}
          row.remove();
          augment();
        };
      });
    }
  }
  function init() {
    augment();
    var body = document.getElementById('pg-body');
    if (body && window.MutationObserver) {
      new MutationObserver(function () { augment(); }).observe(body, { childList: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// Login escape: gate-এর spinner ৬ সেকেন্ডের বেশি ঘুরলে retry + অতিথি দুটোই দাও।
setTimeout(function () {
  var gate = document.getElementById('paperly-gate');
  var body = document.getElementById('pg-body');
  if (!gate || gate.hidden || !body || !body.querySelector('.pg-spin')) return;
  if (document.documentElement.classList.contains('paperly-guest')) return;
  if (document.getElementById('paperly-guest-escape')) return;
  var box = document.createElement('div');
  box.id = 'paperly-guest-escape';
  box.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:300000;display:flex;flex-direction:column;gap:8px;align-items:center;width:min(92vw,340px)';
  box.innerHTML =
    '<div style="font-size:13px;text-align:center;opacity:.85">বেশি সময় লাগছে। আবার চেষ্টা করো, অথবা অতিথি হিসেবে ঢোকো (ব্যাকআপ/ইতিহাস থাকবে না)।</div>' +
    '<div style="display:flex;gap:8px">' +
    '<button type="button" id="pg-escape-retry" style="padding:12px 20px;border-radius:999px;border:1px solid rgba(128,128,128,.5);background:transparent;color:inherit;font-weight:700;cursor:pointer">আবার চেষ্টা করো</button>' +
    '<button type="button" id="pg-escape-guest" style="padding:12px 20px;border-radius:999px;border:0;background:#1d4ed8;color:#fff;font-weight:700;cursor:pointer">অতিথি হিসেবে ঢোকো</button></div>';
  document.body.appendChild(box);
  box.querySelector('#pg-escape-retry').onclick = function () { location.reload(); };
  box.querySelector('#pg-escape-guest').onclick = function () {
    try { localStorage.setItem('paperly_mode', 'guest'); } catch (e) {}
    location.reload();
  };
}, 6000);


// Global export lock: one export at a time (PDF / Word / PPTX / slide PDF).
// A second export started while one is running is refused with a Bangla
// toast instead of racing it (both mutate the same editor/export state).
// The ONLY re-entry allowed is an internal fallback that passes the
// __paperlyExportInternal token as its last argument (pdf-export.js:
// vector/server PDF failure -> Image PDF). A user click can never carry
// that token, so concurrent user exports cannot slip through.
(function(){
  var busy=false;
  window.__paperlyExportInternal = window.__paperlyExportInternal || { internalExportFallback: true };
  ['exportToHighQualityPDF','exportToPDFSlow','exportToPDFFast','exportToImagePDF','exportToWordDocument','exportSlideDeckToPptx','exportSlideDeckToPdf'].forEach(function(name){
    var tries=0;
    (function wrap(){
      var fn=window[name];
      if(typeof fn==='function' && !fn._paperlyLocked){
        var locked=async function(){
          var internal = arguments.length > 1 && arguments[arguments.length-1] === window.__paperlyExportInternal;
          if(busy && !internal){
            if(typeof displayToastNotification==='function') displayToastNotification('একটা export চলছে, একটু অপেক্ষা করো — শেষ হলে আবার চাপ দাও।');
            return;
          }
          if(internal) return fn.apply(this, Array.prototype.slice.call(arguments,0,-1));
          busy=true;
          try{ return await fn.apply(this,arguments); }
          finally{ busy=false; }
        };
        locked._paperlyLocked=true; window[name]=locked;
      } else if(++tries<40) setTimeout(wrap,500);
    })();
  });
})();


// ============================================================
// বড় paste -> ছোট chip (modern chat apps-এর মতো)
// ------------------------------------------------------------
// Chat box-এ 800 অক্ষরের বেশি অথবা 10 লাইনের বেশি paste করলে পুরো
// লেখাটা textarea-তে ঢোকে না; input-এর উপরে একটা ছোট chip হয়ে থাকে
// ("পেস্ট করা লেখা · N অক্ষর" + প্রথম লাইনের preview)। Chip-এ চাপ দিলে
// পুরো লেখা দেখা ও বদলানো যায়, × দিলে সরানো যায়। পাঠানোর সময় typed
// লেখার পরে chip-এর পুরো লেখা যোগ হয়ে একবারই যায়, তারপর chip মুছে যায়।
// একাধিক বড় paste = একাধিক chip, paste-এর ক্রমেই পাঠানো হয়।
// ছোট paste আগের মতোই সরাসরি box-এ বসে।
// ============================================================
(function () {
  var PASTE_CHIP_MAX_CHARS = 500;
  var PASTE_CHIP_MAX_LINES = 8;
  var chips = [];        // [{ id, text }]
  var nextId = 1;
  var holdNextSend = false; // programmatic send (clarify option / retry): chip এই send-এ যাবে না, পরের manual send-এর জন্য থাকবে
  var STORE_KEY = 'paperly_paste_draft_v1';
  var epoch = 0; // bumped on send/clear: stale undo toasts must not resurrect chips

  // Chip + draft একসাথে localStorage-এ থাকে, যাতে reload হলেও লেখা না হারায়।
  function persist() {
    try {
      var ta = document.getElementById('chat-input-textarea');
      var draft = ta ? ta.value : '';
      if (!chips.length && !draft.trim()) { localStorage.removeItem(STORE_KEY); return; }
      localStorage.setItem(STORE_KEY, JSON.stringify({
        draft: draft,
        chips: chips.map(function (c) { return c.text; })
      }));
    } catch (_) {}
  }
  function restore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (Array.isArray(data.chips)) {
        chips = data.chips.filter(function (t) { return typeof t === 'string' && t.trim(); })
          .map(function (t) { return { id: nextId++, text: t }; });
      }
      var ta = document.getElementById('chat-input-textarea');
      if (ta && !ta.value && typeof data.draft === 'string' && data.draft) {
        ta.value = data.draft;
        if (typeof autoResizeTextarea === 'function') autoResizeTextarea(ta);
      }
      if (chips.length) render();
    } catch (_) {}
  }
  function bnNum(n) { return String(n).replace(/\d/g, function (d) { return '০১২৩৪৫৬৭৮৯'[+d]; }); }

  function charCount(text) { return Array.from(String(text || '')).length; }
  function lineCount(text) {
    var t = String(text || '');
    if (!t) return 0;
    var lines = t.split(/\r\n|\r|\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop(); // শেষের newline আলাদা লাইন না
    return lines.length;
  }
  function isLargePaste(text) {
    return charCount(text) > PASTE_CHIP_MAX_CHARS || lineCount(text) > PASTE_CHIP_MAX_LINES;
  }
  function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
  function firstPreviewLine(text) {
    var lines = String(text || '').split(/\r\n|\r|\n/);
    for (var i = 0; i < lines.length; i++) {
      var s = lines[i].trim();
      if (s) return s;
    }
    return '';
  }
  function toast(msg) {
    if (typeof displayToastNotification === 'function') displayToastNotification(msg);
  }
  function syncCopyReady() {
    if (typeof window._syncCopyReadyState === 'function') {
      try { window._syncCopyReadyState(); } catch (_) {}
    }
  }

  function ensureBar() {
    var bar = document.getElementById('paste-chip-bar');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'paste-chip-bar';
    var form = document.getElementById('chat-form');
    if (form && form.parentNode) form.parentNode.insertBefore(bar, form);
    else document.body.appendChild(bar);
    return bar;
  }

  function render() {
    var bar = ensureBar();
    bar.textContent = '';
    chips.forEach(function (chip, idx) {
      var el = document.createElement('div');
      el.className = 'paste-chip';
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.setAttribute('aria-label', 'পেস্ট করা লেখা, ' + fmtNum(charCount(chip.text)) + ' অক্ষর। দেখতে বা বদলাতে চাপ দাও');
      el.title = 'চাপ দিলে পুরো লেখা দেখতে ও বদলাতে পারবে';

      var icon = document.createElement('span');
      icon.className = 'paste-chip-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M9 10h6M9 13.5h6M9 17h4"/></svg>';
      el.appendChild(icon);

      var body = document.createElement('span');
      body.className = 'paste-chip-body';
      var title = document.createElement('span');
      title.className = 'paste-chip-title';
      title.textContent = (chips.length > 1 ? bnNum(idx + 1) + '. ' : '') +
        'পেস্ট করা লেখা · ' + fmtNum(charCount(chip.text)) + ' অক্ষর · ' + fmtNum(lineCount(chip.text)) + ' লাইন' +
        (holdNextSend ? ' · পরের বার যাবে' : '');
      body.appendChild(title);
      if (holdNextSend) {
        var badge = document.createElement('span');
        badge.className = 'paste-chip-held-badge';
        badge.textContent = 'পরের বার যাবে';
        body.appendChild(badge);
      }
      var preview = document.createElement('span');
      preview.className = 'paste-chip-preview';
      preview.textContent = firstPreviewLine(chip.text);
      body.appendChild(preview);
      el.appendChild(body);

      var removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'paste-chip-remove';
      removeBtn.textContent = '×';
      removeBtn.setAttribute('aria-label', 'পেস্ট করা লেখাটা সরাও');
      removeBtn.title = 'সরাও';
      removeBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var at = chips.findIndex(function (c) { return c.id === chip.id; });
        var removed = chip;
        var atEpoch = epoch;
        removeChip(chip.id);
        if (typeof window.paperlyUndoToast === 'function') {
          window.paperlyUndoToast('পেস্ট করা লেখাটা সরানো হলো', function () {
            if (atEpoch !== epoch) return; // sent/cleared meanwhile: no resurrect
            if (chips.some(function (c) { return c.id === removed.id; })) return;
            chips.splice(Math.max(0, Math.min(at, chips.length)), 0, removed);
            render();
          });
        } else toast('পেস্ট করা লেখাটা সরানো হলো');
        var ta = document.getElementById('chat-input-textarea');
        if (ta) ta.focus();
      });
      el.appendChild(removeBtn);

      el.addEventListener('click', function () { openEditor(chip.id); });
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openEditor(chip.id); }
      });
      bar.appendChild(el);
    });
    syncCopyReady();
    persist();
  }

  function addChip(text) {
    var chip = { id: nextId++, text: String(text || '') };
    chips.push(chip);
    render();
    return chip;
  }
  function removeChip(id) {
    chips = chips.filter(function (c) { return c.id !== id; });
    render();
  }
  function findChip(id) {
    for (var i = 0; i < chips.length; i++) if (chips[i].id === id) return chips[i];
    return null;
  }

  // ---- পুরো লেখা দেখা + বদলানো (modal) ----
  function openEditor(id) {
    var chip = findChip(id);
    if (!chip) return;
    closeEditor();

    var overlay = document.createElement('div');
    overlay.id = 'paste-chip-modal';
    overlay.className = 'paste-chip-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'পেস্ট করা লেখা');

    var card = document.createElement('div');
    card.className = 'paste-chip-modal-card';

    var head = document.createElement('div');
    head.className = 'paste-chip-modal-head';
    var headTitle = document.createElement('div');
    headTitle.className = 'paste-chip-modal-title';
    headTitle.textContent = 'পেস্ট করা লেখা';
    var headMeta = document.createElement('div');
    headMeta.className = 'paste-chip-modal-meta';
    head.appendChild(headTitle);
    head.appendChild(headMeta);

    var area = document.createElement('textarea');
    area.className = 'paste-chip-modal-textarea';
    area.value = chip.text;
    area.setAttribute('aria-label', 'পেস্ট করা পুরো লেখা — এখানে বদলাতে পারো');
    area.spellcheck = false;

    var foot = document.createElement('div');
    foot.className = 'paste-chip-modal-foot';
    var deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'topbar-btn paste-chip-modal-delete';
    deleteBtn.textContent = 'মুছে ফেলো';
    var spacer = document.createElement('span');
    spacer.className = 'paste-chip-modal-spacer';
    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'topbar-btn';
    cancelBtn.textContent = 'বাতিল';
    var saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'topbar-btn btn-primary';
    saveBtn.textContent = 'সেভ করো';
    foot.appendChild(deleteBtn);
    foot.appendChild(spacer);
    foot.appendChild(cancelBtn);
    foot.appendChild(saveBtn);

    card.appendChild(head);
    card.appendChild(area);
    card.appendChild(foot);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    document.body.classList.add('paste-chip-modal-open');

    function syncMeta() {
      headMeta.textContent = fmtNum(charCount(area.value)) + ' অক্ষর · ' + fmtNum(lineCount(area.value)) + ' লাইন — পাঠালে পুরোটাই যাবে';
    }
    syncMeta();
    area.addEventListener('input', syncMeta);
    // Modal-এর ভেতরে বড় paste আবার chip হবে না, সরাসরি বসবে (এটাই edit-এর জায়গা)

    function done(focusChat) {
      closeEditor();
      if (focusChat !== false) {
        var ta = document.getElementById('chat-input-textarea');
        if (ta) ta.focus();
      }
    }
    cancelBtn.addEventListener('click', function () { done(); });
    deleteBtn.addEventListener('click', function () {
      var at = chips.findIndex(function (c) { return c.id === id; });
      var removed = findChip(id);
      var atEpoch = epoch;
      removeChip(id);
      if (removed && typeof window.paperlyUndoToast === 'function') {
        window.paperlyUndoToast('পেস্ট করা লেখাটা সরানো হলো', function () {
          if (atEpoch !== epoch) return;
          if (chips.some(function (c) { return c.id === removed.id; })) return;
          chips.splice(Math.max(0, Math.min(at, chips.length)), 0, removed);
          render();
        });
      } else toast('পেস্ট করা লেখাটা সরানো হলো');
      done();
    });
    saveBtn.addEventListener('click', function () {
      var value = area.value;
      if (!value.trim()) {
        removeChip(id);
        toast('লেখাটা খালি, তাই chip-টা সরানো হলো');
      } else {
        var target = findChip(id);
        if (target) target.text = value;
        render();
        toast('পেস্ট করা লেখা সেভ হলো');
      }
      done();
    });
    overlay.addEventListener('mousedown', function (e) {
      if (e.target === overlay) done();
    });
    if (window.paperlyPushEsc) overlay._popEsc = window.paperlyPushEsc(function () { done(); });
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); done(); }
      // Ctrl/Cmd+Enter = সেভ (chat-এর Enter=পাঠাও-এর সাথে গুলিয়ে যাবে না)
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveBtn.click(); }
    });

    setTimeout(function () { try { area.focus(); area.setSelectionRange(0, 0); area.scrollTop = 0; } catch (_) {} }, 30);
  }
  function closeEditor() {
    var old = document.getElementById('paste-chip-modal');
    if (old && old._popEsc) old._popEsc();
    if (old) old.remove();
    document.body.classList.remove('paste-chip-modal-open');
  }

  // ---- paste ধরো ----
  function onPaste(e) {
    var ta = e.currentTarget;
    if (!ta || ta.readOnly || ta.disabled) return; // clarify option lock থাকলে paste হবে না
    if (typeof window._isChatInputLockedForOptions === 'function' && window._isChatInputLockedForOptions()) return;
    var cd = e.clipboardData || window.clipboardData;
    if (!cd) return;
    var text = '';
    try { text = cd.getData('text/plain') || cd.getData('text') || ''; } catch (_) { text = ''; }
    if (!text || !isLargePaste(text)) return; // ছোট paste: আগের মতোই

    e.preventDefault();
    // Box-এ কিছু select করা থাকলে paste সেটার জায়গায় বসে — select করা অংশটা সরিয়ে দাও
    try {
      var start = ta.selectionStart, end = ta.selectionEnd;
      if (typeof start === 'number' && typeof end === 'number' && end > start) {
        ta.value = ta.value.slice(0, start) + ta.value.slice(end);
        ta.setSelectionRange(start, start);
      }
    } catch (_) {}
    addChip(text);
    if (typeof autoResizeTextarea === 'function') autoResizeTextarea(ta);
    toast('বড় লেখাটা chip-এ রাখা হলো — chip-এ চাপ দিলে দেখতে/বদলাতে পারবে, পাঠালে পুরোটাই যাবে');
  }

  // Android keyboard (Gboard clipboard) থেকে paste করলে অনেক সময় 'paste'
  // event আসেই না, লেখা সরাসরি input দিয়ে ঢুকে যায়; আবার কোনো browser-এ
  // clipboardData ফাঁকা থাকে। তাই beforeinput + input fallback: একবারে বড়
  // লেখা ঢুকলেই সেটা box থেকে সরিয়ে chip করা হয়।
  var lastValue = '';
  function collapseInserted(ta, inserted, keepValue) {
    ta.value = keepValue;
    try { ta.setSelectionRange(keepValue.length, keepValue.length); } catch (_) {}
    addChip(inserted);
    if (typeof autoResizeTextarea === 'function') autoResizeTextarea(ta);
    toast('বড় লেখাটা chip-এ রাখা হলো — chip-এ চাপ দিলে দেখতে/বদলাতে পারবে, পাঠালে পুরোটাই যাবে');
    lastValue = ta.value;
    persist();
  }
  function onBeforeInput(e) {
    var ta = e.currentTarget;
    if (!ta || ta.readOnly || ta.disabled || e.isComposing) return;
    if (e.inputType !== 'insertFromPaste' && e.inputType !== 'insertFromDrop') return;
    var text = e.data || '';
    if (!text && e.dataTransfer) { try { text = e.dataTransfer.getData('text/plain') || ''; } catch (_) {} }
    if (text && isLargePaste(text)) {
      e.preventDefault();
      collapseInserted(ta, text, ta.value);
    }
    // text না পেলে input fallback ধরবে
  }
  function onInputFallback(e) {
    var ta = e.currentTarget;
    var value = ta.value;
    var prev = lastValue;
    lastValue = value;
    persist();
    // Programmatic draft sets (starter chip, clarify draft restore,
    // retry) dispatch synthetic input events: that text is a draft the
    // app placed, not a user paste — never collapse it into a chip.
    if (e && e.isTrusted === false) return;
    if (!ta || ta.readOnly || ta.disabled || (e && e.isComposing)) return;
    if (e && e.inputType && e.inputType.indexOf('delete') === 0) return;
    if (value.length <= prev.length) return;
    // common prefix/suffix দিয়ে একবারে ঢোকা অংশটা বের করো
    var start = 0;
    while (start < prev.length && start < value.length && prev[start] === value[start]) start++;
    var endPrev = prev.length, endValue = value.length;
    while (endPrev > start && endValue > start && prev[endPrev - 1] === value[endValue - 1]) { endPrev--; endValue--; }
    var inserted = value.slice(start, endValue);
    if (!inserted || !isLargePaste(inserted)) return;
    // শুধু paste/drop-জাতীয় বড় ঢোকাই chip হবে; হাতে লেখা এক অক্ষর করে বাড়ে
    collapseInserted(ta, inserted, value.slice(0, start) + value.slice(endValue));
  }

  function init() {
    var ta = document.getElementById('chat-input-textarea');
    if (ta && !ta.__pasteChipBound) {
      ta.__pasteChipBound = true;
      lastValue = ta.value || '';
      ta.addEventListener('paste', onPaste);
      ta.addEventListener('beforeinput', onBeforeInput);
      ta.addEventListener('input', onInputFallback);
      ta.addEventListener('focus', function () { lastValue = ta.value || ''; });
      ta.addEventListener('keydown', function () { lastValue = ta.value || ''; });
    }
    ensureBar();
    restore();
    if (ta) lastValue = ta.value || '';
    window.addEventListener('beforeunload', persist);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // ---- send flow-এর জন্য API ----
  // Typed লেখা আগে, তারপর chip-গুলো paste-এর ক্রমে। Chip না থাকলে typed লেখা হুবহু ফেরত।
  window.paperlyComposeChatText = function (typedText) {
    var typed = String(typedText == null ? '' : typedText);
    if (holdNextSend || !chips.length) return typed;
    var parts = [];
    if (typed.trim()) parts.push(typed.trim());
    chips.forEach(function (c) { if (c.text.trim()) parts.push(c.text); });
    return parts.join('\n\n');
  };
  // শুধু chip-গুলোর লেখা (typed "copy" + chip = chip-টাই copy হবে)
  window.paperlyPasteChipsText = function () {
    if (holdNextSend) return '';
    return chips.map(function (c) { return c.text; }).filter(function (t) { return t.trim(); }).join('\n\n');
  };
  window.paperlyPasteChipCount = function () { return chips.length; };
  window.paperlyPasteChipTotalChars = function () {
    return chips.reduce(function (sum, c) { return sum + charCount(c.text.trim()); }, 0);
  };
  window.paperlyPasteChipsHeld = function () { return holdNextSend; };
  // Programmatic send (clarify option, suggestion, outline approve, retry):
  // chip এই send-এ যাবে না, মুছবেও না — পরের manual send-এ যাবে।
  window.paperlyHoldPasteChipsForNextSend = function () {
    if (chips.length && !holdNextSend) { holdNextSend = true; render(); }
  };
  // Manual send (পাঠাও বাটন / Enter): chip যাবেই।
  window.paperlyReleasePasteChipHold = function () {
    if (holdNextSend) { holdNextSend = false; render(); }
  };
  // Send সত্যিই এগিয়ে গেলে (input box খালি করার জায়গায়) ডাকো।
  // যা মুছলো তার snapshot ফেরত দেয় (Copy fail হলে ফিরিয়ে আনার জন্য);
  // hold থাকলে কিছু মোছে না, null ফেরত দেয়। Cancel/early-return-এ chip থাকে।
  window.paperlyClearPasteChipsForSend = function () {
    if (holdNextSend) { holdNextSend = false; render(); return null; }
    if (!chips.length) { persist(); return null; }
    var snapshot = chips.map(function (c) { return c.text; });
    epoch++;
    chips = [];
    render();
    return snapshot;
  };
  window.paperlyRestorePasteChips = function (texts) {
    if (!Array.isArray(texts) || !texts.length) return;
    var restored = texts.filter(function (t) { return typeof t === 'string' && t.trim(); })
      .map(function (t) { return { id: nextId++, text: t }; });
    chips = restored.concat(chips);
    render();
  };
  // নতুন chat / reset: সব chip মুছে ফেলো
  window.paperlyClearAllPasteChips = function () {
    epoch++;
    chips = [];
    holdNextSend = false;
    closeEditor();
    render();
    try { localStorage.removeItem(STORE_KEY); } catch (_) {}
  };

  // Test / debug-এর জন্য
  window.PaperlyPasteChips = {
    isLargePaste: isLargePaste,
    charCount: charCount,
    lineCount: lineCount,
    addChip: addChip,
    removeChip: removeChip,
    openEditor: openEditor,
    _chips: function () { return chips.slice(); }
  };
})();
