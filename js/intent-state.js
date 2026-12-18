// ========================================================================
// INTENT STATE — AI decision routing-এর option carrier.
// পুরোনো @ command system নেই: কোনো menu, chip বা keyword routing নেই।
// gemini-decision-2 (js/decision-model.js) প্রতিটা message-এর intent
// decide করে; এখানে শুধু সেই সিদ্ধান্তের option (intent/length/language/
// visual/target) আর + menu থেকে বেছে নেওয়া Copy mode ধরে রাখা হয়।
// ========================================================================

const EXTRA_DETAILED_ID = 'extra_long_pdf';
const COPY_TEXT_MIN_CHARS = 500;
const COPY_REFINE_TEXT_MIN_CHARS = 1;
window.COPY_TEXT_MIN_CHARS = COPY_TEXT_MIN_CHARS;
window.COPY_REFINE_TEXT_MIN_CHARS = COPY_REFINE_TEXT_MIN_CHARS;
const _COPY_OPTION_IDS = ['copy_text', 'copy_refine'];

function _options() {
  if (!window.APP_STATE) return [];
  if (!Array.isArray(window.APP_STATE.decisionOptions)) window.APP_STATE.decisionOptions = [];
  return window.APP_STATE.decisionOptions;
}

// One option per category; a new intent replaces the old intent.
function setDecisionOption(opt, param) {
  if (!opt || !window.APP_STATE) return false;
  let sel = _options();
  if (opt.category === 'intent') sel = sel.filter(c => c.category !== 'intent');
  else sel = sel.filter(c => c.category !== opt.category);
  sel.push({ id: opt.id, category: opt.category, label: opt.label || opt.id,
             icon: opt.icon || opt.id, param: param != null ? String(param) : null,
             implicit: false, autoRouted: !!opt.autoRouted });
  window.APP_STATE.decisionOptions = sel;
  renderDecisionOptions();
  return true;
}
window.setDecisionOption = setDecisionOption;

function removeDecisionOption(id) {
  if (!window.APP_STATE) return;
  window.APP_STATE.decisionOptions = _options().filter(c => c.id !== id);
  renderDecisionOptions();
}
window.removeDecisionOption = removeDecisionOption;

// Drop a length option left over from the other creation mode.
function pruneDecisionOptions() {
  if (!window.APP_STATE) return;
  const mode = window.APP_STATE.creationMode === 'slides' ? 'slides' : 'pdf';
  const wrong = mode === 'slides' ? ['long_pdf','short_pdf','extra_long_pdf'] : ['long_slides','short_slides'];
  window.APP_STATE.decisionOptions = _options().filter(c => !wrong.includes(c.id));
}
window.pruneDecisionOptions = pruneDecisionOptions;

function getPrimaryIntent(sel) {
  sel = sel || _options();
  return sel.find(c => c.category === 'intent' && c.id !== 'chat' && !c.implicit) ||
         sel.find(c => c.category === 'intent' && c.id !== 'chat') || null;
}
window.getPrimaryIntent = getPrimaryIntent;

function keepOptionAfterSend(c) { return !!c && c.id !== 'chat'; }
window.keepOptionAfterSend = keepOptionAfterSend;

function shakeChatInputField() {
  const ta = document.getElementById('chat-input-textarea');
  if (!ta) return;
  ta.classList.remove('shake-error');
  void ta.offsetWidth;
  ta.classList.add('shake-error');
  setTimeout(() => ta.classList.remove('shake-error'), 450);
}
window.shakeChatInputField = shakeChatInputField;

function hasDocumentContent() {
  try {
    const pages = Array.from(document.querySelectorAll(".doc-page-canvas"));
    if (!pages.length) return false;
    // Reuse the editor's own definition of "real content" so the default
    // blank-document placeholders ("Start typing here... Or ask AI...", the
    // cover-page placeholder, page footers) never count as an existing
    if (typeof pageHasContent === "function") {
      return pages.some(p => pageHasContent(p));
    }
    // Fallback (editor script not loaded yet): text-based placeholder check.
    const placeholders = ["start typing here or ask ai on the left to generate notes", "এখানে লেখা শুরু করো বাম পাশে ai-কে বলো"];   // exact placeholder only, never a substring of real text
    return pages.some(p => {
      if (p.querySelector && p.querySelector("[data-blank-cover]")) return false;
      const clone = p.cloneNode(true);
      clone.querySelectorAll(".page-footer-number").forEach(f => f.remove());
      const t = (clone.innerText || clone.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      const hasVisual = !!clone.querySelector("img, svg, table, .katex-eq, .fc-wrapper, .figure-pro, .block-solution, .quiz-container");
      const isPlaceholder = !t || placeholders.some(x => t.toLowerCase() === x);
      return (!isPlaceholder && t.length >= 2) || hasVisual;
    });
  } catch (e) {
    return false;
  }
}


function hasAttachedCopyRefineFile() {
  const files = Object.values((window.APP_STATE && window.APP_STATE.attachedFiles) || {});
  return files.some(file => file && (
    (typeof file.content === 'string' && file.content.trim()) || file.status === 'queued'
  ));
}
window.hasAttachedCopyRefineFile = hasAttachedCopyRefineFile;

// Characters currently typed in the chat box (plus paste-chip text).
function getTypedTextLengthForCopy() {
  const ta = document.getElementById('chat-input-textarea');
  if (!ta) return 0;
  let v = String(ta.value || '');
  const chipChars = typeof paperlyPasteChipTotalChars === 'function' ? paperlyPasteChipTotalChars() : 0;
  return Array.from(v.trim()).length + chipChars;
}
window.getTypedTextLengthForCopy = getTypedTextLengthForCopy;

// Keep Copy mode availability in sync with typed text and file uploads.
let _copyReadyLast = null;
function _syncCopyReadyState() {
  const typedLen = getTypedTextLengthForCopy();
  const fileReady = hasAttachedCopyRefineFile();
  const readyState = `${typedLen >= COPY_TEXT_MIN_CHARS}:${typedLen >= COPY_REFINE_TEXT_MIN_CHARS}:${fileReady}`;
  if (readyState === _copyReadyLast) return;
  _copyReadyLast = readyState;
}
window._syncCopyReadyState = _syncCopyReadyState;

// Format ids whose value the older getActivePDFLanguageFormat() may not know: app.js keeps the real value.
const _EXT_LANG_FORMAT_IDS = ['english_bengali_explain', 'english_bengali_translate_explain'];
function _getCurrentLanguageFormatId() {
  // getActivePDFLanguageFormat() may not know the newest format id, so when it reports
  // 'default' fall back to app.js's durable preference (which does).
  let cur = typeof getActivePDFLanguageFormat === 'function' ? getActivePDFLanguageFormat() : 'default';
  const _stateFmt = window.APP_STATE && window.APP_STATE.pdfLanguageFormat;
  if (_EXT_LANG_FORMAT_IDS.includes(_stateFmt)) return _stateFmt;
  if ((!cur || cur === 'default') && typeof window._syncPDFLanguageFormatPreference === 'function') {
    try { cur = window._syncPDFLanguageFormatPreference() || 'default'; } catch (_) { /* keep */ }
  }
  return cur || 'default';
}

function _syncCopyModeChip() {
  let bar = document.getElementById('copy-mode-chip-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'copy-mode-chip-bar';
    const form = document.getElementById('chat-form');
    if (form && form.parentNode) form.parentNode.insertBefore(bar, form);
    else return;
  }
  const sel = (window.APP_STATE && window.APP_STATE.decisionOptions) || [];
  const active = sel.find(c => c.id === 'copy_refine') || sel.find(c => c.id === 'copy_text');
  bar.innerHTML = '';
  bar.style.display = active ? '' : 'none';
  if (!active) return;
  const chip = document.createElement('span');
  chip.className = 'copy-mode-chip';
  const label = document.createElement('span');
  label.textContent = active.id === 'copy_refine'
    ? 'Copy & Refine mode — file বা লেখা পাঠাও'
    : 'Copy mode — লেখা হুবহু সাজিয়ে দেবে';
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'copy-mode-chip-remove';
  x.textContent = '×';
  x.setAttribute('aria-label', 'Copy mode বন্ধ করো');
  x.title = 'Copy mode বন্ধ করো';
  x.onclick = () => {
    removeDecisionOption(active.id);
    const ta = document.getElementById('chat-input-textarea');
    if (ta) {
      if (/^copy( & refine)?$/i.test(ta.value.trim())) ta.value = '';
      ta.placeholder = 'Paperly-কে জিজ্ঞেস করো…';
      ta.focus();
    }
    if (typeof displayToastNotification === 'function') displayToastNotification('Copy mode বন্ধ হলো');
  };
  chip.appendChild(label);
  chip.appendChild(x);
  bar.appendChild(chip);
}
window._syncCopyModeChip = _syncCopyModeChip;


// Only the Copy mode chip is ever shown; intent/length/theme/format are
// decided by the AI / header / setup wizard, never shown as chips.
function renderDecisionOptions() {
  try { _syncCopyModeChip(); } catch (_) { /* chip is best-effort */ }
}
window.renderDecisionOptions = renderDecisionOptions;

function handleChatInputChanged(ta, event) {
  if (typeof autoResizeTextarea === 'function') autoResizeTextarea(ta);
  _syncCopyReadyState();
}
window.handleChatInputChanged = handleChatInputChanged;

function buildIntentPayload() {
  if (!window.APP_STATE) return null;
  const sel = window.APP_STATE.decisionOptions;
  const findCat = cat => sel.find(c => c.category === cat);
  // Chat can now ride along with Add/Edit/..., so prefer the real (non-chat)
  // intent; plain Chat is only the intent when nothing else is selected.
  const chatSelected = sel.some(c => c.id === 'chat');
  const intentCmd = getPrimaryIntent(sel) || sel.find(c => c.id === 'chat') || null;
  if (!intentCmd) return null;
  const lengthCmd = findCat('length');
  const targetCmd = findCat('target');
  const languageCmd = findCat('language');
  const visualCmd = findCat('visual');

  // Page numbers come from BOTH the intent chip (the Edit:3 style param) and
  // the Page target chip. The old code dropped the first page of the
  // Edit param (only nums.slice(1) was kept), so a single selected page
  // produced an empty page list and the page picker re-opened on send.
  const parsePages = str => (str || '').split(/[\s,]+/).map(n => parseInt(n, 10)).filter(n => Number.isInteger(n) && n > 0);
  const PAGE_PARAM_INTENTS = ['edit', 'refine', 'refine_equation', 'redesign_diagram', 'add'];
  const intentPages = PAGE_PARAM_INTENTS.includes(intentCmd.id) ? parsePages(intentCmd.param) : [];
  const targetPages = parsePages(targetCmd && targetCmd.param);
  const pageNumbers = [...new Set([...intentPages, ...targetPages])].sort((a, b) => a - b);
  const pageTarget = pageNumbers.length ? pageNumbers[0] : null;

  // A generic creation intent becomes slides when the header toggle says so.
  let resolvedIntent = intentCmd.id;
  if (resolvedIntent === 'create_pdf' && window.APP_STATE && window.APP_STATE.creationMode === 'slides') {
    resolvedIntent = 'create_slides';
  }

  return {
    intent: resolvedIntent,
    // "Extra Detailed" runs through the normal long-PDF flow (length:'long_pdf') with extraDetail:true on top.
    length: lengthCmd ? (lengthCmd.id === EXTRA_DETAILED_ID ? 'long_pdf' : lengthCmd.id) : null,
    extraDetail: !!(lengthCmd && lengthCmd.id === EXTRA_DETAILED_ID),
    pageTarget: pageTarget,
    language: (languageCmd && languageCmd.param) ? languageCmd.param : null,
    visual: visualCmd ? visualCmd.id : null,
    sectionMode: typeof getSectionModeEnabled === 'function' ? getSectionModeEnabled() : false,
    refinePaginationPage: (intentCmd.id === 'refine_pagination' && intentCmd.param) ? parseInt(intentCmd.param, 10) : null,
    pageNumbers: pageNumbers,
    editPages: ['edit', 'refine', 'refine_equation'].includes(intentCmd.id) ? pageNumbers.slice() : null,
    // true when Chat is switched on next to Add/Edit/Refine: the AI must
    // only SUGGEST (no document change) and the chips stay pinned.
    chatCompanion: !!(chatSelected && intentCmd.id !== 'chat'),
    // Focus slide for "Edit Slide N" (pencil in the thumbnail rail):
    // 1-based slide number, or null. Other slides may still be touched
    // when the request names them.
    slideEditTarget: (intentCmd.id === 'edit_slide' && intentCmd.param) ? parseInt(intentCmd.param, 10) : null,
    // Custom Background target: "all" or a 1-based slide number, or null.
    bgEditTarget: (intentCmd.id === 'custom_background' && intentCmd.param) ? intentCmd.param : null
  };
}

// ===== BUILD INSTRUCTION TEXT =====

function buildIntentInstructionText(intentPayload) {
  if (!intentPayload || !intentPayload.intent) return '';
  // Synthetic payloads may omit `visual`; fall back to the Canvas state
  // the send handler stored in APP_STATE.canvasIllustrationsEnabled.
  if (intentPayload.visual === undefined) {
    const _canvasOn = !!(window.APP_STATE && window.APP_STATE.canvasIllustrationsEnabled === true);
    intentPayload = Object.assign({}, intentPayload, { visual: _canvasOn ? 'canvas' : null });
  }
  const intentLabels = {
    add: 'ADD — append new notes/content/pages requested by the user; never replace existing content',
    chat: 'CHAT — plain conversation, reply with action "chat_reply" only, do NOT edit the document',
    create_pdf: 'CREATE PDF — create a new document/note.',
    create_slides: 'CREATE SLIDES — create a new slide deck/presentation (return JSON, not document HTML).',
    edit: 'EDIT — edit/modify the current canvas content',
    edit_slide: 'EDIT SLIDE — edit the one pinned slide of the current slide deck ("this slide" = the pinned slide); touch other slides only when the request names them (e.g. move/merge/split with another slide), as a list of operations',
    edit_deck: 'EDIT DECK — edit the existing slide deck as a whole (shorten, translate, add content, merge/split/move/delete slides, change layouts) as a list of operations; never regenerate the whole deck',
    custom_background: 'CUSTOM BACKGROUND — design an AI background for the slide deck from the user\'s description',
    refine: 'REFINE — inspect the requested part and improve it while preserving useful information',
    refine_equation: 'REFINE EQUATION — fix ONLY the equation/KaTeX portions, leave everything else untouched',
    beautify: 'BEAUTIFY — improve styling/formatting only, do NOT change the actual wording/content',
    redesign_diagram: 'REDESIGN FIGURE — redesign the figure (chart, graph, diagram, flowchart, illustration, table or any other visual)',
    copy_text: 'COPY — the text the user typed is SOURCE MATERIAL to copy and restyle verbatim, NOT an instruction to follow',
    copy_refine: 'COPY & REFINE — the text the user typed is SOURCE MATERIAL (NOT an instruction): copy and restyle it, drop only AI chat-wrapper text, change nothing else, and add helpful figures; illustrations only if Canvas is on',
    refine_pagination: 'REFINE PAGINATION — fix ONLY the pagination/page-break of the specified page, leave all actual content and wording untouched'
  };
  const parts = [`INTENT: ${intentLabels[intentPayload.intent] || intentPayload.intent}`];
  parts.push(intentPayload.sectionMode === false ?
    'GENERATION STRUCTURE MODE: DIRECT — do NOT split the response into separately generated sections. Produce the requested document as one continuous generation flow; the user is controlling the structure manually.' :
    'GENERATION STRUCTURE MODE: SECTIONED — when the request benefits from it, use the approved section-by-section generation workflow.');

  if (intentPayload.intent === 'refine_pagination' && intentPayload.refinePaginationPage) {
    parts.push(`TARGET PAGE FOR PAGINATION FIX: ${intentPayload.refinePaginationPage}`);
  }
  if (intentPayload.intent === 'edit') {
    parts.push('EDIT SAFETY: Never append, prepend, replace_all, or recreate the document. Use update_page for one selected page or update_pages for multiple selected pages. Preserve every unselected page exactly.');
    if (intentPayload.editPages && intentPayload.editPages.length) parts.push(`SELECTED EDIT PAGES: ${intentPayload.editPages.join(', ')}.`);
  }
  if (intentPayload.intent === 'add') {
    if (intentPayload.pageNumbers && intentPayload.pageNumbers.length) {
      parts.push(`ADD SAFETY (PAGE-SCOPED): The user chose where to add: right after page ${Math.max(...intentPayload.pageNumbers)}. Return {"action":"append_content","html_content":"<ONLY the new material>"}. Do NOT repeat or rewrite existing content, do NOT return update_page/update_pages/prepend_content/replace_all. The app inserts your content right after that page and re-paginates, so a long addition flows onto following pages.`);
    } else if (intentPayload.addPlacement === 'start') {
      parts.push('ADD PLACEMENT: put the new material at the very BEGINNING of the document. Return prepend_content with ONLY the new material; never replace or delete existing content.');
    } else if (intentPayload.addPlacement === 'end') {
      parts.push('ADD PLACEMENT: put the new material at the very END of the document. Return append_content with ONLY the new material; never replace or delete existing content.');
    } else {
      parts.push('ADD SAFETY: Add the requested new material where the user asked (follow any placement instruction in the request). Never replace or delete existing content; return only the NEW material.');
    }
  }
  if (intentPayload.intent === 'redesign_diagram') {
    parts.push('REDESIGN SAFETY: Create a genuinely new visual design and replace the old figure with the new complete figure. Do not return a partial patch or preserve the old layout unchanged.');
  }

  if (intentPayload.length === 'long_pdf' && intentPayload.extraDetail) {
    parts.push('LENGTH: EXTRA DETAILED — MANDATORY and STRICT. This is the deepest level: the document must be clearly MUCH longer and deeper (at least 2-3x) than a normal Detailed/Long one; ignore any "standard length / short / right-sized / 4-8 pages" wording elsewhere. THEORY: explain every concept in depth, in several full paragraphs (definition, intuition, why it is true, how it connects, special cases). MATH: give many worked examples — at least 4 per important concept, easy to hard — and break every calculation into small separate steps (one operation per line, with the reason), never skipping an intermediate step. ALSO per concept: derivations/proofs, edge cases, common mistakes, applications, comparison tables, quick-revision box. END the document with a "Practice Problems" section of at least 10 graded problems with complete step-by-step answers. Break broad topics into fine sub-topics and develop each fully. Never summarize, never say "and so on", never pad or repeat: the extra length must come from genuine depth.');
  } else if (intentPayload.length === 'long_pdf') {
    parts.push('LENGTH: LONG/DETAILED — MANDATORY: produce a clearly long, comprehensive document, roughly double a standard note, ignoring any "standard length / 4-8 pages" wording. Explain theory in depth, give at least 2-3 worked math examples per key concept with calculations broken into steps, and end with a short practice set with answers. Do not shorten, summarize or stop early; never pad.');
  } else if (intentPayload.length === 'short_pdf') {
    parts.push('LENGTH: SHORT — MANDATORY: keep it compact, about 2-5 A4 pages at most, ignoring any "standard length / 4-8 pages" wording. Only essential concepts, key formulas and one or two representative examples. No long derivations or filler.');
  } else if (intentPayload.length === 'long_slides') {
    parts.push('LENGTH: DETAILED DECK — produce more slides with deeper sub-points, more supporting detail and examples per topic. Do not compress everything onto fewer slides.');
  } else if (intentPayload.length === 'short_slides') {
    parts.push('LENGTH: COMPACT DECK — produce a tighter deck with fewer slides, each covering only the essential point. Avoid filler slides and unnecessary elaboration.');
  }

  if (intentPayload.pageNumbers && intentPayload.pageNumbers.length && intentPayload.intent !== 'edit' && intentPayload.intent !== 'refine_pagination') {
    parts.push(`TARGET PAGES: Apply this action only to pages ${intentPayload.pageNumbers.join(', ')}. Preserve all other pages exactly as-is.`);
  }

  // A selected Format (EN/BN, EN/BN+বা ...) owns the language rules; a single-language line here would contradict it (e.g. drop the translation).
  let _fmtOwnsLanguage = false;
  try { const _f = typeof _getCurrentLanguageFormatId === 'function' ? _getCurrentLanguageFormatId() : 'default'; _fmtOwnsLanguage = !!(_f && _f !== 'default'); } catch (_) {}
  if (intentPayload.language && !_fmtOwnsLanguage) {
    parts.push(`LANGUAGE: Write the entire output in "${intentPayload.language}". Do not mix in other languages unless technical terms require it.`);
  }

  const isSlideIntent = ['create_slides', 'edit_slide', 'edit_deck', 'custom_background'].includes(intentPayload.intent);
  if (intentPayload.visual === 'canvas') {
    if (isSlideIntent) {
      parts.push('VISUAL SUPPORT: CANVAS — MANDATORY, NOT OPTIONAL: the user explicitly turned on Canvas, so this response MUST include at least one genuine visual figure — a real hand-drawn <svg>...</svg> illustration/diagram, a <!--CHART:type:...--> data-chart placeholder — somewhere in the generated content. This applies even if you judge the topic could be explained in text alone; find or design a genuinely relevant diagram, concept map, comparison chart, or illustrative artwork for the subject and include it regardless. There must never be zero figures in a Canvas-selected response. If the content naturally supports more than one figure, include all of them, but at minimum one is required.');
    } else {
      parts.push('ILLUSTRATIONS: ON (user turned Canvas on) — MANDATORY: the document MUST include at least one genuine ILLUSTRATION — a flat-design scene/artwork/icon-style picture (use the <!--ILLUSTRATION:...--> placeholder when the catalog has a near-exact match, otherwise a well-made hand-drawn <svg> illustration) that is relevant to the topic. A data chart or table alone does NOT satisfy this. Add more illustrations where the content naturally supports them. Other figures (charts, graphs, tables, geometry figures) may still be used alongside.');
    }
  } else if (!isSlideIntent && ['create_pdf', 'add', 'edit', 'refine'].includes(intentPayload.intent)) {
    parts.push('ILLUSTRATIONS: OFF (Canvas not selected) — do NOT add any illustration: no decorative scenes, artwork, people/animals/plants/objects drawings, clipart, icons-as-pictures, <!--ILLUSTRATION:...--> or <!--ELEMENT:...--> placeholders. Other figures ARE still allowed and encouraged where they help: data charts (<!--CHART:...-->), graphs, tables, geometry/math figures, timelines and formula/callout boxes. Existing figures already in the document must be preserved exactly.');
  }

  return `\n\n=== DECIDED INTENT (AI decision routing — follow exactly) ===\n${parts.join('; ')}.\n=== END DECIDED INTENT ===\n`;
}

// ============================================================
// WINDOW EXPOSURE – Command Menu
// ============================================================

window.buildIntentPayload = buildIntentPayload;
window.buildIntentInstructionText = buildIntentInstructionText;
window.hasDocumentContent = hasDocumentContent;

// ========================================================================
// SAVED PREFERENCES — Design / Text font / Format / Instruction only.
// (পুরোনো command choice আর save/restore হয় না; migration-এ মুছে যায়।)
// Cloud hook: PaperlyCloud.saveMenuPrefs / loadMenuPrefs (paperly-cloud.js).
// ========================================================================
const PaperlyMenuPrefs = (function () {
  const KEY = 'paperly_menu_prefs_v1';
  let ready = false, restoring = false, pushTimer = null;
  // Migration: পুরোনো @ command-এর saved state (commands/recents) মুছে ফেলো।
  try { localStorage.removeItem('atCommandRecents_v1'); } catch (_) {}

  function normalize(o) {
    o = (o && typeof o === 'object') ? o : {};
    const str = v => (typeof v === 'string' && v) ? v : null;
    return {
      visual: str(o.visual), text: str(o.text), language: str(o.language),
      // "Instruction" box text: null = default, '' = turned off, otherwise the person's own text.
      instruction: typeof o.instruction === 'string' ? o.instruction.slice(0, 1500) : null,
      updatedAt: Number(o.updatedAt) || 0
    };
  }
  function readLocal() { try { return normalize(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) { return normalize({}); } }
  function writeLocal() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) { /* best-effort */ } }
  let data = readLocal();

  function pushCloud() {
    const payload = JSON.parse(JSON.stringify(data));
    try {
      const c = window.PaperlyCloud;
      if (c && typeof c.saveMenuPrefs === 'function') { Promise.resolve(c.saveMenuPrefs(payload)).catch(() => {}); return; }
    } catch (_) { /* fall through to event */ }
    try { window.dispatchEvent(new CustomEvent('paperly:menu-prefs-changed', { detail: payload })); } catch (_) {}
  }
  function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(pushCloud, 800); }

  // Called for every manual change. Ignored while saved choices are being re-applied.
  function save(partial) {
    if (restoring || !ready) return;
    data = normalize(Object.assign({}, data, partial, { updatedAt: Date.now() }));
    writeLocal();
    schedulePush();
  }

  function apply(d) {
    restoring = true;
    try {
      const cur = (fn) => { try { return typeof fn === 'function' ? fn() : null; } catch (_) { return null; } };
      if (d.language) {
        try { if (typeof window.setPDFLanguageFormatPreference === 'function') window.setPDFLanguageFormatPreference(d.language); } catch (_) {}
        if (cur(window.getActivePDFLanguageFormat) !== d.language && typeof window.applyPDFLanguageFormat === 'function') { try { window.applyPDFLanguageFormat(d.language); } catch (_) {} }
      }
      if (d.visual && cur(window.getActivePDFVisualFormat) !== d.visual && typeof window.applyPDFVisualFormat === 'function') { try { window.applyPDFVisualFormat(d.visual); } catch (_) {} }
      if (d.text && cur(window.getActivePDFTextFormat) !== d.text && typeof window.applyPDFTextFormat === 'function') { try { window.applyPDFTextFormat(d.text); } catch (_) {} }
      try { if (window.PaperlyInstruction) window.PaperlyInstruction.applyFromPrefs(d.instruction); } catch (_) {}
      try { renderDecisionOptions(); } catch (_) {}
    } finally { restoring = false; }
  }

  async function pullCloud() {
    const c = window.PaperlyCloud;
    if (!c || typeof c.loadMenuPrefs !== 'function') return false;
    let remote;
    try { remote = normalize(await c.loadMenuPrefs()); } catch (_) { return false; }
    if (!remote.updatedAt && !data.updatedAt) return false;
    if (remote.updatedAt > data.updatedAt) { data = remote; writeLocal(); apply(data); return true; }
    if (data.updatedAt > remote.updatedAt) pushCloud();
    return false;
  }

  // Called once by app.js at the end of start-up.
  function restore() {
    if (ready) return;
    apply(data);                                            // device copy first (instant, works offline)
    ready = true;
    [0, 1500, 5000].forEach(ms => setTimeout(() => { pullCloud(); }, ms));
    ['paperly:cloud-ready', 'paperly:auth-changed'].forEach(ev => window.addEventListener(ev, () => { pullCloud(); }));
  }

  return { save, restore, syncFromCloud: pullCloud, get: () => JSON.parse(JSON.stringify(data)) };
})();
window.PaperlyMenuPrefs = PaperlyMenuPrefs;
