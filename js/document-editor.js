// ========================================================================
// LAYOUT ENGINE UPDATE (this round)
//   1. Load once      : identical content is never re-loaded; typing never triggers
//                       a full reload; the document is revealed once, when final
//                       (a skeleton page + loading bar is shown meanwhile, never a blank).
//   2. Margin safety  : _flowAll / _fitSplit split text, list items, table rows and
//                       box children recursively - nothing stays below the margin.
//                       A heading (topic / sub-topic) whose text starts on the next
//                       page travels with it.
//   3. No blank space : free room is filled from the next page (last line that fits).
//   4/5. Equations    : _normalizeEquationLayoutHTML - large equations on their own
//                       centred line; variable equations max 2 "=" per line,
//                       numeric ones may chain freely.
//   7. Margins        : one margin (PDF_LAYOUT) forced on every page surface.
//   6. Paginate button: first fills the gaps in place, compacts only if nothing to fill.
// ========================================================================
// ========================================================================
// DOCUMENT EDITOR - History, Pagination, Page Management, and Core Editing
// ========================================================================
// SILENT PAGINATION (this round):
//   Pagination now runs completely silently in the background — no overlay,
//   no spinner, no modal, no visual indicator of any kind. The user simply
//   sees the document when it's ready. To make this pleasant (no flash of
//   empty content, no scroll jump, no second reflow after the page settle),
//   all the previous stability fixes remain in force:
//   1. `overflow-anchor: none` on the container.
//   2. `min-height` lock on the container during rebuild so the outer
//      layout (and page scroll) doesn't collapse and snap back.
//   3. `_enterPagination` / `_exitPagination` are pure ref-counter calls now
//      — no DOM overlay, no CSS class, no `visibility`/`pointer-events`.
//   4. Settle runs BEFORE the first `await` so the first paint already shows
//      the final layout.
//   5. input/blur handlers check `isConnected` — phantom events from pages
//      removed by `innerHTML = ''` cannot schedule reflows.
//   6. Equation repair runs SYNCHRONOUSLY inside pagination (no delayed
//      180 ms `scheduleEquationRecovery` reflow).
//   7. `_suppressFontSettleUntil` (3 s) prevents the `document.fonts`
//      loadingdone handler from re-settling right after pagination.
//   8. Pending debounce / style-reflow timers are cleared at the start.
// ========================================================================

// ===== DOM REFS =====
const docContainer = document.getElementById('document-view-container');
const chatHistoryArea = document.getElementById('chat-history');

// ============================================================
// CARET / MOUSE-CURSOR THEME REPAINT FIX
// ============================================================
function forceCursorRepaint() {
  if (!docContainer) return;
  const pages = _getPages();
  if (!pages.length) return;
  const containerRect = docContainer.getBoundingClientRect();
  const visTop = containerRect.top;
  const visBottom = containerRect.bottom;
  const touched = [];
  pages.forEach(page => {
    const r = page.getBoundingClientRect();
    if (r.bottom < visTop || r.top > visBottom) return;
    touched.push({ el: page, prev: page.style.cursor });
    page.style.cursor = 'default';
  });
  if (!touched.length) return;
  void docContainer.offsetHeight;
  touched.forEach(t => { t.el.style.cursor = t.prev; });
}

const themeCursorRepaintObserver = new MutationObserver(forceCursorRepaint);
themeCursorRepaintObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
if (document.body) themeCursorRepaintObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });


// ===== PERSISTENT MEASURE ELEMENTS =====
const measurePage = document.createElement('div');
measurePage.className = 'doc-page-canvas pdf-export-measure-page';
measurePage.style.position = 'absolute';
measurePage.style.left = '-9999px';
measurePage.style.top = '0';
measurePage.style.width = EDITOR_A4_WIDTH + 'px';
measurePage.style.height = EDITOR_A4_HEIGHT + 'px';
measurePage.style.padding = `${PDF_LAYOUT.padTop}px ${PDF_LAYOUT.padRight}px ${PDF_LAYOUT.padBottom}px ${PDF_LAYOUT.padLeft}px`;
measurePage.style.boxSizing = 'border-box';
measurePage.style.overflow = 'hidden';
measurePage.style.visibility = 'hidden';
measurePage.style.pointerEvents = 'none';
if (document.body) document.body.appendChild(measurePage);

const pageSnapshot = document.createElement('div');
pageSnapshot.className = 'doc-page-canvas pdf-export-measure-page';
pageSnapshot.style.cssText = measurePage.style.cssText;
if (document.body) document.body.appendChild(pageSnapshot);

// ===== ONE MARGIN FOR EVERYTHING (editor side) =====
// PDF_LAYOUT is the single source of truth. The visible editor pages, the measuring pages used by pagination and the
// export pages all get the very same paddings (!important), so what is measured is exactly what is shown and exported.
function _syncPageMarginCSS() {
  try {
    const L = PDF_LAYOUT;
    const pad = `${L.padTop}px ${L.padRight}px ${L.padBottom}px ${L.padLeft}px`;
    let css = `.doc-page-canvas, .pdf-page { box-sizing:border-box !important; padding:${pad} !important; }`;
    if (Number.isFinite(Number(L.footerBottom))) css += ` .page-footer-number, .pdf-footer { bottom:${Number(L.footerBottom)}px !important; }`;
    // Typography comes from the SAME tokens (PDF_TYPE) the PDF / print / Word exports use, so an edit to PDF_TYPE
    // changes the editor and every export together. (pdf-export.js may load after this file -> guarded + re-run on load.)
    if (typeof _pdfTypographyCSS === 'function') css += '\n' + _pdfTypographyCSS(false);
    let st = document.getElementById('unified-page-margin-css');
    if (!st) { st = document.createElement('style'); st.id = 'unified-page-margin-css'; (document.head || document.documentElement).appendChild(st); }
    if (st.textContent !== css) st.textContent = css;
    // keep the off-screen measuring pages in step (they carry inline styles)
    [measurePage, pageSnapshot].forEach(el => { if (el) { el.style.padding = pad; el.style.boxSizing = 'border-box'; } });
  } catch (e) { console.warn('[page margins]', e); }
}
_syncPageMarginCSS();
window.addEventListener('load', _syncPageMarginCSS);   // pdf-export.js (PDF_TYPE) is available by now

function _mirrorPageFormatClasses(snapEl, pageEl) {
  const extra = Array.from(pageEl.classList).filter(c => /^(pdf-format-|text-format-)/.test(c));
  snapEl.className = 'doc-page-canvas pdf-export-measure-page' + (extra.length ? ' ' + extra.join(' ') : '');
  // Carry the page's shrink state too: a tightened/zoomed page must measure
  // exactly as it is shown (and as export will print it).
  if (pageEl.hasAttribute && pageEl.hasAttribute('data-tight')) snapEl.setAttribute('data-tight', pageEl.getAttribute('data-tight'));
  else snapEl.removeAttribute('data-tight');
  const tightMax = pageEl.style && pageEl.style.getPropertyValue('--tight-media-max');
  if (tightMax) snapEl.style.setProperty('--tight-media-max', tightMax);
  else snapEl.style.removeProperty('--tight-media-max');
  snapEl.style.zoom = (pageEl.style && pageEl.style.zoom) || '';
  snapEl.style.fontSize = (pageEl.style && pageEl.style.fontSize) || '';
  snapEl.style.lineHeight = (pageEl.style && pageEl.style.lineHeight) || '';
}

// ONE fit threshold (PAGE_FIT_SPEC in config.js), shared with export pageFits:
// the bottom of the last content block (its bottom margin included) must end
// at or above padTop + contentHeight - bottomSafety. Measuring scrollHeight
// against the full page height let content run ~58px into the bottom margin,
// so the editor kept lines the export then pushed to an extra page.
const _childStyleCache = new WeakMap();
function _childBoxStyle(child, sig) {
  let e = _childStyleCache.get(child);
  if (!e || e.sig !== sig) {
    const cs = getComputedStyle(child);
    e = { sig, display: cs.display, position: cs.position,
          marginBottom: parseFloat(cs.marginBottom) || 0 };
    _childStyleCache.set(child, e);
  }
  return e;
}
function _pageContentBottom(page) {
  if (!page) return 0;
  const padTop = (typeof PDF_LAYOUT !== 'undefined' && PDF_LAYOUT.padTop) || 58;
  try {
    // Fast path: offsetTop/offsetHeight are layout px relative to the page
    // (the offsetParent), unaffected by the fit-to-screen transform, and
    // reading them for every child costs one layout instead of a
    // getComputedStyle + getBoundingClientRect per child. Computed style
    // (display/position/margin) is only needed for children near the max
    // bottom, and is cached per element until the format/compact sig changes.
    const kids = page.children;
    let maxB = 0, saw = false, offsetOk = true;
    const bottoms = [];
    for (let i = 0; i < kids.length; i++) {
      const child = kids[i];
      if (child.classList && child.classList.contains('page-footer-number')) continue;
      if (child.offsetParent !== page) {
        // display:none (offsetParent null, zero size) is skippable; anything
        // else positioned against another ancestor needs the rect path.
        if (!child.offsetHeight && !child.offsetWidth) continue;
        offsetOk = false; break;
      }
      const b = child.offsetTop + child.offsetHeight;
      bottoms.push([child, b]);
      if (b > maxB) maxB = b;
      saw = true;
    }
    if (offsetOk) {
      if (!saw) return padTop; // blank / footer-only page
      const sig = (document.documentElement.getAttribute('data-paginate-compact') || '') +
        '|' + page.className + '|' + (page.getAttribute('data-tight') || '');
      let bottom = padTop;
      for (const [child, b] of bottoms) {
        if (b < maxB - 96 && b < bottom) continue; // cannot win, skip style read
        const st = _childBoxStyle(child, sig);
        if (st.display === 'none' || st.position === 'absolute' || st.position === 'fixed') continue;
        const v = b + (st.marginBottom > 0 ? st.marginBottom : 0);
        if (v > bottom) bottom = v;
      }
      return bottom;
    }
  } catch (_) { /* fall through to rect path */ }
  let bottom = 0;
  try {
    const pr = page.getBoundingClientRect();
    const scale = page.offsetHeight ? (pr.height / page.offsetHeight) : 1;
    for (const child of page.children) {
      if (child.classList && child.classList.contains('page-footer-number')) continue;
      const cs = getComputedStyle(child);
      if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') continue;
      const r = child.getBoundingClientRect();
      if (!r.height && !r.width) continue;
      const mb = parseFloat(cs.marginBottom) || 0;
      const b = (scale && isFinite(scale) ? (r.bottom - pr.top) / scale : r.bottom - pr.top) + (mb > 0 ? mb : 0);
      if (b > bottom) bottom = b;
    }
    if (bottom > 0) return bottom;
    return padTop;
  } catch (_) { /* fall through */ }
  const z2 = parseFloat(page.style && page.style.zoom) || 1;
  return Math.max(0, (page.scrollHeight || 0) / z2 - ((typeof PDF_LAYOUT !== 'undefined' && PDF_LAYOUT.padBottom) || 58));
}
function _pageFitsContent(page) {
  const limit = (typeof PAGE_FIT_SPEC !== 'undefined' && PAGE_FIT_SPEC.contentBottomLimit) ||
    ((typeof PDF_LAYOUT !== 'undefined' ? PDF_LAYOUT.padTop + PDF_LAYOUT.contentHeight : 1065) - 12);
  return _pageContentBottom(page) <= limit + 1;
}
window._pageContentBottom = _pageContentBottom;
window._pageFitsContent = _pageFitsContent;

function syncSnapshotFromPage(pageEl) {
  _mirrorPageFormatClasses(pageSnapshot, pageEl);
  pageSnapshot.innerHTML = '';
  const fragment = document.createDocumentFragment();
  Array.from(pageEl.childNodes).forEach(child => {
    if (!(child.classList && child.classList.contains('page-footer-number'))) {
      fragment.appendChild(child.cloneNode(true));
    }
  });
  pageSnapshot.appendChild(fragment);
}

// ============================================================
// PERFORMANCE LAYER (big documents)
// ============================================================
const PERF = {
  SLICE_MS: 12,
  BIG_DOC_NODES: 25,
  BIG_DOC_PAGES: 30,
  LOCAL_REFLOW_MIN_PAGES: 8,
  RESYNC_EVERY: 12,
  INCREMENTAL_MEASURE: true
};

let _paginateRunId = 0;

// ============================================================
// FIX 1 — EXPORT NEVER SEES AN EMPTY / HALF-BUILT DOCUMENT
// While a pagination run is in flight the container is cleared
// (innerHTML = '') and refilled page by page. Anything reading the
// canvas in that window (export, save, preview) got '' or a partial
// document. We remember the source HTML of the running pagination and
// hand THAT out until the pages are fully built.
// ============================================================
let _activeSourceHTML = null;

function _sourceHtmlForExport() {
  const t = document.createElement('div');
  try { t.innerHTML = _safeHTML(_activeSourceHTML); } catch (_) { t.innerHTML = String(_activeSourceHTML || ''); }
  t.querySelectorAll('.page-footer-number').forEach(f => f.remove());
  try { if (typeof stripEmojiFromNode === 'function') stripEmojiFromNode(t); } catch (_) {}
  return t.innerHTML;
}

// Export code can `await window.whenPaginationIdle()` before reading the DOM.
window.whenPaginationIdle = function(timeoutMs) {
  const limit = Date.now() + (timeoutMs || 15000);
  return new Promise(resolve => {
    const tick = () => {
      let busy = false;
      try {
        busy = _activeSourceHTML != null || _paginationActiveCount > 0 || _renderInFlight > 0 ||
               (typeof _paginateProgressiveBusy !== 'undefined' && _paginateProgressiveBusy);
      } catch (_) { busy = false; }
      if (!busy || Date.now() > limit) { resolve(!busy); return; }
      setTimeout(tick, 50);
    };
    tick();
  });
};

// Run `fn` with content-visibility virtualisation switched off, so every
// page is really laid out (html2canvas / measuring exporters need that).
window.withFullRender = async function(fn) {
  const root = document.documentElement;
  const hadNoCv = root.classList.contains('perf-no-cv');
  root.classList.add('perf-no-cv');
  root.classList.remove('perf-cv-on');
  void (docContainer && docContainer.offsetHeight);
  try { return await fn(); }
  finally {
    if (!hadNoCv) root.classList.remove('perf-no-cv');
    try { _syncVirtualRender(); } catch (_) {}
  }
};

// ============================================================
// FIX 2 — NO "SCROLL FROM THE TOP" WHEN CONTENT IS REBUILT / UPDATED
// - finds the REAL scrolling element (docContainer or an ancestor)
// - keeps the scroll range alive while the pages are rebuilt (bottom
//   padding), so the position can never clamp to 0
// - forces scroll-behavior:auto so restoring is instant, never animated
// ============================================================
function _getScrollEl() {
  let el = docContainer;
  while (el && el !== document.body && el !== document.documentElement) {
    let oy = '';
    try { oy = getComputedStyle(el).overflowY; } catch (_) {}
    if (/(auto|scroll|overlay)/.test(oy) && el.scrollHeight > el.clientHeight + 1) return el;
    el = el.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}

// Ref-counted style locks. Overlapping runs (held Ctrl+Z, rapid paginate clicks) used to
// record each other's temporary padding / min-height / scroll-behavior as the "original"
// and restore it forever. Now the originals are captured once, by the first holder, and
// restored only when the last holder releases.
const _styleLocks = new Map();
const _CONTAINER_LOCK_PROPS = ['minHeight', 'overflowAnchor', 'paddingBottom'];
function _acquireStyleLock(el, props) {
  let s = _styleLocks.get(el);
  if (!s) { s = { count: 0, orig: {}, flags: {} }; _styleLocks.set(el, s); }
  props.forEach(p => { if (!(p in s.orig)) s.orig[p] = el.style[p]; });
  s.count++;
  return s;
}
function _releaseStyleLock(el) {
  const s = _styleLocks.get(el);
  if (!s) return;
  if (--s.count > 0) return;
  _styleLocks.delete(el);
  Object.keys(s.orig).forEach(p => { try { el.style[p] = s.orig[p] || ''; } catch (_) {} });
}
function _acquireContainerLock() {
  if (!docContainer) return null;
  const el = docContainer;
  const s = _acquireStyleLock(el, _CONTAINER_LOCK_PROPS);
  if (!s.flags.locked) {
    s.flags.locked = true;
    // Keep the outer layout from jumping when innerHTML = '' collapses the container.
    el.style.minHeight = Math.max(el.scrollHeight || 0, 400) + 'px';
    el.style.overflowAnchor = 'none';
  }
  return { el };
}
function _releaseContainerLock(lock) {
  if (lock && lock.el) _releaseStyleLock(lock.el);
}

function _beginScrollLock() {
  if (!docContainer) return null;
  const el = _getScrollEl();
  const root = document.documentElement;
  const ctr = docContainer;
  const cs = _acquireStyleLock(ctr, _CONTAINER_LOCK_PROPS);
  _acquireStyleLock(el, ['scrollBehavior']);
  _acquireStyleLock(root, ['scrollBehavior']);
  const st = {
    el,
    root,
    ctr,
    top: el.scrollTop,
    left: el.scrollLeft,
    userMoved: false,
    listeners: []
  };
  el.style.scrollBehavior = 'auto';
  root.style.scrollBehavior = 'auto';
  try {
    if (!cs.flags.padded) {
      cs.flags.padded = true;
      const basePad = parseFloat(getComputedStyle(ctr).paddingBottom) || 0;
      const extra = Math.max(el.scrollHeight || 0, ctr.scrollHeight || 0);
      ctr.style.paddingBottom = (basePad + extra) + 'px';
    }
  } catch (_) {}
  const mark = () => { st.userMoved = true; };
  [docContainer, el].forEach(t => {
    if (!t || !t.addEventListener) return;
    ['wheel', 'touchmove'].forEach(ev => {
      t.addEventListener(ev, mark, { passive: true });
      st.listeners.push([t, ev, mark]);
    });
  });
  return st;
}

function _applyScrollLock(st) {
  if (!st || st.userMoved) return;
  try { st.el.scrollTop = st.top; st.el.scrollLeft = st.left; } catch (_) {}
}

function _endScrollLock(st) {
  if (!st) return;
  try { _releaseStyleLock(st.ctr); } catch (_) {}
  _applyScrollLock(st);
  st.listeners.forEach(([t, ev, fn]) => { try { t.removeEventListener(ev, fn); } catch (_) {} });
  st.listeners = [];
  const finish = () => {
    _applyScrollLock(st);
    try { _releaseStyleLock(st.el); _releaseStyleLock(st.root); } catch (_) {}
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finish); else finish();
}

function _perfYield() {
  return new Promise(resolve => {
    try {
      if (typeof MessageChannel !== 'undefined') {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
        ch.port2.postMessage(0);
        return;
      }
    } catch (_) { /* fall through */ }
    setTimeout(resolve, 0);
  });
}

let _perfLastProgress = 0;
function _perfProgress(done, total) {
  if (total < 150) return;
  const now = performance.now();
  if (now - _perfLastProgress < 250) return;
  _perfLastProgress = now;
  try {
    if (typeof ProgressUI !== 'undefined' && ProgressUI.setLabel) {
      ProgressUI.setLabel(`পেজ সাজানো হচ্ছে… ${Math.min(99, Math.round((done / total) * 100))}%`);
    }
  } catch (_) { /* cosmetic only */ }
}

// ---- CSS: off-screen pages skipped by layout & paint ----
(function injectPerfStyles() {
  if (document.getElementById('perf-boost-styles')) return;
  const st = document.createElement('style');
  st.id = 'perf-boost-styles';
  st.textContent = `
    html.perf-cv-on #document-view-container > .doc-page-canvas {
      content-visibility: auto;
      contain-intrinsic-size: ${EDITOR_A4_WIDTH}px var(--page-intrinsic-h, ${EDITOR_A4_HEIGHT}px);
    }
    @media print {
      html.perf-cv-on #document-view-container > .doc-page-canvas { content-visibility: visible; }
    }`;
  document.head.appendChild(st);
})();
window.__setEditorVirtualRender = function(on) {
  document.documentElement.classList.toggle('perf-no-cv', !on);
};

// ---- WORD-NATIVE: square, flat editing pages (silent pagination) ----
// No overlay CSS, no spinner, no visibility hiding — pagination is silent.
(function injectWordNativePageStyles() {
  if (document.getElementById('word-native-page-styles')) return;
  const st = document.createElement('style');
  st.id = 'word-native-page-styles';
  st.textContent = `
    #document-view-container {
      scrollbar-gutter: stable;
      overflow-anchor: none;
      transition: none !important;
    }
    /* Real-paper surface (visual only): the edge is a shadow ring, never a
       border, so content-box metrics / pagination / export are untouched.
       Page background is NOT set here: Background toggle + format themes
       keep owning it. */
    #document-view-container > .doc-page-canvas,
    #document-view-container > .doc-page-canvas[class*="pdf-format-"] {
      border-radius: 2px !important;
      border: 0 !important;
      outline: none !important;
      box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.07),
                  0 1px 2px rgba(15, 23, 42, 0.08),
                  0 4px 14px rgba(15, 23, 42, 0.09),
                  0 16px 36px -16px rgba(15, 23, 42, 0.22) !important;
    }
    body.photocopy-mode #document-view-container > .doc-page-canvas {
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55) !important;
    }
    #document-view-container > .doc-page-canvas:focus,
    #document-view-container > .doc-page-canvas:focus-visible {
      outline: none !important;
    }
    .doc-page-canvas.pdf-export-measure-page {
      border: 0 !important;
      border-radius: 0 !important;
    }
    #document-view-container .doc-page-canvas[data-oversized="true"] {
      height: auto !important;
      max-height: none !important;
      overflow: visible !important;
    }`;
  document.head.appendChild(st);
})();

// ============================================================
// SILENT PAGINATION — ref counter only (no DOM overlay, no CSS)
// Kept as a pure state counter so internal code can still check
// "is a pagination currently in progress?" without any visual side effect.
// ============================================================
let _paginationActiveCount = 0;

function _enterPagination() {
  _paginationActiveCount++;
}

function _exitPagination() {
  _paginationActiveCount = Math.max(0, _paginationActiveCount - 1);
}

// ---- Incremental "does it fit" measurer ----
// Heights are cached: the page bottom is measured once per page state
// (child count + last child), and a candidate block is measured ALONE in
// the off-screen measure page (same width/padding/format classes), so a
// fit check lays out one block instead of re-laying-out the whole page.
// Floats / text nodes / absolutely-positioned candidates fall back to
// appending a clone to the real page, where their true effect is visible.
const _pageBottomCache = new WeakMap();
function _cachedPageBottom(page) {
  const last = page.lastElementChild;
  const e = _pageBottomCache.get(page);
  if (e && e.count === page.childNodes.length && e.last === last && e.cls === page.className) {
    return e.bottom;
  }
  const bottom = _pageContentBottom(page);
  _pageBottomCache.set(page, { count: page.childNodes.length, last, cls: page.className, bottom });
  return bottom;
}
function _candidateNeedsRealPage(page, node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return true;
  const st = node.getAttribute('style') || '';
  if (/float\s*:\s*(left|right)|position\s*:\s*(absolute|fixed)/i.test(st)) return true;
  if (node.classList && (node.classList.contains('figure-pro') ||
      node.classList.contains('figure-frame') || node.classList.contains('fc-wrapper'))) return true;
  // A floated figure already on the page narrows following text.
  const last = page.lastElementChild;
  if (last && last.classList && (last.classList.contains('figure-pro') ||
      last.classList.contains('figure-frame'))) return true;
  return false;
}
function _measureCandidate(page, node) {
  // -> { fits, height } height = block height incl. its bottom margin
  const limit = (typeof PAGE_FIT_SPEC !== 'undefined' && PAGE_FIT_SPEC.contentBottomLimit) || 1053;
  if (_candidateNeedsRealPage(page, node)) {
    const clone = node.cloneNode(true);
    const footer = page.querySelector(':scope > .page-footer-number');
    page.insertBefore(clone, footer || null);
    const fits = _pageFitsContent(page);
    const height = clone.offsetHeight || 0;
    clone.remove();
    return { fits, height };
  }
  // Clearly-too-big splittable block: skip the whole-block layout. A
  // conservative "doesn't fit" is safe here — the split path fills the
  // current page first and only breaks where it must.
  {
    const free = limit - _cachedPageBottom(page);
    const textLen = (node.textContent || '').length;
    if (free < 900 && textLen > 300) {
      const blocks = node.querySelectorAll ? node.querySelectorAll('p,li,tr,h1,h2,h3,h4,div').length : 0;
      const estH = (textLen / 92 + blocks) * 23;
      const splittable = /^(TABLE|UL|OL|DIV|SECTION|ARTICLE|BLOCKQUOTE)$/.test(node.tagName) || blocks > 0;
      if (splittable && estH > free + 170) return { fits: false, height: estH, lh: 23 };
    }
  }
  const snap = pageSnapshot;
  _mirrorPageFormatClasses(snap, page);
  snap.innerHTML = '';
  const clone = node.cloneNode(true);
  snap.appendChild(clone);
  const cs = getComputedStyle(clone);
  const height = clone.offsetHeight || 0;
  const mt = parseFloat(cs.marginTop) || 0;
  const mb = parseFloat(cs.marginBottom) || 0;
  const display = cs.display, position = cs.position;
  let lh = parseFloat(cs.lineHeight);
  if (!(lh > 0)) lh = (parseFloat(cs.fontSize) || 16) * 1.4;
  clone.remove();
  if (display === 'none' || position === 'absolute' || position === 'fixed') {
    return { fits: true, height: 0 };
  }
  const bottom = _cachedPageBottom(page);
  // Margin collapsing: candidate top margin collapses with the previous
  // block's bottom margin (already counted in `bottom`).
  let prevMb = 0;
  const prev = page.lastElementChild;
  if (prev && !(prev.classList && prev.classList.contains('page-footer-number'))) {
    prevMb = Math.max(0, parseFloat(getComputedStyle(prev).marginBottom) || 0);
  }
  const add = Math.max(0, mt - prevMb) + height + Math.max(0, mb);
  return { fits: bottom + add <= limit + 1, height: height + Math.max(0, mb), lh };
}
function _makeContentFits(snapEl, syncFn) {
  let memo = null;
  return function contentFits(pageElement, extraNode) {
    if (!extraNode) return _pageFitsContent(pageElement);
    const count = pageElement.childNodes.length;
    if (memo && memo.page === pageElement && memo.node === extraNode && memo.count === count) {
      return memo.ok; // _processPaginationNode asks twice in a row
    }
    const ok = _measureCandidate(pageElement, extraNode).fits;
    memo = { page: pageElement, node: extraNode, count, ok };
    return ok;
  };
}

// ---- Math pre-render, in slices for big documents ----
async function _perfPreRenderMath(tempSource, runId) {
  const hasProc = typeof processMathEquationsInContainer === 'function';
  const hasRender = typeof renderAllKatexVisuals === 'function';
  const kids = Array.from(tempSource.childNodes);
  if (kids.length <= PERF.BIG_DOC_NODES) {
    if (hasProc) processMathEquationsInContainer(tempSource);
    if (hasRender) renderAllKatexVisuals(tempSource);
    return true;
  }
  let t = performance.now();
  for (const el of kids) {
    if (el.nodeType !== 1) continue;
    if (hasProc) processMathEquationsInContainer(el);
    if (hasRender) renderAllKatexVisuals(el);
    if (performance.now() - t > PERF.SLICE_MS) {
      await _perfYield();
      if (runId !== _paginateRunId) return false;
      t = performance.now();
    }
  }
  return true;
}

// ---- Diagram fix-ups after pagination, page by page, in slices ----
async function _perfPostProcessPages(runId) {
  const pages = Array.from(_getPages());
  const hasEnforce = typeof enforceDiagramVisualStyles === 'function';
  const hasFit = typeof autoFitDiagramTextToNodes === 'function';
  if (pages.length <= PERF.BIG_DOC_PAGES) {
    if (hasEnforce) enforceDiagramVisualStyles(docContainer);
    if (hasFit) autoFitDiagramTextToNodes(docContainer);
    return true;
  }
  let t = performance.now();
  for (const page of pages) {
    if (!page.isConnected) continue;
    if (hasEnforce) enforceDiagramVisualStyles(page);
    if (hasFit) autoFitDiagramTextToNodes(page);
    if (performance.now() - t > PERF.SLICE_MS) {
      await _perfYield();
      if (runId !== _paginateRunId) return false;
      t = performance.now();
    }
  }
  return true;
}

// ---- Shared safety / DOM helpers ----
const _pageSnapCache = new WeakMap();
let _htmlSetToken = 0;
let _renderInFlight = 0;

function _basicSanitize(html) {
  const doc = new DOMParser().parseFromString('<!doctype html><body>' + String(html || ''), 'text/html');
  doc.querySelectorAll('script,iframe,object,embed,link,meta,base,form').forEach(n => n.remove());
  doc.querySelectorAll('*').forEach(el => {
    Array.from(el.attributes).forEach(a => {
      const name = a.name.toLowerCase();
      const val = String(a.value).replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
      if (name.startsWith('on')) el.removeAttribute(a.name);
      else if (['href', 'src', 'xlink:href', 'action', 'formaction'].includes(name) &&
               /^(javascript:|vbscript:|data:text\/html)/.test(val)) el.removeAttribute(a.name);
    });
  });
  return doc.body.innerHTML;
}
function _safeHTML(html) {
  return typeof sanitizeHTML === 'function' ? sanitizeHTML(html) : _basicSanitize(html);
}
// ============================================================
// EQUATION LAYOUT  (runs on the HTML string BEFORE math rendering)
//   • a large / multi-"=" equation never shares a text line: it gets its own
//     centred line (display:block span) so only the equation is on that line
//   • variable equations: at most EQ.MAX_EQ_VAR "=" signs per line
//     (longer chains are wrapped with an aligned block, one "= ..." per line)
//   • purely numeric equations may keep any number of "=" on one line
//   • already-rendered equations are restored to their TeX source first, so
//     the same rules apply on every re-pagination (idempotent)
// ============================================================
const EQ = {
  LARGE_WEIGHT: 22,      // visible-symbol count above which an inline equation gets its own line
  MAX_EQ_VAR: 2,         // max "=" per line for equations with variables
  NUM_GROUP_WEIGHT: 80,  // numeric chains heavier than this are wrapped…
  NUM_GROUP_EQ: 3        // …with at most this many "=" per line
};
const _EQ_ATTRS = ['data-tex', 'data-latex', 'data-eq', 'data-equation', 'data-math', 'data-source', 'data-src', 'data-original', 'data-raw', 'data-expr', 'data-formula'];
const _EQ_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$])\$(?!\s)((?:\\.|[^$\\\n])+?)(?<![\s\\])\$(?!\$)/g;
const _EQ_SKIP = '.katex, .katex-eq, script, style, code, pre, textarea, svg, [data-no-eq]';

function _eqWeight(tex) {
  return tex.replace(/\\[a-zA-Z]+/g, '#').replace(/[\s{}^_\\&]/g, '').length;
}

function _eqIsNumeric(tex) {
  const s = tex
    .replace(/\\(?:text|mathrm|textrm|mbox)\s*\{[^{}]*\}/g, '')
    .replace(/\\(?:times|div|cdot|dfrac|tfrac|frac|sqrt|left|right|pm|mp|approx|circ|pi|quad|qquad|degree|neq|ne|leq|geq|le|ge|lt|gt)(?![a-zA-Z])/g, '')
    .replace(/\\[ ,;:!%]/g, '');
  if (/\\[a-zA-Z]/.test(s)) return false;
  return !/[A-Za-z\u0980-\u09E5\u09F0-\u09FF]/.test(s);
}

// indexes of the "=" signs that sit at nesting depth 0
function _eqTopLevelEquals(tex) {
  const idx = [];
  let bd = 0, pd = 0;
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === '\\') {
      const m = /^\\([a-zA-Z]+|.)/.exec(tex.slice(i, i + 24));
      if (!m) break;
      if (m[1] === 'begin') bd++;
      else if (m[1] === 'end') bd--;
      i += m[0].length - 1;
      continue;
    }
    if (c === '{') bd++;
    else if (c === '}') bd--;
    else if (c === '(' || c === '[') pd++;
    else if (c === ')' || c === ']') pd--;
    else if (c === '=' && bd === 0 && pd === 0) {
      const prev = tex[i - 1], next = tex[i + 1];
      if (prev === ':' || prev === '<' || prev === '>' || prev === '!' || next === '=') continue;
      idx.push(i);
    }
    if (bd < 0 || pd < 0) return [];
  }
  return (bd === 0 && pd === 0) ? idx : [];
}

// Wrap a chain a = b = c = d … into aligned lines honouring the "=" limit.
// `tail` is trailing punctuation (already TeX) appended to the last line.
function _eqFormatChain(tex, tail) {
  tail = tail || '';
  if (/\\begin|\\\\|&/.test(tex)) return tex + tail;
  const pos = _eqTopLevelEquals(tex);
  if (!pos.length) return tex + tail;
  const parts = [];
  let prev = 0;
  pos.forEach(p => { parts.push(tex.slice(prev, p).trim()); prev = p + 1; });
  parts.push(tex.slice(prev).trim());
  if (parts.some(p => p === '')) return tex + tail;
  const k = parts.length - 1;
  const maxEq = _eqIsNumeric(tex)
    ? (_eqWeight(tex) > EQ.NUM_GROUP_WEIGHT ? EQ.NUM_GROUP_EQ : Infinity)
    : EQ.MAX_EQ_VAR;
  if (k <= maxEq) return tex + tail;
  const lines = [];
  let cur = '', cnt = 0;
  for (let i = 1; i < parts.length; i++) {
    if (i === 1) { cur = parts[0] + ' &= ' + parts[1]; cnt = 1; }
    else if (cnt >= maxEq) { lines.push(cur); cur = '&= ' + parts[i]; cnt = 1; }
    else { cur += ' = ' + parts[i]; cnt++; }
  }
  lines.push(cur + tail);
  return '\\begin{aligned}' + lines.join(' \\\\ ') + '\\end{aligned}';
}

function _eqIsLarge(tex) {
  if (/\\(?:sum|int|iint|oint|lim|prod|begin|binom|overbrace|underbrace)(?![a-zA-Z])/.test(tex)) return true;
  if (_eqTopLevelEquals(tex).length >= 2) return true;
  const w = _eqWeight(tex);
  if (w > EQ.LARGE_WEIGHT) return true;
  return /\\d?frac(?![a-zA-Z])/.test(tex) && w > 12;
}

function _eqTexFromEl(el) {
  for (const a of _EQ_ATTRS) {
    const v = el.getAttribute && el.getAttribute(a);
    if (v && v.trim()) return v.trim();
  }
  const ann = el.querySelector && el.querySelector('annotation[encoding="application/x-tex"]');
  return ann && ann.textContent.trim() ? ann.textContent.trim() : null;
}

function _eqElIsDisplay(el) {
  if (el.tagName === 'DIV') return true;
  const cls = String(el.className || '');
  if (/display/i.test(cls)) return true;
  if (el.getAttribute('data-display') === 'true' || el.getAttribute('data-mode') === 'display') return true;
  return !!el.querySelector('.katex-display');
}

function _eqRestoreRendered(root) {
  Array.from(root.querySelectorAll('.katex-eq')).forEach(el => {
    if (!el.isConnected || (el.parentElement && el.parentElement.closest('.katex-eq'))) return;
    const tex = _eqTexFromEl(el);
    if (!tex) return;
    const mark = _eqElIsDisplay(el) ? '$$' : '$';
    el.replaceWith(root.ownerDocument.createTextNode(mark + tex + mark));
  });
}

function _eqTailTex(ch) { return ch === '।' ? '\\text{।}' : '\\,' + ch; }

function _eqProcessTextNode(tn) {
  const txt = tn.nodeValue;
  if (txt.indexOf('$') < 0 && txt.indexOf('\\') < 0) return;
  const inLine = !!(tn.parentElement && tn.parentElement.closest('.eq-line'));
  const out = [];
  let last = 0, changed = false, m;
  _EQ_RE.lastIndex = 0;
  while ((m = _EQ_RE.exec(txt))) {
    const display = m[1] !== undefined || m[2] !== undefined;
    const tex = String(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4]).trim();
    if (!tex) continue;
    const asBlock = inLine || display || _eqIsLarge(tex);
    if (!asBlock) continue;
    let end = m.index + m[0].length;
    let tail = '';
    const pm = /^[ \t]*([.,;।])/.exec(txt.slice(end));
    if (pm) { tail = _eqTailTex(pm[1]); end += pm[0].length; }
    const body = '$$' + _eqFormatChain(tex, tail) + '$$';
    if (m.index > last) out.push(document.createTextNode(txt.slice(last, m.index)));
    if (inLine) {
      out.push(document.createTextNode(body));
    } else {
      const sp = document.createElement('span');
      sp.className = 'eq-line';
      sp.setAttribute('data-eq-line', '1');
      sp.setAttribute('style', 'display:block;text-align:center;text-indent:0;margin:6px 0;');
      sp.textContent = body;
      out.push(sp);
    }
    last = end;
    changed = true;
    _EQ_RE.lastIndex = end;
  }
  if (!changed) return;
  if (last < txt.length) out.push(document.createTextNode(txt.slice(last)));
  tn.replaceWith(...out);
}

function _normalizeEquationLayoutHTML(html) {
  try {
    if (!html || (html.indexOf('$') < 0 && html.indexOf('\\') < 0 && html.indexOf('katex') < 0)) return html;
    const root = document.createElement('div');
    root.innerHTML = html;
    _eqRestoreRendered(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        return (!p || p.closest(_EQ_SKIP)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(_eqProcessTextNode);
    return root.innerHTML;
  } catch (e) {
    console.warn('[equation layout] skipped:', e);
    return html;
  }
}

(function injectEquationStyles() {
  if (!document.head || document.getElementById('eq-layout-styles')) return;
  const st = document.createElement('style');
  st.id = 'eq-layout-styles';
  st.textContent = `
    .eq-line { display:block; text-align:center; text-indent:0; margin:6px 0; max-width:100%; }
    .eq-line .katex-display { margin:0 !important; text-align:center; }
    li.split-tail { list-style:none; counter-increment:list-item 0; }`;
  document.head.appendChild(st);
})();

function _prepareHTML(html) {
  const safe = _normalizeEquationLayoutHTML(_safeHTML(html));
  return typeof processMathEquationsToHTML === 'function' ? processMathEquationsToHTML(safe) : safe;
}
function _escHtml(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function _isPdfViewVisible() {
  const v = document.getElementById('pdf-view-container');
  return !!v && getComputedStyle(v).display !== 'none';
}
function _refreshPdfPreviewIfVisible() {
  if (_isPdfViewVisible() && typeof generateLivePDFIframePreview === 'function') generateLivePDFIframePreview();
}
function _pageIsActive(page) {
  const ae = document.activeElement;
  return !!(page && ae && (ae === page || page.contains(ae)));
}

// ============================================================
// PAGINATION STABILITY HELPERS
// ============================================================
let _slicingDepth = 0;
let _suppressFontSettleUntil = 0;

async function _warmFonts(tempSource) {
  if (!document.fonts || !document.fonts.ready) return;
  // Fonts already in: the probe clone + layout is pure overhead on every
  // re-pagination (only the first load needs warming).
  if (document.fonts.status === 'loaded') return;
  const probe = document.createElement('div');
  probe.className = 'doc-page-canvas pdf-export-measure-page';
  probe.style.cssText = measurePage.style.cssText;
  probe.style.height = 'auto';
  probe.style.maxHeight = 'none';
  probe.style.overflow = 'visible';
  probe.style.visibility = 'visible';
  probe.style.opacity = '0';
  try {
    const kids = Array.from(tempSource.children);
    const step = Math.max(1, Math.floor(kids.length / 60));
    for (let i = 0; i < kids.length; i += step) probe.appendChild(kids[i].cloneNode(true));
    document.body.appendChild(probe);
    void probe.offsetHeight;
    await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 5000))]);
    void probe.offsetHeight;
  } catch (_) { /* best effort */ }
  finally { try { probe.remove(); } catch (_) {} }
}

function _settleOverflowingPages() {
  if (!docContainer) return 0;
  return _flowAll();
}

function _reflowAfterStyleChange() {
  if (!docContainer) return;
  if (typeof _imeComposing !== 'undefined' && _imeComposing) { scheduleReflow(); return; }
  const marker = saveCaretPosition();
  try {
    _flowUntilStable(6);
    _removeEmptyEditorPages();
    _removeTrailingEmptyPages();
    _fillBlankSolePageWithCoverPlaceholder();
    updatePageFooters();
    _syncVirtualRender();
  } finally { restoreCaretPosition(marker); }
}

let _styleReflowTimer = null;
function _scheduleStyleReflow() {
  if (_slicingDepth === 0 && _renderInFlight === 0 && _paginationActiveCount === 0) {
    clearTimeout(_styleReflowTimer);
    _styleReflowTimer = null;
    try { _reflowAfterStyleChange(); } catch (err) { console.warn('[style reflow]', err); }
    return;
  }
  clearTimeout(_styleReflowTimer);
  _styleReflowTimer = setTimeout(() => {
    if (_slicingDepth > 0 || _renderInFlight > 0 || _paginationActiveCount > 0) { _scheduleStyleReflow(); return; }
    try { _reflowAfterStyleChange(); } catch (err) { console.warn('[style reflow]', err); }
  }, 120);
}

async function _paginateNodesSliced(nodes, firstPage, createdPages, contentFits, createPage, runId, slicing) {
  let cur = firstPage;
  let t = performance.now();
  let lastFit = 0;
  _slicingDepth++;
  try {
    for (let i = 0; i < nodes.length; i++) {
      cur = _processPaginationNode(nodes[i], cur, createdPages, contentFits, createPage).currentPageElement;
      if (slicing && i < nodes.length - 1 && performance.now() - t > PERF.SLICE_MS) {
        _perfProgress(i + 1, nodes.length);
        if (performance.now() - lastFit > 250) {
          lastFit = performance.now();
          try { if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen(); } catch (_) {}
        }
        await _perfYield();
        if (runId !== _paginateRunId) return false;
        t = performance.now();
      }
    }
    return true;
  } finally { _slicingDepth--; }
}

function _syncVirtualRender() {
  const n = docContainer ? _getPages().length : 0;
  document.documentElement.classList.toggle('perf-cv-on',
    n > 14 && !document.documentElement.classList.contains('perf-no-cv'));
}

// Font loadingdone debounce: reschedule while busy/suppressed (never drop),
// and fill gaps as well as fixing overflow (fonts can shrink text too).
if (document.fonts && document.fonts.addEventListener && !window.__fontSettleBound) {
  window.__fontSettleBound = true;
  let _fontSettleTimer = null;
  const _fontSettleRun = () => {
    try {
      const wait = _suppressFontSettleUntil - Date.now();
      if (wait > 0) { _fontSettleTimer = setTimeout(_fontSettleRun, wait + 50); return; }
      if (!docContainer) return;
      if (_slicingDepth > 0 || _renderInFlight > 0 || _paginationActiveCount > 0 ||
          (typeof _imeComposing !== 'undefined' && _imeComposing)) {
        _fontSettleTimer = setTimeout(_fontSettleRun, 400); return;
      }
      _enterPagination();
      const marker = saveCaretPosition();
      try {
        _flowUntilStable(6);
        _removeEmptyEditorPages();
        _removeTrailingEmptyPages();
        _fillBlankSolePageWithCoverPlaceholder();
        updatePageFooters();
        _syncVirtualRender();
      } finally {
        restoreCaretPosition(marker);
        _exitPagination();
      }
    } catch (err) { console.warn('[font settle]', err); }
  };
  document.fonts.addEventListener('loadingdone', () => {
    clearTimeout(_fontSettleTimer);
    _fontSettleTimer = setTimeout(_fontSettleRun, 800);
  });
  if (document.fonts.ready && document.fonts.ready.then) {
    document.fonts.ready.then(() => {
      clearTimeout(_fontSettleTimer);
      _fontSettleTimer = setTimeout(_fontSettleRun, 300);
    }).catch(() => {});
  }
}
// Late-loading media changes page height: reflow when it arrives.
if (docContainer && !window.__lateMediaBound) {
  window.__lateMediaBound = true;
  const _lateMedia = (e) => {
    const t = e && e.target;
    if (!t || !/^(IMG|VIDEO|IFRAME|AUDIO)$/.test(t.tagName || '')) return;
    if (t.tagName === 'IMG' && t.decode) t.decode().catch(() => {});
    scheduleReflow();
  };
  docContainer.addEventListener('load', _lateMedia, true);
  docContainer.addEventListener('loadedmetadata', _lateMedia, true);
  docContainer.addEventListener('error', _lateMedia, true);
}

// ============================================================
// FIGURE LAYOUT
// ============================================================
const FIG = {
  ENABLED: true,
  SMALL_PCT: 34,
  MEDIUM_PCT: 62,
  LARGE_PCT: 90,
  SMALL_MAX_PX: 340,
  LARGE_MIN_TEXTS: 22,
  LARGE_MIN_PX: 1000
};
const _FIG_AUTO_PROPS = ['float', 'width', 'max-width', 'margin', 'display', 'clear', 'box-sizing'];

function _figIsFigureLike(el) {
  return !!(el && el.nodeType === 1 && el.matches && el.matches('.figure-pro, .figure-frame, .fc-wrapper'));
}
function _figInfo(fig) {
  const out = { w: 0, h: 0, texts: 0, media: 0 };
  const media = fig.querySelectorAll('svg, img, canvas');
  out.media = media.length;
  const svg = fig.querySelector('svg');
  if (svg) {
    out.texts = svg.querySelectorAll('text').length;
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(parseFloat);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) { out.w = vb[2]; out.h = vb[3]; }
    else {
      const wa = svg.getAttribute('width') || '', ha = svg.getAttribute('height') || '';
      if (!/%/.test(wa) && !/%/.test(ha)) { out.w = parseFloat(wa) || 0; out.h = parseFloat(ha) || 0; }
    }
    return out;
  }
  const img = fig.querySelector('img');
  if (img) {
    out.w = img.naturalWidth || parseFloat(img.getAttribute('width')) || 0;
    out.h = img.naturalHeight || parseFloat(img.getAttribute('height')) || 0;
  }
  return out;
}
function _figSizeClass(fig, info) {
  const hint = (fig.getAttribute('data-fig-size') || '').toLowerCase();
  if (hint === 'small' || hint === 'medium' || hint === 'large') return hint;
  if (info.media > 1) return 'large';
  if (info.texts >= FIG.LARGE_MIN_TEXTS || info.w >= FIG.LARGE_MIN_PX) return 'large';
  if (info.w > 0 && info.w <= FIG.SMALL_MAX_PX && info.texts <= 8) return 'small';
  return 'medium';
}
function _figTextAfter(fig) {
  let n = fig.nextElementSibling, total = 0, count = 0;
  while (n && count < 3 && total < 2000) {
    if (!/^(P|UL|OL)$/.test(n.tagName)) break;
    if (n.querySelector('svg, img, table, .figure-pro, .figure-frame')) break;
    total += (n.textContent || '').trim().length;
    count++;
    n = n.nextElementSibling;
  }
  return total;
}
function _applyOneFigureLayout(fig, contentW) {
  if (fig.getAttribute('data-fig-layout') === 'manual') return;
  const wasAuto = fig.hasAttribute('data-fig-auto');
  if (!wasAuto && /^(left|right)$/.test(fig.style.float || '')) return;
  if (wasAuto) {
    _FIG_AUTO_PROPS.forEach(p => fig.style.removeProperty(p));
    fig.removeAttribute('data-fig-auto');
    fig.removeAttribute('data-fig-layout');
  }
  const info = _figInfo(fig);
  const size = _figSizeClass(fig, info);
  const prev = fig.previousElementSibling, next = fig.nextElementSibling;
  const parent = fig.parentElement;
  const siblingFigs = parent ? Array.from(parent.children).filter(_figIsFigureLike).length : 1;
  const single = !_figIsFigureLike(prev) && !_figIsFigureLike(next) && siblingFigs <= 1;
  const inBox = !!(parent && parent.closest && parent.closest('table, .block-solution, .quiz-container, .quiz-item, .cq-item'));

  let kind = 'center', pct = size === 'large' ? FIG.LARGE_PCT : FIG.MEDIUM_PCT;
  if (size === 'small' && single && !inBox) {
    const wantPct = info.w > 0 ? Math.min(FIG.SMALL_PCT, Math.max(22, (info.w / contentW) * 100)) : FIG.SMALL_PCT;
    const figW = contentW * wantPct / 100;
    const ratio = info.w > 0 && info.h > 0 ? info.h / info.w : 0.75;
    const figH = figW * ratio + 28;
    const needChars = Math.ceil(figH / 26) * ((contentW - figW - 20) / 8.5) * 0.7;
    if (_figTextAfter(fig) >= needChars) { kind = 'float'; pct = Math.round(wantPct); }
  }

  const s = fig.style;
  s.setProperty('box-sizing', 'border-box', 'important');
  s.setProperty('max-width', '100%', 'important');
  s.setProperty('display', 'block', 'important');
  s.setProperty('width', pct + '%', 'important');
  if (kind === 'float') {
    s.setProperty('float', 'right', 'important');
    s.setProperty('clear', 'none', 'important');
    s.setProperty('margin', '4px 0 10px 18px', 'important');
  } else {
    s.setProperty('float', 'none', 'important');
    s.setProperty('margin', '10px auto', 'important');
  }
  fig.setAttribute('data-fig-auto', '1');
  fig.setAttribute('data-fig-layout', kind === 'float' ? 'right-small' : 'center-' + (size === 'large' ? 'large' : 'medium'));
  fig.querySelectorAll('svg, img').forEach(m => {
    m.style.setProperty('max-width', '100%');
    const hasRatio = m.tagName === 'IMG' || m.getAttribute('viewBox') ||
      (parseFloat(m.getAttribute('width')) > 0 && parseFloat(m.getAttribute('height')) > 0 && !/%/.test(m.getAttribute('width') || ''));
    if (hasRatio) m.style.setProperty('height', 'auto');
  });
}
// Images: a fixed inline height next to a (max-)width distorts the picture
// and reserves the wrong box, so pagination measured one height and the
// loaded image showed another (huge gaps / overflow). Unless the author
// explicitly cropped with object-fit, height is always auto and the
// aspect ratio is pinned from the attributes/natural size BEFORE measuring,
// so an unloaded image already occupies its final box.
function _normalizeImages(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('img').forEach(img => {
    try {
      const fit = (img.style.getPropertyValue('object-fit') || '').trim().toLowerCase();
      const cropped = fit === 'cover' || fit === 'fill';
      const aw = parseFloat(img.getAttribute('width')) || 0;
      const ah = parseFloat(img.getAttribute('height')) || 0;
      if (!cropped) {
        if (img.style.getPropertyValue('height')) img.style.removeProperty('height');
        img.style.setProperty('height', 'auto');
        img.style.setProperty('max-width', '100%');
        if (aw > 0 && ah > 0 && !img.style.getPropertyValue('aspect-ratio')) {
          img.style.setProperty('aspect-ratio', aw + ' / ' + ah);
        } else if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          if (!aw) img.setAttribute('width', String(img.naturalWidth));
          if (!ah) img.setAttribute('height', String(img.naturalHeight));
          if (!img.style.getPropertyValue('aspect-ratio')) {
            img.style.setProperty('aspect-ratio', img.naturalWidth + ' / ' + img.naturalHeight);
          }
        }
      }
      if (!img.getAttribute('decoding')) img.setAttribute('decoding', 'async');
    } catch (_) { /* one bad img never blocks pagination */ }
  });
  // Legacy default cover (index.html / older saves) has NO data-blank-cover
  // and carries min-height:900px;height:100%: pagination treated it as a
  // normal tall div and split its lines across pages on desktop. Recognise
  // it by its exact cover lines + centred flex style, tag and resize it.
  try {
    const coverExact = _squashText(_getCoverLines().join(' '));
    if (coverExact) root.querySelectorAll('div').forEach(c => {
      if (c.hasAttribute('data-blank-cover')) return;
      const st = c.getAttribute('style') || '';
      if (!/justify-content\s*:\s*center/.test(st)) return;
      if (_squashText(c.textContent || '') === coverExact) c.setAttribute('data-blank-cover', '1');
    });
  } catch (_) { /* cover tagging is best-effort */ }
  // Saved blank covers from older versions carry min-height:900px;height:100%,
  // which ends below the bottom margin and marks the page oversized.
  root.querySelectorAll('[data-blank-cover]').forEach(c => {
    try {
      c.style.setProperty('min-height', '0');
      c.style.setProperty('height', 'calc(100% - 16px)');
      c.style.setProperty('max-height', 'calc(100% - 16px)');
    } catch (_) {}
  });
}
window.normalizeEditorImages = _normalizeImages;

function _applyFigureLayout(root) {
  _normalizeImages(root);
  if (!FIG.ENABLED || !root || typeof root.querySelectorAll !== 'function') return;
  let contentW = 700;
  try { contentW = EDITOR_A4_WIDTH - (PDF_LAYOUT.padLeft + PDF_LAYOUT.padRight); } catch (_) {}
  if (!(contentW > 200)) contentW = 700;
  Array.from(root.querySelectorAll('.figure-pro, .figure-frame'))
    .filter(f => !(f.classList.contains('figure-frame') && f.parentElement && f.parentElement.closest('.figure-pro')))
    .forEach(f => { try { _applyOneFigureLayout(f, contentW); } catch (e) { console.warn('[figure layout]', e); } });
}
window.applyFigureLayout = _applyFigureLayout;
window.FIG_LAYOUT_CONFIG = FIG;

function _pageSnapshotHTML(page) {
  const clone = page.cloneNode(true);
  clone.querySelectorAll('.page-footer-number, [id^="caret-marker-"]').forEach(f => f.remove());
  return clone.innerHTML;
}
function _svgFontPx(el) {
  let v = NaN;
  try { v = parseFloat(getComputedStyle(el).fontSize); } catch (_) { /* ignore */ }
  if (!(v > 0)) {
    const a = el.getAttribute('font-size') || '';
    v = /%|em|rem|ex/i.test(a) ? NaN : parseFloat(a);
  }
  return v > 0 ? v : 13;
}
let _emojiReCache = null;
function _getEmojiRe() {
  if (typeof EMOJI_RE === 'undefined' || !EMOJI_RE) return null;
  if (_emojiReCache && _emojiReCache.src === EMOJI_RE) return _emojiReCache.re;
  const re = EMOJI_RE.global ? EMOJI_RE : new RegExp(EMOJI_RE.source, EMOJI_RE.flags + 'g');
  _emojiReCache = { src: EMOJI_RE, re };
  return re;
}

// ---- Caret save/restore that survives a full rebuild of the pages ----
function _caretTextWalker(root) {
  return document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || p.closest('.page-footer-number, .katex, .katex-eq, script, style')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
}
function _saveCaretOffset() {
  if (!docContainer) return null;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!docContainer.contains(r.startContainer)) return null;
  const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
  if (!el || el.closest('.page-footer-number, .katex, .katex-eq')) return null;
  const w = _caretTextWalker(docContainer);
  let count = 0, n;
  while ((n = w.nextNode())) {
    if (n === r.startContainer) return { offset: count + r.startOffset };
    if (r.comparePoint(n, 0) >= 0) break;
    count += n.nodeValue.length;
  }
  return { offset: count };
}
function _restoreCaretOffset(info) {
  if (!info || !docContainer) return;
  const w = _caretTextWalker(docContainer);
  let remaining = info.offset, n, last = null, target = null, off = 0;
  while ((n = w.nextNode())) {
    last = n;
    if (remaining <= n.nodeValue.length) { target = n; off = remaining; break; }
    remaining -= n.nodeValue.length;
  }
  if (!target && last) { target = last; off = last.nodeValue.length; }
  if (!target) return;
  const page = target.parentElement && target.parentElement.closest('.doc-page-canvas');
  if (page) { try { page.focus({ preventScroll: true }); } catch (_) { page.focus(); } }
  const range = document.createRange();
  range.setStart(target, off);
  range.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

// ---- Per-page HTML cache for getAllCanvasHTML ----
const _pageHtmlCache = new WeakMap();
let _pageCacheObserver = null;

// Cached page list: per-keystroke paths must not re-query the whole document.
// Invalidated when pages are added/removed (observer below + createNewPageAfter);
// cheap connectedness check guards against a stale list after a rebuild.
let _pagesCache = null;
let _pagesCacheChildCount = -1;
let _pagesStructureDirty = true;
function _getPages() {
  if (!docContainer) return [];
  const c = _pagesCache;
  // childElementCount catches synchronous page add/remove before the
  // MutationObserver microtask runs, so the cache can never go stale mid-flow.
  if (c && docContainer.childElementCount === _pagesCacheChildCount &&
      (!c.length || (c[0].isConnected && c[c.length - 1].isConnected &&
                     c[0].parentNode === docContainer))) return c;
  _pagesCache = Array.from(docContainer.querySelectorAll(':scope > .doc-page-canvas'));
  _pagesCacheChildCount = docContainer.childElementCount;
  return _pagesCache;
}
function _invalidatePagesCache() { _pagesCache = null; _pagesStructureDirty = true; }
const _isCaretMarker = (n) => !!n && n.nodeType === 1 && typeof n.id === 'string' &&
  n.id.indexOf('caret-marker-') === 0;
const _isFooterNode = (n) => !!n && n.nodeType === 1 && n.classList &&
  n.classList.contains('page-footer-number');

function _perfInvalidateFromRecords(records) {
  for (const r of records) {
    const t = r.target;
    if (t === docContainer) {
      if (r.type === 'childList') {
        const nodes = [...(r.addedNodes || []), ...(r.removedNodes || [])];
        if (nodes.some(n => n.nodeType === 1 && n.classList && n.classList.contains('doc-page-canvas'))) {
          _invalidatePagesCache();
        }
        if (!_loadState.suppress && _paginationActiveCount === 0 && _renderInFlight === 0) _loadState.dirty = true;
      }
      continue;
    }
    // Marker / footer churn is our own bookkeeping, never a content edit.
    if (_isCaretMarker(t) || _isFooterNode(t)) continue;
    if (r.type === 'childList') {
      const nodes = [...(r.addedNodes || []), ...(r.removedNodes || [])];
      if (nodes.length && nodes.every(n => _isCaretMarker(n) || _isFooterNode(n))) continue;
    }
    if (!t) continue;
    const el = t.nodeType === 1 ? t : t.parentElement;
    if (!el || !el.closest) continue;
    if (el.closest('.page-footer-number') || el.closest('[id^="caret-marker-"]')) continue;
    const page = el.closest('.doc-page-canvas');
    if (!page) continue;
    if (r.type === 'attributes' && el === page) continue;
    _pageHtmlCache.delete(page);
    _pageSnapCache.delete(page);
    if (!_loadState.suppress && _paginationActiveCount === 0 && _renderInFlight === 0) _loadState.dirty = true;
  }
}

if (docContainer && typeof MutationObserver === 'function') {
  _pageCacheObserver = new MutationObserver(_perfInvalidateFromRecords);
  _pageCacheObserver.observe(docContainer, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['style', 'class', 'src', 'href', 'data-hard-break', 'data-oversized',
      'data-split-cont', 'data-blank-cover', 'colspan', 'rowspan', 'start']
  });
}

// ---- Dirty pages (typing) ----
const _dirtyPages = new Set();
function _takeDirtyPages() {
  const list = Array.from(_dirtyPages);
  _dirtyPages.clear();
  return list;
}

// ============================================================
// PAGE CONTENT VALIDATION
// ============================================================
let _inkScratch = null;
function _canvasHasInk(canvas) {
  try {
    if (!canvas.width || !canvas.height) return false;
    if (!_inkScratch) _inkScratch = document.createElement('canvas');
    const W = Math.min(canvas.width, 320);
    const H = Math.max(1, Math.min(480, Math.round(canvas.height * (W / canvas.width))));
    _inkScratch.width = W;
    _inkScratch.height = H;
    const ctx = _inkScratch.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(canvas, 0, 0, W, H);
    const data = ctx.getImageData(0, 0, W, H).data;
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = (data[i] * 0.299) + (data[i + 1] * 0.587) + (data[i + 2] * 0.114);
      if (lum < 235 && ++ink >= 3) return true;
    }
    return false;
  } catch (_) {
    return true;
  }
}

function _hasBackgroundContent(root) {
  if (!root || !root.querySelectorAll) return false;
  const els = [root, ...root.querySelectorAll('*')];
  for (const el of els) {
    if (el.classList && el.classList.contains('page-footer-number')) continue;
    const style = (el.getAttribute && el.getAttribute('style')) || '';
    if (/background(-image)?\s*:\s*(?!transparent\b|none\b|inherit\b|initial\b)[^;]+/i.test(style)) return true;
    if (el.getAttribute && (el.getAttribute('background') || el.getAttribute('data-background'))) return true;
  }
  return false;
}
function _stripIds(root, includeSelf) {
  if (!root || root.nodeType !== 1) return root;
  const isMarker = (el) => typeof el.id === 'string' && el.id.indexOf('caret-marker-') === 0;
  if (includeSelf && root.removeAttribute && !isMarker(root)) root.removeAttribute('id');
  if (root.querySelectorAll) {
    root.querySelectorAll('[id]').forEach(el => { if (!isMarker(el)) el.removeAttribute('id'); });
  }
  return root;
}
const _EXAM_SEL = '.quiz-container,.cq-container,.block-exam-page,.exam-header-block,.omr-sheet-page';
function _syncExamDocumentClass(root) {
  try {
    if (!document.body) return false;
    const scope = root && root.querySelector ? root : docContainer;
    const has = !!(scope && scope.querySelector && scope.querySelector(_EXAM_SEL));
    document.body.classList.toggle('exam-document', has);
    if (scope === docContainer && docContainer) {
      _getPages().forEach(pg => {
        if (pg.querySelector(_EXAM_SEL)) pg.dataset.examPage = '1';
        else delete pg.dataset.examPage;
      });
    }
    return has;
  } catch (_) { return false; }
}
// Typing path: only touched pages are inspected (no whole-document scan).
function _syncExamDocumentClassScoped(touched) {
  try {
    if (!document.body || !touched || !touched.length) return;
    let changed = false;
    touched.forEach(pg => {
      if (!pg || !pg.isConnected || !pg.querySelector) return;
      const has = !!pg.querySelector(_EXAM_SEL);
      if (has && !pg.dataset.examPage) { pg.dataset.examPage = '1'; changed = true; }
      else if (!has && pg.dataset.examPage) { delete pg.dataset.examPage; changed = true; }
    });
    if (!changed) return;
    document.body.classList.toggle('exam-document',
      _getPages().some(pg => pg.dataset.examPage === '1'));
  } catch (_) { /* cosmetic class only */ }
}
function _elementHasVisualContent(el) {
  if (!el) return false;
  if (el.querySelector('img,svg,table,video,audio,iframe,hr,.katex-eq,.fc-wrapper,.figure-pro,.block-solution,.quiz-container,.cq-container,.block-exam-page')) return true;
  if (_hasBackgroundContent(el)) return true;
  const canvases = el.querySelectorAll('canvas');
  for (const canvas of canvases) {
    if (_canvasHasInk(canvas)) return true;
  }
  return false;
}

const DEFAULT_COVER_LINES = [
  'Created by Tamim Hossen Emon',
  'Department of Statistics and Data Science',
  'Session:2025-2026',
  'Islamic University,Kushtia'
];
function _getCoverLines() {
  try {
    if (typeof APP_CONFIG !== 'undefined' && APP_CONFIG && Array.isArray(APP_CONFIG.BLANK_COVER_LINES)) return APP_CONFIG.BLANK_COVER_LINES;
  } catch (_) { /* use default */ }
  return DEFAULT_COVER_LINES;
}
const _squashText = (str) => String(str || '').replace(/[\s\u00a0]+/g, '').toLowerCase();

function pageHasContent(page) {
  if (!page) return false;
  if (page.querySelector('.blank-page-spacer')) return true;
  let rawText = '';
  for (const child of page.childNodes) {
    if (child.nodeType === 1 && child.classList && child.classList.contains('page-footer-number')) continue;
    rawText += child.textContent || '';
    rawText += ' ';
  }
  const text = rawText.replace(/[\s\u00a0]+/g, ' ').trim();
  if (text) {
    // Placeholder identity ONLY: empty solely when the whole text is EXACTLY a
    // known placeholder / exact blank-cover lines. Any extra or different
    // text -- e.g. a short real cover mentioning "Created by Tamim" -- is
    // real content and must never be wiped.
    const squashed = _squashText(text);
    const promptPhrases = [
      'start typing here',
      'or ask ai on the left to generate notes',
      'ask ai to create...',
      'এখানে লেখা শুরু করো',
      'বাম পাশে ai-কে বলো'
    ];
    const exactPlaceholders = promptPhrases.map(_squashText);
    exactPlaceholders.push(_squashText('Start typing here or ask AI on the left to generate notes'));
    exactPlaceholders.push(_squashText('এখানে লেখা শুরু করো বাম পাশে AI-কে বলো'));
    // The actual blank-tab placeholder (tab-manager _createBlankState) is
    // longer than the phrases above; without its exact text a brand-new
    // empty page counted as generated content (Download on the home
    // empty state, PDF|স্লাইড toggle hidden).
    exactPlaceholders.push(_squashText('এখানে লেখা শুরু করো... অথবা বাম পাশে AI-কে বলো — নোট, MCQ প্রশ্ন বা চার্ট বানিয়ে দেবে!'));
    exactPlaceholders.push(_squashText('Start typing here...'));
    exactPlaceholders.push(_squashText('এখানে লেখা শুরু করো...'));
    const coverExact = _squashText(_getCoverLines().join(' '));
    const isExactPlaceholder = (coverExact && squashed === coverExact) ||
      exactPlaceholders.includes(squashed) || squashed === 'page1' || squashed === 'page1of1';
    if (!isExactPlaceholder) return true;
    // Exact placeholder text, but visual/background content alongside it counts.
  }
  if (page.querySelector('img, svg, table, hr, video, audio, iframe, .katex-eq, .fc-wrapper, .figure-pro, .block-solution, .quiz-container, .cq-container, .block-exam-page')) return true;
  if (_hasBackgroundContent(page)) return true;
  for (const canvas of page.querySelectorAll('canvas')) {
    if (_canvasHasInk(canvas)) return true;
  }
  return false;
}

// The ONE definition every export path uses for "this page must appear in the
// output": real content, an intentional blank (spacer), an <hr>-only page, or
// a cover page (identified by data-blank-cover, never by its text). A lone
// placeholder cover in an otherwise empty document is handled by callers.
function pageIsExportable(page) {
  if (!page) return false;
  if (page.querySelector && page.querySelector('[data-blank-cover], .blank-page-spacer')) return true;
  return pageHasContent(page);
}
window.pageIsExportable = pageIsExportable;

function _fillBlankSolePageWithCoverPlaceholder() {
  if (!docContainer) return;
  const pages = _getPages();
  if (pages.length !== 1) return;
  const page = pages[0];
  if (pageHasContent(page)) return;
  try { if (getPaginateCompactLevel() > 0) _setPaginateCompactLevel(0); } catch (_) { /* not initialised yet */ }
  const lines = _getCoverLines();
  if (!lines.length) return;
  const paras = lines.map((l, i) =>
    `<p style="font-size:${i === 0 ? 14 : 13}pt;margin:${i === lines.length - 1 ? '0' : '0 0 10px'};">${_escHtml(l)}</p>`).join('');
  page.innerHTML = `
    <div data-blank-cover="1" style="min-height:0;height:calc(100% - 16px);max-height:calc(100% - 16px);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-family:'Times New Roman',Georgia,serif;color:#111827;">${paras}</div>`;
  // innerHTML above wiped any footer; force one back (the touched-only
  // fast path in updatePageFooters would otherwise leave the cover bare).
  if (typeof updatePageFooters === 'function') updatePageFooters({ force: true });
}

function _removeEmptyEditorPages(candidates) {
  if (!docContainer) return 0;
  const pages = _getPages();
  if (!pages.length) return 0;
  const scoped = Array.isArray(candidates) && candidates.length > 0;
  const pool = scoped
    ? Array.from(new Set(candidates)).filter(pg => pg && pg.isConnected)
    : pages;
  let removable;
  if (scoped) {
    removable = pool.filter(page => pages.length > 1 && page !== pages[0] &&
      !pageHasContent(page) && !_pageIsActive(page) &&
      !(page.dataset && page.dataset.hardBreak) && !page.querySelector('[data-blank-cover]'));
    // Sole remaining content page emptied by typing: keep it (cover refill).
    if (removable.length && removable.length >= pages.length - 1 &&
        pages.every(pg => !pageHasContent(pg))) {
      removable = removable.filter(pg => pg !== pages[0]);
    }
  } else {
    const allEmpty = pages.every(page => !pageHasContent(page));
    const empties = pages.filter(page => !pageHasContent(page) && !_pageIsActive(page) && !(page.dataset && page.dataset.hardBreak) && !page.querySelector('[data-blank-cover]'));
    removable = allEmpty ? empties.filter(pg => pg !== pages[0]) : empties;
  }
  removable.forEach(page => page.parentNode && page.parentNode.removeChild(page));
  if (removable.length) {
    _invalidatePagesCache();
    if (typeof updatePageFooters === 'function') updatePageFooters();
  }
  return removable.length;
}

let _lastEmptyRemovalToastAt = 0;
function _removeTrailingEmptyPages(scopePages) {
  if (!docContainer) return 0;
  const pages = _getPages();
  if (pages.length <= 1) return 0;
  // Typing path: only bother when the tail was touched / structure changed.
  if (Array.isArray(scopePages) && scopePages.length &&
      !_pagesStructureDirty && !scopePages.includes(pages[pages.length - 1])) return 0;
  let removedCount = 0;
  for (let i = pages.length - 1; i > 0; i--) {
    const page = pages[i];
    if (pageHasContent(page) || _pageIsActive(page) || (page.dataset && page.dataset.hardBreak) || page.querySelector('[data-blank-cover]')) break;
    page.remove();
    removedCount++;
  }
  if (removedCount > 0) {
    _invalidatePagesCache();
    updatePageFooters();
    const now = Date.now();
    if (now - _lastEmptyRemovalToastAt > 500 && typeof displayToastNotification === 'function') {
      displayToastNotification(`🧹 ${removedCount}টা খালি পেজ সরানো হলো`);
      _lastEmptyRemovalToastAt = now;
    }
  }
  return removedCount;
}

// ===== HISTORY (Undo/Redo) =====
// Entries are {html, caret, scrollTop, scrollLeft, ts} (plain strings from
// older saved tabs still work). Typing bursts coalesce in
// debouncedAutoSaveAndPaginate (800 ms idle / word boundary / 5 s max);
// a held Ctrl+Z collects steps and repaginates ONCE for the whole batch.
function _histHtml(entry) {
  return typeof entry === 'string' ? entry : (entry && entry.html) || '';
}
const HISTORY = {
  undoStack: [],
  redoStack: [],
  maxSize: 30,
  _gen: 0,              // bumped on undo/redo: stale save retries abort
  _applying: false,     // true while an undo/redo repagination is in flight
  _pendingNet: 0,       // -n undo steps / +n redo steps waiting to flush
  _pendingTimer: null,
  _pendingSince: 0,
  _pendingWaiters: [],

  _snapshot(html) {
    let caret = null, scrollTop = null, scrollLeft = null;
    try { const c = _saveCaretOffset(); caret = c ? c.offset : null; } catch (_) {}
    try { const el = _getScrollEl(); scrollTop = el.scrollTop; scrollLeft = el.scrollLeft; } catch (_) {}
    return { html, caret, scrollTop, scrollLeft, ts: Date.now() };
  },

  saveState() {
    if (this._applying) return;   // never snapshot the state undo is leaving
    if (_slicingDepth > 0 || _paginationActiveCount > 0) {
      if (!this._saveRetry) {
        const gen = this._gen;
        this._saveRetry = setTimeout(() => {
          this._saveRetry = null;
          if (gen !== this._gen || this._applying) return;  // undo happened meanwhile
          this.saveState();
        }, 400);
      }
      return;
    }
    const currentHTML = getCanvasSnapshotHTML();
    if (!currentHTML && _renderInFlight > 0 && this.undoStack.length > 0) return;
    const top = this.undoStack[this.undoStack.length - 1];
    if (top !== undefined && _histHtml(top) === currentHTML) {
      // Same content: refresh caret/scroll so undo lands where the user is.
      if (top && typeof top === 'object') {
        const snap = this._snapshot(currentHTML);
        top.caret = snap.caret; top.scrollTop = snap.scrollTop; top.scrollLeft = snap.scrollLeft;
      }
      return;
    }
    this.undoStack.push(this._snapshot(currentHTML));
    const _limit = currentHTML.length > 3000000 ? 3 : currentHTML.length > 800000 ? 8 : this.maxSize;
    while (this.undoStack.length > _limit) this.undoStack.shift();
    this.redoStack = [];
    if (typeof saveStateToLocalStorage === 'function') saveStateToLocalStorage();
    if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER.activeId) {
      TAB_MANAGER._persist(currentHTML);
    }
  },

  _flushPendingSave() {
    if (_autoSavePending) {
      clearTimeout(autoSaveTimer);
      _autoSavePending = false;
      _autoSaveBurstStart = 0;
      this.saveState();
    }
  },

  undo() { return this._request(-1); },
  redo() { return this._request(1); },
  _request(dir) {
    this._pendingNet += dir;
    const promise = new Promise(resolve => this._pendingWaiters.push(resolve));
    const now = Date.now();
    if (!this._pendingSince) this._pendingSince = now;
    clearTimeout(this._pendingTimer);
    // Collect a held-key burst (repeats every ~30 ms) into one repagination;
    // maxWait 600 ms so a long hold still steps visibly.
    const wait = Math.max(0, Math.min(90, this._pendingSince + 600 - now));
    this._pendingTimer = setTimeout(() => this._flushHistory(), wait);
    return promise;
  },

  async _flushHistory() {
    if (this._applying) {           // collect the next batch meanwhile
      clearTimeout(this._pendingTimer);
      this._pendingTimer = setTimeout(() => this._flushHistory(), 120);
      return;
    }
    const net = this._pendingNet;
    const waiters = this._pendingWaiters;
    this._pendingNet = 0; this._pendingWaiters = []; this._pendingSince = 0;
    this._pendingTimer = null;
    if (!net) { waiters.forEach(r => r()); return; }
    this._applying = true;
    this._gen++;
    try {
      if (net < 0) this._flushPendingSaveForce();
      let target = null, moved = 0;
      if (net < 0) {
        let steps = Math.min(-net, Math.max(0, this.undoStack.length - 1));
        while (steps-- > 0) { this.redoStack.push(this.undoStack.pop()); moved++; }
        target = this.undoStack[this.undoStack.length - 1];
        if (!moved && typeof displayToastNotification === 'function') {
          displayToastNotification("ℹ আগের অবস্থায় ফেরার কিছু নেই।");
        }
      } else {
        let steps = Math.min(net, this.redoStack.length);
        while (steps-- > 0) { this.undoStack.push(this.redoStack.pop()); moved++; }
        target = this.undoStack[this.undoStack.length - 1];
        if (!moved && typeof displayToastNotification === 'function') {
          displayToastNotification("ℹ আবার করার কিছু নেই।");
        }
      }
      if (moved && target !== undefined) {
        await setDocumentHTMLAndPaginate(_histHtml(target), false);
        this._restoreSnapshotView(target);
        if (typeof displayToastNotification === 'function') {
          displayToastNotification(net < 0 ? "↶ আগের অবস্থায় ফেরানো হলো" : "↷ আবার করা হলো");
        }
        if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER.activeId) TAB_MANAGER._persist();
      }
    } catch (err) {
      console.warn('[history]', err);
    } finally {
      this._applying = false;
      waiters.forEach(r => r());
      if (this._pendingNet) this._flushHistory();
    }
  },

  // _flushPendingSave calls saveState, which the _applying guard would block;
  // during undo we DO want the pending typing burst captured first.
  _flushPendingSaveForce() {
    if (!_autoSavePending) return;
    clearTimeout(autoSaveTimer);
    _autoSavePending = false;
    _autoSaveBurstStart = 0;
    const was = this._applying;
    this._applying = false;
    try { this.saveState(); } finally { this._applying = was; }
  },

  _restoreSnapshotView(entry) {
    if (!entry || typeof entry !== 'object') return;
    try {
      const el = _getScrollEl();
      if (typeof entry.scrollTop === 'number') _setScrollInstant(el, entry.scrollTop, entry.scrollLeft);
    } catch (_) {}
    if (typeof entry.caret === 'number') {
      _restoreCaretOffset({ offset: entry.caret });
      ensureCaretVisible();
    }
  }
};
window.HISTORY = HISTORY; // tab-manager reads window.HISTORY for per-tab undo/redo

// ===== KEYBOARD SHORTCUTS =====
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return;  // cheap first
  const k = (e.key || '').toLowerCase();
  if (k !== 'z' && k !== 'y') return;
  const ae = document.activeElement;
  const tag = ae ? ae.tagName : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (ae && ae.isContentEditable && !(docContainer && docContainer.contains(ae))) return;
  if (k === 'z' && !e.shiftKey) {
    e.preventDefault();
    HISTORY.undo();
  } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
    e.preventDefault();
    HISTORY.redo();
  }
});

// ===== CANVAS HTML HELPERS =====
function getAllCanvasHTML() {
  if (!docContainer) return '';
  if (_activeSourceHTML != null) return _sourceHtmlForExport();   // pagination in flight: DOM is half-built
  if (_pageCacheObserver) _perfInvalidateFromRecords(_pageCacheObserver.takeRecords());
  const parts = [];
  const pages = _getPages();
  for (const page of pages) {
    if (typeof pageHasContent === 'function' && !pageHasContent(page)) {
      // Preserve intentional blank / cover pages in a multi-page document.
      if (pages.length > 1 && page.dataset && page.dataset.hardBreak) parts.push('<p class="blank-page-spacer">&nbsp;</p>');
      else if (pages.length > 1 && page.querySelector('[data-blank-cover]')) parts.push(_pageSnapshotHTML(page));
      continue;
    }
    let entry = _pageHtmlCache.get(page);
    if (!entry) {
      const clone = page.cloneNode(true);
      clone.querySelectorAll('.page-footer-number, [id^="caret-marker-"]').forEach(f => f.remove());
      if (typeof stripEmojiFromNode === 'function') stripEmojiFromNode(clone);
      entry = { html: clone.innerHTML };
      _pageHtmlCache.set(page, entry);
    }
    parts.push(entry.html);
  }
  return parts.join('');
}

function getCanvasSnapshotHTML() {
  if (!docContainer) return '';
  if (_activeSourceHTML != null) return _activeSourceHTML;
  if (_pageCacheObserver) _perfInvalidateFromRecords(_pageCacheObserver.takeRecords());
  const entries = [];
  _getPages().forEach(page => {
    const has = pageHasContent(page);
    const spacerOnly = !!page.querySelector('.blank-page-spacer') &&
      Array.from(page.childNodes).every(n => n.nodeType !== 1 ||
        n.classList.contains('page-footer-number') || n.classList.contains('blank-page-spacer') ||
        !(n.textContent || '').replace(/[\s\u00a0]/g, ''));
    const cover = !!page.querySelector('[data-blank-cover]');
    let html = '';
    if (has || cover) {
      let e = _pageSnapCache.get(page);
      if (!e) { e = { html: _pageSnapshotHTML(page) }; _pageSnapCache.set(page, e); }
      html = e.html;
    }
    entries.push({ has, html, spacerOnly, cover, hard: !!(page.dataset && page.dataset.hardBreak) });
  });
  const isReal = e => e.has || e.cover;
  const first = entries.findIndex(isReal);
  if (first < 0) {
    // Only intentional blank page(s): preserve them; a lone cover is a blank doc.
    const blanks = entries.filter(e => e.hard || e.spacerOnly);
    if (!blanks.length) return '';
    return blanks.map(() => '<p class="blank-page-spacer">&nbsp;</p>').join('<div class="manual-page-break"></div>');
  }
  let last = first;
  entries.forEach((e, i) => { if (isReal(e)) last = i; });
  const BR = '<div class="manual-page-break"></div>';
  const SPACER = '<p class="blank-page-spacer">&nbsp;</p>';
  const out = [];
  entries.forEach((e, i) => {
    if (e.spacerOnly) {
      if (entries.length === 1) { out.push(e.html || SPACER); return; }
      if (i === 0) { out.push(SPACER + BR); return; }
      // trailing blank: break into it, no extra break after (would add a page)
      out.push(BR + (e.html || SPACER) + (i < entries.length - 1 ? BR : ''));
      return;
    }
    if (!isReal(e)) {
      // Empty page: preserve only if intentional (hard break), incl. trailing.
      if (e.hard && i > 0) out.push(BR + SPACER + (i < entries.length - 1 ? BR : ''));
      else if (e.hard && i === 0 && entries.length > 1) out.push(SPACER + BR);
      else if (i > first && i < last) out.push(BR + SPACER + BR);
      return;
    }
    if (e.cover && !e.has && entries.length === 1) return; // lone placeholder cover = blank doc
    out.push((e.hard && i > 0 ? BR : '') + e.html);
  });
  return out.join('');
}
window.getCanvasSnapshotHTML = getCanvasSnapshotHTML;

function _getLeadingCanvasHTML(limitChars = 60000) {
  if (!docContainer) return '';
  const parts = [];
  let len = 0;
  const pages = _getPages();
  for (const page of pages) {
    if (typeof pageHasContent === 'function' && !pageHasContent(page)) continue;
    const cached = _pageHtmlCache.get(page);
    let html;
    if (cached) {
      html = cached.html;
    } else {
      const clone = page.cloneNode(true);
      clone.querySelectorAll('.page-footer-number').forEach(f => f.remove());
      if (typeof stripEmojiFromNode === 'function') stripEmojiFromNode(clone);
      html = clone.innerHTML;
    }
    parts.push(html);
    len += html.length;
    if (len >= limitChars) break;
  }
  return parts.join('');
}

// ============================================================
// LOAD ONCE: identical content is never re-loaded; the document is shown only
// when the final layout is ready (hidden while it is being built).
// ============================================================
const _loadState = { html: null, sig: '', dirty: true, suppress: false };
let _hideDepth = 0;

function _loadSig() {
  let v = '', t = '', c = 0, mono = false;
  try { v = getActivePDFVisualFormat(); t = getActivePDFTextFormat(); } catch (_) {}
  try { c = getPaginateCompactLevel(); } catch (_) {}
  try { mono = document.body.classList.contains('photocopy-mode'); } catch (_) {}
  return [v, t, c, mono ? 1 : 0, EDITOR_A4_WIDTH, EDITOR_A4_HEIGHT].join('|');
}
function _canSkipReload(rawHtml) {
  if (!docContainer || _loadState.dirty || _loadState.html === null) return false;
  if (!docContainer.querySelector('.doc-page-canvas')) return false;
  return _loadState.html === rawHtml && _loadState.sig === _loadSig();
}
function _markLoaded(rawHtml) {
  if (_pageCacheObserver) {
    const rec = _pageCacheObserver.takeRecords();
    _loadState.suppress = true;
    try { _perfInvalidateFromRecords(rec); } finally { _loadState.suppress = false; }
  }
  _loadState.html = rawHtml;
  _loadState.sig = _loadSig();
  _loadState.dirty = false;
}
// Skeleton shown in place of the (hidden) document while it is being laid out.
let _skeletonEl = null;
function _showSkeleton() {
  if (!docContainer || _skeletonEl) return;
  if (!document.getElementById('doc-skeleton-styles')) {
    const st = document.createElement('style');
    st.id = 'doc-skeleton-styles';
    st.textContent = `
      .doc-skeleton{position:absolute;z-index:6;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:14px;padding-top:20px;box-sizing:border-box}
      .doc-skeleton .sk-bar{width:min(794px,92%);height:5px;border-radius:99px;background:rgba(120,130,150,.22);overflow:hidden}
      .doc-skeleton .sk-bar::after{content:'';display:block;height:100%;width:38%;border-radius:99px;background:#3b82f6;animation:sk-run 1.1s ease-in-out infinite}
      .doc-skeleton .sk-label{font-size:13px;color:#4b5563;font-family:inherit}
      .doc-skeleton .sk-page{width:min(794px,92%);aspect-ratio:794/1123;max-height:80vh;background:#fff;border-radius:3px;box-shadow:0 1px 6px rgba(0,0,0,.18);padding:9% 8% 0;box-sizing:border-box;display:flex;flex-direction:column;gap:13px;overflow:hidden}
      .doc-skeleton .sk-line{height:11px;border-radius:6px;background:linear-gradient(90deg,#e8eaee 25%,#f5f6f8 50%,#e8eaee 75%);background-size:200% 100%;animation:sk-shimmer 1.4s linear infinite}
      .doc-skeleton .sk-title{height:20px;width:46%;margin-bottom:8px}
      .doc-skeleton .sk-gap{height:10px}
      @keyframes sk-run{0%{transform:translateX(-110%)}100%{transform:translateX(290%)}}
      @keyframes sk-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}`;
    document.head.appendChild(st);
  }
  const host = docContainer.offsetParent || document.body;
  const el = document.createElement('div');
  el.className = 'doc-skeleton';
  el.setAttribute('aria-hidden', 'true');
  const widths = [100, 96, 100, 88, 100, 94, 60, 'g', 42, 100, 97, 100, 91, 100, 70, 'g', 100, 95, 100, 83];
  el.innerHTML = '<div class="sk-bar"></div><div class="sk-label">ডকুমেন্ট লোড হচ্ছে…</div>' +
    '<div class="sk-page"><div class="sk-line sk-title"></div>' +
    widths.map(w => w === 'g' ? '<div class="sk-gap"></div>' : `<div class="sk-line" style="width:${w}%"></div>`).join('') + '</div>';
  el.style.top = docContainer.offsetTop + 'px';
  el.style.left = docContainer.offsetLeft + 'px';
  el.style.width = docContainer.offsetWidth + 'px';
  host.appendChild(el);
  _skeletonEl = el;
}
function _removeSkeleton() {
  if (_skeletonEl) { _skeletonEl.remove(); _skeletonEl = null; }
}
function _hideDoc() {
  _syncPageMarginCSS();
  if (docContainer && _hideDepth++ === 0) { docContainer.style.visibility = 'hidden'; _showSkeleton(); }
}
function _unhideDoc() {
  if (_hideDepth > 0 && --_hideDepth === 0 && docContainer) { docContainer.style.visibility = ''; _removeSkeleton(); }
}

// Everything that happens after the pages have been filled — ONE pass.
async function _paginateFinishLayout(runId, scrollLock, markerId, keepScroll, reveal) {
  if (typeof forceRenderAllEquations === 'function') forceRenderAllEquations();
  if (keepScroll()) _applyScrollLock(scrollLock);
  if (!(await _perfPostProcessPages(runId))) return false;
  if (typeof applyPDFVisualFormat === 'function') {
    applyPDFVisualFormat(typeof getActivePDFVisualFormat === 'function' ? getActivePDFVisualFormat() : 'default');
  }
  if (typeof repairEquationsInNewContent === 'function') {
    try { await repairEquationsInNewContent(); } catch (_) {}
  }
  if (runId !== _paginateRunId) return false;
  _syncExamDocumentClass(docContainer);
  _flowUntilStable(6);
  _removeHeaderOnlySplitTables();
  _removeEmptyEditorPages();
  _removeTrailingEmptyPages();
  _fillBlankSolePageWithCoverPlaceholder();
  _syncExamDocumentClass(docContainer);
  updatePageFooters();
  _syncVirtualRender();
  if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen();
  if (keepScroll()) _applyScrollLock(scrollLock);
  reveal();
  _restoreCaretOffset(markerId);
  return true;
}

// ===== SET DOCUMENT HTML WITH PAGINATION =====
let autoSaveTimer = null;
let _autoSavePending = false;
let paginationDebounceTimer = null;

let _autoSaveBurstStart = 0;
function debouncedAutoSaveAndPaginate(hint) {
  // One history snapshot per typing burst: 800 ms idle, a word boundary
  // after at least a short burst, or 5 s max — whichever comes first.
  const now = Date.now();
  if (!_autoSaveBurstStart) _autoSaveBurstStart = now;
  _autoSavePending = true;
  clearTimeout(autoSaveTimer);
  let delay = Math.min(800, Math.max(0, _autoSaveBurstStart + 5000 - now));
  if (hint && hint.wordBoundary && now - _autoSaveBurstStart >= 350) delay = 0;
  autoSaveTimer = setTimeout(() => {
    _autoSavePending = false;
    _autoSaveBurstStart = 0;
    HISTORY.saveState();
  }, delay);
  scheduleReflow(hint);
}

let _imeComposing = false;
let _imeLastActivity = 0;
if (docContainer) {
  docContainer.addEventListener('compositionstart', () => { _imeComposing = true; _imeLastActivity = Date.now(); }, true);
  docContainer.addEventListener('compositionupdate', () => { _imeLastActivity = Date.now(); }, true);
  docContainer.addEventListener('compositionend', () => {
    _imeComposing = false;
    debouncedAutoSaveAndPaginate();
  }, true);
  // Composition cancelled by blur without an end event must not wedge reflow.
  docContainer.addEventListener('focusout', () => {
    if (_imeComposing && !(document.activeElement && docContainer.contains(document.activeElement))) {
      _imeComposing = false;
      scheduleReflow();
    }
  }, true);
}

// ---- Reflow lanes -------------------------------------------------------
// Fast lane: content overflows the page / caret fell below the page — the
// caret must never sit clipped while typing. rAF + 50 ms throttle,
// maxWait ~100 ms. Normal lane: 260 ms debounce, maxWait 900 ms (continuous
// typing can no longer postpone reflow forever).
let _reflowTimer = null;
let _reflowFirstAt = 0;
let _reflowFastTimer = null;
let _reflowFastFirstAt = 0;
let _reflowLastRunAt = 0;
let _reflowCheckRaf = 0;

function _reflowBusy() {
  return _imeComposing || _slicingDepth > 0 || _renderInFlight > 0 || _paginationActiveCount > 0;
}
function _runReflowNow() {
  clearTimeout(_reflowTimer); _reflowTimer = null;
  clearTimeout(_reflowFastTimer); _reflowFastTimer = null;
  _reflowFirstAt = 0; _reflowFastFirstAt = 0;
  if (_reflowBusy()) { scheduleReflow(); return; }
  _reflowLastRunAt = Date.now();
  reflowDocument(_takeDirtyPages());
}
function _scheduleFastReflow() {
  const now = Date.now();
  if (!_reflowFastFirstAt) _reflowFastFirstAt = now;
  clearTimeout(_reflowFastTimer);
  const throttleWait = Math.max(0, _reflowLastRunAt + 50 - now);
  const maxWait = Math.max(0, _reflowFastFirstAt + 100 - now);
  const wait = Math.min(throttleWait, maxWait);
  _reflowFastTimer = setTimeout(() => {
    _reflowFastTimer = null;
    requestAnimationFrame(() => _runReflowNow());
  }, wait);
}
function _dirtyPageOverflowsOrCaretBelow() {
  try {
    for (const page of _dirtyPages) {
      if (!page.isConnected) continue;
      if (!_pageFitsContent(page)) return true;
    }
    const sel = window.getSelection();
    if (sel && sel.rangeCount && sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const el = range.startContainer.nodeType === 1
        ? range.startContainer : range.startContainer.parentElement;
      const page = el && el.closest ? el.closest('.doc-page-canvas') : null;
      if (page && _dirtyPages.has(page)) {
        const rects = range.getClientRects();
        const cr = rects && rects.length ? rects[0] : range.getBoundingClientRect();
        const pr = page.getBoundingClientRect();
        const scale = page.offsetHeight ? pr.height / page.offsetHeight : 1;
        const padB = (typeof PDF_LAYOUT !== 'undefined' && PDF_LAYOUT.padBottom) || 58;
        if (cr && cr.bottom > pr.bottom - padB * scale + 2) return true;
      }
    }
  } catch (_) { /* fall back to normal lane */ }
  return false;
}
function scheduleReflow(hint) {
  if (!docContainer) return;
  if (_imeComposing) return;   // compositionend re-queues reflow + autosave
  if (hint && hint.fast) { _scheduleFastReflow(); return; }
  // Overflow / caret-below check once per frame, not per keystroke.
  if (!_reflowCheckRaf && _dirtyPages.size) {
    _reflowCheckRaf = requestAnimationFrame(() => {
      _reflowCheckRaf = 0;
      if (!_reflowBusy() && _dirtyPageOverflowsOrCaretBelow()) _scheduleFastReflow();
    });
  }
  const now = Date.now();
  if (!_reflowFirstAt) _reflowFirstAt = now;
  clearTimeout(_reflowTimer);
  const delay = Math.max(0, Math.min(260, _reflowFirstAt + 900 - now));
  _reflowTimer = setTimeout(() => {
    _reflowTimer = null;
    if (_reflowBusy()) { _reflowFirstAt = 0; scheduleReflow(); return; }
    _runReflowNow();
  }, delay);
  paginationDebounceTimer = _reflowTimer;   // legacy cancel sites keep working
}
window.scheduleReflowFast = () => scheduleReflow({ fast: true });

// Instant programmatic scroll (container itself scrolls smoothly for the user).
function _setScrollInstant(el, top, left) {
  if (!el) return;
  const prev = el.style.scrollBehavior;
  el.style.scrollBehavior = 'auto';
  if (typeof top === 'number') el.scrollTop = top;
  if (typeof left === 'number') el.scrollLeft = left;
  requestAnimationFrame(() => { el.style.scrollBehavior = prev || ''; });
}

// Keep the caret on screen (keyboard opening, undo, cross-page moves).
// Minimal adjustment only, and only while focus is really in the editor.
function ensureCaretVisible() {
  try {
    if (!docContainer) return;
    const ae = document.activeElement;
    if (!ae || !docContainer.contains(ae)) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!docContainer.contains(range.startContainer)) return;
    const rects = range.getClientRects();
    const cr = rects && rects.length ? rects[0] : range.getBoundingClientRect();
    if (!cr || (!cr.height && !cr.width)) return;
    const box = docContainer.getBoundingClientRect();
    let viewTop = box.top, viewBottom = box.bottom;
    if (window.visualViewport) {
      viewBottom = Math.min(viewBottom,
        window.visualViewport.offsetTop + window.visualViewport.height);
      viewTop = Math.max(viewTop, window.visualViewport.offsetTop);
    }
    const el = _getScrollEl();
    if (cr.bottom > viewBottom - 24) {
      _setScrollInstant(el, el.scrollTop + (cr.bottom - (viewBottom - 72)));
    } else if (cr.top < viewTop + 16) {
      _setScrollInstant(el, Math.max(0, el.scrollTop - ((viewTop + 48) - cr.top)));
    }
  } catch (_) { /* best effort */ }
}
window.ensureCaretVisible = ensureCaretVisible;

let _caretMarkerSeq = 0;
// Captures marker + caret rect + whether it was on screen + whether focus
// was in the editor, so restore can keep the caret at the same screen
// position without stealing focus back (no keyboard pop-back).
function saveCaretPosition() {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const c = range.startContainer;
  const el = c.nodeType === 3 ? c.parentElement : c;
  const activePage = el && el.closest ? el.closest('.doc-page-canvas') : null;
  if (!activePage) return null;
  let rect = null, wasVisible = false;
  try {
    const rects = range.getClientRects();
    const r = rects && rects.length ? rects[0] : range.getBoundingClientRect();
    if (r && (r.height || r.width)) {
      rect = { top: r.top, bottom: r.bottom, left: r.left };
      const box = docContainer.getBoundingClientRect();
      wasVisible = r.bottom > box.top && r.top < box.bottom;
    }
  } catch (_) { /* rect is an optimisation */ }
  const ae = document.activeElement;
  const info = {
    id: 'caret-marker-' + Date.now() + '-' + (++_caretMarkerSeq),
    rect, wasVisible,
    focusInEditor: !!(ae && docContainer.contains(ae)),
    // Fallback if the marker node itself is destroyed by a split/clone:
    // restore by document text offset instead of losing the caret.
    offsetInfo: (() => { try { return _saveCaretOffset(); } catch (_) { return null; } })()
  };
  const markerId = info.id;
  // Non-collapsed selection: drop the END marker first so the start offsets stay valid.
  if (!range.collapsed) {
    const endContainer = range.endContainer;
    const endEl = endContainer.nodeType === 3 ? endContainer.parentElement : endContainer;
    if (endEl && endEl.closest && endEl.closest('.doc-page-canvas')) {
      const endMarker = document.createElement('span');
      endMarker.id = markerId + '-end';
      endMarker.style.display = 'none';
      const re = range.cloneRange();
      re.collapse(false);
      re.insertNode(endMarker);
    }
  }
  const marker = document.createElement('span');
  marker.id = markerId;
  marker.style.display = 'none';
  const r = range.cloneRange();
  r.collapse(true);
  r.insertNode(marker);
  return info;
}

function restoreCaretPosition(info) {
  if (!info) return;
  const markerId = typeof info === 'string' ? info : info.id;
  if (!markerId) return;
  const marker = document.getElementById(markerId);
  const endMarker = document.getElementById(markerId + '-end');
  try {
    const focusInEditor = typeof info === 'string' ? true : info.focusInEditor;
    if (!marker) {
      // Marker destroyed (block cloned/split under it): offset fallback.
      const ae0 = document.activeElement;
      const focusStill0 = !!(ae0 && docContainer && docContainer.contains(ae0));
      if (info && info.offsetInfo && focusStill0 && !_imeComposing) {
        _restoreCaretOffset(info.offsetInfo);
        if (info.wasVisible) ensureCaretVisible();
      }
      return;
    }
    const ae = document.activeElement;
    const focusStillEditor = !!(ae && docContainer && docContainer.contains(ae));
    // Focus left the editor (or IME is composing): clean markers, touch
    // nothing else — restoring would pop the keyboard back up.
    if ((focusInEditor && !focusStillEditor) || _imeComposing) return;
    const page = marker.closest('.doc-page-canvas');
    if (page && focusStillEditor && ae !== page) {
      try { page.focus({ preventScroll: true }); } catch (_) { page.focus(); }
    }
    const selection = window.getSelection();
    const range = document.createRange();
    range.setStartBefore(marker);
    if (endMarker) range.setEndBefore(endMarker); else range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    // Keep the caret at the same screen position it had before reflow.
    const before = typeof info === 'object' ? info.rect : null;
    if (before && info.wasVisible) {
      const rects = range.getClientRects();
      const after = rects && rects.length ? rects[0] : range.getBoundingClientRect();
      if (after && (after.height || after.width)) {
        const delta = after.top - before.top;
        if (Math.abs(delta) > 1) {
          const el = _getScrollEl();
          _setScrollInstant(el, el.scrollTop + delta);
        }
      } else {
        ensureCaretVisible();
      }
    } else if (info && info.wasVisible) {
      ensureCaretVisible();
    }
  } finally {
    // Marker cleanup always, even when restore is skipped or throws.
    [endMarker, marker].forEach(m => {
      if (m && m.parentNode) {
        const parent = m.parentNode;
        parent.removeChild(m);
        if (parent.normalize) parent.normalize();
      }
    });
  }
}

function _isWholeBlockNodeForPagination(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  const tag = (node.tagName || '').toUpperCase();
  return ['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'PRE', 'DIV', 'TABLE', 'UL', 'OL', 'FIGURE'].includes(tag);
}

// A wrapper may be flattened ONLY when it carries no presentation at all:
// no class, no id, no data-* hook and no inline style. Anything else —
// flex/grid/columns, cover padding/min-height, text-align, margins, a
// designed class, a font-size — is layout the author chose, and flattening
// it silently destroyed covers, two-column rows and styled sections.
// Preserved wrappers still paginate: _appendPossiblyOversizedNode and the
// flow engine split their children across pages, cloning the wrapper.
function _isPlainWrapperDiv(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE || node.tagName !== 'DIV') return false;
  if ((node.getAttribute('class') || '').trim()) return false;
  if (node.id) return false;
  if ((node.getAttribute('style') || '').trim()) return false;
  for (const a of node.attributes) {
    if (a.name.startsWith('data-') && a.name !== 'data-split-cont') return false;
    if (a.name === 'align' || a.name === 'dir' || a.name === 'lang') return false;
  }
  return true;
}

// Explicit page breaks the author asked for (Word/print semantics).
// break-inside/page-break-inside:avoid is NOT a break; only before/after
// with page/always/left/right (or the manual-page-break class) counts.
function _nodeBreakBefore(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE || !node.style) return false;
  const v = (node.style.getPropertyValue('break-before') ||
             node.style.getPropertyValue('page-break-before') || '').trim().toLowerCase();
  return /^(page|always|left|right|recto|verso)$/.test(v);
}
function _nodeBreakAfter(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE || !node.style) return false;
  const v = (node.style.getPropertyValue('break-after') ||
             node.style.getPropertyValue('page-break-after') || '').trim().toLowerCase();
  return /^(page|always|left|right|recto|verso)$/.test(v);
}
function _isManualBreakNode(node) {
  return !!(node && node.nodeType === Node.ELEMENT_NODE && node.classList &&
    node.classList.contains('manual-page-break'));
}

function flattenContentTopLevelNodes(tempSource) {
  _mergeSplitBlocks(tempSource);
  const topLevelNodes = [];
  const inlineWrapperTags = new Set(['SPAN', 'STRONG', 'B', 'EM', 'I', 'U', 'A', 'SMALL', 'SUB', 'SUP', 'CODE']);
  const blockOnlyTags = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE', 'CODE', 'DIV',
    'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'FIGURE', 'HR']);

  const pushNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE && !node.textContent.trim()) return;
    if (_isPlainWrapperDiv(node)) {
      const childNodes = Array.from(node.childNodes).filter(child => {
        if (child.nodeType === Node.TEXT_NODE) return child.textContent.trim().length > 0;
        return child.nodeType === Node.ELEMENT_NODE;
      });
      const childEls = childNodes.filter(child => child.nodeType === Node.ELEMENT_NODE);
      const hasBlockChild = childEls.some(child => blockOnlyTags.has(child.tagName));
      if (hasBlockChild) {
        // Recurse: nested plain wrappers flatten too, styled ones survive.
        childNodes.forEach(pushNode);
        return;
      }
    }
    topLevelNodes.push(node);
  };
  Array.from(tempSource.childNodes).forEach(pushNode);

  // Honour break-before / break-after by inserting the same manual-break
  // marker the rest of the engine already respects (hard page, fill never
  // pulls across it). Skip when a marker is already adjacent so a
  // save -> reload round-trip never doubles the break into a blank page.
  const out = [];
  const marker = () => {
    const d = document.createElement('div');
    d.className = 'manual-page-break';
    return d;
  };
  topLevelNodes.forEach((node, i) => {
    if (i > 0 && _nodeBreakBefore(node) && !_isManualBreakNode(out[out.length - 1])) {
      out.push(marker());
    }
    out.push(node);
    const next = topLevelNodes[i + 1];
    if (next && _nodeBreakAfter(node) && !_isManualBreakNode(next)) {
      out.push(marker());
    }
  });
  return out;
}

let _paginateQueue = Promise.resolve();
function _enqueuePagination(fn) {
  const run = _paginateQueue.then(fn, fn);
  _paginateQueue = run.catch(() => {});
  return run;
}
function setDocumentHTMLAndPaginate(rawHtml, triggerSave = true, force = false) {
  if (!docContainer) return Promise.resolve();
  if (!force && _canSkipReload(rawHtml)) return Promise.resolve();
  _renderInFlight++;
  return _enqueuePagination(async () => {
    try { await _setDocumentHTMLAndPaginateImpl(rawHtml, triggerSave, force); }
    finally { _renderInFlight--; }
  });
}
async function _setDocumentHTMLAndPaginateImpl(rawHtml, triggerSave = true, force = false) {
  if (!docContainer) return;
  if (!force && _canSkipReload(rawHtml)) return;   // already on screen – do not load again
  const token = ++_htmlSetToken;
  try {
    await _paginateDocumentHTMLCore(rawHtml, triggerSave);
  } catch (err) {
    console.error('[setDocumentHTMLAndPaginate] pagination failed, showing plain fallback:', err);
    _renderDocumentHTMLPlainFallback(rawHtml, triggerSave);
    setTimeout(() => {
      if (token !== _htmlSetToken) return;
      // Retry through the same queue: never concurrent with another run.
      _renderInFlight++;
      _enqueuePagination(async () => {
        try {
          if (token !== _htmlSetToken) return;
          await _paginateDocumentHTMLCore(rawHtml, triggerSave);
        } catch (retryErr) {
          console.error('[setDocumentHTMLAndPaginate] retry also failed, keeping plain fallback:', retryErr);
          if (typeof displayToastNotification === 'function') {
            displayToastNotification('⚠️ পেজ সাজাতে সমস্যা হয়েছে। তোমার লেখা নিচে দেখানো হচ্ছে — অদ্ভুত লাগলে পেজটা রিফ্রেশ করো।');
          }
        } finally { _renderInFlight--; }
      });
    }, 400);
  }
}

// THEME-FLASH FIX: every page is born already wearing the active theme/text format.
function _stampActiveFormatsOnPage(page) {
  if (!page || page.nodeType !== 1) return page;
  try {
    const mono = !!(document.body && document.body.classList.contains('photocopy-mode'));
    let vis = 'default', txt = 'default';
    try { vis = (typeof getActivePDFVisualFormat === 'function' && getActivePDFVisualFormat()) || 'default'; } catch (_) {}
    try { txt = (typeof getActivePDFTextFormat === 'function' && getActivePDFTextFormat()) || 'default'; } catch (_) {}
    if (typeof PDF_VISUAL_FORMAT_IDS !== 'undefined' && !PDF_VISUAL_FORMAT_IDS.includes(vis)) vis = 'default';
    if (typeof PDF_TEXT_FORMAT_IDS !== 'undefined' && !PDF_TEXT_FORMAT_IDS.includes(txt)) txt = 'default';
    if (mono) vis = 'default';
    if (vis !== 'default') page.classList.add('pdf-format-' + vis);
    page.dataset.pdfFormatApplied = vis;
    if (txt !== 'default') page.classList.add('text-format-' + txt);
    page.dataset.pdfTextFormatApplied = txt;
  } catch (_) { /* never block page creation */ }
  return page;
}

function _renderDocumentHTMLPlainFallback(rawHtml, triggerSave) {
  if (!docContainer) return;
  docContainer.innerHTML = '';
  docContainer.style.visibility = '';
  _removeSkeleton();
  _loadState.dirty = true;
  const page = document.createElement('div');
  page.className = 'doc-page-canvas';
  _stampActiveFormatsOnPage(page);
  page.setAttribute('contenteditable', 'true');
  page.setAttribute('spellcheck', 'false');
  page.style.height = 'auto';
  page.style.minHeight = EDITOR_A4_HEIGHT + 'px';
  page.style.maxHeight = 'none';
  page.style.overflow = 'visible';
  page.addEventListener('input', handleCanvasInput);
  page.addEventListener('keydown', handlePageKeydown);
  page.addEventListener('blur', handlePageBlur);
  try {
    page.innerHTML = _safeHTML(rawHtml || '');
  } catch (_) {
    page.textContent = (rawHtml || '').replace(/<[^>]*>/g, ' ');
  }
  docContainer.appendChild(page);
  _syncExamDocumentClass(docContainer);
  _fillBlankSolePageWithCoverPlaceholder();
  updatePageFooters();
  if (triggerSave && typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
}

// ========================================================================
// SILENT PAGINATION — no overlay, no spinner, no visual of any kind.
// All bounce-prevention logic is kept so that even though the user sees
// no indicator, they also see no flash, no scroll jump, and no second
// reflow after the pages have settled.
// ========================================================================
async function _paginateDocumentHTMLCore(rawHtml, triggerSave = true) {
  if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache();
  if (!docContainer) return;
  const runId = ++_paginateRunId;
  _activeSourceHTML = rawHtml;

  // Cancel pending timers — a stray reflow mid-pagination would be visible.
  clearTimeout(paginationDebounceTimer);
  clearTimeout(_reflowTimer); _reflowTimer = null; _reflowFirstAt = 0;
  clearTimeout(_reflowFastTimer); _reflowFastTimer = null; _reflowFastFirstAt = 0;
  clearTimeout(_styleReflowTimer);
  paginationDebounceTimer = null;
  _styleReflowTimer = null;
  _dirtyPages.clear();

  // Lock the container height so the outer layout (scrollbar, other UI)
  // does not jump when innerHTML = '' collapses it. This is the #1 scroll
  // stability fix; it is invisible to the user.
  const _ctrLock = _acquireContainerLock();
  let _entered = false;
  let _revealed = false;
  const reveal = () => { if (!_revealed) { _revealed = true; _unhideDoc(); } };
  let scrollLock = null;
  let markerId = null;
  try {
    // Everything that can throw lives inside the try, so the finally below always
    // balances _enterPagination() and releases the locks.
    _enterPagination(); _entered = true;
    _hideDoc();
    document.documentElement.classList.remove('perf-cv-on');
    window.__mathLastOverflowSig = null;
    scrollLock = _beginScrollLock();
    markerId = _saveCaretOffset();
    docContainer.innerHTML = '';
    const tempSource = document.createElement('div');
    tempSource.innerHTML = _prepareHTML(rawHtml);
    if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(tempSource);
    _applyFigureLayout(tempSource);
    if (!(await _perfPreRenderMath(tempSource, runId))) return;
    if (typeof ensureKatexDelimiterFonts === 'function') {
      try { await ensureKatexDelimiterFonts(); } catch (_) { /* best effort */ }
    }
    if (runId !== _paginateRunId) return;
    await _warmFonts(tempSource);
    if (runId !== _paginateRunId) return;

    function createNewPageElement() {
      const page = document.createElement('div');
      page.className = 'doc-page-canvas';
      _stampActiveFormatsOnPage(page);
      page.setAttribute('contenteditable', 'true');
      page.setAttribute('spellcheck', 'false');
      page.addEventListener('input', handleCanvasInput);
      page.addEventListener('keydown', handlePageKeydown);
      page.addEventListener('blur', handlePageBlur);
      docContainer.appendChild(page);
      return page;
    }

    let currentPage = createNewPageElement();
    const createdPages = [currentPage];
    const topLevelNodes = flattenContentTopLevelNodes(tempSource);
    const contentFits = _makeContentFits(pageSnapshot, syncSnapshotFromPage);

    const okRun = await _paginateNodesSliced(topLevelNodes, currentPage, createdPages, contentFits,
      createNewPageElement, runId, topLevelNodes.length > PERF.BIG_DOC_NODES);
    if (!okRun) return;

    if (!(await _paginateFinishLayout(runId, scrollLock, markerId, () => true, reveal))) return;
    _markLoaded(rawHtml);

    if (triggerSave) HISTORY.saveState();
    if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER.activeId) {
      const tab = TAB_MANAGER.getActive();
      if (tab) {
        const newName = TAB_MANAGER._getTabNameFromHtml(_getLeadingCanvasHTML());
        if (newName && newName !== 'Untitled' && newName !== 'শিরোনামহীন') {
          tab.name = newName;
          TAB_MANAGER._persist();
          TAB_MANAGER.renderTabBar();
        }
      }
    }
    if (_isPdfViewVisible() && typeof generateLivePDFIframePreview === 'function') {
      generateLivePDFIframePreview();
    }
  } finally {
    // Release the min-height lock and restore overflow-anchor.
    _releaseContainerLock(_ctrLock);
    if (runId === _paginateRunId) _activeSourceHTML = null;
    _endScrollLock(scrollLock);
    // Suppress font-loadingdone re-settle for 3 s.
    _suppressFontSettleUntil = Date.now() + 3000;
    reveal();
    if (_entered) _exitPagination();
  }
}


// ========================================================================
// WORD-LIKE FLOW
// ========================================================================
const WORD_FLOW = {
  SPLIT_DESIGNED_BOXES: true,
  KEEP_HEADING_WITH_NEXT: true,
  PULL_UP: true
};
const _WF_ALWAYS_WHOLE = ['figure-pro', 'figure-frame', 'fc-wrapper', 'omr-sheet-page',
  'quiz-item', 'cq-item', 'math-final-answer', 'sol-label',
  'block-exam-page', 'block-exam-cols', 'quiz-answer-key', 'exam-header-block',
  'exam-bottom-row', 'exam-section-title'];
function _wfIsAlwaysWhole(node) {
  return !!(node && node.classList && _WF_ALWAYS_WHOLE.some(c => node.classList.contains(c)));
}
// Counter continuation: a split quiz/cq/short-q container tail must continue
// numbering, not restart at 1 (its CSS counter-reset would otherwise reset).
function _counterSpecFor(node) {
  if (!node || !node.classList) return null;
  if (node.classList.contains('quiz-container')) return { name: 'mcq-item', item: 'quiz-item' };
  if (node.classList.contains('cq-container')) return { name: 'cq-item', item: 'cq-item' };
  if (node.classList.contains('short-q-list')) return { name: 'short-q-item', item: 'short-q-item' };
  return null;
}
function _countCounterItems(root, spec) {
  if (!root || !spec || !root.querySelectorAll) return 0;
  return root.querySelectorAll(':scope > .' + spec.item).length ||
    Array.from(root.children || []).filter(c => c.classList && c.classList.contains(spec.item)).length;
}
function _applyCounterOffset(tail, headNode, placedCount) {
  const spec = _counterSpecFor(tail);
  if (!spec) return;
  const n = typeof placedCount === 'number' ? placedCount : _countCounterItems(headNode, spec);
  if (n > 0) tail.style.counterReset = spec.name + ' ' + n;
  else tail.style.removeProperty('counter-reset');
}
// Only a thead / leading contiguous all-TH rows are a repeating header.
function _leadingHeaderRows(rows) {
  const head = [];
  for (const r of rows) {
    const isHead = (r.parentElement && r.parentElement.tagName === 'THEAD') ||
      (r.children.length > 0 && Array.from(r.children).every(c => c.tagName === 'TH'));
    if (!isHead) break;
    head.push(r);
  }
  return head;
}
// Move table extras (tfoot/caption/other sections) from src to dst without loss.
// Repeated header/colgroup/caption duplicates are dropped only when dst has one.
function _moveTableExtras(src, dst) {
  if (!src || !dst || src === dst) return;
  Array.from(src.children).forEach(ch => {
    const tag = ch.tagName;
    if (tag === 'TBODY' || tag === 'THEAD') return; // rows handled by caller
    if (tag === 'CAPTION' || tag === 'COLGROUP') {
      if (!dst.querySelector(':scope > ' + tag.toLowerCase())) dst.insertBefore(ch, dst.firstChild);
      else ch.remove();
      return;
    }
    if (tag === 'TFOOT') {
      const existing = dst.querySelector(':scope > tfoot');
      if (existing && existing !== ch) { while (ch.firstChild) existing.appendChild(ch.firstChild); ch.remove(); }
      else dst.appendChild(ch);
      return;
    }
    dst.appendChild(ch); // any other child: carry, never drop
  });
}
function _wfIsHeading(n) {
  if (!n || n.nodeType !== 1) return false;
  if (/^H[1-6]$/.test(n.tagName)) return true;
  if (!/^(P|DIV|SPAN)$/.test(n.tagName)) return false;
  const txt = (n.textContent || '').replace(/[\s\u00a0]+/g, ' ').trim();
  if (!txt || txt.length > 110 || /[।.?!]$/.test(txt)) return false;
  if (n.querySelector && n.querySelector('img,table,video,iframe,.katex,.katex-eq,br')) return false;
  if (/(^|[\s_-])(sub-?topic|topic|sub-?heading|heading|section-title|sec-title|sub-?title)([\s_-]|$)/i.test(n.getAttribute('class') || '')) return true;
  // A line that is entirely bold is a hand-made title ONLY when it also looks
  // like one: short, few words, no sentence punctuation/clauses. A bold
  // sentence / bold lead-in paragraph is body text, not a heading.
  if (txt.length > 80 || txt.split(' ').length > 12 || /[।.!?;,]/.test(txt)) return false;
  const kids = Array.from(n.childNodes).filter(c => !(c.nodeType === 3 && !c.textContent.trim()));
  return kids.length === 1 && kids[0].nodeType === 1 && /^(STRONG|B)$/.test(kids[0].tagName) &&
    !kids[0].querySelector('a,img,table,.katex') &&
    (kids[0].textContent || '').replace(/[\s\u00a0]+/g, ' ').trim() === txt;
}
function _wfFooter(page) { return page.querySelector(':scope > .page-footer-number'); }
function _wfContent(page) {
  return Array.from(page.childNodes).filter(n => n.nodeType === 1
    ? !n.classList.contains('page-footer-number')
    : n.textContent.trim().length > 0);
}
function _wfFits(page) { return _pageFitsContent(page); }
function _wfCleanClass(el) { if (el && !el.getAttribute('class')) el.removeAttribute('class'); }

// ========================================================================
// FLOW ENGINE  (single, shared layout engine for every pagination path)
//   1. OVERFLOW : nothing may ever sit below the bottom margin. Whatever
//      does not fit is split (text / list items / table rows / box children,
//      recursively) and the rest flows to the next page.
//   2. HEADINGS : if a topic / sub-topic ends a page and its text does not
//      start on that page, the heading(s) travel to the next page together
//      with the text (the only place a gap is allowed).
//   3. FILL     : free space at the bottom of a page is filled from the next
//      page (content is split to the last line that fits). No other gaps.
// It works on the live DOM with the real page height, so it never needs a
// document reload.
// ========================================================================
const _flowTouched = new Set();

function _flowPlace(page, container, node) {
  if (container === page) page.insertBefore(node, _wfFooter(page) || null);
  else container.appendChild(node);
}

// Children a block can be cut between (null = block must stay whole).
function _flowSplitInfo(node) {
  if (!node || node.nodeType !== 1) return null;
  if (_wfIsAlwaysWhole(node)) return null;
  const tag = (node.tagName || '').toUpperCase();
  if (tag === 'TABLE') {
    // Refuse to split a table with unknown non-row children (would lose them).
    const unknown = Array.from(node.children).some(ch =>
      !['CAPTION','COLGROUP','THEAD','TBODY','TFOOT','TR'].includes(ch.tagName));
    if (unknown) return null;
    const rows = Array.from(node.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tr'));
    const headerRows = _leadingHeaderRows(rows);
    const body = rows.filter(r => !headerRows.includes(r));
    if (!body.length) return null;
    return { table: true, headerRows, host: () => node.querySelector(':scope > tbody:last-of-type') || node };
  }
  if (tag === 'UL' || tag === 'OL' || tag === 'LI' || tag === 'DL' || tag === 'TR' || tag === 'TD' || tag === 'TH' ||
      tag === 'DIV' || tag === 'BLOCKQUOTE' || tag === 'SECTION' || tag === 'ARTICLE' ||
      tag === 'MAIN' || tag === 'DETAILS' || tag === 'HEADER' || tag === 'FOOTER' ||
      tag === 'NAV' || tag === 'ASIDE' || tag === 'FIGURE') {
    if (tag === 'FIGURE' && node.querySelector('img,svg,canvas,video')) return null;
    if (node.classList.contains('page-footer-number') || node.classList.contains('manual-page-break')) return null;
    if (_isDesignedBoxBlock(node) && !(WORD_FLOW.SPLIT_DESIGNED_BOXES && !_wfIsAlwaysWhole(node))) return null;
    const kids = Array.from(node.childNodes).filter(c => c.nodeType === 1 || (c.nodeType === 3 && c.textContent.trim()));
    // A list with only items, or with non-LI children too: both are carried
    // (kids includes non-LI), never dropped. Single-child blocks recurse via
    // _fitSplit's first-child path, so allow >=1 here for containers.
    if (!kids.length) return null;
    if ((tag === 'UL' || tag === 'OL') && !kids.some(c => c.nodeType === 1 && c.tagName === 'LI') && kids.length < 2) return null;
    return { host: () => node };
  }
  return null;
}

function _flowKids(node, info) {
  const host = info.host();
  if (info.table) {
    const rows = Array.from(node.querySelectorAll(':scope > tbody > tr, :scope > tr'));
    return rows.filter(r => !info.headerRows.includes(r));
  }
  return Array.from(host.childNodes).filter(c => c.nodeType === 1 || (c.nodeType === 3 && c.textContent.trim()));
}

function _flowMakeTail(node, info, moved) {
  const w = node.cloneNode(false);
  w.removeAttribute('id');
  w.setAttribute('data-split-cont', '1');
  const tag = node.tagName;
  let host = w;
  if (tag === 'OL') {
    const base = parseInt(node.getAttribute('start'), 10) || 1;
    const inHead = Array.from(node.children).filter(c => c.tagName === 'LI' && !c.classList.contains('split-tail')).length;
    w.setAttribute('start', String(base + inHead));
  }
  if (tag === 'LI') {
    w.classList.add('split-tail');
    w.style.listStyle = 'none';
    w.style.counterIncrement = 'list-item 0';
  }
  _applyCounterOffset(w, node);
  if (info.table) {
    Array.from(node.children).forEach(ch => {
      if (ch.tagName === 'COLGROUP') w.appendChild(_stripIds(ch.cloneNode(true), true));
      if (ch.tagName === 'CAPTION') w.appendChild(_stripIds(ch.cloneNode(true), true)); // caption carried
    });
    if (info.headerRows.length) {
      const th = document.createElement('thead');
      th.setAttribute('data-split-repeat', '1');
      info.headerRows.forEach(r => th.appendChild(_stripIds(r.cloneNode(true), true)));
      w.appendChild(th);
    }
    host = document.createElement('tbody');
    w.appendChild(host);
    // tfoot belongs with the FINAL fragment: move it to the tail.
    const tfoot = node.querySelector(':scope > tfoot');
    if (tfoot) w.appendChild(tfoot);
  }
  moved.forEach(n => host.appendChild(n));
  return w;
}

// Put as much of `node` as fits at the end of `container`.
//   → { placed:false, tail:node }  nothing fits, node is detached and untouched
//   → { placed:true,  tail:null }  node placed whole
//   → { placed:true,  tail:Node }  head placed, `tail` still has to go on the next page
function _fitSplit(page, container, node, hasOther) {
  _flowPlace(page, container, node);
  if (_wfFits(page)) return { placed: true, tail: null };

  if (_isTextSplittableBlock(node)) {
    node.remove();
    const probe = (head) => {
      if (container === page) {
        const m = _measureCandidate(page, head);
        return { fits: m.fits, h: m.height, lh: m.lh || 0 };
      }
      _flowPlace(page, container, head);
      const fits = _wfFits(page);
      let h = 0, lh = 0;
      if (fits) {
        h = head.offsetHeight;
        const cs = getComputedStyle(head);
        lh = parseFloat(cs.lineHeight);
        if (!(lh > 0)) lh = (parseFloat(cs.fontSize) || 16) * 1.4;
      }
      head.remove();
      return { fits, h, lh };
    };
    let split = _chooseParagraphSplit(node, probe, hasOther);
    // Big-gap override: widow/orphan control must not leave a huge blank
    // at the page foot — with >180px free, a 1-line head beats the gap.
    if (!split && hasOther && _flowFreeSpace(page) > 180) {
      split = _chooseParagraphSplit(node, probe, false);
    }
    if (split) {
      if (node.tagName === 'LI') {
        split.tail.style.listStyle = 'none';
        split.tail.style.counterIncrement = 'list-item 0';
      }
      _flowPlace(page, container, split.head);
      return { placed: true, tail: split.tail };
    }
    if (!hasOther) { _flowPlace(page, container, node); return { placed: true, tail: null, forced: true }; }
    return { placed: false, tail: node };
  }

  const info = _flowSplitInfo(node);
  if (info) {
    const kids = _flowKids(node, info);
    const popped = [];
    let i = kids.length - 1;
    // Pop by estimated excess first (child heights are already laid out),
    // then verify once — instead of a full layout check per popped child.
    {
      const limit = (typeof PAGE_FIT_SPEC !== 'undefined' && PAGE_FIT_SPEC.contentBottomLimit) || 1053;
      let excess = _pageContentBottom(page) - limit;
      while (i >= 1 && excess > 0) {
        const k = kids[i];
        excess -= (k.offsetHeight || 24) + 4;
        k.parentNode.removeChild(k);
        popped.unshift(k);
        i--;
      }
    }
    while (i >= 1 && !_wfFits(page)) {
      const k = kids[i];
      k.parentNode.removeChild(k);
      popped.unshift(k);
      i--;
    }
    const host = info.host();
    if (!_wfFits(page)) {
      // even the first child is too tall for the room left → cut inside it
      const first = kids[0];
      const nextSib = first.nextSibling;
      const firstParent = first.parentNode || host;
      firstParent.removeChild(first);
      const r = _fitSplit(page, host, first, !!hasOther);
      if (!r.placed) {
        firstParent.insertBefore(first, nextSib);
        popped.forEach(p => host.appendChild(p));
        node.remove();
        return { placed: false, tail: node };
      }
      if (r.tail) popped.unshift(r.tail);
    } else if (popped.length) {
      // the first popped child may still fit partially (long paragraph / item)
      const r = _fitSplit(page, host, popped[0], true);
      if (r.placed) { popped.shift(); if (r.tail) popped.unshift(r.tail); }
    }
    if (!popped.length) return { placed: true, tail: null };
    return { placed: true, tail: _flowMakeTail(node, info, popped) };
  }

  node.remove();
  if (!hasOther) { _flowPlace(page, container, node); return { placed: true, tail: null, forced: true }; }
  return { placed: false, tail: node };
}

// Two neighbouring halves of the same block (overflow pushed in front of an
// existing continuation) are glued back together.
function _flowCoalesce(page, count) {
  let n = 0, el = _wfContent(page)[0];
  while (el && n++ <= count) {
    const nx = el.nextElementSibling;
    if (!nx || nx.tagName !== el.tagName) { el = nx; continue; }
    if (el.hasAttribute('data-split-cont') && nx.hasAttribute('data-split-cont')) {
      if (el.tagName === 'TABLE') {
        const dst = el.querySelector(':scope > tbody:last-of-type') || el;
        nx.querySelectorAll(':scope > tbody').forEach(src => { while (src.firstChild) dst.appendChild(src.firstChild); });
        _moveTableExtras(nx, el); // tfoot/caption/anything else, no loss
        nx.remove(); continue;
      }
      while (nx.firstChild) el.appendChild(nx.firstChild);
      nx.remove(); continue;
    } else if (el.classList.contains('split-tail') && nx.classList.contains('split-tail')) {
      while (nx.firstChild) el.appendChild(nx.firstChild);
      nx.remove();
      continue;
    }
    el = nx;
  }
}

// ---- 1. OVERFLOW ----
function _flowFixOverflow(page) {
  if (_wfFits(page)) return 0;
  _wrapLooseInlineRuns(page);
  const kids = _wfContent(page);
  if (!kids.length) return 0;
  const popped = [];
  let i = kids.length - 1;
  {
    const limit = (typeof PAGE_FIT_SPEC !== 'undefined' && PAGE_FIT_SPEC.contentBottomLimit) || 1053;
    let excess = _pageContentBottom(page) - limit;
    while (i >= 0 && excess > 0) {
      excess -= (kids[i].offsetHeight || 24) + 4;
      page.removeChild(kids[i]);
      popped.unshift(kids[i]);
      i--;
    }
  }
  while (i >= 0 && !_wfFits(page)) {
    page.removeChild(kids[i]);
    popped.unshift(kids[i]);
    i--;
  }
  if (!popped.length) return 0;
  const remaining = kids.length - popped.length;
  const r = _fitSplit(page, page, popped[0], remaining > 0);
  if (r.placed) { popped.shift(); if (r.tail) popped.unshift(r.tail); }
  if (!popped.length) return 1;
  let target = _nextEditorPage(page);
  // never push overflow across a manual page break: open a fresh page in front of it
  if (!target || target.dataset.hardBreak) target = createNewPageAfter(page);
  const frag = document.createDocumentFragment();
  popped.forEach(n => frag.appendChild(n));
  target.prepend(frag);
  _flowCoalesce(target, popped.length);
  _flowTouched.add(page); _flowTouched.add(target);
  return popped.length;
}

// ---- 3. FILL ----
// Free room (px) between the last block and the bottom margin; Infinity when it
// cannot be measured reliably (zoomed / oversized pages) so the caller just tries.
function _flowFreeSpace(page) {
  try {
    if ((parseFloat(page.style.zoom) || 1) !== 1 || page.dataset.oversized === 'true') return Infinity;
    const limit = (typeof PAGE_FIT_SPEC !== 'undefined' && PAGE_FIT_SPEC.contentBottomLimit) || 1053;
    return limit - _pageContentBottom(page);
  } catch (_) { return Infinity; }
}

function _flowFillContinuation(page, last, first, next) {
  const isT = first.tagName === 'TABLE';
  const dst = isT ? (last.querySelector(':scope > tbody:last-of-type') || last) : last;
  // Normalise multiple tbodys in the tail into the first so rows move in order.
  if (isT) {
    const bodies = Array.from(first.querySelectorAll(':scope > tbody'));
    bodies.slice(1).forEach(b => { while (b.firstChild) bodies[0].appendChild(b.firstChild); b.remove(); });
  }
  const src = isT ? (first.querySelector(':scope > tbody') || first) : first;
  if (!dst || !src) return 'blocked';
  let real = 0, any = false, partial = false;
  const isRealItem = (c) => !(c.nodeType === 1 && c.classList.contains('split-tail'));
  while (src.firstChild) {
    const child = src.firstChild;
    if (child.nodeType === 3 && !child.textContent.trim()) { src.removeChild(child); continue; }
    dst.appendChild(child);
    if (_wfFits(page)) { any = true; if (isRealItem(child)) real++; continue; }
    dst.removeChild(child);
    let handled = false;
    if (child.nodeType === 1) {
      const r = _fitSplit(page, dst, child, true);
      if (r.placed) {
        any = true; handled = true;
        if (isRealItem(child)) real++;
        if (r.tail) { src.insertBefore(r.tail, src.firstChild); partial = true; }
      } else {
        src.insertBefore(child, src.firstChild);
        handled = true;
      }
    } else {
      src.insertBefore(child, src.firstChild);
    }
    break;
  }
  if (first.tagName === 'OL' && real && first.hasAttribute('start')) {
    first.setAttribute('start', String((parseInt(first.getAttribute('start'), 10) || 1) + real));
  }
  const _cs = _counterSpecFor(first);
  if (_cs && real) {
    const cur = /(-?\d+)\s*$/.exec(first.style.counterReset || '');
    const off = (cur ? parseInt(cur[1], 10) : 0) + real;
    first.style.counterReset = _cs.name + ' ' + off;
  }
  if (!src.firstChild || (isT && !src.querySelector('tr'))) {
    if (isT) _moveTableExtras(first, last); // tfoot/caption survive the merge
    first.remove(); return 'moved';
  }
  return (any || partial) ? 'partial' : 'blocked';
}

function _tryImageFillFit(page, block) {
  try {
    if (!block || block.nodeType !== 1 || block.hasAttribute('data-fill-fit')) return false;
    const img = block.tagName === 'IMG' ? block
      : (block.querySelectorAll('img').length === 1 ? block.querySelector('img')
        : (block.querySelectorAll('svg').length === 1 ? block.querySelector('svg') : null));
    if (!img) return false;
    if ((block.textContent || '').replace(/[\s ]+/g, '').length > 80) return false; // caption-ish only
    const free = _flowFreeSpace(page);
    if (!isFinite(free) || free < 160) return false;
    // _fitSplit detached the block before giving up, so measuring it here
    // read height 0 and this fill never ran — the page kept its big gap.
    // Put it on the page first, measure for real, then shrink to fit.
    const footer = _wfFooter(page);
    if (!block.isConnected) page.insertBefore(block, footer || null);
    const blockH = block.offsetHeight || 0;
    const imgW = img.offsetWidth || (img.getBoundingClientRect ? img.getBoundingClientRect().width : 0) || 0;
    if (!(blockH > free && imgW > 0)) { block.remove(); return false; }
    const scale = (free - 44) / blockH; // margins + caption don't shrink
    // A large gap justifies a bigger shrink than a small one: leaving
    // 300px+ blank under the text looks broken, a smaller figure doesn't.
    if (scale < (free >= 240 ? 0.45 : 0.8)) { block.remove(); return false; }
    if (block.parentNode !== page) page.insertBefore(block, footer || null);
    const target = block.classList && (block.classList.contains('figure-pro') || block.classList.contains('figure-frame'))
      ? block : img;
    const curW = target.offsetWidth || imgW;
    target.style.setProperty('width', Math.max(80, Math.floor(curW * scale)) + 'px', 'important');
    if (target === img) img.style.setProperty('height', 'auto', 'important');
    if (img.tagName && img.tagName.toLowerCase() === 'svg') {
      img.style.setProperty('width', '100%', 'important');
      img.style.setProperty('height', 'auto', 'important');
    }
    block.setAttribute('data-fill-fit', '1');
    if (_wfFits(page)) return true;
    // Did not fit after all: caller puts it back; keep the shrink (it only
    // ever helps the next attempt) but do not shrink again.
    return false;
  } catch (_) { return false; }
}

function _flowPullFirst(page, next, nc) {
  const first = nc[0];
  const cur = _wfContent(page);
  const last = cur[cur.length - 1] || null;
  const sameTag = last && last.nodeType === 1 && first.nodeType === 1 && last.tagName === first.tagName;

  // (a) continuation of a split paragraph → re-join and re-cut at the new best point
  if (sameTag && first.classList.contains('split-tail') && last.classList.contains('split-head')) {
    // Less than a line free: the re-cut cannot move anything, but it costs a
    // binary search of layout probes. This was the typing hot spot — every
    // chunk re-cut the same full page, blew the budget and resumed forever.
    if (_flowFreeSpace(page) < 20) return 'blocked';
    const prevHeadLen = (last.textContent || '').length;
    while (first.firstChild) last.appendChild(first.firstChild);
    first.remove();
    last.normalize();
    last.classList.remove('split-head', 'split-tail');
    _wfCleanClass(last);
    last.remove();
    const r = _fitSplit(page, page, last, _wfContent(page).length > 0);
    if (!r.placed) { next.insertBefore(last, next.firstChild); return 'blocked'; }
    if (r.tail) {
      next.insertBefore(r.tail, next.firstChild);
      const placed = _wfContent(page).pop();
      // re-cut at exactly the same point → layout unchanged, not a "move"
      return (placed && (placed.textContent || '').length === prevHeadLen) ? 'blocked' : 'partial';
    }
    return 'moved';
  }

  // (b) continuation of a split list / table / box
  if (sameTag && first.hasAttribute('data-split-cont')) return _flowFillContinuation(page, last, first, next);

  // (c) heading run → pulled only together with the start of its text
  let hi = 0;
  while (hi < nc.length && _wfIsHeading(nc[hi])) hi++;
  if (hi > 0) {
    if (hi >= nc.length) return 'blocked';
    const heads = nc.slice(0, hi), body = nc[hi];
    const footer = _wfFooter(page);
    heads.forEach(h => page.insertBefore(h, footer || null));
    const restore = () => {
      for (let k = heads.length - 1; k >= 0; k--) next.insertBefore(heads[k], next.firstChild);
    };
    if (!_wfFits(page)) { restore(); return 'blocked'; }
    const r = _fitSplit(page, page, body, true);
    if (!r.placed) { next.insertBefore(body, next.firstChild); restore(); return 'blocked'; }
    if (r.tail) { next.insertBefore(r.tail, next.firstChild); return 'partial'; }
    return 'moved';
  }

  // (d) ordinary block
  const r = _fitSplit(page, page, first, cur.length > 0);
  if (!r.placed) {
    // Fill-back: a lone image/figure that misses the gap by a little is
    // scaled down once (<=20%) to sit in it instead of leaving a near-full
    // image-height blank at the page foot. Aspect is preserved (width set,
    // height auto); bigger misses keep the honest Word-like gap.
    if (_tryImageFillFit(page, first) && _wfFits(page)) return 'moved';
    next.insertBefore(first, next.firstChild); return 'blocked';
  }
  if (r.tail) { next.insertBefore(r.tail, next.firstChild); return 'partial'; }
  return 'moved';
}

function _flowFillPage(page, ctx) {
  let moves = 0, guard = 0;
  while (guard++ < 600) {
    const next = _nextEditorPage(page);
    if (!next || next.dataset.hardBreak) break;
    if (_flowFreeSpace(page) < 16) break;
    if (ctx && ctx.deadline && moves > 0 && performance.now() > ctx.deadline) {
      ctx.resumePage = page; // continue filling THIS page next chunk
      break;
    }
    const nc = _wfContent(next);
    if (!nc.length) {
      if (!_pageIsActive(next)) { next.remove(); moves++; continue; }
      break;
    }
    const r = _flowPullFirst(page, next, nc);
    if (r === 'moved') { moves++; _flowTouched.add(next); continue; }
    if (r === 'partial') { moves++; _flowTouched.add(next); }
    break;
  }
  if (moves) _flowTouched.add(page);
  return moves;
}

// ---- 2. HEADINGS ----
function _flowKeepHeadings(page, moved) {
  if (!WORD_FLOW.KEEP_HEADING_WITH_NEXT) return false;
  const c = _wfContent(page);
  let i = c.length;
  while (i > 0 && _wfIsHeading(c[i - 1])) i--;
  if (i === c.length || i === 0) return false;
  const next = _nextEditorPage(page);
  if (!next || next.dataset.hardBreak || !_wfContent(next).length) return false;
  const run = c.slice(i);
  if (run.every(h => moved.has(h))) return false;
  run.forEach(h => moved.add(h));
  const frag = document.createDocumentFragment();
  run.forEach(h => frag.appendChild(h));
  next.prepend(frag);
  _flowTouched.add(page); _flowTouched.add(next);
  return true;
}

function _flowProcessPage(page, ctx) {
  let n = _flowFixOverflow(page);
  n += _flowFillPage(page, ctx);
  if (_flowKeepHeadings(page, ctx.moved)) n++;
  return n;
}

// Whole document (after load / style change / explicit Paginate).
function _flowAll() {
  if (!docContainer) return 0;
  _syncPageMarginCSS();
  document.documentElement.classList.remove('perf-cv-on');
  _flowTouched.clear();
  const pages = Array.from(_getPages());
  _normalizePages(pages);
  const ctx = { moved: new WeakSet() };
  let total = 0, page = pages[0], guard = 0;
  while (page && guard++ < 40000) {
    if (!page.isConnected) break;
    total += _flowProcessPage(page, ctx);
    page = _nextEditorPage(page);
  }
  return total;
}

// Only the pages that were edited (typing) and whatever they ripple into.
// budgetMs (typing path): stop between pages once the budget is spent and
// leave the resume page in _flowResumePage; the caller re-queues it on the
// fast lane, so a long ripple never blocks a frame for its whole length.
let _flowResumePage = null;
let _flowResumeStart = null; // page a budget-resume must start AT (not before)
function _flowRange(dirty, budgetMs) {
  _flowTouched.clear();
  _flowResumePage = null;
  const all = _getPages();
  const set = new Set(dirty);
  const idxs = all.map((pg, i) => set.has(pg) ? i : -1).filter(i => i >= 0);
  if (!idxs.length) return 0;
  const lastDirty = all[idxs[idxs.length - 1]];
  const deadline = budgetMs ? performance.now() + budgetMs : 0;
  const ctx = { moved: new WeakSet(), deadline, resumePage: null };
  // Normal typing starts one page before the edit (its gap may fill). A
  // budget resume starts AT the resume page: restarting one page earlier
  // re-ran that page's expensive split re-cut, blew the budget again and
  // resumed the same page forever — gaps downstream never filled.
  const resumeAt = _flowResumeStart && set.has(_flowResumeStart) ? _flowResumeStart : null;
  _flowResumeStart = null;
  let page = resumeAt || all[Math.max(0, idxs[0] - 1)];
  let total = 0, passed = false, guard = 0;
  while (page && guard++ < 40000) {
    const n = _flowProcessPage(page, ctx);
    total += n;
    if (page === lastDirty || (resumeAt && all.indexOf(page) >= idxs[idxs.length - 1])) passed = true;
    const next = _nextEditorPage(page);
    if (ctx.resumePage) { _flowResumePage = ctx.resumePage; break; }
    if (passed && n === 0) break;
    if (deadline && next && performance.now() > deadline) {
      _flowResumePage = next;
      break;
    }
    page = next;
  }
  return total;
}

// A split fragment must never be just a repeated header: if one slips
// through (tfoot-only tail, fill pulling the last row out, coalesce
// leftovers), fold its extras into the next table or drop the duplicate
// header. Authored header-only tables (no split markers) are left alone.
function _removeHeaderOnlySplitTables() {
  if (!docContainer) return 0;
  let removed = 0;
  docContainer.querySelectorAll('table[data-split-cont], table').forEach(t => {
    const isSplit = t.hasAttribute('data-split-cont') ||
      !!t.querySelector(':scope > thead[data-split-repeat]');
    if (!isSplit) return;
    const bodyRows = t.querySelectorAll(':scope > tbody > tr, :scope > tr');
    const realRows = Array.from(bodyRows).filter(r =>
      !(r.parentElement && r.parentElement.tagName === 'THEAD'));
    if (realRows.length) return;
    const tfoot = t.querySelector(':scope > tfoot');
    const caption = t.querySelector(':scope > caption');
    if (tfoot || caption) {
      // Keep footer/caption with the nearest other table fragment.
      const page = t.closest('.doc-page-canvas');
      const nextPage = page && _nextEditorPage(page);
      const host = (nextPage && nextPage.querySelector('table')) ||
        (page && Array.from(page.querySelectorAll('table')).find(x => x !== t));
      if (host) {
        if (caption && !host.querySelector(':scope > caption')) host.insertBefore(caption, host.firstChild);
        if (tfoot) host.appendChild(tfoot);
      } else if (tfoot && (tfoot.textContent || '').trim()) {
        return; // nowhere to fold it: keep rather than lose content
      }
    }
    t.remove();
    removed++;
  });
  return removed;
}

function _flowUntilStable(max) {
  let total = 0;
  const limit = Math.max(1, Math.min(8, max || 6));
  for (let i = 0; i < limit; i++) {
    const m = _flowAll();
    total += m;
    normalizeAllEditorPagesToA4();
    if (!m) break;
  }
  return total;
}

// kept for call-sites written against the old API – the engine does it all in _flowAll()
function _wfPostPaginate() { /* handled by _flowAll() */ }

// ===== CHUNKED PAGINATION FOR LONG DOCUMENTS =====
const PAGINATION_CHUNK_SIZE = 60;

const UNSPLITTABLE_BLOCK_CLASSES = [
  'block-example', 'block-definition', 'block-warning', 'block-important',
  'block-note', 'block-accent', 'block-solution', 'math-final-answer',
  'figure-pro', 'figure-frame', 'fc-wrapper', 'quiz-container', 'quiz-item',
  'quiz-answer-key', 'omr-sheet-page', 'cq-item', 'cq-container',
  'block-exam-page', 'block-exam-cols', 'exam-header-block', 'exam-bottom-row'
];

function _isDesignedBoxBlock(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  const classList = node.classList;
  if (classList && UNSPLITTABLE_BLOCK_CLASSES.some(c => classList.contains(c))) return true;

  const style = node.getAttribute('style') || '';
  if (!style) return false;
  const noSpace = style.replace(/\s+/g, '');
  const hasShadow = /box-shadow\s*:\s*(?!none)/i.test(style);
  const hasRadius = /border-radius\s*:\s*(?!0(?:px)?\s*(?:;|$))/i.test(style);
  const hasBorder = /\bborder(-left|-right|-top|-bottom)?\s*:\s*(?!none|0(?:px)?\s*(?:;|$))[^;]*\d/i.test(style);
  const hasTintedBg = /background(-color)?\s*:\s*(?!transparent|none|#fff(?:fff)?;|white;)/i.test(noSpace + ';');
  return hasShadow || (hasTintedBg && (hasBorder || hasRadius));
}

function _getSplittableChildrenForOverflow(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
  if (_wfIsAlwaysWhole(node)) return null;
  const tag = (node.tagName || '').toUpperCase();
  if (tag === 'TABLE') {
    const unknown = Array.from(node.children).some(ch =>
      !['CAPTION','COLGROUP','THEAD','TBODY','TFOOT','TR'].includes(ch.tagName));
    if (unknown) return null; // refuse split rather than lose children
    const rows = Array.from(node.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tr'));
    const body = rows.filter(r => !_leadingHeaderRows(rows).includes(r));
    return body.length >= 1 ? rows : null;
  }
  if (tag === 'UL' || tag === 'OL' || tag === 'LI' || tag === 'DL' ||
      tag === 'DIV' || tag === 'BLOCKQUOTE' || tag === 'SECTION' || tag === 'ARTICLE' ||
      tag === 'MAIN' || tag === 'DETAILS' || tag === 'HEADER' || tag === 'FOOTER' ||
      tag === 'NAV' || tag === 'ASIDE' || tag === 'FIGURE') {
    if (tag === 'FIGURE' && node.querySelector('img,svg,canvas,video')) return null;
    if (node.classList.contains('page-footer-number') || node.classList.contains('manual-page-break')) return null;
    if (_isDesignedBoxBlock(node) && !(WORD_FLOW.SPLIT_DESIGNED_BOXES && !_wfIsAlwaysWhole(node))) return null;
    // ALL meaningful children (incl. non-LI children of a list) are carried.
    const children = Array.from(node.childNodes).filter(c =>
      c.nodeType === Node.ELEMENT_NODE || (c.nodeType === Node.TEXT_NODE && c.textContent.trim().length > 0));
    return children.length >= 1 ? children : null;
  }
  return null;
}

function _appendPossiblyOversizedNode(node, currentPageElement, createdPages, contentFits, createNewPageElement) {
  const renderMath = (el) => {
    if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(el);
    if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(el);
  };
  if (_wfIsAlwaysWhole(node)) {
    const clone = node.cloneNode(true);
    currentPageElement.appendChild(clone);
    renderMath(clone);
    return currentPageElement;
  }
  const splitChildren = _getSplittableChildrenForOverflow(node);
  if (!splitChildren) {
    if (_isTextSplittableBlock(node)) {
      return _splitTextBlockAcrossPages(node, currentPageElement, createdPages, contentFits, createNewPageElement, renderMath);
    }
    const clone = node.cloneNode(true);
    currentPageElement.appendChild(clone);
    renderMath(clone);
    return currentPageElement;
  }

  const isTable = (node.tagName || '').toUpperCase() === 'TABLE';
  const headerRows = isTable ? _leadingHeaderRows(splitChildren) : [];
  const bodyRows = headerRows.length ? splitChildren.filter(r => !headerRows.includes(r)) : splitChildren;
  const tfoot = isTable ? node.querySelector(':scope > tfoot') : null;

  let firstWrapper = true;
  const isOl = (node.tagName || '').toUpperCase() === 'OL';
  const olBase = isOl ? (parseInt(node.getAttribute('start'), 10) || 1) : 1;
  const counterSpec = _counterSpecFor(node);
  let placedItems = 0;
  let placedCounterItems = 0;
  function startWrapperOnCurrentPage(skipHeader) {
    const isFirst = firstWrapper;
    firstWrapper = false;
    const w = node.cloneNode(false);
    if (!isFirst) {
      w.removeAttribute('id');
      w.setAttribute('data-split-cont', '1');
      if (isOl) w.setAttribute('start', String(olBase + placedItems));
      if ((node.tagName || '').toUpperCase() === 'LI') {
        w.classList.add('split-tail');
        w.style.listStyle = 'none';
        w.style.counterIncrement = 'list-item 0';
      }
      _applyCounterOffset(w, node, placedCounterItems);
    }
    currentPageElement.appendChild(w);
    let host = w;
    if (isTable) {
      Array.from(node.children).forEach(ch => {
        if (ch.tagName === 'COLGROUP' || ch.tagName === 'CAPTION') {
          w.appendChild(_stripIds(ch.cloneNode(true), true)); // caption carried to each fragment
        }
      });
      if (headerRows.length && !skipHeader) {
        const thead = document.createElement('thead');
        if (!isFirst) thead.setAttribute('data-split-repeat', '1');
        w.appendChild(thead);
        headerRows.forEach(hr => {
          const hClone = _stripIds(hr.cloneNode(true), true);
          thead.appendChild(hClone);
          renderMath(hClone);
        });
      }
      host = document.createElement('tbody');
      w.appendChild(host);
    }
    return { w, host, isFirst, skipHeader: !!skipHeader };
  }

  let cur = startWrapperOnCurrentPage();
  let wrapperHasChild = false;

  const commitChild = (child) => {
    wrapperHasChild = true;
    if (isOl && child.nodeType === 1 && child.tagName === 'LI' && !child.classList.contains('split-tail')) placedItems++;
    if (counterSpec && child.nodeType === 1 && child.classList && child.classList.contains(counterSpec.item)) placedCounterItems++;
  };
  const placeOne = (child) => {
    const childClone = child.cloneNode(true);
    cur.host.appendChild(childClone);
    if (childClone.nodeType === 1) renderMath(childClone);
    if (!contentFits(currentPageElement)) {
      const otherContent = Array.from(currentPageElement.childNodes).some(n => n !== cur.w &&
        (n.nodeType === 1 ? !(n.classList && n.classList.contains('page-footer-number')) : n.textContent.trim().length > 0));
      if (wrapperHasChild || otherContent) {
        cur.host.removeChild(childClone);
        if (!wrapperHasChild) {
          currentPageElement.removeChild(cur.w);
          firstWrapper = cur.isFirst;
        }
        currentPageElement = createNewPageElement();
        createdPages.push(currentPageElement);
        cur = startWrapperOnCurrentPage();
        wrapperHasChild = false;
        cur.host.appendChild(childClone);
      }
    }
    commitChild(child);
  };
  // Append in chunks and check fit once per chunk: checking after every
  // table row / list item re-lays-out the whole table each time (O(n^2)).
  // A chunk that overflows is taken back and placed one by one.
  let chunkFailPage = null;
  for (let ci = 0; ci < bodyRows.length;) {
    const chunk = bodyRows.slice(ci, ci + 6);
    if (chunk.length > 1 && chunkFailPage !== currentPageElement) {
      const clones = chunk.map(child => {
        const c = child.cloneNode(true);
        cur.host.appendChild(c);
        if (c.nodeType === 1) renderMath(c);
        return c;
      });
      if (contentFits(currentPageElement)) {
        chunk.forEach(commitChild);
        ci += chunk.length;
        continue;
      }
      clones.forEach(c => c.remove());
      chunkFailPage = currentPageElement; // one-by-one until the page turns
    }
    placeOne(bodyRows[ci]);
    ci++;
  }
  if (tfoot) {
    // tfoot stays with the final fragment only.
    const tfClone = tfoot.cloneNode(true);
    cur.w.appendChild(tfClone);
    renderMath(tfClone);
    if (!contentFits(currentPageElement) && wrapperHasChild) {
      cur.w.removeChild(tfClone);
      currentPageElement = createNewPageElement();
      createdPages.push(currentPageElement);
      cur = startWrapperOnCurrentPage(true); // tfoot alone: no header repeat
      cur.w.appendChild(tfClone);
    }
  }

  return currentPageElement;
}

// ===== TEXT-LEVEL PAGE BREAKING =====
const _TEXT_SPLIT_MIN_CHARS = 30;
const _BLOCK_CHILD_TAGS = new Set(['P', 'DIV', 'UL', 'OL', 'LI', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'PRE', 'BLOCKQUOTE', 'FIGURE', 'SECTION', 'ARTICLE', 'HR', 'SVG', 'CANVAS', 'DL', 'FORM']);

function _isTextSplittableBlock(node) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  const tag = (node.tagName || '').toUpperCase();
  if (tag !== 'P' && tag !== 'DIV' && tag !== 'BLOCKQUOTE' && tag !== 'LI' && tag !== 'PRE' && tag !== 'TD' && tag !== 'TH') return false;
  if (_wfIsAlwaysWhole(node)) return false;
  if (node.classList.contains('eq-line')) return false;
  if (node.classList.contains('manual-page-break') || node.classList.contains('page-footer-number')) return false;
  if ((tag === 'DIV' || tag === 'BLOCKQUOTE') && _isDesignedBoxBlock(node)) return false;
  for (const ch of node.children) {
    if (_BLOCK_CHILD_TAGS.has((ch.tagName || '').toUpperCase())) return false;
  }
  return (node.textContent || '').trim().length >= _TEXT_SPLIT_MIN_CHARS;
}

function _canSplitBlock(node) {
  return !!_getSplittableChildrenForOverflow(node) || _isTextSplittableBlock(node);
}

function _textBreakPoints(node) {
  const pts = [];
  let chars = 0;
  const skipSel = '.katex, .katex-eq, svg, script, style, [contenteditable="false"]';
  const safeCharBreak = (v, off) => {
    if (off <= 0 || off >= v.length) return false;
    const prev = v.charCodeAt(off - 1), next = v.charCodeAt(off);
    if (prev >= 0xD800 && prev <= 0xDBFF) return false; // surrogate pair
    if (prev === 0x200D || next === 0x200D) return false; // ZWJ sequence
    // don't split before a combining mark / vowel sign (Bangla matra etc.)
    try { if (/\p{M}/u.test(v[off])) return false; } catch (_) {}
    return true;
  };
  const walk = (parent) => {
    Array.from(parent.childNodes).forEach(child => {
      if (child.nodeType === 3) {
        const v = child.nodeValue;
        // Break after spaces/tabs/newlines...; a <pre> splits between LINES only.
        const re = node.tagName === 'PRE' ? /\r?\n/g : /[ \t\r\n\u00a0\u200b]+|।|\.(?=\s|$)|[!?](?=\s|$)/g;
        let m;
        while ((m = re.exec(v))) {
          const off = m.index + m[0].length;
          if (off > 0 && off <= v.length) pts.push({ n: child, off, chars: chars + off });
        }
        chars += v.length;
        return;
      }
      if (child.nodeType !== 1) return;
      if (child.tagName === 'BR') {
        pts.push({ n: parent, off: Array.from(parent.childNodes).indexOf(child) + 1, chars });
        return;
      }
      if (child.matches && child.matches(skipSel)) { chars += (child.textContent || '').length; return; }
      walk(child);
    });
  };
  walk(node);
  let out = pts.filter(pt => pt.chars > 0 && pt.chars < chars);
  out.sort((a, b) => a.chars - b.chars);
  // Character fallback for an over-long word / unspaced run: add safe char
  // breakpoints inside any segment longer than ~100 chars (or if none exist).
  const bounds = [0, ...out.map(pt => pt.chars), chars];
  let needChar = out.length === 0 && chars >= _TEXT_SPLIT_MIN_CHARS;
  for (let i = 1; i < bounds.length; i++) if (bounds[i] - bounds[i - 1] > 100) needChar = true;
  if (needChar) {
    // Re-walk text nodes adding char points inside long segments.
    const longSegs = [];
    for (let i = 1; i < bounds.length; i++) {
      if (bounds[i] - bounds[i - 1] > 100 || out.length === 0) longSegs.push([bounds[i - 1], bounds[i]]);
    }
    let base = 0;
    const walk2 = (parent) => {
      Array.from(parent.childNodes).forEach(child => {
        if (child.nodeType === 3) {
          const v = child.nodeValue;
          for (let off = 1; off < v.length; off++) {
            const at = base + off;
            if (longSegs.some(([a, b]) => at > a && at < b) && safeCharBreak(v, off)) {
              out.push({ n: child, off, chars: at });
            }
          }
          base += v.length;
          return;
        }
        if (child.nodeType !== 1 || child.tagName === 'BR') return;
        if (child.matches && child.matches(skipSel)) { base += (child.textContent || '').length; return; }
        walk2(child);
      });
    };
    walk2(node);
    out.sort((a, b) => a.chars - b.chars);
    out = out.filter((pt, i) => i === 0 || pt.chars !== out[i - 1].chars);
  }
  return { pts: out, total: chars };
}

function _splitTextBlockAt(node, pt, headOnly) {
  const r1 = document.createRange();
  r1.setStart(node, 0);
  r1.setEnd(pt.n, pt.off);
  const head = node.cloneNode(false);
  head.appendChild(r1.cloneContents());
  head.classList.add('split-head');
  if (headOnly) return { head };
  const r2 = document.createRange();
  r2.setStart(pt.n, pt.off);
  r2.setEnd(node, node.childNodes.length);
  const tail = node.cloneNode(false);
  tail.appendChild(r2.cloneContents());
  tail.removeAttribute('id');
  _stripIds(tail, false); // inline ids must not duplicate head/original
  tail.classList.add('split-tail');
  return { head, tail };
}

function _chooseParagraphSplit(node, probe, hasOtherContent) {
  const { pts, total } = _textBreakPoints(node);
  if (!pts.length) return null;
  let lo = 0, hi = pts.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (probe(_splitTextBlockAt(node, pts[mid], true).head).fits) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (best < 0) return null;
  let idx = best;
  const info = probe(_splitTextBlockAt(node, pts[best], true).head);
  if (info.fits && info.h > 0 && info.lh > 0) {
    const headLines = Math.max(1, Math.round(info.h / info.lh));
    const cpl = Math.max(1, pts[best].chars / headLines);
    const tailLinesAt = (i) => Math.ceil((total - pts[i].chars) / cpl - 0.05);
    const headLinesAt = (i) => Math.max(1, Math.round(pts[i].chars / cpl));
    // Widow/orphan control (native): at least 2 lines on each side where
    // feasible. One line stranded at the page foot -> keep paragraph together
    // (move whole to next page) when other content precedes it.
    if (hasOtherContent && headLines < 2) return null;
    // Widow: back off until the tail is at least ~2 lines, keeping head >= 2.
    while (idx > 0 && tailLinesAt(idx) < 2 && headLinesAt(idx) > 2) idx--;
    if (hasOtherContent && (headLinesAt(idx) < 2 || tailLinesAt(idx) < 2)) {
      // Short paragraph that cannot split 2/2: keep it together. A long
      // paragraph whose tail is 1 line after backing off as far as possible
      // still splits (head is many lines) rather than leaving a huge gap.
      const totalLines = Math.ceil(total / cpl - 0.05);
      if (totalLines <= 5 || headLinesAt(idx) < 2) return null;
    }
  } else if (hasOtherContent && pts[idx].chars < 20) {
    return null; // never strand a lone word at the foot of a page
  }
  if (hasOtherContent && pts[idx].chars < 20) return null;
  return _splitTextBlockAt(node, pts[idx], false);
}

function _splitTextBlockAcrossPages(node, page, createdPages, contentFits, createNewPage, renderMath) {
  const hasOther = (p) => Array.from(p.childNodes).some(n => n.nodeType === 1
    ? !(n.classList && n.classList.contains('page-footer-number')) : n.textContent.trim().length > 0);
  let rest = node;
  let guard = 0;
  while (rest && guard++ < 500) {
    const probe = (head) => {
      const m = _measureCandidate(page, head);
      return { fits: m.fits, h: m.height, lh: m.lh || 0 };
    };
    if (probe(rest.cloneNode(true)).fits) {
      const c = rest.cloneNode(true);
      page.appendChild(c);
      renderMath(c);
      return page;
    }
    let split = _chooseParagraphSplit(rest, probe, hasOther(page));
    if (!split && hasOther(page) && _flowFreeSpace(page) > 180) {
      split = _chooseParagraphSplit(rest, probe, false);
    }
    if (!split) {
      if (hasOther(page)) { page = createNewPage(); createdPages.push(page); continue; }
      const c = rest.cloneNode(true);
      page.appendChild(c);
      renderMath(c);
      return page;
    }
    page.appendChild(split.head);
    renderMath(split.head);
    page = createNewPage();
    createdPages.push(page);
    rest = split.tail;
  }
  return page;
}

function _splitFirstOverflowParagraph(page, overflow) {
  const first = overflow[0];
  if (!_isTextSplittableBlock(first)) return;
  const footer = page.querySelector(':scope > .page-footer-number');
  const hasOther = Array.from(page.childNodes).some(n => n !== footer &&
    (n.nodeType === 1 || n.textContent.trim().length > 0));
  const probe = (head) => {
    const m = _measureCandidate(page, head);
    return { fits: m.fits, h: m.height, lh: m.lh || 0 };
  };
  const split = _chooseParagraphSplit(first, probe, hasOther);
  if (!split) return;
  page.insertBefore(split.head, footer || null);
  overflow[0] = split.tail;
}

function _mergeSplitBlocks(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const mergeHeads = () => {
    const gone = new Set();
    Array.from(root.querySelectorAll('.split-head')).forEach(el => {
      if (gone.has(el)) return;
      let next;
      while ((next = el.nextElementSibling) && next.classList.contains('split-tail') && next.tagName === el.tagName) {
        while (next.firstChild) el.appendChild(next.firstChild);
        gone.add(next);
        next.remove();
      }
      el.classList.remove('split-head', 'split-tail');
      if (!el.getAttribute('class')) el.removeAttribute('class');
    });
  };
  mergeHeads();
  // Merge continuations into their head, moving ALL sections/children.
  // If there is no matching head, bail: keep the element (and its marker)
  // intact rather than dropping anything.
  let guard = 0;
  let conts = Array.from(root.querySelectorAll('[data-split-cont]'));
  while (conts.length && guard++ < 1000) {
    let progressed = false;
    for (const el of conts) {
      if (!el.isConnected && el.parentNode !== root && !root.contains(el)) continue;
      const prev = el.previousElementSibling;
      if (!prev || prev.tagName !== el.tagName) continue; // bail, keep as-is
      if (el.tagName === 'TABLE') {
        let dst = prev.querySelector(':scope > tbody:last-of-type');
        if (!dst) { dst = document.createElement('tbody'); prev.appendChild(dst); }
        el.querySelectorAll(':scope > tbody').forEach(src => {
          while (src.firstChild) dst.appendChild(src.firstChild);
        });
        // Repeated thead in the tail is a duplicate of the head header: drop
        // only the repeat; a non-repeat thead's rows are carried into tbody.
        el.querySelectorAll(':scope > thead').forEach(th => {
          if (th.hasAttribute('data-split-repeat')) th.remove();
          else { while (th.firstChild) dst.appendChild(th.firstChild); th.remove(); }
        });
        _moveTableExtras(el, prev); // caption/colgroup/tfoot/anything else
      } else {
        while (el.firstChild) prev.appendChild(el.firstChild);
      }
      el.remove();
      progressed = true;
    }
    if (!progressed) break;
    conts = Array.from(root.querySelectorAll('[data-split-cont]'));
  }
  mergeHeads();
  Array.from(root.querySelectorAll('[data-split-repeat]')).forEach(el => el.removeAttribute('data-split-repeat'));
  Array.from(root.querySelectorAll('.split-tail')).forEach(el => {
    el.classList.remove('split-tail');
    el.style.removeProperty('list-style');
    el.style.removeProperty('counter-increment');
    if (!el.getAttribute('style')) el.removeAttribute('style');
    if (!el.getAttribute('class')) el.removeAttribute('class');
  });
}

function _processPaginationNode(node, currentPageElement, createdPages, contentFits, createNewPageElement) {
  if (node.nodeType === Node.TEXT_NODE && !node.textContent.trim()) {
    return { currentPageElement, createdPages, handled: true };
  }

  if (node.nodeType === Node.ELEMENT_NODE && node.classList && node.classList.contains('manual-page-break')) {
    const pageEmpty = !Array.from(currentPageElement.childNodes).some(n =>
      n.nodeType === 1 ? !n.classList.contains('page-footer-number') : n.textContent.trim().length > 0);
    if (!pageEmpty) {
      currentPageElement = createNewPageElement();
      currentPageElement.dataset.hardBreak = '1';
      createdPages.push(currentPageElement);
    } else if (createdPages.length > 1 || currentPageElement.dataset.hardBreak) {
      // Consecutive breaks: the empty hard page becomes an intentional blank
      // (spacer) page, then a fresh hard page starts.
      if (!currentPageElement.querySelector('.blank-page-spacer')) {
        const sp = document.createElement('p');
        sp.className = 'blank-page-spacer';
        sp.innerHTML = '&nbsp;';
        currentPageElement.appendChild(sp);
      }
      currentPageElement = createNewPageElement();
      currentPageElement.dataset.hardBreak = '1';
      createdPages.push(currentPageElement);
    }
    // A single leading break on the first empty page is ignored.
    return { currentPageElement, createdPages, handled: true };
  }

  const hasContent = Array.from(currentPageElement.childNodes).some(n => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent.trim().length > 0;
    if (n.nodeType === Node.ELEMENT_NODE) {
      if (n.classList && n.classList.contains('page-footer-number')) return false;
      return true;
    }
    return false;
  });

  if (hasContent && !contentFits(currentPageElement, node)) {
    if (_wfIsAlwaysWhole(node)) {
      currentPageElement = createNewPageElement();
      createdPages.push(currentPageElement);
      const clone = node.cloneNode(true);
      currentPageElement.appendChild(clone);
      if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(clone);
      if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(clone);
      return { currentPageElement, createdPages, handled: true };
    }
    const splitChildren = _getSplittableChildrenForOverflow(node);
    if (splitChildren) {
      currentPageElement = _appendPossiblyOversizedNode(node, currentPageElement, createdPages, contentFits, createNewPageElement);
      return { currentPageElement, createdPages, handled: true };
    }
    if (_isTextSplittableBlock(node)) {
      const _renderMathNow = (el) => {
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(el);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(el);
      };
      currentPageElement = _splitTextBlockAcrossPages(node, currentPageElement, createdPages, contentFits, createNewPageElement, _renderMathNow);
      return { currentPageElement, createdPages, handled: true };
    }
    currentPageElement = createNewPageElement();
    createdPages.push(currentPageElement);
  }

  if (!contentFits(currentPageElement, node)) {
    currentPageElement = _appendPossiblyOversizedNode(node, currentPageElement, createdPages, contentFits, createNewPageElement);
    return { currentPageElement, createdPages, handled: true };
  }

  const clone = node.cloneNode(true);
  currentPageElement.appendChild(clone);
  if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(clone);
  if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(clone);
  return { currentPageElement, createdPages, handled: true };
}


// ========================================================================
// CHUNKED / ASYNC PAGINATION (silent — no overlay, no spinner)
// ========================================================================
function paginateDocumentCanvasAsync(rawHtml, triggerSave = true, force = false) {
  if (!docContainer) return Promise.resolve();
  if (!force && _canSkipReload(rawHtml)) return Promise.resolve();
  _renderInFlight++;
  return _enqueuePagination(async () => {
    try { await _paginateDocumentCanvasAsyncImpl(rawHtml, triggerSave, force); }
    finally { _renderInFlight--; }
  });
}
async function _paginateDocumentCanvasAsyncImpl(rawHtml, triggerSave = true, force = false) {
  if (!docContainer) return;
  if (!force && _canSkipReload(rawHtml)) return;   // already on screen – do not load again
  const token = ++_htmlSetToken;
  try {
    try {
      await _paginateDocumentCanvasAsyncCore(rawHtml, triggerSave);
    } catch (err) {
      console.error('[paginateDocumentCanvasAsync] pagination failed, showing plain fallback:', err);
      _renderDocumentHTMLPlainFallback(rawHtml, triggerSave);
      await new Promise(resolve => setTimeout(resolve, 400));
      if (token !== _htmlSetToken) return;
      try {
        await _paginateDocumentCanvasAsyncCore(rawHtml, triggerSave);
      } catch (retryErr) {
        console.error('[paginateDocumentCanvasAsync] retry also failed, keeping plain fallback:', retryErr);
        if (typeof displayToastNotification === 'function') {
          displayToastNotification('⚠️ পেজ সাজাতে সমস্যা হয়েছে। তোমার লেখা নিচে দেখানো হচ্ছে — অদ্ভুত লাগলে পেজটা রিফ্রেশ করো।');
        }
      }
    }
  } catch (_) { /* core already reported */ }
}

async function _paginateDocumentCanvasAsyncCore(rawHtml, triggerSave = true) {
  const scratch = { els: [] };
  try { return await _paginateDocumentCanvasAsyncCoreImpl(rawHtml, triggerSave, scratch); }
  finally { scratch.els.forEach(el => { try { el.remove(); } catch (_) {} }); }
}

// ========================================================================
// SILENT PAGINATION — chunked path. No overlay, no spinner, no visual.
// All bounce-prevention logic kept so the user sees no flash, no scroll
// jump, and no second reflow after the pages have settled.
// ========================================================================
async function _paginateDocumentCanvasAsyncCoreImpl(rawHtml, triggerSave, scratch) {
  if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache();
  if (!docContainer) return;
  const runId = ++_paginateRunId;
  _activeSourceHTML = rawHtml;

  // Cancel pending timers — a stray reflow mid-pagination would be visible.
  clearTimeout(paginationDebounceTimer);
  clearTimeout(_reflowTimer); _reflowTimer = null; _reflowFirstAt = 0;
  clearTimeout(_reflowFastTimer); _reflowFastTimer = null; _reflowFastFirstAt = 0;
  clearTimeout(_styleReflowTimer);
  paginationDebounceTimer = null;
  _styleReflowTimer = null;
  _dirtyPages.clear();

  // Lock the container height so the outer layout doesn't jump during
  // innerHTML = '' — this is the #1 scroll stability fix. Invisible.
  const _ctrLock = _acquireContainerLock();
  let _entered = false;
  let _revealed = false;
  const reveal = () => { if (!_revealed) { _revealed = true; _unhideDoc(); } };
  let scrollLock = null;
  let markerId = null;
  try {
    // Everything that can throw lives inside the try, so the finally below always
    // balances _enterPagination() and releases the locks.
    _enterPagination(); _entered = true;
    _hideDoc();
    document.documentElement.classList.remove('perf-cv-on');
    window.__mathLastOverflowSig = null;
    scrollLock = _beginScrollLock();
    markerId = _saveCaretOffset();
    docContainer.innerHTML = '';
    const tempSource = document.createElement('div');
    tempSource.innerHTML = _prepareHTML(rawHtml);
    if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(tempSource);
    _applyFigureLayout(tempSource);
    if (!(await _perfPreRenderMath(tempSource, runId))) return;
    if (typeof ensureKatexDelimiterFonts === 'function') {
      try { await ensureKatexDelimiterFonts(); } catch (_) { /* best effort */ }
    }
    if (runId !== _paginateRunId) return;
    await _warmFonts(tempSource);
    if (runId !== _paginateRunId) return;

    function createNewPageElement() {
      const page = document.createElement('div');
      page.className = 'doc-page-canvas';
      _stampActiveFormatsOnPage(page);
      page.setAttribute('contenteditable', 'true');
      page.setAttribute('spellcheck', 'false');
      page.addEventListener('input', handleCanvasInput);
      page.addEventListener('keydown', handlePageKeydown);
      page.addEventListener('blur', handlePageBlur);
      docContainer.appendChild(page);
      return page;
    }

    let currentPage = createNewPageElement();
    const createdPages = [currentPage];
    const topLevelNodes = flattenContentTopLevelNodes(tempSource);

    const pageSnapshot = document.createElement('div');
    pageSnapshot.className = 'doc-page-canvas pdf-export-measure-page';
    pageSnapshot.style.cssText = measurePage.style.cssText;
    document.body.appendChild(pageSnapshot);
    scratch.els.push(pageSnapshot);

    function syncSnapshotFromPage(pageEl) {
      _mirrorPageFormatClasses(pageSnapshot, pageEl);
      pageSnapshot.innerHTML = '';
      const fragment = document.createDocumentFragment();
      Array.from(pageEl.childNodes).forEach(child => {
        if (!(child.classList && child.classList.contains('page-footer-number'))) {
          fragment.appendChild(child.cloneNode(true));
        }
      });
      pageSnapshot.appendChild(fragment);
    }

    const contentFits = _makeContentFits(pageSnapshot, syncSnapshotFromPage);
    const useChunking = topLevelNodes.length > PERF.BIG_DOC_NODES;

    let userScrolledDuringPagination = false;
    const _markUserScrollIntent = () => { userScrolledDuringPagination = true; };
    docContainer.addEventListener('wheel', _markUserScrollIntent, { passive: true });
    docContainer.addEventListener('touchmove', _markUserScrollIntent, { passive: true });
    docContainer.addEventListener('keydown', _markUserScrollIntent, { passive: true });

    const okRun = await _paginateNodesSliced(topLevelNodes, currentPage, createdPages, contentFits,
      createNewPageElement, runId, useChunking);
    if (!okRun) {
      docContainer.removeEventListener('wheel', _markUserScrollIntent);
      docContainer.removeEventListener('touchmove', _markUserScrollIntent);
      docContainer.removeEventListener('keydown', _markUserScrollIntent);
      return;
    }

    docContainer.removeEventListener('wheel', _markUserScrollIntent);
    docContainer.removeEventListener('touchmove', _markUserScrollIntent);
    docContainer.removeEventListener('keydown', _markUserScrollIntent);

    if (!(await _paginateFinishLayout(runId, scrollLock, markerId, () => !userScrolledDuringPagination, reveal))) return;
    _markLoaded(rawHtml);

    if (triggerSave) HISTORY.saveState();
    if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER.activeId) {
      const tab = TAB_MANAGER.getActive();
      if (tab) {
        const newName = TAB_MANAGER._getTabNameFromHtml(_getLeadingCanvasHTML());
        if (newName && newName !== 'Untitled' && newName !== 'শিরোনামহীন') {
          tab.name = newName;
          TAB_MANAGER._persist();
          TAB_MANAGER.renderTabBar();
        }
      }
    }
    if (_isPdfViewVisible() && typeof generateLivePDFIframePreview === 'function') {
      generateLivePDFIframePreview();
    }
  } finally {
    _releaseContainerLock(_ctrLock);
    if (runId === _paginateRunId) _activeSourceHTML = null;
    _endScrollLock(scrollLock);
    _suppressFontSettleUntil = Date.now() + 3000;
    reveal();
    if (_entered) _exitPagination();
  }
}

// ===== PAGE EVENT HANDLERS =====

function _pgRectOfRange(range) {
  if (!range) return null;
  const list = range.getClientRects();
  if (list && list.length) return list[0];
  const r = range.getBoundingClientRect();
  if (r && (r.height || r.width)) return r;
  const el = range.startContainer && range.startContainer.nodeType === 1
    ? range.startContainer : (range.startContainer && range.startContainer.parentElement);
  return el ? el.getBoundingClientRect() : null;
}

function _pgCaretFromPoint(x, y) {
  try {
    if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(x, y);
      if (!p) return null;
      const r = document.createRange();
      r.setStart(p.offsetNode, p.offset);
      r.collapse(true);
      return r;
    }
  } catch (_) { /* fall through */ }
  return null;
}

function _pgContentChildren(page) {
  return Array.from(page.children).filter(c => !c.classList.contains('page-footer-number'));
}
function _pgBlockOf(page, node) {
  let el = node && node.nodeType === 1 ? node : (node && node.parentElement);
  while (el && el.parentElement !== page) el = el.parentElement;
  return el && el.parentElement === page ? el : null;
}
// Is the caret on the first (dir<0) / last (dir>0) visual line of the page?
// Rects only — selection.modify() moved the real selection as a side effect.
function _pgOnEdgeLine(page, range, dir) {
  try {
    if (!page || !range) return false;
    const kids = _pgContentChildren(page);
    if (!kids.length) return true;
    const block = _pgBlockOf(page, range.startContainer);
    const edgeBlock = dir < 0 ? kids[0] : kids[kids.length - 1];
    if (block && block !== edgeBlock) return false;
    const caret = _pgRectOfRange(range);
    if (!caret) return false;
    const blockRange = document.createRange();
    blockRange.selectNodeContents(edgeBlock);
    const rects = blockRange.getClientRects();
    if (!rects || !rects.length) return true;
    const edgeRect = dir < 0 ? rects[0] : rects[rects.length - 1];
    const h = Math.max(caret.height || 0, edgeRect.height || 0, 8);
    return Math.abs(caret.top - edgeRect.top) < h * 0.6;
  } catch (_) { return false; }
}
function _pgCaretAtPageStart(page, range) {
  try {
    const pre = document.createRange();
    pre.selectNodeContents(page);
    pre.setEnd(range.startContainer, range.startOffset);
    if (pre.toString().replace(/[\s\u200b\u00a0]/g, '') !== '') return false;
    const frag = pre.cloneContents();
    return !(frag.querySelector &&
      frag.querySelector('img,svg,canvas,hr,video,iframe,.katex,.katex-eq'));
  } catch (_) { return false; }
}
function _pgRangeAt(page, where, x) {
  const footer = page.querySelector(':scope > .page-footer-number');
  const base = document.createRange();
  base.selectNodeContents(page);
  if (where === 'start') base.collapse(true);
  else if (footer) { base.setStartBefore(footer); base.setEndBefore(footer); }
  else base.collapse(false);
  if (typeof x === 'number' && isFinite(x)) {
    const content = _pgContentChildren(page);
    const el = where === 'start' ? content[0] : content[content.length - 1];
    if (el) {
      const rr = el.getBoundingClientRect();
      const y = where === 'start' ? rr.top + 6 : rr.bottom - 6;
      const hit = _pgCaretFromPoint(x, y);
      if (hit && page.contains(hit.startContainer) &&
          !(footer && footer.contains(hit.startContainer))) return hit;
    }
  }
  return base;
}
// Extend the existing selection anchor to a point on another page.
function _pgExtendTo(page, where, x) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || typeof sel.extend !== 'function') return false;
  const target = _pgRangeAt(page, where, x);
  try { page.focus({ preventScroll: true }); } catch (_) { page.focus(); }
  try {
    sel.extend(target.startContainer, target.startOffset);
    ensureCaretVisible();
    return true;
  } catch (_) { return false; }
}
function _pgSelectAllDocument() {
  const pages = _getPages();
  if (!pages.length) return false;
  const first = pages[0], last = pages[pages.length - 1];
  const range = document.createRange();
  range.selectNodeContents(first);
  const footer = last.querySelector(':scope > .page-footer-number');
  if (footer) range.setEndBefore(footer);
  else range.setEnd(last, last.childNodes.length);
  try { first.focus({ preventScroll: true }); } catch (_) { first.focus(); }
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  return true;
}

function _pgCaretAtPageEnd(page, range) {
  try {
    const footer = page.querySelector(':scope > .page-footer-number');
    const post = document.createRange();
    post.selectNodeContents(page);
    post.setStart(range.endContainer, range.endOffset);
    if (footer) post.setEndBefore(footer);
    if (post.toString().replace(/[\s\u200b\u00a0]/g, '') !== '') return false;
    return !post.cloneContents().querySelector('img,svg,canvas,hr,video,iframe,.katex,.katex-eq');
  } catch (_) { return false; }
}

function _pgPlaceCaret(page, where, x) {
  if (!page) return null;
  try { page.focus({ preventScroll: true }); } catch (_) { page.focus(); }
  const target = _pgRangeAt(page, where, x);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(target);
  ensureCaretVisible();
  return target;
}

// ---- Page-boundary merge (Word-like) ----
// execCommand('delete') silently does nothing when focus/selection is not
// inside a focused editable (it happened after _pgPlaceCaret moved the
// caret to the previous page), so boundary Backspace/Delete edit the DOM
// directly: merge the two edge blocks when they are plain text blocks,
// otherwise delete the neighbouring character. Reflow then pulls content
// up into any gap on the previous page.
function _pgEdgeTextNode(page, dir) {
  const footer = page.querySelector(':scope > .page-footer-number');
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (footer && footer.contains(n)) return NodeFilter.FILTER_REJECT;
      return n.nodeValue && n.nodeValue.replace(/[\s\u200b\u00a0]/g, '')
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  let last = null, n;
  while ((n = walker.nextNode())) { last = n; if (dir > 0) break; }
  return dir > 0 ? last : last;
}
function _pgGraphemeLen(str, fromEnd) {
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const segs = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(str));
      if (segs.length) return (fromEnd ? segs[segs.length - 1] : segs[0]).segment.length;
    }
  } catch (_) {}
  return 1;
}
function _pgSetCaret(node, offset) {
  const page = node && (node.nodeType === 1 ? node : node.parentElement);
  const pg = page && page.closest ? page.closest('.doc-page-canvas') : null;
  if (pg) { try { pg.focus({ preventScroll: true }); } catch (_) { try { pg.focus(); } catch (_) {} } }
  const r = document.createRange();
  r.setStart(node, Math.max(0, Math.min(offset, node.nodeType === 3 ? node.nodeValue.length : node.childNodes.length)));
  r.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  ensureCaretVisible();
}
function _pgMergeEdgeBlocks(prevPage, page) {
  const prevKids = _pgContentChildren(prevPage);
  const curKids = _pgContentChildren(page);
  const last = prevKids[prevKids.length - 1];
  const first = curKids[0];
  if (!last || !first) return false;
  const plain = el => /^(P|DIV|LI|H[1-6]|BLOCKQUOTE)$/.test(el.tagName) &&
    !el.querySelector('img,table,video,iframe,svg,.katex,.katex-eq') &&
    !(typeof _isDesignedBoxBlock === 'function' && _isDesignedBoxBlock(el));
  if (!plain(last) || !plain(first)) return false;
  if (last.tagName !== first.tagName && !(last.tagName === 'P' && first.tagName === 'DIV') &&
      !(last.tagName === 'DIV' && first.tagName === 'P')) return false;
  const junctionText = _pgEdgeTextNode(prevPage, -1);
  const junctionOff = junctionText ? junctionText.nodeValue.length : 0;
  const needSpace = junctionText && !/\s$/.test(junctionText.nodeValue) &&
    first.textContent && !/^\s/.test(first.textContent);
  if (needSpace) last.appendChild(document.createTextNode(' '));
  while (first.firstChild) last.appendChild(first.firstChild);
  first.remove();
  last.classList.remove('split-head', 'split-tail');
  if (junctionText && junctionText.isConnected) _pgSetCaret(junctionText, junctionOff);
  else _pgPlaceCaret(prevPage, 'end');
  return true;
}
function _pgDeleteNeighbourChar(page, dir) {
  const tn = _pgEdgeTextNode(page, dir);
  if (!tn) return false;
  if (dir < 0) {
    const len = _pgGraphemeLen(tn.nodeValue, true);
    tn.nodeValue = tn.nodeValue.slice(0, Math.max(0, tn.nodeValue.length - len));
    _pgSetCaret(tn, tn.nodeValue.length);
  } else {
    const len = _pgGraphemeLen(tn.nodeValue, false);
    tn.nodeValue = tn.nodeValue.slice(len);
    _pgSetCaret(tn, 0);
  }
  return true;
}

function handlePageKeydown(e) {
  if (!docContainer || e.isComposing) return;
  const key = e.key;
  // Cheap early return: ordinary typing never touches selection/pages.
  const interesting = key === 'Backspace' || key === 'Delete' ||
    key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight' ||
    ((e.ctrlKey || e.metaKey) && (key === 'a' || key === 'A'));
  if (!interesting) return;
  const page = e.currentTarget;
  const selection = window.getSelection();
  if (!selection.rangeCount) return;
  const pages = _getPages();
  const pageIndex = pages.indexOf(page);
  if (pageIndex < 0) return;
  const range = selection.getRangeAt(0);
  if (!page.contains(range.startContainer)) return;

  // Ctrl/Cmd+A selects the whole document, across every page.
  if ((e.ctrlKey || e.metaKey) && (key === 'a' || key === 'A')) {
    e.preventDefault();
    _pgSelectAllDocument();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  // Shift+Arrow extends across page boundaries.
  if (e.shiftKey && key.indexOf('Arrow') === 0) {
    const rect = _pgRectOfRange(range);
    const x = rect ? rect.left : undefined;
    if (key === 'ArrowDown' && pages[pageIndex + 1] && _pgOnEdgeLine(page, range, 1)) {
      e.preventDefault(); _pgExtendTo(pages[pageIndex + 1], 'start', x);
    } else if (key === 'ArrowUp' && pages[pageIndex - 1] && _pgOnEdgeLine(page, range, -1)) {
      e.preventDefault(); _pgExtendTo(pages[pageIndex - 1], 'end', x);
    } else if (key === 'ArrowLeft' && pages[pageIndex - 1] &&
               selection.isCollapsed && _pgCaretAtPageStart(page, range)) {
      e.preventDefault(); _pgExtendTo(pages[pageIndex - 1], 'end');
    } else if (key === 'ArrowRight' && pages[pageIndex + 1] &&
               selection.isCollapsed && _pgCaretAtPageEnd(page, range)) {
      e.preventDefault(); _pgExtendTo(pages[pageIndex + 1], 'start');
    }
    return;
  }
  if (e.shiftKey) return;

  if ((key === 'Backspace' || key === 'ArrowLeft' || key === 'ArrowUp') &&
      selection.isCollapsed && pageIndex > 0) {
    const atStart = key === 'ArrowUp'
      ? _pgOnEdgeLine(page, range, -1)
      : _pgCaretAtPageStart(page, range);
    if (atStart) {
      const prevPage = pages[pageIndex - 1];
      if (key === 'Backspace' && _pgCaretAtPageStart(page, range)) {
        e.preventDefault();
        // Native merge: delete the hard break / blank page, or delete the
        // preceding character on the previous page, then reflow.
        const isBlankPage = !pageHasContent(page) || Array.from(page.childNodes).every(n =>
          n.nodeType !== 1 || n.classList.contains('page-footer-number') ||
          n.classList.contains('blank-page-spacer') || !(n.textContent || '').replace(/[\s\u00a0]/g, ''));
        const hadHardBreak = !!(page.dataset && page.dataset.hardBreak);
        if (isBlankPage && !page.querySelector('img,video,iframe,table')) {
          page.remove();
          _invalidatePagesCache();
        } else if (hadHardBreak) {
          delete page.dataset.hardBreak;
        }
        if (!isBlankPage && !hadHardBreak) {
          // Merge across the boundary (or delete the preceding character)
          // directly in the DOM — execCommand silently no-ops here.
          if (!_pgMergeEdgeBlocks(prevPage, page) && !_pgDeleteNeighbourChar(prevPage, -1)) {
            _pgPlaceCaret(prevPage, 'end');
          }
        } else {
          _pgPlaceCaret(prevPage, 'end');
        }
        _dirtyPages.add(prevPage);
        if (page.isConnected) _dirtyPages.add(page);
        updatePageFooters();
        scheduleReflow({ fast: true });
        return;
      }
      if (key !== 'Backspace') {
        e.preventDefault();
        const rect = _pgRectOfRange(range);
        _pgPlaceCaret(prevPage, 'end', key === 'ArrowUp' && rect ? rect.left : undefined);
        return;
      }
    }
  }

  if (!selection.isCollapsed) return;
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    const down = key === 'ArrowDown';
    const neighbour = pages[pageIndex + (down ? 1 : -1)];
    if (!neighbour) return;
    if (_pgOnEdgeLine(page, range, down ? 1 : -1)) {
      e.preventDefault();
      const rect = _pgRectOfRange(range);
      _pgPlaceCaret(neighbour, down ? 'start' : 'end', rect ? rect.left : undefined);
    }
    return;
  }
  if (key === 'ArrowRight' || key === 'Delete') {
    const nextPage = pages[pageIndex + 1];
    if (!nextPage) return;
    if (_pgCaretAtPageEnd(page, range)) {
      e.preventDefault();
      if (key === 'Delete') {
        const hadHardBreak = !!(nextPage.dataset && nextPage.dataset.hardBreak);
        if (hadHardBreak) delete nextPage.dataset.hardBreak;
        else if (!_pgMergeEdgeBlocks(page, nextPage) && !_pgDeleteNeighbourChar(nextPage, 1)) {
          _pgPlaceCaret(nextPage, 'start');
        }
        _dirtyPages.add(page);
        if (nextPage.isConnected) _dirtyPages.add(nextPage);
        updatePageFooters();
        scheduleReflow({ fast: true });
      } else {
        _pgPlaceCaret(nextPage, 'start');
      }
    }
  }
}

// Shift+click extends across pages; clicking the gap/margin places the
// caret at the nearest text position (native word-processor feel).
if (docContainer && !docContainer.__pgClickBound) {
  docContainer.__pgClickBound = true;
  docContainer.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const pageEl = e.target && e.target.closest
      ? e.target.closest('.doc-page-canvas') : null;
    if (e.shiftKey) {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !sel.anchorNode ||
          !docContainer.contains(sel.anchorNode)) return;
      const hit = _pgCaretFromPoint(e.clientX, e.clientY);
      const hitPage = hit && hit.startContainer.parentElement
        ? hit.startContainer.parentElement.closest('.doc-page-canvas') : null;
      if (hit && hitPage && typeof sel.extend === 'function') {
        e.preventDefault();
        try { hitPage.focus({ preventScroll: true }); } catch (_) {}
        try { sel.extend(hit.startContainer, hit.startOffset); } catch (_) {}
      }
      return;
    }
    // Click on the sheet margin / below the text / in the gap between sheets.
    if (e.target === docContainer || (pageEl && e.target === pageEl)) {
      const pages = _getPages();
      if (!pages.length) return;
      let best = null, bestDist = Infinity, where = 'end';
      pages.forEach(pg => {
        const r = pg.getBoundingClientRect();
        const d = e.clientY < r.top ? r.top - e.clientY
          : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
        if (d < bestDist) {
          bestDist = d; best = pg;
          where = e.clientY < r.top ? 'start' : 'end';
          if (d === 0) {
            const kids = _pgContentChildren(pg);
            const last = kids[kids.length - 1];
            const first = kids[0];
            if (first && e.clientY < first.getBoundingClientRect().top) where = 'start';
            else if (last && e.clientY > last.getBoundingClientRect().bottom) where = 'end';
            else where = null;   // inside text area: let the browser handle it
          }
        }
      });
      if (best && where) {
        e.preventDefault();
        _pgPlaceCaret(best, where, e.clientX);
      }
    }
  });
}

// ---- Paste: sanitised rich text / capped images, inserted via Range ----
const _PASTE_ALLOWED = new Set(['P','BR','B','STRONG','I','EM','U','S','STRIKE','SUB','SUP',
  'H1','H2','H3','H4','H5','H6','UL','OL','LI','BLOCKQUOTE','PRE','CODE','A','IMG',
  'TABLE','THEAD','TBODY','TFOOT','TR','TD','TH','CAPTION','HR','SPAN','DIV']);
function _sanitizePastedHTML(html) {
  const root = document.createElement('div');
  root.innerHTML = _safeHTML(html || '');
  const walk = (node) => {
    Array.from(node.childNodes).forEach(child => {
      if (child.nodeType === 3) return;
      if (child.nodeType !== 1) { child.remove(); return; }
      walk(child);
      if (!_PASTE_ALLOWED.has(child.tagName)) {
        // Unwrap unknown wrappers (Word/Google Docs span soup, sections…)
        while (child.firstChild) node.insertBefore(child.firstChild, child);
        child.remove();
        return;
      }
      Array.from(child.attributes).forEach(attr => {
        const keep = (child.tagName === 'A' && attr.name === 'href') ||
          (child.tagName === 'IMG' && (attr.name === 'src' || attr.name === 'alt')) ||
          ((child.tagName === 'TD' || child.tagName === 'TH') &&
            (attr.name === 'colspan' || attr.name === 'rowspan'));
        if (!keep) child.removeAttribute(attr.name);
      });
      if (child.tagName === 'IMG') {
        const src = child.getAttribute('src') || '';
        if (!/^(https?:|data:image\/)/i.test(src)) { child.remove(); return; }
        child.setAttribute('style', 'max-width:100%;height:auto;');
      }
      if (child.tagName === 'A') {
        const href = child.getAttribute('href') || '';
        if (!/^(https?:|mailto:)/i.test(href)) child.removeAttribute('href');
      }
    });
  };
  walk(root);
  return root;
}
function _insertFragmentAtCaret(fragment, page) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  if (!docContainer.contains(range.startContainer)) return false;
  const lastNode = fragment.lastChild;
  try {
    range.deleteContents();
    range.insertNode(fragment);
  } catch (_) {
    return false;
  }
  if (lastNode && lastNode.isConnected) {
    const after = document.createRange();
    after.setStartAfter(lastNode);
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
  }
  if (page) _dirtyPages.add(page);
  _htmlSetToken++;
  debouncedAutoSaveAndPaginate({ wordBoundary: true, fast: true });
  ensureCaretVisible();
  return true;
}
async function _pasteImageFile(file, page, savedRange) {
  const MAX_BYTES = 12 * 1024 * 1024;
  if (file.size > MAX_BYTES) {
    if (typeof displayToastNotification === 'function') {
      displayToastNotification('ছবিটা অনেক বড় (১২ MB-এর বেশি) — ছোট ছবি দাও।');
    }
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    // Cap dimensions + encoded size so a paste cannot bloat the document.
    let scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight, 1));
    let dataUrl = '';
    for (let attempt = 0; attempt < 4; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      dataUrl = canvas.toDataURL('image/jpeg', 0.85 - attempt * 0.12);
      if (dataUrl.length < 1800000) break;
      scale *= 0.7;
    }
    const el = document.createElement('img');
    el.src = dataUrl;
    el.alt = '';
    el.setAttribute('style', 'max-width:100%;height:auto;');
    const frag = document.createDocumentFragment();
    frag.appendChild(el);
    if (savedRange && savedRange.startContainer.isConnected) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }
    _insertFragmentAtCaret(frag, page);
  } catch (_) {
    if (typeof displayToastNotification === 'function') {
      displayToastNotification('ছবিটা বসানো যায়নি — আবার চেষ্টা করো।');
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
if (docContainer && !docContainer.__pgPasteBound) {
  docContainer.__pgPasteBound = true;
  docContainer.addEventListener('paste', (e) => {
    const target = e.target;
    const page = target && target.closest ? target.closest('.doc-page-canvas') : null;
    if (!page) return;
    const cd = e.clipboardData;
    if (!cd) return;
    const files = Array.from(cd.files || []).filter(f => /^image\//.test(f.type));
    const html = cd.getData ? cd.getData('text/html') : '';
    const text = cd.getData ? cd.getData('text/plain') : '';
    if (!files.length && !html && !text) return;
    e.preventDefault();
    if (files.length) {
      const sel = window.getSelection();
      const saved = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      let firstImage = true;
      files.slice(0, 4).reduce((chain, f) => chain.then(() => {
        const range = firstImage ? saved : null;  // later images follow the caret
        firstImage = false;
        return _pasteImageFile(f, page, range);
      }), Promise.resolve());
      return;
    }
    let fragment;
    if (html && /<[a-z][\s\S]*>/i.test(html)) {
      const clean = _sanitizePastedHTML(html);
      fragment = document.createDocumentFragment();
      while (clean.firstChild) fragment.appendChild(clean.firstChild);
    } else {
      fragment = document.createDocumentFragment();
      const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
      lines.forEach((line, i) => {
        if (i > 0) fragment.appendChild(document.createElement('br'));
        if (line) fragment.appendChild(document.createTextNode(line));
      });
    }
    if (!_insertFragmentAtCaret(fragment, page)) {
      // Cross-page selection delete can fail in some engines: fall back.
      try { document.execCommand('insertText', false, text); } catch (_) {}
      _dirtyPages.add(page);
      debouncedAutoSaveAndPaginate({ wordBoundary: true, fast: true });
    }
  });
}

// PAGINATION-BOUNCE FIX: input/blur handlers guard on isConnected. When
// `docContainer.innerHTML = ''` runs, phantom events fire on removed pages.
// Without these guards they would schedule a reflow right AFTER pagination
// finished — the visible second bounce.
// Pressing Enter inside a split block makes the browser copy split-head / split-tail
// onto the new paragraph; _mergeSplitBlocks would then glue both halves back together.
// The first half must stop being a "head", the new half must stop being a "tail".
function _fixSplitClassesAfterEnter() {
  try {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const n = sel.anchorNode;
    let cur = n && n.nodeType === 3 ? n.parentElement : n;
    while (cur && !(cur.classList && (cur.classList.contains('split-head') || cur.classList.contains('split-tail')))) {
      if (cur.classList && cur.classList.contains('doc-page-canvas')) return;
      cur = cur.parentElement;
    }
    if (!cur) return;
    const prev = cur.previousElementSibling;
    if (!prev || prev.tagName !== cur.tagName) return;
    const cloned = (prev.classList.contains('split-head') && cur.classList.contains('split-head')) ||
                   (prev.classList.contains('split-tail') && cur.classList.contains('split-tail'));
    if (!cloned) return;
    prev.classList.remove('split-head');
    cur.classList.remove('split-tail');
    [prev, cur].forEach(el => { if (!el.getAttribute('class')) el.removeAttribute('class'); });
  } catch (_) { /* best effort */ }
}

function handleCanvasInput(event) {
  const page = event && event.currentTarget;
  if (!page || !page.isConnected) return;
  if (event.inputType === 'insertParagraph') _fixSplitClassesAfterEnter();
  if (page.classList) _dirtyPages.add(page);
  _htmlSetToken++;
  if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache();
  // Never reflow/autosave mid-composition; compositionend re-queues both.
  if (event.isComposing || _imeComposing) return;
  const data = event.data || '';
  const wordBoundary = event.inputType === 'insertParagraph' ||
    /[\s।.,;:!?]$/.test(data);
  debouncedAutoSaveAndPaginate({ wordBoundary });
}

function _pageNeedsMathPass(page) {
  const spans = page.querySelectorAll('.katex-eq');
  if (typeof isKatexSpanBroken === 'function') {
    for (const sp of spans) { if (isKatexSpanBroken(sp)) return true; }
  }
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || p.closest('.katex-eq, .katex, script, style')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let n;
  while ((n = walker.nextNode())) { if (/[$\\]/.test(n.nodeValue)) return true; }
  return false;
}

function handlePageBlur(event) {
  const page = event.currentTarget;
  if (!page || !page.isConnected) return;      // page was removed — skip
  if (!_pageNeedsMathPass(page)) return;
  if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
  if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(page);
  if (_pageNeedsMathPass(page)) return;
  debouncedAutoSaveAndPaginate();
}

// ===== REFLOW DOCUMENT =====
function _nextEditorPage(page) {
  let n = page.nextElementSibling;
  while (n && !(n.classList && n.classList.contains('doc-page-canvas'))) n = n.nextElementSibling;
  return n;
}

function _moveOverflowToNextPage(page, overflow) {
  let target = _nextEditorPage(page);
  if (!target || target.dataset.hardBreak) target = createNewPageAfter(page);
  const fragment = document.createDocumentFragment();
  overflow.forEach(node => fragment.appendChild(node));
  target.prepend(fragment);
  return target;
}

function _putBackBeforeFooter(page, node) {
  const footer = page.querySelector(':scope > .page-footer-number');
  page.insertBefore(node, footer || null);
}

function _mathPassScoped(pages) {
  // Only pages whose text actually carries $ / \ or a broken equation.
  const seen = new Set();
  (pages || []).forEach(pg => {
    if (!pg || !pg.isConnected || seen.has(pg)) return;
    seen.add(pg);
    if (!_pageNeedsMathPass(pg)) return;
    if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(pg);
    if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(pg);
  });
}

function reflowDocument(dirtyList) {
  if (!docContainer || _slicingDepth > 0) return;
  if (_paginationActiveCount > 0) return;   // never reflow during pagination
  if (_imeComposing) { scheduleReflow(); return; }  // never mid-composition
  const pagesBefore = _getPages();
  if (pagesBefore.length === 0) return;
  const countBefore = pagesBefore.length;
  const dirty = Array.isArray(dirtyList)
    ? Array.from(new Set(dirtyList)).filter(pg => pg && pg.isConnected) : [];
  const typingPath = dirty.length > 0;

  const caretInfo = saveCaretPosition();
  const touchedAll = new Set(dirty);
  let resume = null;
  try {
    for (let i = 0; i < 2; i++) {
      const moves = _flowRange(typingPath ? dirty : pagesBefore, typingPath ? 20 : 0);
      _flowTouched.forEach(pg => touchedAll.add(pg));
      resume = _flowResumePage;
      if (resume || !moves) break;
    }
  } catch (err) { console.warn('[reflow]', err); }
  const touched = Array.from(touchedAll).filter(pg => pg && pg.isConnected);
  try {
    _syncExamDocumentClassScoped(touched);
    // Normalize / empty-removal / footers / fit / math: touched pages only.
    const oversizedChanged = _normalizePages(touched);
    _removeEmptyEditorPages(touched);
    _removeTrailingEmptyPages(touched);
    if (_getPages().length === 1) _fillBlankSolePageWithCoverPlaceholder();
    const countChanged = _getPages().length !== countBefore;
    updatePageFooters({ touched });
    if (countChanged || oversizedChanged || _pagesStructureDirty) {
      fitEditorPagesToScreen();
      _pagesStructureDirty = false;
    }
    _syncVirtualRender();
  } finally {
    restoreCaretPosition(caretInfo);
  }
  if (resume && resume.isConnected) {
    _dirtyPages.add(resume);
    _flowResumeStart = resume;
    scheduleReflow({ fast: true });
    return;   // snapshot/math once the ripple has fully landed
  }
  _mathPassScoped(touched);
  if (!_autoSavePending) HISTORY.saveState();
}

function _reflowDirtyPagesOnly(dirtyList) { reflowDocument(dirtyList); }

const _LOOSE_INLINE_TAGS = new Set(['SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'A', 'SMALL', 'SUB', 'SUP', 'CODE', 'BR', 'FONT', 'MARK', 'S', 'STRIKE']);
function _wrapLooseInlineRuns(page) {
  if (!page) return;
  const isLoose = (n) => n.nodeType === 3 || (n.nodeType === 1 && _LOOSE_INLINE_TAGS.has(n.tagName));
  const isMarker = (n) => n.nodeType === 1 && typeof n.id === 'string' && n.id.indexOf('caret-marker-') === 0;
  const meaningful = (run) => run.some(n => n.nodeType === 3 ? n.nodeValue.trim().length > 0 : !isMarker(n));
  const flush = (run) => {
    if (!run.length || !meaningful(run)) return;
    const wrap = document.createElement('div');
    page.insertBefore(wrap, run[0]);
    run.forEach(n => wrap.appendChild(n));
  };
  let run = [];
  Array.from(page.childNodes).forEach(n => {
    if (isLoose(n)) run.push(n);
    else { flush(run); run = []; }
  });
  flush(run);
}

function getOverflowNodes(page) {
  const fits = () => _pageFitsContent(page);
  if (fits()) return [];

  _wrapLooseInlineRuns(page);
  const footer = page.querySelector(':scope > .page-footer-number');
  const children = Array.from(page.childNodes).filter(c => c !== footer);
  if (!children.length) return [];

  const overflow = [];
  for (let i = children.length - 1; i >= 0 && !fits(); i--) {
    page.removeChild(children[i]);
    overflow.unshift(children[i]);
  }

  if (overflow.length > 0 && overflow.length === children.length && !_canSplitBlock(overflow[0])) {
    page.insertBefore(overflow.shift(), page.firstChild);
  }
  return overflow;
}

// ===== A4 PAGE SAFETY =====
(function injectTightPageStyles() {
  if (!document.head || document.getElementById('tight-page-styles')) return;
  const st = document.createElement('style');
  st.id = 'tight-page-styles';
  st.textContent = `
    .doc-page-canvas[data-tight~="media"] img,
    .doc-page-canvas[data-tight~="media"] canvas { max-height: var(--tight-media-max, none) !important; width: auto !important; }
    .doc-page-canvas[data-tight~="media"] .figure-frame,
    .doc-page-canvas[data-tight~="media"] .fc-svg-wrapper { max-height: var(--tight-media-max, none) !important; }
    .doc-page-canvas[data-tight~="small"] table { font-size: 92% !important; }
    .doc-page-canvas[data-tight~="small"] th,
    .doc-page-canvas[data-tight~="small"] td { padding: 4px 6px !important; }
    .split-head { margin-bottom: 0 !important; }
    .split-tail { margin-top: 0 !important; text-indent: 0 !important; }`;
  document.head.appendChild(st);
})();

function _pageBoxWrites(page) {
  const st = page.style;
  const set = (prop, val) => { if (st[prop] !== val) st[prop] = val; };
  set('width', EDITOR_A4_WIDTH + 'px');
  set('height', EDITOR_A4_HEIGHT + 'px');
  set('minHeight', EDITOR_A4_HEIGHT + 'px');
  set('maxHeight', EDITOR_A4_HEIGHT + 'px');
  set('overflow', 'hidden');
  if (st.zoom) st.zoom = '';
  if (st.fontSize) st.fontSize = '';
  if (st.lineHeight) st.lineHeight = '';
  if (st.getPropertyValue('--tight-media-max')) st.removeProperty('--tight-media-max');
  if (page.hasAttribute('data-tight')) page.removeAttribute('data-tight');
}
function _setIntrinsicH(page, h) {
  const v = String(Math.round(h));
  if (page.dataset.intrinsicH !== v) {
    page.dataset.intrinsicH = v;
    page.style.setProperty('--page-intrinsic-h', v + 'px');
  }
}
// Batch: all writes, then all reads, then tight/oversized writes+reads.
// Returns true when an oversized state/height changed (fit must re-run).
function _normalizePages(pages) {
  const list = Array.from(new Set(pages || [])).filter(pg => pg && pg.isConnected);
  if (!list.length) return false;
  list.forEach(_pageBoxWrites);
  let pending = list.filter(pg => !_pageFitsContent(pg));
  const pendingSet = new Set(pending);
  const fitted = new Set(list.filter(pg => !pendingSet.has(pg)));
  for (const scale of [1, 0.85, 0.7, 0.55]) {
    if (!pending.length) break;
    pending.forEach(pg => {
      pg.style.setProperty('--tight-media-max',
        Math.max(180, Math.floor(EDITOR_A4_HEIGHT * 0.72 * scale)) + 'px');
      pg.setAttribute('data-tight', 'media');
    });
    const still = [];
    pending.forEach(pg => {
      if (_pageFitsContent(pg)) fitted.add(pg);
      else still.push(pg);
    });
    pending = still;
  }
  let oversizedChanged = false;
  fitted.forEach(pg => {
    if (pg.dataset.oversized) { delete pg.dataset.oversized; oversizedChanged = true; }
    _setIntrinsicH(pg, EDITOR_A4_HEIGHT);
  });
  pending.forEach(pg => {
    if (pg.dataset.oversized !== 'true') oversizedChanged = true;
    pg.dataset.oversized = 'true';
    _applyOversizedBox(pg);
  });
  if (pending.length) {
    pending.forEach(pg => {
      const h = pg.offsetHeight || EDITOR_A4_HEIGHT;
      if (pg.dataset.intrinsicH !== String(Math.round(h))) oversizedChanged = true;
      _setIntrinsicH(pg, h);
    });
  }
  return oversizedChanged;
}

function resetPageToA4(page) {
  if (!page) return false;
  _normalizePages([page]);
  return page.dataset.oversized !== 'true';
}

function _applyOversizedBox(page) {
  if (!page) return;
  page.style.height = 'auto';
  page.style.maxHeight = 'none';
  page.style.minHeight = EDITOR_A4_HEIGHT + 'px';
  page.style.overflow = 'visible';
}

function tightenPageContentToA4(page) {
  if (!page) return false;
  return resetPageToA4(page);
}

function normalizeAllEditorPagesToA4() {
  if (!docContainer) return;
  _normalizePages(_getPages());
  updatePageFooters();
}

function createNewPageAfter(referencePage) {
  const newPage = document.createElement('div');
  newPage.className = 'doc-page-canvas';
  _stampActiveFormatsOnPage(newPage);
  newPage.setAttribute('contenteditable', 'true');
  newPage.setAttribute('spellcheck', 'false');
  newPage.addEventListener('input', handleCanvasInput);
  newPage.addEventListener('keydown', handlePageKeydown);
  newPage.addEventListener('blur', handlePageBlur);
  referencePage.parentNode.insertBefore(newPage, referencePage.nextSibling);
  _invalidatePagesCache();
  return newPage;
}

// ===== PAGE FOOTERS =====
let _footerPageCount = -1;
function updatePageFooters(opts) {
  if (!docContainer) return;
  const pages = _getPages();
  const touched = opts && Array.isArray(opts.touched) ? opts.touched : null;
  const structureChanged = _pagesStructureDirty || pages.length !== _footerPageCount;
  if (!structureChanged && !(opts && opts.force)) {
    // Typing path: count/order unchanged — only make sure touched pages
    // still have their footer as last child. No whole-document writes.
    if (touched) {
      touched.forEach(page => {
        if (!page || !page.isConnected) return;
        const last = page.lastElementChild;
        if (last && last.classList.contains('page-footer-number')) return;
        const footer = page.querySelector(':scope > .page-footer-number');
        if (footer) page.appendChild(footer);
        else {
          const f = document.createElement('div');
          f.className = 'page-footer-number';
          f.setAttribute('contenteditable', 'false');
          const idx = pages.indexOf(page);
          f.textContent = PAGE_FIT_SPEC.footer.label(idx, pages.length);
          page.appendChild(f);
        }
      });
    }
    return;
  }
  pages.forEach((page, index) => {
    let footer = page.lastElementChild;
    if (!footer || !footer.classList.contains('page-footer-number')) {
      const footers = Array.from(page.querySelectorAll(':scope > .page-footer-number'));
      footer = footers[0] || null;
      footers.slice(1).forEach(f => f.remove());
      if (!footer) {
        footer = document.createElement('div');
        footer.className = 'page-footer-number';
        footer.setAttribute('contenteditable', 'false');
      }
      page.appendChild(footer);   // footer is always the last child
    }
    const text = PAGE_FIT_SPEC.footer.label(index, pages.length);
    if (footer.textContent !== text) footer.textContent = text;
  });
  _footerPageCount = pages.length;
  _pagesStructureDirty = false;
  if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen();
}

// ===== FIT + ZOOM EDITOR PAGES =====
// Root cause of "zoom korle page-er niche/pash kata pore, scroll kore dekha
// jay na": pages were transform:scale()-d (fit-to-width on mobile) inside a
// container with overflow-x:hidden/clip + touch-action:pan-y only, and on
// desktop align-items:center. A transform does NOT grow the layout/scroll
// area, overflow-x:clip made the sides unreachable, pan-y blocked sideways
// panning after a pinch, and a centred flex item wider than its container
// has its left edge outside the scroll origin (unreachable). Oversized
// (taller-than-A4) pages also got margin compensation for 1123px only, so
// their real bottom overflowed the scroll area.
//
// Fix: effective scale = fit-to-width scale x user zoom (pinch / Ctrl+wheel
// / +/- buttons, 50%-300%, tap % to reset). Every page keeps its real
// 794x1123 (or oversized) layout box and transform-origin:top left, and its
// margins are set so the LAYOUT SLOT equals the SCALED size exactly:
//   slot width  = offsetX + 794  + 794*(s-1)   = offsetX + 794*s
//   slot height = pageH + pageH*(s-1) + gap    = pageH*s + gap
// i.e. the margin box is a wrapper sized to the scaled dimensions, so
// scrollWidth/scrollHeight always cover the whole scaled page (all four
// edges reachable) at any zoom, on mobile and desktop, for every page.
// The container scrolls both axes (overflow:auto, touch-action:pan-x pan-y)
// and pages are flex-start aligned with an explicit centring offset that
// clamps to 0 when zoomed wider than the screen — never centre-clipped.
// At 100% on a wide screen s === 1 and no transform is applied at all, so
// pagination/editing measurements are untouched (transform never affected
// scrollHeight/offsetHeight anyway).
let _fitEditorTimer = null;
let _editorUserZoom = 1;          // 1 = fit-to-width (100%)
const _editorZoomByTab = {};      // per-tab zoom memory (tab id -> zoom)
let _editorZoomTabId = null;
function _editorActiveTabId() {
  try { return (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER && TAB_MANAGER.activeId) || null; } catch (_) { return null; }
}
// Called before fitting: if the active tab changed, remember the old tab's
// zoom and restore the new tab's own zoom (default = fit-to-width).
function _syncEditorZoomTab() {
  const id = _editorActiveTabId();
  if (!id || id === _editorZoomTabId) return;
  if (_editorZoomTabId) _editorZoomByTab[_editorZoomTabId] = _editorUserZoom;
  _editorZoomTabId = id;
  _editorUserZoom = _editorZoomByTab[id] || 1;
  _lastFitSig = '';
}
let _editorScale = 1;             // last effective scale applied
let _editorOffsetX = 0;           // last centring offset applied
const _EDITOR_ZOOM_MIN = 0.5;
const _EDITOR_ZOOM_MAX = 3;

let _fitRaf = 0;
function scheduleFitEditor() {
  if (_fitRaf) return;
  _fitRaf = requestAnimationFrame(() => {
    _fitRaf = 0;
    try { fitEditorPagesToScreen(); } catch (_) {}
  });
}

let _lastFitSig = '';
function fitEditorPagesToScreen() {
  if (!docContainer) return;
  _syncEditorZoomTab();
  const pages = _getPages();
  if (!pages.length) return;
  if (!docContainer.clientWidth) return;
  const _cs = getComputedStyle(docContainer);
  const _padX = (parseFloat(_cs.paddingLeft) || 0) + (parseFloat(_cs.paddingRight) || 0);
  const containerWidth = Math.max(1, docContainer.clientWidth - _padX);
  // Reads first (oversized heights), writes after — no layout thrash.
  const pageHeights = pages.map(pg =>
    pg.dataset.oversized === 'true' ? Math.max(EDITOR_A4_HEIGHT, pg.offsetHeight || 0)
                                    : EDITOR_A4_HEIGHT);
  const _overSig = pageHeights.join(',');
  const _sig = [Math.round(containerWidth / 2) * 2, pages.length, _editorUserZoom, _overSig].join('|');
  if (_sig === _lastFitSig && pages.every(pg => pg.__fitSig === _sig)) return;
  _lastFitSig = _sig;

  const fitScale = Math.min(1, Math.max(0.2, (containerWidth - 4) / EDITOR_A4_WIDTH));
  const scale = Math.round(fitScale * _editorUserZoom * 10000) / 10000;
  const scaledW = EDITOR_A4_WIDTH * scale;
  const offsetX = Math.max(0, Math.floor((containerWidth - scaledW) / 2));
  const gap = containerWidth < 640 ? 14 : 22;   // consistent sheet spacing
  const marginRightComp = Math.ceil(EDITOR_A4_WIDTH * (scale - 1));
  const transform = scale === 1 ? '' : 'scale(' + scale + ')';

  if (docContainer.style.alignItems !== 'flex-start') docContainer.style.alignItems = 'flex-start';
  if (docContainer.style.overflowX !== 'auto') docContainer.style.overflowX = 'auto';
  if (docContainer.style.overflowY !== 'auto') docContainer.style.overflowY = 'auto';
  if (docContainer.style.width) docContainer.style.width = '';

  pages.forEach((pg, i) => {
    const st = pg.style;
    const set = (prop, val) => { if (st[prop] !== val) st[prop] = val; };
    if (st.zoom) st.zoom = '';
    set('boxSizing', 'border-box');
    set('width', EDITOR_A4_WIDTH + 'px');
    set('minHeight', EDITOR_A4_HEIGHT + 'px');
    set('maxWidth', 'none');
    if (pg.dataset.oversized === 'true') _applyOversizedBox(pg);
    else { set('height', EDITOR_A4_HEIGHT + 'px'); set('maxHeight', EDITOR_A4_HEIGHT + 'px'); }
    _setIntrinsicH(pg, pageHeights[i]);
    set('transformOrigin', 'top left');
    set('transform', transform);
    set('marginTop', '0px');
    set('marginLeft', offsetX + 'px');
    set('marginRight', marginRightComp + 'px');
    set('marginBottom', Math.ceil(pageHeights[i] * (scale - 1) + gap) + 'px');
    pg.__fitSig = _sig;
  });
  _editorScale = scale;
  _editorOffsetX = offsetX;
  docContainer.style.setProperty('--editor-page-scale', String(scale));
  docContainer.style.setProperty('--editor-zoom', String(_editorUserZoom));
  _updateEditorZoomUI();
}

// Zoom around an anchor point (client coords; default = container centre).
// Y (and X) anchor = page + fraction inside that page, so the exact text
// under the fingers/cursor stays put even with gaps and oversized pages.
function setEditorZoom(zoom, anchorClientX, anchorClientY) {
  if (!docContainer) return _editorUserZoom;
  const next = Math.min(_EDITOR_ZOOM_MAX, Math.max(_EDITOR_ZOOM_MIN,
    Math.round((parseFloat(zoom) || 1) * 1000) / 1000));
  if (next === _editorUserZoom) { _updateEditorZoomUI(); return next; }
  const rect = docContainer.getBoundingClientRect();
  const ax = (typeof anchorClientX === 'number') ? anchorClientX : rect.left + rect.width / 2;
  const ay = (typeof anchorClientY === 'number') ? anchorClientY : rect.top + rect.height / 2;
  // Capture anchor page + fraction before the refit (reads batched).
  let anchorPage = null, fracX = 0.5, fracY = 0;
  const pages = _getPages();
  let nearest = null, nearestDist = Infinity;
  for (const pg of pages) {
    const r = pg.getBoundingClientRect();
    if (ay >= r.top && ay <= r.bottom) { anchorPage = pg; nearest = r; break; }
    const d = ay < r.top ? r.top - ay : ay - r.bottom;
    if (d < nearestDist) { nearestDist = d; nearest = r; anchorPage = pg; }
  }
  if (anchorPage && nearest && nearest.height > 0) {
    fracY = Math.min(1, Math.max(0, (ay - nearest.top) / nearest.height));
    fracX = nearest.width > 0
      ? Math.min(1, Math.max(0, (ax - nearest.left) / nearest.width)) : 0.5;
  }
  _editorUserZoom = next;
  if (_editorZoomTabId) _editorZoomByTab[_editorZoomTabId] = next;
  _lastFitSig = '';
  fitEditorPagesToScreen();
  if (anchorPage && anchorPage.isConnected) {
    const r = anchorPage.getBoundingClientRect();
    const dx = (r.left + fracX * r.width) - ax;
    const dy = (r.top + fracY * r.height) - ay;
    if (dx || dy) {
      _setScrollInstant(docContainer,
        Math.max(0, docContainer.scrollTop + dy),
        Math.max(0, docContainer.scrollLeft + dx));
    }
  }
  return _editorUserZoom;
}
function getEditorZoom() { return _editorUserZoom; }

// Pinch/wheel bursts coalesce into one refit per frame.
let _zoomPending = null;
let _zoomRaf = 0;
function _queueEditorZoom(zoom, x, y) {
  _zoomPending = { zoom, x, y };
  if (_zoomRaf) return;
  _zoomRaf = requestAnimationFrame(() => {
    _zoomRaf = 0;
    const pending = _zoomPending;
    _zoomPending = null;
    if (pending) setEditorZoom(pending.zoom, pending.x, pending.y);
  });
}
function _pendingZoom() {
  return _zoomPending ? _zoomPending.zoom : _editorUserZoom;
}

// ---- Zoom controls: floating - / % / + pill (tap % = back to 100%) ----
let _editorZoomUI = null;
let _editorZoomHideTimer = 0;
function _showEditorZoomUI(sticky) {
  if (!_editorZoomUI) return;
  _editorZoomUI.style.opacity = '1';
  _editorZoomUI.style.pointerEvents = 'auto';
  clearTimeout(_editorZoomHideTimer);
  if (!sticky) {
    _editorZoomHideTimer = setTimeout(() => {
      if (!_editorZoomUI || _editorZoomUI.matches(':hover')) return;
      _editorZoomUI.style.opacity = '0';
      _editorZoomUI.style.pointerEvents = 'none';
    }, 2600);
  }
}
function _updateEditorZoomUI() {
  if (!_editorZoomUI) return;
  const isFit = Math.abs(_editorUserZoom - 1) < 0.005;
  const pct = isFit ? 'পর্দায় ফিট' : Math.round(_editorUserZoom * 100) + '%';
  const label = _editorZoomUI.querySelector('.ez-pct');
  if (label && label.textContent !== pct) label.textContent = pct;
  if (label) label.title = isFit ? 'পর্দার প্রস্থে ফিট করা আছে — জুম বদলাতে + / − চাপ দাও' : 'পর্দায় ফিট করতে চাপ দাও';
  const docVisible = docContainer && getComputedStyle(docContainer).display !== 'none';
  _editorZoomUI.style.display = docVisible ? 'flex' : 'none';
  if (docVisible) _showEditorZoomUI(false);
}
function _buildEditorZoomUI() {
  // Zoom pill removed (Tamim, 2026-12-18) — pinch / Ctrl+wheel zoom stays.
  const old = document.getElementById('editor-zoom-ui');
  if (old) old.remove();
  _editorZoomUI = null;
}

// ---- Pinch (two pointers) + Ctrl/Cmd+wheel zoom ----
// touch-action:pan-x pan-y (CSS) gives one-finger scrolling on BOTH axes and
// leaves two-finger pinch to us, instead of the browser visual-viewport
// zoom that could not pan to the page bottom/sides inside this scroller.
function _bindEditorZoomGestures() {
  if (!docContainer || docContainer.__zoomGesturesBound) return;
  docContainer.__zoomGesturesBound = true;
  // Two-touch pinch via touch events (non-passive): preventDefault stops
  // the browser taking the gesture over as visual-viewport zoom / scroll,
  // which pointer events alone cannot guarantee. One finger is untouched,
  // so normal pan-x/pan-y scrolling and tap-to-edit keep working.
  let pinch = null; // {dist, zoom}
  const touchDist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  docContainer.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      pinch = { dist: Math.max(1, touchDist(e.touches)), zoom: _editorUserZoom };
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });
  docContainer.addEventListener('touchmove', e => {
    if (pinch && e.touches.length >= 2) {
      if (e.cancelable) e.preventDefault();
      const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const my = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      _queueEditorZoom(pinch.zoom * (touchDist(e.touches) / pinch.dist), mx, my);
    }
  }, { passive: false });
  const endTouch = e => { if (e.touches.length < 2) pinch = null; };
  docContainer.addEventListener('touchend', endTouch, { passive: true });
  docContainer.addEventListener('touchcancel', endTouch, { passive: true });
  // Safari gesture events (older iOS without pointer pinch).
  let gestureZoom = 1;
  docContainer.addEventListener('gesturestart', e => { gestureZoom = _editorUserZoom; e.preventDefault(); }, { passive: false });
  docContainer.addEventListener('gesturechange', e => {
    e.preventDefault();
    if (e.scale) _queueEditorZoom(gestureZoom * e.scale, e.clientX, e.clientY);
  }, { passive: false });
  // Desktop / trackpad pinch arrives as Ctrl+wheel.
  docContainer.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    // deltaMode: 0 = pixels, 1 = lines, 2 = pages — normalise to pixels.
    const unit = e.deltaMode === 1 ? 16
      : e.deltaMode === 2 ? (docContainer.clientHeight || 800) : 1;
    const dy = (e.deltaY || 0) * unit;
    _queueEditorZoom(_pendingZoom() * Math.exp(-dy * 0.0015), e.clientX, e.clientY);
  }, { passive: false });
}
window.setEditorZoom = setEditorZoom;
window.getEditorZoom = getEditorZoom;
if (docContainer) { _buildEditorZoomUI(); _bindEditorZoomGestures(); }

// ---- Attach resize and visibility observers ----
if (!window.__editorFitResizeBound) {
  window.__editorFitResizeBound = true;
  window.addEventListener('resize', scheduleFitEditor, { passive: true });
  window.addEventListener('orientationchange', () => { setTimeout(scheduleFitEditor, 200); }, { passive: true });
  if (window.visualViewport) {
    // A native pinch (visualViewport.scale > 1) must not trigger a refit.
    // Width change -> refit. Height shrink (software keyboard) -> keep the
    // caret visible above the keyboard instead of refitting pages.
    let _vvW = window.visualViewport.width;
    let _vvH = window.visualViewport.height;
    window.visualViewport.addEventListener('resize', () => {
      const vv = window.visualViewport;
      if ((vv.scale || 1) > 1.01) { _vvW = vv.width; _vvH = vv.height; return; }
      const widthChanged = Math.abs(vv.width - _vvW) > 2;
      const shrank = _vvH - vv.height > 80;
      _vvW = vv.width; _vvH = vv.height;
      if (widthChanged) scheduleFitEditor();
      if (shrank) requestAnimationFrame(() => ensureCaretVisible());
    }, { passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      setTimeout(scheduleFitEditor, 150);
    }
  }, { passive: true });

  if (docContainer && typeof ResizeObserver === 'function') {
    let _lastObservedW = 0;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round((entries[0] && entries[0].contentRect && entries[0].contentRect.width) || 0);
      if (w > 0 && w !== _lastObservedW) {
        _lastObservedW = w;
        scheduleFitEditor();   // rAF-coalesced
      }
    });
    ro.observe(docContainer);   // container only, not its parent
  }

  if (docContainer && typeof MutationObserver === 'function') {
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        const list = r.addedNodes;
        for (let i = 0; i < list.length; i++) {
          const n = list[i];
          if (n.nodeType === 1 && n.classList && n.classList.contains('doc-page-canvas')) { scheduleFitEditor(); return; }
        }
        const rlist = r.removedNodes;
        for (let i = 0; i < rlist.length; i++) {
          const n = rlist[i];
          if (n.nodeType === 1 && n.classList && n.classList.contains('doc-page-canvas')) { scheduleFitEditor(); return; }
        }
      }
    });
    mo.observe(docContainer, { childList: true });
  }

  setTimeout(scheduleFitEditor, 50);
  setTimeout(scheduleFitEditor, 300);
  setTimeout(scheduleFitEditor, 1000);
}

// ===== GET PAGE COUNT =====
function getPageCount() {
  if (!docContainer) return 0;
  return _getPages().length;
}

// ===== UPDATE PAGE BY NUMBER =====
function updateSpecificPageByNumber(pageNumber, newHtml, opts) {
  const _lock = _beginScrollLock();
  try { return _updateSpecificPageByNumberImpl(pageNumber, newHtml, opts); }
  finally { _endScrollLock(_lock); }
}
function _updateSpecificPageByNumberImpl(pageNumber, newHtml, opts) {
  const pageNum = Number.parseInt(pageNumber, 10);
  if (!Number.isInteger(pageNum) || pageNum < 1 || typeof newHtml !== 'string') {
    return false;
  }
  if (!docContainer) return false;
  const pages = Array.from(_getPages());
  const page = pages[pageNum - 1];
  if (!page) return false;

  try {
    const _saveHist = !opts || opts.saveHistory !== false;
    if (_saveHist) HISTORY.saveState();
    page.querySelectorAll(':scope > .page-footer-number').forEach(f => f.remove());

    const cleanHtml = _prepareHTML(newHtml);
    page.innerHTML = cleanHtml;
    if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(page);
    if (typeof autoFitDiagramTextToNodes === 'function') autoFitDiagramTextToNodes(page);

    page.setAttribute('contenteditable', 'true');
    page.setAttribute('spellcheck', 'false');

    if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
    if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(page);

    _syncExamDocumentClass(docContainer);
    _flowUntilStable(6);
    _removeEmptyEditorPages();
    _removeTrailingEmptyPages();
    _fillBlankSolePageWithCoverPlaceholder();
    updatePageFooters();
    if (typeof forceRenderAllEquations === 'function') forceRenderAllEquations();
    if (_saveHist) HISTORY.saveState();
    return true;
  } catch (error) {
    console.error('updateSpecificPageByNumber failed:', error);
    return false;
  }
}

// ===== INSERT NEW CONTENT RIGHT AFTER A PAGE =====
async function insertHtmlAfterPage(pageNumber, newHtml) {
  const _lock = _beginScrollLock();
  try { return await _insertHtmlAfterPageImpl(pageNumber, newHtml); }
  finally { _endScrollLock(_lock); }
}
async function _insertHtmlAfterPageImpl(pageNumber, newHtml) {
  const n = Number.parseInt(pageNumber, 10);
  if (!docContainer || !Number.isInteger(n) || n < 1 || typeof newHtml !== 'string' || !newHtml.trim()) return false;
  const pages = Array.from(_getPages());
  if (n > pages.length) return false;
  const BR = '<div class="manual-page-break"></div>';
  const SPACER = '<p class="blank-page-spacer">&nbsp;</p>';
  let combined = '';
  pages.forEach((page, i) => {
    const cover = !!page.querySelector('[data-blank-cover]');
    const has = pageHasContent(page);
    const hard = !!(page.dataset && page.dataset.hardBreak);
    if (i > 0 && hard) combined += BR;
    if (has || cover) combined += _pageSnapshotHTML(page);
    else if (hard || i === n - 1) combined += SPACER; // intentional/target blank preserved
    else if (i > 0 && i < pages.length - 1) combined += SPACER;
    if (i === n - 1) {
      combined += BR + newHtml;
      // Keep the following page starting on its own page.
      if (i < pages.length - 1) combined += BR;
    }
  });
  HISTORY.saveState();
  await setDocumentHTMLAndPaginate(combined, true, true);
  return true;
}
window.insertHtmlAfterPage = insertHtmlAfterPage;

function updateSpecificPagesByNumber(updates) {
  const _lock = _beginScrollLock();
  try { return _updateSpecificPagesByNumberImpl(updates); }
  finally { _endScrollLock(_lock); }
}
function _updateSpecificPagesByNumberImpl(updates) {
  if (!Array.isArray(updates) || !updates.length) return false;
  if (!docContainer) return false;
  const pages = Array.from(_getPages());
  const prepared = [];
  const seen = new Set();
  for (const item of updates) {
    const n = parseInt(item && item.page_number, 10);
    if (!Number.isInteger(n) || n < 1 || !pages[n - 1] || typeof item.new_html !== 'string' || seen.has(n)) return false;
    seen.add(n);
    prepared.push({ n, page: pages[n - 1], html: _prepareHTML(item.new_html) });
  }
  try {
    HISTORY.saveState();
    prepared.forEach(({ page, html }) => {
      page.querySelectorAll(':scope > .page-footer-number').forEach(f => f.remove());
      page.innerHTML = html;
      page.setAttribute('contenteditable', 'true');
      page.setAttribute('spellcheck', 'false');
      if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(page);
      if (typeof autoFitDiagramTextToNodes === 'function') autoFitDiagramTextToNodes(page);
      if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
      if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(page);
    });
    _syncExamDocumentClass(docContainer);
    _flowUntilStable(6);
    _removeEmptyEditorPages();
    _removeTrailingEmptyPages();
    _fillBlankSolePageWithCoverPlaceholder();
    updatePageFooters();
    if (typeof forceRenderAllEquations === 'function') forceRenderAllEquations();
    HISTORY.saveState();
    return true;
  } catch (e) {
    console.error('updateSpecificPagesByNumber failed:', e);
    return false;
  }
}

// ===== UPDATE SECTION BY HEADING =====
async function updateSpecificSectionByHeading(targetHeading, newHtml) {
  const _lock = _beginScrollLock();
  try { return await _updateSpecificSectionByHeadingImpl(targetHeading, newHtml); }
  finally { _endScrollLock(_lock); }
}
async function _updateSpecificSectionByHeadingImpl(targetHeading, newHtml) {
  if (typeof targetHeading !== 'string' || !targetHeading.trim() || typeof newHtml !== 'string') {
    return false;
  }
  if (!docContainer) return false;

  const norm = (str) => String(str || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const target = norm(targetHeading);
  const headings = Array.from(docContainer.querySelectorAll('.doc-page-canvas h1, .doc-page-canvas h2, .doc-page-canvas h3'));
  let heading = headings.find(h => norm(h.textContent) === target);
  if (!heading) {
    const candidates = headings.map(h => ({ h, text: norm(h.textContent) }))
      .filter(x => x.text.length >= 3 && (x.text.includes(target) || target.includes(x.text)));
    heading = candidates.sort((a, b) => Math.abs(a.text.length - target.length) - Math.abs(b.text.length - target.length))[0]?.h || null;
  }
  if (!heading) return false;

  try {
    const level = Number(heading.tagName.substring(1));
    const ownerPage = heading.closest('.doc-page-canvas');
    if (!ownerPage) return false;

    let anchor = heading;
    while (anchor && anchor.parentNode !== ownerPage) anchor = anchor.parentNode;
    if (!anchor) return false;

    const startsNewSection = (node) => {
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      const m = /^H([1-3])$/.exec(node.tagName);
      if (m) return Number(m[1]) <= level;
      if (typeof node.querySelectorAll !== 'function') return false;
      return Array.from(node.querySelectorAll('h1, h2, h3')).some(h => Number(h.tagName[1]) <= level);
    };

    const nodes = [];
    let stop = false;
    const pages = Array.from(_getPages());
    const startPageIndex = pages.indexOf(ownerPage);
    if (startPageIndex < 0) return false;

    for (let pIdx = startPageIndex; pIdx < pages.length && !stop; pIdx++) {
      const page = pages[pIdx];
      const pageNodes = Array.from(page.childNodes);
      const begin = pIdx === startPageIndex ? pageNodes.indexOf(anchor) + 1 : 0;
      for (let i = begin; i < pageNodes.length; i++) {
        const node = pageNodes[i];
        if (startsNewSection(node)) { stop = true; break; }
        if (!(node.nodeType === Node.ELEMENT_NODE && node.classList.contains('page-footer-number'))) nodes.push(node);
      }
    }

    HISTORY.saveState();
    nodes.forEach(node => node.parentNode && node.parentNode.removeChild(node));

    const temp = document.createElement('div');
    temp.innerHTML = _prepareHTML(newHtml);
    const fragment = document.createDocumentFragment();
    Array.from(temp.childNodes).forEach(node => fragment.appendChild(node));

    anchor.parentNode.insertBefore(fragment, anchor.nextSibling);

    if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(docContainer);
    if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(docContainer);
    if (typeof paginateDocumentCanvas === 'function') await paginateDocumentCanvas();
    _syncExamDocumentClass(docContainer);
    _removeEmptyEditorPages();
    _removeTrailingEmptyPages();
    _fillBlankSolePageWithCoverPlaceholder();
    updatePageFooters();
    if (typeof forceRenderAllEquations === 'function') forceRenderAllEquations();
    HISTORY.saveState();
    return true;
  } catch (error) {
    console.error('updateSpecificSectionByHeading failed:', error);
    return false;
  }
}

// ===== PAGE OPERATIONS =====
function getSelectedPage() {
  if (!docContainer) return null;
  const pages = Array.from(_getPages());
  if (pages.length === 0) return null;
  if (window.APP_STATE && window.APP_STATE.selectedPage && docContainer.contains(window.APP_STATE.selectedPage)) {
    return window.APP_STATE.selectedPage;
  }
  const activeEl = document.activeElement;
  if (activeEl && activeEl.classList && activeEl.classList.contains('doc-page-canvas')) return activeEl;
  if (activeEl && activeEl.closest && activeEl.closest('.doc-page-canvas')) return activeEl.closest('.doc-page-canvas');
  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    const node = sel.getRangeAt(0).startContainer;
    if (node) {
      const page = node.nodeType === 3 ? node.parentElement.closest('.doc-page-canvas') : node.closest('.doc-page-canvas');
      if (page) return page;
    }
  }
  return pages[pages.length - 1];
}

function getPageIndex(page) {
  if (!docContainer) return -1;
  const pages = Array.from(_getPages());
  return pages.indexOf(page);
}

function addPageAfterCurrent() {
  const currentPage = getSelectedPage();
  if (!currentPage) {
    if (typeof displayToastNotification === 'function') displayToastNotification("কোনো পেজ বেছে নেওয়া হয়নি।");
    return;
  }
  HISTORY.saveState();
  const newPage = createNewPageAfter(currentPage);
  newPage.dataset.hardBreak = '1';
  newPage.focus();
  const range = document.createRange();
  range.selectNodeContents(newPage);
  range.collapse(true);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  updatePageFooters();
  if (typeof displayToastNotification === 'function') displayToastNotification("বর্তমান পেজের পরে নতুন পেজ যোগ হলো।");
  HISTORY.saveState();
}

async function removeCurrentPage() {
  const toast = msg => { if (typeof displayToastNotification === 'function') displayToastNotification(msg); };
  if (!docContainer) { toast('পেজ সরানো গেল না — লেখার জায়গাটা এখনো তৈরি হয়নি।'); return; }
  const pages = Array.from(_getPages());
  if (pages.length === 0) { toast('সরানোর মতো কোনো পেজ নেই।'); return; }
  if (pages.length <= 1) { toast('একমাত্র পেজটা সরানো যাবে না — আরেকটা পেজ যোগ করলে তবেই একটা সরানো যাবে।'); return; }
  const currentPage = getSelectedPage();
  if (!currentPage || !docContainer.contains(currentPage)) {
    toast('সরানোর জন্য আগে পেজটায় চাপ দিয়ে বেছে নাও।');
    return;
  }
  // In-app confirmation, not native confirm(): the native dialog is
  // auto-dismissed/invisible in some browsers, which made this button
  // look completely dead (no removal, no toast, no confirmation).
  const pageNo = getPageIndex(currentPage) + 1;
  let ok = false;
  try {
    ok = typeof window.paperlyConfirmDialog === 'function'
      ? await window.paperlyConfirmDialog(`${pageNo} নম্বর পেজটা সরাবে?`, 'সরানোর পর Ctrl+Z চেপে ফিরিয়ে আনতে পারবে।', 'পেজ সরাও')
      : confirm(`${pageNo} নম্বর পেজটা সরাবে? Ctrl+Z চেপে ফিরিয়ে আনতে পারবে।`);
  } catch (_) { toast('পেজ সরানোর জানালাটা খুললো না — আবার চেষ্টা করো।'); return; }
  if (!ok) { toast('পেজ সরানো বাতিল হলো।'); return; }
  // The page may have been rebuilt while the dialog was open.
  if (!docContainer.contains(currentPage) || Array.from(_getPages()).length <= 1) {
    toast('পেজটা আর সরানো গেল না — আবার চেষ্টা করো।');
    return;
  }
  HISTORY.saveState();
  const index = getPageIndex(currentPage);
  const nextPage = pages[index + 1] || pages[index - 1];
  currentPage.remove();
  if (nextPage) {
    nextPage.focus();
    const range = document.createRange();
    range.selectNodeContents(nextPage);
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  updatePageFooters();
  _removeTrailingEmptyPages();
  toast(`${index + 1} নম্বর পেজ সরানো হলো। ফিরিয়ে আনতে Ctrl+Z চাপ দাও।`);
  HISTORY.saveState();
}

async function paginateDocumentCanvas() {
  const currentHTML = getCanvasSnapshotHTML();
  if (!currentHTML) return;
  const tempSource = document.createElement('div');
  tempSource.innerHTML = _safeHTML(currentHTML);
  const nodes = flattenContentTopLevelNodes(tempSource);
  if (nodes.length > PAGINATION_CHUNK_SIZE * 2 && typeof paginateDocumentCanvasAsync === 'function') {
    await paginateDocumentCanvasAsync(currentHTML, true, true);
  } else {
    await setDocumentHTMLAndPaginate(currentHTML, true, true);
  }
  if (typeof displayToastNotification === 'function') displayToastNotification("📄 ডকুমেন্ট পেজে সাজানো হলো!");
}

// ===== PROGRESSIVE PAGINATE =====
const PAGINATE_COMPACT_MAX = 6;
let paginateCompactLevel = 0;
let _paginateProgressiveBusy = false;

function _setPaginateCompactLevel(n) {
  paginateCompactLevel = Math.max(0, Math.min(PAGINATE_COMPACT_MAX, n | 0));
  const root = document.documentElement;
  if (paginateCompactLevel > 0) root.setAttribute('data-paginate-compact', String(paginateCompactLevel));
  else root.removeAttribute('data-paginate-compact');
  document.querySelectorAll('[data-paginate-btn]').forEach(b => {
    // Stable label + fixed width: the toolbar must not jump as the level changes.
    b.textContent = 'সাজাও';
    b.style.minWidth = '64px';
    b.classList.toggle('paginate-active', paginateCompactLevel > 0);
    b.setAttribute('aria-label', paginateCompactLevel > 0
      ? `সাজাও (ঘনত্ব ${paginateCompactLevel}/${PAGINATE_COMPACT_MAX})` : 'সাজাও');
    b.title = paginateCompactLevel >= PAGINATE_COMPACT_MAX
      ? `সর্বোচ্চ ঘন করা হয়ে গেছে (${PAGINATE_COMPACT_MAX}/${PAGINATE_COMPACT_MAX}) — স্বাভাবিক ফাঁকে ফিরতে পাশের ↺ চাপ দাও`
      : 'ফাঁকা জায়গা পূরণ করে পেজ গোছায়; আবার চাপ দিলে আরও ঘন করে সাজায়' +
        (paginateCompactLevel > 0 ? ` (এখন ঘনত্ব ${paginateCompactLevel}/${PAGINATE_COMPACT_MAX})` : '');
  });
  // Reserve the reset button's slot (visibility, not display) so nothing shifts.
  document.querySelectorAll('[data-paginate-reset]').forEach(b => {
    b.classList.toggle('show', paginateCompactLevel > 0);
    b.style.display = 'inline-flex';
    b.style.visibility = paginateCompactLevel > 0 ? 'visible' : 'hidden';
    b.style.pointerEvents = paginateCompactLevel > 0 ? 'auto' : 'none';
    b.setAttribute('aria-hidden', paginateCompactLevel > 0 ? 'false' : 'true');
    b.tabIndex = paginateCompactLevel > 0 ? 0 : -1;
  });
}

async function _repaginateCurrentDocument() {
  const html = getCanvasSnapshotHTML();
  if (!html) return false;
  const tmp = document.createElement('div');
  tmp.innerHTML = _safeHTML(html);
  const nodes = flattenContentTopLevelNodes(tmp);
  if (nodes.length > PAGINATION_CHUNK_SIZE * 2 && typeof paginateDocumentCanvasAsync === 'function') {
    await paginateDocumentCanvasAsync(html, true, true);
  } else {
    await setDocumentHTMLAndPaginate(html, true, true);
  }
  return true;
}

const PAGINATE_COMPACT_LEVELS = {
  1: { fs: 12,   lh: 1.34, pmb: 6,   h1: 21, h1mb: 8, h2: 15.5, h2mt: 10, h2mb: 5,   h3: 12.5, h3mt: 8, h3mb: 3,   lmt: 5, lmb: 6, li: 2,   tm: 8, pad: '5px 7px', tf: 98, fz: 1 },
  2: { fs: 11.8, lh: 1.31, pmb: 5,   h1: 20, h1mb: 7, h2: 15,   h2mt: 8,  h2mb: 4,   h3: 12.5, h3mt: 7, h3mb: 3,   lmt: 4, lmb: 5, li: 1.5, tm: 7, pad: '4px 6px', tf: 96, fz: 0.97 },
  3: { fs: 11.5, lh: 1.28, pmb: 4.5, h1: 19, h1mb: 6, h2: 14.5, h2mt: 7,  h2mb: 3.5, h3: 12,   h3mt: 6, h3mb: 2.5, lmt: 3, lmb: 4, li: 1,   tm: 6, pad: '3px 6px', tf: 94, fz: 0.94 },
  4: { fs: 11.2, lh: 1.25, pmb: 4,   h1: 18, h1mb: 5, h2: 14,   h2mt: 6,  h2mb: 3,   h3: 12,   h3mt: 5, h3mb: 2,   lmt: 3, lmb: 3, li: 1,   tm: 5, pad: '3px 5px', tf: 92, fz: 0.90 },
  5: { fs: 10.8, lh: 1.22, pmb: 3,   h1: 17, h1mb: 4, h2: 13.5, h2mt: 5,  h2mb: 2.5, h3: 11.5, h3mt: 4, h3mb: 2,   lmt: 2, lmb: 2, li: 0.5, tm: 4, pad: '2px 4px', tf: 90, fz: 0.86 },
  6: { fs: 10.5, lh: 1.20, pmb: 2.5, h1: 16, h1mb: 4, h2: 13,   h2mt: 4,  h2mb: 2,   h3: 11.5, h3mt: 3, h3mb: 1.5, lmt: 2, lmb: 2, li: 0,   tm: 3, pad: '2px 4px', tf: 88, fz: 0.82 }
};

function getPaginateCompactLevel() { return paginateCompactLevel || 0; }

function getPaginateCompactCSS(scope) {
  const v = PAGINATE_COMPACT_LEVELS[paginateCompactLevel];
  if (!v) return '';
  const s = scope || '.pdf-page';
  return `
      ${s} { font-size:${v.fs}pt !important; }
      ${s} p { margin-bottom:${v.pmb}pt !important; line-height:${v.lh} !important; }
      ${s} li { margin-top:0 !important; margin-bottom:${v.li}pt !important; line-height:${v.lh} !important; }
      ${s} ul, ${s} ol { margin-top:${v.lmt}pt !important; margin-bottom:${v.lmb}pt !important; }
      ${s} h1 { font-size:${v.h1}pt !important; margin-bottom:${v.h1mb}pt !important; }
      ${s} h2 { font-size:${v.h2}pt !important; margin-top:${v.h2mt}pt !important; margin-bottom:${v.h2mb}pt !important; }
      ${s} h3 { font-size:${v.h3}pt !important; margin-top:${v.h3mt}pt !important; margin-bottom:${v.h3mb}pt !important; }
      ${s} table { margin:${v.tm}pt 0 !important; font-size:${v.tf}% !important; }
      ${s} table th, ${s} table td { padding:${v.pad} !important; }
      ${s} figure.figure-pro { zoom:${v.fz}; }
      ${paginateCompactLevel >= 3 ? `${s} p:not([style*="text-align"]) { text-align:justify; text-justify:inter-word; }` : ''}
  `;
}
window.getPaginateCompactCSS = getPaginateCompactCSS;
window.getPaginateCompactLevel = getPaginateCompactLevel;

// Re-runs the flow engine on the live pages: fills every avoidable gap, keeps
// headings with their text and keeps everything above the bottom margin.
function _fillGapsInPlace() {
  if (!docContainer) return 0;
  const marker = saveCaretPosition();
  let moves = 0;
  try {
    _enterPagination();
    moves = _flowUntilStable(4);
    _removeEmptyEditorPages();
    _removeTrailingEmptyPages();
    _syncVirtualRender();
    if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen();
  } catch (err) {
    console.warn('[fill gaps]', err);
  } finally {
    _exitPagination();
    restoreCaretPosition(marker);
  }
  if (moves > 0) {
    if (typeof forceRenderAllEquations === 'function') forceRenderAllEquations();
    if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
  }
  return moves;
}

async function paginateDocumentProgressive() {
  if (_paginateProgressiveBusy || !docContainer) return;
  // Explain once, before the first run: what it does and that it is reversible.
  let _sajaoSeen = false;
  try { _sajaoSeen = localStorage.getItem('paperly_sajao_explained_v1') === '1'; } catch (_) {}
  if (!_sajaoSeen) {
    const okGo = window.confirm(
      '“সাজাও” কী করে?\n\n' +
      '• পেজের ফাঁকা জায়গা পূরণ করে লেখা গুছিয়ে দেয়।\n' +
      '• আবার চাপ দিলে ধাপে ধাপে আরও ঘন করে সাজায় (পেজ কমতে পারে)।\n' +
      '• লেখা বদলায় না, শুধু সাজানো বদলায়।\n' +
      '• পাশের ↺ বোতামে স্বাভাবিক ফাঁকে ফিরতে পারবে।\n\n' +
      'এখন সাজাবে?');
    if (!okGo) return;
    try { localStorage.setItem('paperly_sajao_explained_v1', '1'); } catch (_) {}
  }
  const pagesOf = () => _getPages().length;
  const before = pagesOf();
  const wasMax = paginateCompactLevel >= PAGINATE_COMPACT_MAX;
  _paginateProgressiveBusy = true;
  document.querySelectorAll('[data-paginate-btn]').forEach(b => { b.disabled = true; });
  try {
    // Step 1 — cover the blank space that is still there (no reload, no font change).
    const filled = _fillGapsInPlace();
    if (filled > 0) {
      const afterFill = pagesOf();
      if (typeof displayToastNotification === 'function') {
        displayToastNotification(afterFill < before
          ? `📄 ফাঁকা জায়গা পূরণ হলো: ${before} → ${afterFill} পেজ`
          : '📄 ফাঁকা জায়গা পূরণ করে লেআউট গোছানো হলো');
      }
      return;
    }
    // Step 2 — nothing left to fill → compact a level further (previous behaviour).
    if (!wasMax) _setPaginateCompactLevel(paginateCompactLevel + 1);
    const ok = await _repaginateCurrentDocument();
    if (!ok) { _setPaginateCompactLevel(paginateCompactLevel - (wasMax ? 0 : 1)); return; }
    const after = pagesOf();
    if (typeof displayToastNotification === 'function') {
      const lvl = `${paginateCompactLevel}/${PAGINATE_COMPACT_MAX}`;
      displayToastNotification(wasMax
        ? `📄 সর্বোচ্চ সংকুচিত (${lvl}) — ${after} পেজ। আগের অবস্থায় ফিরতে ↺ চাপ দাও`
        : (after < before ? `📄 লেভেল ${lvl}: ${before} → ${after} পেজ` : `📄 লেভেল ${lvl}: ${after} পেজ, লেআউট আরও গোছানো হলো`));
    }
  } catch (err) {
    console.error('[paginateDocumentProgressive]', err);
    if (!wasMax && paginateCompactLevel > 0) _setPaginateCompactLevel(paginateCompactLevel - 1);
  } finally {
    _paginateProgressiveBusy = false;
    document.querySelectorAll('[data-paginate-btn]').forEach(b => { b.disabled = false; });
  }
}

async function resetPaginateCompact() {
  if (_paginateProgressiveBusy || paginateCompactLevel === 0) return;
  _paginateProgressiveBusy = true;
  try {
    _setPaginateCompactLevel(0);
    await _repaginateCurrentDocument();
    if (typeof displayToastNotification === 'function') displayToastNotification('📄 স্বাভাবিক লেআউটে ফেরানো হয়েছে');
  } finally { _paginateProgressiveBusy = false; }
}

window.paginateDocumentProgressive = paginateDocumentProgressive;
window.resetPaginateCompact = resetPaginateCompact;

// ===== GET PAGE RANGE CONTEXT =====
function convertBengaliDigitsToEnglish(str) {
  const bengaliDigits = '০১২৩৪৫৬৭৮৯';
  return str.replace(/[০-৯]/g, d => String(bengaliDigits.indexOf(d)));
}

function detectRequestedPageNumber(promptText) {
  if (!promptText) return null;
  const normalized = convertBengaliDigitsToEnglish(promptText);
  const patterns = [
    /\bpage\s*(?:number|no\.?|#)?\s*(\d+)\b/i,
    // number first: only with an explicit ordinal marker ("৩ নম্বর পেজ", "৩য় পেজ").
    // A bare "10 পেজের নোট" means "10 pages of notes", not "edit page 10".
    /(\d+)\s*(?:নম্বর|নং|য়|র্থ|তম|ম)\s*(?:পেজ|পৃষ্ঠা|পাতা)(?!\p{L})/u,
    /(?:পেজ|পৃষ্ঠা|পাতা)\s*(?:নম্বর|নং)?\s*(\d+)/
  ];
  for (const re of patterns) {
    const m = normalized.match(re);
    if (m && m[1]) {
      const n = parseInt(m[1], 10);
      if (n > 0) return n;
    }
  }
  return null;
}

function getPageRangeContext(pageNumber) {
  if (!docContainer) return null;
  const pages = Array.from(_getPages());
  const totalPages = pages.length;
  if (totalPages === 0 || pageNumber < 1 || pageNumber > totalPages) return null;
  const startIdx = Math.max(1, pageNumber - 1);
  const endIdx = Math.min(totalPages, pageNumber + 1);
  let contextString = '';
  for (let i = startIdx; i <= endIdx; i++) {
    const clone = pages[i - 1].cloneNode(true);
    clone.querySelectorAll('.page-footer-number').forEach(f => f.remove());
    const cleanHTML = typeof convertKatexSpansToLatexSource === 'function' ? convertKatexSpansToLatexSource(clone.innerHTML) : clone.innerHTML;
    contextString += `\n[PAGE ${i}${i === pageNumber ? ' — TARGET, EDIT THIS ONE' : ' — context only, do not rewrite'}]\n${cleanHTML}\n[/PAGE ${i}]\n`;
  }
  return { contextString, startIdx, endIdx, totalPages, targetPage: pageNumber };
}

function getMultiPageEditContext(pageNumbers) {
  if (!docContainer) return null;
  const pages = Array.from(_getPages());
  const totalPages = pages.length;
  const nums = [...new Set((pageNumbers || []).map(n => parseInt(n, 10)).filter(n => n >= 1 && n <= totalPages))].sort((a, b) => a - b);
  if (!nums.length) return null;
  const selected = new Set(nums);
  const contextAdded = new Set();
  let contextString = '';
  nums.forEach(n => {
    const clone = pages[n - 1].cloneNode(true);
    clone.querySelectorAll('.page-footer-number').forEach(f => f.remove());
    const cleanHTML = typeof convertKatexSpansToLatexSource === 'function' ? convertKatexSpansToLatexSource(clone.innerHTML) : clone.innerHTML;
    contextString += `\n[PAGE ${n} — TARGET, EDIT ONLY THIS PAGE]\n${cleanHTML}\n[/PAGE ${n}]\n`;
    for (const neighbor of [n - 1, n + 1]) {
      if (neighbor >= 1 && neighbor <= totalPages && !selected.has(neighbor) && !contextAdded.has(neighbor)) {
        contextAdded.add(neighbor);
        const nc = pages[neighbor - 1].cloneNode(true);
        nc.querySelectorAll('.page-footer-number').forEach(f => f.remove());
        contextString += `\n[PAGE ${neighbor} — CONTEXT ONLY, DO NOT MODIFY]\n${typeof convertKatexSpansToLatexSource === 'function' ? convertKatexSpansToLatexSource(nc.innerHTML) : nc.innerHTML}\n[/PAGE ${neighbor}]\n`;
      }
    }
  });
  return { contextString, totalPages, targetPages: nums };
}

// ===== GET EXISTING HEADINGS =====
function getExistingHeadings(options = {}) {
  const { unique = true } = options;
  if (!docContainer) return [];
  const headings = [];
  const pages = Array.from(_getPages());
  pages.forEach(page => {
    page.querySelectorAll('h1, h2, h3').forEach(h => {
      const t = h.textContent.trim();
      if (t) headings.push(t);
    });
  });
  if (!unique) return headings;
  const seen = new Set();
  return headings.filter(h => {
    const key = h.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function checkForDuplicateHeadings() {
  const headings = getExistingHeadings({ unique: false });
  const seen = new Map();
  headings.forEach(h => {
    const key = h.toLowerCase();
    seen.set(key, (seen.get(key) || 0) + 1);
  });
  const duplicates = [];
  for (const [key, count] of seen.entries()) {
    if (count > 1) {
      const original = headings.find(h => h.toLowerCase() === key);
      duplicates.push(original);
    }
  }
  if (duplicates.length > 0) {
    const msg = `⚠️ একই নামের অংশ একাধিকবার থাকতে পারে: "${duplicates.slice(0, 3).join('", "')}"${duplicates.length > 3 ? ' আরও আছে' : ''} — একটু দেখে নাও।`;
    if (typeof displayToastNotification === 'function') displayToastNotification(msg);
  }
}

// ===== DOCUMENT PROFESSIONALIZATION =====
function professionalizeDocumentHTML(rawHtml) {
  if (!rawHtml) return '';
  const temp = document.createElement('div');
  temp.innerHTML = _safeHTML(rawHtml);
  if (typeof stripEmojiFromNode === 'function') stripEmojiFromNode(temp);
  if (typeof cleanupEmptyVisualContainers === 'function') cleanupEmptyVisualContainers(temp);
  if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(temp);
  return temp.innerHTML;
}

// ===== EXECUTE EDITOR COMMAND =====
function _editorSelectionInPage() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
  const node = sel.anchorNode;
  const el = node && node.nodeType === 3 ? node.parentElement : node;
  return (el && el.closest && el.closest('.doc-page-canvas')) ? sel : null;
}
function _toastSelectFirst(what) {
  if (typeof displayToastNotification === 'function') {
    displayToastNotification(`আগে লেখাটা সিলেক্ট করো, তারপর ${what} চাপ দাও।`);
  }
}
function _restoreSavedEditorSelection() {
  if (!_savedEditorSelectionRange) return false;
  if (!(_savedEditorSelectionRange.startContainer.isConnected &&
        _savedEditorSelectionRange.endContainer.isConnected)) {
    _savedEditorSelectionRange = null;
    return false;
  }
  const anchorNode = _savedEditorSelectionRange.startContainer;
  const anchorEl = anchorNode.nodeType === 3 ? anchorNode.parentNode : anchorNode;
  const page = anchorEl && anchorEl.closest ? anchorEl.closest('.doc-page-canvas') : null;
  if (!page) { _savedEditorSelectionRange = null; return false; }
  try { page.focus({ preventScroll: true }); } catch (_) { page.focus(); }
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(_savedEditorSelectionRange.cloneRange());
  return true;
}
// Size combo / text-color picker used to rely on execCommand alone:
// with the selection lost to the select/native color dialog (or no
// selection at all) it silently did nothing. Apply these as explicit
// inline styles on the (restored) selection, and always give feedback.
function _applyInlineStyleToSelection(prop, value, label) {
  if (!_editorSelectionInPage()) _restoreSavedEditorSelection();
  const sel = _editorSelectionInPage();
  if (!sel) { _toastSelectFirst(label); return false; }
  const range = sel.getRangeAt(0).cloneRange();
  const rootNode = range.commonAncestorContainer;
  const rootEl = rootNode.nodeType === 3 ? rootNode.parentElement : rootNode;
  if (!rootEl) { _toastSelectFirst(label); return false; }
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode: node => (node.nodeValue && range.intersectsNode(node))
      ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
  });
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  const wrapped = [];
  textNodes.forEach(node => {
    let start = node === range.startContainer ? range.startOffset : 0;
    let end = node === range.endContainer ? range.endOffset : node.nodeValue.length;
    if (end <= start) return;
    let segment = node;
    if (end < segment.nodeValue.length) segment.splitText(end);
    if (start > 0) segment = segment.splitText(start);
    if (!segment.nodeValue) return;
    const span = document.createElement('span');
    span.className = 'paperly-inline-format';
    span.style.setProperty(prop, value, 'important');
    segment.parentNode.insertBefore(span, segment);
    span.appendChild(segment);
    wrapped.push(span);
  });
  if (!wrapped.length) {
    if (typeof displayToastNotification === 'function') {
      displayToastNotification('এই সিলেকশনে ' + label + ' বসানো গেল না — লেখাটা সিলেক্ট করে আবার চেষ্টা করো।');
    }
    return false;
  }
  try {
    const next = document.createRange();
    next.setStartBefore(wrapped[0]);
    next.setEndAfter(wrapped[wrapped.length - 1]);
    sel.removeAllRanges();
    sel.addRange(next);
    _savedEditorSelectionRange = next.cloneRange();
  } catch (_) { /* styling already applied */ }
  updateToolbarButtonStates();
  debouncedAutoSaveAndPaginate();
  if (typeof displayToastNotification === 'function') {
    displayToastNotification(label + ' বসানো হলো।');
  }
  return true;
}
function executeEditorCommand(command, value = null) {
  const NEEDS_SELECTION = { bold: 'মোটা (B)', italic: 'বাঁকা (I)', underline: 'নিচে দাগ (U)', removeFormat: 'ফরম্যাট মুছো', fontName: 'ফন্ট', fontSize: 'লেখার আকার', foreColor: 'লেখার রঙ', hiliteColor: 'হাইলাইটের রঙ' };
  if (command === 'fontSize') {
    const legacyPx = { '1': 10, '2': 13, '3': 16, '4': 18, '5': 24, '6': 32, '7': 48 };
    const px = legacyPx[String(value)] || Math.max(8, Math.min(96, parseFloat(value) || 16));
    return _applyInlineStyleToSelection('font-size', px + 'px', 'লেখার আকার');
  }
  if (command === 'foreColor') return _applyInlineStyleToSelection('color', String(value || ''), 'লেখার রঙ');
  if (command === 'hiliteColor') return _applyInlineStyleToSelection('background-color', String(value || ''), 'হাইলাইটের রঙ');
  if (command === 'fontName') return _applyInlineStyleToSelection('font-family', String(value || ''), 'ফন্ট');
  if (!_editorSelectionInPage()) _restoreSavedEditorSelection();
  if (NEEDS_SELECTION[command] && !_editorSelectionInPage()) { _toastSelectFirst(NEEDS_SELECTION[command]); return false; }
  const ok = document.execCommand(command, false, value);
  if (!ok && typeof displayToastNotification === 'function') {
    displayToastNotification('এটা এখন করা গেল না — লেখাটা সিলেক্ট করে আবার চেষ্টা করো।');
  }
  updateToolbarButtonStates();
  debouncedAutoSaveAndPaginate();
  return ok;
}

// ===== KEEP DOCUMENT SELECTION ALIVE WHEN CLICKING RIBBON BUTTONS =====
(function setupToolbarSelectionPreservation() {
  const toolbar = document.getElementById('editor-toolbar');
  if (!toolbar) return;
  toolbar.addEventListener('mousedown', (e) => {
    const btn = e.target.closest('button');
    if (btn) { e.preventDefault(); return; }
    // Font/size/heading selects: remember the editor range before the
    // select steals focus, restore it (capture phase) before onchange runs.
    if (e.target.closest('select') || e.target.closest('input[type="color"]')) saveEditorSelectionForColorPicker();
  });
  toolbar.addEventListener('focusin', (e) => {
    if (e.target.closest && (e.target.closest('select') || e.target.closest('input[type="color"]'))) saveEditorSelectionForColorPicker();
  });
  toolbar.addEventListener('change', (e) => {
    if (e.target.closest && (e.target.closest('select') || e.target.closest('input[type="color"]'))) _restoreSavedEditorSelection();
  }, true);
})();

// ===== COLOR PICKER SELECTION FIX =====
let _savedEditorSelectionRange = null;

function saveEditorSelectionForColorPicker() {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) { _savedEditorSelectionRange = null; return; }
  const range = selection.getRangeAt(0);
  const container = range.startContainer.nodeType === 3 ? range.startContainer.parentNode : range.startContainer;
  const page = container && container.closest ? container.closest('.doc-page-canvas') : null;
  _savedEditorSelectionRange = page ? range.cloneRange() : null;
}

function applyColorCommand(command, value) {
  _restoreSavedEditorSelection();
  const ok = executeEditorCommand(command, value);
  if (!ok) _savedEditorSelectionRange = null;
  return ok;
}
window.saveEditorSelectionForColorPicker = saveEditorSelectionForColorPicker;
window.applyColorCommand = applyColorCommand;

// ===== INCREMENTAL FONT SIZE (A+ / A-) =====
const FONT_SIZE_STEP_PX = 2;
const FONT_SIZE_MIN_PX = 8;
const FONT_SIZE_MAX_PX = 96;

function stepSelectedFontSize(deltaPx) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !_editorSelectionInPage()) {
    _toastSelectFirst(deltaPx > 0 ? 'A+' : 'A−');
    return;
  }
  const range = selection.getRangeAt(0);
  const anchorNode = range.startContainer;
  const anchorEl = anchorNode.nodeType === 3 ? anchorNode.parentElement : anchorNode;
  const page = anchorEl && anchorEl.closest ? anchorEl.closest('.doc-page-canvas') : null;
  if (!page) return;

  const currentPx = parseFloat(getComputedStyle(anchorEl).fontSize) || 12;
  const targetPx = Math.max(FONT_SIZE_MIN_PX, Math.min(FONT_SIZE_MAX_PX, Math.round(currentPx + deltaPx)));

  document.execCommand('styleWithCSS', false, false);
  document.execCommand('fontSize', false, '7');
  try { document.execCommand('styleWithCSS', false, true); } catch (_) { /* restore default */ }
  Array.from(page.querySelectorAll('font[size="7"]')).forEach(el => {
    el.removeAttribute('size');
    el.style.fontSize = targetPx + 'px';
  });

  updateToolbarButtonStates();
  debouncedAutoSaveAndPaginate();
}

function increaseSelectedFontSize() { stepSelectedFontSize(FONT_SIZE_STEP_PX); }
function decreaseSelectedFontSize() { stepSelectedFontSize(-FONT_SIZE_STEP_PX); }
window.increaseSelectedFontSize = increaseSelectedFontSize;
window.decreaseSelectedFontSize = decreaseSelectedFontSize;

const _toolbarBtnCache = {};
function updateToolbarButtonStates() {
  ['bold', 'italic', 'underline', 'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull'].forEach(cmd => {
    let btn = _toolbarBtnCache[cmd];
    if (!btn || !btn.isConnected) btn = _toolbarBtnCache[cmd] = document.getElementById('btn-' + cmd);
    let active = false;
    try { active = document.queryCommandState(cmd); } catch (_) { /* unsupported */ }
    if (btn) btn.classList.toggle('active', active);
  });
}
// ONE selectionchange handler for the whole editor (toolbar buttons +
// font/size/heading sync registered by the UX pass below). Throttled to
// ~100 ms; collapsed-caret typing only syncs on the trailing edge.
if (docContainer) {
  let _selSyncTimer = null;
  let _selSyncLast = 0;
  const runSelSync = () => {
    _selSyncTimer = null;
    _selSyncLast = Date.now();
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !docContainer.contains(sel.anchorNode)) return;
    updateToolbarButtonStates();
    if (typeof window.__editorToolbarSync === 'function') window.__editorToolbarSync();
  };
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !docContainer.contains(sel.anchorNode)) return;
    const wait = Math.max(0, _selSyncLast + 100 - Date.now());
    if (!sel.isCollapsed && wait === 0) { runSelSync(); return; }
    if (_selSyncTimer) return;
    _selSyncTimer = setTimeout(runSelSync, Math.max(wait, sel.isCollapsed ? 120 : 0));
  });
}

// ===== DIAGRAM CANDIDATES =====
function getDiagramCandidates(pageContext = null) {
  if (!docContainer) return [];
  let roots = [];
  const pages = Array.from(_getPages());
  if (pageContext && Number.isFinite(pageContext.targetPage)) {
    const page = pages[pageContext.targetPage - 1];
    if (page) roots = Array.from(page.querySelectorAll('.fc-wrapper, .figure-pro'));
  }
  if (!roots.length) roots = Array.from(docContainer.querySelectorAll('.fc-wrapper, .figure-pro'));
  return roots.map((el, index) => {
    const title = el.querySelector('.fc-title, .figure-title, .figure-caption')?.textContent?.trim() || `Diagram ${index + 1}`;
    const ownerPage = el.closest('.doc-page-canvas');
    const pageNumber = ownerPage ? pages.indexOf(ownerPage) + 1 : null;
    let heading = '';
    let n = el.previousElementSibling;
    while (n) {
      if (/^H[1-3]$/.test(n.tagName)) { heading = n.textContent.trim(); break; }
      n = n.previousElementSibling;
    }
    return { index, title, pageNumber, heading, html: el.outerHTML, element: el };
  });
}

function extractDiagramWrapperFromAIHTML(rawHtml) {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const temp = document.createElement('div');
  temp.innerHTML = _safeHTML(rawHtml.trim());
  const wrapper = temp.querySelector('.fc-wrapper, .figure-pro');
  if (wrapper) return wrapper.outerHTML;
  const svg = temp.querySelector('svg');
  if (svg) {
    const wrap = document.createElement('div');
    wrap.className = 'fc-wrapper';
    wrap.innerHTML = '<div class="fc-svg-wrapper"></div>';
    wrap.querySelector('.fc-svg-wrapper').appendChild(svg);
    return wrap.outerHTML;
  }
  return '';
}

async function replaceExistingDiagramBlock(targetElement, newHtml) {
  const wrapperHTML = extractDiagramWrapperFromAIHTML(newHtml);
  if (!targetElement || !wrapperHTML || !targetElement.parentNode) return false;
  const temp = document.createElement('div');
  temp.innerHTML = _prepareHTML(wrapperHTML);
  const replacement = temp.querySelector('.fc-wrapper, .figure-pro');
  if (!replacement) return false;
  targetElement.parentNode.replaceChild(replacement, targetElement);
  if (typeof cleanupEmptyVisualContainers === 'function') cleanupEmptyVisualContainers(docContainer);
  if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(docContainer);
  if (typeof autoFitDiagramTextToNodes === 'function') autoFitDiagramTextToNodes(docContainer);
  if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(docContainer);
  if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(docContainer);
  await paginateDocumentCanvas();
  updatePageFooters();
  _removeTrailingEmptyPages();
  if (typeof forceRenderAllEquations === 'function') forceRenderAllEquations();
  return true;
}

function rankDiagramCandidatesForPrompt(candidates, promptText, pageContext = null) {
  const p = String(promptText || '').toLowerCase();
  const tokens = p.split(/[^\p{L}\p{N}]+/u).filter(t => t.length >= 3);
  return candidates.map((d, i) => {
    let score = 0;
    if (pageContext && d.pageNumber === pageContext.targetPage) score += 1000;
    const hay = `${d.title} ${d.heading}`.toLowerCase();
    tokens.forEach(t => { if (hay.includes(t)) score += 20; });
    if (/diagram|figure|flowchart|concept map|mind map|schematic|chart|চিত্র|ডায়াগ্রাম|ডায়াগ্রাম|ফিগার|ফ্লোচার্ট/i.test(p)) score += 5;
    score -= i * 0.01;
    return { ...d, _score: score };
  }).sort((a, b) => b._score - a._score);
}

function validateDiagramReplacementAgainstOriginal(originalHtml, replacementHtml, promptText) {
  const tempOld = document.createElement('div');
  const tempNew = document.createElement('div');
  tempOld.innerHTML = _safeHTML(originalHtml || '');
  tempNew.innerHTML = _safeHTML(replacementHtml || '');
  const newSvg = tempNew.querySelector('svg');
  if (!newSvg) return { ok: false, reason: 'replacement has no SVG' };
  const oldLabels = Array.from(tempOld.querySelectorAll('svg text, .fc-node-text, .fc-node-note')).map(x => x.textContent.trim()).filter(Boolean);
  const newText = (newSvg.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const explicitChange = /(?:rename|change label|replace label|remove node|delete node|change value|নাম বদল|লেবেল বদল|মুছে|বাদ)/i.test(promptText || '');
  if (!explicitChange && oldLabels.length >= 3) {
    const preserved = oldLabels.filter(t => newText.includes(t.replace(/\s+/g, ' ').toLowerCase())).length;
    const ratio = preserved / oldLabels.length;
    if (ratio < 0.65) return { ok: false, reason: `only ${Math.round(ratio * 100)}% of original labels preserved` };
  }
  return { ok: true };
}

function isDiagramEditRequest(promptText, intentPayload) {
  return false;
}

// ===== BEAUTIFY HELPERS =====
function textContentLengthFromHTML(html) {
  const t = document.createElement('div');
  t.innerHTML = _safeHTML(html || '');
  return (t.textContent || '').replace(/\s+/g, ' ').trim().length;
}

function beautifyOutputLooksSafe(sourceHtml, outputHtml) {
  if (!outputHtml || !String(outputHtml).trim()) return false;
  const srcText = textContentLengthFromHTML(sourceHtml);
  const outText = textContentLengthFromHTML(outputHtml);
  if (srcText < 120) return outText > 0;
  return outText >= Math.floor(srcText * 0.82);
}

function extractBeautifyHtmlFromAIResponse(rawContent) {
  if (!rawContent) return '';
  const parsed = typeof safeParseAIJson === 'function' ? safeParseAIJson(rawContent, null) : null;
  const _candidate = parsed && typeof parsed.html_content === 'string' ? parsed.html_content
    : (parsed && typeof parsed.content === 'string' ? parsed.content : '');
  if (_candidate.trim()) {
    const _u = typeof paperlyUnwrapAiEnvelope === 'function' ? paperlyUnwrapAiEnvelope(_candidate) : { ok: true, text: _candidate };
    return _u.ok ? _u.text.trim() : '';
  }
  const m = String(rawContent).match(/"html_content"\s*:\s*"((?:\\.|[^"\\])*)"/);
  if (m && m[1]) {
    try {
      return JSON.parse('"' + m[1] + '"');
    } catch (_) {
      return m[1].replace(/\\(u[0-9a-fA-F]{4}|["\\\/bfnrt])/g, (full, k) => {
        switch (k[0]) {
          case 'n': return '\n';
          case 'r': return '';
          case 't': return '\t';
          case 'b': return '\b';
          case 'f': return '\f';
          case 'u': return String.fromCharCode(parseInt(k.slice(1), 16));
          default: return k;
        }
      });
    }
  }
  // Truncated JSON (finishReason === 'length'): the closing quote is missing, so the
  // regex above cannot match. Salvage the partial html_content string instead.
  const _raw = String(rawContent);
  const _open = _raw.match(/"html_content"\s*:\s*"/);
  if (_open) {
    let part = _raw.slice(_open.index + _open[0].length);
    const _bs = part.match(/\\+$/);
    if (_bs && _bs[0].length % 2 === 1) part = part.slice(0, -1);      // cut mid-escape
    part = part.replace(/\\u[0-9a-fA-F]{0,3}$/, '');                  // cut mid-\uXXXX
    part = part.replace(/"\s*}\s*$/, '');                             // stray closing of the object
    let decoded;
    try {
      decoded = JSON.parse('"' + part + '"');
    } catch (_) {
      decoded = part.replace(/\\(u[0-9a-fA-F]{4}|["\\\/bfnrt])/g, (full, k) => {
        switch (k[0]) {
          case 'n': return '\n';
          case 'r': return '';
          case 't': return '\t';
          case 'b': return '\b';
          case 'f': return '\f';
          case 'u': return String.fromCharCode(parseInt(k.slice(1), 16));
          default: return k;
        }
      });
    }
    return decoded.trim();
  }
  const trimmed = _raw.trim();
  const unfenced = trimmed.replace(/^```(?:json|html)?\s*/i, '').replace(/\s*```$/i, '').trim();
  // Never hand raw JSON back as if it were HTML.
  if (/^[\[{]/.test(unfenced)) return '';
  if (/<(?:h[1-6]|p|div|table|ul|ol|section)\b/i.test(unfenced)) {
    return unfenced;
  }
  return '';
}

function localBeautifyHTML(rawHtml) {
  if (!rawHtml) return '';
  const temp = document.createElement('div');
  temp.innerHTML = _safeHTML(rawHtml);

  if (typeof stripEmojiFromNode === 'function') stripEmojiFromNode(temp);
  if (typeof cleanupEmptyVisualContainers === 'function') cleanupEmptyVisualContainers(temp);

  temp.querySelectorAll('p, div, li, h1, h2, h3, h4').forEach(el => {
    if (!(el.textContent || '').trim() && !_elementHasVisualContent(el) && !el.querySelector('br, hr, .manual-page-break, .blank-page-spacer')) {
      const decorative = el.classList.contains('manual-page-break') || el.classList.contains('blank-page-spacer') ||
        _isDesignedBoxBlock(el) || /border|background|height/i.test(el.getAttribute('style') || '');
      if (!decorative) el.remove();
    }
  });

  temp.querySelectorAll('p > h1, p > h2, p > h3, p > h4').forEach(h => {
    const parent = h.parentElement;
    if (parent) parent.parentNode.insertBefore(h, parent);
  });

  temp.querySelectorAll('table').forEach(table => {
    table.style.width = table.style.width || '100%';
    table.style.borderCollapse = 'collapse';
    const _hasBorders = table.hasAttribute('border') || !!table.style.border || !!table.querySelector('[style*="border"]');
    table.querySelectorAll('th, td').forEach(cell => {
      if (!_hasBorders && !cell.style.border) cell.style.border = '1px solid #cbd5e1';
      if (!cell.style.padding) cell.style.padding = '6px 8px';
    });
  });

  temp.querySelectorAll('ul, ol').forEach(list => {
    if (!list.style.margin) list.style.margin = '8px 0 12px 1.2em';
  });

  if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(temp);
  if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(temp);

  return temp.innerHTML;
}

function getBeautifySourceHTML() {
  if (!docContainer) return '';
  const parts = [];
  Array.from(_getPages()).forEach(page => {
    const clone = page.cloneNode(true);
    clone.querySelectorAll('.page-footer-number').forEach(f => f.remove());
    if (typeof stripEmojiFromNode === 'function') stripEmojiFromNode(clone);
    let html = clone.innerHTML || '';
    if (typeof convertKatexSpansToLatexSource === 'function') {
      html = convertKatexSpansToLatexSource(html);
    }
    const textLen = (clone.textContent || '').replace(/\s+/g, ' ').trim().length;
    if (textLen >= 2 || _elementHasVisualContent(clone)) {
      parts.push(html);
    }
  });
  return parts.join('\n');
}

function getBeautifyMaxTokens() {
  if (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.PDF_TOKEN_BUDGETS) {
    const b = APP_CONFIG.PDF_TOKEN_BUDGETS;
    return b.BEAUTIFY || b.LONG_DIRECT || b.DEFAULT_SINGLE || 64000;
  }
  return 64000;
}

function detectOutputLanguageEditor(promptText) {
  // Count only visible text: tag and attribute names are Latin letters and skew the result.
  const text = (promptText || '').toString()
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, ' ');
  if (/\b(in\s+english|everything\s+(should\s+be\s+)?in\s+english|english\s+only|reply\s+in\s+english|write\s+in\s+english)\b/i.test(text)) return 'en';
  if (/(বাংলায়|বাংলা\s*ভাষায়)/i.test(text)) return 'bn';
  const bengaliChars = (text.match(/[\u0980-\u09FF]/g) || []).length;
  const latinChars = (text.match(/[a-zA-Z]/g) || []).length;
  return bengaliChars > latinChars ? 'bn' : 'en';
}

// ===== DETECT BROKEN PAGES =====
function getBrokenPages(opts = {}) {
  const includeEmpty = opts.includeEmpty !== false;
  const container = docContainer || document.getElementById('document-view-container');
  if (!container) return [];
  const pages = Array.from(container.querySelectorAll('.doc-page-canvas'));
  const brokenIndices = [];
  pages.forEach((page, index) => {
    const brokenEquations = typeof findBrokenEquations === 'function' ? findBrokenEquations(page) : [];
    const hasBrokenKatex = page.querySelectorAll('.katex-eq.katex-render-failed, .katex-eq[data-render-pending="true"]').length > 0;
    const isEmpty = includeEmpty && pages.length > 1 && !pageHasContent(page);
    if (brokenEquations.length > 0 || hasBrokenKatex || isEmpty) {
      brokenIndices.push(index);
    }
  });
  return brokenIndices;
}

// ===== FIX BROKEN PAGES WITH AI =====
async function fixBrokenPagesWithAI(pageIndices, modelsUsedSet) {
  const container = document.getElementById('document-view-container');
  if (!container || !pageIndices.length) return false;
  const pages = Array.from(container.querySelectorAll('.doc-page-canvas'));

  const pageData = pageIndices.filter(idx => Number.isInteger(idx) && pages[idx]).map(idx => {
    const page = pages[idx];
    const clone = page.cloneNode(true);
    clone.querySelectorAll('.page-footer-number').forEach(f => f.remove());
    let html = clone.innerHTML;
    if (typeof convertKatexSpansToLatexSource === 'function') html = convertKatexSpansToLatexSource(html);
    return { index: idx, html, originalPage: page };
  });
  if (!pageData.length) return false;

  const prompt =
    `You are an expert LaTeX/KaTeX error fixer. The following are specific pages from a document that contain rendering errors (failed equations, malformed LaTeX, or empty content).
Your task is to correct ONLY the LaTeX/KaTeX syntax and ensure all equations render properly.
Preserve ALL other content, text, structure, and formatting exactly as-is. Do not add, remove, or modify any non-LaTeX content.
For each page, return the corrected HTML.
Output MUST be a JSON array where each element has "page_index" (0-based index) and "fixed_html" (the corrected HTML fragment for that page).
Example: [{"page_index":0,"fixed_html":"<p>Corrected content...</p>"}]
Return ONLY the JSON array, no other text.`;

  let userContent = `Fix the following pages:\n\n`;
  pageData.forEach(({ index, html }) => {
    userContent += `--- PAGE ${index + 1} (index ${index}) ---\n${html}\n\n`;
  });

  try {
    const result = await callAIAPI([
      { role: 'system', content: prompt },
      { role: 'user', content: userContent }
    ], { forceJson: true, modelsUsedSet: modelsUsedSet });

    const parsed = safeParseAIJson(result.content, null);
    if (!parsed || !Array.isArray(parsed)) {
      console.warn('AI response for fixBrokenPages was not a valid JSON array.');
      return false;
    }

    HISTORY.saveState();
    let applied = 0;
    for (const item of parsed) {
      const idx = parseInt(item.page_index, 10);
      if (isNaN(idx) || idx < 0 || idx >= pages.length) continue;
      const fixedHtml = item.fixed_html;
      if (typeof fixedHtml !== 'string' || !fixedHtml.trim()) continue;
      const pageNum = idx + 1;
      const success = updateSpecificPageByNumber(pageNum, fixedHtml, { saveHistory: false });
      if (success) applied++;
    }

    if (applied > 0) {
      HISTORY.saveState();
      if (typeof displayToastNotification === 'function') {
        displayToastNotification(`✅ AI দিয়ে ${applied}টা পেজ ঠিক করা হলো।`);
      }
      return true;
    } else {
      if (typeof displayToastNotification === 'function') {
        displayToastNotification('⚠️ AI কোনো নষ্ট পেজ ঠিক করতে পারল না।');
      }
      return false;
    }
  } catch (error) {
    console.error('fixBrokenPagesWithAI error:', error);
    if (typeof displayToastNotification === 'function') {
      displayToastNotification('পেজ ঠিক করতে সমস্যা: ' + (error.message || 'অজানা সমস্যা'));
    }
    return false;
  }
}

// ===== BEAUTIFY DOCUMENT =====
async function beautifyDocument(options = {}) {
  const currentFullHTML = typeof getCanvasSnapshotHTML === 'function' ? getCanvasSnapshotHTML() : '';
  if (!currentFullHTML) {
    if (typeof displayToastNotification === 'function') displayToastNotification('⚠️ ডকুমেন্ট খালি।');
    return;
  }
  if (window.APP_STATE && window.APP_STATE.isAIGenerating && !options.allowDuringAIGeneration) {
    if (typeof displayToastNotification === 'function') displayToastNotification('⏳ চলতি AI-এর কাজটা শেষ হওয়া পর্যন্ত একটু অপেক্ষা করো।');
    return;
  }

  let hasAIModel = false;
  try {
    if (typeof getActiveAIModel === 'function') hasAIModel = !!getActiveAIModel();
  } catch (_) {}

  const requestSessionId = window.APP_STATE?.activeSessionId;
  if (window.APP_STATE) window.APP_STATE.isAIGenerating = true;
  const sendBtn = document.getElementById('send-message-btn');
  if (sendBtn) sendBtn.disabled = true;
  const isMonochromeMode = document.body.classList.contains('photocopy-mode');
  const modelsUsed = new Set();

  const applyResult = async (html, toastMsg, chatMsg) => {
    if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
    if (typeof setDocumentHTMLAndPaginate === 'function') await setDocumentHTMLAndPaginate(html, false);
    if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
    if (typeof ProgressUI !== 'undefined' && ProgressUI.finish) ProgressUI.finish();
    setTimeout(() => { if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide(); }, 150);
    if (toastMsg && typeof displayToastNotification === 'function') displayToastNotification(toastMsg);
    if (chatMsg && typeof appendChatMessageToUI === 'function') appendChatMessageToUI('ai', chatMsg);
  };

  // An ordinary empty page is not a rendering fault: only broken equations / KaTeX
  // trigger the repair-and-return path, so the real beautify still runs otherwise.
  let brokenIndices = [];
  try {
    brokenIndices = getBrokenPages({ includeEmpty: false });
  } catch (scanErr) {
    console.warn('[beautifyDocument] broken-page scan failed:', scanErr);
  }

  if (hasAIModel && brokenIndices.length > 0) {
    try {
      if (typeof ProgressUI !== 'undefined' && ProgressUI.show) {
        ProgressUI.show('নষ্ট পেজ ঠিক করা হচ্ছে...', `${brokenIndices.length}টা পেজে দেখানোর সমস্যা পাওয়া গেছে।`);
        ProgressUI.startAutoEstimate(8);
      }
      const fixed = await fixBrokenPagesWithAI(brokenIndices, modelsUsed);
      if (fixed) {
        const afterFixHTML = typeof getCanvasSnapshotHTML === 'function' ? getCanvasSnapshotHTML() : '';
        if (afterFixHTML) {
          const localPolished = localBeautifyHTML(afterFixHTML);
          if (localPolished && localPolished !== afterFixHTML) {
            if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
            if (typeof setDocumentHTMLAndPaginate === 'function') await setDocumentHTMLAndPaginate(localPolished, false);
          }
        }
        if (typeof ProgressUI !== 'undefined' && ProgressUI.finish) ProgressUI.finish();
        setTimeout(() => { if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide(); }, 300);
        if (typeof displayToastNotification === 'function') {
          displayToastNotification('✅ নষ্ট পেজ ঠিক করে নিজে নিজে গোছানো হলো।');
        }
        if (typeof appendChatMessageToUI === 'function') {
          appendChatMessageToUI('ai', `✅ দেখানোর সমস্যাওয়ালা ${brokenIndices.length}টা পেজ ঠিক করে নিজে নিজে গোছানো হলো।`);
        }
        if (window.APP_STATE) window.APP_STATE.isAIGenerating = false;
        if (sendBtn) sendBtn.disabled = false;
        return;
      } else {
        if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide();
        const localPolished = localBeautifyHTML(currentFullHTML);
        if (localPolished && localPolished !== currentFullHTML) {
          if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
          if (typeof setDocumentHTMLAndPaginate === 'function') await setDocumentHTMLAndPaginate(localPolished, false);
          if (typeof displayToastNotification === 'function') {
            displayToastNotification('✅ নিজে নিজে গোছানো হলো (AI দিয়ে ঠিক করা যায়নি)।');
          }
          if (typeof appendChatMessageToUI === 'function') {
            appendChatMessageToUI('ai', '⚠️ AI দিয়ে ঠিক করা যায়নি; শুধু নিজে নিজে গোছানো হলো।');
          }
        } else {
          if (typeof displayToastNotification === 'function') {
            displayToastNotification('⚠️ কোনো বদল হয়নি – নষ্ট পেজগুলো ঠিক করা যায়নি।');
          }
        }
        if (window.APP_STATE) window.APP_STATE.isAIGenerating = false;
        if (sendBtn) sendBtn.disabled = false;
        return;
      }
    } catch (brokenErr) {
      console.error('[beautifyDocument] broken-page repair failed:', brokenErr);
      if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide();
      if (typeof displayToastNotification === 'function') displayToastNotification('⚠️ পেজ ঠিক করা যায়নি। আবার চেষ্টা করো।');
    } finally {
      if (window.APP_STATE) window.APP_STATE.isAIGenerating = false;
      if (typeof sendBtn !== 'undefined' && sendBtn) sendBtn.disabled = false;
    }
    return;
  }

  if (!hasAIModel) {
    try {
      if (typeof ProgressUI !== 'undefined' && ProgressUI.show) {
        ProgressUI.show('সাজানো হচ্ছে…', 'নিজে নিজে ফরম্যাট করা হচ্ছে (কোনো AI মডেল সেট করা নেই)…');
        ProgressUI.startAutoEstimate(3);
      }
      const polished = localBeautifyHTML(currentFullHTML) || currentFullHTML;
      if (polished !== currentFullHTML) {
        if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
        if (typeof setDocumentHTMLAndPaginate === 'function') await setDocumentHTMLAndPaginate(polished, false);
        if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
        if (typeof displayToastNotification === 'function') {
          displayToastNotification('✅ নিজে নিজে সাজানো হলো।');
        }
        if (typeof appendChatMessageToUI === 'function') {
          appendChatMessageToUI('ai', '✅ ডকুমেন্ট নিজে নিজে গোছানো হলো।');
        }
      } else {
        if (typeof displayToastNotification === 'function') {
          displayToastNotification('ℹ ডকুমেন্টটা এমনিতেই ভালো দেখাচ্ছে।');
        }
      }
    } catch (localErr) {
      if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide();
      if (typeof displayToastNotification === 'function') {
        displayToastNotification('সাজাতে সমস্যা: ' + (localErr && localErr.message ? localErr.message : 'অজানা সমস্যা'));
      }
    } finally {
      if (window.APP_STATE) window.APP_STATE.isAIGenerating = false;
      if (sendBtn) sendBtn.disabled = false;
    }
    return;
  }

  let sourceForAI, outputLanguage, source, maxTokens;
  try {
    sourceForAI = typeof getCanvasContentWithLatexSource === 'function' ? getCanvasContentWithLatexSource() : currentFullHTML;
    outputLanguage = detectOutputLanguageEditor(sourceForAI || currentFullHTML);
    source = getBeautifySourceHTML() || sourceForAI || currentFullHTML;
    maxTokens = getBeautifyMaxTokens();
  } catch (prepErr) {
    // Without this, a throw here left isAIGenerating = true and the send button disabled.
    console.error('[beautifyDocument] preparing source failed:', prepErr);
    if (window.APP_STATE) window.APP_STATE.isAIGenerating = false;
    if (sendBtn) sendBtn.disabled = false;
    if (typeof displayToastNotification === 'function') {
      displayToastNotification('সাজাতে সমস্যা: ' + (prepErr && prepErr.message ? prepErr.message : 'অজানা সমস্যা'));
    }
    return;
  }

  if (typeof ProgressUI !== 'undefined' && ProgressUI.show) {
    ProgressUI.show('সাজানো হচ্ছে…', 'একবারে পুরো ডকুমেন্ট ফরম্যাট করা হচ্ছে…');
    ProgressUI.startAutoEstimate(18);
  }

  try {
    if (requestSessionId !== window.APP_STATE?.activeSessionId) throw new Error('সাজানোর সময় ডকুমেন্ট বদলে গেছে।');
    if (typeof callAIAPI !== 'function') throw new Error('AI API পাওয়া যাচ্ছে না');

    const systemPrompt =
      `You are a Document Beautification AI. MODE: ${isMonochromeMode ? 'MONOCHROME' : 'COLORFUL'}.\n` +
      `Return ONLY valid JSON: {"html_content":"<full beautified HTML>"}. No markdown fences, no commentary.\n` +
      `Preserve ALL supplied content exactly in substance and order: every fact, number, formula, example, heading, list item, table value and diagram markup. NEVER summarize, shorten, omit or invent content.\n` +
      `Only improve presentation: typography hierarchy, spacing, headings, callouts, table formatting and math markup ($...$ / $$...$$).\n` +
      `Keep existing class names for diagrams (.fc-wrapper, .figure-pro) and quiz blocks when present.\n` +
      `Output language of text content must stay unchanged (${outputLanguage || 'same as source'}).\n` +
      `Return the COMPLETE document in one response — do not split into sections or batches.\n` +
      `${typeof buildSharedRules === 'function' ? buildSharedRules(isMonochromeMode, outputLanguage, { skipInstruction: true }) : ''}`;

    let result = await callAIAPI([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Beautify the full document below. Preserve every element. Return complete html_content in one shot.\n\n${source}` }
    ], { forceJson: true, modelsUsedSet: modelsUsed, maxTokens });

    if (requestSessionId !== window.APP_STATE?.activeSessionId) throw new Error('সাজানোর সময় ডকুমেন্ট বদলে গেছে।');
    if (!result) throw new Error('AI খালি উত্তর দিয়েছে');

    let html = extractBeautifyHtmlFromAIResponse(result.content);

    if (result.finishReason === 'length' && html && typeof generateHtmlContentWithAutoContinue === 'function') {
      try {
        if (typeof ProgressUI !== 'undefined' && ProgressUI.setLabel) {
          ProgressUI.setLabel('সাজানো হচ্ছে… লম্বা লেখার বাকিটা আসছে…');
        }
        html = await generateHtmlContentWithAutoContinue(
          'Continue beautifying the remaining HTML. Output only the continuation of html_content (valid HTML fragment). Do not repeat already returned content. Keep all facts and structure.',
          html,
          result.finishReason,
          modelsUsed,
          (typeof APP_CONFIG !== 'undefined' && APP_CONFIG.CONTINUATION_MAX_LOOPS) || 8,
          result.modelConfig || null
        );
      } catch (contErr) {
        console.warn('Beautify continuation failed:', contErr);
      }
    }

    let usedLocal = false;
    let safeHtml = html;
    if (!beautifyOutputLooksSafe(source, html)) {
      console.warn('Beautify: AI output failed safety check; applying local polish.');
      safeHtml = localBeautifyHTML(currentFullHTML) || currentFullHTML;
      usedLocal = true;
    }

    const modelNames = Array.from(modelsUsed).filter(Boolean);
    if (usedLocal) {
      await applyResult(
        safeHtml,
        '✅ সাজানো হলো (নিজে নিজে গোছানো — AI-এর উত্তর অসম্পূর্ণ ছিল)।',
        `✅ AI-এর নিরাপত্তা যাচাইয়ের পর ডকুমেন্ট নিজে নিজে গোছানো হলো।${modelNames.length ? ' যেসব মডেল চেষ্টা করা হয়েছে: ' + modelNames.join(', ') : ''}`
      );
    } else {
      await applyResult(
        safeHtml,
        '✅ সাজানো শেষ!',
        `✅ ডকুমেন্ট সাজানো হলো${modelNames.length ? ' — ব্যবহৃত মডেল: ' + modelNames.join(', ') : ''}।`
      );
    }
  } catch (error) {
    if (typeof ProgressUI !== 'undefined' && ProgressUI.hide) ProgressUI.hide();
    if (error && error.message === 'সাজানোর সময় ডকুমেন্ট বদলে গেছে।') {
      if (typeof displayToastNotification === 'function') displayToastNotification('ℹ️ সাজানো বাতিল হলো (ডকুমেন্ট বদলে গেছে)।');
      return;
    }
    try {
      const polished = localBeautifyHTML(currentFullHTML) || currentFullHTML;
      if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
      if (typeof setDocumentHTMLAndPaginate === 'function') await setDocumentHTMLAndPaginate(polished, false);
        if (typeof displayToastNotification === 'function') {
        displayToastNotification('AI দিয়ে সাজানো যায়নি — তার বদলে নিজে নিজে ফরম্যাট করা হলো।');
      }
      if (typeof appendChatMessageToUI === 'function') {
        appendChatMessageToUI('error', `⚠️ AI দিয়ে সাজানো যায়নি: ${error.message}। নিজে নিজে গোছানো হলো।`);
      }
    } catch (e2) {
      if (typeof displayToastNotification === 'function') {
        displayToastNotification('সাজাতে সমস্যা: ' + error.message + ' — আসল লেখা আগের মতোই আছে।');
      }
      if (typeof appendChatMessageToUI === 'function') {
        appendChatMessageToUI('error', `⚠️ সাজানো যায়নি: ${error.message}`);
      }
      if (typeof HISTORY !== 'undefined' && HISTORY.saveState) HISTORY.saveState();
      if (typeof setDocumentHTMLAndPaginate === 'function') await setDocumentHTMLAndPaginate(currentFullHTML, false);
    }
  } finally {
    if (window.APP_STATE) window.APP_STATE.isAIGenerating = false;
    if (sendBtn) sendBtn.disabled = false;
  }
}

// ===== DIAGRAM EDIT / REFINE =====
async function handleDiagramEditOrRefine(promptText, intentPayload, pageContext, modelsUsedSet) {
  const rawCandidates = getDiagramCandidates(pageContext);
  const candidates = rankDiagramCandidatesForPrompt(rawCandidates, promptText, pageContext);
  if (!candidates.length) return { handled: false };

  const candidateList = candidates.slice(0, 6).map((d, i) =>
    `DIAGRAM ${i + 1}${i === 0 ? ' ← BEST MATCH' : ''}\nTitle: ${d.title}\nPage: ${d.pageNumber || 'unknown'}\nSection: ${d.heading || 'unknown'}\nHTML:\n${d.html}`
  ).join('\n\n---\n\n');

  const recreate = intentPayload && intentPayload.intent === 'redesign_diagram';
  const systemPrompt =
    `You are a specialist modern academic diagram editor. ${recreate ? 'Recreate the existing diagram as a genuinely new, improved visual design while preserving the requested factual subject matter.' : 'Modify ONLY the existing diagram most relevant to the user\'s request.'}\n` +
    `Do not rewrite surrounding prose. Preserve factual meaning, labels, values, relationships and equations unless the user explicitly asks to change them.\n` +
    `Choose the most semantically appropriate visual structure instead of blindly keeping a box-arrow layout. ${recreate ? 'Do not copy the old layout; change the visual structure, hierarchy, spacing or diagram language so this is a real redesign.' : 'If the user\'s request is only about styling, preserve the diagram\'s information architecture while modernizing its visual language.'}\n` +
    `Use responsive inline SVG with a clean editorial/academic design: clear whitespace, rounded cards where appropriate, restrained shadows, consistent typography, strong hierarchy, clean connector routing, print-safe labels, and A4-safe proportions.\n` +
    `Return ONLY valid JSON: {"target_index":1,"html_content":"<complete diagram wrapper HTML>","chat_summary":"..."}.\n` +
    `target_index is 1-based. Prefer DIAGRAM 1 unless another candidate is clearly a better semantic match. html_content MUST contain one COMPLETE .fc-wrapper or .figure-pro block with the COMPLETE SVG/visual markup, including all required nodes, connectors, labels, definitions and captions. Never return only a partial SVG or placeholder. Preserve all existing labels/values/relationships unless the user explicitly requests a content change.\n` +
    `Use the application's diagram classes where appropriate: .fc-wrapper, .fc-title, .fc-svg-wrapper, .fc-svg, .fc-node-rect, .fc-node-text, .fc-line.`;

  try {
    const result = typeof callAIAPI === 'function' ? await callAIAPI([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `USER REQUEST:\n${promptText}\n\nAVAILABLE DIAGRAMS:\n${candidateList}` }
    ], { forceJson: true, modelsUsedSet: modelsUsedSet }) : null;

    if (!result) return { handled: false };
    const parsed = typeof safeParseAIJson === 'function' ? safeParseAIJson(result.content, null) : null;
    const idx = parsed ? Number(parsed.target_index) - 1 : -1;
    const target = Number.isInteger(idx) ? candidates[idx] : null;
    const wrapperHTML = parsed && typeof parsed.html_content === 'string' ? extractDiagramWrapperFromAIHTML(parsed.html_content) : '';
    if (!target || !wrapperHTML) return { handled: false };
    const validation = recreate ? { ok: true } : validateDiagramReplacementAgainstOriginal(target.html, wrapperHTML, promptText);
    if (!validation.ok) {
      console.warn('[Diagram Edit] replacement rejected:', validation.reason);
      return { handled: false };
    }
    HISTORY.saveState();
    if (!(await replaceExistingDiagramBlock(target.element, wrapperHTML))) return { handled: false };
    return { handled: true, summary: parsed.chat_summary || (recreate ? 'নতুন চিত্র তৈরি হয়েছে।' : 'চিত্র আপডেট হয়েছে।') };
  } catch (e) {
    console.warn('[Diagram Edit] specialized flow failed:', e);
    return { handled: false };
  }
}

// ===== LOCAL POST-PROCESS =====
async function repairEquationsInNewContent(modelsUsedSet) {
  try {
    if (!docContainer) return;
    const pages = Array.from(_getPages());
    let touched = 0;
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
      if (typeof forceRenderAllKatexVisuals === 'function') forceRenderAllKatexVisuals(page);
      if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(page);
      if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(page);
      if (typeof autoFitDiagramTextToNodes === 'function') autoFitDiagramTextToNodes(page);
      if (!_pageFitsContent(page)) {
        tightenPageContentToA4(page);
        touched++;
      }
      if (i % 6 === 5) await new Promise(r => setTimeout(r, 0));
    }
    if (touched) updatePageFooters();
    _removeTrailingEmptyPages();
  } catch (e) {
    console.warn('Local post-process skipped:', e);
  }
}

// ===== RUN DOCUMENT INTEGRITY PASS =====
function runDocumentOutputIntegrityPass(root = docContainer) {
  if (!root) return { repaired: 0, brokenEquations: [] };
  let repaired = 0;
  if (typeof normalizeAIHTMLTextArtifacts === 'function') normalizeAIHTMLTextArtifacts(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let node;
  while ((node = walker.nextNode())) nodes.push(node);
  nodes.forEach(n => {
    if (n.parentElement && n.parentElement.closest('.katex, .katex-eq')) return;
    const fixed = typeof repairVisibleEscapeSequencesInText === 'function' ? repairVisibleEscapeSequencesInText(n.nodeValue) : n.nodeValue;
    if (fixed !== n.nodeValue) { n.nodeValue = fixed;
      repaired++; }
  });
  if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(root);
  if (typeof forceRenderAllKatexVisuals === 'function') forceRenderAllKatexVisuals(root);
  if (typeof prepareEquationsForPDF === 'function') prepareEquationsForPDF(root);
  return { repaired, brokenEquations: typeof findBrokenEquations === 'function' ? findBrokenEquations(root) : [] };
}

// ===== STRIP EMOJI =====
function stripEmojiFromNode(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  nodes.forEach(node => {
    const parent = node.parentElement;
    if (!parent || ['SCRIPT', 'STYLE'].includes(parent.tagName)) return;
    if (parent.closest && parent.closest('.katex, .katex-eq')) return;
    const re = _getEmojiRe();
    if (!re) return;
    const before = node.nodeValue;
    const after = before.replace(re, m => (/^[\u200c\u200d]+$/.test(m) ? m : ''));
    if (after !== before) node.nodeValue = after;
  });
}

// ===== CLEANUP EMPTY VISUAL CONTAINERS =====
function cleanupEmptyVisualContainers(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('.figure-pro').forEach(fig => {
    const frame = fig.querySelector('.figure-frame') || fig;
    const hasVisual = _elementHasVisualContent(frame);
    if (!hasVisual) fig.remove();
  });
  root.querySelectorAll('.fc-wrapper').forEach(wrapper => {
    const svg = wrapper.querySelector('svg.fc-svg, svg');
    const hasDrawable = !!(svg && svg.querySelector('rect, circle, ellipse, line, path, polyline, polygon, text, image, foreignObject'));
    if (!svg || !hasDrawable) wrapper.remove();
  });
  root.querySelectorAll('.figure-frame').forEach(frame => {
    if (!_elementHasVisualContent(frame)) frame.remove();
  });
  root.querySelectorAll('.fc-svg-wrapper').forEach(frame => {
    if (!_elementHasVisualContent(frame)) frame.remove();
  });
}

// ===== ENFORCE DIAGRAM VISUAL STYLES =====
function enforceDiagramVisualStyles(root = docContainer) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const monochrome = document.body.classList.contains('photocopy-mode');
  const palette = {
    base: monochrome ? '#fff' : '#f8fafc',
    primary: monochrome ? '#fff' : '#eef2ff',
    secondary: monochrome ? '#fff' : '#f8fafc',
    accent: monochrome ? '#fff' : '#ecfeff',
    yellow: monochrome ? '#fff' : '#fffbeb',
    text: '#0f172a',
    note: '#64748b',
    stroke: monochrome ? '#000' : '#94a3b8',
    primaryStroke: monochrome ? '#000' : '#6366f1',
    secondaryStroke: monochrome ? '#000' : '#cbd5e1',
    accentStroke: monochrome ? '#000' : '#06b6d4',
    yellowStroke: monochrome ? '#000' : '#f59e0b'
  };

  root.querySelectorAll('.fc-node-rect').forEach(el => {
    let fill = palette.base;
    let stroke = palette.stroke;
    if (el.classList.contains('primary')) { fill = palette.primary;
      stroke = palette.primaryStroke; } else if (el.classList.contains('secondary')) { fill = palette.secondary;
      stroke = palette.secondaryStroke; } else if (el.classList.contains('accent')) { fill = palette.accent;
      stroke = palette.accentStroke; } else if (el.classList.contains('yellow')) { fill = palette.yellow;
      stroke = palette.yellowStroke; }
    el.style.setProperty('fill', fill, 'important');
    el.style.setProperty('stroke', stroke, 'important');
    el.style.setProperty('stroke-width', el.classList.contains('primary') ? '2.2' : '1.8', 'important');
  });

  root.querySelectorAll('.fc-node-text').forEach(el => {
    el.style.setProperty('fill', monochrome ? '#000' : '#0f172a', 'important');
    el.style.setProperty('color', monochrome ? '#000' : '#0f172a', 'important');
  });

  root.querySelectorAll('.fc-node-note').forEach(el => {
    el.style.setProperty('fill', monochrome ? '#000' : '#64748b', 'important');
    el.style.setProperty('color', monochrome ? '#000' : '#64748b', 'important');
  });

  root.querySelectorAll('.fc-line').forEach(el => {
    const stroke = el.classList.contains('primary') ? (monochrome ? '#000' : '#4f46e5') : (monochrome ? '#000' : '#64748b');
    el.style.setProperty('stroke', stroke, 'important');
    el.style.setProperty('fill', 'none', 'important');
  });

  root.querySelectorAll('.fc-label-pill').forEach(el => {
    el.style.setProperty('fill', monochrome ? '#fff' : '#f1f5f9', 'important');
    el.style.setProperty('stroke', monochrome ? '#000' : '#e2e8f0', 'important');
  });
}

// ===== AUTO-FIT DIAGRAM LABELS TO THEIR BOXES =====
function autoFitDiagramTextToNodes(root = docContainer) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('svg.fc-svg').forEach(svg => {
    try { fitOneDiagramSvgLabels(svg); } catch (_) { /* leave this diagram exactly as generated on any failure */ }
  });
  root.querySelectorAll('.figure-frame svg, .figure-pro svg').forEach(svg => {
    try { fitOneFigureProLabels(svg); } catch (_) { /* leave this figure exactly as generated on any failure */ }
    try { preventDarkFigureBoxes(svg); } catch (_) { /* leave this figure exactly as generated on any failure */ }
  });
}

function fitOneFigureProLabels(svg) {
  if (!svg || typeof svg.querySelectorAll !== 'function' || !svg.isConnected) return;
  const PAD_X = 10, PAD_Y = 6, LINE_HEIGHT_EM = 1.18, MIN_FONT_SIZE = 8, MAX_WIDTH_GROWTH = 1.6;

  const texts = Array.from(svg.querySelectorAll('text'));
  const shapes = Array.from(svg.querySelectorAll('rect, circle, ellipse, polygon, path'));
  if (!texts.length || !shapes.length) return;

  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  probe.style.visibility = 'hidden';
  svg.appendChild(probe);

  const claimedShapes = new Set();

  try {
    texts.forEach(textEl => {
      try {
        const existingTspans = Array.from(textEl.querySelectorAll('tspan'));
        const original = (existingTspans.length
          ? existingTspans.map(t => t.textContent).join(' ')
          : (textEl.textContent || '')).replace(/\s+/g, ' ').trim();
        if (!original) return;

        let tbb;
        try { tbb = textEl.getBBox(); } catch (_) { return; }
        if (!tbb || (!tbb.width && !tbb.height)) return;
        const tx = tbb.x + tbb.width / 2;
        const ty = tbb.y + tbb.height / 2;

        let bestShape = null, bestArea = Infinity, bestBB = null;
        shapes.forEach(shape => {
          if (claimedShapes.has(shape)) return;
          let sbb;
          try { sbb = shape.getBBox(); } catch (_) { return; }
          if (!sbb || !sbb.width || !sbb.height) return;
          if (tx >= sbb.x && tx <= sbb.x + sbb.width && ty >= sbb.y && ty <= sbb.y + sbb.height) {
            const area = sbb.width * sbb.height;
            if (area < bestArea) { bestArea = area; bestShape = shape; bestBB = sbb; }
          }
        });
        if (!bestShape) return;
        claimedShapes.add(bestShape);

        const isRect = bestShape.tagName && bestShape.tagName.toLowerCase() === 'rect';
        let fontSize = _svgFontPx(textEl);
        const originalFontSize = fontSize;
        probe.setAttribute('font-family', getComputedStyle(textEl).fontFamily || 'inherit');
        probe.setAttribute('font-weight', getComputedStyle(textEl).fontWeight || 'normal');
        const measure = (str, fs) => {
          probe.setAttribute('font-size', String(fs));
          probe.textContent = str;
          return probe.getComputedTextLength();
        };

        function wrapAt(fs, boxW) {
          const availableW = Math.max(boxW - PAD_X * 2, fs * 2);
          const words = original.split(' ');
          const out = [];
          let current = '';
          words.forEach(word => {
            const trial = current ? current + ' ' + word : word;
            if (!current || measure(trial, fs) <= availableW) current = trial;
            else { out.push(current); current = word; }
          });
          if (current) out.push(current);
          return out;
        }

        let lines = wrapAt(fontSize, bestBB.width);
        let widestLine = Math.max(0, ...lines.map(l => measure(l, fontSize)));
        let neededH = lines.length * fontSize * LINE_HEIGHT_EM + PAD_Y * 2;

        if (isRect) {
          let finalW = bestBB.width;
          if (widestLine + PAD_X * 2 > bestBB.width) {
            finalW = Math.min(widestLine + PAD_X * 2, bestBB.width * MAX_WIDTH_GROWTH);
          }
          const finalH = Math.max(bestBB.height, neededH);
          if (finalW > bestBB.width + 0.5 || finalH > bestBB.height + 0.5) {
            const cx = bestBB.x + bestBB.width / 2, cy = bestBB.y + bestBB.height / 2;
            bestShape.setAttribute('x', String(cx - finalW / 2));
            bestShape.setAttribute('y', String(cy - finalH / 2));
            bestShape.setAttribute('width', String(finalW));
            bestShape.setAttribute('height', String(finalH));
            bestBB = { x: cx - finalW / 2, y: cy - finalH / 2, width: finalW, height: finalH };
          }
        } else {
          while (fontSize > MIN_FONT_SIZE && (neededH > bestBB.height || widestLine + PAD_X * 2 > bestBB.width)) {
            fontSize -= 0.5;
            lines = wrapAt(fontSize, bestBB.width);
            widestLine = Math.max(0, ...lines.map(l => measure(l, fontSize)));
            neededH = lines.length * fontSize * LINE_HEIGHT_EM + PAD_Y * 2;
          }
        }

        if (fontSize === originalFontSize && lines.length <= 1 && !existingTspans.length &&
            widestLine + PAD_X * 2 <= bestBB.width + 0.5 && neededH <= bestBB.height + 0.5) return;

        const cx = bestBB.x + bestBB.width / 2, cy = bestBB.y + bestBB.height / 2;
        if (fontSize !== originalFontSize) textEl.setAttribute('font-size', String(fontSize));
        textEl.setAttribute('text-anchor', 'middle');
        textEl.setAttribute('dominant-baseline', 'middle');
        while (textEl.firstChild) textEl.removeChild(textEl.firstChild);
        const startY = cy - ((lines.length - 1) * fontSize * LINE_HEIGHT_EM) / 2;
        lines.forEach((line, i) => {
          const tspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
          tspan.setAttribute('x', String(cx));
          tspan.setAttribute('y', String(startY + i * fontSize * LINE_HEIGHT_EM));
          tspan.textContent = line;
          textEl.appendChild(tspan);
        });
      } catch (_) { /* leave this one label as-is */ }
    });
  } finally {
    if (probe.parentNode) probe.parentNode.removeChild(probe);
  }
}

function preventDarkFigureBoxes(svg) {
  if (!svg || typeof svg.querySelectorAll !== 'function' || !svg.isConnected) return;
  const DARK_LUMINANCE_THRESHOLD = 0.22;

  function parseColorToRGB(str) {
    if (!str) return null;
    str = String(str).trim();
    if (!str || str === 'none' || str === 'transparent') return null;
    let m = str.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (m) return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
    m = str.match(/^#([0-9a-f]{3})$/i);
    if (m) {
      const h = m[1];
      return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    }
    m = str.match(/^#([0-9a-f]{6})$/i);
    if (m) {
      const h = m[1];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    return null;
  }
  const luminanceOf = (rgb) => (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  const toHex = (rgb) => '#' + rgb.map(c => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('');

  const texts = Array.from(svg.querySelectorAll('text'));
  const shapes = Array.from(svg.querySelectorAll('rect, circle, ellipse, polygon, path'));
  if (!texts.length || !shapes.length) return;

  texts.forEach(textEl => {
    let tx, ty;
    try {
      const bb = textEl.getBBox();
      if (!bb || (!bb.width && !bb.height)) return;
      tx = bb.x + bb.width / 2;
      ty = bb.y + bb.height / 2;
    } catch (_) { return; }

    let bestShape = null, bestArea = Infinity;
    shapes.forEach(shape => {
      let bb;
      try { bb = shape.getBBox(); } catch (_) { return; }
      if (!bb || !bb.width || !bb.height) return;
      if (tx >= bb.x && tx <= bb.x + bb.width && ty >= bb.y && ty <= bb.y + bb.height) {
        const area = bb.width * bb.height;
        if (area < bestArea) { bestArea = area; bestShape = shape; }
      }
    });
    if (!bestShape) return;

    let fillStr = '';
    try { fillStr = getComputedStyle(bestShape).fill || ''; } catch (_) { /* ignore */ }
    if (!fillStr || fillStr === 'none') fillStr = bestShape.getAttribute('fill') || '';
    const rgb = parseColorToRGB(fillStr);
    if (!rgb) return;

    if (luminanceOf(rgb) < DARK_LUMINANCE_THRESHOLD) {
      const lightened = rgb.map(c => c + (255 - c) * 0.75);
      bestShape.style.setProperty('fill', toHex(lightened), 'important');
      textEl.style.setProperty('fill', '#111827', 'important');
      textEl.style.setProperty('color', '#111827', 'important');
    }
  });
}

function fitOneDiagramSvgLabels(svg) {
  if (!svg || typeof svg.querySelectorAll !== 'function' || !svg.isConnected) return;
  const PAD_X = 14, PAD_Y = 8, LINE_HEIGHT_EM = 1.18;
  const texts = Array.from(svg.querySelectorAll('text.fc-node-text'));
  const rects = Array.from(svg.querySelectorAll('rect'));
  if (!texts.length || !rects.length) return;

  const monochrome = document.body.classList.contains('photocopy-mode');
  function readableTextColorFor(rectEl) {
    let fillStr = '';
    try { fillStr = getComputedStyle(rectEl).fill || ''; } catch (_) { /* ignore */ }
    if (!fillStr || fillStr === 'none') fillStr = rectEl.getAttribute('fill') || '';
    const m = fillStr.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (!m) return monochrome ? '#000' : '#0f172a';
    const r = parseFloat(m[1]), g = parseFloat(m[2]), b = parseFloat(m[3]);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (luminance < 0.5) return '#ffffff';
    return monochrome ? '#000' : '#0f172a';
  }

  const claimedRects = new Set();
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  probe.style.visibility = 'hidden';
  svg.appendChild(probe);

  try {
    texts.forEach(textEl => {
      try {
        const tx = parseFloat(textEl.getAttribute('x')) || 0;
        const ty = parseFloat(textEl.getAttribute('y')) || 0;
        let best = null, bestDist = Infinity;
        rects.forEach(r => {
          if (claimedRects.has(r)) return;
          const rx = parseFloat(r.getAttribute('x')) || 0;
          const ry = parseFloat(r.getAttribute('y')) || 0;
          const rw = parseFloat(r.getAttribute('width')) || 0;
          const rh = parseFloat(r.getAttribute('height')) || 0;
          const dist = Math.hypot((rx + rw / 2) - tx, (ry + rh / 2) - ty);
          if (dist < bestDist && dist < Math.max(rw, rh, 60)) { bestDist = dist; best = r; }
        });
        if (!best) return;
        claimedRects.add(best);

        textEl.style.setProperty('fill', readableTextColorFor(best), 'important');
        textEl.style.setProperty('color', readableTextColorFor(best), 'important');

        const rectX = parseFloat(best.getAttribute('x')) || 0;
        const rectY = parseFloat(best.getAttribute('y')) || 0;
        const rectW = parseFloat(best.getAttribute('width')) || 0;
        const rectH = parseFloat(best.getAttribute('height')) || 0;
        const cx = rectX + rectW / 2;
        const cy = rectY + rectH / 2;

        const _existingTspans = Array.from(textEl.querySelectorAll('tspan'));
        const original = (_existingTspans.length
          ? _existingTspans.map(t => t.textContent).join(' ')
          : (textEl.textContent || '')).replace(/\s+/g, ' ').trim();
        if (!original) return;

        const fontSize = _svgFontPx(textEl);
        probe.setAttribute('font-size', String(fontSize));
        probe.setAttribute('font-family', getComputedStyle(textEl).fontFamily || 'inherit');
        probe.setAttribute('font-weight', getComputedStyle(textEl).fontWeight || 'normal');
        const measure = (str) => { probe.textContent = str; return probe.getComputedTextLength(); };

        const availableW = Math.max(rectW - PAD_X * 2, fontSize * 3);
        const words = original.split(' ');
        const lines = [];
        let current = '';
        words.forEach(word => {
          const trial = current ? current + ' ' + word : word;
          if (!current || measure(trial) <= availableW) {
            current = trial;
          } else {
            lines.push(current);
            current = word;
          }
        });
        if (current) lines.push(current);
        if (!lines.length) return;

        const widestLine = Math.max(0, ...lines.map(measure));
        let finalRectW = rectW;
        if (widestLine + PAD_X * 2 > rectW) {
          finalRectW = Math.min(widestLine + PAD_X * 2, rectW * 1.6);
        }

        const neededH = lines.length * fontSize * LINE_HEIGHT_EM + PAD_Y * 2;
        const finalRectH = Math.max(rectH, neededH);

        if (finalRectW <= rectW + 0.5 && finalRectH <= rectH + 0.5 && lines.length <= 1) return;

        best.setAttribute('x', String(cx - finalRectW / 2));
        best.setAttribute('y', String(cy - finalRectH / 2));
        best.setAttribute('width', String(finalRectW));
        best.setAttribute('height', String(finalRectH));

        while (textEl.firstChild) textEl.removeChild(textEl.firstChild);
        const startY = cy - ((lines.length - 1) * fontSize * LINE_HEIGHT_EM) / 2;
        lines.forEach((line, i) => {
          const tspan = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
          tspan.setAttribute('x', String(cx));
          tspan.setAttribute('y', String(startY + i * fontSize * LINE_HEIGHT_EM));
          tspan.textContent = line;
          textEl.appendChild(tspan);
        });
      } catch (_) { /* leave this one label as-is */ }
    });
  } finally {
    if (probe.parentNode) probe.parentNode.removeChild(probe);
  }
}

// ===== APPLY MONOCHROME DOCUMENT STYLES =====
function _monoSet(el, props) {
  let rec = { props: {}, attr: el.getAttribute('style'), applied: null };
  if (el.dataset.monoOrig) { try { rec = JSON.parse(el.dataset.monoOrig) || rec; } catch (_) { /* start fresh */ } }
  Object.keys(props).forEach(p => {
    if (!(p in rec.props)) rec.props[p] = [el.style.getPropertyValue(p), el.style.getPropertyPriority(p)];
    el.style.setProperty(p, props[p][0], props[p][1]);
  });
  rec.applied = el.getAttribute('style');
  el.dataset.monoOrig = JSON.stringify(rec);
}
function _monoRestore(el) {
  const raw = el.dataset.monoOrig;
  if (!raw) return;
  try {
    const rec = JSON.parse(raw) || {};
    if (el.getAttribute('style') === rec.applied) {
      if (rec.attr == null) el.removeAttribute('style'); else el.setAttribute('style', rec.attr);
    } else {
      Object.keys(rec.props || {}).forEach(p => {
        const [val, prio] = rec.props[p];
        if (val) el.style.setProperty(p, val, prio); else el.style.removeProperty(p);
      });
    }
  } catch (_) { /* ignore corrupt marker */ }
  delete el.dataset.monoOrig;
  if (!el.getAttribute('style')) el.removeAttribute('style');
}

function applyMonochromeDocumentStyles() {
  if (!docContainer) return;
  const monochrome = document.body.classList.contains('photocopy-mode');
  docContainer.classList.toggle('monochrome-document', monochrome);

  const pages = _getPages();
  const activeFormat = monochrome ? 'default' : getActivePDFVisualFormat();
  pages.forEach(page => {
    const prev = page.dataset.pdfFormatApplied || 'default';
    if (prev !== activeFormat) {
      if (prev !== 'default') page.classList.remove('pdf-format-' + prev);
      if (activeFormat !== 'default') page.classList.add('pdf-format-' + activeFormat);
      page.dataset.pdfFormatApplied = activeFormat;
    }

    if (monochrome) {
      page.style.background = '#fff';
      page.style.color = '#000';
      page.style.borderColor = '#000';
      page.style.boxShadow = 'none';

      page.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,dt,dd,th,td,caption,figcaption').forEach(el => {
        _monoSet(el, { 'color': ['#000', ''] });
      });
      page.querySelectorAll('table, th, td, .figure-pro, .figure-frame').forEach(el => {
        _monoSet(el, { 'border-color': ['#000', 'important'], 'box-shadow': ['none', 'important'], 'background': ['#fff', 'important'] });
      });
      page.querySelectorAll('.block-solution, .math-final-answer, .sol-label').forEach(el => {
        _monoSet(el, { 'background': ['', ''], 'border': ['', ''], 'border-color': ['', ''], 'box-shadow': ['', ''] });
      });
      page.querySelectorAll('img').forEach(img => {
        _monoSet(img, { 'filter': ['grayscale(1) contrast(1.05)', ''] });
      });
    } else {
      page.style.background = '';
      page.style.color = '';
      page.style.borderColor = '';
      page.style.boxShadow = '';
      page.querySelectorAll('[data-mono-orig]').forEach(_monoRestore);
    }
  });

  if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(docContainer);
  if (typeof autoFitDiagramTextToNodes === 'function') autoFitDiagramTextToNodes(docContainer);

  _scheduleStyleReflow();
}

// ===== PDF VISUAL FORMAT =====
const PDF_VISUAL_FORMAT_IDS = ['default', 'aurora', 'editorial', 'midnight', 'blueprint', 'sage', 'minimal', 'rose', 'ocean', 'highcontrast'];
const PDF_TEXT_FORMAT_IDS = ['default', 'academic', 'modern', 'compact'];

function getActivePDFVisualFormat() {
  return (window.APP_STATE && window.APP_STATE.pdfVisualFormat) ||
    (function() { try { return localStorage.getItem(PDF_VISUAL_FORMAT_KEY) || 'default'; } catch (e) { return 'default'; } })();
}

function getActivePDFTextFormat() {
  return (window.APP_STATE && window.APP_STATE.pdfTextFormat) ||
    (function() { try { return localStorage.getItem(PDF_TEXT_FORMAT_KEY) || 'default'; } catch (e) { return 'default'; } })();
}

const PDF_LANGUAGE_FORMAT_IDS = ['default', 'english', 'bengali', 'english_bengali', 'bengali_english'];

function getActivePDFLanguageFormat() {
  return (window.APP_STATE && window.APP_STATE.pdfLanguageFormat) ||
    (function() { try { return localStorage.getItem(PDF_LANGUAGE_FORMAT_KEY) || 'default'; } catch (e) { return 'default'; } })();
}

function applyPDFLanguageFormat(formatId) {
  const id = PDF_LANGUAGE_FORMAT_IDS.includes(formatId) ? formatId : 'default';
  if (window.APP_STATE) window.APP_STATE.pdfLanguageFormat = id;
  try { localStorage.setItem(PDF_LANGUAGE_FORMAT_KEY, id); } catch (e) {}
}

function choosePDFLanguageFormat(formatId) {
  applyPDFLanguageFormat(formatId);
  if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache();
  _refreshPdfPreviewIfVisible();
  if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER._persist) TAB_MANAGER._persist();
  if (typeof displayToastNotification === 'function') displayToastNotification('✅ ভাষার ফরম্যাট চালু হলো');
}

function applyPDFVisualFormat(formatId) {
  const id = PDF_VISUAL_FORMAT_IDS.includes(formatId) ? formatId : 'default';
  const monochrome = !!(document.body && document.body.classList.contains('photocopy-mode'));
  if (!docContainer) return;

  _getPages().forEach(page => {
    const prev = page.dataset.pdfFormatApplied || 'default';
    const want = monochrome ? 'default' : id;
    if (prev === want && (want === 'default' || page.classList.contains('pdf-format-' + want))) return;
    if (prev !== 'default') page.classList.remove('pdf-format-' + prev);
    if (want !== 'default') page.classList.add('pdf-format-' + want);
    page.dataset.pdfFormatApplied = want;
  });

  if (window.APP_STATE) window.APP_STATE.pdfVisualFormat = id;
  try { localStorage.setItem(PDF_VISUAL_FORMAT_KEY, id); } catch (e) { console.warn('Could not save visual format:', e); }
}

function applyPDFTextFormat(formatId) {
  const id = PDF_TEXT_FORMAT_IDS.includes(formatId) ? formatId : 'default';
  if (!docContainer) return;

  _getPages().forEach(page => {
    const prev = page.dataset.pdfTextFormatApplied || 'default';
    if (prev === id && (id === 'default' || page.classList.contains('text-format-' + id))) return;
    if (prev !== 'default') page.classList.remove('text-format-' + prev);
    if (id !== 'default') page.classList.add('text-format-' + id);
    page.dataset.pdfTextFormatApplied = id;
  });

  if (window.APP_STATE) window.APP_STATE.pdfTextFormat = id;
  try { localStorage.setItem(PDF_TEXT_FORMAT_KEY, id); } catch (e) { console.warn('Could not save text format:', e); }
}

function choosePDFVisualFormat(formatId) {
  applyPDFVisualFormat(formatId);
  _scheduleStyleReflow();
  if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache();
  _refreshPdfPreviewIfVisible();
  if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER._persist) TAB_MANAGER._persist();
  if (typeof displayToastNotification === 'function') displayToastNotification('✅ ভিজ্যুয়াল ফরম্যাট চালু হলো');
}

function choosePDFTextFormat(formatId) {
  applyPDFTextFormat(formatId);
  _scheduleStyleReflow();
  if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache();
  _refreshPdfPreviewIfVisible();
  if (typeof TAB_MANAGER !== 'undefined' && TAB_MANAGER._persist) TAB_MANAGER._persist();
  if (typeof displayToastNotification === 'function') displayToastNotification('✅ লেখার ফরম্যাট চালু হলো');
}

// ============================================================
// WINDOW EXPOSURE – Document Editor
// ============================================================
window._isDesignedBoxBlock = _isDesignedBoxBlock;
window._getSplittableChildrenForOverflow = _getSplittableChildrenForOverflow;
window.pageHasContent = pageHasContent;
window._canvasHasInk = _canvasHasInk;
window._elementHasVisualContent = _elementHasVisualContent;
window._removeTrailingEmptyPages = _removeTrailingEmptyPages;
window.getPageCount = getPageCount;
window.executeEditorCommand = executeEditorCommand;
window.paginateDocumentCanvas = paginateDocumentCanvas;
window.beautifyDocument = beautifyDocument;
window.addPageAfterCurrent = addPageAfterCurrent;
window.removeCurrentPage = removeCurrentPage;
window.handleCanvasInput = handleCanvasInput;
window.handlePageKeydown = handlePageKeydown;
window.setDocumentHTMLAndPaginate = setDocumentHTMLAndPaginate;
window.getAllCanvasHTML = getAllCanvasHTML;
window.getCanvasContentWithLatexSource = getCanvasContentWithLatexSource;
window.updateSpecificPageByNumber = updateSpecificPageByNumber;
window.updateSpecificPagesByNumber = updateSpecificPagesByNumber;
window.updateSpecificSectionByHeading = updateSpecificSectionByHeading;
window.checkForDuplicateHeadings = checkForDuplicateHeadings;
window.fitEditorPagesToScreen = fitEditorPagesToScreen;
window.runDocumentOutputIntegrityPass = runDocumentOutputIntegrityPass;
window.isDiagramEditRequest = isDiagramEditRequest;
window.handleDiagramEditOrRefine = handleDiagramEditOrRefine;
window.scheduleReflow = scheduleReflow;
window.applyPDFVisualFormat = applyPDFVisualFormat;
window.applyPDFTextFormat = applyPDFTextFormat;
window.getActivePDFVisualFormat = getActivePDFVisualFormat;
window.getActivePDFTextFormat = getActivePDFTextFormat;
window.getActivePDFLanguageFormat = getActivePDFLanguageFormat;
window.applyPDFLanguageFormat = applyPDFLanguageFormat;
window.choosePDFVisualFormat = choosePDFVisualFormat;
window.choosePDFTextFormat = choosePDFTextFormat;
window.choosePDFLanguageFormat = choosePDFLanguageFormat;
window.applyMonochromeDocumentStyles = applyMonochromeDocumentStyles;
window.repairEquationsInNewContent = repairEquationsInNewContent;
window.getExistingHeadings = getExistingHeadings;
window.getPageRangeContext = getPageRangeContext;
window.getMultiPageEditContext = getMultiPageEditContext;
window.detectRequestedPageNumber = detectRequestedPageNumber;
window.getBrokenPages = getBrokenPages;
window.fixBrokenPagesWithAI = fixBrokenPagesWithAI;
window.resetPaginateCompactSilently = () => _setPaginateCompactLevel(0);
window.setPaginateCompactLevelSilently = (n) => _setPaginateCompactLevel(n);

// ========================================================================
// EDITOR UX PASS — toolbar labels/hint, heading menu, font sync,
// page indicator + go-to-page, always-visible লেখা/PDF প্রিভিউ/স্লাইড tabs.
// Everything is built from JS with inline styles (index.html/css untouched),
// and every step is idempotent so a re-run never duplicates controls.
// ========================================================================
(function editorUxPass() {
  const bnDigits = n => String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]);
  const toolbar = () => document.getElementById('editor-toolbar');

  // ---- 'ফরম্যাট মুছো' button: icon + label, never an empty button ----
  function fixRemoveFormatButton() {
    const bar = toolbar(); if (!bar) return;
    bar.querySelectorAll('button').forEach(b => {
      const oc = b.getAttribute('onclick') || '';
      if (!/removeFormat/.test(oc) && b.title !== 'ফরম্যাট মুছো') return;
      if (b.dataset.uxLabelled) return;
      b.dataset.uxLabelled = '1';
      b.innerHTML = '<span aria-hidden="true" style="font-size:15px;line-height:1">⌫</span>' +
        '<span style="margin-left:4px">ফরম্যাট মুছো</span>';
      b.title = 'সিলেক্ট করা লেখার ফরম্যাট (মোটা/রঙ/আকার) মুছে সাধারণ করে দাও';
      b.setAttribute('aria-label', 'ফরম্যাট মুছো');
      b.style.display = 'inline-flex'; b.style.alignItems = 'center';
      b.style.minHeight = '40px'; b.style.padding = '0 10px'; b.style.whiteSpace = 'nowrap';
    });
  }

  // ---- Toolbar scroll: clean horizontal scroll, no overlapping hint ----
  function setupToolbarScrollHint() {
    const bar = toolbar(); if (!bar) return;
    bar.style.overflowX = 'auto';
    bar.style.overflowY = 'hidden';
    bar.style.flexWrap = 'nowrap';
    bar.style.scrollbarWidth = 'none';
    bar.style.webkitOverflowScrolling = 'touch';
    bar.style.webkitMaskImage = '';
    bar.style.maskImage = '';
    bar.querySelectorAll(':scope > button').forEach(b => {
      if ((b.textContent || '').trim() === 'আরও ›') b.remove();
    });
  }

  // ---- Font select: Kalpurush (Bangla) + Hind Siliguri options ----
  let _fontSelCache = null, _sizeSelCache = null;
  function fontSelect() {
    if (_fontSelCache && _fontSelCache.isConnected) return _fontSelCache;
    const bar = toolbar(); if (!bar) return null;
    _fontSelCache = bar.querySelector('select[onchange*="fontName"]') ||
      Array.from(bar.querySelectorAll('select')).find(sel =>
        Array.from(sel.options).some(o => /Times New Roman/i.test(o.value))) || null;
    return _fontSelCache;
  }
  function sizeSelect() {
    if (_sizeSelCache && _sizeSelCache.isConnected) return _sizeSelCache;
    const bar = toolbar(); if (!bar) return null;
    _sizeSelCache = bar.querySelector('select[onchange*="fontSize"]');
    return _sizeSelCache;
  }
  function addBanglaFontOptions() {
    const sel = fontSelect(); if (!sel || sel.dataset.uxFonts) return;
    sel.dataset.uxFonts = '1';
    const have = Array.from(sel.options).map(o => o.value.toLowerCase());
    [['Kalpurush', 'কালপুরুষ (বাংলা)'], ['Hind Siliguri', 'হিন্দ শিলিগুড়ি (বাংলা)'],
     ['Noto Sans Bengali', 'নোটো সানস (বাংলা)']].forEach(([v, label]) => {
      if (have.indexOf(v.toLowerCase()) !== -1) return;
      const o = document.createElement('option');
      o.value = v; o.textContent = label;
      o.style.fontFamily = "'" + v + "',sans-serif";
      sel.appendChild(o);
    });
    sel.title = 'ফন্ট বেছে নাও (বাংলা লেখার জন্য কালপুরুষ)';
    sel.setAttribute('aria-label', 'ফন্ট');
    sel.style.minHeight = '40px';
    const sz = sizeSelect();
    if (sz) { sz.title = 'লেখার আকার'; sz.setAttribute('aria-label', 'লেখার আকার'); sz.style.minHeight = '40px'; }
  }

  // ---- Real heading style menu (formatBlock), next to the font select ----
  let savedRange = null;
  function captureRange() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const node = sel.anchorNode;
      const el = node && node.nodeType === 3 ? node.parentElement : node;
      if (el && el.closest && el.closest('.doc-page-canvas')) savedRange = sel.getRangeAt(0).cloneRange();
    }
  }
  function headingSelect() { return document.getElementById('editor-heading-select'); }
  function addHeadingMenu() {
    const sel = fontSelect();
    if (!sel || headingSelect()) return;
    const h = document.createElement('select');
    h.id = 'editor-heading-select';
    h.className = sel.className;
    h.title = 'শিরোনামের ধরন বেছে নাও';
    h.setAttribute('aria-label', 'শিরোনামের ধরন');
    h.style.minHeight = '40px';
    [['p', 'সাধারণ লেখা'], ['h1', 'শিরোনাম ১'], ['h2', 'শিরোনাম ২'], ['h3', 'শিরোনাম ৩'],
     ['blockquote', 'উদ্ধৃতি']].forEach(([v, label]) => {
      const o = document.createElement('option');
      o.value = v; o.textContent = label;
      if (v === 'h1') o.style.cssText = 'font-size:20px;font-weight:800';
      if (v === 'h2') o.style.cssText = 'font-size:17px;font-weight:700';
      if (v === 'h3') o.style.cssText = 'font-size:15px;font-weight:700';
      h.appendChild(o);
    });
    h.addEventListener('mousedown', captureRange);
    h.addEventListener('focus', captureRange);
    h.addEventListener('change', () => {
      if (savedRange && savedRange.startContainer.isConnected) {
        const s = window.getSelection();
        s.removeAllRanges(); s.addRange(savedRange);
      }
      const selNow = window.getSelection();
      const node = selNow && selNow.anchorNode;
      const el = node && node.nodeType === 3 ? node.parentElement : node;
      if (!el || !el.closest || !el.closest('.doc-page-canvas')) {
        if (typeof displayToastNotification === 'function') {
          displayToastNotification('আগে পেজের লেখায় ক্লিক করো বা লেখা সিলেক্ট করো, তারপর শিরোনাম বেছে নাও।');
        }
        syncToolbarState();
        return;
      }
      document.execCommand('formatBlock', false, h.value);
      if (typeof debouncedAutoSaveAndPaginate === 'function') debouncedAutoSaveAndPaginate();
      syncToolbarState();
    });
    sel.parentNode.insertBefore(h, sel);
  }

  // ---- Font / size / heading state sync with the caret ----
  function syncToolbarState() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const node = sel.anchorNode;
    const el = node && node.nodeType === 3 ? node.parentElement : node;
    if (!el || !el.closest || !el.closest('.doc-page-canvas')) return;
    const cs = getComputedStyle(el);
    const fs = fontSelect();
    if (fs && document.activeElement !== fs) {
      const fam = (cs.fontFamily || '').split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
      const match = Array.from(fs.options).find(o => o.value.toLowerCase() === fam);
      if (match) fs.value = match.value;
    }
    const sz = sizeSelect();
    if (sz && document.activeElement !== sz) {
      const px = parseFloat(cs.fontSize) || 16;
      const legacy = [[10, '1'], [13, '2'], [16, '3'], [18, '4'], [24, '5'], [32, '6'], [48, '7']];
      let best = legacy[0];
      legacy.forEach(l => { if (Math.abs(l[0] - px) < Math.abs(best[0] - px)) best = l; });
      if (Array.from(sz.options).some(o => o.value === best[1])) sz.value = best[1];
    }
    const h = headingSelect();
    if (h && document.activeElement !== h) {
      let n = el, tag = 'p';
      while (n && !n.classList.contains('doc-page-canvas')) {
        if (/^(H1|H2|H3|BLOCKQUOTE)$/.test(n.tagName)) { tag = n.tagName.toLowerCase(); break; }
        n = n.parentElement;
      }
      h.value = tag;
    }
  }
  // Merged into the single throttled selectionchange handler above.
  window.__editorToolbarSync = syncToolbarState;

  // Page-number pill removed (Tamim, 2026-12-18) — no floating pill.
  function setupPageIndicator() {
    const old = document.getElementById('editor-page-indicator');
    if (old) old.remove();
  }

  // ---- Always-visible tabs: লেখা / PDF প্রিভিউ / স্লাইড (+ active state) ----
  function ensurePreviewTabs() {
    const bars = [
      { bar: document.getElementById('preview-tabs'), suffix: '' },
      { bar: document.getElementById('preview-tabs-desktop'), suffix: '-desktop' }
    ];
    bars.forEach(({ bar, suffix }) => {
      if (!bar) return;
      const want = [
        ['tab-editor-btn' + suffix, 'editor', 'লেখা'],
        ['tab-pdf-btn' + suffix, 'pdf', 'PDF প্রিভিউ'],
        ['tab-slides-btn' + suffix, 'slides', 'স্লাইড']
      ];
      want.forEach(([id, view, label]) => {
        const existing = bar.querySelectorAll('#' + CSS.escape(id));
        if (existing.length > 1) { // de-dupe, keep the first
          existing.forEach((el, i) => { if (i > 0) el.remove(); });
        }
        let btn = existing[0] || document.getElementById(id);
        if (!btn) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.id = id;
          btn.className = 'tab-btn';
          btn.textContent = label;
          btn.dataset.uxTab = view;
          bar.appendChild(btn);
        }
        if (!btn.dataset.uxBound) {
          btn.dataset.uxBound = '1';
          btn.addEventListener('click', () => {
            if (typeof window.switchPreviewTab === 'function') window.switchPreviewTab(view);
            setTimeout(syncTabActive, 30);
          });
        }
      });
      // Keep the order লেখা → PDF প্রিভিউ → স্লাইড.
      want.forEach(([id]) => {
        const btn = bar.querySelector('#' + CSS.escape(id));
        if (btn) bar.appendChild(btn);
      });
    });
    syncTabActive();
  }
  function syncTabActive() {
    const shown = id => {
      const el = document.getElementById(id);
      return !!el && getComputedStyle(el).display !== 'none';
    };
    const view = shown('slide-view-container') ? 'slides'
      : (shown('pdf-view-container') ? 'pdf' : 'editor');
    [['tab-editor-btn', 'editor'], ['tab-pdf-btn', 'pdf'], ['tab-slides-btn', 'slides'],
     ['tab-editor-btn-desktop', 'editor'], ['tab-pdf-btn-desktop', 'pdf'],
     ['tab-slides-btn-desktop', 'slides']].forEach(([id, v]) => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.classList.toggle('active', v === view);
        btn.setAttribute('aria-selected', v === view ? 'true' : 'false');
      }
    });
  }
  function watchTabContainers() {
    ['document-view-container', 'pdf-view-container', 'slide-view-container'].forEach(id => {
      const el = document.getElementById(id);
      if (el && !el.dataset.uxTabWatch) {
        el.dataset.uxTabWatch = '1';
        new MutationObserver(() => syncTabActive())
          .observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
      }
    });
  }

  function run() {
    fixRemoveFormatButton();
    addBanglaFontOptions();
    addHeadingMenu();
    setupToolbarScrollHint();
    setupPageIndicator();
    ensurePreviewTabs();
    watchTabContainers();
    syncToolbarState();
  }
  run();
  // Late DOM (other scripts may rebuild the toolbar/tab bars): retry a few times.
  [300, 1000, 2500].forEach(t => setTimeout(run, t));
  window.__editorUxSyncTabs = syncTabActive;
})();
