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
  var DEFAULT_DECISION_MODEL = 'gemini-decision-2'; var _failUntil=0;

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
    var cfg = Date.now()<_failUntil?null:decisionConfig();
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
        _failUntil=Date.now()+120000; console.warn('[Decision2] falling back:', e && e.message);
      }
    }
    return callAIAPI(messages, opts);
  };

  // Intent routing: user typed without choosing an @ command.
  // Returns 'create_pdf' | 'create_slides' | 'exam' | 'edit' | 'chat' | null
  window.paperlyDecideIntent = async function (text) {
    var t=String(text||'').toLowerCase();
    var _verb=/(banaw|banao|baniye|banaiya|banate|make|create|generate|prepare|বানাও|বানিয়ে|বানাতে|বানান|তৈরি|likho|likhe|লেখো|লিখে|kore\s*daw|kore\s*dao|করে দাও|করে দিন|daw|dao|দাও|দিন|চাই|chai|lagbe|লাগবে)/;
    var _question=/(\?|কাকে বলে|কি আছে|কী আছে|কিভাবে|কীভাবে|শিখতে|shikhte|edit koro|edit karo|পরিবর্তন|বদলাও)/;
    if(/(slide|স্লাইড|presentation|প্রেজেন্টেশন)/.test(t) && _verb.test(t) && !_question.test(t)) return 'create_slides';
    if(/(mcq|question paper|প্রশ্নপত্র|পরীক্ষার প্রশ্ন|exam paper|prosno\w*\s*potro|proshno\w*\s*potro|porikkhar\s+prosno|\bomr\b|ওএমআর|ওমআর)/.test(t) && !_question.test(t)) return 'exam';
    if(/(note|নোট|pdf|পিডিএফ|assignment|lab report|document|ডকুমেন্ট|file|ফাইল)/.test(t) && _verb.test(t) && !_question.test(t)) return 'create_pdf';
    if(/(একটা|একটি|ekta|ekti)\s*(pdf|পিডিএফ|নোট|note|স্লাইড|slide)/.test(t)) return /স্লাইড|slide/.test(t)?'create_slides':'create_pdf';
    var cfg = Date.now()<_failUntil?null:decisionConfig();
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
      if(json&&typeof json.confidence==='number'&&json.confidence<0.45) return null; return ['create_pdf','create_slides','exam','edit','chat'].includes(intent)?intent:null;
    } catch (e) {
      _failUntil=Date.now()+120000; console.warn('[Decision2] intent failed:', e && e.message);
      return null;
    }
  };
})();
