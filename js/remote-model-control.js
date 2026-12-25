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
    // Same shape recognition as ai-models.js, strong signals only:
    // apiType 'gemini', generativelanguage host on ANY path (incl.
    // the /openai/ compatible endpoint, saved as auto/openai), or
    // already _remoteControlled. A bare gemini-* modelId on a
    // third-party gateway is NOT rewritten here.
    if (typeof geminiModelShape === 'function') return geminiModelShape(m) >= 2;
    if (m.apiType === 'gemini' || m._remoteControlled) return true;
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
    var fallbacks = (remote && remote.gemini && Array.isArray(remote.gemini.fallbackModels))
      ? remote.gemini.fallbackModels.map(function(x){return String(x||'').trim();}).filter(Boolean) : [];
    var changed = false, geminiIdx = 0;
    AI_MODELS_STATE.models.forEach(function (m) {
      if (!isGeminiModel(m)) return;
      // First Gemini = controlled model; later ones = fallbackModels in
      // order, so failover diversity survives remote control.
      var myTarget = target ? (geminiIdx===0 ? target : (fallbacks[geminiIdx-1] || target)) : '';
      geminiIdx++;
      var targetForThis = myTarget;
      if (target) {
        if (m._remoteControlled !== targetForThis || m.modelId !== targetForThis) {
          if (m._userModelId === undefined) m._userModelId = m.modelId || '';
          m.modelId = targetForThis;
          m._remoteControlled = targetForThis;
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

  var _cardSignature = '';
  function cardSignature() {
    var models = (typeof AI_MODELS_STATE !== 'undefined' && AI_MODELS_STATE.models) || [];
    // Status + keyed-ness (booleans only, never key material) so the
    // card/list refresh when a সমস্যা entry becomes ঠিক আছে or a
    // keyguard session key appears.
    var shape = models.map(function (m) {
      var keyed = typeof effectiveAIModelKey === 'function'
        ? !!effectiveAIModelKey(m) : !!String((m && m.apiKey) || '').trim();
      return [m && m.id, m && m.modelId, m && m.status, keyed ? 1 : 0,
              m && m._remoteControlled ? 1 : 0].join(':');
    }).join(',');
    return [enabled(), controlledModelId(), geminiCount(), models.length,
      (typeof AI_MODELS_STATE !== 'undefined' && AI_MODELS_STATE.activeModelId) || '',
      shape].join('|');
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
    renderSimpleKeyCard(list);
    _cardSignature = cardSignature();
    var on = enabled() && !!controlledModelId();
    var n = geminiCount();
    var fallbacks = (remote && remote.gemini && Array.isArray(remote.gemini.fallbackModels))
      ? remote.gemini.fallbackModels.map(function (x) { return String(x || '').trim(); }).filter(Boolean) : [];
    card.innerHTML =
      '<div style="font-weight:800;font-size:.98rem;margin-bottom:4px">Paperly model ঠিক করে দেয়</div>' +
      '<div style="font-size:.86rem;line-height:1.55;opacity:.85">' +
      (on
        ? 'Gemini-র প্রধান model এখন Paperly থেকে ঠিক করা: <b>' + controlledModelId() + '</b>' +
          (fallbacks.length ? '<br>ওটা কাজ না করলে fallback হিসেবে <b>' + fallbacks.join('</b>, <b>') + '</b> চেষ্টা হবে।' : '') +
          (n > 1
            ? '<br>তোমার ' + n + 'টা Gemini entry-র সবগুলোতেই এখন এগুলোর একটাই চলছে, তাই তালিকায় একই model-এর entry গুলো একটা card-এই দেখানো হচ্ছে (card-এর নিচে কয়টা entry আড়ালে আছে লেখা থাকবে) — তোমার entry গুলো মোছা হয়নি, “সরাও” চাপ দিলে সবগুলোই দেখবে।'
            : n === 1 ? '' : '<br>Gemini model যোগ করলেই এটা চালু হবে।') +
          '<br>তোমার API key তোমার device-এই থাকে — Paperly শুধু model-টা ঠিক করে দেয়, যাতে সবসময় সবচেয়ে ভালো/সাশ্রয়ী model চলে।'
        : 'তুমি নিজের পছন্দের model ব্যবহার করছো। চাইলে Paperly-র সুপারিশ করা model-এ ফিরতে পারো।') +
      '</div>' +
      '<button type="button" class="topbar-btn" style="margin-top:10px" onclick="paperlyToggleModelControl()">' +
      (on ? 'নিজে বেছে নাও — নিজের model ব্যবহার করবো' : 'Paperly-র model ব্যবহার করো') +
      '</button>';
  }

  // ===== Simple API key setup: one box, everything else automatic =====
  function renderSimpleKeyCard(list) {
    var card = document.getElementById('paperly-simple-key-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'paperly-simple-key-card';
      card.style.cssText = 'border:1.5px solid var(--glass-border,rgba(0,0,0,.12));border-radius:14px;padding:14px 16px;margin:0 0 14px';
      var ctl = document.getElementById('paperly-model-control-card');
      list.parentNode.insertBefore(card, ctl || list);
    }
    // Usable = the same resolution decision routing uses: any keyed
    // Gemini-shaped entry (incl. auto/openai type, /openai/ path,
    // keyguard session key), not only strong-shape entries.
    var has = (typeof findGeminiModelConfig === 'function' && !!findGeminiModelConfig()) ||
      geminiCount() > 0;
    var _prevInput = document.getElementById('paperly-simple-key-input');
    var _prevVal = _prevInput ? _prevInput.value : '';
    var _prevStatus = document.getElementById('paperly-simple-key-status');
    var _prevStatusHtml = _prevStatus ? _prevStatus.innerHTML : '';
    card.innerHTML =
      '<div style="font-weight:800;font-size:.98rem;margin-bottom:4px">' +
      (has ? 'Gemini API key' : 'শুরু করতে শুধু API key বসাও') + '</div>' +
      '<div style="font-size:.86rem;line-height:1.55;opacity:.85">' +
      (has ? 'Key বদলাতে চাইলে নতুন key বসিয়ে Save করো।'
           : '১. <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener"><b>এখানে চাপ দাও</b></a> → Google account দিয়ে লগইন করো<br>' +
             '২. <b>Create API key</b> বাটনে চাপ দাও → key-টা copy করো<br>' +
             '৩. এই page-এ ফিরে এসে নিচে paste করে <b>Save করো</b> চাপ দাও<br>' +
             '<span style="opacity:.75">একবারই করতে হবে। key শুধু তোমার ফোনেই থাকবে।</span>') +
      '</div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' +
      '<input id="paperly-simple-key-input" type="password" placeholder="তোমার Gemini API key" autocomplete="off" ' +
      'style="flex:1;min-width:200px;padding:10px 12px;border:1.5px solid var(--glass-border,rgba(0,0,0,.15));border-radius:10px;background:var(--bg-color,transparent);color:var(--text-primary);font-size:.9rem">' +
      '<button type="button" class="topbar-btn btn-primary" onclick="paperlySaveSimpleKey(this)">Save করো</button></div>' +
      '<div id="paperly-simple-key-status" style="font-size:.84rem;margin-top:8px"></div>' +
      '<button type="button" class="topbar-btn" style="margin-top:10px" onclick="paperlyShowKeyGuide()">ছবি দেখে শেখো</button>';
    var _newInput = document.getElementById('paperly-simple-key-input');
    if (_newInput && _prevVal) _newInput.value = _prevVal;
    var _newStatus = document.getElementById('paperly-simple-key-status');
    if (_newStatus && _prevStatusHtml) _newStatus.innerHTML = _prevStatusHtml;
  }

  window.paperlySaveSimpleKey = async function (btn) {
    var input = document.getElementById('paperly-simple-key-input');
    var status = document.getElementById('paperly-simple-key-status');
    var key = input ? input.value.trim() : '';
    if (!key) { if (status) status.textContent = 'আগে key-টা বসাও।'; return; }
    if (btn) btn.disabled = true;
    if (status) status.textContent = 'যাচাই করছি…';
    var form = {
      name: 'Gemini (Paperly)',
      apiUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: key,
      modelId: controlledModelId() || 'gemini-3.5-flash-lite',
      apiType: 'gemini', authType: 'auto',
      supportsJson: true, supportsVision: true, enableGoogleSearch: false,
      extraHeaders: '', extraBody: ''
    };
    var ok = true, message = '';
    if (typeof testAIModelConnection === 'function') {
      try { var r = await testAIModelConnection(form); ok = !!(r && r.ok); message = (r && r.message) || ''; }
      catch (e) { ok = false; message = e && e.message || ''; }
    }
    if (btn) btn.disabled = false;
    if (!ok) {
      if (status) status.innerHTML = 'Key-টা কাজ করলো না। ঠিকমতো copy হয়েছে কিনা দেখো।' +
        (message ? '<br><span style="opacity:.7">' + message.replace(/</g, '&lt;') + '</span>' : '');
      return;
    }
    // Replace any existing Paperly-managed Gemini entry, keep others.
    AI_MODELS_STATE.models = (AI_MODELS_STATE.models || []).filter(function (m) {
      return !(isGeminiModel(m) && m.name === 'Gemini (Paperly)');
    });
    var model = Object.assign({ id: generateModelId(), status: 'ok', statusMessage: message, lastTestedAt: Date.now() }, form);
    AI_MODELS_STATE.models.unshift(model);
    AI_MODELS_STATE.activeModelId = model.id;
    saveAIModelsState();
    if (input) input.value = '';
    if (status) status.textContent = 'হয়ে গেছে! এখন নোট/স্লাইড বানাতে পারো।';
    if (typeof renderAIModelSelectBar === 'function') renderAIModelSelectBar();
    if (typeof renderAIModelsListInModal === 'function') renderAIModelsListInModal();
    apply();
  };

  window.paperlyToggleModelControl = function () {
    try { localStorage.setItem(OPT_OUT_KEY, enabled() ? 'off' : 'on'); } catch (_) {}
    apply();
    if (typeof displayToastNotification === 'function') {
      displayToastNotification(enabled() ? 'Paperly-র model চালু হয়েছে' : 'এখন নিজের model ব্যবহার হচ্ছে');
    }
  };
  window.paperlyRemoteModelControl = { apply: apply, refresh: loadRemote, isGeminiModel: isGeminiModel, renderCard: renderCard };
  // Models may load AFTER the card first renders (cloud restore, import):
  // ai-models.js calls this after load/render so the simple-key card
  // never stays stuck on the pre-load "no key" state.
  window.paperlyRenderModelCards = function () {
    if (document.getElementById('ai-models-list')) renderCard();
  };

  function boot() {
    loadRemote();
    // Settings list is rendered on demand; keep the card present there.
    var obs = new MutationObserver(function () {
      if (!document.getElementById('ai-models-list')) return;
      if (!document.getElementById('paperly-model-control-card') || cardSignature() !== _cardSignature) renderCard();
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setInterval(loadRemote, 10 * 60 * 1000); // pick up admin model changes
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();


// ===== API key picture guide (mobile/desktop images) =====
window.paperlyShowKeyGuide = function () {
  if (!window.PAPERLY_GUIDE_IMAGES) {
    var sc = document.createElement('script');
    sc.src = 'js/guide-images.js';
    sc.onload = function () { window.paperlyShowKeyGuide(); };
    document.head.appendChild(sc);
    return;
  }
  var i = 0, total = 4;
  var old = document.getElementById('paperly-key-guide');
  if (old) old.remove();
  var wrap = document.createElement('div');
  wrap.id = 'paperly-key-guide';
  wrap.style.cssText = 'position:fixed;inset:0;z-index:200001;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px';
  var BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  function bnNum(x) { return String(x).replace(/[0-9]/g, function (d) { return BN_DIGITS[+d]; }); }
  function render() {
    var n = i + 1;
    wrap.innerHTML =
      '<div style="background:var(--glass-bg-strong,#fff);color:var(--text-primary,#111);border-radius:20px;padding:16px;max-width:880px;width:100%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.35)">' +
      '<img src="' + window.PAPERLY_GUIDE_IMAGES[(window.innerWidth >= 760 ? 'desktop-' : 'mobile-') + n] +
      '" alt="API key ধাপ ' + bnNum(n) + '" style="max-width:100%;max-height:68dvh;border-radius:14px">' +
      '<div style="margin:12px 0 4px;font-weight:700">ধাপ ' + bnNum(n) + ' / ' + bnNum(total) + '</div>' +
      '<div style="display:flex;gap:8px;justify-content:center;margin-top:10px;flex-wrap:wrap">' +
      (i > 0 ? '<button type="button" class="topbar-btn" id="pkg-prev">← আগের</button>' : '') +
      '<button type="button" class="topbar-btn" id="pkg-close">বন্ধ করো</button>' +
      '<button type="button" class="topbar-btn btn-primary" id="pkg-next">' +
      (i === total - 1 ? 'বুঝেছি' : 'পরের ধাপ →') + '</button></div></div>';
    var prev = wrap.querySelector('#pkg-prev');
    if (prev) prev.onclick = function () { i--; render(); };
    wrap.querySelector('#pkg-close').onclick = function () { wrap.remove(); };
    wrap.querySelector('#pkg-next').onclick = function () {
      if (i === total - 1) wrap.remove(); else { i++; render(); }
    };
  }
  wrap.addEventListener('click', function (e) { if (e.target === wrap) wrap.remove(); });
  document.body.appendChild(wrap);
  if (window.paperlyPushEsc) wrap._popEsc = window.paperlyPushEsc(function () { if (wrap._popEsc) wrap._popEsc(); wrap.remove(); });
  render();
};
