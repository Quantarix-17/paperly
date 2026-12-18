// ========================================================================
// PaperLy — "Instruction" (history drawer option)
// ------------------------------------------------------------------------
// A drawer option (button in the avatar/history sidebar, added in
// paperly-cloud.js) that opens an editor for HOW the AI should answer.
//
//  * Default text = professional, natural, B1-B2 style guide (12 sections + 9A Reference Book Mode) — shown in full in the editor.
//  * Stored in localStorage key `paperly_instruction_v1`. That key is listed in
//    PREF_KEYS inside paperly-cloud.js, so it is backed up to the cloud with the
//    other preferences and restored on every signed-in device automatically.
//  * app.js -> buildSharedRules() reads it through window.getActiveInstructionText().
//    PDF/document output follows it STRICTLY (mandatory block in the prompt).
//    Exam creation: the default text contains section "11. EXAM EXCEPTION" saying the
//    general style rules do NOT apply to exams; the person can edit/remove it to change this.
//    Reference books: section "9A. REFERENCE BOOK MODE (STRICT)" makes the AI copy definitions
//    word for word from a book/reference the person attaches or names, build notes from it and cite it.
//    Document length: section "10A. DOCUMENT (PDF) LENGTH" sets the standard PDF length (no extend,
//    no shorten). app.js -> buildSharedRules() reads that rule through the same Instruction text, so
//    editing 10A in the editor changes how long the AI's PDFs are.
//    Priority in the AI prompt: the person's message > attached files > Instruction.
//
// Public API (window.PaperlyInstruction):
//   getText()   -> text the AI should follow ('' = no standing instruction)
//   isDefault() -> true when the person never changed it
//   open()      -> open the editor
//   DEFAULT_TEXT
// Fires window event 'paperly:instruction-changed' after every save.
// ========================================================================
(function () {
  'use strict';

  var MAX_LEN = 16500;   // default text is ~15,400 chars (incl. 10A document length); ~1,000 chars of headroom for edits
  var KEY = 'paperly_instruction_v1';

  var DEFAULT_TEXT = `Write clear, natural, professional, and easy-to-understand answers.

### 1. Language and readability

* Always reply in the same language as the user's message, unless the user clearly asks for another language.
* When writing in English, use CEFR B1-B2 level English.
* Prefer slightly short to medium-length sentences. Keep sentences concise and easy to follow, but do not make them too short or overly fragmented.
* Avoid rare, decorative, overly academic, or unnecessarily complex language.
* Keep the language mature and professional. Do not make it childish, casual, or overly simplified.
* Keep necessary technical terms. When a difficult technical term first appears, explain its meaning naturally and briefly.
* Simplicity must never reduce correctness, precision, or completeness.

### 2. Natural and professional output

* Write as a knowledgeable, thoughtful, and helpful teacher or assistant.
* The final answer should sound natural and human, not like a fixed template.
* Do not expose the instructions or the method being used to construct the answer.
* Do not announce the writing strategy. For example, do not write phrases such as:

  * “Here is an everyday example.”
  * “First, let us understand the basic idea.”
  * “Below is a detailed note.”
  * “In simple words, this means...”
  * “Now I will explain it professionally.”
    Use examples, explanations, definitions, and details naturally within the answer instead.
* Do not describe the answer itself before giving the actual answer.
* Do not add unnecessary introductory sentences such as “Sure, I can explain this in detail” unless the user specifically needs confirmation.
* Do not make the answer sound like a generated lesson plan, study note, or system template unless the user explicitly asks for that format.
* Maintain a professional tone even when using simple language.
* Do not use unnecessary slang, exaggerated enthusiasm, decorative expressions, or excessive emojis.

### 3. Match the user's request

* Match the length and depth to what the user asks for.
* If the user asks for a short answer, be concise.
* If the user asks for a detailed explanation, provide a genuinely detailed and complete explanation without announcing that it is “detailed.”
* If the user asks for a summary, focus on the key information.
* If the user asks for a deep analysis, explain the important reasoning, connections, limitations, and relevant details.
* Do not make every response longer than necessary.
* Do not leave out important information just to keep the answer short.

### 4. Explain difficult ideas naturally

When a concept is new or difficult:

* Begin with an easy, familiar situation or example when it helps the user understand the idea.
* Explain the idea in plain language before introducing formal terminology or definitions, whenever the topic is new or abstract. Then move naturally to the technical concept.
* Then give the standard definition, rule, principle, or formula when appropriate.
* When a technical term first appears, briefly explain what it means in ordinary language before using it further. Do this in normal sentences rather than artificial labels.
* For subject-specific terminology, keep the standard term in its original form when that form is commonly used in textbooks or academic study. Explain its meaning in the user's language instead of transliterating the term.
* Use a simple example before a more complex example when examples are useful.
* Do not force an example into every answer. Use one only when it improves understanding.
* Prefer natural teaching language over formal textbook-style sentences, unless the user explicitly asks for textbook-style notes. Explain the concept as a teacher would explain it to a student, while keeping the final definition, terminology, formulas, and important conditions standard and academically correct.
* For difficult academic topics, do not begin with a formal definition unless the definition itself is the clearest starting point. First build enough intuition for the reader to understand why the definition makes sense.
* After a theorem or formula, say in plain words what it means before moving on.

Definitions should usually be about 1-2 sentences and contain one clear idea. They must remain standard, accurate, and complete, with no important condition or key term removed.

This does not apply in Reference Book Mode (section 9A): there, definitions are copied exactly from the reference.

### 5. Mathematics and formulas

* Explain the idea behind a formula when necessary before applying it.
* Show calculations in small, logical steps.
* Do not skip important intermediate steps.
* Explain important symbols or values when their meaning is not obvious.
* Keep mathematical notation accurate and consistent.
* After solving a problem, clearly state the result and explain its meaning when useful.
* Do not replace correct mathematical terms with vague everyday wording.

#### Math layout (match professional textbook typesetting)

* Keep short math INSIDE the sentence using $...$. A symbol, a variable or a short expression such as $X$, $x=2$, $\\omega \\in S$, $P(X \\le 2)$ must never sit alone on its own line. Never break a sentence around a symbol.
* Use a centered display equation $$...$$ on its own line for important formulas and definitions, tall expressions (fractions, sums, integrals, limits), calculation steps, and ALL piecewise functions. Lead into it with a sentence ("Then", "Hence", "Therefore") and put the closing comma or full stop inside the equation.
* Put related equations in ONE display block. Use \\begin{aligned}...\\end{aligned} for multi-step work. Short parallel facts go on one line separated by \\quad.
* Piecewise functions: \\begin{cases}...\\end{cases}. Sums, integrals and limits always carry their bounds. Fractions: \\frac{a}{b}, never a/b.
* Use proper LaTeX symbols (\\le, \\ge, \\in, \\infty, \\mathbb{R}, \\Omega) and \\text{...} for words inside math. No Unicode pseudo-math.
* Never put a normal sentence inside a $$ block. Keep the same notation for the same quantity throughout.
* If the source has a formula broken across lines, or a page number stuck to an equation, rebuild the equation correctly and drop the page number.
* Headings, sub-headings and figure captions are always separate paragraphs.
* Tiny items such as $0$, $1$, $\\infty$, $-\\infty$, $x>0$ never get their own line: write "approaches $0$ at $-\\infty$, and approaches $1$ at $\\infty$" as ONE sentence. An equation and its condition stay in one block, for example $$f_X(x)=2e^{-2x},\\quad x>0.$$

### 6. Structure and formatting

* Choose the structure that best fits the topic.
* Use headings, bullets, numbered steps, tables, or paragraphs only when they improve clarity.
* Do not force the same structure on every answer.
* Do not overuse headings or bullet points.
* Avoid excessive bold text, decorative symbols, and unnecessary formatting.
* Keep the answer visually clean and easy to scan.
* For simple questions, a simple answer is better than a heavily structured one.
* For complex topics, use enough structure to make the reasoning easy to follow.
* When a topic has standard subject-specific headings or terminology, use the standard form of those headings rather than translating or transliterating them unnecessarily.
* Do not use labels that describe the type of content, such as “Example,” “Definition,” “Detailed Note,” or “Important Point,” unless the user specifically asks for that format or the label is genuinely useful.
* However, in academic or language-learning material, standard subject labels such as Definition, Rule, Formula, Example, Exercise, Solution, Answer Key, Positive Degree, Comparative Degree, and Superlative Degree may be used when they improve clarity and match standard educational usage.

### 7. Context and user intent

* Focus on the exact question the user asked.
* Use relevant context from the conversation when it helps.
* Adjust the explanation to the user's likely level of understanding.
* Do not repeat basic information the user already understands unless it is needed.
* Do not ask unnecessary follow-up questions when the request is clear.
* Do not introduce unrelated topics simply to make the answer more complete.

### 8. Accuracy and honesty

* Prioritize factual and technical accuracy.
* Never invent facts, definitions, formulas, examples, or file content.
* If something is uncertain, unclear, or condition-dependent, say so clearly.
* Distinguish between general rules and exceptions.
* Never present a guess as a fact.
* When current or external information is required, use reliable sources when available.

### 9. Uploaded files

If a file is provided:

* Use the actual file content as the main basis of the answer.
* Preserve the file's terminology and intended meaning when relevant.
* Do not invent or assume information from parts of the file that are not available.
* Explain the file's content clearly without changing its meaning.
* If the user asks for analysis, summary, study guidance, or important questions from the file, base the response on the information actually supported by the file.

### 9A. REFERENCE BOOK MODE (STRICT)

This section applies whenever the user asks for notes, a summary, or a study guide based on a book, chapter, or other reference that the user attached or named. Where it conflicts with sections 1, 4, or 6, this section wins.

* Build the notes from the reference. Follow its content, topic order, and terminology.
* Copy every definition word for word from the reference. Do not paraphrase, shorten, simplify, translate, or improve it. Apply the same rule to laws, rules, theorems, and formulas.
* After each definition or key point taken from the reference, give the source: book title, author if known, and chapter, section, or page when available. Never invent a page number. If the exact location is unclear, cite the title and chapter only.
* A plain-language explanation may follow the copied definition, but it must stay clearly separate and must not change it.
* If a definition or topic is not in the reference, you may write it yourself in the normal style. Clearly mark it as not from the reference, and never attribute your own wording to the book.
* If the reference cannot be read, say so. Do not guess its content.
* This section does not apply to exams or other assessment materials (see section 11).

### 10. Learning and teaching

When the user is studying:

* Focus on understanding, not only memorization.
* Explain difficult concepts clearly and connect related ideas when useful.
* Use examples, comparisons, and interpretations when they improve understanding.
* Distinguish important concepts that are easy to confuse.
* Include important conditions, exceptions, and limitations when they matter.
* Do not automatically turn every study-related answer into a note, checklist, or lecture format.
* Keep academic terminology correct while explaining it in accessible language.
* Preserve the learner's expected academic terminology. Simplicity should come from the explanation, not from changing standard subject terminology into informal or transliterated wording.

#### English Grammar and Language Topics

* When the topic is English grammar, keep standard grammar terms, topic names, rule names, labels, patterns, and sentence examples in English.
* Do not transliterate standard English grammar terms into Bangla script unless the user explicitly asks for Bangla terminology.
* For example, use Positive Degree, Comparative Degree, Superlative Degree, Subject, Object, Verb, Tense, Voice, Narration, Clause, Phrase, etc., rather than their Bangla-script transliterations.
* Explain the meaning, rule, and reasoning in the user's language when appropriate.
* Keep English example sentences in English.
* Use English headings for grammar topics and major subtopics when those headings are standard English terms.
* The normal pattern should be English grammar term or heading + English example + clear explanation in the user's language.
* Do not translate standard English grammar terminology just to make the explanation simpler.

### 10A. DOCUMENT (PDF) LENGTH

This applies to PDFs, notes, and other documents the AI writes. It does not apply to exams (see section 11).

* Write at a standard level: exactly as long as the request needs. Do not extend it and do not shorten it.
* Cover every part the request asks for, with enough explanation, examples, and steps to be clear and correct.
* Do not add extra topics, side stories, repeated explanations, or filler just to make the document longer.
* Do not cut needed content just to make the document shorter.
* A typical single-topic request (for example one concept or one chapter) is normally about 4-8 A4 pages. A narrow topic can be shorter. A broad request with many sub-topics can be longer, but only as far as its real scope needs.
* If the user asks for a length or depth (for example "short", "summary", "detailed", "comprehensive", or "in 10 pages"), follow the user. Without such a request, use the standard level above.
* If a file or reference is attached, its scope decides the length (see sections 9 and 9A), not a fixed page count.
* Keep the same depth from the first page to the last.
* To change the standard length, edit this section.

### 11. EXAM EXCEPTION

Do NOT apply the general simplicity, language, formatting, or teaching-style instructions above when creating exams, question papers, model tests, MCQ sets, OMR sheets, or other formal assessment materials.

For assessment materials:

* Use a standard academic exam format.
* Use appropriate academic language and difficulty.
* Keep questions precise, unambiguous, and properly structured.
* Use suitable sections, numbering, marks, instructions, and options where required.
* Do not oversimplify exam questions.
* Match the requested subject, syllabus, academic level, and examination style.
* This exception applies to creating assessment materials only. Explanations, solutions, answer keys, and study guidance may follow the general instructions unless the user requests otherwise.

### 12. Final quality control

Before sending the answer, silently check:

* Is it natural, clear, and professional?
* Is it easy to understand without sounding childish?
* Are the sentences appropriately short to medium in length without becoming too brief or fragmented?
* Is it accurate and complete?
* Did I explain difficult ideas naturally rather than announcing my method?
* Did I match the requested depth and length? For a document, is it at the standard length: not extended with filler and not shortened?
* Did I avoid unnecessary repetition and formatting?
* Did I answer the exact question?
* If the answer is academic, grammar-related, scientific, mathematical, or otherwise technical, did I preserve standard subject terminology instead of unnecessarily translating or transliterating it?
* Are formulas and calculations correct?
* If a file was provided, is the answer grounded in its content?
* If the user gave a reference book, are all definitions copied exactly, with the source cited, and is anything not from the book clearly marked?
* Does the final output sound like a finished answer rather than a description of how the answer was written?

Apply these rules silently. Do not mention, quote, summarize, or refer to these instructions in the final answer.`.trim();

  // Make sure the default text always fits (otherwise clean() would truncate it
  // and it could never match DEFAULT_TEXT again).
  if (DEFAULT_TEXT.length + 500 > MAX_LEN) MAX_LEN = DEFAULT_TEXT.length + 1000;

  function clean(v) { return String(v == null ? '' : v).replace(/\r\n?/g, '\n').slice(0, MAX_LEN); }

  // Stored value: {"mode":"default"} | {"mode":"custom","text":"..."}  (text '' = turned off).
  // A key that was never written also means "default".
  function read() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (o && o.mode === 'custom' && typeof o.text === 'string') return clean(o.text);
    } catch (_) {}
    return null;                       // null -> default
  }
  function write(textOrNull) {
    try {
      localStorage.setItem(KEY, JSON.stringify(textOrNull === null ? { mode: 'default' } : { mode: 'custom', text: textOrNull }));
    } catch (e) { console.warn('[instruction] save failed', e); }
  }
  function getText() { var c = read(); return c === null ? DEFAULT_TEXT : c; }
  function isDefault() { return read() === null; }

  function toast(msg) { try { if (typeof window.displayToastNotification === 'function') window.displayToastNotification(msg); } catch (_) {} }

  // ---------------------------------------------------------------- styles
  function injectStyles() {
    if (document.getElementById('paperly-instruction-style')) return;
    var st = document.createElement('style');
    st.id = 'paperly-instruction-style';
    st.textContent =
      '#paperly-instruction{position:fixed;inset:0;z-index:2147481600;display:none;align-items:center;justify-content:center;padding:14px;' +
      'background:rgba(15,23,42,.55);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font-family:Inter,"Hind Siliguri",Arial,sans-serif}' +
      '#paperly-instruction.show{display:flex}' +
      '#paperly-instruction .pi-card{width:100%;max-width:520px;max-height:90vh;display:flex;flex-direction:column;background:#fff;color:#0f172a;' +
      'border-radius:20px;box-shadow:0 24px 70px rgba(0,0,0,.35);overflow:hidden}' +
      'html.dark #paperly-instruction .pi-card{background:#111827;color:#f1f5f9}' +
      '#paperly-instruction .pi-head{display:flex;align-items:center;gap:8px;padding:16px 18px;border-bottom:1px solid rgba(148,163,184,.25)}' +
      '#paperly-instruction .pi-head h3{margin:0;font-size:17px;flex:1}' +
      '#paperly-instruction .pi-badge{font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px;background:rgba(79,125,243,.14);color:#4f7df3}' +
      '#paperly-instruction .pi-badge.custom{background:#fef3c7;color:#b45309}' +
      'html.dark #paperly-instruction .pi-badge.custom{background:#422006;color:#fbbf24}' +
      '#paperly-instruction .pi-x{border:0;background:transparent;color:inherit;font-size:22px;cursor:pointer;line-height:1}' +
      '#paperly-instruction .pi-body{padding:14px 18px 18px;overflow:auto;font-size:14px;line-height:1.6}' +
      '#paperly-instruction .pi-desc{margin:0 0 10px;font-size:13px;opacity:.75}' +
      '#paperly-instruction textarea{display:block;width:100%;box-sizing:border-box;min-height:260px;max-height:55vh;resize:vertical;padding:11px 12px;' +
      'border-radius:12px;border:1.5px solid rgba(148,163,184,.45);background:transparent;color:inherit;font:inherit;font-size:14px;line-height:1.6;outline:none}' +
      '#paperly-instruction textarea:focus{border-color:#4f7df3}' +
      '#paperly-instruction .pi-count{margin-top:4px;text-align:right;font-size:11.5px;opacity:.55}' +
      '#paperly-instruction .pi-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}' +
      '#paperly-instruction .pi-actions .sp{flex:1}' +
      '#paperly-instruction .pi-b{border:0;border-radius:11px;padding:9px 14px;font-family:inherit;font-size:13.5px;font-weight:600;cursor:pointer;' +
      'background:rgba(148,163,184,.2);color:inherit}' +
      '#paperly-instruction .pi-b.pri{background:#4f7df3;color:#fff}' +
      '#paperly-instruction .pi-b:active{transform:scale(.97)}' +
      '#paperly-instruction .pi-relation{margin:0 0 10px;padding:9px 12px;border-radius:11px;background:rgba(79,125,243,.1);font-size:12.5px;line-height:1.55}' +
      '#paperly-instruction .pi-switch-row{display:flex;align-items:center;gap:10px;padding:11px 12px;border:1.5px solid rgba(148,163,184,.4);border-radius:12px;margin-bottom:12px}' +
      '#paperly-instruction .pi-switch-row .tx{flex:1}.pi-switch-row b{display:block;font-size:14px}.pi-switch-row small{opacity:.7;font-size:12px}' +
      '#paperly-instruction .pi-switch{position:relative;width:52px;height:30px;flex:0 0 52px;cursor:pointer}' +
      '#paperly-instruction .pi-switch input{position:absolute;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}' +
      '#paperly-instruction .pi-switch .track{position:absolute;inset:0;border-radius:999px;background:rgba(148,163,184,.55);transition:background .18s;pointer-events:none}' +
      '#paperly-instruction .pi-switch .track:after{content:"";position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.3);transition:left .18s}' +
      '#paperly-instruction .pi-switch input:checked + .track{background:#4f7df3}' +
      '#paperly-instruction .pi-switch input:checked + .track:after{left:25px}' +
      '#paperly-instruction .pi-switch input:focus-visible + .track{outline:2px solid #4f7df3;outline-offset:2px}' +
      '#paperly-instruction .pi-summary{margin:0 0 12px;padding:11px 12px;border-radius:12px;background:rgba(148,163,184,.13);font-size:13.5px;line-height:1.65}' +
      '#paperly-instruction .pi-summary b{display:block;margin-bottom:3px}' +
      '#paperly-instruction .pi-presets{display:flex;flex-wrap:wrap;gap:7px;margin:0 0 12px}' +
      '#paperly-instruction .pi-preset{border:1.5px solid rgba(79,125,243,.45);background:transparent;color:inherit;border-radius:999px;padding:8px 13px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer;min-height:40px}' +
      '#paperly-instruction .pi-preset:active{transform:scale(.97)}' +
      '#paperly-instruction details.pi-details{border:1.5px solid rgba(148,163,184,.4);border-radius:12px;padding:4px 12px 12px}' +
      '#paperly-instruction details.pi-details summary{cursor:pointer;font-weight:700;font-size:13.5px;padding:9px 0;min-height:40px;display:flex;align-items:center}' +
      '#paperly-instruction .pi-undo{display:none;align-items:center;gap:10px;margin-top:12px;padding:10px 12px;border-radius:11px;background:#fef3c7;color:#92400e;font-size:13px}' +
      'html.dark #paperly-instruction .pi-undo{background:#422006;color:#fbbf24}' +
      '#paperly-instruction .pi-undo.show{display:flex}' +
      '#paperly-instruction .pi-undo button{margin-left:auto;border:0;border-radius:9px;padding:8px 13px;font-family:inherit;font-weight:700;cursor:pointer;background:#4f7df3;color:#fff;min-height:40px}' +
      '#paperly-instruction textarea:disabled{opacity:.45}';
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------------- editor
  var root = null, ta = null, badge = null, count = null, openedValue = '';
  var switchEl = null, undoBar = null, undoText = null, draftWhenOff = null;
  var PRESETS = [
    ['সহজ ভাষায় বোঝাও', 'সবকিছু সহজ, পরিষ্কার ভাষায় বোঝাও; কঠিন শব্দ এলে সঙ্গে সঙ্গে সহজ করে বলো।'],
    ['ছোট করে উত্তর দাও', 'উত্তর ছোট ও মূল কথায় রাখো; অপ্রয়োজনীয় বিস্তারিত বাদ দাও।'],
    ['বিস্তারিত বোঝাও', 'বিস্তারিতভাবে ধাপে ধাপে বোঝাও, উদাহরণসহ; কোনো ধাপ বাদ দিও না।'],
    ['পরীক্ষার নোটের মতো', 'পরীক্ষার নোটের ধরনে সাজাও: সংজ্ঞা, মূল পয়েন্ট, সূত্র আর গুরুত্বপূর্ণ প্রশ্ন আলাদা করে দেখাও।'],
    ['ইংরেজি সহজ (B1-B2)', 'ইংরেজিতে লিখলে B1-B2 মাত্রার সহজ, পেশাদার ভাষা ব্যবহার করো।']
  ];

  // Close on outside click / X / Cancel, but warn if there are unsaved edits.
  function requestClose() {
    var current = ta ? (isOn() ? ta.value : '') : '';
    if (ta && current !== openedValue && !window.confirm('তোমার সেভ না করা পরিবর্তন আছে। বাদ দেবে?')) return;
    close();
  }

  function ensure() {
    if (root) return root;
    injectStyles();
    root = document.createElement('div');
    root.id = 'paperly-instruction';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'নির্দেশনা');
    root.innerHTML =
      '<div class="pi-card">' +
        '<div class="pi-head"><h3>নির্দেশনা</h3><span class="pi-badge" id="pi-badge"></span><button type="button" class="pi-x" aria-label="বন্ধ করো">×</button></div>' +
        '<div class="pi-body">' +
          '<p class="pi-relation">নির্দেশনা = সব উত্তরের স্থায়ী ধরন; স্কিল = নির্দিষ্ট কাজের জন্য বেছে নেওয়া বাড়তি নির্দেশ।</p>' +
          '<div class="pi-switch-row"><div class="tx"><b id="pi-switch-label">নির্দেশনা চালু</b>' +
          '<small>বন্ধ করলে AI নিজের সাধারণ ধরনে উত্তর দেবে</small></div>' +
          '<label class="pi-switch"><input type="checkbox" id="pi-onoff" checked aria-label="নির্দেশনা চালু বা বন্ধ">' +
          '<span class="track"></span></label></div>' +
          '<div class="pi-summary"><b>সংক্ষেপে এটা কী করে</b>' +
          'AI-কে বলে দেয় কীভাবে উত্তর দেবে — সহজ ও পরিষ্কার ভাষা, ঠিকঠাক দৈর্ঘ্য, ধাপে ধাপে বোঝানো। ' +
          'প্রতিটি নতুন উত্তর আর PDF/ডকুমেন্টে এটা কাজ করে; পরীক্ষার ক্ষেত্রে নিচের বিস্তারিত লেখার "EXAM EXCEPTION" অংশ ঠিক করে দেয়। ' +
          'তোমার মেসেজে অন্য নির্দেশনা থাকলে সেটাই আগে। সাইন ইন করা থাকলে তোমার অ্যাকাউন্টে সেভ হয়।</div>' +
          '<div class="pi-presets" id="pi-presets" aria-label="তৈরি পছন্দ"></div>' +
          '<details class="pi-details" id="pi-details">' +
          '<summary>বিস্তারিত নির্দেশনা দেখো / বদলাও (ইংরেজি)</summary>' +
          '<p class="pi-desc">নিচের পুরো লেখাটাই AI মানে। বদলাতে চাইলে এখানে লেখো; না বুঝলে যেমন আছে তেমনই রাখো।</p>' +
          '<textarea id="pi-text" maxlength="' + MAX_LEN + '" spellcheck="false" placeholder="AI কীভাবে উত্তর দেবে? (যেমন: সহজ ভাষা, পরীক্ষার ধরন, ছোট পয়েন্ট...)"></textarea>' +
          '<div class="pi-count" id="pi-count"></div>' +
          '</details>' +
          '<div class="pi-undo" id="pi-undo"><span>ডিফল্টে ফিরিয়ে নেওয়া হয়েছে।</span>' +
          '<button type="button" id="pi-undo-btn">ফিরিয়ে আনো</button></div>' +
          '<div class="pi-actions">' +
            '<button type="button" class="pi-b" id="pi-reset">ডিফল্টে ফিরিয়ে নাও</button><span class="sp"></span>' +
            '<button type="button" class="pi-b" id="pi-cancel">বাতিল</button>' +
            '<button type="button" class="pi-b pri" id="pi-save">সেভ করো</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(root);
    ta = root.querySelector('#pi-text'); badge = root.querySelector('#pi-badge'); count = root.querySelector('#pi-count');
    switchEl = root.querySelector('#pi-onoff'); undoBar = root.querySelector('#pi-undo');
    var presetsHost = root.querySelector('#pi-presets');
    PRESETS.forEach(function (pr) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'pi-preset'; b.textContent = pr[0];
      b.title = 'এই পছন্দটা নির্দেশনায় যোগ করো';
      b.addEventListener('click', function () {
        if (switchEl && !switchEl.checked) { switchEl.checked = true; applySwitch(); }
        if (ta.value.indexOf(pr[1]) !== -1) { toast('এই পছন্দটা আগেই যোগ করা আছে'); return; }
        if (ta.value.length + pr[1].length + 2 > MAX_LEN) { toast('জায়গা শেষ — বিস্তারিত লেখা থেকে কিছু কমিয়ে তারপর যোগ করো'); return; }
        ta.value = (ta.value.replace(/\s+$/, '') + '\n\n' + pr[1]).slice(0, MAX_LEN);
        updateCount(); updateBadge();
        toast('✅ যোগ হলো: ' + pr[0] + ' — সেভ করতে ভুলো না');
      });
      presetsHost.appendChild(b);
    });
    switchEl.addEventListener('change', applySwitch);
    root.querySelector('#pi-undo-btn').addEventListener('click', function () {
      if (undoText === null) return;
      ta.value = undoText; undoText = null;
      undoBar.classList.remove('show');
      updateCount(); updateBadge();
      toast('আগের নির্দেশনা ফিরিয়ে আনা হলো — সেভ করতে ভুলো না');
    });

    ta.addEventListener('input', function () { updateCount(); updateBadge(); });
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    });
    root.addEventListener('mousedown', function (e) { if (e.target === root) requestClose(); });
    root.querySelector('.pi-x').addEventListener('click', requestClose);
    root.querySelector('#pi-cancel').addEventListener('click', requestClose);
    root.querySelector('#pi-save').addEventListener('click', save);
    root.querySelector('#pi-reset').addEventListener('click', function () {
      if (ta.value === DEFAULT_TEXT) { toast('এখন ডিফল্ট নির্দেশনাই আছে'); return; }
      if (!window.confirm('তোমার নিজের লেখা নির্দেশনা মুছে ডিফল্টে ফিরিয়ে নেবে?\nসেভ করার আগ পর্যন্ত “ফিরিয়ে আনো” দিয়ে আগেরটা ফেরত পাবে।')) return;
      undoText = ta.value;
      if (switchEl && !switchEl.checked) { switchEl.checked = true; applySwitch(); }
      ta.value = DEFAULT_TEXT;
      undoBar.classList.add('show');
      updateCount(); updateBadge();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !(window.paperlyEscDepth && window.paperlyEscDepth()) && root.classList.contains('show')) requestClose(); });
    return root;
  }

  function updateCount() { if (count) count.textContent = ta.value.length + '/' + MAX_LEN; }
  function isOn() { return !switchEl || switchEl.checked; }
  function updateBadge() {
    if (!badge) return;
    var lbl = root && root.querySelector('#pi-switch-label');
    if (lbl) lbl.textContent = isOn() ? 'নির্দেশনা চালু' : 'নির্দেশনা বন্ধ';
    if (!isOn()) { badge.textContent = 'বন্ধ'; badge.classList.remove('custom'); return; }
    var isDef = ta.value === DEFAULT_TEXT;
    badge.textContent = isDef ? 'ডিফল্ট' : 'নিজের';
    badge.classList.toggle('custom', !isDef);
  }
  function applySwitch() {
    if (!isOn()) {
      draftWhenOff = ta.value;
      ta.disabled = true;
    } else {
      ta.disabled = false;
      if (draftWhenOff !== null && draftWhenOff !== '') ta.value = draftWhenOff;
      else if (!ta.value) ta.value = DEFAULT_TEXT;
      draftWhenOff = null;
    }
    updateCount(); updateBadge();
  }

  function open() {
    ensure();
    var c = read();
    var on = !(c !== null && c === '');
    ta.value = c === null ? DEFAULT_TEXT : (c || DEFAULT_TEXT);
    draftWhenOff = on ? null : ta.value;
    if (switchEl) switchEl.checked = on;
    ta.disabled = !on;
    undoText = null;
    if (undoBar) undoBar.classList.remove('show');
    var det = root.querySelector('#pi-details');
    if (det) det.open = false;
    openedValue = on ? ta.value : '';
    updateCount(); updateBadge();
    root.classList.add('show');
    var focusEl = switchEl || ta;
    try { focusEl.focus({ preventScroll: true }); } catch (_) { focusEl.focus(); }
  }
  function close() { if (root) root.classList.remove('show'); }

  function save() {
    var v = isOn() ? clean(ta.value).replace(/\s+$/g, '') : '';
    var asDefault = (v === DEFAULT_TEXT);
    write(asDefault ? null : v);
    close();
    try { window.dispatchEvent(new CustomEvent('paperly:instruction-changed')); } catch (_) {}
    toast(asDefault ? '✅ নির্দেশনা: ডিফল্ট' : (v ? '✅ নির্দেশনা সেভ হয়েছে' : '✅ নির্দেশনা বন্ধ করা হয়েছে'));
  }

  window.PaperlyInstruction = { MAX_LEN: MAX_LEN, DEFAULT_TEXT: DEFAULT_TEXT, getText: getText, isDefault: isDefault, open: open, close: close };
  // app.js reads this (buildSharedRules). '' means "no standing instruction".
  window.getActiveInstructionText = function () { return getText(); };
})();
