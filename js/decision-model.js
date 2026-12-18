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
  // Local heuristics run FIRST and are authoritative for clear cases, so a
  // plain "স্লাইড বানাও" / "pptx baniye daw" can never fall through to chat
  // (where the model once wrongly claimed Paperly cannot make PowerPoint
  // files — it can: slide decks download as .pptx/.pdf from the Slide tab).
  var _slideNoun = /(slides?|স্লাইড|presentations?|প্রেজেন্টেশন|প্রেসেন্টেশন|pptx|\bppt\b|power\s?point|পাওয়ার\s?পয়েন্ট|পাওয়ার\s?পয়েন্ট|\bdeck\b)/;
  var _pdfNoun = /(pdf|পিডিএফ|notes?|নোট|assignment|lab report|documents?|ডকুমেন্ট|word|ওয়ার্ড|docx)/;
  var _createVerb = /(banaw|banao|baniye|banaiya|banate|banano|\bbana\b|\bbanai\b|toiri|tayri|\btori\b|make|create|generate|prepare|build|design|বানাও|বানিয়ে|বানাতে|বানানো|বানান|তৈরি|likho|likhe|লেখো|লিখে|kore\s*(daw|dao|de|den)|করে\s*(দাও|দিন|দে)|daw|dao|দাও|দিন|চাই|\bchai\b|lagbe|লাগবে|dorkar|দরকার|\bkoro\b|করো)/;
  var _strongCreate = /(banaw|banao|baniye|banaiya|banate|toiri|tayri|make|create|generate|prepare|build|বানাও|বানিয়ে|বানাতে|তৈরি)/;
  var _editWords = /(edit|পরিবর্তন|বদলাও|বদলে|ঠিক কর|সংশোধন|change|fix)/;
  // Pure information / capability questions ABOUT slides stay chat:
  // "স্লাইডে কি আছে?", "স্লাইড কাকে বলে?", "তুমি কি pptx বানাতে পারো?" (no topic).
  var _infoQuestion = /(কি আছে|কী আছে|কি কি আছে|কী কী আছে|কাকে বলে|কীভাবে কাজ|কিভাবে কাজ|কয়টা|কয়টি|how (does|do|to)|what (is|are)|ki ache|ki ki ache|kake bole)/;
  var _capability = /(পারো|পারবে|পারবেন|পারবা|\bparo\b|\bparbe\b|\bparba\b|can you|could you|are you able)/;

  // Which format the user explicitly named, if any ('slides'|'pdf'|null).
  // app.js uses this so an explicit format beats the manual PDF/Slide
  // toggle, while a generic "বানাও" respects the toggle the user chose.
  window.paperlyExplicitFormat = function (text) {
    var t = String(text || '').toLowerCase();
    if (_slideNoun.test(t)) return 'slides';
    if (_pdfNoun.test(t)) return 'pdf';
    return null;
  };

  // Deterministic local routing; null = let Decision 2 decide.
  // This is ALSO the non-Gemini fallback: clear creation / edit / add /
  // negation / information requests must route correctly with no Gemini
  // key at all, never silently fall into chat.
  var _negation = /(বানিও\s*না|বানাতে\s*হবে\s*না|বানানোর\s*দরকার\s*নেই|তৈরি\s*করো\s*না|তৈরি\s*করতে\s*হবে\s*না|করো\s*না|লিখো\s*না|শুধু\s*(বোঝাও|বুঝিয়ে|বলো|জানাও)|just\s+(explain|tell)|only\s+(explain|tell)|don'?t\s+(make|create|generate|write)|do\s+not\s+(make|create|generate|write)|no\s+need\s+to\s+(make|create)|not\s+a\s+(pdf|slide|document|note))/;
  var _explain = /(বুঝিয়ে\s*দাও|বোঝাও|ব্যাখ্যা\s*করো|explain|what\s+(is|are|does)|how\s+(does|do|is)|why\s+(is|does)|কীভাবে|কিভাবে|কেন\s|কাকে\s*বলে|মানে\s*কী|অর্থ\s*কী)/;
  var _existingRef = /(পেজ|পৃষ্ঠা|page|স্লাইড|slide|ডকুমেন্ট|document|নোটটা|নোটে|এটা|এইটা|এই\s|আগেরটা|আগের\s|শেষের|শেষে|শুরুতে|existing|current|this\s+(page|slide|document|note))/;
  var _addWords = /(যোগ\s*করো|যোগ\s*করে|জুড়ে\s*দাও|আরো\s*[^।]{0,30}(দাও|যোগ)|\badd\b|append|insert)/;
  var _editVerb = /(edit|পরিবর্তন|বদলাও|বদলে\s*দাও|ঠিক\s*কর|সংশোধন|change|fix|ছোট\s*করো|বড়\s*করো|shorten|translate|অনুবাদ\s*করো|মুছে\s*দাও|remove|delete|সরিয়ে\s*দাও)/;
  window.paperlyLocalIntent = function (text) {
    var t = String(text || '').toLowerCase().trim();
    if (!t) return null;
    var slide = _slideNoun.test(t), verb = _createVerb.test(t);
    // Negation wins over every creation noun: "স্লাইড বানিও না, শুধু বোঝাও"
    // is a chat explanation, unless a "but make X instead" follows.
    if (_negation.test(t) && !/(কিন্তু|বরং|but|instead)[^।]{0,40}(বানাও|বানিয়ে|তৈরি|make|create|generate)/.test(t)) return 'chat';
    var examLike = /(mcq|question paper|প্রশ্নপত্র|পরীক্ষার প্রশ্ন|exam paper|prosno\w*\s*potro|proshno\w*\s*potro|porikkhar\s+prosno|\bomr\b|ওএমআর|ওমআর|সৃজনশীল\s*প্রশ্ন)/.test(t);
    // Information questions stay chat even when they name a format/exam:
    // "MCQ কী?", "স্লাইডে কি আছে?", "প্রশ্নপত্রে কয়টা প্রশ্ন থাকে?"
    if ((_infoQuestion.test(t) || _explain.test(t) || /(?:^|\s)(কী|কি)\s*[?？]?\s*$/.test(t)) && !_strongCreate.test(t)) return 'chat';
    if (/[?？]\s*$/.test(t) && _capability.test(t) && !verb) return 'chat';
    // Add / edit of EXISTING content (before creation nouns, so
    // "স্লাইডে আরো একটা পয়েন্ট যোগ করো" is add, not a new deck).
    if (_addWords.test(t) && (_existingRef.test(t) || /(আরো|আরও|more|another|নতুন\s*(পেজ|সেকশন|অংশ))/.test(t))) return 'add';
    if (_editVerb.test(t) && _existingRef.test(t) && !_strongCreate.test(t)) return 'edit';
    if (slide) {
      if (_editWords.test(t) && !_strongCreate.test(t)) return 'edit';
      if (verb) {
        // Capability question with no topic ("তুমি কি pptx বানাতে পারো?")
        // is a chat question; with a topic ("probability নিয়ে pptx বানাতে
        // পারবে?") it is a creation request. A trailing "?" alone must
        // never block creation ("স্লাইড বানিয়ে দাও তো?").
        if (_capability.test(t)) {
          var rest = t.replace(_slideNoun, ' ').replace(_createVerb, ' ')
            .replace(/(তুমি|তোমার|কি|কী|একটা|একটি|আমাকে|আমার|জন্য|নিয়ে|উপর|সম্পর্কে|please|plz|tumi|ki|ekta|ekti|amake|amar|jonno|niye|upor|file|ফাইল|\?|।|\.|,|!)/g, ' ')
            .replace(_capability, ' ').trim();
          if (rest.length < 3) return 'chat';
        }
        return 'create_slides';
      }
      if (/(একটা|একটি|ekta|ekti|আমার জন্য|amar jonno|for me)/.test(t)) return 'create_slides';
      if (_infoQuestion.test(t) || /\?/.test(t)) return 'chat';
      return null;
    }
    if (examLike && !_infoQuestion.test(t)) return 'exam';
    if (_pdfNoun.test(t) && verb && !_infoQuestion.test(t)) {
      if (_capability.test(t) && t.replace(_pdfNoun, ' ').replace(_createVerb, ' ').replace(_capability, ' ')
          .replace(/(তুমি|কি|কী|একটা|একটি|আমাকে|please|tumi|ki|ekta|amake|\?|।|\.|,|!)/g, ' ').trim().length < 3) return 'chat';
      return 'create_pdf';
    }
    if (/(একটা|একটি|ekta|ekti)\s*(pdf|পিডিএফ|নোট|note)/.test(t)) return 'create_pdf';
    // Generic creation with a topic but no format noun ("Probability নিয়ে
    // বানাও", "make something on photosynthesis"): create (the app maps
    // this to the manual PDF/Slide toggle), never chat.
    if (_strongCreate.test(t) && t.replace(_createVerb, ' ').replace(/[\s।.,!?]+/g, ' ').trim().length >= 3) return 'create_pdf';
    if (_explain.test(t) || /[?？]\s*$/.test(t)) return 'chat';
    return null;
  };

  window.paperlyDecideIntent = async function (text) {
    var local = window.paperlyLocalIntent(text);
    if (local) return local;
    var cfg = Date.now()<_failUntil?null:decisionConfig();
    if (!cfg || typeof callAIAPIRaw !== 'function' || !String(text || '').trim()) return null;
    try {
      var messages = [
        { role: 'system', content:
          'You route requests in Paperly, an app that CAN directly create PDF notes/documents, Word (.docx) files, slide decks/presentations downloadable as PowerPoint (.pptx) and PDF, and exam/question papers. ' +
          'Decide what the user wants. Reply ONLY as JSON: {"intent":"create_pdf|create_slides|exam|edit|chat","confidence":0.0-1.0}. ' +
          'create_pdf = make a note/document/PDF/Word file/assignment/lab report. ' +
          'create_slides = make slides/a presentation/a PowerPoint/PPTX/deck, in Bangla, English or Roman Bangla (e.g. "স্লাইড বানাও", "pptx তৈরি করো", "presentation baniye daw", "slide banaw", "probability নিয়ে pptx বানাতে পারবে?"). ' +
          'A creation request ending in "?" is still create_slides/create_pdf, never chat. ' +
          'exam = question paper/MCQ/OMR. edit = change/fix the existing document or deck. add = add/append new material to the existing document or deck. Negation (e.g. \"স্লাইড বানিও না, শুধু বোঝাও\", \"do not make a PDF, just explain\") is always chat. ' +
          'chat = a question ABOUT something (e.g. "স্লাইডে কি আছে?", "স্লাইড কাকে বলে?"), a capability question with no topic (e.g. "তুমি কি pptx বানাতে পারো?"), explanation, or conversation with nothing to make.' },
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
      if(json&&typeof json.confidence==='number'&&json.confidence<0.45) return null; return ['create_pdf','create_slides','exam','edit','add','chat'].includes(intent)?intent:null;
    } catch (e) {
      _failUntil=Date.now()+120000; console.warn('[Decision2] intent failed:', e && e.message);
      return null;
    }
  };
})();
