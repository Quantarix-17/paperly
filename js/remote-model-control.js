// ========================================================================
// REMOTE MODEL CONTROL
// Paperly admin controls WHICH Gemini model users run, via
// remote-models.json served next to the app. The user's API key is
// never read, sent, or changed by this file — only modelId is set,
// and only for models whose base URL is Gemini
// (generativelanguage.googleapis.com) or whose apiType is 'gemini'.
// Users can opt out any time: Settings > AI Models > Customize.
// ========================================================================
(function () {
  var OPT_OUT_KEY = 'paperly_model_control';        // 'off' = user customizes
  var CACHE_KEY = 'paperly_remote_models_cache_v1';
  var remote = null;

  function enabled() {
    try { return localStorage.getItem(OPT_OUT_KEY) !== 'off'; } catch (_) { return true; }
  }
  function isGeminiModel(m) {
    if (!m) return false;
    if (m.apiType === 'gemini') return true;
    try {
      var u = new URL(typeof completeAIBareUrl === 'function' ? completeAIBareUrl(m.apiUrl || '') : (m.apiUrl || ''));
      return /(^|\.)generativelanguage\.googleapis\.com$/i.test(u.hostname);
    } catch (_) { return false; }
  }
  function controlledModelId() {
    return remote && remote.gemini && remote.gemini.enabled !== false
      ? String(remote.gemini.model || '').trim() : '';
  }

  function apply() {
    if (typeof AI_MODELS_STATE === 'undefined' || !Array.isArray(AI_MODELS_STATE.models)) return;
    var target = enabled() ? controlledModelId() : '';
    var changed = false;
    AI_MODELS_STATE.models.forEach(function (m) {
      if (!isGeminiModel(m)) return;
      if (target) {
        if (m._remoteControlled !== target) {
          if (m._userModelId === undefined) m._userModelId = m.modelId || '';
          m.modelId = target;
          m._remoteControlled = target;
          if (typeof normalizeAIModelApiUrl === 'function' && m.apiUrl) {
            var f = normalizeAIModelApiUrl(m.apiUrl, m.apiType, m.modelId);
            if (f && f.changed) m.apiUrl = f.url;
          }
          changed = true;
        }
      } else if (m._remoteControlled) {
        m.modelId = m._userModelId || m.modelId;
        delete m._remoteControlled;
        delete m._userModelId;
        if (typeof normalizeAIModelApiUrl === 'function' && m.apiUrl) {
          var g = normalizeAIModelApiUrl(m.apiUrl, m.apiType, m.modelId);
          if (g && g.changed) m.apiUrl = g.url;
        }
        changed = true;
      }
    });
    if (changed) {
      if (typeof saveAIModelsState === 'function') saveAIModelsState();
      if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
      if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
    }
    renderCard();
  }

  function loadRemote() {
    try {
      var cached = localStorage.getItem(CACHE_KEY);
      if (cached) { remote = JSON.parse(cached); apply(); }
    } catch (_) {}
    fetch('remote-models.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) return;
        remote = data;
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch (_) {}
        apply();
      })
      .catch(function () { /* offline: cached config (if any) stays in effect */ });
  }

  function geminiCount() {
    if (typeof AI_MODELS_STATE === 'undefined') return 0;
    return (AI_MODELS_STATE.models || []).filter(isGeminiModel).length;
  }

  function renderCard() {
    var list = document.getElementById('ai-models-list');
    if (!list || !list.parentNode) return;
    var card = document.getElementById('paperly-model-control-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'paperly-model-control-card';
      card.style.cssText = 'border:1.5px solid var(--glass-border,rgba(0,0,0,.12));border-radius:14px;padding:14px 16px;margin:0 0 14px;background:rgba(79,125,243,.06)';
      list.parentNode.insertBefore(card, list);
    }
    var on = enabled() && !!controlledModelId();
    var n = geminiCount();
    card.innerHTML =
      '<div style="font-weight:800;font-size:.98rem;margin-bottom:4px">🎛️ Paperly Model Control</div>' +
      '<div style="font-size:.86rem;line-height:1.55;opacity:.85">' +
      (on
        ? 'Gemini model এখন Paperly থেকে ঠিক করা: <b>' + controlledModelId() + '</b>' +
          (n ? ' (' + n + 'টা Gemini model-এ চালু)' : ' (Gemini model যোগ করলেই চালু হবে)') +
          '<br>তোমার API key তোমার device-এই থাকে — Paperly শুধু model-টা ঠিক করে দেয়, যাতে সবসময় সবচেয়ে ভালো/সাশ্রয়ী model চলে।'
        : 'তুমি নিজের পছন্দের model ব্যবহার করছো। চাইলে Paperly-র recommended model-এ ফিরতে পারো।') +
      '</div>' +
      '<button type="button" class="topbar-btn" style="margin-top:10px" onclick="paperlyToggleModelControl()">' +
      (on ? '✏️ Customize — নিজের model ব্যবহার করবো' : '🎛️ Paperly model ব্যবহার করো') +
      '</button>';
  }

  window.paperlyToggleModelControl = function () {
    try { localStorage.setItem(OPT_OUT_KEY, enabled() ? 'off' : 'on'); } catch (_) {}
    apply();
    if (typeof displayToastNotification === 'function') {
      displayToastNotification(enabled() ? 'Paperly model control চালু' : 'নিজের model ব্যবহার হচ্ছে');
    }
  };
  window.paperlyRemoteModelControl = { apply: apply, refresh: loadRemote, isGeminiModel: isGeminiModel };

  function boot() {
    loadRemote();
    // Settings list is rendered on demand; keep the card present there.
    var obs = new MutationObserver(function () {
      if (document.getElementById('ai-models-list') && !document.getElementById('paperly-model-control-card')) renderCard();
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setInterval(loadRemote, 10 * 60 * 1000); // pick up admin model changes
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
