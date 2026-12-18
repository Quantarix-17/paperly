// ========================================================================
// COMMAND MENU - command system for intent selection and chips
// ========================================================================

// ===== MODE-AWARE COMMAND FILTERING =====
// Some commands only make sense for one of the two creation modes the
// header dropdown offers (PDF/Word document vs. Slide deck) — e.g. "Long
// PDF"/"Short PDF" describe a page count, which is meaningless for a slide
// deck, and "Detailed Deck"/"Compact Deck" (their slide-mode counterparts)
// describe a slide count, meaningless for a document. A command opts into
// this by declaring `modes: ['pdf']` / `modes: ['slides']` in constants.js;
// a command with no `modes` field is available in every mode. This is the
// single choke point every place that builds the menu's command list reads
// through, so the @ menu always shows the right length options for the
// mode currently selected in the header, not a mix of both.
function _currentAtCommandMode() {
  return (window.APP_STATE && window.APP_STATE.creationMode === 'slides') ? 'slides' : 'pdf';
}
function getModeFilteredAtCommands() {
  const mode = _currentAtCommandMode();
  // The @Language command was removed from the menu (output language is set in
  // the Format tab / follows the request), so it is never offered here.
  return AT_COMMANDS.filter(c => c.id !== 'language' && c.id !== 'beautify' && (!c.modes || c.modes.includes(mode)));
}

// ===== FRIENDLIER LENGTH NAMES (PDF mode) =====
// "Long PDF" -> "Detailed", "Short PDF" -> "Compact". Only the display label
// changes; ids (long_pdf / short_pdf) and every check built on them stay.
const AT_LABEL_OVERRIDES = { create_pdf: 'তৈরি করো', create_slides: 'স্লাইড তৈরি করো', add: 'যোগ করো', edit: 'ঠিক করো', refine: 'সাজিয়ে দাও', refine_equation: 'সমীকরণ ঠিক করো', redesign_diagram: 'ছবি সাজাও', beautify: 'সুন্দর করো', refine_pagination: 'পৃষ্ঠা সাজাও [N]', long_pdf: 'বিস্তারিত', short_pdf: 'সংক্ষেপে', long_slides: 'বিস্তারিত স্লাইড', short_slides: 'সংক্ষেপে স্লাইড', page: 'পৃষ্ঠা [N ...]', language: 'ভাষা [X]', chat: 'চ্যাট' };
try {
  AT_COMMANDS.forEach(c => { if (c && AT_LABEL_OVERRIDES[c.id]) c.label = AT_LABEL_OVERRIDES[c.id]; });
} catch (_) { /* label stays as defined in constants.js */ }

// ===== EXTRA DETAILED (PDF mode) =====
// A new length option that goes far beyond "Detailed". It is a clone of the
// long_pdf command (same category / mode / icon) with its own id, so the
// "choose only one length" rule keeps working. buildIntentPayload() maps it to
// length:'long_pdf' + extraDetail:true, so every existing long-PDF flow in
// app.js keeps working and only adds the extra-depth rules on top.
const EXTRA_DETAILED_CMD_ID = 'extra_long_pdf';
try {
  if (!AT_COMMANDS.some(c => c && c.id === EXTRA_DETAILED_CMD_ID)) {
    const _baseLong = AT_COMMANDS.find(c => c && c.id === 'long_pdf');
    const _extraCmd = Object.assign(
      { category: 'length', icon: 'document', modes: ['pdf'] },
      _baseLong || {},
      { id: EXTRA_DETAILED_CMD_ID, label: 'আরো বিস্তারিত', desc: 'বিস্তারিতের চেয়েও অনেক গভীর: প্রতিটা ধারণা, প্রমাণ, উদাহরণ আর অনুশীলনী' }
    );
    const _baseIdx = _baseLong ? AT_COMMANDS.indexOf(_baseLong) : -1;
    if (_baseIdx > -1) AT_COMMANDS.splice(_baseIdx + 1, 0, _extraCmd); else AT_COMMANDS.push(_extraCmd);
  }
} catch (_) { /* constants.js not loaded yet */ }

// ===== COPY (typed text) COMMAND =====
// @Copy treats typed/pasted text as source material and requires a minimum
// length. @Copy & Refine can instead use attached files as its source.
// @Copy needs at least 500 typed characters (unless a file is attached).
// @Copy & Refine keeps its own, lower minimum.
const COPY_TEXT_MIN_CHARS = 500;
const COPY_REFINE_TEXT_MIN_CHARS = 1;
window.COPY_TEXT_MIN_CHARS = COPY_TEXT_MIN_CHARS;
window.COPY_REFINE_TEXT_MIN_CHARS = COPY_REFINE_TEXT_MIN_CHARS;
function _copyMinCharsFor(cmdId) {
  return cmdId === 'copy_refine' ? COPY_REFINE_TEXT_MIN_CHARS : COPY_TEXT_MIN_CHARS;
}
try {
  if (!AT_COMMANDS.some(c => c && c.id === 'copy_text')) {
    AT_COMMANDS.push({
      id: 'copy_text',
      label: 'Copy',
      category: 'intent',
      icon: 'copy',
      desc: 'লেখা হুবহু copy করে সাজাও'
    });
  }
} catch (_) { /* constants.js not loaded yet — nothing to register into */ }

// ===== COPY & REFINE COMMAND =====
// Uses an attached file as source when available, otherwise uses typed text.
// It drops AI chat wrapper text and may add helpful figures.
try {
  if (!AT_COMMANDS.some(c => c && c.id === 'copy_refine')) {
    AT_COMMANDS.push({
      id: 'copy_refine',
      label: 'Copy & Refine',
      category: 'intent',
      icon: 'copy_refine',
      desc: 'যোগ করা ফাইল বা লেখা copy করে সুন্দর করো'
    });
  }
} catch (_) { /* constants.js not loaded yet */ }
const _COPY_CMD_IDS = ['copy_text', 'copy_refine'];

const COPY_REFINE_ICON_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="9" width="11" height="11" rx="2"></rect><path d="M4 15V6a2 2 0 0 1 2-2h8"></path><path d="M20 2v4M18 4h4"></path></svg>';

const COPY_ICON_SVG = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15V6a2 2 0 0 1 2-2h9"></path></svg>';
(function installCopyIcon() {
  const wrap = () => {
    const orig = window.renderCommandIcon;
    if (typeof orig !== 'function' || orig.__copyIconPatched) return;
    const patched = function (name) {
      if (name === 'copy') return COPY_ICON_SVG;
      if (name === 'copy_refine') return COPY_REFINE_ICON_SVG;
      return orig.apply(this, arguments);
    };
    patched.__copyIconPatched = true;
    window.renderCommandIcon = patched;
  };
  wrap();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wrap, { once: true });
})();

function hasAttachedCopyRefineFile() {
  const files = Object.values((window.APP_STATE && window.APP_STATE.attachedFiles) || {});
  return files.some(file => file && (
    (typeof file.content === 'string' && file.content.trim()) || file.status === 'queued'
  ));
}
window.hasAttachedCopyRefineFile = hasAttachedCopyRefineFile;

// Characters currently typed in the chat box, not counting the "@xyz" token
// that opened the menu (when the menu was opened by typing "@").
function getTypedTextLengthForCopy() {
  const ta = document.getElementById('chat-input-textarea');
  if (!ta) return 0;
  let v = String(ta.value || '');
  if (AT_MENU_STATE.mode === 'type' && AT_MENU_STATE.triggerStart > -1) {
    v = v.slice(0, AT_MENU_STATE.triggerStart) + v.slice(ta.selectionStart);
  }
  const chipChars = typeof paperlyPasteChipTotalChars === 'function' ? paperlyPasteChipTotalChars() : 0;
  return Array.from(v.trim()).length + chipChars;
}
window.getTypedTextLengthForCopy = getTypedTextLengthForCopy;

// Keep Copy command availability in sync with typed text and file uploads.
let _copyReadyLast = null;
function _syncCopyReadyState() {
  const typedLen = getTypedTextLengthForCopy();
  const fileReady = hasAttachedCopyRefineFile();
  const readyState = `${typedLen >= COPY_TEXT_MIN_CHARS}:${typedLen >= COPY_REFINE_TEXT_MIN_CHARS}:${fileReady}`;
  if (readyState === _copyReadyLast) return;
  _copyReadyLast = readyState;
  if (AT_MENU_STATE.open) renderAtCommandMenuList();
}
window._syncCopyReadyState = _syncCopyReadyState;

// getOrderedAtCommands() lives in constants.js; make sure it never drops Copy.
function _orderedAtCommands(list) {
  let out = getOrderedAtCommands(list);
  [..._COPY_CMD_IDS, EXTRA_DETAILED_CMD_ID].forEach(id => {
    const cmd = list.find(c => c.id === id);
    if (cmd && !out.some(c => c.id === id)) out = out.concat(cmd);
  });
  return out;
}

// ===== STATE =====
const AT_MENU_STATE = {
  open: false,
  mode: 'button',
  triggerStart: -1,
  highlightIndex: 0,
  section: 'commands',
  filtered: _orderedAtCommands(getModeFilteredAtCommands()),
  query: '',
  expandedGroup: null
};

// ===== COMMANDS TAB — INTENT GROUPS =====
// The 9 intent-category commands used to render as one flat list with no
// distinction between "pick one of these" (create_pdf/add/edit/refine/
// refine_equation/redesign_diagram/beautify/chat) and "fine-tune the pick"
// (long_pdf/short_pdf/page/language/canvas) — everything looked like the
// same kind of button. Grouping close relatives under one card (with the
// real, underlying commands one tap deeper) cuts the top-level choice down
// to 4 without touching what each command actually does or how app.js
// tells them apart — every click here still calls the exact same
// chooseAtCommandFromMenu(realCommand) as before, just from a different
// entry point. refine_pagination is intentionally not shown at all: it is
// meant to be a background auto-fix, not something someone picks by hand.
const AT_UI_INTENT_GROUPS = [
  { key: 'chat', label: 'চ্যাট', icon: 'chat', members: ['chat'] },
  { key: 'create', label: 'তৈরি করো', icon: 'document', members: ['create_pdf', 'add'] },
  { key: 'copy', label: 'Copy', icon: 'copy', members: ['copy_text'] },
  { key: 'copy_refine', label: 'Copy & Refine', icon: 'copy_refine', members: ['copy_refine'] },
  { key: 'edit_fix', label: 'ঠিক করো', icon: 'edit', members: ['edit', 'refine', 'refine_equation', 'redesign_diagram'] },
  { key: 'edit_deck', label: 'স্লাইড ঠিক করো', icon: 'slides', members: ['edit_deck'] }
];
const AT_SUBSCOPE_LABELS = {
  create_pdf: 'নতুন ফাইল',
  add: 'আগেরটায় যোগ করো',
  edit: 'সবকিছু',
  refine: 'লেখা',
  refine_equation: 'সমীকরণ',
  redesign_diagram: 'ছবি'
};
const AT_RECENTS_KEY = 'atCommandRecents_v1';
function _recordRecentAtCommand(id) {
  try {
    let recents = JSON.parse(localStorage.getItem(AT_RECENTS_KEY) || '[]');
    if (!Array.isArray(recents)) recents = [];
    recents = [id, ...recents.filter(x => x !== id)].slice(0, 5);
    localStorage.setItem(AT_RECENTS_KEY, JSON.stringify(recents));
    if (window.PaperlyMenuPrefs) window.PaperlyMenuPrefs.save({ recents });
  } catch (_) { /* best-effort only */ }
}
function _getRecentAtCommandIds() {
  try {
    const recents = JSON.parse(localStorage.getItem(AT_RECENTS_KEY) || '[]');
    return Array.isArray(recents) ? recents.filter(id => id !== 'beautify') : [];
  } catch (_) { return []; }
}
// A click anywhere in the new Commands tab (grid card, sub-scope chip,
// modifier chip, recent chip) goes through this one place so selection
// and recent-tracking always stay in sync, instead of duplicating both
// calls at every click site.
function _chooseAtCommandFromNewUI(cmd) {
  if (!cmd || isAtCommandDisabled(cmd)) return;
  _recordRecentAtCommand(cmd.id);
  AT_MENU_STATE.expandedGroup = null;
  chooseAtCommandFromMenu(cmd);
  // Picking one of the top intent cards (Chat / Create / Copy / Edit ... /
  // Beautify) scrolls down to the options below them (works on phone + desktop).
  if (cmd.category === 'intent' && cmd.id !== 'chat') _scrollAtMenuToOptions();
}

// Smooth-scrolls the menu to the first options block under the intent cards.
// Runs after chooseAtCommandFromMenu's own scroll-restore (rAF) has finished.
function _scrollAtMenuToOptions() {
  const run = () => {
    const menu = document.getElementById('at-command-menu');
    if (!menu || !AT_MENU_STATE.open) return;
    const target = menu.querySelector('.at-chat-companion-wrap') || menu.querySelector('.at-modifier-wrap');
    if (!target) return;
    try {
      const top = target.getBoundingClientRect().top - menu.getBoundingClientRect().top + menu.scrollTop - 8;
      menu.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    } catch (_) {
      try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (__) { /* ignore */ }
    }
  };
  setTimeout(run, 90);
  setTimeout(run, 350); // second pass in case a page-picker/re-render shifted the layout
}

// ===== DEBUG LOGGING (toggle via localStorage key 'atCommandDebug') =====
function _atCommandDebug() {
  try { return localStorage.getItem('atCommandDebug') === '1'; } catch (_) { return false; }
}
function _atCommandLog(label, data) {
  if (!_atCommandDebug()) return;
  const el = document.getElementById('at-command-debug');
  if (!el) return;
  const ts = new Date().toLocaleTimeString();
  const text = `[${ts}] ${label}: ${typeof data === 'object' ? JSON.stringify(data) : data}`;
  el.textContent = (el.textContent || '') + '\n' + text;
  // Auto-scroll to bottom
  el.scrollTop = el.scrollHeight;
  console.log('[@Menu]', label, data);
}
window._atCommandLog = _atCommandLog;
window._atCommandDebug = _atCommandDebug;

// ===== OPEN / CLOSE =====
function toggleAtCommandMenu() {
  _atCommandLog('toggle', { open: AT_MENU_STATE.open, mode: AT_MENU_STATE.mode });
  if (AT_MENU_STATE.open) {
    closeAtCommandMenu();
  } else {
    openAtCommandMenu('button');
    if (!isMobilePreviewMode()) {
      const ta = document.getElementById('chat-input-textarea');
      if (ta) ta.focus();
    }
  }
}

function openAtCommandMenu(mode) {
  try { syncCreateAddCommandSelection({ silent: true }); } catch (_) { /* best-effort */ }
  AT_MENU_STATE.open = true;
  AT_MENU_STATE.mode = mode || 'button';
  AT_MENU_STATE.filtered = _orderedAtCommands(getModeFilteredAtCommands());
  AT_MENU_STATE.highlightIndex = 0;
  AT_MENU_STATE.query = '';
  AT_MENU_STATE.expandedGroup = null;
  const btn = document.getElementById('at-command-btn');
  if (btn) btn.classList.add('active');
  const menu = document.getElementById('at-command-menu');
  const backdrop = document.getElementById('at-command-menu-backdrop');
  if (menu) menu.classList.add('open');
  if (backdrop) backdrop.classList.add('open');
  renderAtCommandMenuList();
  _atCommandLog('open', { mode: AT_MENU_STATE.mode, filteredCount: AT_MENU_STATE.filtered.length, section: AT_MENU_STATE.section });
}

function closeAtCommandMenu() {
  AT_MENU_STATE.open = false;
  AT_MENU_STATE.mode = 'button';
  AT_MENU_STATE.triggerStart = -1;
  const btn = document.getElementById('at-command-btn');
  if (btn) btn.classList.remove('active');
  const menu = document.getElementById('at-command-menu');
  const backdrop = document.getElementById('at-command-menu-backdrop');
  if (menu) menu.classList.remove('open');
  if (backdrop) backdrop.classList.remove('open');
  _atCommandLog('close', {});
}

function setAtCommandMenuSection(section) {
  if (!['commands', 'theme', 'format'].includes(section)) return;
  AT_MENU_STATE.section = section;
  renderAtCommandMenuList();
  _atCommandLog('section', { section });
}

// ===== KEYBOARD / POINTER DISMISSAL =====
if (!window.__atCommandDismissalInstalled) {
  window.__atCommandDismissalInstalled = true;
  document.addEventListener('keydown', (e) => {
    if (!AT_MENU_STATE.open) return;
    if (e.code === 'Space' || e.key === ' ') {
      const target = e.target;
      const isMenuControl = target && (target.closest?.('#at-command-menu') || target.closest?.('#at-command-btn'));
      if (!isMenuControl) {
        e.preventDefault();
        e.stopPropagation();
        closeAtCommandMenu();
      }
    }
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (!AT_MENU_STATE.open) return;
    const target = e.target;
    if (!target || target.closest?.('#at-command-menu') || target.closest?.('#at-command-btn')) return;
    closeAtCommandMenu();
  }, true);
}

// ===== COMMAND HELPERS =====
function getCommandAutoParent(cmd) {
  return cmd && cmd.autoParent ? getAtCommandById(cmd.autoParent) : null;
}

function hasSelectedCommand(id) {
  if (!window.APP_STATE) return false;
  return window.APP_STATE.selectedCommands.some(c => c.id === id);
}

function hasDocumentContentForAtCommands() {
  try {
    const pages = Array.from(document.querySelectorAll(".doc-page-canvas"));
    if (!pages.length) return false;
    // Reuse the editor's own definition of "real content" so the default
    // blank-document placeholders ("Start typing here... Or ask AI...", the
    // cover-page placeholder, page footers) never count as an existing
    // document. Otherwise a brand-new editor already looks "generated" and
    // the menu shows Add instead of Create.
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

// ===== CREATE <-> ADD (one card, two meanings) =====
// Before a document exists the "Create" card means "make a new document".
// Once a PDF/Word document has been generated it turns into "Add" (append to
// the existing document). Slides mode always stays "Create" (a deck is edited
// slide-by-slide, not appended to).
function isCreateModeAddable() {
  return _currentAtCommandMode() === 'pdf' && hasDocumentContentForAtCommands();
}
function resolveCreateOrAddCommand(cmd) {
  if (!cmd) return cmd;
  if (cmd.id === 'create_pdf' && isCreateModeAddable()) {
    const addCmd = getAtCommandById('add');
    if (addCmd) return addCmd;
  }
  return cmd;
}
// Keeps an already-selected Create/Add chip in step with reality: Create ->
// Add once a document exists, Add -> Create when the document is gone (new
// session, retry reset, ...). It never ADDS a chip the person did not pick and
// never removes one, it only swaps between the two meanings.
function syncCreateAddCommandSelection(opts = {}) {
  const S = window.APP_STATE;
  if (!S || !Array.isArray(S.selectedCommands)) return false;
  if (S.pendingClarify) return false; // mid-question: keep the intent the question belongs to
  const sel = S.selectedCommands;
  const useAdd = isCreateModeAddable();
  const createIdx = sel.findIndex(c => c.id === 'create_pdf' && !c.implicit);
  const addIdx = sel.findIndex(c => c.id === 'add' && !c.implicit);
  let changed = false;
  let toast = '';
  if (useAdd && createIdx > -1 && addIdx === -1) {
    const meta = getAtCommandById('add');
    if (meta) {
      sel[createIdx] = { id: meta.id, category: meta.category, label: meta.label, icon: meta.icon, param: null, implicit: false };
      changed = true;
    }
  } else if (!useAdd && addIdx > -1 && createIdx === -1) {
    const meta = getAtCommandById('create_pdf');
    if (meta) {
      const slides = _currentAtCommandMode() === 'slides';
      sel[addIdx] = {
        id: meta.id, category: meta.category,
        label: slides ? 'স্লাইড তৈরি করো' : meta.label, icon: slides ? 'slides' : meta.icon,
        param: null, implicit: false
      };
      changed = true;
      toast = 'এখনো ফাইল তৈরি হয়নি, তাই @যোগ করো এখন @তৈরি করো হয়ে গেল।';
    }
  }
  if (!changed) return false;
  if (sel.filter(c => c.id === 'add' || c.id === 'create_pdf').length > 1) {
    // never leave both chips selected
    const seen = new Set();
    S.selectedCommands = sel.filter(c => {
      if (c.id !== 'add' && c.id !== 'create_pdf') return true;
      if (seen.size) return false;
      seen.add(c.id); return true;
    });
  }
  renderSelectedCommandChips();
  if (AT_MENU_STATE.open) renderAtCommandMenuList();
  if (toast && !opts.silent && typeof displayToastNotification === 'function') displayToastNotification(toast);
  return true;
}
function _installCreateAddAutoSync() {
  if (window.__createAddAutoSyncInstalled) return;
  const host = document.getElementById('document-view-container');
  if (!host) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _installCreateAddAutoSync, { once: true });
    return;
  }
  window.__createAddAutoSyncInstalled = true;
  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try { syncCreateAddCommandSelection({ silent: !!(window.APP_STATE && window.APP_STATE.isAIGenerating) }); } catch (_) { /* best-effort */ }
    }, 400);
  };
  try { new MutationObserver(schedule).observe(host, { childList: true, subtree: true }); } catch (_) { /* ignore */ }
  host.addEventListener('input', schedule, true);
}
_installCreateAddAutoSync();

function getPrimaryIntent(sel = window.APP_STATE?.selectedCommands || []) {
  return sel.find(c => c.category === 'intent' && !['chat'].includes(c.id) && !c.implicit) ||
         sel.find(c => c.category === 'intent' && !['chat'].includes(c.id)) || null;
}

function isDocumentOperationIntent(id) {
  return ['add', 'edit', 'refine', 'refine_equation', 'redesign_diagram', 'beautify', 'refine_pagination'].includes(id);
}

// ===== CHAT COMPANION =====
// Chat used to be strictly standalone. Now, while Add / Edit / Refine /
// Refine Equation / Redesign Figure is selected, Chat can stay ON next to
// it: the message is answered with AI SUGGESTIONS (nothing in the document
// is changed), the Add/Edit chip and its page selection stay pinned, and a
// tap on a suggestion turns Chat off and applies it to the selected page(s).
const AT_CHAT_COMPANION_INTENTS = ['add', 'edit', 'refine', 'refine_equation', 'redesign_diagram'];
function _isChatCompanionIntent(id) {
  return AT_CHAT_COMPANION_INTENTS.includes(id);
}
function _isChatCompatibleCommand(cmd) {
  if (!cmd) return false;
  if (cmd.id === 'chat') return true;
  if (cmd.category === 'intent') return _isChatCompanionIntent(cmd.id);
  return cmd.category === 'target' || cmd.category === 'language';
}
function _selectionAllowsChat(sel) {
  return (sel || []).filter(c => c.id !== 'chat').every(_isChatCompatibleCommand);
}
const AT_CHAT_INCOMPATIBLE_MSG = 'চ্যাট শুধু যোগ করো / ঠিক করো / সাজিয়ে দাও-এর সাথেই চলবে। আগে অন্য কাজটা সরাও।';

// ===== DEPENDENCY MANAGEMENT (no exam/MCQ logic) =====
function ensureCommandDependencies(cmd, { silent = false } = {}) {
  if (!cmd) return false;
  if (!window.APP_STATE) return false;
  const sel = window.APP_STATE.selectedCommands;
  const hasChat = sel.some(c => c.id === 'chat');

  if (cmd.id === 'chat') {
    // Chat is only added by attemptAddAtCommand (never wipes other chips here).
    if (!_selectionAllowsChat(sel)) {
      if (!silent) showAtCommandToast(AT_CHAT_INCOMPATIBLE_MSG);
      return false;
    }
    return true;
  }
  if (hasChat && !_isChatCompatibleCommand(cmd)) {
    if (!silent) showAtCommandToast(AT_CHAT_INCOMPATIBLE_MSG);
    return false;
  }

  // No exam/MCQ auto-parent logic; only handle create_pdf parent for length commands
  if (cmd.requiresDocument && !hasDocumentContentForAtCommands()) {
    if (!silent) showAtCommandToast(`@${cmd.label}-এর জন্য আগে একটা ফাইল তৈরি থাকতে হবে।`);
    return false;
  }

  const parent = getCommandAutoParent(cmd);
  if (parent && !sel.some(c => c.id === parent.id)) {
    window.APP_STATE.selectedCommands.push({
      id: parent.id, category: parent.category, label: parent.label,
      icon: parent.icon, param: null, implicit: true
    });
    if (!silent) displayToastNotification(`@${cmd.label}-এর জন্য @${parent.label} চালু করা হলো`);
  }
  return true;
}

function normalizeAtCommandSelection() {
  if (!window.APP_STATE) return;
  const sel = window.APP_STATE.selectedCommands;
  const primary = getPrimaryIntent(sel);
  if (!primary) return;
  const parent = getCommandAutoParent(primary);
  if (parent && !sel.some(c => c.id === parent.id)) {
    sel.unshift({
      id: parent.id, category: parent.category, label: parent.label, icon: parent.icon,
      param: null, implicit: true
    });
  }
}

function getAtCommandDisabledReason(cmd) {
  if (!window.APP_STATE) return 'অ্যাপ এখনো তৈরি নয়';
  const sel = window.APP_STATE.selectedCommands;
  const hasChat = sel.some(c => c.id === 'chat');
  const primary = getPrimaryIntent(sel);
  const hasExistingDocument = hasDocumentContentForAtCommands();

  if (_COPY_CMD_IDS.includes(cmd.id) && hasAttachedCopyRefineFile()) {
    // File content, not prompt length, is the source for file-based Copy / Copy & Refine.
  } else if (_COPY_CMD_IDS.includes(cmd.id)) {
    const typed = getTypedTextLengthForCopy();
    const minChars = _copyMinCharsFor(cmd.id);
    if (typed < minChars) {
      return `${cmd.label}-এর জন্য আগে ফাইল যোগ করো, নয়তো ঘরে অন্তত ${minChars} অক্ষর লিখো (এখন ${typed}টা আছে)।`;
    }
  }

  if (hasChat && cmd.id !== 'chat' && !_isChatCompatibleCommand(cmd)) return 'আগে চ্যাট সরাও — চ্যাট শুধু যোগ করো / ঠিক করো / সাজিয়ে দাও-এর সাথেই চলে';
  if (cmd.id === 'chat' && sel.length > 0 && !_selectionAllowsChat(sel)) return 'চ্যাট শুধু যোগ করো / ঠিক করো / সাজিয়ে দাও-এর সাথেই চলে — আগে এখনকার কাজটা সরাও';

  // Defensive net for mode-restricted commands (see getModeFilteredAtCommands):
  // the menu never renders these outside their mode, but a chip added
  // programmatically (or before the creation mode was switched) is still
  // guarded here so it can never be re-applied in the wrong mode.
  if (cmd.modes && !cmd.modes.includes(_currentAtCommandMode())) {
    return cmd.modes.includes('slides') ? '@' + cmd.label + ' শুধু স্লাইড mode-এই পাওয়া যায়' : '@' + cmd.label + ' শুধু PDF/Word mode-এই পাওয়া যায়';
  }

  if (cmd.id === 'edit_deck') {
    const deck = window.APP_STATE && window.APP_STATE.slideDeck;
    const realDeck = !!(deck && Array.isArray(deck.slides) && deck.slides.length &&
      !(typeof _isBlankSlideDeck === 'function' && _isBlankSlideDeck(deck)));
    if (!realDeck) return 'আগে স্লাইড তৈরি করো';
  }

  if (cmd.category === 'intent' && !['chat'].includes(cmd.id)) {
    if (primary && primary.id !== cmd.id) {
      return `আগে @${primary.label} সরাও (ওর ×-এ চাপ দাও) — একসাথে একটাই মূল কাজ চলবে`;
    }
    if (cmd.requiresDocument && !hasExistingDocument) return 'আগে ফাইল তৈরি করো বা খোলো';
  }

  if (cmd.category === 'length') {
    if (!sel.some(c => c.id === 'create_pdf' || c.id === 'add')) return _currentAtCommandMode() === 'slides' ? 'স্লাইড বেছে নাও' : 'PDF বেছে নাও';
    const other = sel.find(c => c.category === 'length' && c.id !== cmd.id);
    if (other) return `আগে @${other.label} সরাও — একটাই আকার বেছে নাও`;
  }

  if (cmd.category === 'target') {
    if (!hasExistingDocument) return 'আগে ফাইল তৈরি করো বা খোলো';
    if (!primary || !isDocumentOperationIntent(primary.id)) {
      return 'আগে @ঠিক করো, @সাজিয়ে দাও, @সমীকরণ ঠিক করো, @ছবি সাজাও, @সুন্দর করো বা @পৃষ্ঠা সাজাও বেছে নাও';
    }
  }

  if (cmd.category === 'language') {
    if (!primary) return 'আগে @তৈরি করো বা ফাইল ঠিক করার কাজ বেছে নাও';
    const same = sel.find(c => c.category === 'language' && c.id !== cmd.id);
    if (same) return `আগে @${same.label} সরাও`;
  }

  if (cmd.category === 'visual') {
    // Canvas also works with @Copy & Refine (lets it add illustrations).
    if (!sel.some(c => c.id === 'create_pdf' || c.id === 'add' || c.id === 'copy_refine')) return 'আগে @তৈরি করো, @যোগ করো বা @Copy & Refine বেছে নাও';
  }

  return null;
}

function isAtCommandDisabled(cmd) {
  if (!cmd) return true;
  return !!getAtCommandDisabledReason(cmd);
}

// ===== MENU ITEM SELECTION =====
function chooseAtCommandFromMenu(cmd) {
  const ta = document.getElementById('chat-input-textarea');
  if (!cmd) return;
  cmd = resolveCreateOrAddCommand(cmd);
  const disabledReason = getAtCommandDisabledReason(cmd);
  if (disabledReason) {
    _atCommandLog('choose-blocked', { id: cmd.id, reason: disabledReason });
    showAtCommandToast(disabledReason);
    return;
  }

  // "New document" (create_pdf) is the one command whose actual output —
  // a PDF/Word document or a slide deck — is decided by the header's
  // creation-mode dropdown (APP_STATE.creationMode), not by which literal
  // command object was clicked; buildIntentPayload() already converts it
  // to 'create_slides' at generation time. But the chip that appears after
  // picking "New document" was always built from the raw create_pdf
  // command object, so it kept showing "Create PDF" with the document icon
  // even while "Slide Deck" was selected in the header — visually
  // contradicting what would actually be generated. This swaps only the
  // DISPLAY (label/icon) to match Slides mode; cmd.id stays 'create_pdf' so
  // every dependency/disabled-reason check above, and the create_slides
  // conversion in buildIntentPayload(), keep working unchanged.
  if (cmd.id === 'create_pdf' && window.APP_STATE && window.APP_STATE.creationMode === 'slides') {
    cmd = Object.assign({}, cmd, { label: 'স্লাইড তৈরি করো', icon: 'slides' });
  }

  // Tapping Chat again while it rides along with Add/Edit turns it OFF.
  if (cmd.id === 'chat' && hasSelectedCommand('chat') && window.APP_STATE.selectedCommands.some(c => c.id !== 'chat')) {
    removeSelectedAtCommand('chat');
    if (AT_MENU_STATE.open) renderAtCommandMenuList();
    return;
  }

  _atCommandLog('choose-start', { id: cmd.id, label: cmd.label, hasParam: !!cmd.hasParam, mode: AT_MENU_STATE.mode });
  if (cmd && !cmd.hasParam && cmd.id !== 'edit' && !ensureCommandDependencies(cmd, { silent: false })) return;

  if (ta && AT_MENU_STATE.mode === 'type' && AT_MENU_STATE.triggerStart > -1) {
    const cursorPos = ta.selectionStart;
    const before = ta.value.slice(0, AT_MENU_STATE.triggerStart);
    const after = ta.value.slice(cursorPos);
    ta.value = before + after;
    ta.selectionStart = ta.selectionEnd = before.length;
  }

  // Special handling for @edit: open page selection modal if no pageTarget yet
  if (cmd.id === 'edit') {
    if (!ensureCommandDependencies(cmd, { silent: false })) return;
    const existing = window.APP_STATE.selectedCommands.find(c => c.id === 'edit');
    if (existing && existing.param) {
      attemptAddAtCommand(cmd, existing.param);
      renderAtCommandMenuList();
      if (ta) { autoResizeTextarea(ta);
        if (!isMobilePreviewMode()) ta.focus(); }
      return;
    }
    openEditPageModal().then(pages => {
      if (pages && pages.length > 0) {
        const pageString = pages.join(' ');
        const existingCmd = window.APP_STATE.selectedCommands.find(c => c.id === 'edit');
        if (existingCmd) {
          existingCmd.param = pageString;
        } else {
          attemptAddAtCommand(cmd, pageString);
        }
        renderSelectedCommandChips();
        renderAtCommandMenuList();
        if (ta) { autoResizeTextarea(ta);
          if (!isMobilePreviewMode()) ta.focus(); }
      } else {
        if (ta) ta.focus();
      }
    });
    return;
  }

  // Every page-number command (Page, and Refine Pagination) now uses the SAME
  // page-picker modal as Edit -> Everything, instead of inserting "@page:" /
  // "@refine_pagination:" into the typing field. Typing the token by hand
  // still works as a fallback (parseAndStripInlineCommandTokens).
  const _isPageNumberCmd = cmd.id === 'page' || cmd.id === 'refine_pagination' || cmd.category === 'target';
  if (_isPageNumberCmd && typeof openEditPageModal === 'function') {
    if (!ensureCommandDependencies(cmd, { silent: false })) return;
    const _existingPage = window.APP_STATE.selectedCommands.find(c => c.id === cmd.id);
    Promise.resolve(openEditPageModal()).then(pages => {
      if (pages && pages.length > 0) {
        let list = pages;
        if (cmd.id === 'refine_pagination' && pages.length > 1) {
          list = [pages[0]];
          displayToastNotification('পৃষ্ঠা সাজানো একটা পৃষ্ঠাতেই হয় — ' + pages[0] + ' নম্বর পৃষ্ঠাটা নেওয়া হলো।');
        }
        attemptAddAtCommand(cmd, list.join(' '));
        renderSelectedCommandChips();
        if (AT_MENU_STATE.open) renderAtCommandMenuList();
      }
      if (ta) { autoResizeTextarea(ta);
        if (!isMobilePreviewMode()) ta.focus(); }
    });
    return;
  }

  if (cmd.hasParam) {
    if (!ensureCommandDependencies(cmd, { silent: false })) return;
    if (ta) {
      const pos = ta.selectionStart;
      const before = ta.value.slice(0, pos);
      const after = ta.value.slice(pos);
      ta.value = before + cmd.insertText + after;
      const newPos = pos + cmd.insertText.length;
      ta.selectionStart = ta.selectionEnd = newPos;
      autoResizeTextarea(ta);
    }
    closeAtCommandMenu();
    if (cmd.id === 'refine_pagination') {
      displayToastNotification('শুধু পৃষ্ঠার নম্বরটা English অঙ্কে লিখো (যেমন 5)');
    }
    if (ta) ta.focus();
    return;
  }

  attemptAddAtCommand(cmd, null);
  if ((cmd.id === 'copy_refine' || cmd.id === 'copy_text') && ta && !ta.value.trim() && hasAttachedCopyRefineFile()) {
    ta.value = cmd.id === 'copy_refine' ? 'Copy & Refine' : 'Copy';
    if (typeof autoResizeTextarea === 'function') autoResizeTextarea(ta);
  }
  if (cmd.id === 'chat') {
    closeAtCommandMenu();
  } else {
    const menu = document.getElementById('at-command-menu');
    const preservedScrollTop = menu ? menu.scrollTop : 0;
    renderAtCommandMenuList();
    requestAnimationFrame(() => {
      const currentMenu = document.getElementById('at-command-menu');
      if (currentMenu) currentMenu.scrollTop = preservedScrollTop;
      AT_MENU_STATE.highlightIndex = 0;
    });
  }
  if (ta) {
    autoResizeTextarea(ta);
    if (!isMobilePreviewMode() || AT_MENU_STATE.mode === 'type') ta.focus();
  }
}

function showAtCommandToast(msg) {
  displayToastNotification(msg);
  const btn = document.getElementById('at-command-btn');
  if (btn) {
    btn.style.animation = 'none';
    void btn.offsetWidth;
    btn.style.animation = 'shakeError 0.4s var(--ease)';
  }
}

function shakeChatInputField() {
  const ta = document.getElementById('chat-input-textarea');
  if (!ta) return;
  ta.classList.remove('shake-error');
  void ta.offsetWidth;
  ta.classList.add('shake-error');
  setTimeout(() => ta.classList.remove('shake-error'), 450);
}

// ===== ADD / REMOVE COMMANDS =====
function attemptAddAtCommand(cmd, param, options = {}) {
  if (!cmd || !window.APP_STATE) return false;
  let sel = window.APP_STATE.selectedCommands;

  if (cmd.id === 'chat') {
    if (!_selectionAllowsChat(sel)) {
      showAtCommandToast(AT_CHAT_INCOMPATIBLE_MSG);
      return false;
    }
    const _existingChat = sel.find(c => c.id === 'chat');
    if (_existingChat) _existingChat.autoRouted = false;
    else sel.push({ id: cmd.id, category: cmd.category, label: cmd.label, icon: cmd.icon, param: null, implicit: false });
    renderSelectedCommandChips();
    return true;
  }

  if (sel.some(c => c.id === 'chat') && !_isChatCompatibleCommand(cmd)) {
    showAtCommandToast(AT_CHAT_INCOMPATIBLE_MSG);
    return false;
  }

  if (!ensureCommandDependencies(cmd, { silent: options.silentParent !== false })) return false;

  sel = window.APP_STATE.selectedCommands;

  if (cmd.category === 'intent') {
    const existingPrimary = sel.find(c => c.category === 'intent' && c.id !== 'chat' && c.id !== cmd.id && c.id !== cmd.autoParent);
    if (existingPrimary) {
      window.APP_STATE.selectedCommands = sel.filter(c => c.id !== existingPrimary.id);
      sel = window.APP_STATE.selectedCommands;
    }
  }

  if (cmd.category !== 'content') {
    const existingSameCategory = sel.find(c => c.category === cmd.category && c.id !== 'chat' && c.id !== cmd.id && !c.implicit);
    if (existingSameCategory) {
      const idx = sel.indexOf(existingSameCategory);
      if (idx > -1) sel.splice(idx, 1);
      displayToastNotification(`'@${existingSameCategory.label}' বদলে '@${cmd.label}' নেওয়া হলো`);
    }
  }

  const already = sel.find(c => c.id === cmd.id);
  const normalizedParam = param != null ? String(param) : null;
  if (already) {
    if (param != null) already.param = normalizedParam;
    already.implicit = already.implicit && param == null ? true : false;
    already.autoRouted = false; // explicit (re-)pick: send routing must respect it
    // Keep an already-selected "New document" chip's label/icon in sync if
    // the header's creation-mode dropdown was flipped after it was picked
    // (e.g. chip added as "Create PDF", then Slides mode turned on), so a
    // stale label never lingers.
    already.label = cmd.label;
    already.icon = cmd.icon;
  } else {
    sel.push({
      id: cmd.id, category: cmd.category, label: cmd.label, icon: cmd.icon,
      param: normalizedParam, implicit: false
    });
  }

  normalizeAtCommandSelection();
  pruneDependentAtCommandSelections();
  renderSelectedCommandChips();
  return true;
}

function pruneDependentAtCommandSelections() {
  if (!window.APP_STATE) return;
  let sel = window.APP_STATE.selectedCommands.slice();
  const removed = [];

  if (sel.some(c => c.id === 'chat')) {
    // Chat may stay next to Add/Edit/Refine (+ their page/language chips);
    // anything else can't coexist with it.
    const bad = sel.filter(c => c.id !== 'chat' && !_isChatCompatibleCommand(c));
    if (bad.length) {
      removed.push(...bad);
      sel = sel.filter(c => !bad.includes(c));
    }
  }

  // Length / Canvas / language chips are no longer dropped automatically when
  // Create/Add is not selected — they stay until the person removes them.

  // Drop a length chip (Long/Short PDF vs. Detailed/Compact Deck) left over
  // from before the header's creation-mode dropdown was switched — e.g. the
  // user picked @Long PDF, then flipped to Slides mode without removing it.
  // Selected-command entries only carry {id, category, label, icon, param,
  // implicit} (see attemptAddAtCommand), not the full `modes` field, so the
  // real command definition has to be looked up by id first.
  const wrongModeLength = sel.filter(c => {
    const def = getAtCommandById(c.id);
    return def && def.modes && !def.modes.includes(_currentAtCommandMode());
  });
  if (wrongModeLength.length) {
    removed.push(...wrongModeLength);
    sel = sel.filter(c => !wrongModeLength.includes(c));
  }

  // Page (target) chips are no longer dropped automatically either.

  window.APP_STATE.selectedCommands = sel;
  if (removed.length) {
    const names = [...new Map(removed.filter(Boolean).map(c => [c.id || c.label, '@' + (c.label || c.id)])).values()];
    displayToastNotification(`${names.slice(0, 3).join(', ')} সরিয়ে দেওয়া হলো, কারণ দরকারি mode-টা চালু ছিল না।`);
  }
}

function removeSelectedAtCommand(id) {
  if (!window.APP_STATE) return;
  window.APP_STATE.selectedCommands = window.APP_STATE.selectedCommands.filter(c => c.id !== id);
  pruneDependentAtCommandSelections();
  normalizeAtCommandSelection();
  renderSelectedCommandChips();
  if (AT_MENU_STATE.open) renderAtCommandMenuList();
}

// ===== SMALL × BUTTON ON SELECTED OPTIONS (command panel) =====
// A selected card / chip in the Commands tab now carries its own small ×, so
// it can be removed right there instead of hunting for the chip in the chat
// panel. Used by the intent cards, sub-scope chips, Chat toggle and the
// Fine-tune chips.
function _ensureAtSelXStyle() {
  if (document.getElementById('at-sel-x-style')) return;
  const st = document.createElement('style');
  st.id = 'at-sel-x-style';
  st.textContent =
    '.at-sel-x{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:16px;height:16px;margin-left:6px;border-radius:50%;' +
    'background:rgba(148,163,184,.3);color:inherit;font-size:12px;font-weight:700;line-height:1;cursor:pointer;pointer-events:auto;-webkit-tap-highlight-color:transparent}' +
    '.at-sel-x:hover{background:rgba(148,163,184,.55)}' +
    '.at-intent-card.selected{position:relative}' +
    '.at-intent-card .at-sel-x{position:absolute;top:4px;right:4px;margin:0}' +
    // GLASS look for every selectable option (chat-panel chips + menu cards/chips). No colour anywhere.
    '.at-chip,.at-chip.at-chip-create,.at-chip.at-chip-format,.at-intent-card,.at-intent-card.at-intent-create,.at-subscope-chip,.at-modifier-chip,.at-recent-chip{' +
    'background:rgba(148,163,184,.16)!important;color:inherit!important;border:1px solid rgba(255,255,255,.55)!important;' +
    '-webkit-backdrop-filter:blur(12px) saturate(170%);backdrop-filter:blur(12px) saturate(170%);' +
    'box-shadow:0 2px 10px rgba(15,23,42,.08),inset 0 1px 0 rgba(255,255,255,.6)!important}' +
    '.at-intent-card.selected,.at-subscope-chip.selected,.at-modifier-chip.selected{background:rgba(148,163,184,.30)!important;' +
    'border-color:rgba(100,116,139,.55)!important;box-shadow:0 2px 12px rgba(15,23,42,.12),inset 0 1px 0 rgba(255,255,255,.7)!important}' +
    'html.dark .at-chip,html.dark .at-chip.at-chip-create,html.dark .at-chip.at-chip-format,html.dark .at-intent-card,html.dark .at-intent-card.at-intent-create,' +
    'html.dark .at-subscope-chip,html.dark .at-modifier-chip,html.dark .at-recent-chip{background:rgba(255,255,255,.08)!important;border-color:rgba(255,255,255,.18)!important;' +
    'box-shadow:0 2px 10px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.14)!important}' +
    'html.dark .at-intent-card.selected,html.dark .at-subscope-chip.selected,html.dark .at-modifier-chip.selected{background:rgba(255,255,255,.16)!important;' +
    'border-color:rgba(255,255,255,.45)!important}' +
    '.at-chip .at-chip-icon,.at-intent-icon{background:transparent!important;color:inherit!important}' +
    '.at-chip .at-chip-remove{background:rgba(148,163,184,.25)!important;color:inherit!important}' +
    '.at-chip-format .at-chip-format-text{font-size:11px;font-weight:800;letter-spacing:.3px}';
  document.head.appendChild(st);
}
function _makeAtSelectedX(id, label) {
  _ensureAtSelXStyle();
  const x = document.createElement('span');
  x.className = 'at-sel-x';
  x.setAttribute('role', 'button');
  x.setAttribute('tabindex', '0');
  x.setAttribute('aria-label', 'সরাও: ' + label);
  x.title = 'সরাও @' + label;
  x.textContent = '×';
  const stop = e => { e.stopPropagation(); };
  x.addEventListener('mousedown', stop);
  x.addEventListener('touchstart', stop, { passive: true });
  const doRemove = e => {
    e.stopPropagation();
    e.preventDefault();
    removeSelectedAtCommand(id);
    if (AT_MENU_STATE.open) renderAtCommandMenuList();
  };
  x.addEventListener('click', doRemove);
  x.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') doRemove(e); });
  return x;
}

// ===== FORMAT CHIP IN THE CHAT PANEL =====
// Any Format-tab choice other than "Default" (the "Aa" one) is shown next to
// the command chips in the chat panel, with a × that puts it back to Default.
const AT_FORMAT_CHIP_INFO = {
  english: { short: 'EN', label: 'শুধু English' },
  bengali: { short: 'BN', label: 'শুধু বাংলা' },
  english_bengali: { short: 'EN/BN', label: 'English → অনুবাদ' },
  bengali_english: { short: 'BN/EN', label: 'বাংলা → English' },
  english_bengali_explain: { short: 'EN+বা', label: 'English + বাংলা ব্যাখ্যা' },
  english_bengali_translate_explain: { short: 'EN/BN+বা', label: 'English + অনুবাদ + বাংলা ব্যাখ্যা' }
};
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
function _applyLanguageFormatChoice(id) {
  try { if (typeof choosePDFLanguageFormat === 'function') choosePDFLanguageFormat(id); } catch (e) { console.warn('[format] choosePDFLanguageFormat failed for', id, e); }
  // Mirror the manual pick (even "Default") into app.js's durable preference,
  // otherwise an older non-default value would silently win again.
  if (typeof window.setPDFLanguageFormatPreference === 'function') window.setPDFLanguageFormatPreference(id);
  if (window.PaperlyMenuPrefs) window.PaperlyMenuPrefs.save({ language: id });
  renderSelectedCommandChips();
}
window.refreshFormatChip = function () { renderSelectedCommandChips(); };

// ===== THEME CHIP IN THE CHAT PANEL =====
// A Design theme picked in the Theme tab is shown next to the command chips as just its square swatch
// (the same swatch the Theme list uses), with a x that puts the theme back to Default.
const AT_THEME_LABELS = {
  aurora: 'Aurora Flow', editorial: 'Editorial', midnight: 'Midnight Canvas', blueprint: 'Blueprint Grid',
  sage: 'Sage Minimal', minimal: 'Minimal Paper', rose: 'Rose Studio', ocean: 'Ocean Depth', highcontrast: 'High Contrast'
};
function _getCurrentThemeId() {
  try { return (typeof getActivePDFVisualFormat === 'function' ? getActivePDFVisualFormat() : 'default') || 'default'; }
  catch (_) { return 'default'; }
}
// The theme can also change from outside this file (saved choices re-applied at start-up, Reset, other code).
// Wrap applyPDFVisualFormat once so the chip always follows the real active theme.
function _installThemeChipHook() {
  const fn = window.applyPDFVisualFormat;
  if (typeof fn !== 'function') return false;
  if (fn.__themeChipHooked) return true;
  const wrapped = function () {
    const r = fn.apply(this, arguments);
    const refresh = () => { try { renderSelectedCommandChips(); } catch (_) { /* chips not ready yet */ } };
    if (r && typeof r.then === 'function') r.then(refresh, refresh); else refresh();
    return r;
  };
  wrapped.__themeChipHooked = true;
  window.applyPDFVisualFormat = wrapped;
  return true;
}
[0, 400, 1500, 4000].forEach(ms => setTimeout(_installThemeChipHook, ms));
window.addEventListener('load', _installThemeChipHook);

// ===== RENDER CHIPS =====
// Chat-panel chips show the command's own title (Create / Copy / Copy & Refine ...), WITHOUT a leading "@".
// Display only: the stored command ids are never changed.
function _chipDisplayLabel(c) { return c ? c.label : ''; }
function _chipDisplayIcon(c) { return c ? c.icon : ''; }
// Chips that are really the same selection (the same id twice) are merged into ONE chip, so the chat panel never
// shows a double selection. A hidden auto-added Create parent is not shown next to an explicit Copy chip.
function _chipDedupeKey(c) { return (c && c.id) + '|' + (c && c.param != null ? c.param : ''); }
function _dedupeChipCommands(list) {
  list = (list || []).filter(Boolean);
  if (list.some(c => _COPY_CMD_IDS.includes(c.id) && !c.implicit)) list = list.filter(c => !(c.id === 'create_pdf' && c.implicit));
  const groups = new Map();
  list.forEach(c => {
    const key = _chipDedupeKey(c);
    const g = groups.get(key);
    if (!g) { groups.set(key, { c, ids: [c.id] }); return; }
    if (!g.ids.includes(c.id)) g.ids.push(c.id);
    if (g.c.implicit && !c.implicit) g.c = c;      // prefer the explicit one as the visible chip
  });
  return Array.from(groups.values());
}
// Copy / Copy & Refine mode chip: intent chip নয়, শুধু এই mode-টাই input-এর
// উপরে দেখা যায় যাতে বোঝা যায় এখন পাঠালে copy হবে; × দিলে mode বন্ধ।
function _syncCopyModeChip() {
  let bar = document.getElementById('copy-mode-chip-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'copy-mode-chip-bar';
    const form = document.getElementById('chat-form');
    if (form && form.parentNode) form.parentNode.insertBefore(bar, form);
    else return;
  }
  const sel = (window.APP_STATE && window.APP_STATE.selectedCommands) || [];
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
    removeSelectedAtCommand(active.id);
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

function renderSelectedCommandChips() {
  try { if (window.PaperlyMenuPrefs) window.PaperlyMenuPrefs.saveCommandsSoon(); } catch (_) { /* best-effort */ }
  try { _syncCopyModeChip(); } catch (_) { /* chip is best-effort */ }
  const wrap = document.getElementById('at-command-chips');
  if (!wrap) return;
  wrap.innerHTML = '';
  // Command/intent/theme/format chips removed from UI (theme in header,
  // format in PDF setup, intent routed by Decision model). Keep state only.
  // একমাত্র ব্যতিক্রম উপরের Copy mode chip।
  wrap.style.display = 'none';
  return;
  const selectedCommands = window.APP_STATE?.selectedCommands || [];
  const commandButton = document.getElementById('at-command-btn');
  if (commandButton) {
    const hasSelection = selectedCommands.length > 0;
    commandButton.classList.toggle('has-selection', hasSelection);
    commandButton.setAttribute('aria-pressed', hasSelection ? 'true' : 'false');
    commandButton.setAttribute('aria-label', hasSelection ? `বেছে নিয়েছ: ${_dedupeChipCommands(selectedCommands).map(g => _chipDisplayLabel(g.c)).join(', ')}` : 'কী করতে চাও, বেছে নাও');
  }
  if (!window.APP_STATE) return;
  _dedupeChipCommands(selectedCommands).forEach(({ c, ids }) => {
    const chip = document.createElement('span');
    chip.className = 'at-chip';
    const _dispLabel = _chipDisplayLabel(c);
    const labelText = c.param ? `${_dispLabel.replace(/\s*\[.*?\]/, '')}:${c.param}` : _dispLabel;
    if (c.implicit) chip.classList.add('at-chip-implicit');
    const labelSpan = document.createElement('span');
    labelSpan.innerHTML = `<span class="at-chip-icon">${renderCommandIcon(_chipDisplayIcon(c))}</span><span>${labelText}</span>`;
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'at-chip-remove';
    removeBtn.setAttribute('aria-label', `সরাও: ${_dispLabel}`);
    removeBtn.textContent = '×';
    removeBtn.onclick = () => ids.forEach(id => removeSelectedAtCommand(id));
    chip.appendChild(labelSpan);
    chip.appendChild(removeBtn);
    wrap.appendChild(chip);
  });

  // Selected Design theme (anything but Default) -> show ONLY its square swatch, no name.
  const themeId = _getCurrentThemeId();
  if (themeId && themeId !== 'default') {
    const themeLabel = AT_THEME_LABELS[themeId] || themeId;
    const chip = document.createElement('span');
    chip.className = 'at-chip at-chip-theme';
    chip.title = 'থিম: ' + themeLabel;
    chip.setAttribute('aria-label', 'থিম: ' + themeLabel);
    const labelSpan = document.createElement('span');
    const sw = document.createElement('span');
    sw.className = 'at-format-swatch at-chip-swatch ' + themeId.replace(/[^a-z0-9_-]/gi, '');
    labelSpan.appendChild(sw);
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'at-chip-remove';
    removeBtn.setAttribute('aria-label', 'থিম ডিফল্টে ফিরিয়ে নাও');
    removeBtn.textContent = '×';
    removeBtn.onclick = () => {
      if (typeof choosePDFVisualFormat === 'function') choosePDFVisualFormat('default');
      else if (typeof applyPDFVisualFormat === 'function') applyPDFVisualFormat('default');
      if (window.PaperlyMenuPrefs) window.PaperlyMenuPrefs.save({ visual: 'default' });
      renderSelectedCommandChips();
      if (AT_MENU_STATE.open) renderAtCommandMenuList();
    };
    chip.appendChild(labelSpan);
    chip.appendChild(removeBtn);
    wrap.appendChild(chip);
  }

  // Non-default Format (anything other than "Aa" Default) -> show it here too.
  _ensureAtSelXStyle();
  const fmtInfo = AT_FORMAT_CHIP_INFO[_getCurrentLanguageFormatId()];
  if (fmtInfo) {
    const chip = document.createElement('span');
    chip.className = 'at-chip at-chip-format';
    chip.title = 'ফরম্যাট: ' + fmtInfo.label;
    const labelSpan = document.createElement('span');
    labelSpan.innerHTML = '<span class="at-chip-format-text">' + fmtInfo.short + '</span>';
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'at-chip-remove';
    removeBtn.setAttribute('aria-label', 'ফরম্যাট ডিফল্টে ফিরিয়ে নাও');
    removeBtn.textContent = '×';
    removeBtn.onclick = () => {
      _applyLanguageFormatChoice('default');
      if (AT_MENU_STATE.open) renderAtCommandMenuList();
    };
    chip.appendChild(labelSpan);
    chip.appendChild(removeBtn);
    wrap.appendChild(chip);
  }
}

// ===== COMMANDS TAB — NEW UI BUILDERS =====
function _makeAtCommandIconEl(iconName) {
  const span = document.createElement('span');
  span.className = 'at-intent-icon';
  span.innerHTML = renderCommandIcon(iconName);
  return span;
}

function _buildAtCommandRecentRow() {
  if (AT_MENU_STATE.query) return null;
  const ids = _getRecentAtCommandIds();
  const cmds = [...new Map(ids.map(id => getAtCommandById(id)).filter(Boolean).map(resolveCreateOrAddCommand).map(c => [c.id, c])).values()].slice(0, 3);
  if (!cmds.length) return null;
  const row = document.createElement('div');
  row.className = 'at-recent-row';
  const label = document.createElement('span');
  label.className = 'at-recent-icon';
  label.innerHTML = renderCommandIcon('history');
  row.appendChild(label);
  cmds.forEach(cmd => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'at-recent-chip';
    chip.textContent = '@' + cmd.label;
    if (isAtCommandDisabled(cmd)) chip.disabled = true;
    chip.onclick = () => _chooseAtCommandFromNewUI(cmd);
    row.appendChild(chip);
  });
  return row;
}

function _buildAtIntentGrid() {
  const filteredIds = new Set(AT_MENU_STATE.filtered.map(c => c.id));
  const groups = AT_UI_INTENT_GROUPS.filter(g => g.members.some(id => filteredIds.has(id)));
  if (!groups.length) return null;

  const grid = document.createElement('div');
  grid.className = 'at-intent-grid';

  groups.forEach(group => {
    const memberCmds = group.members.map(id => getAtCommandById(id)).filter(Boolean);
    const selectedMember = memberCmds.find(c => hasSelectedCommand(c.id));
    const allDisabled = !selectedMember && (group.key === 'create'
      ? isAtCommandDisabled(resolveCreateOrAddCommand(memberCmds[0]))
      : memberCmds.every(c => isAtCommandDisabled(c)));
    const card = document.createElement('div');
    card.className = 'at-intent-card' +
      (selectedMember ? ' selected' : '') +
      (AT_MENU_STATE.expandedGroup === group.key ? ' expanded' : '') +
      (allDisabled ? ' disabled' : '');
    card.setAttribute('role', 'option');
    card.setAttribute('aria-selected', selectedMember ? 'true' : 'false');
    if (allDisabled) {
      const _disabledReason = getAtCommandDisabledReason(group.key === 'create' ? resolveCreateOrAddCommand(memberCmds[0]) : memberCmds[0]) || '';
      card.title = _disabledReason;
      if ((group.key === 'copy' || group.key === 'copy_refine') && _disabledReason) card.onclick = () => showAtCommandToast(_disabledReason);
    } else {
      card.onclick = () => {
        if (group.key === 'create') {
          _chooseAtCommandFromNewUI(resolveCreateOrAddCommand(memberCmds[0]));
        } else if (memberCmds.length === 1) {
          _chooseAtCommandFromNewUI(memberCmds[0]);
        } else {
          AT_MENU_STATE.expandedGroup = AT_MENU_STATE.expandedGroup === group.key ? null : group.key;
          renderAtCommandMenuList();
        }
      };
    }
    const _resolvedCreate = group.key === 'create' ? resolveCreateOrAddCommand(memberCmds[0]) : null;
    const _isAddCard = !!(_resolvedCreate && _resolvedCreate.id === 'add');
    card.appendChild(_makeAtCommandIconEl(_isAddCard ? (_resolvedCreate.icon || group.icon) : group.icon));
    const label = document.createElement('p');
    label.className = 'at-intent-label';
    label.textContent = _isAddCard ? 'যোগ করো' : group.label;
    card.appendChild(label);
    if (selectedMember) card.appendChild(_makeAtSelectedX(selectedMember.id, selectedMember.label));
    grid.appendChild(card);
  });

  return grid;
}

function _buildAtSubscopePanel() {
  if (!AT_MENU_STATE.expandedGroup) return null;
  const group = AT_UI_INTENT_GROUPS.find(g => g.key === AT_MENU_STATE.expandedGroup);
  if (!group || group.members.length < 2) return null;
  const filteredIds = new Set(AT_MENU_STATE.filtered.map(c => c.id));
  const memberCmds = group.members.map(id => getAtCommandById(id)).filter(c => c && filteredIds.has(c.id));
  if (!memberCmds.length) return null;

  const panel = document.createElement('div');
  panel.className = 'at-subscope-panel';
  const label = document.createElement('p');
  label.className = 'at-subscope-label';
  label.textContent = group.key === 'create' ? 'কী তৈরি করবে?' : 'ঠিক কী ঠিক করবে?';
  panel.appendChild(label);

  const row = document.createElement('div');
  row.className = 'at-subscope-row';
  memberCmds.forEach(cmd => {
    const disabled = isAtCommandDisabled(cmd);
    const selected = hasSelectedCommand(cmd.id);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'at-subscope-chip' + (selected ? ' selected' : '') + (disabled && !selected ? ' disabled' : '');
    chip.textContent = AT_SUBSCOPE_LABELS[cmd.id] || cmd.label;
    if (disabled && !selected) {
      chip.title = getAtCommandDisabledReason(cmd) || '';
      chip.disabled = true;
    } else {
      chip.onclick = () => _chooseAtCommandFromNewUI(cmd);
      if (selected) chip.appendChild(_makeAtSelectedX(cmd.id, cmd.label));
    }
    row.appendChild(chip);
  });
  panel.appendChild(row);
  return panel;
}

function _buildChatCompanionRow() {
  const sel = window.APP_STATE ? window.APP_STATE.selectedCommands : [];
  const primary = getPrimaryIntent(sel);
  if (!primary || !_isChatCompanionIntent(primary.id)) return null;
  const chatCmd = getAtCommandById('chat');
  if (!chatCmd) return null;
  const on = sel.some(c => c.id === 'chat');

  const wrap = document.createElement('div');
  wrap.className = 'at-modifier-wrap at-chat-companion-wrap';
  const label = document.createElement('p');
  label.className = 'at-modifier-label';
  label.textContent = 'আগে AI-কে জিজ্ঞেস করো (না করলেও চলবে)';
  wrap.appendChild(label);
  const row = document.createElement('div');
  row.className = 'at-modifier-row';
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'at-modifier-chip' + (on ? ' selected' : '');
  chip.textContent = on ? 'চ্যাট চালু: AI শুধু পরামর্শ দেবে, কিছু বদলাবে না' : 'চ্যাট: AI-এর পরামর্শ নাও';
  chip.title = primary.label + ' বেছে রাখা থাকবে। AI শুধু পরামর্শ দেবে; পরামর্শে চাপ দিলেই সেটা বসবে।';
  if (on) chip.appendChild(_makeAtSelectedX('chat', chatCmd.label));
  chip.onclick = () => {
    if (on) removeSelectedAtCommand('chat');
    else attemptAddAtCommand(chatCmd, null);
    renderAtCommandMenuList();
  };
  row.appendChild(chip);
  wrap.appendChild(row);
  return wrap;
}

function _buildAtModifierRow() {
  const modifierCmds = AT_MENU_STATE.filtered.filter(c => ['length', 'target', 'language', 'visual'].includes(c.category));
  if (!modifierCmds.length) return null;

  const wrap = document.createElement('div');
  wrap.className = 'at-modifier-wrap';
  const label = document.createElement('p');
  label.className = 'at-modifier-label';
  label.textContent = 'আরো ঠিক করে নাও (না করলেও চলবে)';
  wrap.appendChild(label);

  const row = document.createElement('div');
  row.className = 'at-modifier-row';
  modifierCmds.forEach(cmd => {
    const disabled = isAtCommandDisabled(cmd);
    const selectedEntry = window.APP_STATE && window.APP_STATE.selectedCommands.find(c => c.id === cmd.id);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'at-modifier-chip' + (selectedEntry ? ' selected' : '') + (disabled && !selectedEntry ? ' disabled' : '');
    chip.textContent = selectedEntry && selectedEntry.param ? `${cmd.label.replace(/\s*\[.*?\]/, '')}: ${selectedEntry.param}` : cmd.label;
    if (selectedEntry) {
      chip.onclick = () => removeSelectedAtCommand(cmd.id);
      chip.appendChild(_makeAtSelectedX(cmd.id, cmd.label));
    } else if (disabled) {
      chip.title = getAtCommandDisabledReason(cmd) || '';
      chip.disabled = true;
    } else {
      chip.onclick = () => _chooseAtCommandFromNewUI(cmd);
    }
    row.appendChild(chip);
  });
  wrap.appendChild(row);
  return wrap;
}

// ===== RENDER MENU LIST =====
function renderAtCommandMenuList() {
  const menu = document.getElementById('at-command-menu');
  if (!menu) return;
  const preservedScrollTop = menu.scrollTop;
  menu.innerHTML = '';

  _atCommandLog('render', {
    section: AT_MENU_STATE.section,
    filteredCount: AT_MENU_STATE.filtered.length,
    highlightIndex: AT_MENU_STATE.highlightIndex,
    selectedCommands: (window.APP_STATE?.selectedCommands || []).map(c => c.id)
  });

  const closeBtn = document.createElement('button');
  closeBtn.id = 'at-command-menu-close';
  closeBtn.setAttribute('aria-label', 'মেনু বন্ধ করো');
  closeBtn.innerHTML = renderCommandIcon('close');
  closeBtn.onclick = () => closeAtCommandMenu();
  menu.appendChild(closeBtn);

  const sectionNav = document.createElement('nav');
  sectionNav.className = 'at-command-section-nav';
  [
    { id: 'commands', label: 'কাজ' },
    { id: 'theme', label: 'থিম' },
    { id: 'format', label: 'ফরম্যাট' }
  ].forEach(section => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'at-command-section-tab' + (AT_MENU_STATE.section === section.id ? ' active' : '');
    button.textContent = section.label;
    button.setAttribute('aria-selected', AT_MENU_STATE.section === section.id ? 'true' : 'false');
    button.onclick = () => setAtCommandMenuSection(section.id);
    sectionNav.appendChild(button);
  });
  menu.appendChild(sectionNav);

  // Note: AT_MENU_STATE.filtered only drives the Commands tab's search — a
  // no-results search there must not blank out the Theme/Format tabs too
  // (they don't use `filtered` at all), so the empty case is handled
  // per-section below (inside the Commands section) instead of here.

  const commandSection = document.createElement('section');
  commandSection.className = 'at-command-section';
  commandSection.hidden = AT_MENU_STATE.section !== 'commands';

  const recentRow = _buildAtCommandRecentRow();
  if (recentRow) commandSection.appendChild(recentRow);

  const intentLabel = document.createElement('p');
  intentLabel.className = 'at-intent-section-label';
  intentLabel.textContent = 'কী করতে চাও?';
  commandSection.appendChild(intentLabel);

  const grid = _buildAtIntentGrid();
  if (grid) {
    commandSection.appendChild(grid);
    const subscope = _buildAtSubscopePanel();
    if (subscope) commandSection.appendChild(subscope);
  } else {
    const empty = document.createElement('div');
    empty.className = 'at-command-empty';
    empty.textContent = 'মিলছে এমন কাজ নেই';
    commandSection.appendChild(empty);
  }

  const chatCompanionRow = _buildChatCompanionRow();
  if (chatCompanionRow) commandSection.appendChild(chatCompanionRow);

  const modifierRow = _buildAtModifierRow();
  if (modifierRow) commandSection.appendChild(modifierRow);

  menu.appendChild(commandSection);

  // Theme section (PDF design and typography formats)
  _ensureThemeFullWidthStyle();
  _ensureCommandOptionOutlineStyle();
  const formatWrap = document.createElement('div');
  formatWrap.className = 'at-format-section at-theme-section';
  formatWrap.hidden = AT_MENU_STATE.section !== 'theme';

  const formatTitle = document.createElement('div');
  formatTitle.className = 'at-command-section-title';
  formatTitle.textContent = 'থিম ও লেখার ধরন';
  formatWrap.appendChild(formatTitle);

  const visualTitle = document.createElement('div');
  visualTitle.className = 'at-format-title';
  visualTitle.textContent = 'ডিজাইন';
  formatWrap.appendChild(visualTitle);

  const currentFormat = typeof getActivePDFVisualFormat === 'function' ? getActivePDFVisualFormat() : 'default';
  [
    { id: 'default', label: 'ডিফল্ট', desc: 'আগের PDF-এর চেহারা · Arial + Times' },
    { id: 'aurora', label: 'Aurora Flow', desc: 'টিল রঙ · Outfit + Inter' },
    { id: 'editorial', label: 'Editorial', desc: 'ক্রিম রঙ · Playfair Display + Lora' },
    { id: 'midnight', label: 'Midnight Canvas', desc: 'গাঢ় নীল · Sora + Inter' },
    { id: 'blueprint', label: 'Blueprint Grid', desc: 'টেকনিক্যাল · Space Grotesk + IBM Plex' },
    { id: 'sage', label: 'Sage Minimal', desc: 'হালকা সবুজ · DM Serif + Nunito Sans' },
    { id: 'minimal', label: 'Minimal Paper', desc: 'শান্ত সাদা · Manrope + Source Serif' },
    { id: 'rose', label: 'Rose Studio', desc: 'হালকা গোলাপি · Cormorant + Nunito' },
    { id: 'ocean', label: 'Ocean Depth', desc: 'নীল · Montserrat + Open Sans' },
    { id: 'highcontrast', label: 'High Contrast', desc: 'গাঢ় কালো · Archivo + Atkinson' }
  ].forEach(f => {
    const row = document.createElement('div');
    row.className = 'at-format-item at-visual-format-item' + (currentFormat === f.id ? ' active' : '');
    row.onclick = () => {
      if (typeof choosePDFVisualFormat === 'function') choosePDFVisualFormat(f.id);
      if (window.PaperlyMenuPrefs) window.PaperlyMenuPrefs.save({ visual: f.id });
      renderSelectedCommandChips();
    };
    const sw = document.createElement('span');
    sw.className = 'at-format-swatch ' + f.id;
    const info = document.createElement('span');
    info.className = 'at-cmd-text';
    const label = document.createElement('span');
    label.className = 'at-cmd-label';
    label.textContent = f.label;
    const desc = document.createElement('span');
    desc.className = 'at-cmd-desc';
    desc.textContent = f.desc;
    info.append(label, desc);
    row.append(sw, info);
    formatWrap.appendChild(row);
  });

  const textTitle = document.createElement('div');
  textTitle.className = 'at-format-title';
  textTitle.style.marginTop = '8px';
  textTitle.textContent = 'লেখার font';
  formatWrap.appendChild(textTitle);

  const currentTextFormat = typeof getActivePDFTextFormat === 'function' ? getActivePDFTextFormat() : 'default';
  [
    { id: 'default', label: 'ডিফল্ট', desc: 'আগের লেখার ধরন' },
    { id: 'academic', label: 'একাডেমিক', desc: 'Serif · আনুষ্ঠানিক · ফাঁকা ফাঁকা' },
    { id: 'modern', label: 'আধুনিক', desc: 'Sans-serif · মোটা · পরিষ্কার' },
    { id: 'compact', label: 'ঘন', desc: 'ঘন লেখা · জায়গা বাঁচে' }
  ].forEach(f => {
    const row = document.createElement('div');
    row.className = 'at-format-item at-text-format-item' + (currentTextFormat === f.id ? ' active' : '');
    row.onclick = () => {
      if (typeof choosePDFTextFormat === 'function') choosePDFTextFormat(f.id);
      if (window.PaperlyMenuPrefs) window.PaperlyMenuPrefs.save({ text: f.id });
    };
    const sw = document.createElement('span');
    sw.className = 'at-text-swatch ' + f.id;
    sw.textContent = 'Aa';
    const info = document.createElement('span');
    info.className = 'at-cmd-text';
    const label = document.createElement('span');
    label.className = 'at-cmd-label';
    label.textContent = f.label;
    const desc = document.createElement('span');
    desc.className = 'at-cmd-desc';
    desc.textContent = f.desc;
    info.append(label, desc);
    row.append(sw, info);
    formatWrap.appendChild(row);
  });

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'at-format-reset';
  resetBtn.textContent = 'সব ফরম্যাট ডিফল্টে ফিরিয়ে নাও';
  resetBtn.onclick = () => {
    if (typeof applyPDFVisualFormat === 'function') applyPDFVisualFormat('default');
    if (typeof applyPDFTextFormat === 'function') applyPDFTextFormat('default');
    if (typeof applyPDFLanguageFormat === 'function') applyPDFLanguageFormat('default');
    if (typeof window.setPDFLanguageFormatPreference === 'function') window.setPDFLanguageFormatPreference('default');
    if (typeof window.setBnExplainDensity === 'function') window.setBnExplainDensity('normal');
    if (window.PaperlyMenuPrefs) window.PaperlyMenuPrefs.save({ visual: 'default', text: 'default', language: 'default' });
    renderAtCommandMenuList();
    renderSelectedCommandChips();
    displayToastNotification('PDF-এর পেছনের রঙ আর লেখা ডিফল্টে ফিরিয়ে আনা হলো');
  };
  formatWrap.appendChild(resetBtn);
  menu.appendChild(formatWrap);

  const languageWrap = document.createElement('div');
  languageWrap.className = 'at-format-section at-language-section';
  languageWrap.hidden = AT_MENU_STATE.section !== 'format';
  const languageTitle = document.createElement('div');
  languageTitle.className = 'at-command-section-title';
  languageTitle.textContent = 'ফরম্যাট';
  languageWrap.appendChild(languageTitle);

  // getActivePDFLanguageFormat() may not know the newest format id, so when it reports
  // 'default' fall back to app.js's durable preference (which does).
  const currentLanguageFormat = _getCurrentLanguageFormatId();
  [
    { id: 'default', label: 'ডিফল্ট', desc: 'তুমি যে ভাষায় লিখবে, সেই ভাষাতেই হবে' },
    { id: 'english', label: 'শুধু English', desc: 'সবকিছু English-এ লিখবে' },
    { id: 'bengali', label: 'শুধু বাংলা', desc: 'সবকিছু বাংলায় লিখবে' },
    { id: 'english_bengali', label: 'English → অনুবাদ', desc: 'আগে English, তারপর তার বাংলা অনুবাদ (বড়, আরাম করে পড়ার মতো অংশে)' },
    { id: 'bengali_english', label: 'বাংলা → English', desc: 'আগে বাংলা, তারপর তার English অনুবাদ (বড়, আরাম করে পড়ার মতো অংশে)' },
    { id: 'english_bengali_explain', label: 'English + বাংলা ব্যাখ্যা', desc: 'English নোট, আর শুধু কঠিন বা নতুন ধারণার জন্য বিস্তারিত সহজ বাংলা ব্যাখ্যা (অনুবাদ নয়)', swatchClass: 'english_bengali' },
    { id: 'english_bengali_translate_explain', label: 'English + অনুবাদ + বাংলা ব্যাখ্যা', desc: 'আগে English, তারপর তার বাংলা অনুবাদ (বড় অংশে), তারপর কঠিন বা নতুন ধারণার বিস্তারিত সহজ বাংলা ব্যাখ্যা', swatchClass: 'english_bengali' }
  ].forEach(f => {
    const row = document.createElement('div');
    row.className = 'at-format-item' + (currentLanguageFormat === f.id ? ' active' : '');
    row.onclick = () => { _applyLanguageFormatChoice(f.id); };
    const sw = document.createElement('span');
    sw.className = 'at-language-swatch ' + (f.swatchClass || f.id) + (f.id === 'english_bengali_translate_explain' ? ' at-sw-wide' : '');
    sw.textContent = f.id === 'default' ? 'Aa' : f.id === 'english' ? 'EN' : f.id === 'bengali' ? 'BN' : f.id === 'english_bengali' ? 'EN/BN' : f.id === 'english_bengali_explain' ? 'EN+বা' : f.id === 'english_bengali_translate_explain' ? 'EN/BN+বা' : 'BN/EN';
    const info = document.createElement('span');
    info.className = 'at-cmd-text';
    const label = document.createElement('span');
    label.className = 'at-cmd-label';
    label.textContent = f.label;
    const desc = document.createElement('span');
    desc.className = 'at-cmd-desc';
    desc.textContent = f.desc;
    info.append(label, desc);
    const _hasBnExplain = _EXT_LANG_FORMAT_IDS.includes(f.id);
    if (_hasBnExplain) _applyBnDescSeeMore(info, desc, f.id);
    row.append(sw, info);
    if (_hasBnExplain) row.appendChild(_buildBnDensityButton());
    languageWrap.appendChild(row);
  });
  menu.appendChild(languageWrap);

  menu.scrollTop = preservedScrollTop;
  requestAnimationFrame(() => { menu.scrollTop = preservedScrollTop; });
}

// ===== "EN+বা" BENGALI AMOUNT BUTTON (normal -> high -> extra) =====
// Small icon on the "English + Bengali Explained" row. Tapping it cycles the level and
// does NOT select/deselect the row. The level is stored by app.js (getBnExplainDensity /
// setBnExplainDensity) and read when the PDF prompt is built.
const BN_DENSITY_LEVELS = [
  { id: 'normal', label: 'সাধারণ', hint: 'বেছে বেছে: শুধু কঠিন বা নতুন ধারণা' },
  { id: 'high',   label: 'বেশি',   hint: 'আরো বেশি বিষয়ে বাংলা ব্যাখ্যা পাবে' },
  { id: 'extra',  label: 'সবচেয়ে বেশি',  hint: 'প্রায় প্রতিটা ধারণাতেই বাংলা ব্যাখ্যা পাবে' }
];

// ===== THEME TAB: rows span the full horizontal width of the menu =====
function _ensureThemeFullWidthStyle() {
  if (document.getElementById('at-theme-fullwidth-style')) return;
  const st = document.createElement('style');
  st.id = 'at-theme-fullwidth-style';
  st.textContent =
    '.at-format-section.at-theme-section{display:flex;flex-direction:column;align-items:stretch;width:100%;max-width:none;box-sizing:border-box}' +
    '.at-format-section.at-theme-section[hidden]{display:none}' +
    '.at-theme-section .at-format-title,.at-theme-section .at-format-reset{width:100%;max-width:none;box-sizing:border-box}' +
    '.at-theme-section .at-format-item{display:flex;align-items:center;gap:10px;width:100%;max-width:none;min-width:0;box-sizing:border-box;margin-left:0;margin-right:0}' +
    '.at-theme-section .at-format-item .at-cmd-text{flex:1 1 auto;min-width:0}';
  document.head.appendChild(st);
}

// ===== COMMANDS TAB: light border + soft shading around every option so each one reads clearly =====
function _ensureCommandOptionOutlineStyle() {
  if (document.getElementById('at-cmd-outline-style')) return;
  const st = document.createElement('style');
  st.id = 'at-cmd-outline-style';
  const base = '.at-intent-card,.at-recent-chip,.at-subscope-chip,.at-modifier-chip';
  st.textContent =
    base + '{box-sizing:border-box;border:1px solid rgba(148,163,184,.45);box-shadow:0 1px 2px rgba(15,23,42,.06);transition:border-color .15s,box-shadow .15s,background-color .15s}' +
    '.at-intent-card:not(.selected):not(.disabled),.at-recent-chip,.at-subscope-chip:not(.selected):not(.disabled),.at-modifier-chip:not(.selected):not(.disabled){background-color:rgba(148,163,184,.10)}' +
    '.at-intent-card:not(.disabled):hover,.at-recent-chip:hover,.at-subscope-chip:not(.disabled):hover,.at-modifier-chip:not(.disabled):hover{border-color:rgba(79,125,243,.6);box-shadow:0 2px 6px rgba(15,23,42,.10)}' +
    '.at-intent-card.selected,.at-subscope-chip.selected,.at-modifier-chip.selected{border-color:rgba(79,125,243,.75);box-shadow:0 0 0 1px rgba(79,125,243,.25)}' +
    '.at-intent-card.disabled,.at-subscope-chip.disabled,.at-modifier-chip.disabled{border-color:rgba(148,163,184,.28);box-shadow:none}' +
    'html.dark ' + base.split(',').join(',html.dark ') + '{border-color:rgba(148,163,184,.30);box-shadow:0 1px 2px rgba(0,0,0,.35)}' +
    'html.dark .at-intent-card:not(.selected):not(.disabled),html.dark .at-recent-chip,html.dark .at-subscope-chip:not(.selected):not(.disabled),html.dark .at-modifier-chip:not(.selected):not(.disabled){background-color:rgba(148,163,184,.08)}' +
    'html.dark .at-intent-card.selected,html.dark .at-subscope-chip.selected,html.dark .at-modifier-chip.selected{border-color:rgba(147,180,255,.7)}';
  document.head.appendChild(st);
}

function _ensureBnDensityStyle() {
  if (document.getElementById('at-bn-density-style')) return;
  const st = document.createElement('style');
  st.id = 'at-bn-density-style';
  st.textContent =
    '.at-bn-density{margin-left:auto;flex:0 0 auto;display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:999px;' +
    'border:1px solid rgba(148,163,184,.45);background:rgba(148,163,184,.12);color:inherit;font:inherit;font-size:11px;font-weight:700;line-height:1;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '.at-bn-density:active{transform:scale(.94)}' +
    '.at-bn-density svg{display:block;width:14px;height:14px}' +
    '.at-bn-density .bar{fill:currentColor;opacity:.25}' +
    '.at-bn-density .bar.on{opacity:1}' +
    '.at-bn-density.lv-high{color:#2563eb;border-color:rgba(37,99,235,.5);background:rgba(37,99,235,.1)}' +
    '.at-bn-density.lv-extra{color:#c2410c;border-color:rgba(194,65,12,.5);background:rgba(194,65,12,.1)}' +
    'html.dark .at-bn-density.lv-high{color:#93b4ff}html.dark .at-bn-density.lv-extra{color:#fdba74}' +
    '.at-cmd-text.at-bn-info{flex:1 1 auto;min-width:0}' +
    '.at-cmd-desc.at-clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden}' +
    '.at-see-more{display:inline-block;margin-top:2px;padding:0;border:0;background:transparent;color:#4f7df3;font:inherit;font-size:11px;font-weight:700;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    'html.dark .at-see-more{color:#93b4ff}' +
    '.at-language-swatch.at-sw-wide{font-size:9px;letter-spacing:0;white-space:nowrap}';
  document.head.appendChild(st);
}

// Long description of the "English + Bengali Explained" row: one line by default, "See more" opens it.
const _bnDescOpenMap = {};
function _applyBnDescSeeMore(info, desc, key) {
  key = key || 'english_bengali_explain';
  _ensureBnDensityStyle();
  info.classList.add('at-bn-info');
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'at-see-more';
  const paint = () => {
    const open = !!_bnDescOpenMap[key];
    desc.classList.toggle('at-clamp', !open);
    more.textContent = open ? 'কম দেখো' : 'আরো দেখো';
    more.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  const stop = e => { e.stopPropagation(); };
  more.addEventListener('mousedown', stop);
  more.addEventListener('touchstart', stop, { passive: true });
  more.addEventListener('click', e => {
    e.stopPropagation();
    e.preventDefault();
    _bnDescOpenMap[key] = !_bnDescOpenMap[key];
    paint();
  });
  paint();
  info.appendChild(more);
}

function _getBnDensityLevel() {
  try { return typeof window.getBnExplainDensity === 'function' ? window.getBnExplainDensity() : 'normal'; }
  catch (_) { return 'normal'; }
}

function _paintBnDensityButton(btn, level) {
  const idx = Math.max(0, BN_DENSITY_LEVELS.findIndex(l => l.id === level));
  const info = BN_DENSITY_LEVELS[idx];
  btn.className = 'at-bn-density lv-' + info.id;
  btn.innerHTML =
    '<svg viewBox="0 0 14 14" aria-hidden="true">' +
      '<rect class="bar' + (idx >= 0 ? ' on' : '') + '" x="1" y="9" width="3" height="4" rx="1"/>' +
      '<rect class="bar' + (idx >= 1 ? ' on' : '') + '" x="5.5" y="5.5" width="3" height="7.5" rx="1"/>' +
      '<rect class="bar' + (idx >= 2 ? ' on' : '') + '" x="10" y="1" width="3" height="12" rx="1"/>' +
    '</svg><span>' + info.label + '</span>';
  const t = 'বাংলা ব্যাখ্যা কতটা হবে: ' + info.label + ' — ' + info.hint + '। বদলাতে চাপ দাও।';
  btn.title = t;
  btn.setAttribute('aria-label', t);
}

function _buildBnDensityButton() {
  _ensureBnDensityStyle();
  const btn = document.createElement('button');
  btn.type = 'button';
  _paintBnDensityButton(btn, _getBnDensityLevel());
  const stop = e => { e.stopPropagation(); };
  btn.addEventListener('mousedown', stop);
  btn.addEventListener('touchstart', stop, { passive: true });
  btn.addEventListener('click', e => {
    e.stopPropagation();
    e.preventDefault();
    const cur = _getBnDensityLevel();
    const i = BN_DENSITY_LEVELS.findIndex(l => l.id === cur);
    const next = BN_DENSITY_LEVELS[(i + 1) % BN_DENSITY_LEVELS.length];
    const saved = typeof window.setBnExplainDensity === 'function' ? window.setBnExplainDensity(next.id) : next.id;
    _paintBnDensityButton(btn, saved);
    try { displayToastNotification('বাংলা ব্যাখ্যা: ' + next.label); } catch (_) {}
  });
  return btn;
}

// ===== FILTER =====
function filterAtCommandMenu(query) {
  const q = (query || '').toLowerCase();
  const modeCommands = getModeFilteredAtCommands();
  AT_MENU_STATE.filtered = !q ? _orderedAtCommands(modeCommands) :
    _orderedAtCommands(modeCommands.filter(c => c.label.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)));
  AT_MENU_STATE.highlightIndex = 0;
  renderAtCommandMenuList();
  _atCommandLog('filter', { query: q, count: AT_MENU_STATE.filtered.length });
}

function moveAtCommandHighlight(delta) {
  if (!AT_MENU_STATE.filtered.length) return;
  AT_MENU_STATE.highlightIndex = (AT_MENU_STATE.highlightIndex + delta + AT_MENU_STATE.filtered.length) % AT_MENU_STATE.filtered.length;
  renderAtCommandMenuList();
}

function chooseHighlightedAtCommand() {
  const cmd = AT_MENU_STATE.filtered[AT_MENU_STATE.highlightIndex];
  if (cmd && !isAtCommandDisabled(cmd)) chooseAtCommandFromMenu(cmd);
}

// ===== CHAT INPUT HANDLING =====
function handleChatInputChanged(ta, event) {
  autoResizeTextarea(ta);
  const cursorPos = ta.selectionStart;
  const textBeforeCursor = ta.value.slice(0, cursorPos);
  const atMatch = null; // commands removed: Decision model routes plain chat
  if (atMatch) {
    const query = atMatch[1];
    const triggerIdx = cursorPos - query.length - 1;
    AT_MENU_STATE.mode = 'type';
    AT_MENU_STATE.triggerStart = triggerIdx;
    if (!AT_MENU_STATE.open) openAtCommandMenu('type');
    filterAtCommandMenu(query);
  } else if (AT_MENU_STATE.open && AT_MENU_STATE.mode === 'type') {
    closeAtCommandMenu();
  }
  _syncCopyReadyState();
}

// ===== PARSE INLINE COMMAND TOKENS =====
function parseAndStripInlineCommandTokens(text) {
  let result = text;
  const pageCmd = getAtCommandById('page');
  const pageMatch = result.match(pageCmd.paramPattern);
  if (pageMatch) {
    attemptAddAtCommand(pageCmd, pageMatch[1].replace(/\s*,\s*/g, ' ').replace(/\s+/g, ' ').trim());
    result = result.replace(pageCmd.paramPattern, '').trim();
  }
  const refineAlias = /@refine\b/i;
  if (refineAlias.test(result) && !/@refine_(equation|pagination)\b/i.test(result)) {
    attemptAddAtCommand(getAtCommandById('refine'), null, { silentParent: true });
    result = result.replace(refineAlias, '').trim();
  }
  const refinePagCmd = getAtCommandById('refine_pagination');
  const refinePagMatch = result.match(refinePagCmd.paramPattern);
  if (refinePagMatch) {
    attemptAddAtCommand(refinePagCmd, refinePagMatch[1]);
    result = result.replace(refinePagCmd.paramPattern, '').trim();
  }
  return result;
}

// ===== BUILD INTENT PAYLOAD =====
function buildIntentPayload() {
  if (!window.APP_STATE) return null;
  const sel = window.APP_STATE.selectedCommands;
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

  // The @ menu only ever exposes a single "New document" creation command
  // (create_pdf). Which kind of thing that actually produces — a PDF/Word
  // document or a slide deck — is decided by the header's creation-mode
  // dropdown (APP_STATE.creationMode), not by a separate command.
  let resolvedIntent = intentCmd.id;
  if (resolvedIntent === 'create_pdf' && window.APP_STATE && window.APP_STATE.creationMode === 'slides') {
    resolvedIntent = 'create_slides';
  }

  return {
    intent: resolvedIntent,
    // "Extra Detailed" runs through the normal long-PDF flow (length:'long_pdf') with extraDetail:true on top.
    length: lengthCmd ? (lengthCmd.id === EXTRA_DETAILED_CMD_ID ? 'long_pdf' : lengthCmd.id) : null,
    extraDetail: !!(lengthCmd && lengthCmd.id === EXTRA_DETAILED_CMD_ID),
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
    // Set only when the "Edit Slide N" chip (pinned via the pencil icon in
    // the slide thumbnail rail — see slide-studio.js:startSlideAIEditCommand)
    // is the active command. 1-based slide number, or null otherwise. This is
    // the FOCUS slide ("this slide" = N); the operation-based editor in
    // slide-studio.js (editSlideDeckViaAI) may still move/merge/split/re-layout
    // other slides when the request names them. "Edit Deck" has intent
    // 'edit_deck' and no focus slide (slideEditTarget stays null).
    slideEditTarget: (intentCmd.id === 'edit_slide' && intentCmd.param) ? parseInt(intentCmd.param, 10) : null,
    // Set only when the "✨ Custom Background" chip (pinned via the swatch
    // in the Background picker — see slide-studio.js:startCustomSlideBackgroundCommand)
    // is the active command. Either the string "all" or a 1-based slide
    // number (as a string), or null otherwise.
    bgEditTarget: (intentCmd.id === 'custom_background' && intentCmd.param) ? intentCmd.param : null
  };
}

// ===== BUILD INSTRUCTION TEXT =====
function buildAtCommandInstructionText(intentPayload) {
  if (!intentPayload || !intentPayload.intent) return '';
  // Some callers (the direct-mode PDF generators in app.js) build a small
  // synthetic payload like { intent: 'create_pdf', length, language } that has
  // no `visual` field at all. Without this fallback such a payload looked like
  // "Canvas not selected" and the prompt below told the AI "ILLUSTRATIONS: OFF
  // — do NOT add any illustration", even though the person had turned Canvas
  // on. When `visual` is missing (undefined), fall back to the Canvas decision
  // the send handler already stored in APP_STATE.canvasIllustrationsEnabled.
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

  return `\n\n=== USER EXPLICIT @ COMMAND SELECTION (SOURCE OF TRUTH — follow exactly, do NOT guess intent from free text) ===\nUser explicitly selected: ${parts.join('; ')}.\n=== END @ COMMAND SELECTION ===\n`;
}

// ============================================================
// WINDOW EXPOSURE – Command Menu
// ============================================================
window.toggleAtCommandMenu = toggleAtCommandMenu;
window.closeAtCommandMenu = closeAtCommandMenu;
window.renderAtCommandMenuList = renderAtCommandMenuList;
window.chooseAtCommandFromMenu = chooseAtCommandFromMenu;
window.filterAtCommandMenu = filterAtCommandMenu;
window.moveAtCommandHighlight = moveAtCommandHighlight;
window.chooseHighlightedAtCommand = chooseHighlightedAtCommand;
window.parseAndStripInlineCommandTokens = parseAndStripInlineCommandTokens;
window.buildIntentPayload = buildIntentPayload;
window.buildAtCommandInstructionText = buildAtCommandInstructionText;
window.renderSelectedCommandChips = renderSelectedCommandChips;
window.attemptAddAtCommand = attemptAddAtCommand;
window.removeSelectedAtCommand = removeSelectedAtCommand;
window.getAtCommandDisabledReason = getAtCommandDisabledReason;
window.isAtCommandDisabled = isAtCommandDisabled;
window.handleChatInputChanged = handleChatInputChanged;
window.showAtCommandToast = showAtCommandToast;
window.shakeChatInputField = shakeChatInputField;
window.pruneDependentAtCommandSelections = pruneDependentAtCommandSelections;
window.normalizeAtCommandSelection = normalizeAtCommandSelection;
window.ensureCommandDependencies = ensureCommandDependencies;
window.getCommandAutoParent = getCommandAutoParent;
window.hasSelectedCommand = hasSelectedCommand;
window.hasDocumentContentForAtCommands = hasDocumentContentForAtCommands;
window.getPrimaryIntent = getPrimaryIntent;
window.resolveCreateOrAddCommand = resolveCreateOrAddCommand;
window.syncCreateAddCommandSelection = syncCreateAddCommandSelection;
window.isCreateModeAddable = isCreateModeAddable;
window.isDocumentOperationIntent = isDocumentOperationIntent;
window.isChatCompatibleCommand = _isChatCompatibleCommand;
// ===== PINNING: keep Add / Edit / Refine + their page selection after send =====
// Before, every chip except Chat / Edit Slide was cleared after one send, so
// the next message had no command (and no page) and the user was asked to
// pick the page again. A page-scoped Add/Edit/Refine chip, its Page chip and
// Chat (when on) now stay pinned until the user removes them by hand.
function keepAtCommandAfterSend(c, sel) {
  // Every selected command (intent, Canvas, Page, Detailed/Compact, language,
  // Chat ...) now stays selected after a send until the person removes it by hand.
  return !!c && c.id !== 'chat';
}
window.keepAtCommandAfterSend = keepAtCommandAfterSend;

// ========================================================================
// SAVED MENU CHOICES — last selected command / Design / Text font / Format / Instruction
// ------------------------------------------------------------------------
// Every MANUAL change is saved on the device at once and pushed to the cloud
// (debounced). On the next launch the saved choices are re-applied and then
// left alone: nothing in here ever changes them on its own — only the person
// changing them by hand does (or the "Reset all formats" button).
//
// Cloud hook (implemented in paperly-cloud.js):
//   PaperlyCloud.saveMenuPrefs(prefsObject)   -> Promise
//   PaperlyCloud.loadMenuPrefs()              -> Promise<prefsObject | null>
// While those two do not exist, a 'paperly:menu-prefs-changed' event is fired
// with the payload as event.detail, and the choices are still kept locally.
// The newer `updatedAt` always wins when local and cloud copies differ.
// ========================================================================
const PaperlyMenuPrefs = (function () {
  const KEY = 'paperly_menu_prefs_v1';
  // Chips that only make sense for the current document / slide: never saved.
  const SESSION_ONLY = ['chat', 'edit_slide', 'custom_background', 'refine_pagination'];
  let ready = false, restoring = false, pushTimer = null, cmdTimer = null;

  function normalize(o) {
    o = (o && typeof o === 'object') ? o : {};
    const str = v => (typeof v === 'string' && v) ? v : null;
    return {
      visual: str(o.visual), text: str(o.text), language: str(o.language),
      commands: Array.isArray(o.commands)
        ? o.commands.filter(c => c && typeof c.id === 'string' && c.id !== 'chat').map(c => ({ id: c.id, param: c.param == null ? null : String(c.param) }))
        : null,
      recents: Array.isArray(o.recents) ? o.recents.filter(x => typeof x === 'string').slice(0, 5) : null,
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

  function snapshotCommands() {
    const sel = (window.APP_STATE && window.APP_STATE.selectedCommands) || [];
    return sel
      .filter(c => c && !c.implicit && !SESSION_ONLY.includes(c.id) && c.category !== 'target')
      .map(c => ({ id: c.id, param: c.category === 'language' ? (c.param || null) : null }));
  }
  function saveCommandsSoon() {
    if (!ready || restoring) return;
    clearTimeout(cmdTimer);
    cmdTimer = setTimeout(() => {
      const snap = snapshotCommands();
      if (JSON.stringify(snap) === JSON.stringify(data.commands || [])) return;
      save({ commands: snap });
    }, 150);
  }

  function restoreCommands(list) {
    const S = window.APP_STATE;
    if (!S || !Array.isArray(list) || !list.length) return;
    if ((S.selectedCommands || []).length) return;          // never override what is already picked
    list.map(x => ({ x, def: getAtCommandById(x.id) })).filter(o => o.def)
      .sort((a, b) => (a.def.category === 'intent' ? 0 : 1) - (b.def.category === 'intent' ? 0 : 1))
      .forEach(({ x, def }) => {
        let cmd = resolveCreateOrAddCommand(def);
        if (cmd.id === 'create_pdf' && S.creationMode === 'slides') cmd = Object.assign({}, cmd, { label: 'স্লাইড তৈরি করো', icon: 'slides' });
        if (cmd.hasParam) return;
        if (getAtCommandDisabledReason(cmd)) return;        // e.g. Edit with no document yet
        attemptAddAtCommand(cmd, x.param, { silentParent: true });
      });
    renderSelectedCommandChips();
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
      if (d.recents) { try { localStorage.setItem(AT_RECENTS_KEY, JSON.stringify(d.recents)); } catch (_) {} }
      if (d.commands) { try { restoreCommands(d.commands); } catch (e) { console.warn('[menu prefs] command restore skipped', e); } }
      if (AT_MENU_STATE.open) renderAtCommandMenuList();
      try { renderSelectedCommandChips(); } catch (_) {}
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

  return { save, saveCommandsSoon, restore, syncFromCloud: pullCloud, get: () => JSON.parse(JSON.stringify(data)) };
})();
window.PaperlyMenuPrefs = PaperlyMenuPrefs;
