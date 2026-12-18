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
             hasTopic: false, examScope: null, needsSetup: false,
             setupLength: null, setupLanguage: null, confidence: 0, source: 'fallback' };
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
    try {
      var messages = [
        { role: 'system', content:
          'You are the intent router for Paperly, an app that CAN directly create PDF notes/documents, Word (.docx) files, slide decks/presentations downloadable as PowerPoint (.pptx) and PDF, and exam/question papers. ' +
          'Your ONLY job: decide what the user wants from THIS message, using the context. Reply ONLY as JSON: ' +
          '{"intent":"create_pdf|create_slides|exam|edit|add|convert_markdown|chat","explicitFormat":"slides|pdf|null","continuesClarify":true|false,"hasTopic":true|false,"examScope":"exam|questions|omr|null","confidence":0.0-1.0}. No other text.\n' +
          'explicitFormat = the format the user EXPLICITLY named in this message ("স্লাইড বানাও"→"slides", "PDF বানাও"→"pdf"), else null. examScope only for exam intent: "omr" = ONLY an OMR/bubble answer sheet, no questions; "questions" = question paper explicitly without OMR; "exam" = question paper (OMR allowed/default); else null. hasTopic = the message names an actual subject/topic (false for a bare "একটা PDF বানাও" / "make slides" with nothing about what).\n' +
          'SETUP (create_pdf only): YOU decide whether the fine-tune wizard (length + language) is shown. needsSetup=true ONLY when the request states no length/language preference AND the choice genuinely matters. If length/language is already stated, or balanced defaults are clearly right, needsSetup=false and report the setupLength/setupLanguage you inferred (null = balanced default / user language). Never ask what the user already said.\n' +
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
      var timeout = new Promise(function (_, reject) {
        setTimeout(function () { reject(new Error('decision timeout')); }, 12000);
      });
      var result = await Promise.race([
        callAIAPIRaw(messages, { modelConfig: cfg, forceJson: true, temperature: 0, fast: true, bypassThinkingCooldown: true }),
        timeout
      ]);
      var json = null;
      try { json = JSON.parse(String(result.content || '').replace(/```json|```/g, '').trim()); } catch (_) {}
      if (!json || _INTENTS.indexOf(json.intent) < 0) return _fallback();
      var confidence = typeof json.confidence === 'number' ? json.confidence : 0;
      // Low-confidence decision = safe chat, never creation/clarify.
      if (confidence < 0.6) return _fallback();
      var continues = !!(json.continuesClarify && context.pendingClarify);
      return {
        intent: continues ? context.pendingClarify.intent : json.intent,
        explicitFormat: (json.explicitFormat === 'slides' || json.explicitFormat === 'pdf') ? json.explicitFormat : null,
        continuesClarify: continues,
        hasTopic: !!json.hasTopic,
        needsSetup: !!json.needsSetup,
        setupLength: ['short_pdf','normal','long_pdf'].indexOf(json.setupLength) >= 0 ? json.setupLength : null,
        setupLanguage: ['default','english','bengali','english_bengali_explain'].indexOf(json.setupLanguage) >= 0 ? json.setupLanguage : null,
        examScope: ['exam','questions','omr'].indexOf(json.examScope) >= 0 ? json.examScope : null,
        confidence: confidence,
        source: 'decision'
      };
    } catch (e) {
      _failUntil = Date.now() + 120000; console.warn('[Decision2] intent failed:', e && e.message);
      return _fallback();
    }
  };
})();
