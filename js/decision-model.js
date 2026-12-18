// ========================================================================
// GEMINI DECISION 2 — the decision layer for the whole app.
// Every "decide, don't write" call (clarify-vs-proceed gates, intent
// routing when no @ command is chosen) goes through
// gemini-decision-2 using the USER's own Gemini API key, exactly like
// remote model control: the key never leaves the device, only the
// model name is set by Paperly (remote-models.json > decision.model).
// If Decision 2 is unavailable (no Gemini model, opted out, error,
// timeout), callers fall back to the normal model / old behaviour.
// ========================================================================
(function () {
  var DEFAULT_DECISION_MODEL = 'gemini-decision-2';

  function optedOut() {
    try { return localStorage.getItem('paperly_model_control') === 'off'; } catch (_) { return false; }
  }
  function decisionModelId() {
    try {
      var cached = JSON.parse(localStorage.getItem('paperly_remote_models_cache_v1') || 'null');
      var m = cached && cached.decision && cached.decision.enabled !== false
        ? String(cached.decision.model || '').trim() : '';
      if (m) return m;
      if (cached && cached.decision && cached.decision.enabled === false) return '';
    } catch (_) {}
    return DEFAULT_DECISION_MODEL;
  }
  function decisionConfig() {
    if (optedOut()) return null;
    var model = decisionModelId();
    if (!model) return null;
    var base = typeof findGeminiModelConfig === 'function' ? findGeminiModelConfig() : null;
    if (!base || !base.apiKey) return null;
    var cfg = Object.assign({}, base, { modelId: model, name: 'Gemini Decision 2' });
    if (typeof normalizeAIModelApiUrl === 'function' && cfg.apiUrl) {
      var f = normalizeAIModelApiUrl(cfg.apiUrl, cfg.apiType, cfg.modelId);
      if (f && f.changed) cfg.apiUrl = f.url;
    }
    return cfg;
  }

  // Drop-in replacement for callAIAPI on decision-only calls.
  // Tries Decision 2 first; on any failure, the normal callAIAPI path.
  window.paperlyDecisionCall = async function (messages, opts) {
    opts = opts || {};
    var cfg = decisionConfig();
    if (cfg && typeof callAIAPIRaw === 'function') {
      try {
        var timeout = new Promise(function (_, reject) {
          setTimeout(function () { reject(new Error('decision timeout')); }, 20000);
        });
        var result = await Promise.race([
          callAIAPIRaw(messages, Object.assign({}, opts, {
            modelConfig: cfg, temperature: 0, fast: true, bypassThinkingCooldown: true
          })),
          timeout
        ]);
        if (result && result.content) return result;
      } catch (e) {
        console.warn('[Decision2] falling back to normal model:', e && e.message);
      }
    }
    return callAIAPI(messages, opts);
  };

  // Intent routing: user typed without choosing an @ command.
  // Returns 'create_pdf' | 'create_slides' | 'exam' | 'edit' | 'chat' | null
  window.paperlyDecideIntent = async function (text) {
    var cfg = decisionConfig();
    if (!cfg || typeof callAIAPIRaw !== 'function' || !String(text || '').trim()) return null;
    try {
      var messages = [
        { role: 'system', content:
          'You route requests in Paperly, an app that makes notes/PDFs, slide decks and exam papers. ' +
          'Decide what the user wants. Reply ONLY as JSON: {"intent":"create_pdf|create_slides|exam|edit|chat","confidence":0.0-1.0}. ' +
          'create_pdf = make a note/document/PDF/assignment/lab report. create_slides = presentation/slides. ' +
          'exam = question paper/MCQ/OMR. edit = change/fix/add to the existing document. ' +
          'chat = question, explanation, or conversation with no document to make.' },
        { role: 'user', content: String(text).slice(0, 600) }
      ];
      var timeout = new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error('decision timeout')); }, 12000);
      });
      var result = await Promise.race([
        callAIAPIRaw(messages, { modelConfig: cfg, forceJson: true, temperature: 0, fast: true, bypassThinkingCooldown: true }),
        timeout
      ]);
      var json = null;
      try { json = JSON.parse(String(result.content || '').replace(/```json|```/g, '').trim()); } catch (_) {}
      var intent = json && json.intent;
      return ['create_pdf', 'create_slides', 'exam', 'edit', 'chat'].includes(intent) ? intent : null;
    } catch (e) {
      console.warn('[Decision2] intent routing failed:', e && e.message);
      return null;
    }
  };
})();
