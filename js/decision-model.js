// ========================================================================
// GEMINI DECISION 2 — the decision layer for the whole app.
// Every "decide, don't write" call (clarify-vs-proceed gates, intent
// routing) goes through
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
        var _t = null;
        var timeout = new Promise(function (_, reject) {
          _t = setTimeout(function () { reject(new Error('decision timeout')); }, 20000);
        });
        var result;
        try {
          result = await Promise.race([
            callAIAPIRaw(messages, Object.assign({}, opts, {
              modelConfig: cfg, temperature: 0, fast: true, bypassThinkingCooldown: true
            })),
            timeout
          ]);
        } finally { clearTimeout(_t); }
        if (result && result.content) return result;
      } catch (e) {
        _failUntil=Date.now()+120000; console.warn('[Decision2] falling back:', e && e.message);
      }
    }
    return callAIAPI(messages, opts);
  };

  // Intent routing — AI DECISION ONLY (2026-12-18, Tamim: keyword
  // heuristic বাদ, AI decision দিয়েই decide হবে). There are NO keyword
  // lists in routing anymore: gemini-decision-2 reads the message with
  // its context (manual PDF/Slide toggle, pending clarify question,
  // existing document/deck, attachments, manually picked chip) and
  // decides. The only fallback is the safe one: decision unavailable
  // (no Gemini key, opted out, error, timeout, low confidence) = chat,
  // never creation.
  var _INTENTS = ['create_pdf', 'create_slides', 'exam', 'edit', 'add', 'convert_markdown', 'chat'];
  function _fallback() {
    return { intent: 'chat', explicitFormat: null, continuesClarify: false,
             hasTopic: false, examScope: null, needsClarify: false,
             clarifyQuestion: null, clarifyOptions: [], needsSetup: false,
             setupLength: null, setupLanguage: null, needsOutline: false,
             confidence: 0, source: 'fallback' };
  }

  // Robust decision JSON parse: models sometimes wrap JSON in prose/fences,
  // use trailing commas or string confidence. Extract first {...} block.
  function _parseDecisionJson(content) {
    var raw = String(content || '').replace(/```json|```/gi, '').trim();
    var candidates = [raw];
    var a = raw.indexOf('{'), b = raw.lastIndexOf('}');
    if (a >= 0 && b > a) candidates.push(raw.slice(a, b + 1));
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i].replace(/,\s*([}\]])/g, '$1');
      try { var j = JSON.parse(c); if (j && typeof j === 'object' && !Array.isArray(j)) return j; } catch (_) {}
    }
    return null;
  }
  function _normIntent(v) {
    var t = String(v || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    var alias = { pdf:'create_pdf', document:'create_pdf', note:'create_pdf', notes:'create_pdf',
      slides:'create_slides', slide:'create_slides', presentation:'create_slides', pptx:'create_slides', deck:'create_slides',
      question_paper:'exam', questions:'exam', mcq:'exam', omr:'exam', convert:'convert_markdown', markdown:'convert_markdown' };
    return alias[t] || t;
  }
  function _normFormat(v) {
    var t = String(v || '').trim().toLowerCase();
    if (['slides','slide','pptx','presentation','deck','powerpoint'].indexOf(t) >= 0) return 'slides';
    if (['pdf','document','note','notes','word','docx'].indexOf(t) >= 0) return 'pdf';
    return null;
  }
  window.paperlyDecideIntent = async function (text, context) {
    context = context || {};
    var cfg = Date.now() < _failUntil ? null : decisionConfig();
    if (!cfg || typeof callAIAPIRaw !== 'function' || !String(text || '').trim()) return _fallback();
    var ctxLines = [
      'Manual format toggle selected in the app: ' + (context.manualMode === 'slides' ? 'SLIDE' : 'PDF') +
        ' (the toggle is FINAL for format: a generic make-request uses the toggle format; only if the user explicitly names the other format in this message may explicitFormat report it).',
      'Existing document in editor: ' + (context.hasDocument ? 'yes' : 'no') +
        '. Existing slide deck: ' + (context.hasDeck ? 'yes' : 'no') + '.',
      'Attached Markdown (.md) file: ' + (context.hasMarkdown ? 'yes' : 'no') + '.',
      context.manualChip ? 'User picked this action in the + menu before typing: ' + context.manualChip +
        ' (a strong hint of intent, but a greeting/question typed with it is still chat).' : 'No + menu action picked.'
    ];
    if (context.pendingClarify) {
      ctxLines.push('PENDING CLARIFY: Paperly previously asked a clarifying question for an unfinished ' +
        context.pendingClarify.intent + ' request. Original request: "' +
        String(context.pendingClarify.originalPrompt || '').slice(0, 300) + '". Question asked: "' +
        String(context.pendingClarify.question || '').slice(0, 300) +
        '". Decide: does THIS message answer that question / continue that request (continuesClarify=true, intent=' +
        context.pendingClarify.intent + '), or is it a fresh message — greeting, new topic, different format, cancellation (continuesClarify=false, route it on its own)? A short answer like a class level, a number, a type name, or "হ্যাঁ/ঠিক আছে" continues. A greeting or a brand-new request does NOT continue.');
    } else {
      ctxLines.push('No pending clarify question.');
    }
    if (context.pendingOutline) {
      ctxLines.push('PENDING OUTLINE: a compact outline for an unfinished ' + context.pendingOutline +
        ' request is awaiting review. A short approval ("ঠিক আছে", "তৈরি করো", "ok", "generate") or a change request to that outline continues that request (same creation intent, needsOutline=true, needsClarify=false). A greeting or a brand-new unrelated request does NOT continue it.');
    }
    try {
      var messages = [
        { role: 'system', content:
          'You are the intent router for Paperly, an app that CAN directly create PDF notes/documents, Word (.docx) files, slide decks/presentations downloadable as PowerPoint (.pptx) and PDF, and exam/question papers. ' +
          'Your ONLY job: decide what the user wants from THIS message, using the context. Reply ONLY as JSON: ' +
          '{"intent":"create_pdf|create_slides|exam|edit|add|convert_markdown|chat","explicitFormat":"slides|pdf|null","continuesClarify":true|false,"hasTopic":true|false,"examScope":"exam|questions|omr|null","needsClarify":true|false,"clarifyQuestion":"one short question or null","clarifyOptions":["short option"],"needsSetup":true|false,"setupLength":"short_pdf|normal|long_pdf|null","setupLanguage":"default|english|bengali|english_bengali_explain|null","needsOutline":true|false,"confidence":0.0-1.0}. No other text.\n' +
          'explicitFormat = the format the user EXPLICITLY named in this message ("স্লাইড বানাও"→"slides", "PDF বানাও"→"pdf"), else null. examScope only for exam intent: "omr" = ONLY an OMR/bubble answer sheet, no questions; "questions" = question paper explicitly without OMR; "exam" = question paper (OMR allowed/default); else null. hasTopic = the message names an actual subject/topic (false for a bare "একটা PDF বানাও" / "make slides" with nothing about what).\n' +
          'FLOW — YOU also decide which step the app shows before creating. Report all three flags on every creation intent; all false for chat/edit/add/convert_markdown:\n' +
          '1. needsClarify (clarify modal): true ONLY when ONE missing detail would change what gets made and sensible defaults cannot cover it — e.g. exam with no class/level or question count ("প্রশ্নপত্র বানাও" with nothing else), a note whose level is genuinely unclear (school vs university changes everything), slides with no audience/purpose when that changes the deck. Then clarifyQuestion = ONE short question in the user\'s language, addressing them as তুমি (never আপনি), and clarifyOptions = 2-5 short concrete answers (never a count bundled into a class option; never "other/write my own", the app adds it). If the topic/detail is already given, or a default is clearly right, needsClarify=false and clarifyQuestion=null. Never clarify a greeting/question (that is chat), never ask what the user already said, never ask two things at once. Example: "probability নিয়ে নোট বানাও" → needsClarify=false (topic clear, defaults fine). "একটা প্রশ্নপত্র বানাও" → needsClarify=true, question "কোন ক্লাস/স্তরের জন্য প্রশ্নপত্র বানাবো?", options ["ষষ্ঠ-অষ্টম","নবম-দশম","একাদশ-দ্বাদশ","বিশ্ববিদ্যালয়"].\n' +
          '2. needsSetup (fine-tune wizard, create_pdf only): true ONLY when the request states no length/language preference AND that choice genuinely matters for this document. If length/language is already stated ("সংক্ষেপে", "বিস্তারিত", "ইংরেজিতে", "short note"), or balanced defaults are clearly right, needsSetup=false and report the setupLength/setupLanguage you inferred (null = balanced default / user language). Example: "probability নিয়ে বিস্তারিত নোট বানাও" → needsSetup=false, setupLength="long_pdf". "photosynthesis নিয়ে নোট বানাও" → needsSetup=true is reasonable. Never show setup for slides/exam/chat.\n' +
          '3. needsOutline (outline review step before writing): true when the piece is large or structured enough that reviewing the structure first genuinely helps — long/detailed notes, multi-section documents, exam papers, slide decks with many slides, or when the user asks to see the plan/outline first ("আগে outline দেখাও"). false for short/simple pieces where writing directly is better ("সংক্ষেপে নোট বানাও", a one-page summary). Example: "বিস্তারিত নোট বানাও" → needsOutline=true. "ছোট করে সারাংশ বানাও" → needsOutline=false.\n' +
          'ORDER the app follows: clarify modal first (if needsClarify), then setup wizard (if needsSetup), then outline review (if needsOutline), then creation. Set the flags independently; a request may need several. When the message ANSWERS a pending clarify (continuesClarify=true), needsClarify=false always.\n' +
          'GOLDEN RULE: create ONLY when the user clearly asks to MAKE something. Greetings, small talk, thanks, opinions and questions are chat — even if a PDF/Slide toggle is selected. The toggle only picks the format of a creation request; it never turns conversation into creation. When unsure between chat and create, choose chat.\n' +
          'INTENTS:\n' +
          '1. chat — greeting/small talk ("হাই", "হাই কেমন আছো", "কি খবর", "আসসালামু আলাইকুম", "ধন্যবাদ", "hi", "kemon acho", "thanks", "bye"), a question ABOUT something ("স্লাইডে কি আছে?", "probability কী?", "MCQ কী?"), asking to explain/understand ("বুঝিয়ে দাও", "সহজ করে বোঝাও", "explain photosynthesis", "bujhiye daw"), a capability question with no topic ("তুমি কি pptx বানাতে পারো?"), or any conversation with nothing to make. A greeting PLUS a real request is NOT chat: "হাই, probability নিয়ে স্লাইড বানাও" = create_slides.\n' +
          '2. create_pdf — clearly make a NEW note/document/PDF/Word file/assignment/lab report ("probability-র উপর নোট বানাও", "একটা PDF তৈরি করো", "assignment likhe daw", "make notes on photosynthesis"). A generic "বানাও/make" with a topic but no format named ("photosynthesis নিয়ে বানাও") is also a creation; report explicitFormat null and the app applies the manual toggle (intent create_pdf is the generic creation intent).\n' +
          '3. create_slides — clearly make NEW slides/presentation/PowerPoint/PPTX/deck ("স্লাইড বানাও", "pptx তৈরি করো", "presentation baniye daw", "probability নিয়ে pptx বানাতে পারবে?", "make a deck on climate"). A creation request ending in "?" is still create, never chat.\n' +
          '4. exam — make a question paper/MCQ/OMR/exam set ("প্রশ্নপত্র বানাও", "20টা MCQ দাও", "OMR সহ পরীক্ষার প্রশ্ন তৈরি করো", "prosno potro banaw"). Exam is NOT a note: questions to answer = exam; material to read/study = create_pdf.\n' +
          '5. edit — change/fix/shorten/translate/remove part of the EXISTING document or deck ("এই পেজটা ঠিক করো", "স্লাইডের title বদলাও", "এটা ছোট করো", "fix page 2", "ei page ta thik koro").\n' +
          '6. add — append/insert NEW material into the existing document/deck ("আরো একটা উদাহরণ যোগ করো", "স্লাইডে আরো পয়েন্ট দাও", "add a conclusion").\n' +
          '7. convert_markdown — ONLY when a Markdown file is attached AND the user asks to turn that .md file into a PDF/document ("md থেকে PDF বানাও", "convert this markdown"). Without an attached .md, never choose this.\n' +
          'NEGATION is always chat: "স্লাইড বানিও না, শুধু বোঝাও", "PDF লাগবে না", "do not make a PDF, just explain", "slide banio na" — unless they then ask to make something else instead ("PDF বানিও না, স্লাইড বানাও" = create_slides, explicitFormat "slides").\n' +
          'ROMAN BANGLA counts the same as Bangla: banaw/baniye daw = বানাও, toiri koro = তৈরি করো, likhe daw = লিখে দাও, bujhiye daw = বুঝিয়ে দাও, kemon acho = কেমন আছো, dhonnobad = ধন্যবাদ.\n' +
          'EXAMPLES: "হাই কেমন আছো"→chat. "কি খবর তোমার"→chat. "probability কী"→chat. "সহজ করে বোঝাও"→chat. "probability নিয়ে নোট বানাও"→create_pdf. "একটা PDF বানাও"→create_pdf, hasTopic false. "probability নিয়ে স্লাইড বানাও"→create_slides, explicitFormat slides. "photosynthesis নিয়ে বানাও"→create_pdf, explicitFormat null. "probability-র MCQ প্রশ্নপত্র বানাও"→exam. "এই নোটটা আরো সহজ করো"→edit. "শেষে একটা সারাংশ যোগ করো"→add. "hi, make slides on rivers"→create_slides.\n' +
          'CONTEXT:\n' + ctxLines.join('\n') },
        { role: 'user', content: String(text).slice(0, 1200) }
      ];
      var _timer = null;
      var timeout = new Promise(function (_, reject) {
        _timer = setTimeout(function () { reject(new Error('decision timeout')); }, 12000);
      });
      var result;
      try {
        result = await Promise.race([
          callAIAPIRaw(messages, { modelConfig: cfg, forceJson: true, temperature: 0, fast: true, bypassThinkingCooldown: true }),
          timeout
        ]);
      } finally { clearTimeout(_timer); }
      var json = _parseDecisionJson(result && result.content);
      if (!json) return _fallback();
      json.intent = _normIntent(json.intent);
      if (_INTENTS.indexOf(json.intent) < 0) return _fallback();
      var confidence = Number(json.confidence);
      if (!isFinite(confidence)) confidence = 0;
      if (confidence > 1 && confidence <= 100) confidence = confidence / 100;
      confidence = Math.max(0, Math.min(1, confidence));
      // Low-confidence decision = safe chat, never creation/clarify.
      if (confidence < 0.6) return _fallback();
      var continues = !!(json.continuesClarify && context.pendingClarify);
      var finalIntent = continues ? context.pendingClarify.intent : json.intent;
      var isCreation = ['create_pdf', 'create_slides', 'exam'].indexOf(finalIntent) >= 0;
      var clarifyQuestion = (typeof json.clarifyQuestion === 'string' && json.clarifyQuestion.trim())
        ? json.clarifyQuestion.trim().slice(0, 300) : null;
      var clarifyOptions = Array.isArray(json.clarifyOptions)
        ? json.clarifyOptions.filter(function (o) { return typeof o === 'string' && o.trim(); })
            .map(function (o) { return o.trim().slice(0, 80); })
            .filter(function (o, i, arr) { return arr.indexOf(o) === i; }).slice(0, 5)
        : [];
      return {
        intent: finalIntent,
        explicitFormat: _normFormat(json.explicitFormat),
        continuesClarify: continues,
        hasTopic: !!json.hasTopic,
        needsClarify: !!(isCreation && !continues && json.needsClarify && clarifyQuestion),
        clarifyQuestion: clarifyQuestion,
        clarifyOptions: clarifyOptions,
        needsSetup: !!(finalIntent === 'create_pdf' && json.needsSetup),
        setupLength: ['short_pdf','normal','long_pdf'].indexOf(json.setupLength) >= 0 ? json.setupLength : null,
        setupLanguage: ['default','english','bengali','english_bengali_explain'].indexOf(json.setupLanguage) >= 0 ? json.setupLanguage : null,
        needsOutline: !!(isCreation && json.needsOutline),
        examScope: (finalIntent === 'exam' && ['exam','questions','omr'].indexOf(json.examScope) >= 0) ? json.examScope : null,
        confidence: confidence,
        source: 'decision'
      };
    } catch (e) {
      _failUntil = Date.now() + 120000; console.warn('[Decision2] intent failed:', e && e.message);
      return _fallback();
    }
  };
})();
