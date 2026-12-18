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
  // Greeting / small talk is ALWAYS chat — even when the PDF/Slide toggle
  // is selected. The toggle only chooses the FORMAT of a creation request;
  // it never turns conversation into creation. ("হাই কেমন আছো" with the
  // Slide toggle on once produced a slide clarify question.)
  // Detection: strip every known greeting/small-talk phrase and filler
  // word; if nothing meaningful remains, it is small talk. A real request
  // riding along ("হাই, probability নিয়ে স্লাইড বানাও") leaves a remainder
  // and routes normally.
  var _smallTalkPhrase = /(আসসালামু\s*আলাইকুম|ওয়ালাইকুম\s*আসসালাম|আলাইকুম\s*আসসালাম|assalamu\s*alaikum|walaikum\s*assalam|শুভ\s*(সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত্রি|রাত|জন্মদিন)|good\s*(morning|afternoon|evening|night)|কেমন\s*(আছো|আছেন|আছিস|আছ|চলছে|আছো\s*তো)|kemon\s*(acho|achen|achis|achho)|kemne\s*acho|কী\s*খবর|কি\s*খবর|ki\s*khobor|how\s*(are\s*you|is\s*it\s*going|'s\s*it\s*going|do\s*you\s*do)|what'?s\s*up|আলহামদুলিল্লাহ|alhamdulillah|ভালো\s*আছি|ভালো\s*আছো|আমিও\s*ভালো|bhalo\s*achi|valo\s*achi|কী\s*করছো|কি\s*করছো|ki\s*korcho|কী\s*করো|কি\s*করো|আল্লাহ\s*হাফেজ|allah\s*hafez|ধন্যবাদ|থ্যাংকস|thank\s*you|thanks|ঠিক\s*আছে|thik\s*ache|বুঝেছি|bujhlam|বুঝলাম|নমস্কার|হ্যালো|হেলো|হাই|hello|hiya|hey|bye|বিদায়|আচ্ছা|accha|ওকে|okay|হুম|hmm|জি|হ্যাঁ|yes|no|না|hi|ok)/g;
  var _smallTalkFiller = /(তুমি|আপনি|তোমার|আপনার|ভাই|আপু|বন্ধু|স্যার|ম্যাডাম|paperly|পেপারলি|তো|না|কি|কী|আর|এবং|ও|please|plz|thanks|you|me|i|am|is|are|the|a|an|to|and|for|your|my|ki|toh|re|na|ar|ebong|tumi|apni|bhai|bondhu)/g;
  window.paperlyIsSmallTalk = function (text) {
    var t = String(text || '').toLowerCase().trim();
    if (!t) return false;
    // A clear creation/exam/edit request is never small talk, greeting or not.
    if (_strongCreate.test(t) || _negation.test(t)) return false;
    if ((_slideNoun.test(t) || _pdfNoun.test(t)) && _createVerb.test(t)) return false;
    if (/(mcq|প্রশ্নপত্র|question\s*paper|exam\s*paper|\bomr\b|ওএমআর)/.test(t)) return false;
    if (!_smallTalkPhrase.test(t)) return false;
    _smallTalkPhrase.lastIndex = 0;
    var rest = t.replace(_smallTalkPhrase, ' ').replace(_smallTalkFiller, ' ')
      .replace(/[\s।.,!?؟…\-—_~:;'"“”‘’()[\]{}]+/g, ' ').trim();
    // Nothing (or only a stray letter) left after the greeting = small talk.
    return rest.replace(/\s+/g, '').length < 3;
  };
  var _negation = /(লাগবে\s*না|lagbe\s*na|banio\s*na|banaio\s*na|toiri\s*koro\s*na|বানিও\s*না|বানাতে\s*হবে\s*না|বানানোর\s*দরকার\s*নেই|তৈরি\s*করো\s*না|তৈরি\s*করতে\s*হবে\s*না|করো\s*না|লিখো\s*না|শুধু\s*(বোঝাও|বুঝিয়ে|বলো|জানাও)|just\s+(explain|tell)|only\s+(explain|tell)|don'?t\s+(make|create|generate|write)|do\s+not\s+(make|create|generate|write)|no\s+need\s+to\s+(make|create)|not\s+a\s+(pdf|slide|document|note))/;
  var _explain = /(বুঝিয়ে\s*দাও|বোঝাও|ব্যাখ্যা\s*করো|explain|what\s+(is|are|does)|how\s+(does|do|is)|why\s+(is|does)|কীভাবে|কিভাবে|কেন\s|কাকে\s*বলে|মানে\s*কী|অর্থ\s*কী)/;
  var _existingRef = /(ei\s+(page|slide|note|document)|page\s*ta|পেজ|পৃষ্ঠা|page|স্লাইড|slide|ডকুমেন্ট|document|নোটটা|নোটে|এটা|এইটা|এই\s|আগেরটা|আগের\s|শেষের|শেষে|শুরুতে|existing|current|this\s+(page|slide|document|note))/;
  var _addWords = /(যোগ\s*করো|যোগ\s*করে|জুড়ে\s*দাও|আরো\s*[^।]{0,30}(দাও|যোগ)|\badd\b|append|insert)/;
  var _editVerb = /(thik\s*koro|bodlao|edit|পরিবর্তন|বদলাও|বদলে\s*দাও|ঠিক\s*কর|সংশোধন|change|fix|ছোট\s*করো|বড়\s*করো|shorten|translate|অনুবাদ\s*করো|মুছে\s*দাও|remove|delete|সরিয়ে\s*দাও)/;
  window.paperlyLocalIntent = function (text) {
    var t = String(text || '').toLowerCase().trim();
    if (!t) return null;
    // Greeting/small talk first: always chat, whatever toggle is selected.
    if (window.paperlyIsSmallTalk(t)) return 'chat';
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
    if (_addWords.test(t) && (_existingRef.test(t) || /(আরো|আরও|more|another|নতুন\s*(পেজ|সেকশন|অংশ)|conclusion|summary|example|উদাহরণ|সারাংশ)/.test(t))) return 'add';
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

  // A creation intent is only believable with a creation signal in the
  // message itself: a make-verb, or a format/exam noun. Decision-model
  // output without one (greeting misread as document request) is chat.
  window.paperlyHasCreationSignal = function (text) {
    var t = String(text || '').toLowerCase();
    return _strongCreate.test(t) || _createVerb.test(t) || _slideNoun.test(t) ||
      _pdfNoun.test(t) || /(mcq|প্রশ্নপত্র|question\s*paper|exam|পরীক্ষা|\bomr\b|ওএমআর)/.test(t);
  };
  window.paperlyDecideIntent = async function (text) {
    var local = window.paperlyLocalIntent(text);
    if (local) return local;
    var cfg = Date.now()<_failUntil?null:decisionConfig();
    if (!cfg || typeof callAIAPIRaw !== 'function' || !String(text || '').trim()) return 'chat';
    try {
      var messages = [
        { role: 'system', content:
          'You are the intent router for Paperly, an app that CAN directly create PDF notes/documents, Word (.docx) files, slide decks/presentations downloadable as PowerPoint (.pptx) and PDF, and exam/question papers. ' +
          'Your ONLY job: decide what the user wants from THIS message. Reply ONLY as JSON: {"intent":"create_pdf|create_slides|exam|edit|add|chat","confidence":0.0-1.0}. No other text.\n' +
          'GOLDEN RULE: create ONLY when the user clearly asks to MAKE something. Greetings, small talk, thanks, opinions and questions are chat — even if a PDF/Slide toggle is selected in the app. The toggle only picks the format of a creation request; it never turns conversation into creation. When unsure between chat and create, choose chat.\n' +
          'INTENTS:\n' +
          '1. chat — greeting/small talk ("হাই", "হাই কেমন আছো", "কি খবর", "আসসালামু আলাইকুম", "ধন্যবাদ", "hi", "hello", "kemon acho", "ki khobor", "thanks", "bye"), a question ABOUT something ("স্লাইডে কি আছে?", "স্লাইড কাকে বলে?", "probability কী?", "MCQ কী?"), asking to explain/understand ("বুঝিয়ে দাও", "সহজ করে বোঝাও", "explain photosynthesis", "bujhiye daw"), a capability question with no topic ("তুমি কি pptx বানাতে পারো?"), or any conversation with nothing to make. A greeting PLUS a real request is NOT chat: "হাই, probability নিয়ে স্লাইড বানাও" = create_slides.\n' +
          '2. create_pdf — clearly make a NEW note/document/PDF/Word file/assignment/lab report ("probability-র উপর নোট বানাও", "একটা PDF তৈরি করো", "assignment likhe daw", "make notes on photosynthesis", "lab report baniye daw"). A generic "বানাও/make" with a topic but no format named ("photosynthesis নিয়ে বানাও") is also create_pdf; the app maps it to the selected toggle.\n' +
          '3. create_slides — clearly make NEW slides/presentation/PowerPoint/PPTX/deck ("স্লাইড বানাও", "pptx তৈরি করো", "presentation baniye daw", "slide banaw", "probability নিয়ে pptx বানাতে পারবে?", "make a deck on climate"). A creation request ending in "?" is still create, never chat.\n' +
          '4. exam — make a question paper/MCQ/OMR/exam set ("প্রশ্নপত্র বানাও", "20টা MCQ দাও", "OMR সহ পরীক্ষার প্রশ্ন তৈরি করো", "prosno potro banaw", "make an MCQ test on algebra"). Exam is NOT a note: if they want questions to answer, it is exam; if they want material to read/study, it is create_pdf.\n' +
          '5. edit — change/fix/shorten/translate/remove part of the EXISTING document or deck ("এই পেজটা ঠিক করো", "স্লাইডের title বদলাও", "এটা ছোট করো", "fix page 2", "ei page ta thik koro"). Edit refers to something already made (এটা/এই/পেজ/স্লাইডটা/page/this); a brand-new topic with বানাও is create, not edit.\n' +
          '6. add — append/insert NEW material into the existing document/deck ("আরো একটা উদাহরণ যোগ করো", "স্লাইডে আরো পয়েন্ট দাও", "add a conclusion", "aro ekta example jog koro").\n' +
          'NEGATION is always chat: "স্লাইড বানিও না, শুধু বোঝাও", "PDF লাগবে না", "do not make a PDF, just explain", "slide banio na" — unless they then ask to make something else instead ("PDF বানিও না, স্লাইড বানাও" = create_slides).\n' +
          'ROMAN BANGLA counts the same as Bangla: banaw/banao/baniye daw = বানাও, toiri koro = তৈরি করো, likhe daw = লিখে দাও, bujhiye daw = বুঝিয়ে দাও, kemon acho = কেমন আছো, dhonnobad = ধন্যবাদ.\n' +
          'EXAMPLES: "হাই কেমন আছো"→chat. "কি খবর তোমার"→chat. "probability কী"→chat. "সহজ করে বোঝাও"→chat. "probability নিয়ে নোট বানাও"→create_pdf. "probability নিয়ে স্লাইড বানাও"→create_slides. "probability-র MCQ প্রশ্নপত্র বানাও"→exam. "এই নোটটা আরো সহজ করো"→edit. "শেষে একটা সারাংশ যোগ করো"→add. "hi, make slides on rivers"→create_slides.' },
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
      if (!['create_pdf','create_slides','exam','edit','add','chat'].includes(intent)) return 'chat';
      // Ambiguous/low-confidence or signal-free creation = chat, never clarify.
      if (json && typeof json.confidence === 'number' && json.confidence < 0.6) return 'chat';
      if ((intent === 'create_pdf' || intent === 'create_slides' || intent === 'exam') &&
          !window.paperlyHasCreationSignal(text)) return 'chat';
      return intent;
    } catch (e) {
      _failUntil=Date.now()+120000; console.warn('[Decision2] intent failed:', e && e.message);
      return 'chat';
    }
  };
})();
