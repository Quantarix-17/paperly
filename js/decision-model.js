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
  var DEFAULT_DECISION_MODEL = 'gemini-decision-2'; var _gateFailUntil=0; var _routeFailUntil=0;

  function optedOut() {
    try { return String(localStorage.getItem('paperly_model_control')||'').trim().toLowerCase() === 'off'; } catch (_) { return false; }
  }
  function decisionModelId() {
    try {
      var cached = JSON.parse(localStorage.getItem('paperly_remote_models_cache_v1') || 'null');
      var m = cached && cached.decision && cached.decision.enabled !== false && cached.decision.enabled !== 'false'
        ? String(cached.decision.model || '').trim() : '';
      if (m) return m;
      if (cached && cached.decision && (cached.decision.enabled === false || cached.decision.enabled === 'false')) return '';
    } catch (_) {}
    return DEFAULT_DECISION_MODEL;
  }
  // ONE usable keyed-Gemini resolution, shared by decisionConfig and
  // decisionUnavailableReason so the two can never disagree (the
  // 2026-12-25 false "Gemini API key পাওয়া যায়নি" while a usable key
  // sat in Settings). findGeminiModelConfig (ai-models.js) recognizes
  // Gemini by apiType, generativelanguage host on any path (incl. the
  // /openai/ compatible endpoint), gemini-* modelId and
  // _remoteControlled, reads keyguard session keys by entry id, and
  // returns a synthesized copy — never a state entry.
  function usableGeminiBase() {
    var base = typeof findGeminiModelConfig === 'function' ? findGeminiModelConfig() : null;
    return (base && String(base.apiKey || '').trim()) ? base : null;
  }
  function decisionConfig() {
    if (optedOut()) return null;
    var model = decisionModelId();
    if (!model) return null;
    var base = usableGeminiBase();
    if (!base) return null;
    // Synthesize the Decision 2 call config: native Gemini type + URL
    // for the decision model whatever shape the saved entry had
    // (auto/openai type, /openai/ path, foreign host, stale model in
    // the path), and none of the entry's OpenAI-specific extras.
    var cfg = Object.assign({}, base, {
      modelId: model, name: 'Gemini Decision 2', apiType: 'gemini',
      authType: 'auto', extraHeaders: '', extraBody: '',
      enableGoogleSearch: false
    });
    cfg.apiUrl = typeof paperlyNativeGeminiUrl === 'function'
      ? paperlyNativeGeminiUrl(base.apiUrl, model)
      : 'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(model) + ':generateContent';
    return cfg;
  }
  // Retry config (v123): same usable Gemini key, but the WRITER model
  // id from that entry (e.g. gemini-3.5-flash-lite), never decision-2.
  // Live v122 explicit-format failures fit Decision 2 itself failing
  // (unavailable/timeout/parse/lowconf) -> fallback -> toggle format.
  // One retry with the writer model is still an AI decision, no
  // keywords. Opted-out / decision-disabled never retries.
  function writerDecisionConfig() {
    if (optedOut() || !decisionModelId()) return null;
    var base = usableGeminiBase();
    if (!base) return null;
    var model = String(base.modelId || '').trim().replace(/^models\//i, '');
    if (!model || model === decisionModelId() || model === DEFAULT_DECISION_MODEL) {
      try {
        var cached = JSON.parse(localStorage.getItem('paperly_remote_models_cache_v1') || 'null');
        model = cached && cached.gemini ? String(cached.gemini.model || '').trim() : '';
      } catch (_) { model = ''; }
      if (!model || model === decisionModelId()) model = 'gemini-3.5-flash-lite';
    }
    var cfg = Object.assign({}, base, {
      modelId: model, name: 'Gemini writer (decision retry)', apiType: 'gemini',
      authType: 'auto', extraHeaders: '', extraBody: '', enableGoogleSearch: false
    });
    cfg.apiUrl = typeof paperlyNativeGeminiUrl === 'function'
      ? paperlyNativeGeminiUrl(base.apiUrl, model)
      : 'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(model) + ':generateContent';
    return cfg;
  }
  // Debug readout (v123): last decision branch, no keys/prompts.
  function _recordDecision(d) {
    try {
      localStorage.setItem('paperly_last_decision', JSON.stringify({
        intent: d.intent || null, explicitFormat: d.explicitFormat || null,
        source: d.source || null, reason: d.reason || null,
        confidence: typeof d.confidence === 'number' ? d.confidence : null,
        modelUsed: d.modelUsed || null, retryUsed: !!d.retryUsed, at: Date.now()
      }));
    } catch (_) {}
    return d;
  }
  window.paperlyLastDecisionLine = function () {
    try {
      var d = JSON.parse(localStorage.getItem('paperly_last_decision') || 'null');
      if (!d) return 'Last decision: none yet';
      return 'Last decision: intent=' + (d.intent || '-') +
        ' explicit=' + (d.explicitFormat || 'null') +
        ' source=' + (d.source || '-') + ' reason=' + (d.reason || '-') +
        ' confidence=' + (d.confidence == null ? '-' : d.confidence) +
        ' model=' + (d.modelUsed || '-') + (d.retryUsed ? ' (retry)' : '');
    } catch (_) { return 'Last decision: unreadable'; }
  };
  // Why decision routing is unavailable — the chat reply must be able to
  // tell the user honestly why PDF/Slide creation did not start (Batch A).
  // A user with only an OpenAI/Anthropic key lands in 'no-gemini-key':
  // chat still works on their model, typed creation routing does not.
  function decisionUnavailableReason() {
    if (optedOut()) return 'opted-out';
    if (!decisionModelId()) return 'decision-disabled';
    if (!usableGeminiBase()) return 'no-gemini-key';
    return 'unavailable';
  }
  function _isCancelledError(e) {
    try {
      if (typeof isCancellationRequested !== 'undefined' && isCancellationRequested) return true;
    } catch (_) {}
    return !!(e && (e.kind === 'cancelled' || e.name === 'AbortError' ||
      /বাতিল করা হয়েছে/.test(String(e.message || ''))));
  }

  // Drop-in replacement for callAIAPI on decision-only calls.
  // Tries Decision 2 first; on any failure, the normal callAIAPI path.
  window.paperlyDecisionCall = async function (messages, opts) {
    opts = opts || {};
    var cfg = Date.now()<_gateFailUntil?null:decisionConfig();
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
        if (result && String(result.content||'').trim()) return result;
        _gateFailUntil = Date.now() + 30000;
      } catch (e) {
        if (_isCancelledError(e)) throw e;
        _gateFailUntil=Date.now()+60000; console.warn('[Decision2] falling back:', e && e.message);
      }
    }
    return callAIAPI(messages, opts);
  };

  // Intent routing — AI DECISION ONLY (2026-12-18, Tamim: keyword
  // heuristic বাদ, AI decision দিয়েই decide হবে). There are NO keyword
  // lists in routing anymore: gemini-decision-2 classifies the MESSAGE
  // ALONE (v122 redesign). The format toggle / starter pick is NEVER
  // sent to the decision model — with that context in the prompt it
  // returned the toggle-matching intent with explicitFormat null even
  // when the message named the other format (v119-v121 live). The app
  // applies toggle/starter format AFTER the decision, only to generic
  // creation that named no format. Context kept: pending clarify,
  // pending outline, attachments/markdown, existing document/deck,
  // recent user messages. The only fallback is the safe one: decision unavailable
  // (no Gemini key, opted out, error, timeout, low confidence) = chat,
  // never creation.
  var _INTENTS = ['create_pdf', 'create_slides', 'exam', 'edit', 'add', 'convert_markdown', 'chat'];
  function _fallback(reason, modelUsed) {
    return _recordDecision({ intent: 'chat', explicitFormat: null, continuesClarify: false,
             hasTopic: false, examScope: null, needsClarify: false,
             clarifyQuestion: null, clarifyOptions: [], needsSetup: false,
             setupLength: null, setupLanguage: null, needsOutline: false, continuesOutline: false,
             confidence: 0, source: 'fallback', reason: reason || 'unavailable',
             modelUsed: modelUsed || null, clarifyInvalid: false });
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
  function _bool(v) { return v === true || v === 'true' || v === 1 || v === '1'; }
  function _headTail(t, max) {
    t = String(t || '');
    if (t.length <= max) return t;
    var half = Math.floor((max - 20) / 2);
    return t.slice(0, half) + '\n…[মাঝের অংশ বাদ]…\n' + t.slice(t.length - half);
  }
  function _normScope(v) {
    var t = String(v || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (['omr','omr_only','only_omr'].indexOf(t) >= 0) return 'omr';
    if (['questions','questions_only','question','question_only','no_omr'].indexOf(t) >= 0) return 'questions';
    if (['exam','full','both'].indexOf(t) >= 0) return 'exam';
    return null;
  }
  function _normLength(v) {
    var t = String(v || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (['short_pdf','short','brief'].indexOf(t) >= 0) return 'short_pdf';
    if (['long_pdf','long','detailed','detail'].indexOf(t) >= 0) return 'long_pdf';
    if (['normal','medium','balanced'].indexOf(t) >= 0) return 'normal';
    return null;
  }
  function _normLang(v) {
    var t = String(v || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (['english','en'].indexOf(t) >= 0) return 'english';
    if (['bengali','bangla','bn'].indexOf(t) >= 0) return 'bengali';
    if (['english_bengali_explain','english_bengali','en_bn','mixed'].indexOf(t) >= 0) return 'english_bengali_explain';
    if (t === 'default') return 'default';
    return null;
  }
  window.paperlyDecideIntent = async function (text, context) {
    context = context || {};
    var primaryCfg = Date.now() < _routeFailUntil ? null : decisionConfig();
    if (!primaryCfg && !decisionConfig()) return _fallback(decisionUnavailableReason());
    if (typeof callAIAPIRaw !== 'function' || !String(text || '').trim()) return _fallback('unavailable');
    // MESSAGE ALONE (v122): no format toggle, no starter/manual pick,
    // no creationMode in this prompt — that context biased the model
    // to the selected format and swallowed explicit opposite-format
    // requests. Format application happens in the app afterwards
    // (paperlyApplyFormatChoice).
    var ctxLines = [
      'Classify THIS MESSAGE ALONE. You are not told any app format selection, and you must not assume one: a format explicitly named in the message is that intent AND explicitFormat; a generic make-request or bare topic naming no format is intent create_pdf with explicitFormat null and hasTopic=true (the app applies the selected format afterwards); greeting/small talk/question/explain/negation is chat.',
      'Existing document in editor: ' + (context.hasDocument ? 'yes' : 'no') +
        '. Existing slide deck: ' + (context.hasDeck ? 'yes' : 'no') + '.',
      'Attached Markdown (.md) file: ' + (context.hasMarkdown ? 'yes' : 'no') + '.',
      (context.attachments && context.attachments.length)
        ? 'Attached files: ' + context.attachments.join(', ') + ' (a request like "এই ফাইল থেকে নোট বানাও" HAS a topic — the attachment; hasTopic=true).'
        : 'No attached files.'
    ];
    if (context.recentUser && context.recentUser.length) {
      ctxLines.push('Recent user messages (for follow-ups like "ওইটা দিয়ে স্লাইড বানাও" / "আগের topic-এ প্রশ্ন বানাও" — the topic may come from these): ' +
        context.recentUser.map(function (m) { return '"' + String(m).slice(0, 200) + '"'; }).join(' | '));
    }
    if (context.pendingClarify) {
      ctxLines.push('PENDING CLARIFY: Paperly previously asked a clarifying question for an unfinished ' +
        context.pendingClarify.intent + ' request. Original request: "' +
        _headTail(context.pendingClarify.originalPrompt || '', 400) + '". Question asked: "' +
        _headTail(context.pendingClarify.question || '', 300) +
        '". Decide: does THIS message answer that question / continue that request (continuesClarify=true, intent=' +
        context.pendingClarify.intent + '), or is it a fresh message — greeting, new topic, different format, cancellation (continuesClarify=false, route it on its own)? A short answer like a class level, a number, a type name, or "হ্যাঁ/ঠিক আছে" continues. A greeting or a brand-new request does NOT continue.');
    } else {
      ctxLines.push('No pending clarify question.');
    }
    if (context.pendingOutline) {
      ctxLines.push('PENDING OUTLINE: a compact outline for an unfinished ' + context.pendingOutline +
        ' request is awaiting review. A short approval ("ঠিক আছে", "তৈরি করো", "ok", "generate") or a change request to that outline continues that request (same creation intent, needsOutline=true, needsClarify=false). A greeting or a brand-new unrelated request does NOT continue it.');
    }
    var messages;
    try {
      var messages = [
        { role: 'system', content:
          'You are the intent router for Paperly, an app that CAN directly create PDF notes/documents, Word (.docx) files, slide decks/presentations downloadable as PowerPoint (.pptx) and PDF, and exam/question papers. ' +
          'Your ONLY job: decide what the user wants from THIS message, using the context. Reply ONLY as JSON: ' +
          '{"intent":"create_pdf|create_slides|exam|edit|add|convert_markdown|chat","explicitFormat":"slides|pdf|null","continuesClarify":true|false,"hasTopic":true|false,"examScope":"exam|questions|omr|null","needsClarify":true|false,"clarifyQuestion":"one short question or null","clarifyOptions":["short option"],"needsSetup":true|false,"setupLength":"short_pdf|normal|long_pdf|null","setupLanguage":"default|english|bengali|english_bengali_explain|null","needsOutline":true|false,"continuesOutline":true|false,"confidence":0.0-1.0}. No other text.\n' +
          'explicitFormat = the format the user EXPLICITLY named in this message ("স্লাইড বানাও"→"slides", "PDF বানাও"→"pdf"), else null. examScope only for exam intent: "omr" = ONLY an OMR/bubble answer sheet, no questions; "questions" = question paper explicitly without OMR; "exam" = question paper (OMR allowed/default); else null. hasTopic = the message names an actual subject/topic (false for a bare "একটা PDF বানাও" / "make slides" with nothing about what).\n' +
          'FLOW — YOU also decide which step the app shows before creating. Report all three flags on every creation intent; all false for chat/edit/add/convert_markdown:\n' +
          '1. needsClarify (clarify modal): true ONLY when ONE missing detail would change what gets made and sensible defaults cannot cover it — e.g. exam with no class/level or question count ("প্রশ্নপত্র বানাও" with nothing else), a note whose level is genuinely unclear (school vs university changes everything), slides with no audience/purpose when that changes the deck. Then clarifyQuestion = ONE short question in the user\'s language, addressing them as তুমি (never আপনি), and clarifyOptions = 2-5 short concrete answers (never a count bundled into a class option; never "other/write my own", the app adds it). If the topic/detail is already given, or a default is clearly right, needsClarify=false and clarifyQuestion=null. Never clarify a greeting/question (that is chat), never ask what the user already said, never ask two things at once. Example: "probability নিয়ে নোট বানাও" → needsClarify=false (topic clear, defaults fine). "একটা প্রশ্নপত্র বানাও" → needsClarify=true, question "কোন ক্লাস/স্তরের জন্য প্রশ্নপত্র বানাবো?", options ["ষষ্ঠ-অষ্টম","নবম-দশম","একাদশ-দ্বাদশ","বিশ্ববিদ্যালয়"].\n' +
          '2. needsSetup (fine-tune wizard, create_pdf only): the app ALWAYS shows the fine-tune wizard once before creating a PDF (with an আগের পছন্দেই বানাও / skip option), so set needsSetup=true for every create_pdf and report the setupLength/setupLanguage you inferred (null = balanced default / user language) so the wizard preselects them. Example: "probability নিয়ে বিস্তারিত নোট বানাও" → needsSetup=true, setupLength="long_pdf". Never set it for slides/exam/chat.\n' +
          '3. needsOutline (outline review step before writing): true when the piece is large or structured enough that reviewing the structure first genuinely helps — long/detailed notes, multi-section documents, exam papers, slide decks with many slides, or when the user asks to see the plan/outline first ("আগে outline দেখাও"). false for short/simple pieces where writing directly is better ("সংক্ষেপে নোট বানাও", a one-page summary). Example: "বিস্তারিত নোট বানাও" → needsOutline=true. "ছোট করে সারাংশ বানাও" → needsOutline=false.\n' +
          'ORDER the app follows: clarify modal first (if needsClarify), then setup wizard (if needsSetup), then outline review (if needsOutline), then creation. Set the flags independently; a request may need several. When the message ANSWERS a pending clarify (continuesClarify=true), needsClarify=false always.\n' +
          'GOLDEN RULE: create ONLY when the user clearly asks to MAKE something. Greetings, small talk, thanks, opinions and questions are chat. When unsure between chat and create, choose chat — EXCEPT a bare topic phrase (a subject name with no greeting/question/verb, e.g. one topic word) is generic creation: create_pdf, explicitFormat null, hasTopic=true.\n' +
          'INTENTS:\n' +
          '1. chat — greeting/small talk ("হাই", "হাই কেমন আছো", "কি খবর", "আসসালামু আলাইকুম", "ধন্যবাদ", "hi", "kemon acho", "thanks", "bye"), a question ABOUT something ("স্লাইডে কি আছে?", "probability কী?", "MCQ কী?"), asking to explain/understand ("বুঝিয়ে দাও", "সহজ করে বোঝাও", "explain photosynthesis", "bujhiye daw"), a capability question with no topic ("তুমি কি pptx বানাতে পারো?"), or any conversation with nothing to make. A greeting PLUS a real request is NOT chat: "হাই, probability নিয়ে স্লাইড বানাও" = create_slides.\n' +
          '2. create_pdf — clearly make a NEW note/document/PDF/Word file/assignment/lab report ("probability-র উপর নোট বানাও", "একটা PDF তৈরি করো", "assignment likhe daw", "make notes on photosynthesis"). A generic "বানাও/make" with a topic but no format named ("photosynthesis নিয়ে বানাও") is also a creation; report explicitFormat null and the app applies the selected format afterwards (intent create_pdf is the generic creation intent). A bare topic phrase with no verb at all is the same generic creation.\n' +
          '3. create_slides — clearly make NEW slides/presentation/PowerPoint/PPTX/deck ("স্লাইড বানাও", "pptx তৈরি করো", "presentation baniye daw", "probability নিয়ে pptx বানাতে পারবে?", "make a deck on climate"). A creation request ending in "?" is still create, never chat.\n' +
          '4. exam — make a question paper/MCQ/OMR/exam set ("প্রশ্নপত্র বানাও", "20টা MCQ দাও", "OMR সহ পরীক্ষার প্রশ্ন তৈরি করো", "prosno potro banaw"). Exam is NOT a note: questions to answer = exam; material to read/study = create_pdf.\n' +
          '5. edit — change/fix/shorten/translate/remove part of the EXISTING document or deck ("এই পেজটা ঠিক করো", "স্লাইডের title বদলাও", "এটা ছোট করো", "fix page 2", "ei page ta thik koro").\n' +
          '6. add — append/insert NEW material into the existing document/deck ("আরো একটা উদাহরণ যোগ করো", "স্লাইডে আরো পয়েন্ট দাও", "add a conclusion").\n' +
          '7. convert_markdown — ONLY when a Markdown file is attached AND the user asks to turn that .md file into a PDF/document ("md থেকে PDF বানাও", "convert this markdown"). Without an attached .md, never choose this.\n' +
          'NEGATION is always chat: "স্লাইড বানিও না, শুধু বোঝাও", "PDF লাগবে না", "do not make a PDF, just explain", "slide banio na" — unless they then ask to make something else instead ("PDF বানিও না, স্লাইড বানাও" = create_slides, explicitFormat "slides").\n' +
          'ROMAN BANGLA counts the same as Bangla: banaw/baniye daw = বানাও, toiri koro = তৈরি করো, likhe daw = লিখে দাও, bujhiye daw = বুঝিয়ে দাও, kemon acho = কেমন আছো, dhonnobad = ধন্যবাদ.\n' +
          'EXAMPLES: "হাই কেমন আছো"→chat. "কি খবর তোমার"→chat. "probability কী"→chat. "সহজ করে বোঝাও"→chat. "probability নিয়ে নোট বানাও"→create_pdf. "একটা PDF বানাও"→create_pdf, hasTopic false. "probability নিয়ে স্লাইড বানাও"→create_slides, explicitFormat slides. "পানির চক্র নিয়ে একটা PDF বানাও"→create_pdf, explicitFormat pdf. "মাধ্যাকর্ষণ নিয়ে স্লাইড বানাও"→create_slides, explicitFormat slides. "মাটি"→create_pdf, explicitFormat null, hasTopic true. "photosynthesis নিয়ে বানাও"→create_pdf, explicitFormat null. "probability-র MCQ প্রশ্নপত্র বানাও"→exam. "এই নোটটা আরো সহজ করো"→edit. "শেষে একটা সারাংশ যোগ করো"→add. "hi, make slides on rivers"→create_slides.\n' +
          'MORE EXAMPLES: "স্লাইড বানিও না, বুঝিয়ে দাও"→chat. "PDF না, স্লাইড বানাও"→create_slides explicit slides. "note banio na, slide banaw"→create_slides. "এই নোট থেকে প্রশ্ন বানাও"→exam. "প্রশ্নগুলোর উত্তর নোট আকারে দাও"→create_pdf. "OMR শিট বানাও, প্রশ্ন লাগবে না"→exam examScope omr. "শুধু প্রশ্ন, OMR লাগবে না"→exam examScope questions. "আগের স্লাইডে একটা ছবি যোগ করো"→add. "title টা বদলে দাও"→edit (if deck/document exists). "ধন্যবাদ, এবার নোট বানাও"→create_pdf. "তুমি কেমন আছো? probability বুঝিয়ে দাও"→chat. Ambiguous bare "বানাও" with no topic/object→chat or creation hasTopic false only if context clearly implies making; when unsure choose chat.\n' +
          'CONTEXT:\n' + ctxLines.join('\n') },
        { role: 'user', content: _headTail(text, 1600) }
      ];
    } catch (e) { return _fallback('error'); }
    // One attempt = one model call + parse/normalize. Decision 2
    // first; on ANY failure (error/timeout/parse/lowconf) retry ONCE
    // with the writer model on the same key (v123). Still AI-decided.
    async function _attempt(cfg) {
      var _timer = null;
      var timeout = new Promise(function (_, reject) {
        _timer = setTimeout(function () { reject(new Error('decision timeout')); }, 12000);
      });
      var result;
      try {
        result = await Promise.race([
          callAIAPIRaw(messages, { modelConfig: cfg, forceJson: true, temperature: 0, fast: true, bypassThinkingCooldown: true, maxTokens: 500 }),
          timeout
        ]);
      } finally { clearTimeout(_timer); }
      var json = _parseDecisionJson(result && result.content);
      if (!json) return { failReason: 'parse' };
      json.intent = _normIntent(json.intent);
      if (_INTENTS.indexOf(json.intent) < 0) return { failReason: 'parse' };
      var _cv = json.confidence;
      var confidence = (typeof _cv === 'number') ? _cv
        : (typeof _cv === 'string' && /^\s*\d+(\.\d+)?\s*%?\s*$/.test(_cv)) ? parseFloat(_cv) : NaN;
      if (!isFinite(confidence) || confidence < 0 || confidence > 100) confidence = 0;
      else if (confidence > 1) confidence = confidence / 100;
      // Low-confidence decision = safe chat, never creation/clarify.
      if (confidence < 0.6) return { failReason: 'lowconf', confidence: confidence };
      var _pendingIntent = context.pendingClarify ? _normIntent(context.pendingClarify.intent) : null;
      var continues = !!(_bool(json.continuesClarify) && _pendingIntent && _INTENTS.indexOf(_pendingIntent) >= 0);
      var finalIntent = continues ? _pendingIntent : json.intent;
      if (finalIntent === 'convert_markdown' && !context.hasMarkdown) finalIntent = 'chat';
      if ((finalIntent === 'edit' || finalIntent === 'add') && !context.hasDocument && !context.hasDeck) finalIntent = 'chat';
      var isCreation = ['create_pdf', 'create_slides', 'exam'].indexOf(finalIntent) >= 0;
      var clarifyQuestion = (typeof json.clarifyQuestion === 'string' && json.clarifyQuestion.trim())
        ? json.clarifyQuestion.trim().slice(0, 300) : null;
      var clarifyOptions = Array.isArray(json.clarifyOptions)
        ? json.clarifyOptions.filter(function (o) { return typeof o === 'string' && o.trim(); })
            .map(function (o) { return o.trim().slice(0, 80); })
            .filter(function (o, i, arr) { var k=o.toLowerCase(); return arr.findIndex(function(x){return x.toLowerCase()===k;}) === i; }).slice(0, 5)
        : [];
      var _wantsClarify = !!(isCreation && !continues && _bool(json.needsClarify));
      var _needsClarify = !!(_wantsClarify && clarifyQuestion && clarifyOptions.length >= 2);
      var _clarifyInvalid = !!(_wantsClarify && !_needsClarify);
      return { decision: {
        intent: finalIntent,
        explicitFormat: (!continues && (finalIntent==='create_pdf'||finalIntent==='create_slides')) ? _normFormat(json.explicitFormat) : null,
        continuesClarify: continues,
        hasTopic: _bool(json.hasTopic),
        needsClarify: _needsClarify,
        clarifyInvalid: _clarifyInvalid,
        clarifyQuestion: _needsClarify ? clarifyQuestion : null,
        clarifyOptions: _needsClarify ? clarifyOptions : [],
        needsSetup: !!(finalIntent === 'create_pdf' && _bool(json.needsSetup)),
        setupLength: finalIntent === 'create_pdf' ? _normLength(json.setupLength) : null,
        setupLanguage: finalIntent === 'create_pdf' ? _normLang(json.setupLanguage) : null,
        needsOutline: !!(isCreation && _bool(json.needsOutline)),
        continuesOutline: !!(_bool(json.continuesOutline) && context.pendingOutline),
        examScope: finalIntent === 'exam' ? _normScope(json.examScope) : null,
        confidence: confidence,
        source: 'decision', reason: null
      } };
    }
    var attempts = [];
    if (primaryCfg) attempts.push(primaryCfg);
    var retryCfg = writerDecisionConfig();
    if (retryCfg && (!primaryCfg || retryCfg.modelId !== primaryCfg.modelId)) attempts.push(retryCfg);
    var lastReason = 'unavailable', lastModel = null;
    for (var ai = 0; ai < attempts.length; ai++) {
      var cfg = attempts[ai];
      lastModel = cfg.modelId;
      try {
        var out = await _attempt(cfg);
        if (out && out.decision) {
          out.decision.modelUsed = cfg.modelId;
          out.decision.retryUsed = ai > 0 || !primaryCfg;
          return _recordDecision(out.decision);
        }
        lastReason = (out && out.failReason) || 'parse';
        if (ai === 0 && primaryCfg) _routeFailUntil = Date.now() + 15000;
        console.warn('[Decision] attempt failed (' + cfg.modelId + '): ' + lastReason);
      } catch (e) {
        if (_isCancelledError(e)) {
          var cancelled = _fallback('cancelled', cfg.modelId);
          cancelled.source = 'cancelled';
          return _recordDecision(cancelled);
        }
        lastReason = /timeout/i.test(String(e && e.message || '')) ? 'timeout' : 'error';
        if (ai === 0 && primaryCfg) _routeFailUntil = Date.now() + 60000;
        console.warn('[Decision] attempt failed (' + cfg.modelId + '):', e && e.message);
      }
    }
    return _fallback(lastReason, lastModel);
  };

  // ===== FORMAT APPLICATION (v122 redesign) =====
  // The decision model classified the message alone; the app now
  // applies the user's format selection to GENERIC creation only:
  //  - explicitFormat named in the message wins over toggle, starter
  //    and restored mode, both directions;
  //  - generic creation (explicitFormat null) takes the starter pick,
  //    else the toggle/restored/creationMode format;
  //  - exam starter forces exam for a generic/bare-topic request;
  //  - explain starter and greeting/question/explain (chat) stay chat;
  //  - decision fallback: plain chat, fresh pick or restored alike
  //    (v123 — fallback forcing was the explicit-format bug).
  // Pure function, no keyword heuristics: routing stays decision-only.
  var _MANUAL_INTENT = {
    note: 'create_pdf', slides: 'create_slides', explain: 'chat',
    'exam-generic': 'exam', 'exam-mcq': 'exam',
    'exam-creative': 'exam', 'exam-mixed': 'exam',
    'toggle-pdf': 'create_pdf', 'toggle-slides': 'create_slides',
    'toggle-pdf-restored': 'create_pdf', 'toggle-slides-restored': 'create_slides'
  };
  // manual: { starterKind, toggleKind, creationMode } — all optional.
  window.paperlyApplyFormatChoice = function (decision, manual) {
    manual = manual || {};
    var d = Object.assign({}, decision || {});
    if (d.source === 'cancelled' || d.continuesClarify) {
      return { decision: d, intent: d.intent || 'chat', format: null, forcedIntent: null };
    }
    var starterIntent = _MANUAL_INTENT[String(manual.starterKind || '')] || null;
    var toggleIntent = _MANUAL_INTENT[String(manual.toggleKind || '')] || null;
    var modeIntent = manual.creationMode === 'slides' ? 'create_slides' : 'create_pdf';
    var pickedIntent = starterIntent || toggleIntent || modeIntent;
    var pickedFormat = pickedIntent === 'create_slides' ? 'slides' : 'pdf';
    var intent = d.intent || 'chat';
    var format = null, forced = null;

    if (d.explicitFormat === 'pdf' || d.explicitFormat === 'slides') {
      // Named in the message: final, whatever is selected in the app.
      format = d.explicitFormat;
      intent = format === 'slides' ? 'create_slides' : 'create_pdf';
    } else if (intent === 'exam' || intent === 'edit' || intent === 'add' ||
               intent === 'convert_markdown') {
      // Different request recognised from the message itself: keep it.
    } else if (intent === 'create_pdf' || intent === 'create_slides') {
      // Generic creation: exam starter forces exam; otherwise the
      // starter/toggle/mode format applies; explain starter stays
      // chat for a generic request (explicit format above still wins).
      if (starterIntent === 'exam') { intent = 'exam'; forced = 'exam'; }
      else if (starterIntent === 'chat') { intent = 'chat'; format = null; }
      else { format = pickedFormat; intent = pickedIntent; }
    } else { // chat: greeting/question/explain/negation
      // Fallback = plain chat (Tamim rule, v123): a fresh pick must
      // NOT force creation when no decision arrived — that forcing
      // turned explicit opposite-format requests into toggle-format
      // files and skipped the PDF wizard. The honest fallback notice
      // in chat covers creation-looking messages.
    }
    if (intent !== (decision && decision.intent)) d.manualOverride = true;
    d.intent = intent;
    d.needsSetup = intent === 'create_pdf';
    if (intent === 'exam' && !d.examScope) d.examScope = 'exam';
    if (forced) d.manualOverride = true;
    return { decision: d, intent: intent, format: format, forcedIntent: forced };
  };
  // PDF fine-tune wizard: exactly once per fresh PDF creation request.
  // Clarify first (wizard on the answer turn), exam and outline
  // continuation skip, an already-shown wizard in this chain skips.
  // Stale outlines/setupDoneChain are cleared by the app on a fresh
  // request before this gate is asked (v122).
  window.paperlyShouldShowPdfWizard = function (o) {
    o = o || {};
    return o.intent === 'create_pdf' && !o.examDecision &&
      !o.needsClarify && !o.isContinuation && !o.setupDoneChain;
  };

  // Honest Bangla explanation for "creation did not start" chat replies.
  // Routing is unchanged (fallback = chat only); the user must still
  // understand why, and what to do — including OpenAI/Anthropic-only
  // users, whose chat works but who have no Gemini decision key.
  window.paperlyDecisionFallbackNotice = function (decision) {
    var reason = decision && decision.reason;
    var chip = 'অথবা উপরের PDF/স্লাইড toggle-এ (বা নতুন session-এর “নোট / PDF” / “স্লাইড” chip-এ) format বেছে topic-টা আবার পাঠাও।';
    if (reason === 'no-gemini-key') {
      return 'PDF/Slide তৈরি শুরু হয়নি, কারণ তৈরির সিদ্ধান্ত নেওয়ার জন্য Gemini API key পাওয়া যায়নি। ' +
        'তোমার অন্য model (যেমন OpenAI/Anthropic) দিয়ে chat চলতে পারে, কিন্তু লিখে পাঠানো অনুরোধ থেকে PDF/Slide শুরু করতে ' +
        'সেটিংস → API key-তে একটা Gemini key বসাও। ' + chip;
    }
    if (reason === 'opted-out' || reason === 'decision-disabled') {
      return 'PDF/Slide তৈরি শুরু হয়নি, কারণ Paperly-র সিদ্ধান্ত নেওয়ার model-টা বন্ধ করা আছে। ' +
        'সেটিংসে model control চালু করো, অথবা ' + chip.charAt(0).toLowerCase() + chip.slice(1);
    }
    if (reason === 'lowconf') {
      return 'PDF/Slide তৈরি শুরু হয়নি, কারণ তোমার অনুরোধটা কোন format-এ বানাতে হবে তা যথেষ্ট নিশ্চিতভাবে বোঝা যায়নি। ' +
        '“PDF নোট তৈরি করো: <topic>” বা “স্লাইড তৈরি করো: <topic>” এভাবে স্পষ্ট করে আবার পাঠাও, ' + chip;
    }
    return 'PDF/Slide তৈরি শুরু হয়নি, কারণ সিদ্ধান্ত নেওয়ার model-টা এইবার উত্তর দিতে পারেনি ' +
      '(Gemini key, quota বা network-এর সমস্যা হতে পারে)। সেটিংস → API key-তে Gemini key-টা ঠিক আছে কিনা দেখে আবার চেষ্টা করো, ' + chip;
  };

  // False-creation-claim guard for chat replies: the chat model must
  // never announce a file the app did not verify. Sentence-level: drop
  // claim sentences, keep any real explanation. Caller only applies
  // this when no verified document/deck exists.
  // Completion claims only: "তৈরি করা হয়েছে / হয়ে গেছে / করে দিলাম",
  // "বানানো হয়ে গেছে", object + রেডি/সম্পন্ন, download/editor
  // pointers, English created/ready. Capability and explanation stay:
  // "PDF বানাতে পারি", "খাবার তৈরি হয়", "তৈরি করা হয়" never match
  // (হয়/পারি/করতে are not completion forms).
  var _CLAIM_RE = new RegExp([
    '(তৈরি|বানানো)\\s*(করা\\s*)?(হয়েছে|হয়ে\\s*গেছে|হয়ে\\s*গেল|হলো|শেষ|সম্পন্ন)',
    'তৈরি\\s*(করলাম|করে\\s*(দিলাম|দিয়েছি|দিচ্ছি|ফেললাম|ফেলেছি|রেখেছি))',
    'বানিয়ে\\s*(দিলাম|দিয়েছি|দিচ্ছি|ফেললাম|ফেলেছি|রেখেছি)',
    '(নোট|স্লাইড|ডেক|ডকুমেন্ট|প্রশ্নপত্র|ফাইল|pdf|pptx|deck|slide|note|document)[^।.!?\\n]{0,30}(রেডি|সম্পন্ন|হয়ে\\s*গেছে)',
    'রেডি\\s*(আছে|হয়ে\\s*গেছে|হলো)',
    '(download|ডাউনলোড)\\s*(করো|করে\\s*নাও|করতে\\s*পারবে|বাটন|button)',
    'canvas-এ|editor-এ\\s*(দেখো|দেখতে\\s*পাবে|আছে|পাবে|পাচ্ছো)',
    'slide\\s*view-তে\\s*(দেখো|দেখতে\\s*পাবে|আছে)',
    '\\b(pdf|slide|deck|note|document|presentation|pptx)\\b[^.!?।]{0,40}\\b(ready|created|generated|done|complete|prepared)\\b',
    '\\b(created|generated|made|prepared)\\b[^.!?।]{0,40}\\b(pdf|slide|deck|note|document|presentation|pptx)\\b',
    '\\b(has been|have been|is now|are now)\\s+(created|generated|ready|done|complete)\\b',
    "i'?ve\\s+(created|generated|made|prepared)\\b",
    'download\\s+(it|the|your)\\b'
  ].join('|'), 'i');
  window.paperlyStripFalseCreationClaims = function (text) {
    var raw = String(text || '');
    if (!_CLAIM_RE.test(raw)) return { text: raw, stripped: false };
    // Sentence-level within each line, so lists/paragraphs survive.
    var keptLines = raw.split('\n').map(function (line) {
      var parts = line.match(/[^।.!?]+[।.!?]?/g) || [line];
      return parts.filter(function (part) {
        return part.trim() && !_CLAIM_RE.test(part);
      }).join(' ').trim();
    }).filter(function (line) { return line.trim(); });
    return { text: keptLines.join('\n').trim(), stripped: true };
  };
  window.paperlyHasCreationClaim = function (text) {
    return _CLAIM_RE.test(String(text || ''));
  };
})();
