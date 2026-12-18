window.__paperlyExportLock=window.__paperlyExportLock||false;
// ========================================================================
// PDF EXPORT - True PDF (Chromium print engine, one-click), Image PDF (rasterized), Word export,
// and live PDF iframe preview with enhanced UX and scroll fix
// ========================================================================

// ===== PDF LIBRARY LOADER =====
const PDF_LIBRARY_URLS = Object.freeze({
  html2canvas: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  jspdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
});
let _pdfLibrariesPromise = null;

function _loadScriptOnce(src, test) {
  return new Promise((resolve, reject) => {
    if (test()) return resolve(true);
    const existing = document.querySelector(`script[data-pdf-lib-src="${src}"]`);
    if (existing && existing.dataset.failed) { existing.remove(); }
    else if (existing) {
      existing.addEventListener('load', () => test() ? resolve(true) : reject(new Error('PDF library লোড হয়েছে, কিন্তু ব্যবহার করা যাচ্ছে না।')), { once: true });
      existing.addEventListener('error', () => reject(new Error('PDF library লোড করা যাচ্ছে না।')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.pdfLibSrc = src;
    script.onload = () => test() ? resolve(true) : reject(new Error('PDF library লোড হয়েছে, কিন্তু ব্যবহার করা যাচ্ছে না।'));
    script.onerror = () => { script.dataset.failed='1'; script.remove(); reject(new Error('PDF library লোড করা যাচ্ছে না।')); };
    document.head.appendChild(script);
  });
}

async function ensurePDFRenderLibraries() {
  if (_pdfLibrariesPromise) return _pdfLibrariesPromise;
  _pdfLibrariesPromise = (async () => {
    const results = await Promise.allSettled([
      _loadScriptOnce(PDF_LIBRARY_URLS.html2canvas, () => typeof window.html2canvas === 'function'),
      _loadScriptOnce(PDF_LIBRARY_URLS.jspdf, () => !!(window.jspdf && typeof window.jspdf.jsPDF === 'function'))
    ]);
    const htmlOK = results[0].status === 'fulfilled' && typeof window.html2canvas === 'function';
    const jsPDFOK = results[1].status === 'fulfilled' && !!(window.jspdf && typeof window.jspdf.jsPDF === 'function');
    if(!htmlOK||!jsPDFOK) _pdfLibrariesPromise=null;
    return { htmlOK, jsPDFOK };
  })().catch(err => {
    _pdfLibrariesPromise = null;
    throw err;
  });
  return _pdfLibrariesPromise;
}

function _assertPDFRenderLibraries(libs, requireRaster = true) {
  if (!libs || !libs.jsPDFOK) throw new Error('PDF engine পাওয়া যাচ্ছে না। পেজটা কিছুক্ষণ online রেখে আবার চেষ্টা করো।');
  if (requireRaster && !libs.htmlOK) throw new Error('Image PDF renderer পাওয়া যাচ্ছে না। পেজটা কিছুক্ষণ online রেখে আবার চেষ্টা করো।');
}

function _getPDFRenderScale() {
  return typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout() ? 1.15 : 1.55;
}

function _yieldToBrowser() {
  return new Promise(resolve => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function _pdfCanUseNativePrint() {
  try {
    return !!window.print;
  } catch (_) {
    return false;
  }
}

// ===== EXPORT BUTTON STATE =====
function _setExportButtonBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) {
    if (!btn.dataset.exportOriginalHtml) btn.dataset.exportOriginalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('btn-exporting');
    btn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span><span class="btn-export-label">${label || 'কাজ চলছে'}</span>`;
  } else {
    btn.disabled = false;
    btn.classList.remove('btn-exporting');
    if (btn.dataset.exportOriginalHtml) {
      btn.innerHTML = btn.dataset.exportOriginalHtml;
      delete btn.dataset.exportOriginalHtml;
    }
  }
}

function _updateExportButtonProgress(btn, text) {
  if (!btn || !btn.classList.contains('btn-exporting')) return;
  const label = btn.querySelector('.btn-export-label');
  if (label) label.textContent = text;
}

// ===== PRE-EXPORT QUALITY PASS (snapshot only — the editor is never mutated) =====
// The old pass professionalized the document by RE-PAGINATING the live editor
// and deleting empty figures/pages from it, so an export silently changed
// what the user saw (and Word, which skipped the pass, exported different
// content). Now: wait for pagination to settle, take ONE snapshot HTML clone
// (getCanvasSnapshotHTML preserves manual breaks, blank spacer pages and
// cover pages), clean the clone, and every export path reads that clone.
let _preExportSnapshotHTML = null;
let _preExportSnapshotRaw = null;
async function _awaitPaginationIdleForExport() {
  try { if (typeof window.whenPaginationIdle === 'function') await window.whenPaginationIdle(); } catch (_) {}
}
function _exportSourceHTML() {
  if (_preExportSnapshotHTML != null && typeof getCanvasSnapshotHTML === 'function' &&
      getCanvasSnapshotHTML() === _preExportSnapshotRaw) return _preExportSnapshotHTML;
  if (typeof getCanvasSnapshotHTML === 'function') return getCanvasSnapshotHTML();
  return typeof getAllCanvasHTML === 'function' ? getAllCanvasHTML() : '';
}
window._exportSourceHTML = _exportSourceHTML;
async function runPreExportLocalQualityPass() {
  await _awaitPaginationIdleForExport();
  try {
    const snapshot = typeof getCanvasSnapshotHTML === 'function' ? getCanvasSnapshotHTML()
      : (typeof getAllCanvasHTML === 'function' ? getAllCanvasHTML() : '');
    const cleaned = typeof professionalizeDocumentHTML === 'function' ? professionalizeDocumentHTML(snapshot) : snapshot;
    const clone = document.createElement('div');
    clone.innerHTML = cleaned || '';
    clone.querySelectorAll('.page-footer-number').forEach((f) => f.remove());
    clone.querySelectorAll('.figure-pro, .fc-wrapper').forEach((el) => {
      const hasVisual = !!(el.querySelector('svg, img, table') ||
        Array.from(el.querySelectorAll('canvas')).some((c) => _canvasHasVisibleInk(c)));
      if (!hasVisual && !(el.textContent || '').trim()) el.remove();
    });
    _preExportSnapshotHTML = clone.innerHTML;
    _preExportSnapshotRaw = snapshot;
    return _preExportSnapshotHTML;
  } catch (e) {
    console.warn('Local pre-export quality pass failed; exporting the snapshot as-is:', e);
    try { _preExportSnapshotHTML = typeof getCanvasSnapshotHTML === 'function' ? getCanvasSnapshotHTML() : ''; _preExportSnapshotRaw = _preExportSnapshotHTML; }
    catch (_) { _preExportSnapshotHTML = ''; _preExportSnapshotRaw = ''; }
    return _preExportSnapshotHTML;
  }
}
// A document is blank when no page has real content (a lone placeholder
// cover / spacer does not count) — decided by pageHasContent, never by
// searching the text for a placeholder phrase.
function _documentIsBlankForExport() {
  const pages = Array.from(document.querySelectorAll('#document-view-container .doc-page-canvas'));
  if (!pages.length) return !_exportSourceHTML().trim();
  if (typeof pageHasContent === 'function') return !pages.some((pg) => pageHasContent(pg));
  return !_exportSourceHTML().trim();
}

// ===== COLLECT RENDERABLE EDITOR PAGES =====
function _collectRenderableEditorPages() {
  const container = document.getElementById('document-view-container');
  if (!container) return [];
  return Array.from(container.querySelectorAll('.doc-page-canvas')).filter(page => {
    if (typeof pageIsExportable === 'function') return pageIsExportable(page);
    if (typeof pageHasContent === 'function') return pageHasContent(page);
    const contentClone = page.cloneNode(true);
    contentClone.querySelectorAll('.page-footer-number').forEach(f => f.remove());
    const text = (contentClone.innerText || '').replace(/\s+/g, ' ').trim();
    const normalized = text.toLowerCase();
    if (normalized.includes('start typing here') || normalized.includes('ask ai on the left to generate notes')) return false;
    const hasVisual = !!contentClone.querySelector('img,svg,table,figure,.figure-pro,.fc-wrapper');
    let hasCanvasInk = false;
    const canvases = contentClone.querySelectorAll('canvas');
    for (const canvas of canvases) {
      if (_canvasHasVisibleInk(canvas)) { hasCanvasInk = true; break; }
    }
    return text.length >= 2 && (text || hasVisual || hasCanvasInk);
  });
}

// ===== ACTIVE DOCUMENT THEME (visual format) FOR THE EXPORT =====
// The themes picked in the command menu live on the editor pages as a `pdf-format-<id>` class. The export pages are
// rebuilt from scratch (className reset, background forced white), so the class has to be re-applied explicitly or
// every download silently comes out in the default theme. Returns '' for the default theme or monochrome mode.
function _pdfActiveFormatClass() {
  try {
    if (document.body.classList.contains('photocopy-mode')) return '';   // monochrome (photocopy) mode always wins
    let id = null;
    if (typeof getActivePDFVisualFormat === 'function') {
      try { id = getActivePDFVisualFormat(); } catch (_) { id = null; }
    }
    id = id == null ? '' : String(id).trim().replace(/^pdf-format-/, '');
    if (!id) {   // no getter / empty answer: read what the live editor pages are actually showing
      const live = document.querySelector('#document-view-container .doc-page-canvas[class*="pdf-format-"]') ||
                   document.querySelector('.doc-page-canvas[class*="pdf-format-"]');
      const m = live && /(?:^|\s)pdf-format-([\w-]+)/.exec(live.className);
      if (m) id = m[1];
    }
    return (id && id !== 'default' && /^[\w-]+$/.test(id)) ? 'pdf-format-' + id : '';
  } catch (_) { return ''; }
}

function _pdfActiveTextFormatClass() {
  try {
    if (document.body.classList.contains('photocopy-mode')) return '';
    let id = null;
    if (typeof getActivePDFTextFormat === 'function') { try { id = getActivePDFTextFormat(); } catch (_) { id = null; } }
    id = id == null ? '' : String(id).trim().replace(/^text-format-/, '');
    if (!id || id === 'default') {
      const live = document.querySelector('#document-view-container .doc-page-canvas[class*="text-format-"]');
      const m = live && /(?:^|\s)text-format-([\w-]+)/.exec(live.className);
      if (m) id = m[1];
    }
    return (id && id !== 'default' && /^[\w-]+$/.test(id)) ? 'text-format-' + id : '';
  } catch (_) { return ''; }
}
// The live page's shrink state (data-tight + its media cap, zoom, font size)
// must travel into measure and print pages, or they paginate differently.
function _pdfLivePageState() {
  const live = document.querySelector('#document-view-container .doc-page-canvas');
  if (!live) return { tight: '', tightMax: '', zoom: '', fontSize: '', lineHeight: '' };
  return {
    tight: live.getAttribute('data-tight') || '',
    tightMax: live.style.getPropertyValue('--tight-media-max') || '',
    zoom: live.style.zoom || '',
    fontSize: live.style.fontSize || '',
    lineHeight: live.style.lineHeight || ''
  };
}
function _pdfApplyLivePageState(el) {
  const st = _pdfLivePageState();
  if (st.tight) el.setAttribute('data-tight', st.tight);
  if (st.tightMax) el.style.setProperty('--tight-media-max', st.tightMax);
  if (st.zoom) el.style.zoom = st.zoom;
  if (st.fontSize) el.style.fontSize = st.fontSize;
  if (st.lineHeight) el.style.lineHeight = st.lineHeight;
  return el;
}
function _pdfPageStateAttrs() {
  const st = _pdfLivePageState();
  return st.tight ? ` data-tight="${st.tight.replace(/"/g, '')}"` : '';
}
function _pdfPageStateStyle() {
  const st = _pdfLivePageState();
  const style = [st.tightMax ? `--tight-media-max:${st.tightMax}` : '',
    st.zoom ? `zoom:${st.zoom}` : '', st.fontSize ? `font-size:${st.fontSize}` : '',
    st.lineHeight ? `line-height:${st.lineHeight}` : ''].filter(Boolean).join(';');
  return style ? style.replace(/"/g, '') + ';' : '';
}
// Tight-media rules live in the editor as injected CSS the mirror cannot copy
// (attribute selector), so print/measure documents get them explicitly.
const PDF_TIGHT_CSS = `
.pdf-page[data-tight~="media"] img, .pdf-page[data-tight~="media"] canvas, .doc-page-canvas[data-tight~="media"] img, .doc-page-canvas[data-tight~="media"] canvas { max-height: var(--tight-media-max, none) !important; width: auto !important; }
.pdf-page[data-tight~="media"] .figure-frame, .pdf-page[data-tight~="media"] .fc-svg-wrapper, .doc-page-canvas[data-tight~="media"] .figure-frame, .doc-page-canvas[data-tight~="media"] .fc-svg-wrapper { max-height: var(--tight-media-max, none) !important; }
.pdf-page[data-tight~="small"] table, .doc-page-canvas[data-tight~="small"] table { font-size: 92% !important; }
.pdf-page[data-tight~="small"] th, .pdf-page[data-tight~="small"] td, .doc-page-canvas[data-tight~="small"] th, .doc-page-canvas[data-tight~="small"] td { padding: 4px 6px !important; }`;

// Serialize an editor page for the print document. innerHTML drops a <canvas>'s pixels
// (the re-parsed canvas is blank), so charts drawn on canvas vanished from True PDF.
// Snapshot each canvas to an <img> first (canvas is raster by nature; it has no text layer).
function _serializePageForPDF(page) {
  try {
    const canvases = page.querySelectorAll('canvas');
    if (!canvases.length) return page.innerHTML;
    const clone = page.cloneNode(true);
    const dst = clone.querySelectorAll('canvas');
    canvases.forEach((src, i) => {
      const d = dst[i];
      if (!d || !d.parentNode) return;
      try {
        if (!src.width || !src.height) return;
        const img = document.createElement('img');
        img.src = src.toDataURL('image/png');
        img.style.cssText = 'max-width:100%;height:auto;' + (src.style.cssText || '');
        d.parentNode.replaceChild(img, d);
      } catch (_) {}
    });
    return clone.innerHTML;
  } catch (_) { return page.innerHTML; }
}

// ===== GET DOCUMENT TOPIC NAME =====
function getDocumentTopicName() {
  const PLACEHOLDER = /start typing here|ask ai on the left/i;
  const toFile = (t) => String(t || '')
    .replace(/[^a-zA-Z0-9\u0980-\u09FF\s_-]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 80).trim().replace(/\s+/g, '_');
  const pick = (root) => {
    if (!root || !root.querySelectorAll) return '';
    for (const h of root.querySelectorAll('h1, h2, h3, h4')) {
      const t = (h.textContent || '').trim();
      if (t && !PLACEHOLDER.test(t)) { const f = toFile(t); if (f) return f; }
    }
    return '';
  };
  try {
    let name = pick(document.getElementById('document-view-container'));
    if (!name) {                                   // any editor page, wherever it lives
      for (const pg of document.querySelectorAll('.doc-page-canvas')) { name = pick(pg); if (name) break; }
    }
    if (!name && typeof getAllCanvasHTML === 'function') {   // the document model itself
      const tmp = document.createElement('div');
      tmp.innerHTML = getAllCanvasHTML() || '';
      name = pick(tmp);
      if (!name) {                                 // no heading: use the first line of text
        const line = (tmp.textContent || '').split('\n').map(x => x.trim()).find(x => x && !PLACEHOLDER.test(x));
        if (line) name = toFile(line.slice(0, 60));
      }
    }
    return name || 'Document';
  } catch (_) { return 'Document'; }
}

// ===== WORD EXPORT (LEGACY / FALLBACK) =====
// NOTE: the primary Word export is now the native .docx builder in
// word-export.js, which owns window.exportToWordDocument. This raw-HTML
// ".doc" version is kept as a fallback: word-export.js calls it when the
// docx library is unavailable (CDN blocked/offline) or the native build throws.
// Word's ".doc" (Web-Page-Filtered / MHTML) import is already a real, fully
// editable document once opened — text, headings, lists and tables all
// survive as live Word content. What used to get lost was every VISUAL:
// KaTeX equations were swapped for a plain-text "[ Math: ... ]" placeholder,
// and every chart/diagram/illustration <svg> (chart-library.js,
// diagram-library.js, illustration-library.js, or any hand-drawn figure)
// either stayed as raw inline <svg> markup — which Word's filtered-HTML
// importer does not reliably render — or, for flowchart-style .fc-wrapper
// visuals, was flattened into a bare text table. Either way the visual
// itself disappeared on open in Word.
//
// Fix: before building the exported HTML, every equation and every SVG is
// rasterized to an embedded PNG — the same rasterizer PPTX export already
// relies on for visual fidelity (rasterizeSvgPreservingAspect in
// slide-studio.js) — so what opens in Word looks like the document on
// screen, while every other element stays plain, editable Word content.
async function exportToWordDocumentLegacy(btn) {
  await _awaitPaginationIdleForExport();
  await _pdfEnsureExportFonts();
  const rawContent = await runPreExportLocalQualityPass();
  if (!rawContent || _documentIsBlankForExport()) {
    if (typeof displayToastNotification === 'function') displayToastNotification("⚠️ ডকুমেন্ট খালি আছে।");
    return;
  }

  _setExportButtonBusy(btn, true, 'Word');

  try {
    const temp = document.createElement('div');
    temp.innerHTML = rawContent;
    temp.querySelectorAll('.page-footer-number').forEach(f => f.remove());

    await _rasterizeMathForWordExport(temp);
    await _rasterizeSvgVisualsForWordExport(temp);

    // .fc-wrapper visuals now hold a title plus an already-rasterized <img>
    // (from the SVG pass above) — simplify the wrapper to a plain centered
    // block so Word doesn't have to interpret the original flex/grid layout.
    temp.querySelectorAll('.fc-wrapper').forEach(fc => {
      const titleEl = fc.querySelector('.fc-title');
      const img = fc.querySelector('img');
      const holder = document.createElement('div');
      holder.style.cssText = 'margin:10pt 0; text-align:center;';
      if (titleEl && titleEl.innerText.trim()) {
        const h = document.createElement('p');
        h.style.cssText = 'font-weight:700; font-size:13pt; margin:0 0 6pt 0; text-align:left; color:#111;';
        h.textContent = titleEl.innerText.trim();
        holder.appendChild(h);
      }
      if (img) holder.appendChild(img);
      else if (!holder.childNodes.length) holder.textContent = 'Diagram / Chart';
      fc.parentNode.replaceChild(holder, fc);
    });

    Array.from(temp.querySelectorAll('*')).forEach(el => {
      el.removeAttribute('contenteditable');
      el.removeAttribute('spellcheck');
    });

    // Minimal inline styling so headings, tables and figures keep roughly
    // their on-screen look once opened in Word — the app's own stylesheet
    // isn't available inside a standalone exported file.
    const wordStyles = `
      body { font-family: 'Times New Roman', Times, serif; font-size: 12pt; color:#111; line-height:${PDF_TYPE.lineHeight}; }
      h1, h2, h3, h4, h5, h6 { font-family: ${PDF_TYPE.headingFont}; font-weight:bold; color:#111; }
      h1 { font-size:${PDF_TYPE.h1.size}; line-height:${PDF_TYPE.h1.lineHeight}; margin:${PDF_TYPE.h1.margin}; }
      h2 { font-size:${PDF_TYPE.h2.size}; line-height:${PDF_TYPE.h2.lineHeight}; margin:${PDF_TYPE.h2.margin}; }
      h3 { font-size:${PDF_TYPE.h3.size}; line-height:${PDF_TYPE.h3.lineHeight}; margin:${PDF_TYPE.h3.margin}; }
      h4 { font-size:${PDF_TYPE.h4.size}; line-height:${PDF_TYPE.h4.lineHeight}; margin:${PDF_TYPE.h4.margin}; }
      h5 { font-size:${PDF_TYPE.h5.size}; line-height:${PDF_TYPE.h5.lineHeight}; margin:${PDF_TYPE.h5.margin}; }
      h6 { font-size:${PDF_TYPE.h6.size}; line-height:${PDF_TYPE.h6.lineHeight}; margin:${PDF_TYPE.h6.margin}; }
      @page { mso-footer: f1; }
      p.paperly-footer { text-align:center; font-size:${PAGE_FIT_SPEC.footer.sizePt}pt; color:${PAGE_FIT_SPEC.footer.color}; }
      p { margin:${PDF_TYPE.paragraphMargin}; line-height:${PDF_TYPE.lineHeight}; }
      table { border-collapse: collapse; }
      td, th { border: 1pt solid #cbd5e1; padding: 4pt 6pt; }
      img { max-width: 100%; }
      figure { margin: 10pt 0; }
      figcaption { font-size: 10.5pt; color:#444; }
    `;
    const documentHtml = `<html xmlns:w='urn:schemas-microsoft-com:office:word'><head><meta charset='utf-8'><title>${getDocumentTopicName()}</title><style>${wordStyles}</style></head><body>${temp.innerHTML}<div style="mso-element:footer" id="f1"><p class="paperly-footer">Page <span style="mso-field-code:PAGE"></span> of <span style="mso-field-code:NUMPAGES"></span></p></div></body></html>`;
    const blob = new Blob(['\ufeff', documentHtml], { type: 'application/msword;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = getDocumentTopicName() + '.doc';
    link.click();
    URL.revokeObjectURL(link.href);
    if (typeof displayToastNotification === 'function') displayToastNotification("✅ Word ডকুমেন্ট সেভ হয়েছে");
  } catch (e) {
    console.error('[WordExport] failed:', e);
    if (typeof displayToastNotification === 'function') {
      displayToastNotification('⚠️ Word export হয়নি: ' + (e?.message || 'অজানা সমস্যা'));
    }
  } finally {
    _setExportButtonBusy(btn, false);
  }
}

// ===== WORD EXPORT — MATH RASTERIZATION =====
// Renders each .katex-eq node (already fully rendered by math-renderer.js)
// to a PNG via html2canvas, so the exact on-screen equation survives in
// Word instead of a "[ Math: latex ]" text placeholder. Falls back to that
// same text placeholder per-equation if rasterization isn't available or
// fails, so a raster problem never blocks the export.
async function _rasterizeMathForWordExport(temp) {
  const mathNodes = Array.from(temp.querySelectorAll('.katex-eq'));
  if (!mathNodes.length) return;

  const toTextFallback = (eq) => {
    const mathText = document.createElement('span');
    mathText.style.cssText = 'font-family:Cambria Math,serif;font-style:italic;background-color:#f1f5f9;padding:2pt 4pt;border:1pt solid #cbd5e1;';
    mathText.textContent = ` [ Math: ${eq.getAttribute('data-latex') || eq.innerText} ] `;
    eq.parentNode.replaceChild(mathText, eq);
  };

  let libsOK = false;
  try {
    const libs = await ensurePDFRenderLibraries();
    libsOK = !!(libs && libs.htmlOK && typeof window.html2canvas === 'function');
  } catch (_) { libsOK = false; }

  if (!libsOK) { mathNodes.forEach(toTextFallback); return; }

  const stage = document.createElement('div');
  stage.style.cssText = 'position:fixed; left:-10000px; top:0; background:#fff; display:inline-block;';
  document.body.appendChild(stage);

  for (const eq of mathNodes) {
    try {
      const holder = document.createElement('div');
      holder.style.cssText = 'display:inline-block; padding:2px 4px; background:#fff;';
      holder.appendChild(eq.cloneNode(true));
      stage.appendChild(holder);
      _pdfFixKatexSvg(holder);
      const canvas = await window.html2canvas(holder, { backgroundColor: '#ffffff', scale: 2.5 });
      const img = document.createElement('img');
      img.src = canvas.toDataURL('image/png');
      img.width = Math.max(1, Math.round(holder.offsetWidth));
      img.height = Math.max(1, Math.round(holder.offsetHeight));
      img.style.cssText = 'vertical-align:middle; max-width:100%;';
      eq.parentNode.replaceChild(img, eq);
      stage.removeChild(holder);
    } catch (e) {
      console.warn('[WordExport] math rasterize failed, using text fallback:', e);
      toTextFallback(eq);
    }
  }

  stage.remove();
}

// ===== WORD EXPORT — SVG VISUAL RASTERIZATION =====
// Converts every remaining <svg> in the export (chart-library bar/line/pie/
// donut charts, diagram-library figures, illustration-library scenes, and
// any hand-drawn figure svg) to an embedded PNG using the same
// rasterizeSvgPreservingAspect() rasterizer slide-studio.js uses for PPTX
// export, so nothing renders as blank/broken when opened in Word.
async function _rasterizeSvgVisualsForWordExport(temp) {
  if (typeof window.rasterizeSvgPreservingAspect !== 'function') return;
  const svgNodes = Array.from(temp.querySelectorAll('svg'));
  for (const svg of svgNodes) {
    try {
      const result = await window.rasterizeSvgPreservingAspect(svg.outerHTML, 1400);
      if (result && result.dataUrl) {
        const img = document.createElement('img');
        img.src = result.dataUrl;
        img.style.cssText = 'max-width:100%; height:auto;';
        svg.parentNode.replaceChild(img, svg);
      }
    } catch (e) {
      console.warn('[WordExport] svg rasterize failed:', e);
    }
  }
}



// ===== COVERAGE CHECK: does every piece of document text reach the PDF? (diagnostic, never blocks the export) =====
function _pdfCoverageSource() {
  const out = [];
  try {
    if (typeof _exportSourceHTML !== 'function') return out;
    const tmp = document.createElement('div');
    tmp.innerHTML = _exportSourceHTML() || '';
    tmp.querySelectorAll('.katex-eq, .katex, .katex-display, annotation, script, style, noscript, .page-footer-number').forEach((n) => n.remove());
    const norm = (t) => String(t || '').replace(/\s+/g, '');
    const w = document.createTreeWalker(tmp, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = norm(n.nodeValue);
      if (t.length < 4) continue;
      const chain = [];
      for (let e = n.parentElement, k = 0; e && e !== tmp && k < 4; e = e.parentElement, k++) {
        chain.push(e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''));
      }
      out.push({ probe: t.slice(0, 14), text: String(n.nodeValue).trim().slice(0, 40), path: chain.join(' < ') });
    }
  } catch (_) { /* diagnostic only */ }
  return out;
}
function _pdfCoverageCheck(source, haystackRaw, label) {
  try {
    const hay = String(haystackRaw || '').replace(/\s+/g, '');
    // This is only a diagnostic, but it is O(pieces x text length): on a long document it used to cost many seconds.
    // Sample the pieces so the work stays bounded (~1.2e8 character comparisons at most).
    let src = source;
    const budget = 1.2e8, cost = source.length * Math.max(1, hay.length);
    if (cost > budget) {
      const step = Math.ceil(cost / budget);
      src = source.filter((_, i) => i % step === 0);
    }
    const missing = src.filter((s) => !hay.includes(s.probe));
    if (missing.length) console.warn('[PDF coverage] ' + missing.length + ' text piece(s) missing — ' + label + ':', missing.slice(0, 30));
    return missing.length;
  } catch (_) { return 0; }
}

// Counts lists / list items / tables / images in the document model vs. the paginated pages, so a block that
// silently disappears during pagination is reported in the console instead of going unnoticed.
function _pdfStructureCheck(pageList) {
  if (typeof _exportSourceHTML !== 'function') return;
  const src = document.createElement('div');
  src.innerHTML = _exportSourceHTML() || '';
  src.querySelectorAll('.page-footer-number').forEach((n) => n.remove());
  const count = (root) => ({
    li: root.querySelectorAll('li').length, ul: root.querySelectorAll('ul, ol').length, table: root.querySelectorAll('table').length,
    img: root.querySelectorAll('img, svg').length, eq: root.querySelectorAll('.katex-eq').length
  });
  const a = count(src);
  const host = document.createElement('div');
  pageList.forEach((pg) => { if (pg.el) host.appendChild(pg.el.cloneNode(true)); });
  const b = count(host);
  const diff = Object.keys(a).filter((k) => a[k] !== b[k] && !(k === 'table' && b[k] > a[k]) && !(k === 'ul' && b[k] > a[k]));
  if (diff.length) console.warn('[PDF structure] document vs paginated pages differ:', diff.map((k) => k + ' ' + a[k] + ' -> ' + b[k]).join(', '), '(if li/ul drop here, the loss happens before export — in the editor HTML / sanitizeHTML / professionalizeDocumentHTML)');
  const flat = (host.textContent || '');
  if (/([A-Za-z]{1,3}[+\-\d]*)\1?[A-Za-z]?\^[{]?[+\-\d]/.test(flat) || /[A-Za-z]_\d?[A-Za-z]/.test(flat)) console.warn('[PDF structure] raw TeX-looking text found in the pages (an equation was flattened to text).');
}

// Content-coverage guard: a re-pagination may legitimately produce FEWER
// pages than the editor (that is the point of reflow), so page count proves
// nothing. What must hold is that every text piece of the snapshot is still
// present in the paginated output. Returns the number of missing pieces.
function _pdfCoverageMissingCount(sourceHTML, outputHTML) {
  try {
    const tmp = document.createElement('div');
    tmp.innerHTML = sourceHTML || '';
    tmp.querySelectorAll('.katex-eq, .katex, .katex-display, annotation, script, style, noscript, .page-footer-number, .pdf-footer').forEach((n) => n.remove());
    const norm = (t) => String(t || '').replace(/\s+/g, '');
    const hay = norm(String(outputHTML || '').replace(/<[^>]+>/g, ''));
    const probes = [];
    const w = document.createTreeWalker(tmp, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = norm(n.nodeValue);
      if (t.length >= 8) probes.push(t.slice(0, 18));
    }
    if (!probes.length) return 0;
    let missing = 0;
    const step = probes.length > 4000 ? Math.ceil(probes.length / 4000) : 1;
    for (let i = 0; i < probes.length; i += step) if (!hay.includes(probes[i])) missing++;
    return missing;
  } catch (_) { return 0; }
}
window._pdfCoverageMissingCount = _pdfCoverageMissingCount;

// ===== LIVE PROGRESS TOAST (percentage while the PDF is being built) =====
function _pdfProgressStart(label, btn) {
  const old = document.getElementById('pdf-progress-toast'); if (old) old.remove();
  if (!document.getElementById('pdf-progress-toast-css')) {
    const st = document.createElement('style'); st.id = 'pdf-progress-toast-css';
    st.textContent = `
#pdf-progress-toast{position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));transform:translateX(-50%) translateY(0);z-index:2147483000;
 min-width:240px;max-width:min(92vw,380px);padding:12px 16px 14px;border-radius:14px;background:#111827;color:#f9fafb;
 box-shadow:0 12px 30px rgba(0,0,0,.35);font:600 14px/1.3 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;transition:opacity .35s,transform .35s}
#pdf-progress-toast.pp-hide{opacity:0;transform:translateX(-50%) translateY(12px);pointer-events:none}
#pdf-progress-toast .pp-row{display:flex;justify-content:space-between;align-items:baseline;gap:14px;margin-bottom:9px}
#pdf-progress-toast .pp-pct{font-variant-numeric:tabular-nums;font-size:15px}
#pdf-progress-toast .pp-bar{height:6px;border-radius:99px;background:rgba(255,255,255,.18);overflow:hidden}
#pdf-progress-toast .pp-bar i{display:block;height:100%;width:0;border-radius:99px;background:#60a5fa;transition:width .25s ease-out}
#pdf-progress-toast.pp-done .pp-bar i{background:#34d399}`;
    document.head.appendChild(st);
  }
  const el = document.createElement('div');
  el.id = 'pdf-progress-toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
  el.innerHTML = '<div class="pp-row"><span class="pp-text"></span><span class="pp-pct">0%</span></div><div class="pp-bar"><i></i></div>';
  document.body.appendChild(el);
  const textEl = el.querySelector('.pp-text'), pctEl = el.querySelector('.pp-pct'), bar = el.querySelector('.pp-bar i');
  let cur = 0, closed = false, timer = null;
  textEl.textContent = label || 'PDF তৈরি হচ্ছে';
  const api = {
    set(p, text) {
      if (closed) return;
      p = Math.max(cur, Math.min(99, Math.round(p)));     // never goes backwards, 100% only when the file is saved
      cur = p;
      pctEl.textContent = p + '%'; bar.style.width = p + '%';
      if (text) textEl.textContent = text;
      if (btn) _updateExportButtonProgress(btn, p + '%');
    },
    finish(text) {
      if (closed) return; cur = 100;
      pctEl.textContent = '100%'; bar.style.width = '100%'; el.classList.add('pp-done');
      textEl.textContent = text || 'PDF Download হয়েছে';
      if (btn) _updateExportButtonProgress(btn, '100%');
      closed = true; timer = setTimeout(() => { el.classList.add('pp-hide'); setTimeout(() => el.remove(), 450); }, 1600);
    },
    close() { if (closed) return; closed = true; el.classList.add('pp-hide'); setTimeout(() => el.remove(), 450); }
  };
  return api;
}

// ===== TRUE PDF — ONE CLICK, VECTOR, NO DIALOG =====
// A web page can NOT save a PDF through the browser's own print engine without
// showing its print dialog (window.print() always asks). So the same engine is
// run where no dialog exists: pdf-print-server.js (headless Chromium).
//   click -> the print document is built here -> POST to the server ->
//   Chromium prints it to a native PDF (vector shapes, embedded fonts, real
//   selectable text, zoom never blurs) -> saved straight to the download folder.
// Configure once:   window.PDF_CONVERT_CONFIG = { url: 'https://host/api/html-to-pdf' };
// Optional: headers:{...} (auth), timeoutMs.
// If no server is configured (or it is unreachable) the old browser print
// dialog is used as a fallback, so a vector PDF is always possible.
const PDF_CONVERT_DEFAULTS = Object.freeze({ timeoutMs: 120000 });
let _truePdfRunning = false;
let _kalpurushB64Promise = null;

function _getPDFConvertConfig() {
  const c = window.PDF_CONVERT_CONFIG || {};
  return { url: c.url || window.PDF_CONVERT_URL || '', timeoutMs: c.timeoutMs > 0 ? c.timeoutMs : PDF_CONVERT_DEFAULTS.timeoutMs, headers: c.headers || {} };
}

// Kalpurush is shipped with the app (fonts/kalpurush.ttf). Embedding it in the
// document means the server prints Bengali with the exact same font and does
// not need it installed. Missing file = silently skipped.
function _loadKalpurushBase64() {
  if (_kalpurushB64Promise) return _kalpurushB64Promise;
  _kalpurushB64Promise = (async () => {
    try {
      const res = await fetch(window.PDF_BENGALI_FONT_URL || new URL('fonts/kalpurush.ttf', document.baseURI).href);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!_pdfLooksLikeFont(bytes)) throw new Error('not a font file');
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    } catch (e) { _kalpurushB64Promise = null; return null; }
  })();
  return _kalpurushB64Promise;
}

// The same self-contained print document the old print flow used.
// opts.repaginate      : lay the document out again with the SAME page-fit engine the slow exporter uses
//                        (bottom safety band, headings kept with their text, tables split with repeated header) instead of
//                        trusting the editor's own page breaks.
// opts.enforceMargins  : after the print document has laid itself out, check every page against the bottom margin and
//                        fix any page whose text runs too low (see _pdfEnforceMarginScript). Used by Export to PDF (fast).
async function _buildTruePDFPrintHTML(opts) {
  opts = opts || {};
  const signature = typeof hashPDFPreviewSignature === 'function' ? hashPDFPreviewSignature() : '';
  if (typeof prepareDocumentForPDFPreview === 'function') prepareDocumentForPDFPreview(signature);
  let pageChunks = [];
  if (opts.repaginate && typeof computeTruePDFPageChunks === 'function') {
    try {
      // fonts first: the page-fit engine measures text, so it must measure with the fonts the PDF is printed with
      await _pdfEnsureDocFonts();
      await _pdfEnsureKatexFonts();
      pageChunks = _normalizePDFPageChunks(await computeTruePDFPageChunks({ signature, allowCache: false }));
      if (pageChunks.length && _pdfCoverageMissingCount(_exportSourceHTML(), pageChunks.join('')) > 0) {
        console.warn('Fast PDF: re-pagination lost content, using the editor pages instead.');
        pageChunks = [];
      }
    } catch (e) {
      console.warn('Fast PDF: re-pagination failed, using the editor pages:', e);
      pageChunks = [];
    }
  }
  if (!pageChunks.length) {
    const fb = await _fallbackEditorRenderPages(_collectRenderableEditorPages());
    pageChunks = _normalizePDFPageChunks(fb.pages.map((pg) => pg.html));
    if (typeof fb.dispose === 'function') fb.dispose();
  }
  if (!pageChunks.length && typeof computeTruePDFPageChunks === 'function') {
    pageChunks = _normalizePDFPageChunks(await computeTruePDFPageChunks({ signature, allowCache: true }));
  }
  const isDark = false;   // a downloaded PDF is always a light (print) document, whatever the app theme is
  const isMonochrome = document.body.classList.contains('photocopy-mode');
  let html = buildUnifiedPDFPreviewDocument(pageChunks, isMonochrome, isDark, { enforceMargins: !!opts.enforceMargins });
  if (!html) throw new Error('Print করার ডকুমেন্ট খালি আছে।');
  const b64 = await _loadKalpurushBase64();
  const inject = `<base href="${document.baseURI.replace(/"/g, '&quot;')}">` +
    (b64 ? `<style>@font-face{font-family:'Kalpurush';src:url(data:font/ttf;base64,${b64}) format('truetype');font-weight:normal;font-style:normal;}</style>` : '');
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + inject) : inject + html;
}

async function _printHTMLToPDFBlob(html) {
  const cfg = _getPDFConvertConfig();
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), cfg.timeoutMs) : null;
  try {
    let res;
    try {
      res = await fetch(cfg.url, { method: 'POST', signal: ctrl ? ctrl.signal : undefined,
        headers: Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, cfg.headers), body: html });
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('PDF server-এ সময় শেষ হয়ে গেছে।');
      throw new Error('PDF server-এ পৌঁছানো যাচ্ছে না (' + cfg.url + ').');
    }
    if (!res.ok) {
      let d = ''; try { d = (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 160); } catch (_) { /* ignore */ }
      throw new Error('PDF server কাজ করেনি (HTTP ' + res.status + (d ? ': ' + d : '') + ').');
    }
    const buf = await res.arrayBuffer();
    if (String.fromCharCode.apply(null, Array.from(new Uint8Array(buf.slice(0, 5)))) !== '%PDF-') throw new Error('PDF server কোনো PDF ফেরত দেয়নি।');
    return new Blob([buf], { type: 'application/pdf' });
  } finally { if (timer) clearTimeout(timer); }
}

// Plain download link = browser's default download folder, no dialog.
function _downloadBlobToDefaultFolder(blob, filename) {
  if (window.__paperlyShareCapture) { var _c=window.__paperlyShareCapture; window.__paperlyShareCapture=null; _c({blob:blob,filename:filename}); return; }
  filename=String(filename||'Paperly').replace(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i,'Paperly$2').replace(/[. ]+$/,'');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

async function exportToHighQualityPDF(btn) {
  await _awaitPaginationIdleForExport();
  await _pdfEnsureExportFonts();
  const toast = (m) => { if (typeof displayToastNotification === 'function') displayToastNotification(m); };
  const pages = _collectRenderableEditorPages();
  if (!pages.length || _documentIsBlankForExport()) {
    toast('⚠️ ডকুমেন্ট খালি আছে।');
    return;
  }
  if (!_getPDFConvertConfig().url) return _exportTruePDFVectorInBrowser(btn);   // default: no server, no dialog
  if (_truePdfRunning) return;
  _truePdfRunning = true;
  _setExportButtonBusy(btn, true, 'PDF');
  let fallback = false;
  const prog = _pdfProgressStart('PDF তৈরি হচ্ছে', btn);
  try {
    prog.set(5);
    await runPreExportLocalQualityPass();
    prog.set(20, 'ডকুমেন্ট তৈরি হচ্ছে');
    const html = await _buildTruePDFPrintHTML();
    prog.set(40, 'PDF তৈরি হচ্ছে');
    const pdfBlob = await _printHTMLToPDFBlob(html);
    prog.set(90, 'সেভ হচ্ছে');
    _downloadBlobToDefaultFolder(pdfBlob, (getDocumentTopicName() || 'Document') + '.pdf');
    prog.finish();
    toast('✅ PDF Download হয়েছে — text সিলেক্ট করা যাবে।');
  } catch (error) {
    console.error('True PDF (server) failed:', error);
    toast('⚠️ ' + (error && error.message ? error.message : 'PDF server-এ সমস্যা') + ' জরুরি বিকল্প ব্যবহার করা হচ্ছে (text layer থাকবে না)।');
    fallback = true;
    prog.close();
  } finally {
    _truePdfRunning = false;
    _setExportButtonBusy(btn, false);
  }
  if (fallback) return _exportTruePDFViaPrintDialog(btn);
}

// ========================================================================
// EXPORT TO PDF (FAST) — native browser print engine ("True PDF" of the old exporter)
// ------------------------------------------------------------------------
// There are now TWO PDF exporters:
//   * Export to PDF (slow)  = exportToHighQualityPDF / exportToPDFSlow
//       measures the laid-out pages and writes a vector PDF with pdf-lib (no dialog, one click,
//       shaped Bengali, equation sprites ...). Thorough but slower.
//   * Export to PDF (fast)  = exportToPDFFast (this one)
//       builds the self-contained print document and hands it to the browser's own print engine
//       (Print > "Save as PDF"). Very fast, real selectable text, but the browser's print dialog
//       is shown (a web page cannot save through the print engine without it).
// ========================================================================
let _fastPdfRunning = false;

async function exportToPDFFast(btn) {
  const toast = (m) => { if (typeof displayToastNotification === 'function') displayToastNotification(m); };
  if (_fastPdfRunning) return;
  await _awaitPaginationIdleForExport();
  await _pdfEnsureExportFonts();
  const pages = _collectRenderableEditorPages();
  if (!pages.length || _documentIsBlankForExport()) {
    toast('⚠️ ডকুমেন্ট খালি আছে।');
    return;
  }
  if (!_pdfCanUseNativePrint()) {
    toast('⚠️ Fast PDF-এর জন্য browser-এর Print / Save as PDF দরকার। বদলে "Export to PDF (slow)" ব্যবহার করো।');
    return;
  }

  _fastPdfRunning = true;
  _setExportButtonBusy(btn, true, 'PDF');

  const docName = getDocumentTopicName() || 'Document';     // read BEFORE anything re-renders the editor
  const pdfView = document.getElementById('pdf-view-container');
  const iframe = document.getElementById('pdf-iframe');
  if (!iframe || !pdfView) {
    _fastPdfRunning = false;
    _setExportButtonBusy(btn, false);
    toast('PDF preview frame পাওয়া যাচ্ছে না।');
    return;
  }

  // The print frame lives inside the (normally hidden) PDF tab. It is shown off-screen for the duration of the print,
  // then everything is put back exactly as it was.
  const prevPdfViewStyle = pdfView.getAttribute('style');
  const prevTitle = document.title;
  let viewRestored = false;
  let printed = false;
  let timeoutId = null, safetyId = null, messageHandler = null, loadHandler = null;

  const cleanup = () => {
    if (timeoutId) clearTimeout(timeoutId);
    if (messageHandler) window.removeEventListener('message', messageHandler);
    if (loadHandler) iframe.removeEventListener('load', loadHandler);
    timeoutId = null; messageHandler = null; loadHandler = null;
  };
  const restoreView = () => {
    if (viewRestored) return;
    viewRestored = true;
    cleanup();
    if (safetyId) clearTimeout(safetyId);
    window.removeEventListener('focus', restoreView);
    document.removeEventListener('visibilitychange', onVisible);
    try { document.title = prevTitle; } catch (_) {}
    if (prevPdfViewStyle === null) pdfView.removeAttribute('style');
    else pdfView.setAttribute('style', prevPdfViewStyle);
    _pdfLastRenderedSignature = '';           // the preview frame now holds the print document: rebuild it next time
    _pdfLastRenderedMode = '';
    const resyncAndFit = () => {
      if (typeof window.__resyncMobileViewportHeight === 'function') window.__resyncMobileViewportHeight();
      try { if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen(); } catch (_) {}
      try {
        if (pdfView.style.display !== 'none' && getComputedStyle(pdfView).display !== 'none') {
          if (typeof generateLivePDFIframePreview === 'function') generateLivePDFIframePreview();
        }
      } catch (_) {}
    };
    resyncAndFit();
    setTimeout(resyncAndFit, 250);
    setTimeout(resyncAndFit, 700);
    _fastPdfRunning = false;
    _setExportButtonBusy(btn, false);
  };
  const onVisible = () => { if (!document.hidden) restoreView(); };

  let printHTML = '';
  try {
    await runPreExportLocalQualityPass();

    // Same self-contained print document the preview uses (editor pages, Times New Roman / Kalpurush embedded,
    // KaTeX, theme, monochrome mode). Falls back to a fresh pagination when the editor has no pages.
    toast('Print জানালায় “Save as PDF” বেছে নাও — Margins: None, Scale: 100% রাখো।');
    printHTML = await _buildTruePDFPrintHTML({ repaginate: true, enforceMargins: true });

    pdfView.style.cssText = (prevPdfViewStyle || '') +
      ';display:flex !important;position:fixed !important;left:-10000px !important;top:0 !important;' +
      `width:${window.innerWidth}px !important;height:${window.innerHeight}px !important;` +
      'visibility:visible !important;pointer-events:none !important;';

    iframe.onload = null;
    iframe.removeAttribute('src');
    iframe.srcdoc = printHTML;
  } catch (buildError) {
    console.warn('Fast PDF print document build failed:', buildError);
    toast('Fast PDF তৈরি করা যায়নি: ' + (buildError && buildError.message ? buildError.message : 'অজানা সমস্যা') + '. "Export to PDF (slow)" দিয়ে চেষ্টা করো।');
    restoreView();
    return;
  }

  const runPrint = () => {
    if (printed || viewRestored) return;
    printed = true;
    cleanup();
    try {
      document.title = docName;                 // browsers suggest the page title as the saved file name
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      iframe.contentWindow.focus();
      try { iframe.contentWindow.addEventListener('afterprint', restoreView, { once: true }); } catch (_) {}
      iframe.contentWindow.print();
      const took = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (took > 300) {
        restoreView();                          // print() blocked until the dialog was closed (Chrome / Edge): done
      } else {
        // non-blocking browsers: wait for afterprint / the window getting focus back / a long safety timeout
        setTimeout(() => window.addEventListener('focus', restoreView, { once: true }), 800);
        document.addEventListener('visibilitychange', onVisible);
        if (safetyId) clearTimeout(safetyId);
        safetyId = setTimeout(restoreView, 45000);
      }
    } catch (error) {
      toast('Fast PDF print করা যায়নি: ' + (error && error.message ? error.message : 'অজানা সমস্যা') + '. "Export to PDF (slow)" দিয়ে চেষ্টা করো।');
      restoreView();
    }
  };

  messageHandler = (e) => { if (e.source === iframe.contentWindow && e.data === 'pdf-iframe-ready') runPrint(); };
  // The print frame posts 'pdf-iframe-ready' once its fonts (KaTeX, Kalpurush) and images are loaded: that is the normal trigger.
  // The load / timeout paths below only catch a frame that never reports back.
  loadHandler = () => setTimeout(() => { if (!printed) runPrint(); }, 6000);
  window.addEventListener('message', messageHandler);
  iframe.addEventListener('load', loadHandler, { once: true });
  timeoutId = setTimeout(() => runPrint(), 10000);
  safetyId = setTimeout(restoreView, 60000);        // never leave the PDF tab stuck off-screen
}

// ===== TRUE PDF — IN-BROWSER VECTOR RENDERER (no server, no dialog) =====
// Each page is measured from the live, laid-out DOM and written with pdf-lib as
// REAL PDF content: text (embedded fonts, selectable, zoom-proof), solid
// backgrounds and borders (vector rules/rects) and list markers. Only things
// that cannot be drawn as vectors here — images, charts/SVG, equations, gradients,
// shadows, generated (::before/::after) content — are rendered once by
// html2canvas into a background layer with all vector text/boxes hidden, so
// nothing is drawn twice. Pages with nothing to rasterize skip that step
// entirely (instant, tiny, 100% vector).
const VEC_HIDE_CSS = `
.pdf-vtext, .pdf-vtext :not(.katex):not(.katex *):not([data-pdfkeep]) {
  color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important;
}
.pdf-vtext [data-pdfv~="g"] { background-color: transparent !important; }
.pdf-vtext [data-pdfv~="b"] { border-color: transparent !important; }
`;
const VEC_PDFLIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
const VEC_FONTKIT_URL = 'https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js';

const _vecScriptPromises = {};
function _vecLoadScript(url) {
  if (_vecScriptPromises[url]) return _vecScriptPromises[url];
  return (_vecScriptPromises[url] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url; s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { delete _vecScriptPromises[url]; s.remove(); reject(new Error('লোড করা যায়নি: ' + url)); };
    document.head.appendChild(s);
  }));
}
async function _vecEnsureLibs() {
  const urls = window.PDF_VECTOR_LIB_URLS || {};
  // pdf-lib and fontkit download in parallel (they used to load one after the other)
  const wantBn = window.PDF_BENGALI_VECTOR !== false;
  await Promise.all([
    window.PDFLib ? null : _vecLoadScript(urls.pdfLib || VEC_PDFLIB_URL),
    (!wantBn || typeof window.regeneratorRuntime !== 'undefined') ? null : _vecLoadScript('https://cdn.jsdelivr.net/npm/regenerator-runtime@0.13.11/runtime.js').catch(() => {}),
    (!wantBn || window.fontkit) ? null : _vecLoadScript(urls.fontkit || VEC_FONTKIT_URL)
      .catch(() => _vecLoadScript('https://unpkg.com/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js'))
      .catch((e) => console.warn('fontkit unavailable — Bengali text layer cannot be built:', e))
  ]);
  if (!window.PDFLib) throw new Error('pdf-lib লোড হয়নি।');
}
// Warm everything the export needs while the user is still reading, so the click itself has no download wait.
function prefetchPDFExportAssets() {
  try {
    _vecEnsureLibs().catch(() => {});
    ensurePDFRenderLibraries().catch(() => {});
    _vecLoadKalpurushBytes();
    _pdfEnsureKatexFonts();
  } catch (_) { /* best effort */ }
}
(function schedulePDFPrefetch() {
  const go = () => { if (typeof requestIdleCallback === 'function') requestIdleCallback(prefetchPDFExportAssets, { timeout: 4000 }); else setTimeout(prefetchPDFExportAssets, 2000); };
  if (document.readyState === 'complete') setTimeout(go, 1500); else window.addEventListener('load', () => setTimeout(go, 1500), { once: true });
})();

// The raster layer must contain NO text/boxes that are also drawn as vectors, otherwise every word shows twice.
// Done with inline !important styles on the cloned nodes (does not depend on a stylesheet selector matching).
function _vecHideVectorLayerInClone(root) {
  const TXT = [['color', 'transparent'], ['-webkit-text-fill-color', 'transparent'], ['text-shadow', 'none'],
    ['-webkit-text-stroke', '0'], ['text-decoration-color', 'transparent']];
  const hideText = (el) => TXT.forEach(([k, v]) => el.style.setProperty(k, v, 'important'));
  hideText(root);
  root.querySelectorAll('[data-pdfsprite]').forEach((e) => e.style.setProperty('visibility', 'hidden', 'important'));   // drawn separately as sprites
  root.querySelectorAll('[data-pdfpseudo]').forEach((el) => {      // hide the owner's own text, keep its ::before/::after visible
    Array.from(el.childNodes).forEach((n) => {
      if (n.nodeType === 3 && n.nodeValue.trim()) {
        const sp = el.ownerDocument.createElement('span');
        hideText(sp);
        el.replaceChild(sp, n); sp.appendChild(n);
      }
    });
  });
  root.querySelectorAll('*').forEach((el) => {
    const v = el.getAttribute('data-pdfv');
    if (v) {
      if (/\bg\b/.test(v)) el.style.setProperty('background-color', 'transparent', 'important');
      if (/\bb\b/.test(v)) el.style.setProperty('border-color', 'transparent', 'important');
    }
    if (el.closest('svg') || el.closest('.katex') || el.hasAttribute('data-pdfkeep') || el.hasAttribute('data-pdfpseudo')) return;
    hideText(el);
  });
}

function _vecParseColor(str) {
  if (!str || str === 'transparent') return null;
  const n = String(str).match(/-?[\d.]+%?/g);
  if (!n || n.length < 3) return null;
  const v = n.map((x, i) => (x.endsWith('%') ? (i < 3 ? parseFloat(x) * 2.55 : parseFloat(x) / 100) : parseFloat(x)));
  return { r: Math.max(0, Math.min(255, v[0])) / 255, g: Math.max(0, Math.min(255, v[1])) / 255, b: Math.max(0, Math.min(255, v[2])) / 255, a: v.length > 3 && isFinite(v[3]) ? v[3] : 1 };
}
function _vecCase(t, tt) {
  if (tt === 'uppercase') return t.toUpperCase();
  if (tt === 'lowercase') return t.toLowerCase();
  if (tt === 'capitalize') return t.replace(/^(\S)/, (m) => m.toUpperCase());
  return t;
}
function _vecListMarkerText(li, type) {
  const list = li.parentElement;
  let n = 1;
  if (list && list.tagName === 'OL') {
    n = parseInt(list.getAttribute('start'), 10); if (!isFinite(n)) n = 1;
    for (const c of Array.from(list.children)) {
      if (c.tagName !== 'LI') continue;
      if (c.hasAttribute('value') && isFinite(parseInt(c.getAttribute('value'), 10))) n = parseInt(c.getAttribute('value'), 10);
      if (c === li) break;
      n++;
    }
  }
  const alpha = (k, up) => { let o = ''; k = Math.max(1, k); while (k > 0) { k--; o = String.fromCharCode(97 + (k % 26)) + o; k = Math.floor(k / 26); } return up ? o.toUpperCase() : o; };
  const roman = (k, up) => { const m = [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']]; let o = ''; k = Math.max(1, k); m.forEach(([v, s]) => { while (k >= v) { o += s; k -= v; } }); return up ? o.toUpperCase() : o; };
  let t;
  switch (type) {
    case 'lower-alpha': case 'lower-latin': t = alpha(n, false); break;
    case 'upper-alpha': case 'upper-latin': t = alpha(n, true); break;
    case 'lower-roman': t = roman(n, false); break;
    case 'upper-roman': t = roman(n, true); break;
    case 'decimal-leading-zero': t = (n < 10 ? '0' : '') + n; break;
    case 'bengali': t = String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]); break;
    default: t = String(n);
  }
  return t + '.';
}

// ---- measuring one laid-out page element (runs in the live DOM) ----
const _VEC_SPRITE_PAD = 4;   // CSS px of transparent margin around every equation sprite
function _vecMeasurePage(root, fx, opts) {
  const spriteMode = !(opts && opts.noSprites) && window.PDF_FAST_EQUATIONS !== false;
  const base = root.getBoundingClientRect();
  const W = PDF_LAYOUT.width, H = PDF_LAYOUT.height;
  const out = { boxes: [], words: [], ghosts: [], markers: [], eqs: [], sprites: [], needsRaster: false, sharp: false, kept: 0, reasons: [] };
  const need = (why, el) => { out.needsRaster = true; if (/^(media|kept-word|pseudo-content|bgimage)/.test(why)) out.sharp = true; if (out.reasons.length < 12) out.reasons.push(why + (el && el.tagName ? ':' + el.tagName.toLowerCase() + (el.className && el.className.baseVal === undefined ? '.' + el.className : '') : '')); };
  const csMap = new Map();
  const CS = (el) => { let c = csMap.get(el); if (!c) { c = getComputedStyle(el); csMap.set(el, c); } return c; };
  const hiddenMap = new Map();
  const isHidden = (el) => {
    if (!el || el === root) return false;
    if (hiddenMap.has(el)) return hiddenMap.get(el);
    const c = CS(el);
    const h = c.display === 'none' || c.visibility === 'hidden' || c.visibility === 'collapse' || parseFloat(c.opacity) === 0 || isHidden(el.parentElement);
    hiddenMap.set(el, h); return h;
  };
  const opMap = new Map();
  const opacityOf = (el) => {
    if (!el || el === root) return 1;
    if (opMap.has(el)) return opMap.get(el);
    const o = (parseFloat(CS(el).opacity) || 1) * opacityOf(el.parentElement);
    opMap.set(el, o); return o;
  };
  const rel = (r) => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
  const onPage = (b) => b.x < W && b.y < H && b.x + b.w > 0 && b.y + b.h > 0;
  const all = Array.from(root.querySelectorAll('*'));
  const inSvgOrMath = (el) => !!el.closest('svg, .katex');

  // elements whose subtree needs the raster layer ("dirty") can't have their boxes vectorised
  const dirty = new Set();
  const markUp = (el) => { for (let n = el; n && n !== root; n = n.parentElement) { if (dirty.has(n)) break; dirty.add(n); } };
  // An equation that can be reproduced exactly on its own becomes a "sprite": rendered once, in a shared sheet, as a
  // transparent PNG, and placed above the vector boxes. Anything unusual (transforms, clipping, opacity) stays in the
  // classic full-page raster layer, so the output is never worse than before.
  const makeSprite = (m) => {
    if (!spriteMode || !m.classList.contains('katex') || m.closest('svg')) return false;
    const se = (m.parentElement && m.parentElement.classList.contains('katex-display')) ? m.parentElement : m;
    const r = se.getBoundingClientRect();
    if (!(r.width > 1 && r.height > 1)) return false;
    if (se.getClientRects().length > 1) return false;   // FIX: equation wrapped over 2 lines -> one box would cover both lines (garbled picture)
    if (opacityOf(se) !== 1) return false;
    for (let n = se; n; n = n.parentElement) {
      const c = CS(n);
      if ((c.transform && c.transform !== 'none') || (c.filter && c.filter !== 'none') || (c.zoom && c.zoom !== '1' && c.zoom !== 'normal')) return false;
      if (n === root) break;
    }
    const cse = CS(se);
    if ((cse.overflowX !== 'visible' || cse.overflowY !== 'visible') && (se.scrollWidth > se.clientWidth + 2 || se.scrollHeight > se.clientHeight + 2)) return false;
    m.style.setProperty('color', CS(m).color, 'important');
    se.setAttribute('data-pdfsprite', '1');
    const box = rel(r);
    const node = se.cloneNode(true); node.removeAttribute('data-pdfsprite');
    node.querySelectorAll('.katex-mathml').forEach((e) => e.style.setProperty('display', 'none', 'important'));   // html2canvas ignores clip: MathML text would show up beside the real glyphs
    out.sprites.push({ node, x: box.x, y: box.y, w: box.w, h: box.h, fs: CS(se.parentElement || se).fontSize, color: CS(m).color, disp: se !== m });
    return true;
  };
  root.querySelectorAll('img, svg, canvas, video, iframe, picture, object, embed, .katex').forEach((m) => {
    if (m.closest('svg') && m.tagName.toLowerCase() !== 'svg') return;
    if (m.classList && m.classList.contains('katex') && spriteMode && m.parentElement && m.parentElement.closest('[data-pdfsprite]')) return;   // inside a sprite
    if (!isHidden(m)) {
      if (makeSprite(m)) return;
      need('media', m); markUp(m);
      // equations keep their own colour in the raster layer (their parent's text is hidden, and colour is inherited)
      if (m.classList && m.classList.contains('katex') && !(m.parentElement && m.parentElement.closest('.katex'))) m.style.setProperty('color', CS(m).color, 'important');
    }
  });
  {   // the page element itself is not part of `all`: a theme paints a gradient / grid / tint on it
    const rc = CS(root), rbg = _vecParseColor(rc.backgroundColor);
    const tinted = !!(rbg && rbg.a > 0 && !(rbg.r > 0.99 && rbg.g > 0.99 && rbg.b > 0.99));
    if ((rc.backgroundImage && rc.backgroundImage !== 'none') || tinted) need('page-theme-bg', root);
  }
  all.forEach((el) => {
    if (inSvgOrMath(el) || isHidden(el)) return;
    const c = CS(el);
    if (c.backgroundImage && c.backgroundImage !== 'none') { need('bgimage', el); markUp(el); }
    // generated content (::before / ::after text) is drawn by the raster layer, together with its owner's own text
    for (const ps of ['::before', '::after']) {
      const pc = getComputedStyle(el, ps).content;
      if (pc && pc !== 'none' && pc !== 'normal' && pc !== '""' && pc !== "''") {
        // Only the generated ::before/::after content is rasterised; the element's own text stays vector.
        el.setAttribute('data-pdfpseudo', '1');
        el.style.setProperty('color', c.color, 'important');
        need('pseudo-content', el);
        break;
      }
    }
  });

  // ---- boxes: solid backgrounds + borders, in DOM order ----
  all.forEach((el) => {
    if (inSvgOrMath(el) || isHidden(el)) return;
    const c = CS(el);
    const r = el.getBoundingClientRect();
    if (r.width < 0.5 || r.height < 0.5) return;
    const bg = _vecParseColor(c.backgroundColor);
    const hasBg = !!(bg && bg.a > 0) && (!c.backgroundImage || c.backgroundImage === 'none');
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((sd) => ({
      w: parseFloat(c['border' + sd + 'Width']) || 0, st: c['border' + sd + 'Style'], col: _vecParseColor(c['border' + sd + 'Color'])
    }));
    const hasBorder = sides.some((s) => s.w > 0 && s.st !== 'none' && s.st !== 'hidden' && s.col && s.col.a > 0);
    const hasShadow = c.boxShadow && c.boxShadow !== 'none';
    if (!hasBg && !hasBorder && !hasShadow) return;
    if (hasShadow) need('shadow', el);
    if (!hasBg && !hasBorder) return;
    const rad = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => parseFloat(c['border' + k + 'Radius']) || 0);
    const hasRad = rad.some((v) => v > 0);
    let ok = !dirty.has(el);
    if (ok && hasBorder && hasRad) {
      const f = sides[0];
      ok = sides.every((s) => s.w === f.w && s.st === f.st && s.col && f.col && s.col.r === f.col.r && s.col.g === f.col.g && s.col.b === f.col.b && s.col.a === f.col.a);
    }
    if (!ok) { need('box-not-vectorisable', el); return; }
    const box = rel(r);
    const op = opacityOf(el);
    const tags = [];
    if (hasBg) { if (onPage(box)) out.boxes.push({ k: 'fill', ...box, c: bg, a: bg.a * op, rad }); tags.push('g'); }
    if (hasBorder) {
      const collapse = c.display === 'table-cell' && el.closest('table') && CS(el.closest('table')).borderCollapse === 'collapse';
      if (onPage(box)) out.boxes.push({ k: 'border', ...box, sides, rad, a: op, collapse: !!collapse });
      tags.push('b');
    }
    el.setAttribute('data-pdfv', tags.join(' '));
  });

  // ---- words ----
  const mctx = document.createElement('canvas').getContext('2d');
  const metricCache = new Map();
  const metricsOf = (c) => {
    const key = c.fontStyle + c.fontWeight + c.fontSize + c.fontFamily;
    let m = metricCache.get(key);
    if (!m) {
      const fs = parseFloat(c.fontSize) || 14;
      mctx.font = `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
      const t = mctx.measureText('Hg');
      m = { asc: t.fontBoundingBoxAscent != null ? t.fontBoundingBoxAscent : fs * 0.8, desc: t.fontBoundingBoxDescent != null ? t.fontBoundingBoxDescent : fs * 0.2 };
      metricCache.set(key, m);
    }
    return m;
  };
  const decoMap = new Map();
  const decoOf = (el) => {
    if (!el || el === root) return '';
    if (decoMap.has(el)) return decoMap.get(el);
    const d = (CS(el).textDecorationLine || '') + ' ' + decoOf(el.parentElement);
    decoMap.set(el, d); return d;
  };
  const baselineOf = (rect, c) => { const m = metricsOf(c); return rect.top - base.top + (rect.height - (m.asc + m.desc)) / 2 + m.asc; };

  const SKIP = 'svg, .katex, script, style, noscript, .page-footer-number';
  const keepJobs = [];
  let seq = 0;
  const BNRE = /[\u0980-\u09FF\u0964\u0965]/;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const firstWordOf = new Map();           // li -> rect of its first word (for markers)
  // Bengali syllable clusters (base consonant + conjuncts + every vowel sign, e-kar included). The BROWSER measures where each
  // cluster starts, so the PDF can pin every cluster to that exact x. A pre-base vowel sign (ে ৈ ো ৌ ি) is drawn left of its
  // consonant; shaping the whole word in one run let it drift away from the previous letter ("ক রে" instead of "করে").
  const BN_CLUSTER = /(?:[অ-হৎড়-য়](?:্[‌‍]?[ক-হড়-য়])*|[ঀ-৿]|[^ঀ-৿‌‍])[়া-্ৗঁ-ঃ‌‍]*/g;
  // SELF-CHECK: the browser's own width for a piece of Bengali text is compared with the width the PDF glyph layout (fontkit)
  // would give. If they disagree, the PDF layout is NOT the same as what the browser draws (that is exactly what makes a vowel
  // sign drift away from its letter), so that word is not drawn as vector glyphs: it stays in the raster layer, which is the
  // browser's own picture of the word (with an invisible text layer on top, so copy / search still work).
  const bnFits = (str, wpx, fsz) => {
    try {
      const sh = fx.bn.shape(str);
      const exp = sh.adv / fx.bn.upem * fsz;
      const ok = Math.abs(exp - wpx) <= Math.max(0.9, wpx * 0.03);
      if (!ok) { const L = (window.__pdfBnMismatch = window.__pdfBnMismatch || []); if (L.length < 80) L.push({ text: str, browserPx: +wpx.toFixed(1), pdfPx: +exp.toFixed(1) }); }
      // A width difference is only logged. It must NOT send the word to html2canvas: that path cannot shape Bengali, so e-kar / i-kar
      // come out small and detached from their consonant. The vector path pins every syllable to the browser x and fits its width itself.
      return true;
    } catch (_) { return true; }
  };
  // returns: array of clusters | null (not applicable, draw the word as one run) | false (layout mismatch -> raster)
  const bnClusters = (node, start, str, fsz) => {
    try {
      return null;   // NATIVE SHAPING: never split a Bengali word into pinned syllables; the font lays the whole word out itself
      if (!BNRE.test(str)) return null;
      const parts = str.match(BN_CLUSTER);
      if (!parts || parts.length < 2 || parts.join('') !== str) return null;
      const rg = document.createRange(); const res = []; let off = 0;
      for (const p of parts) {
        rg.setStart(node, start + off); rg.setEnd(node, start + off + p.length);
        const rr = Array.from(rg.getClientRects()).filter((q) => q.width > 0.2 && q.height > 0.4);
        if (rr.length !== 1) return null;                 // wrapped / odd layout: keep whole-word drawing
        if (/[ঀ-৿]/.test(p) && !bnFits(p, rr[0].width, fsz)) return false;
        res.push({ t: p, x: rr[0].left - base.left, w: rr[0].width });
        off += p.length;
      }
      return res;
    } catch (_) { return null; }
  };
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || parent.closest(SKIP) || isHidden(parent)) continue;
    const c = CS(parent);
    const txt = n.nodeValue;
    const ownerKept = parent.hasAttribute('data-pdfkeep') && !(n.parentElement.hasAttribute('data-pdfkeep') && n.parentElement.getAttribute('data-pdfkeep') === 'w');
    const col = _vecParseColor(c.color) || { r: 0, g: 0, b: 0, a: 1 };
    const op = opacityOf(parent);
    const deco = decoOf(parent);
    const fs = parseFloat(c.fontSize) || 14;
    const re = /\S+/g;
    let m;
    while ((m = re.exec(txt))) {
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const rects = Array.from(range.getClientRects()).filter((q) => q.width > 0.4 && q.height > 0.4);
      if (!rects.length) continue;
      const box = rel(rects[0]);
      if (!onPage(box)) continue;
      const li = parent.closest('li');
      if (li && !firstWordOf.has(li)) firstWordOf.set(li, { rect: rects[0], c, col, op });
      const word = _vecCase(m[0], c.textTransform);
      let pick = (ownerKept || rects.length > 1 || parent.hasAttribute('data-pdfkeep')) ? null : fx.pick(c, word);
      let wcl = null;
      if (pick && pick.bn) {
        if (!bnFits(pick.t || word, box.w, fs)) pick = null;
        else if (!pick.t && c.textTransform === 'none') { wcl = bnClusters(n, m.index, m[0], fs); if (wcl === false) { pick = null; wcl = null; } }
      }
      // a Bengali word glued to punctuation/Latin ("সংজ্ঞা,") is split into runs so each run gets a font that covers it
      if (!pick && rects.length === 1 && !parent.hasAttribute('data-pdfkeep') && BNRE.test(m[0]) && c.textTransform === 'none') {
        const parts = []; const sre = /[\u0980-\u09FF\u0964\u0965\u200C\u200D]+|[^\u0980-\u09FF\u0964\u0965\u200C\u200D]+/g; let sm, ok = true;
        while ((sm = sre.exec(m[0]))) {
          range.setStart(n, m.index + sm.index); range.setEnd(n, m.index + sm.index + sm[0].length);
          const rr = Array.from(range.getClientRects()).filter((q) => q.width > 0.4 && q.height > 0.4);
          let pk = rr.length === 1 ? fx.pick(c, sm[0]) : null;
          let pcl = null;
          if (pk && pk.bn) {
            if (!bnFits(pk.t || sm[0], rr[0].width, fs)) pk = null;
            else if (!pk.t) { pcl = bnClusters(n, m.index + sm.index, sm[0], fs); if (pcl === false) { pk = null; pcl = null; } }
          }
          if (!pk) { ok = false; break; }
          parts.push({ orig: sm[0], pk, rect: rr[0], off: sm.index, cl: pcl });
        }
        if (ok && parts.length > 1) {
          parts.forEach((pt) => {
            const bx = rel(pt.rect);
            const cl = pt.cl || null;
            out.words.push({ seq: seq++, orig: pt.orig, t: pt.pk.t || pt.orig, x: bx.x, y: bx.y, w: bx.w, h: bx.h, base: baselineOf(pt.rect, c), fs, color: col, a: col.a * op, font: pt.pk, clusters: cl, u: /underline/.test(deco), st: /line-through/.test(deco) });
          });
          continue;
        }
      }
      if (!pick) {
        keepJobs.push({ n, s: m.index, e: m.index + m[0].length, color: c.color }); out.kept++; need('kept-word:' + word, parent);
        // the pixels come from the raster layer, but the word still gets an invisible text layer (select / search / copy)
        out.ghosts.push({ seq: seq++, t: word, x: box.x, y: box.y, w: box.w, h: box.h, base: baselineOf(rects[0], c), fs });
        continue;
      }
      out.words.push({ seq: seq++, orig: pick.t || word, t: pick.t || word, x: box.x, y: box.y, w: box.w, h: box.h, base: baselineOf(rects[0], c), fs, color: col, a: col.a * op, font: pick, clusters: wcl, u: /underline/.test(deco), st: /line-through/.test(deco) });
    }
  }
  // words the vector fonts cannot draw stay in the raster layer (original look, just not zoom-proof / selectable)
  for (let i = keepJobs.length - 1; i >= 0; i--) {
    const j = keepJobs[i];
    try {
      range.setStart(j.n, j.s); range.setEnd(j.n, j.e);
      const sp = document.createElement('span');
      sp.setAttribute('data-pdfkeep', 'w');
      sp.style.setProperty('color', j.color, 'important');
      range.surroundContents(sp);
    } catch (_) { /* leave as is */ }
  }

  // ---- list markers ----
  root.querySelectorAll('li').forEach((li) => {
    if (inSvgOrMath(li) || isHidden(li)) return;
    const c = CS(li);
    if (c.display !== 'list-item' || c.listStyleType === 'none') return;
    const fw = firstWordOf.get(li);
    if (!fw) return;
    const lr = li.getBoundingClientRect();
    const fs = parseFloat(c.fontSize) || 14;
    const contentLeft = lr.left - base.left + (parseFloat(c.paddingLeft) || 0) + (parseFloat(c.borderLeftWidth) || 0);
    const type = c.listStyleType;
    const mk = { kind: 'text', x: contentLeft, base: baselineOf(fw.rect, c), fs, color: fw.col, a: fw.col.a * fw.op, c };
    if (type === 'disc' || type === 'circle' || type === 'square') mk.kind = type; else mk.text = _vecListMarkerText(li, type);
    out.markers.push(mk);
  });

  // ---- equations: invisible TeX text so they stay searchable (pixels come from the raster layer) ----
  root.querySelectorAll('.katex-eq, .katex').forEach((eq) => {
    if (eq.parentElement && eq.parentElement.closest('.katex-eq, .katex')) return;
    if (isHidden(eq)) return;
    const ann = eq.querySelector('annotation[encoding="application/x-tex"]');
    const t = (eq.getAttribute('data-latex') || (ann && ann.textContent) || '').replace(/\s+/g, ' ').trim();
    const box = rel(eq.getBoundingClientRect());
    const hh = eq.querySelector('.katex-html') || eq;
    const txt = (hh.textContent || '').replace(/[\u200B\u00A0]/g, ' ').replace(/\u2212/g, '-').replace(/\s+/g, ' ').trim();
    if (t && onPage(box)) out.eqs.push({ t, txt, ...box, fs: parseFloat(CS(eq).fontSize) || 14 });
  });
  return out;
}

// ---- Bengali syllable segmentation + split-vowel helpers (pure functions, no font needed) ----
// WHY SYLLABLES: Indic shaping is defined per syllable (HarfBuzz = the engine Chrome uses on screen, and Uniscribe, both cut the text
// into syllables first and reorder / substitute inside each one). fontkit does NOT confine its GSUB lookups to a syllable, so when a
// whole word is handed over in one run, contextual lookups can leak across a syllable border and a pre-base vowel sign (e-kar ে,
// ai-kar ৈ, i-kar ি) lands in the wrong place or glued to the wrong letter. Every syllable is therefore shaped on its own and the
// glyph runs are concatenated.
const _BN_C = '[\\u0995-\\u09B9\\u09CE\\u09DC-\\u09DF\\u09F0\\u09F1]';                                   // consonants (incl. ৎ  য় ড় ঢ় ৰ ৱ)
const _BN_SIGN = '[\\u0981-\\u0983\\u09BC\\u09BE-\\u09C4\\u09C7\\u09C8\\u09CB\\u09CC\\u09D7\\u09E2\\u09E3\\u200C\\u200D]';  // ঁ ং ঃ nukta, vowel signs, ZWNJ/ZWJ
const _BN_SYLLABLE_RE = new RegExp(
  '(?:' + _BN_C + '|[\\u0985-\\u0994])\\u09BC?[\\u200C\\u200D]?(?:\\u09CD[\\u200C\\u200D]?' + _BN_C + '\\u09BC?[\\u200C\\u200D]?)*(?:\\u09CD[\\u200C\\u200D]?)?' + _BN_SIGN + '*' +   // consonant OR independent vowel (অ্যা = অ + ্য + া !), then conjunct chain (ZWJ allowed: র‍্য), then its signs
  '|[^\\u0980-\\u09FF\\u200C\\u200D]+' +                                                                                           // Latin, digits, punctuation, danda
  '|[\\u0980-\\u09FF\\u200C\\u200D]', 'g');                                                                                        // any other lone Bengali-block code point
const _VEC_BN_PRE = new Set([0x09BF, 0x09C7, 0x09C8]);   // vowel signs that are DRAWN LEFT of their consonant: ি ে ৈ
function _vecBnIsCons(cp) { return (cp >= 0x0995 && cp <= 0x09B9) || cp === 0x09CE || (cp >= 0x09DC && cp <= 0x09DF) || cp === 0x09F0 || cp === 0x09F1; }
// self-test material: [text, the pre-base vowel sign that must come out BEFORE the consonant glyph(s)]
const _VEC_BN_PRE_TESTS = [
  ['কে', 0x09C7],                 // কে
  ['কো', 0x09C7],                 // কো   (o-kar: ে goes left, া stays right)
  ['কৌ', 0x09C7],                 // কৌ   (au-kar)
  ['কৈ', 0x09C8],                 // কৈ
  ['কি', 0x09BF],                 // কি
  ['ক্ষে', 0x09C7],     // ক্ষে  (the sign must precede the WHOLE conjunct)
  ['স্ট্রো', 0x09C7]   // স্ট্রো
];
const _VEC_BN_CONJ_TESTS = ['ক্ষ', 'ক্র', 'র্ক'];   // ক্ষ  ক্র  র্ক  (must NOT stay a plain letter+hasant sequence)
// OpenType script argument for fontkit's layout(): tried in this order, the first best-scoring one wins.
// 'beng' stays first = what the exporter always forced, so a font that already works keeps its exact current output.
const _VEC_BN_SCRIPT_CANDIDATES = [['beng', 'beng'], ['bng2+beng', ['bng2', 'beng']], ['bng2', 'bng2'], ['auto', undefined]];

// ---- fonts for the vector text ----
// ---- real shaped Bengali text for pdf-lib (GSUB+GPOS via fontkit, per-glyph placement, ToUnicode) ----
function _vecCreateBnFont(pdfDoc, bytes) {
  const L = window.PDFLib, fk = window.fontkit;
  const font = fk.create(bytes);
  const upem = font.unitsPerEm || 1000, k1000 = 1000 / upem;
  const subset = font.createSubset();
  const used = new Map();                       // subset gid -> { w, uni }
  const ctx = pdfDoc.context, ref = ctx.nextRef(), key = 'FBn' + ref.objectNumber;
  const gsCache = new Map();
  const isZW = (cp) => cp === 0x200B || cp === 0x200C || cp === 0x200D;
  const hasCp = (cp) => { try { return font.hasGlyphForCodePoint(cp); } catch (_) { return false; } };

  // o-kar ো (U+09CB) and au-kar ৌ (U+09CC) are TWO glyphs in Bengali: ে goes LEFT of the consonant, া / ৗ stays RIGHT of it.
  // Written out as ে + া / ে + ৗ (their canonical decomposition) every shaper reorders them correctly. Left as one code point, a
  // shaper that does not run the Indic rules draws the whole two-sided glyph after the consonant: the "detached o-kar".
  const prep = (s) => String(s).replace(/[োৌ]/g, (ch) => {
    const b = ch === 'ো' ? 0x09BE : 0x09D7;
    return (hasCp(0x09C7) && hasCp(b)) ? String.fromCharCode(0x09C7, b) : ch;
  });

  // ---- SELF-TEST: pick the OpenType script that really makes fontkit run the Bengali rules for THIS font ----
  // (the old code forced 'beng'; for a font whose Bengali lookups sit under 'bng2' that silently switched shaping OFF, and the
  //  "did shaping activate?" check compared the argument with itself, so it could never fail.)
  const rawLayout = (str, sc) => font.layout(str, undefined, sc);
  const cpsOf = (run) => run.glyphs.map((g) => (g.codePoints && g.codePoints.length) ? g.codePoints : []);
  const nominalIds = (str) => Array.from(str).map((ch) => font.glyphForCodePoint(ch.codePointAt(0)).id);
  const evalCandidate = (label, sc) => {
    const r = { label, sc, pre: 0, preFailed: [], conj: 0, error: '' };
    _VEC_BN_PRE_TESTS.forEach(([s, pre]) => {
      try {
        const cps = cpsOf(rawLayout(prep(s), sc));
        const pi = cps.findIndex((c) => c.indexOf(pre) >= 0);          // glyph that carries the vowel sign
        const bi = cps.findIndex((c) => c.some(_vecBnIsCons));         // first glyph that carries a consonant
        if (pi < 0 || bi < 0 || pi <= bi) r.pre++; else r.preFailed.push(s);   // pi === bi: fused into one glyph = fine
      } catch (e) { r.preFailed.push(s); r.error = String(e && e.message || e); }
    });
    _VEC_BN_CONJ_TESTS.forEach((s) => {
      try {
        const str = prep(s), ids = rawLayout(str, sc).glyphs.map((g) => g.id), nom = nominalIds(str);
        if (!(ids.length === nom.length && ids.every((v, i) => v === nom[i]))) r.conj++;   // anything but the raw letter + hasant glyphs = shaped
      } catch (e) { r.error = String(e && e.message || e); }
    });
    r.score = r.pre + r.conj;
    return r;
  };
  let best = null;
  const tried = _VEC_BN_SCRIPT_CANDIDATES.map(([label, sc]) => {
    const r = evalCandidate(label, sc);
    if (!best || r.score > best.score) best = r;                       // strict '>': on a tie the earlier candidate stays
    return label + ':' + r.score;
  });
  const scriptArg = best.sc;
  const diag = {
    script: best.label, tried, preOK: best.pre + '/' + _VEC_BN_PRE_TESTS.length, preFailed: best.preFailed,
    conjOK: best.conj + '/' + _VEC_BN_CONJ_TESTS.length, shaped: best.conj >= 2, netFixes: 0, error: best.error, font: window.__pdfBengaliFont || '?'
  };

  // ---- shape ONE syllable (cached). Safety net: a pre-base vowel sign that came out AFTER its consonant is moved to the front ----
  // Full-font embedding (default for TrueType-outline fonts such as Kalpurush.ttf): fontkit's subsetter rewrites glyph data, and
  // alternate / composite glyphs appended at the end of the font (Kalpurush's pre-base e-kar is glyph 433, ai-kar 434) can come out
  // shrunken or detached. Embedding the original font file keeps every glyph byte-exact. window.PDF_BN_SUBSET = true restores subsetting.
  const sig = bytes && bytes.length > 4 ? String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) : '';
  const fullEmbed = window.PDF_BN_SUBSET !== true && (sig === '\u0000\u0001\u0000\u0000' || sig === 'true');
  diag.fullEmbed = fullEmbed;
  try { const eg = font.glyphForCodePoint(0x09C7); const sg = font.layout('\u09B0\u09C7', undefined, scriptArg).glyphs[0]; diag.eKarGlyph = { nominal: eg.id, shaped: sg.id, shapedComposite: (sg._decode && sg._decode() && sg._decode().numberOfContours < 0) || false }; } catch (_) { /* diagnostic only */ }
  const chunkCache = new Map();
  const shapeChunk = (str) => {
    let r = chunkCache.get(str);
    if (r) return r;
    let items;
    try {
      const run = rawLayout(str, scriptArg);
      items = run.glyphs.map((g, i) => ({ g, cps: g.codePoints || [], xa: run.positions[i].xAdvance || 0, xo: run.positions[i].xOffset || 0, yo: run.positions[i].yOffset || 0 }));
    } catch (e) {          // the layout engine refused this piece: draw nominal glyphs, so the word is never silently dropped
      items = Array.from(str).map((ch) => { const cp = ch.codePointAt(0), g = font.glyphForCodePoint(cp); return { g, cps: [cp], xa: g.advanceWidth || 0, xo: 0, yo: 0 }; });
    }
    // অ্যা / এ্যা / আ্যা ...: fontkit's Indic shaper does not treat an independent VOWEL as a base, so the hasant + য after it stay
    // as separate full-width glyphs (the word comes out ~0.7em too wide and its neighbours overlap). Browsers (HarfBuzz) do form it.
    // The syllable is shaped with a consonant (ক) standing in for the vowel - that makes the font run its ya-phala / ra-phala
    // rules - and the stand-in glyph is then swapped for the real vowel glyph. Only done when ক came out as a plain, unfused glyph.
    if (/^[\u0985-\u0994]\u09CD/.test(str)) {
      try {
        const sr = rawLayout('\u0995' + str.slice(1), scriptArg);
        const g0 = sr.glyphs[0];
        if (g0 && g0.codePoints && g0.codePoints.length === 1 && g0.codePoints[0] === 0x0995 && sr.glyphs.length > 1) {
          const vg = font.glyphForCodePoint(str.codePointAt(0));
          items = sr.glyphs.map((g, i) => ({ g: i === 0 ? vg : g, cps: i === 0 ? [str.codePointAt(0)] : (g.codePoints || []), xa: i === 0 ? (vg.advanceWidth || 0) : (sr.positions[i].xAdvance || 0), xo: sr.positions[i].xOffset || 0, yo: sr.positions[i].yOffset || 0 }));
          diag.vowelConj = (diag.vowelConj || 0) + 1;
        }
      } catch (_) { /* keep the plain layout */ }
    }
    if (/[ঀ-৿]/.test(str)) {
      for (let i = 1; i < items.length; i++) {
        const c = items[i].cps;
        if (c.length === 1 && _VEC_BN_PRE.has(c[0]) && items.slice(0, i).some((it) => it.cps.some(_vecBnIsCons))) {
          items.unshift(items.splice(i, 1)[0]);       // ে ৈ ি belong in FRONT of the syllable's consonant(s)
          diag.netFixes++;
        }
      }
    }
    // Kalpurush: fontkit swaps the pre-base e-kar (glyph 105, 426 wide) for a narrower alternate (glyph 433, 303 wide) that the browser
    // does not use, so every ে / ো came out small and cut off from its consonant. The regular glyph is kept (as the browser draws it).
    // window.PDF_BN_E_ALTERNATE = true gives the old behaviour back.
    if (window.PDF_BN_E_ALTERNATE !== true) {
      items.forEach((it) => {
        if (it.cps.length === 1 && it.cps[0] === 0x09C7) {
          const ng = font.glyphForCodePoint(0x09C7);
          if (ng && ng.id !== it.g.id) { it.g = ng; it.xa = ng.advanceWidth || it.xa; diag.eNominal = (diag.eNominal || 0) + 1; }
        }
      });
    }
    let pen = 0; const gl = [];
    items.forEach((it) => {
      const gid = fullEmbed ? it.g.id : subset.includeGlyph(it.g);   // full embed: real glyph ids, no subsetting
      if (!used.has(gid)) used.set(gid, { w: it.g.advanceWidth, uni: (it.cps && it.cps.length) ? String.fromCodePoint.apply(null, it.cps) : '' });
      gl.push({ gid, x: pen + it.xo, y: it.yo });
      pen += it.xa;
    });
    r = { glyphs: gl, adv: pen };
    chunkCache.set(str, r);
    return r;
  };

  const api = {
    key, upem, diag,
    covers(text) {
      for (const ch of prep(text)) { const cp = ch.codePointAt(0); if (isZW(cp)) continue; if (!font.hasGlyphForCodePoint(cp)) return false; }
      return true;
    },
    has(cp) { return font.hasGlyphForCodePoint(cp); },
    shape(text) {
      const glyphs = []; let pen = 0;
      (prep(text).match(_BN_SYLLABLE_RE) || []).forEach((ch) => {
        const r = shapeChunk(ch);
        r.glyphs.forEach((g) => glyphs.push({ gid: g.gid, x: pen + g.x, y: g.y }));
        pen += r.adv;
      });
      return { glyphs, adv: pen };
    },
    // draws one shaped run; (x, baselineY) in PDF points. Returns nothing.
    draw(page, shaped, x, y, size, color, opacity, embolden, hs) {
      hs = (hs && Math.abs(hs - 1) > 0.005) ? hs : 1;
      const sc = size / upem, ops = [], O = L.PDFOperator.of, N = L.PDFOperatorNames;
      page.node.setFontDictionary(L.PDFName.of(key), ref);
      ops.push(O(N.PushGraphicsState));
      if (opacity != null && opacity < 0.999) {
        const kk = String(Math.round(opacity * 1000));
        let gsRef = gsCache.get(kk);
        if (!gsRef) { gsRef = ctx.register(ctx.obj({ Type: 'ExtGState', ca: opacity, CA: opacity })); gsCache.set(kk, gsRef); }
        const gsName = L.PDFName.of('GBn' + kk + '_' + ref.objectNumber);
        page.node.setExtGState(gsName, gsRef);
        ops.push(O(N.SetGraphicsStateParams, [gsName]));
      }
      ops.push(O(N.NonStrokingColorRgb, [L.asPDFNumber(color.r), L.asPDFNumber(color.g), L.asPDFNumber(color.b)]));
      if (embolden) {   // faux bold in the SAME text run (fill + thin stroke), so copy/search never sees duplicate text
        ops.push(O(N.StrokingColorRgb, [L.asPDFNumber(color.r), L.asPDFNumber(color.g), L.asPDFNumber(color.b)]));
        ops.push(O(N.SetLineWidth, [L.asPDFNumber(Math.max(0.15, size * 0.014))]));
        ops.push(O(N.SetTextRenderingMode, [L.asPDFNumber(2)]));
      }
      ops.push(O(N.BeginText));
      if (hs !== 1 && N.SetTextHorizontalScaling) ops.push(O(N.SetTextHorizontalScaling, [L.asPDFNumber(hs * 100)]));
      ops.push(O(N.SetFontAndSize, [L.PDFName.of(key), L.asPDFNumber(size)]));
      shaped.glyphs.forEach((g) => {
        ops.push(O(N.SetTextMatrix, [1, 0, 0, 1, x + g.x * sc * hs, y + g.y * sc].map((v) => L.asPDFNumber(v))));
        ops.push(O(N.ShowText, [L.PDFHexString.of(g.gid.toString(16).padStart(4, '0'))]));
      });
      ops.push(O(N.EndText));
      ops.push(O(N.PopGraphicsState));
      page.pushOperators.apply(page, ops);
    },
    async finish() {
      if (!used.size) return;   // a font that was drawn with must always be finished, else its object stays dangling
      let fontBytes;
      if (fullEmbed) fontBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      else {
        const chunks = await new Promise((resolve) => { const c = []; subset.encodeStream().on('data', (d) => c.push(d)).on('end', () => resolve(c)); });
        let total = 0; chunks.forEach((c) => { total += c.length; });
        fontBytes = new Uint8Array(total); let o = 0; chunks.forEach((c) => { fontBytes.set(c, o); o += c.length; });
      }
      const name = 'AAAAAA+BnText';
      const ff = ctx.register(ctx.flateStream(fontBytes, { Length1: fontBytes.length }));
      const bb = font.bbox || { minX: 0, minY: -300, maxX: 1000, maxY: 900 };
      const desc = ctx.register(ctx.obj({
        Type: 'FontDescriptor', FontName: name, Flags: 4,
        FontBBox: [bb.minX * k1000, bb.minY * k1000, bb.maxX * k1000, bb.maxY * k1000].map(Math.round),
        ItalicAngle: 0, Ascent: Math.round((font.ascent || 900) * k1000), Descent: Math.round((font.descent || -250) * k1000),
        CapHeight: Math.round((font.capHeight || font.ascent || 700) * k1000), StemV: 80, FontFile2: ff
      }));
      const W = []; Array.from(used.keys()).sort((a, b) => a - b).forEach((gid) => { W.push(gid, [Math.round(used.get(gid).w * k1000)]); });
      const cid = ctx.register(ctx.obj({
        Type: 'Font', Subtype: 'CIDFontType2', BaseFont: name,
        CIDSystemInfo: { Registry: L.PDFString.of('Adobe'), Ordering: L.PDFString.of('Identity'), Supplement: 0 },
        FontDescriptor: desc, W, DW: 1000, CIDToGIDMap: 'Identity'
      }));
      const hex = (s) => { let h = ''; for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0'); return h; };
      const rows = Array.from(used.entries()).filter(([, v]) => v.uni).sort((a, b) => a[0] - b[0]);
      let cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
      for (let i = 0; i < rows.length; i += 100) {
        const part = rows.slice(i, i + 100);
        cmap += part.length + ' beginbfchar\n' + part.map(([gid, v]) => '<' + gid.toString(16).padStart(4, '0') + '> <' + hex(v.uni) + '>').join('\n') + '\nendbfchar\n';
      }
      cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
      const tu = ctx.register(ctx.stream(cmap));
      ctx.assign(ref, ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: name, Encoding: 'Identity-H', DescendantFonts: [cid], ToUnicode: tu }));
    }
  };
  return api;
}

const fx_missing = new Set();   // code points the Bengali font cannot draw (reported once per export)
async function _vecMakeFonts(pdfDoc) {
  fx_missing.clear();
  const { StandardFonts } = window.PDFLib;
  const S = StandardFonts;
  const table = {
    serif: { n: S.TimesRoman, b: S.TimesRomanBold, i: S.TimesRomanItalic, bi: S.TimesRomanBoldItalic },
    sans: { n: S.Helvetica, b: S.HelveticaBold, i: S.HelveticaOblique, bi: S.HelveticaBoldOblique },
    mono: { n: S.Courier, b: S.CourierBold, i: S.CourierOblique, bi: S.CourierBoldOblique }
  };
  const fonts = {};
  for (const cls of Object.keys(table)) {
    fonts[cls] = {};
    for (const v of Object.keys(table[cls])) {
      const f = await pdfDoc.embedFont(table[cls][v]);
      fonts[cls][v] = { font: f, set: new Set(f.getCharacterSet()) };
    }
  }
  // Bengali: real, fully shaped glyph text (GSUB + GPOS through fontkit, placed glyph by glyph, subset-embedded, with a
  // ToUnicode map and /ActualText). pdf-lib's own drawText cannot position Indic glyphs, so _vecCreateBnFont does it.
  let bn = null;
  if (window.fontkit && window.PDF_BENGALI_VECTOR !== false) {
    const bytes = await _vecLoadKalpurushBytes();
    if (bytes) {
      try {
        bn = _vecCreateBnFont(pdfDoc, bytes);
        const d = window.__pdfBnDiag = bn.diag;          // inspect in the console:  __pdfBnDiag
        console.info('[PDF] Bengali shaping check:', d);
        // Vector Bengali is used ONLY when the font really shaped the conjuncts (ক্ষ ক্র র্ক). If it did not, fontkit is not running the
        // Indic rules for this font and every vowel sign / conjunct would be drawn detached: those words stay in the raster layer.
        // (window.PDF_BENGALI_FORCE_VECTOR = true skips this guard.)
        if (!d.shaped && window.PDF_BENGALI_FORCE_VECTOR !== true) throw new Error('এই font-এ fontkit বাংলা যুক্তাক্ষর তৈরি করতে পারছে না (চেষ্টা করা script: ' + d.tried.join(', ') + ')');
        if (d.preFailed.length) console.warn('[PDF] fontkit left the vowel sign in logical order for: ' + d.preFailed.join(' ') + ' (script "' + d.script + '"); the exporter moves it in front of the consonant itself.');
        bn.shape('ক্ষি'); bn.shape('করে, খোঁজে'); bn.shape('কোথায়, বৌদ্ধ, ক্ষেত্রে');   // smoke test (must not throw)
      }
      catch (e) { console.warn('Bengali shaping is unavailable; Bengali keeps raster pixels + invisible text layer:', e); bn = null; }
    }
  }
  const BN = /[\u0980-\u09FF\u0964\u0965]/;
  const covers = (set, text) => { for (const ch of text) if (!set.has(ch.codePointAt(0))) return false; return true; };
  return {
    bn,
    pick(c, text) {
      const bold = parseInt(c.fontWeight, 10) >= 600 || c.fontWeight === 'bold';
      if (BN.test(text)) {
        if (!bn) return null;
        if (bn.covers(text)) return { bn: true, bold };
        // Text pasted from AI output often uses the precomposed য় ড় ঢ় (U+09DF/09DC/09DD) or invisible marks the font has
        // no glyph for. Normalising them keeps the word as REAL vector text (the raster fallback draws Bengali through
        // html2canvas, which cannot shape conjuncts: stray hasant marks, glued words, lost spaces).
        const clean = _pdfDevaToBn(text.normalize('NFC')).replace(/[\u00AD\u2060\uFEFF\u200E\u200F]/g, '');
        if (clean !== text && bn.covers(clean)) return { bn: true, bold, t: clean };
        try {
          const miss = [];
          for (const ch of clean) { const cp = ch.codePointAt(0); if (cp !== 0x200B && cp !== 0x200C && cp !== 0x200D && !bn.has(cp)) miss.push('U+' + cp.toString(16).toUpperCase().padStart(4, '0')); }
          if (miss.length && fx_missing.size < 40) miss.forEach((m) => fx_missing.add(m));
        } catch (_) { /* diagnostic only */ }
        return null;
      }
      let cls = 'serif';
      for (const raw of c.fontFamily.toLowerCase().split(',')) {
        const p = raw.trim().replace(/['"]/g, '');
        if (/courier|mono|consolas|menlo|monaco/.test(p)) { cls = 'mono'; break; }
        if (/arial|helvetica|sans-serif|segoe|calibri|verdana|tahoma|inter|roboto|system-ui|-apple-system|open sans|trebuchet/.test(p)) { cls = 'sans'; break; }
        if (/times|tinos|liberation serif|georgia|cambria|garamond|serif|kalpurush/.test(p)) { cls = 'serif'; break; }
      }
      const italic = c.fontStyle === 'italic' || c.fontStyle === 'oblique';
      const f = fonts[cls][bold && italic ? 'bi' : bold ? 'b' : italic ? 'i' : 'n'];
      if (covers(f.set, text)) return { font: f.font };
      return null;
    },
    ghost(text) {   // font + encodable text for an invisible layer (real text is carried by /ActualText)
      const t = Array.from(text).filter((ch) => fonts.serif.n.set.has(ch.codePointAt(0))).join('');
      if (t) return { font: fonts.serif.n.font, t };
      const len = Array.from(text).filter((ch) => !/[\u200B-\u200D]/.test(ch)).length;
      return { font: fonts.serif.n.font, t: 'n'.repeat(Math.max(1, len)) };
    },
    anyAscii(text) { const f = fonts.serif.n; return Array.from(text).filter((ch) => f.set.has(ch.codePointAt(0))).join(''); },
    async finishBn() { if (bn) await bn.finish(); },
    plain: fonts.serif.n.font
  };
}
let _vecKalBytesPromise = null;
// A real font file starts with one of these signatures. A missing file that the server answers with
// index.html (HTTP 200) is NOT a font: it used to be accepted, shaping failed, and every Bengali word
// silently fell back to html2canvas (broken conjuncts / detached vowel signs / wrong font).
function _pdfLooksLikeFont(b) {
  if (!b || b.length < 2000) return false;
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  return (b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || tag === 'true' || tag === 'OTTO' || tag === 'wOFF' || tag === 'wOF2' || tag === 'ttcf';
}
function _vecLoadKalpurushBytes() {
  if (window.PDF_BENGALI_VECTOR === false) return Promise.resolve(null);
  if (!_vecKalBytesPromise) {
    const mk = (p) => { try { return new URL(p, document.baseURI).href; } catch (_) { return null; } };
    // Kalpurush ONLY first. Put the file at  fonts/kalpurush.ttf  (next to index.html)
    // or set  window.PDF_BENGALI_FONT_URL = 'https://your-site/path/Kalpurush.ttf'.
    const own = [window.PDF_BENGALI_FONT_URL, mk('fonts/kalpurush.ttf'), mk('/fonts/kalpurush.ttf'), mk('fonts/kalpurush.ttf'),
      mk('Kalpurush.ttf'), mk('assets/fonts/kalpurush.ttf'), mk('fonts/kalpurush.ttf')].filter(Boolean);
    const fallback = 'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-400-normal.woff';
    _vecKalBytesPromise = (async () => {
      const seen = new Set();
      for (const u of own) {
        if (seen.has(u)) continue; seen.add(u);
        try {
          const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status);
          const bytes = new Uint8Array(await r.arrayBuffer());
          if (!_pdfLooksLikeFont(bytes)) throw new Error('not a font file (server returned something else)');
          window.__pdfBengaliFont = 'Kalpurush';
          return bytes;
        } catch (e) { console.warn('Kalpurush not available at ' + u + ':', e && e.message ? e.message : e); }
      }
      try {   // last resort only: real shaped Bengali text, but NOT Kalpurush
        const r = await fetch(fallback); if (!r.ok) throw new Error('HTTP ' + r.status);
        const bytes = new Uint8Array(await r.arrayBuffer());
        if (_pdfLooksLikeFont(bytes)) { window.__pdfBengaliFont = 'fallback'; console.error('[PDF] Kalpurush.ttf NOT FOUND - using a fallback Bengali font. Put fonts/kalpurush.ttf next to index.html or set window.PDF_BENGALI_FONT_URL.'); return bytes; }
      } catch (e) { console.warn('Fallback Bengali font failed:', e); }
      window.__pdfBengaliFont = 'none';
      _vecKalBytesPromise = null; return null;
    })();
  }
  return _vecKalBytesPromise;
}

// ===== FONT POLICY FOR THE EXPORT (measuring + raster): English = Times New Roman, Bengali = Kalpurush =====
// The vector exporter MEASURES every word in the live page and then draws it with Times (English) / Kalpurush
// (Bengali). If the measuring page used any other font (the app's UI font, or a system Bengali fallback), the
// measured widths did not match the drawn glyphs: words were squeezed, spaces vanished, shapes looked wrong.
// So, before laying out pages, the real Kalpurush bytes are registered as a FontFace and every export page is
// forced onto the same font stack that the PDF itself uses.
let _pdfDocFontsPromise = null;
const PDF_EXPORT_FONT_STACK = "'Times New Roman','Tinos','Liberation Serif',Times,'KalpurushPDF','Kalpurush',serif";
function _pdfEnsureDocFonts() {
  if (_pdfDocFontsPromise) return _pdfDocFontsPromise;
  _pdfDocFontsPromise = (async () => {
    try {
      if (!document.getElementById('pdf-export-font-policy')) {
        const st = document.createElement('style');
        st.id = 'pdf-export-font-policy';
        st.textContent = `.pdf-export-measure-page, .pdf-export-measure-page *:not(.katex):not(.katex *):not(.katex-eq *):not(svg):not(svg *):not(pre):not(pre *):not(code):not(code *){font-family:${PDF_EXPORT_FONT_STACK} !important;font-kerning:normal;text-rendering:geometricPrecision;}
.pdf-export-measure-page, .pdf-export-measure-page *{letter-spacing:normal !important;word-spacing:normal !important;font-variant-ligatures:normal !important;}`;
        document.head.appendChild(st);
      }
      const bytes = await _vecLoadKalpurushBytes();
      if (bytes && typeof FontFace === 'function' && document.fonts) {
        const face = new FontFace('KalpurushPDF', bytes.slice().buffer, { style: 'normal', weight: '400' });
        await face.load();
        document.fonts.add(face);
        try { await document.fonts.load("16px KalpurushPDF", "\u0985\u0995\u09CD\u09B7"); } catch (_) {}
      }
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
    } catch (e) {
      console.warn('Could not prepare export fonts:', e);
      _pdfDocFontsPromise = null;
    }
  })();
  return _pdfDocFontsPromise;
}
function _pdfWarnIfNoKalpurush() {
  if (window.__pdfBengaliFont && window.__pdfBengaliFont !== 'Kalpurush' && typeof displayToastNotification === 'function') {
    displayToastNotification('⚠️ Kalpurush font file পাওয়া যায়নি (fonts/kalpurush.ttf)। বাংলায় fallback font ব্যবহার হচ্ছে।');
  }
}

// ===== SIMPLE EQUATIONS -> REAL NATIVE TEXT =====
// An equation made only of numbers, letters, + - = x /, units (\text{ L}, \text{ mL}) and Bengali words has no 2-D
// layout (no fraction, root, exponent, big operator). Such an equation used to be a picture: no real text layer
// ("L", "mL" could not be selected / searched) and its Bengali / danda glyphs came from KaTeX's fallback fonts.
// It is now replaced by a plain text run (Times New Roman / Kalpurush), which the vector exporter draws as real text.
// Anything with a fraction, exponent, root, Greek, etc. is left alone and stays a sharp equation image.
function _pdfNativizeSimpleMath(root) {
  try {
    if (!root || !root.querySelectorAll) return;
    const COMPLEX = '.vlist-t, .sqrt, .delimsizing, .delimcenter, .mop, .op-symbol, .accent, .overline, .underline, .stretchy, .mfrac, .mtable, .enclosing, .fbox, .boxpad, .svg-align, .mathbb, .mathcal, .mathfrak, .mathscr, .mathsf, .mathtt, .boldsymbol, .nulldelimiter, svg';
    const OK = /^[\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2212\u0980-\u09FF\u0964\u0965\u200C\u200D]+$/;
    Array.from(root.querySelectorAll('.katex')).forEach((k) => {
      if (!k.isConnected || k.closest('.katex-display') || k.closest('svg')) return;
      if (k.parentElement && k.parentElement.closest('.katex')) return;
      const html = k.querySelector('.katex-html');
      if (!html || html.querySelector(COMPLEX)) return;
      const host = (k.parentElement && k.parentElement.classList.contains('katex-eq') && k.parentElement.children.length === 1 && !(k.parentElement.textContent || '').replace(k.textContent || '', '').trim()) ? k.parentElement : k;
      const hd = getComputedStyle(host).display;
      if (hd === 'block' || hd === 'flex' || hd === 'grid' || hd === 'table') return;
      // read the equation leaf by leaf, putting back the spacing KaTeX draws with margins
      const runs = [];
      const push = (t, it, bd) => {
        if (!t) return;
        const last = runs[runs.length - 1];
        if (last && last.it === it && last.bd === bd) last.t += t; else runs.push({ t, it, bd });
      };
      html.querySelectorAll('*').forEach((n) => {
        if (n.children.length) return;
        const cl = n.classList;
        if (cl.contains('strut')) return;
        let t = (n.textContent || '').replace(/[\u200B]/g, '').replace(/[\u00A0\u2009\u200A\u2002\u2003]/g, ' ').replace(/\u2212/g, '\u2013');
        const it = !!(cl.contains('mathnormal') || cl.contains('mathit') || n.closest('.mathnormal, .mathit'));
        const bd = !!(cl.contains('mathbf') || n.closest('.mathbf, .textbf'));
        if (!t) { if (cl.contains('mspace')) push(' ', false, false); return; }
        if (cl.contains('mrel') || cl.contains('mbin') || n.closest('.mrel, .mbin')) t = ' ' + t.trim() + ' ';
        else if (cl.contains('mpunct') || n.closest('.mpunct')) t = t.trim() + ' ';
        push(t, it && !/[\u0980-\u09FF]/.test(t), bd);
      });
      if (!runs.length) return;
      for (let i = 0; i < runs.length; i++) {          // tidy spaces across run borders
        runs[i].t = runs[i].t.replace(/\s{2,}/g, ' ');
        if (i > 0 && /\s$/.test(runs[i - 1].t)) runs[i].t = runs[i].t.replace(/^\s+/, '');
      }
      const all = runs.map((r) => r.t).join('');
      if (!all.trim() || !OK.test(all)) return;        // Greek, arrows, exotic symbols: keep the equation image
      const wrap = document.createElement('span');
      wrap.className = 'pdf-native-math';
      wrap.setAttribute('data-pdf-native-math', '1');
      wrap.style.setProperty('font-size', '1.08em');
      runs.forEach((r) => {
        if (!r.it && !r.bd) { wrap.appendChild(document.createTextNode(r.t)); return; }
        const sp = document.createElement('span');
        if (r.it) sp.style.setProperty('font-style', 'italic');
        if (r.bd) sp.style.setProperty('font-weight', '700');
        sp.textContent = r.t;
        wrap.appendChild(sp);
      });
      host.parentNode.replaceChild(wrap, host);
    });
  } catch (e) { console.warn('Simple-equation text conversion failed (equations left as images):', e); }
}

// ===== INLINE EQUATIONS MUST STAY INLINE =====
// The page is cloned into the export host, outside the editor, so the editor's own rules for an equation that sits inside a sentence
// ("... হাইড্রোজেন আয়ন (H⁺) উৎপন্ন করে") are gone and the equation wrapper falls back to display:block / width:100%. The sentence is then
// cut in two and the equation gets a line of its own. Any equation wrapper that has text around it (and is not a real display
// equation) is put back to inline-block before the layout is measured.
function _pdfKeepInlineEquationsInline(root) {
  try {
    if (!root || !root.querySelectorAll) return 0;
    let n = 0;
    const INLINE_WRAP = /^(SPAN|A|B|I|EM|STRONG|U|FONT|SMALL|MARK)$/i;
    // Is there sentence text (or another inline piece) next to this node, inside the same parent?
    const hasInlineSiblingText = (node) => {
      const par = node.parentElement;
      if (!par) return false;
      for (const c of Array.from(par.childNodes)) {
        if (c === node) continue;
        if (c.nodeType === 3) { if ((c.nodeValue || '').trim()) return true; continue; }
        if (c.nodeType !== 1 || /^(BR|SCRIPT|STYLE)$/i.test(c.tagName)) continue;
        const d = getComputedStyle(c).display;
        if ((d === 'inline' || d === 'inline-block' || d === 'inline-flex') && (c.textContent || '').trim()) return true;
        // a neighbouring equation that was itself forced to block (the Bengali case: every equation got its own line)
        if (c.classList && c.classList.contains('katex-eq') && !c.querySelector('.katex-display') && (c.textContent || '').trim()) return true;
      }
      return false;
    };
    const makeInline = (el, tag) => {
      const cs = getComputedStyle(el);
      if (cs.display !== 'inline-block' && cs.display !== 'inline') el.style.setProperty('display', tag ? 'inline' : 'inline-block', 'important');
      ['width:auto', 'max-width:100%', 'float:none', 'clear:none', 'margin-left:0', 'margin-right:0', 'vertical-align:baseline'].forEach((d) => {
        const [k, v] = d.split(':');
        if (tag && k === 'max-width') return;
        el.style.setProperty(k, v, 'important');
      });
    };
    root.querySelectorAll('.katex-eq').forEach((eq) => {
      if (eq.getAttribute('data-pdfinl') === '1') return;                                  // already handled
      if (eq.querySelector('.katex-display') || eq.closest('.katex-display')) return;     // real display equation: leave alone
      if (eq.parentElement && eq.parentElement.closest('.katex-eq')) return;
      // climb through bare inline wrappers (<span><span class="katex-eq">) until the sentence text is found
      const chain = [];
      let host = eq, found = false;
      for (let i = 0; i < 5; i++) {
        if (hasInlineSiblingText(host)) { found = true; break; }
        const par = host.parentElement;
        if (!par || par === root || !INLINE_WRAP.test(par.tagName)) break;
        chain.push(par);
        host = par;
      }
      eq.setAttribute('data-pdfinl', '1');
      if (!found) return;                                                                   // equation alone in its block: leave alone
      makeInline(eq, false);
      chain.forEach((w) => makeInline(w, true));
      n++;
    });
    return n;
  } catch (e) { console.warn('Inline equation fix failed (left as is):', e); return 0; }
}

// ===== DEVANAGARI SIGNS INSIDE BENGALI WORDS (broken e-kar / o-kar / i-kar) =====
// Text pasted from AI output sometimes carries a DEVANAGARI sign (ि े ो ् ा ...) where the BENGALI sign belongs, e.g. "আংশ" + U+093F + "ক".
// In the editor it looks almost right, but Kalpurush has no glyph for it. The word then fell out of the vector path into the raster
// fallback, and the vowel sign came out detached from its letter ("আংশ◌িক"). Bengali and Devanagari are laid out in parallel
// (offset 0x80), so each such sign is replaced by its Bengali twin. It is applied only to text that already holds Bengali letters.
const _PDF_DEVA_SIGN_RE = /[\u0901-\u0903\u093C\u093E-\u0943\u0947\u0948\u094B-\u094D]/g;
function _pdfDevaToBn(str) {
  _PDF_DEVA_SIGN_RE.lastIndex = 0;
  return (str && _PDF_DEVA_SIGN_RE.test(str)) ? str.replace(_PDF_DEVA_SIGN_RE, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x80)) : str;
}
function _pdfFixForeignBengaliSigns(root) {
  try {
    if (!root || !document.createTreeWalker) return 0;
    const BNL = /[\u0985-\u09B9\u09DC-\u09DF]/;               // a Bengali letter
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const hits = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const v = n.nodeValue;
      if (!v) continue;
      _PDF_DEVA_SIGN_RE.lastIndex = 0;
      if (!_PDF_DEVA_SIGN_RE.test(v)) continue;
      const p = n.parentElement;
      if (p && p.closest('script, style, noscript')) continue;
      if (BNL.test(v) || (p && BNL.test(p.textContent || ''))) hits.push(n);
    }
    hits.forEach((n) => { n.nodeValue = _pdfDevaToBn(n.nodeValue); });
    _PDF_DEVA_SIGN_RE.lastIndex = 0;
    return hits.length;
  } catch (e) { console.warn('Foreign Bengali sign fix failed (text left as is):', e); return 0; }
}

// ===== BENGALI INSIDE EQUATIONS (\text{...}) =====
// KaTeX writes every character of a \text{...} group into its OWN <span>. html2canvas draws each text node
// separately, so a Bengali word loses its shaping: vowel signs (matra, e.g. ু ি ো) detach and drop/float, the
// headline (মাত্রা) breaks between letters, "এবং" / "।" shrink or jump. Before the equations are drawn, every such
// group is collapsed into ONE text node in Kalpurush, so the browser shapes the whole word as a unit.
function _pdfFixBengaliInMath(root) {
  try {
    if (!root || !root.querySelectorAll) return;
    const BN = /[\u0980-\u09FF\u0964\u0965]/;
    const collapse = (el) => {
      const txt = (el.textContent || '').replace(/[\u00A0\u2009\u200A\u2002\u2003]/g, ' ').replace(/\u200B/g, '');
      if (!txt.trim()) return;
      const bold = !!el.querySelector('.textbf, .mathbf, .boldsymbol') || /\b(textbf|mathbf)\b/.test(el.className || '');
      const sp = document.createElement('span');
      sp.className = 'pdf-bn-math';
      sp.setAttribute('data-pdfbn', '1');
      sp.style.setProperty('font-family', PDF_EXPORT_FONT_STACK, 'important');
      sp.style.setProperty('font-style', 'normal', 'important');
      sp.style.setProperty('font-weight', bold ? '700' : '400', 'important');
      sp.style.setProperty('white-space', 'pre', 'important');
      sp.style.setProperty('letter-spacing', 'normal', 'important');
      sp.style.setProperty('margin', '0', 'important');
      sp.style.setProperty('padding', '0', 'important');
      sp.textContent = txt;
      while (el.firstChild) el.removeChild(el.firstChild);
      el.appendChild(sp);
      el.style.setProperty('margin-right', '0', 'important');
    };
    root.querySelectorAll('.katex-html').forEach((html) => {
      if (!BN.test(html.textContent || '')) return;
      // 1) \text{...} groups (and \textbf / \mathrm groups KaTeX marks as text)
      html.querySelectorAll('.text').forEach((g) => { if (BN.test(g.textContent) && !g.closest('[data-pdfbn]') && !g.querySelector('.vlist-t, .mfrac, .sqrt')) collapse(g); });
      // 2) any remaining group made only of single-character leaf spans that contains Bengali
      html.querySelectorAll('span').forEach((g) => {
        if (g.hasAttribute('data-pdfbn') || g.closest('[data-pdfbn]') || g.children.length < 2) return;
        if (!BN.test(g.textContent || '')) return;
        const kids = Array.from(g.children);
        if (kids.every((k) => k.children.length === 0 && !k.classList.contains('strut'))) collapse(g);
      });
      // 3) Bengali typed in MATH mode (not inside \text{}), e.g. "pOH = -\u09B2\u09CB\u0997[OH-]": KaTeX puts every character (consonant,
      //    vowel sign, hasant) in its own <span> next to the other math symbols, so no group qualifies above and html2canvas draws
      //    the vowel sign detached. Every run of neighbouring one-character spans that holds Bengali becomes ONE text node.
      const isBnLeaf = (k) => k.nodeType === 1 && k.children.length === 0 && !k.hasAttribute('data-pdfbn') && /^[\u0980-\u09FF\u200C\u200D\u0964\u0965]+$/.test(k.textContent || '');
      const parents = new Set();
      html.querySelectorAll('span').forEach((k) => { if (isBnLeaf(k) && k.parentElement && !k.closest('[data-pdfbn]')) parents.add(k.parentElement); });
      parents.forEach((par) => {
        if (par.closest('[data-pdfbn]')) return;
        let run = [];
        const flush = () => {
          if (run.length >= 2 || (run.length === 1 && /[\u09BC-\u09CD\u09D7\u0981-\u0983]/.test(run[0].textContent))) {
            const sp = document.createElement('span');
            sp.className = 'pdf-bn-math'; sp.setAttribute('data-pdfbn', '1');
            sp.style.setProperty('font-family', PDF_EXPORT_FONT_STACK, 'important');
            sp.style.setProperty('font-style', 'normal', 'important'); sp.style.setProperty('font-weight', '400', 'important');
            sp.style.setProperty('white-space', 'pre', 'important'); sp.style.setProperty('letter-spacing', 'normal', 'important');
            sp.style.setProperty('margin', '0', 'important'); sp.style.setProperty('padding', '0', 'important');
            sp.textContent = run.map((r) => r.textContent).join('');
            run[0].parentNode.insertBefore(sp, run[0]);
            run.forEach((r) => r.remove());
          }
          run = [];
        };
        Array.from(par.childNodes).forEach((ch) => { if (ch.nodeType === 1 && isBnLeaf(ch)) run.push(ch); else flush(); });
        flush();
      });
    });
  } catch (e) { console.warn('Bengali-in-equation fix failed (equation left as is):', e); }
}


// ===== KaTeX TALL DELIMITERS ({ } [ ] ( ) | ‖ ⌊ ⌋ ⌈ ⌉) -> ONE fixed-size <svg> =====
// WHY: KaTeX builds every delimiter taller than \Bigg out of a vlist: separate glyph pieces (top hook / middle cusp / bottom hook
// in KaTeX_Size4) plus separate absolutely-positioned <svg> rods, each placed with a negative `top`, inside an inline-table.
// html2canvas cannot reproduce that stack: the rods vanish or drift and the hooks end up detached (the "broken brace/bracket"
// symptom). Before any capture, each such delimiter is replaced by a single self-contained <svg> whose width/height/baseline are
// measured from the live layout, so the picture no longer depends on how the stack is laid out. Idempotent; never throws.
function _pdfBakeKatexDelimiters(root) {
  try {
    if (!root || !root.querySelectorAll) return;
    const doc = root.ownerDocument || document;
    const win = doc.defaultView || window;
    const NS = 'http://www.w3.org/2000/svg';
    const GLYPH_KIND = [
      [/[\u23A7-\u23A9]/, 'lbrace'], [/[\u23AB-\u23AD]/, 'rbrace'],
      [/[\u239B-\u239D]/, 'lparen'], [/[\u239E-\u23A0]/, 'rparen'],
      [/[\u23A1-\u23A3]/, 'lbrack'], [/[\u23A4-\u23A6]/, 'rbrack']
    ];
    root.querySelectorAll('.katex .delimsizing.mult').forEach((el) => {
      if (el.getAttribute('data-pdfbaked')) return;
      try {
        const vt = el.querySelector('.vlist-t');
        const first = vt && vt.querySelector('.vlist-r .vlist');
        if (!vt || !first) return;
        const cs = win.getComputedStyle(el);
        const fs = parseFloat(cs.fontSize) || 16;
        const color = cs.color || '#000';
        const T = vt.getBoundingClientRect();           // whole stack: height above baseline + depth below it
        const F = first.getBoundingClientRect();        // its bottom edge is the baseline
        const svgs = Array.from(el.querySelectorAll('svg'));
        const glyphs = Array.from(el.querySelectorAll('.delimsizinginner'));
        // ---- real extent = union of every piece (the table itself can be narrower than its absolutely placed pieces) ----
        const E = el.getBoundingClientRect();           // the delimiter's real LAYOUT box (an inline box one line tall): kept untouched
        let L = Infinity, Rr = -Infinity, Tp = T.top, Bt = T.bottom;
        svgs.forEach((s) => { const r = s.getBoundingClientRect(); if (r.width > 0 && r.height > 0) { L = Math.min(L, r.left); Rr = Math.max(Rr, r.right); Tp = Math.min(Tp, r.top); Bt = Math.max(Bt, r.bottom); } });
        glyphs.forEach((g) => { const r = g.getBoundingClientRect(); if (r.width > 0) { L = Math.min(L, r.left); Rr = Math.max(Rr, r.right); } });
        if (!isFinite(L)) { L = E.left; Rr = E.right; }
        const W = Rr - L, H = Bt - Tp;
        if (!(W > 1 && H > 1)) return;
        const depth = Bt - F.bottom;                    // how far the stack hangs below the text baseline
        const glyphText = glyphs.map((g) => g.textContent).join('');
        let kind = '';
        for (const [re, k] of GLYPH_KIND) if (re.test(glyphText)) { kind = k; break; }

        const svg = doc.createElementNS(NS, 'svg');
        svg.setAttribute('xmlns', NS);
        svg.setAttribute('width', W.toFixed(3)); svg.setAttribute('height', H.toFixed(3));
        svg.setAttribute('viewBox', '0 0 ' + W.toFixed(3) + ' ' + H.toFixed(3));
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('overflow', 'visible');
        svg.setAttribute('data-pdfbaked-svg', '1');
        svg.style.cssText = 'display:block;position:static;overflow:visible;width:' + W.toFixed(3) + 'px;height:' + H.toFixed(3) + 'px;';

        if (kind && glyphs.length) {
          // glyph-stacked delimiter (braces / parentheses / old-style brackets): redraw the whole thing as one stroked path
          const th = Math.max(0.9, 0.085 * fs);          // stroke weight ~ KaTeX rule
          const y0 = th / 2, yE = H - th / 2;
          const right = /^r/.test(kind);
          const X = (x) => (right ? W - x : x);
          const p = doc.createElementNS(NS, 'path');
          let d = '';
          if (/brace/.test(kind)) {
            const c = 0.5 * W, xe = 0.84 * W, xt = 0.14 * W;
            const hh = Math.min(0.46 * fs, H * 0.2), ch = Math.min(0.46 * fs, H * 0.2), ym = H / 2;
            d = 'M' + X(xe) + ' ' + y0 +
                ' C' + X(c + (xe - c) * 0.45) + ' ' + y0 + ' ' + X(c) + ' ' + (y0 + hh * 0.35) + ' ' + X(c) + ' ' + (y0 + hh) +
                ' L' + X(c) + ' ' + (ym - ch) +
                ' C' + X(c) + ' ' + (ym - ch * 0.4) + ' ' + X(xt + (c - xt) * 0.45) + ' ' + ym + ' ' + X(xt) + ' ' + ym +
                ' C' + X(xt + (c - xt) * 0.45) + ' ' + ym + ' ' + X(c) + ' ' + (ym + ch * 0.4) + ' ' + X(c) + ' ' + (ym + ch) +
                ' L' + X(c) + ' ' + (yE - hh) +
                ' C' + X(c) + ' ' + (yE - hh * 0.35) + ' ' + X(c + (xe - c) * 0.45) + ' ' + yE + ' ' + X(xe) + ' ' + yE;
          } else if (/paren/.test(kind)) {
            const xe = 0.78 * W, xc = 0.22 * W;
            d = 'M' + X(xe) + ' ' + y0 + ' C' + X(xc) + ' ' + (H * 0.30) + ' ' + X(xc) + ' ' + (H * 0.70) + ' ' + X(xe) + ' ' + yE;
          } else {                                       // bracket
            const xs = 0.30 * W, xv = 0.72 * W;          // vertical bar at xv, serifs reach back to xs
            d = 'M' + X(xs) + ' ' + y0 + ' L' + X(xv) + ' ' + y0 + ' L' + X(xv) + ' ' + yE + ' L' + X(xs) + ' ' + yE;
          }
          p.setAttribute('d', d);
          p.setAttribute('fill', 'none'); p.setAttribute('stroke', color);
          p.setAttribute('stroke-width', th.toFixed(3)); p.setAttribute('stroke-linecap', 'butt'); p.setAttribute('stroke-linejoin', 'miter');
          // katex.css has `.katex svg path { stroke: none }`, which beats presentation attributes: pin the stroke inline as well
          p.style.setProperty('stroke', color, 'important'); p.style.setProperty('fill', 'none', 'important');
          p.style.setProperty('stroke-width', th.toFixed(3) + 'px', 'important');
          svg.appendChild(p);
        } else if (svgs.length) {
          // pure-SVG delimiter (brackets, bars, floors, ceilings): keep KaTeX's own outline, but pin every piece at an explicit
          // pixel box with preserveAspectRatio="none" so nothing can be cropped, re-anchored or rescaled during capture
          svgs.forEach((s) => {
            const r = s.getBoundingClientRect();
            if (!(r.width > 0 && r.height > 0)) return;
            const vb = (s.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
            if (vb.length !== 4 || !(vb[2] > 0 && vb[3] > 0)) return;
            const g = doc.createElementNS(NS, 'svg');
            g.setAttribute('x', (r.left - L).toFixed(3)); g.setAttribute('y', (r.top - Tp).toFixed(3));
            g.setAttribute('width', r.width.toFixed(3)); g.setAttribute('height', r.height.toFixed(3));
            g.setAttribute('viewBox', vb.join(' ')); g.setAttribute('preserveAspectRatio', 'none'); g.setAttribute('overflow', 'visible');
            s.querySelectorAll('path').forEach((pa) => {
              const q = doc.createElementNS(NS, 'path');
              q.setAttribute('d', pa.getAttribute('d') || ''); q.setAttribute('fill', color); q.setAttribute('stroke', 'none'); q.style.setProperty('fill', color, 'important');
              g.appendChild(q);
            });
            svg.appendChild(g);
          });
          if (!svg.firstChild) return;
        } else return;

        // ---- swap the stack for the single svg WITHOUT touching layout ----
        // KaTeX's delimiter takes only one line of layout height; the tall stack hangs out of it through negative offsets.
        // So: a zero-height inline-block (its bottom edge sits exactly on the text baseline) keeps the original width, and the
        // svg is positioned absolutely from that baseline.
        svg.style.cssText += ';position:absolute;left:' + (L - E.left).toFixed(3) + 'px;top:' + (Tp - F.bottom).toFixed(3) + 'px;';
        const holder = doc.createElement('span');
        holder.setAttribute('data-pdfbaked', '1');
        holder.style.cssText = 'display:inline-block;position:relative;box-sizing:content-box;padding:0;margin:0;border:0;' +
          'width:' + E.width.toFixed(3) + 'px;height:0;vertical-align:baseline;line-height:0;overflow:visible;';
        holder.appendChild(svg);
        el.textContent = '';
        el.setAttribute('data-pdfbaked', '1');
        el.appendChild(holder);
      } catch (_) { /* leave this delimiter as KaTeX drew it */ }
    });
  } catch (_) { /* never break the export */ }
}

// ===== KaTeX SVG (square-root sign, long arrows, braces) =====
// KaTeX draws \sqrt as an inline <svg> that is sized and coloured ONLY by katex.min.css (width:100%, fill:currentColor,
// path{stroke:none}, overflow hidden on .hide-tail). html2canvas copies the <svg> into a standalone image, so those CSS rules
// are lost and the root sign + its top bar vanish (sigma = 8 instead of sigma = sqrt(8)). Before every capture, the size,
// colour and aspect-ratio rules are written onto each <svg> as plain attributes, so the standalone copy looks identical.
function _pdfFixKatexSvg(root) {
  try {
    if (!root || !root.querySelectorAll) return;
    _pdfBakeKatexDelimiters(root);     // tall { } [ ] ( ) | delimiters -> one pinned <svg> each (see above)
    root.querySelectorAll('.katex svg').forEach((sv) => {
      try {
        if (sv.closest && sv.closest('[data-pdfbaked-svg]')) return;   // already pinned: do not re-slice / re-colour
        const win = (sv.ownerDocument && sv.ownerDocument.defaultView) || window;
        const cs = win.getComputedStyle(sv);
        const r = sv.getBoundingClientRect();
        const w = r.width || parseFloat(cs.width) || 0, h = r.height || parseFloat(cs.height) || 0;
        if (w > 0 && h > 0) {
          sv.setAttribute('width', w.toFixed(3)); sv.setAttribute('height', h.toFixed(3));
          sv.style.setProperty('width', w.toFixed(3) + 'px', 'important'); sv.style.setProperty('height', h.toFixed(3) + 'px', 'important');
        }
        const col = cs.color || '#000';
        sv.setAttribute('fill', col); sv.setAttribute('stroke', col);
        sv.style.setProperty('fill', col, 'important'); sv.style.setProperty('stroke', col, 'important');
        sv.setAttribute('fill-rule', 'nonzero'); sv.setAttribute('stroke-width', '1'); sv.setAttribute('overflow', 'hidden');
        if (!sv.getAttribute('preserveAspectRatio')) sv.setAttribute('preserveAspectRatio', 'xMinYMin slice');
        if (!sv.getAttribute('xmlns')) sv.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        sv.querySelectorAll('path').forEach((pa) => { pa.setAttribute('stroke', 'none'); pa.setAttribute('fill', col); });
      } catch (_) { /* leave this svg as is */ }
    });
  } catch (_) { /* never break the export */ }
}


// ===== FIX: INLINE EQUATIONS MUST NEVER BREAK IN THE MIDDLE =====
// KaTeX lets an inline equation wrap after every "+", "=" or "∈" (between its .base boxes). The editor hides that with its own CSS, but the
// export pages live outside the editor, so "(x1,y1)+(x2,y2)=(x1+" / "x2,y1+y2)" was split over two lines. The equation was then
// measured as ONE tall box and drawn as a garbled picture. Inside the export pages an equation is now an unbreakable unit:
// it moves to the next line as a whole, exactly like a long word.
(function _pdfInstallEquationNoWrapCSS() {
  try {
    if (typeof document === 'undefined' || document.getElementById('pdf-equation-nowrap-css')) return;
    const st = document.createElement('style');
    st.id = 'pdf-equation-nowrap-css';
    st.textContent = '.pdf-export-measure-page .katex, .pdf-export-measure-page .katex-eq, #image-pdf-render-host .katex, #image-pdf-render-host .katex-eq { white-space: nowrap !important; }';
    (document.head || document.documentElement).appendChild(st);
  } catch (_) { /* cosmetic */ }
})();

// An inline equation that is wider than the whole line cannot fit even alone: only THOSE may wrap again (as before), otherwise
// they would run past the right margin.
function _pdfFitWideInlineMath(root) {
  try {
    if (!root || !root.querySelectorAll) return 0;
    let n = 0;
    root.querySelectorAll('.katex').forEach((k) => {
      if (k.closest('.katex-display') || (k.parentElement && k.parentElement.closest('.katex'))) return;
      let blk = k.parentElement;
      while (blk && blk !== root) {
        const d = getComputedStyle(blk).display;
        if (d !== 'inline' && d !== 'inline-block' && d !== 'contents' && d !== 'inline-flex') break;
        blk = blk.parentElement;
      }
      if (!blk) return;
      const cs = getComputedStyle(blk);
      const avail = blk.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0);
      if (avail > 20 && k.getBoundingClientRect().width > avail + 1) {
        k.style.setProperty('white-space', 'normal', 'important');
        const eq = k.closest('.katex-eq'); if (eq) eq.style.setProperty('white-space', 'normal', 'important');
        n++;
      }
    });
    return n;
  } catch (_) { return 0; }
}

// KaTeX fonts (KaTeX_Size1-4 hold the big brackets/braces) are loaded lazily by the browser, only when a glyph is first used. If an export
// measures / draws a tall delimiter before its font arrived, the glyph pieces get the wrong width and a fallback shape. Load them all once.
let _pdfKatexFontsPromise = null;
function _pdfEnsureKatexFonts() {
  if (_pdfKatexFontsPromise) return _pdfKatexFontsPromise;
  _pdfKatexFontsPromise = (async () => {
    try {
      if (!document.fonts || typeof document.fonts.load !== 'function') return;
      const specs = ['KaTeX_Main', 'bold KaTeX_Main', 'italic KaTeX_Main', 'italic KaTeX_Math', 'bold italic KaTeX_Math', 'KaTeX_AMS',
        'KaTeX_Size1', 'KaTeX_Size2', 'KaTeX_Size3', 'KaTeX_Size4', 'KaTeX_Caligraphic', 'KaTeX_Fraktur', 'KaTeX_SansSerif', 'KaTeX_Script', 'KaTeX_Typewriter'];
      await Promise.race([
        Promise.all(specs.map((sp) => document.fonts.load(sp.replace(/KaTeX_[A-Za-z0-9]+/, (m) => '16px "' + m + '"')).catch(() => null))),
        new Promise((r) => setTimeout(r, 3000))
      ]);
    } catch (_) { /* best effort */ }
  })();
  return _pdfKatexFontsPromise;
}

// ---- drawing one measured page ----
function _vecDrawPage(page, data, fx) {
  const { rgb } = window.PDFLib;
  const PW = 595.28, PH = 841.89;
  const kx = PW / PDF_LAYOUT.width, ky = PH / PDF_LAYOUT.height;
  const col = (c) => rgb(c.r, c.g, c.b);
  const rrPath = (w, h, r) => {
    const [tl, tr, br, bl] = r.map((v) => Math.min(v, w / 2, h / 2));
    return `M ${tl} 0 H ${w - tr} A ${tr} ${tr} 0 0 1 ${w} ${tr} V ${h - br} A ${br} ${br} 0 0 1 ${w - br} ${h} H ${bl} A ${bl} ${bl} 0 0 1 0 ${h - bl} V ${tl} A ${tl} ${tl} 0 0 1 ${tl} 0 Z`;
  };
  const clampBox = (b) => { const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(PDF_LAYOUT.width, b.x + b.w), y1 = Math.min(PDF_LAYOUT.height, b.y + b.h); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; };
  const rect = (x, y, w, h, c, a) => { if (w <= 0 || h <= 0) return; page.drawRectangle({ x: x * kx, y: PH - (y + h) * ky, width: w * kx, height: h * ky, color: col(c), opacity: a, borderWidth: 0 }); };

  data.boxes.forEach((b) => {
    try {
      const hasRad = b.rad && b.rad.some((v) => v > 0);
      if (b.k === 'fill') {
        if (hasRad) page.drawSvgPath(rrPath(b.w * kx, b.h * ky, b.rad.map((v) => v * kx)), { x: b.x * kx, y: PH - b.y * ky, color: col(b.c), opacity: b.a, borderWidth: 0 });
        else { const q = clampBox(b); rect(q.x, q.y, q.w, q.h, b.c, b.a); }
        return;
      }
      const s = b.sides;
      if (hasRad) {
        const w = s[0].w, ins = w / 2;
        page.drawSvgPath(rrPath((b.w - w) * kx, (b.h - w) * ky, b.rad.map((v) => Math.max(0, v - ins) * kx)), {
          x: (b.x + ins) * kx, y: PH - (b.y + ins) * ky, borderColor: col(s[0].col), borderWidth: w * kx, borderOpacity: s[0].col.a * b.a
        });
        return;
      }
      const side = (i) => {
        const sd = s[i];
        if (!(sd.w > 0) || sd.st === 'none' || sd.st === 'hidden' || !sd.col || sd.col.a <= 0) return;
        const a = sd.col.a * b.a, w = sd.w;
        const ctr = b.collapse ? w / 2 : 0;                  // collapsed table borders sit centred on the cell edge
        let x1, y1, x2, y2, th = w;
        if (i === 0) { x1 = b.x - ctr; x2 = b.x + b.w + ctr; y1 = y2 = b.y + (b.collapse ? 0 : w / 2); }
        if (i === 2) { x1 = b.x - ctr; x2 = b.x + b.w + ctr; y1 = y2 = b.y + b.h - (b.collapse ? 0 : w / 2); }
        if (i === 1) { y1 = b.y - ctr; y2 = b.y + b.h + ctr; x1 = x2 = b.x + b.w - (b.collapse ? 0 : w / 2); }
        if (i === 3) { y1 = b.y - ctr; y2 = b.y + b.h + ctr; x1 = x2 = b.x + (b.collapse ? 0 : w / 2); }
        const dash = sd.st === 'dashed' ? [w * 3 * kx, w * 2 * kx] : sd.st === 'dotted' ? [w * kx, w * kx] : undefined;
        page.drawLine({ start: { x: x1 * kx, y: PH - y1 * ky }, end: { x: x2 * kx, y: PH - y2 * ky }, thickness: th * kx, color: col(sd.col), opacity: a, dashArray: dash, lineCap: dash && sd.st === 'dotted' ? 1 : 0 });
      };
      [0, 1, 2, 3].forEach(side);
    } catch (e) { /* one odd box must never break the export */ }
  });

  (data.sprites || []).forEach((sp) => {     // equations: above boxes, below text
    try {
      if (!sp.pdfImg) return;
      const P = _VEC_SPRITE_PAD;
      page.drawImage(sp.pdfImg, { x: (sp.x - P) * kx, y: PH - (sp.y + sp.h + P) * ky, width: (sp.w + 2 * P) * kx, height: (sp.h + 2 * P) * ky });
    } catch (e) { /* ignore */ }
  });

  data.markers.forEach((m) => {
    try {
      const fs = m.fs, c = m.color;
      if (m.kind === 'disc' || m.kind === 'circle') {
        const d = fs * 0.34, cx = m.x - fs * 0.86, cy = m.base - fs * 0.3;
        page.drawCircle({ x: cx * kx, y: PH - cy * ky, size: d / 2 * kx, color: m.kind === 'disc' ? col(c) : undefined, borderColor: col(c), borderWidth: m.kind === 'circle' ? Math.max(0.5, fs * 0.05) * kx : 0, opacity: m.a, borderOpacity: m.a });
      } else if (m.kind === 'square') {
        const d = fs * 0.3; rect(m.x - fs * 1.0, m.base - fs * 0.38, d, d, c, m.a);
      } else if (m.text) {
        const f = fx.plain; const size = fs * kx;
        const wpt = f.widthOfTextAtSize(m.text, size);
        page.drawText(m.text, { x: m.x * kx - wpt - fs * 0.28 * kx, y: PH - m.base * ky, size, font: f, color: col(c), opacity: m.a });
      }
    } catch (e) { /* ignore */ }
  });

  // marked-content helpers: /ActualText makes copy & search return the real (logical-order) Bengali text
  const marked = (begin, fn) => {
    let ops = null;
    try {
      const L = window.PDFLib;
      ops = { b: L.PDFOperator.of(begin.name, begin.args(L)), e: L.PDFOperator.of(L.PDFOperatorNames.EndMarkedContent) };
    } catch (_) { ops = null; }
    if (!ops) return fn();
    page.pushOperators(ops.b);
    try { fn(); } finally { page.pushOperators(ops.e); }
  };
  const withActual = (actual, fn) => marked({
    name: 'BDC',
    args: (L) => [L.PDFName.of('Span'), page.doc.context.obj({ ActualText: L.PDFHexString.fromText(actual) })]
  }, fn);
  const asArtifact = (fn) => marked({ name: 'BMC', args: (L) => [L.PDFName.of('Artifact')] }, fn);

  const drawWordAt = (w, wi) => {
    try {
      const f = w.font.font;
      const nx = data.words[wi + 1];
      const joined = (flag) => nx && nx[flag] && Math.abs(nx.base - w.base) < 2 && nx.x > w.x && nx.x - (w.x + w.w) < w.fs;   // same line, same decoration
      const uEnd = joined('u') ? nx.x : w.x + w.w, sEnd = joined('st') ? nx.x : w.x + w.w;
      if (w.font.bn) {   // real shaped Bengali glyph run
        const bn = fx.bn;
        if (w.clusters && w.clusters.length > 1) {   // every syllable (with its e-kar etc.) is placed at the browser-measured x
          const csz = w.fs * kx, cby = PH - w.base * ky;
          withActual((w.orig || w.t) + ' ', () => w.clusters.forEach((cl) => {
            const sh = bn.shape(cl.t);
            const nat = sh.adv / bn.upem * csz, tgt = (cl.w || 0) * kx;
            // glyph HEIGHT always stays the CSS font size; only the width is nudged (<=8%) to the browser's width
            const hs = (nat > 0 && tgt > 0 && Math.abs(tgt / nat - 1) > 0.03) ? Math.max(0.92, Math.min(1.08, tgt / nat)) : 1;
            bn.draw(page, sh, cl.x * kx, cby, csz, w.color, w.a, !!w.font.bold, hs);
          }));
          const clw = Math.max(0.4, w.fs * 0.06) * kx;
          if (w.u) page.drawLine({ start: { x: w.x * kx, y: cby - w.fs * 0.13 * kx }, end: { x: (w.x + w.w) * kx, y: cby - w.fs * 0.13 * kx }, thickness: clw, color: col(w.color), opacity: w.a });
          if (w.st) page.drawLine({ start: { x: w.x * kx, y: cby + w.fs * 0.26 * kx }, end: { x: (w.x + w.w) * kx, y: cby + w.fs * 0.26 * kx }, thickness: clw, color: col(w.color), opacity: w.a });
          return;
        }
        const sh = bn.shape(w.t);
        let bsize = w.fs * kx;
        const bnat = sh.adv / bn.upem * bsize, btgt = w.w * kx;
        // Measuring and drawing now use the SAME font (Kalpurush), so the ratio is ~1. A 1-2 glyph word (danda "।", "ও") is
        // never rescaled: shrinking it is what made the danda come out short, thin and slanted.
        let bhs = 1;   // never shrink/grow the font size (that made e-kar words look smaller than their neighbours); fit the width only
        // Bengali is drawn exactly as the font shapes it (no scaling), so vowel signs stay attached to their consonants
        const bx = w.x * kx, by = PH - w.base * ky;
        withActual((w.orig || w.t) + ' ', () => bn.draw(page, sh, bx, by, bsize, w.color, w.a, !!w.font.bold, bhs));   // no bold face: emboldened
        const blw = Math.max(0.4, w.fs * 0.06) * kx;
        if (w.u) page.drawLine({ start: { x: bx, y: by - w.fs * 0.13 * kx }, end: { x: (w.x + w.w) * kx, y: by - w.fs * 0.13 * kx }, thickness: blw, color: col(w.color), opacity: w.a });
        if (w.st) page.drawLine({ start: { x: bx, y: by + w.fs * 0.26 * kx }, end: { x: (w.x + w.w) * kx, y: by + w.fs * 0.26 * kx }, thickness: blw, color: col(w.color), opacity: w.a });
        return;
      }
      let size = w.fs * kx;
      const nat = f.widthOfTextAtSize(w.t, size), tgt = w.w * kx;
      // keep the font SIZE equal to the CSS size (so English never looks bigger than the Bengali beside it); fit width with Tz
      let ehs = 1;
      if (nat > 0 && tgt > 0 && Math.abs(tgt / nat - 1) > 0.03) ehs = Math.max(0.88, Math.min(1.12, tgt / nat));
      const x = w.x * kx, y = PH - w.base * ky, color = col(w.color);
      const L2 = window.PDFLib, tzOK = ehs !== 1 && L2.PDFOperatorNames.SetTextHorizontalScaling;
      const drawWord = () => {
        if (tzOK) page.pushOperators(L2.PDFOperator.of(L2.PDFOperatorNames.PushGraphicsState), L2.PDFOperator.of(L2.PDFOperatorNames.SetTextHorizontalScaling, [L2.asPDFNumber(ehs * 100)]));
        try { page.drawText(w.t, { x, y, size, font: f, color, opacity: w.a }); }
        finally { if (tzOK) page.pushOperators(L2.PDFOperator.of(L2.PDFOperatorNames.PopGraphicsState)); }
      };
      if (w.font.kal) withActual((w.orig || w.t) + ' ', drawWord); else drawWord();
      if (w.font.kal && w.font.bold) asArtifact(() => page.drawText(w.t, { x: x + size * 0.02, y, size, font: f, color, opacity: w.a }));   // Kalpurush has no bold face
      const lw = Math.max(0.4, w.fs * 0.06) * kx;
      if (w.u) page.drawLine({ start: { x, y: y - w.fs * 0.13 * kx }, end: { x: uEnd * kx, y: y - w.fs * 0.13 * kx }, thickness: lw, color, opacity: w.a });
      if (w.st) page.drawLine({ start: { x, y: y + w.fs * 0.26 * kx }, end: { x: sEnd * kx, y: y + w.fs * 0.26 * kx }, thickness: lw, color, opacity: w.a });
    } catch (e) {   // a glyph the font rejects must never break the export - but a word that silently vanishes must be traceable
      try { const L = (window.__pdfWordDrawErrors = window.__pdfWordDrawErrors || []); if (L.length < 40) { L.push({ word: w && (w.orig || w.t), error: String(e && e.message || e) }); if (L.length === 1) console.warn('[PDF] a word could not be drawn (see window.__pdfWordDrawErrors):', L[0]); } } catch (_) { /* diagnostic only */ }
    }
  };

  const drawGhost = (g) => {
    try {
      const gf = fx.ghost(g.t);
      let size = Math.max(4, Math.min(g.h, g.fs) * kx);
      const nat = gf.font.widthOfTextAtSize(gf.t, size);
      if (nat > 0) size *= Math.max(0.2, Math.min(4, (g.w * kx) / nat));
      withActual(g.t + ' ', () => page.drawText(gf.t, { x: g.x * kx, y: PH - g.base * ky, size, font: gf.font, color: rgb(0, 0, 0), opacity: 0 }));
    } catch (e) { /* ignore */ }
  };

  // one pass in document order, so selecting / copying / searching reads top-to-bottom like the page
  const seqItems = [];
  data.words.forEach((w, wi) => seqItems.push({ s: w.seq, w, wi }));
  (data.ghosts || []).forEach((g) => seqItems.push({ s: g.seq, g }));
  seqItems.sort((a, b) => a.s - b.s);
  seqItems.forEach((it) => { if (it.w) drawWordAt(it.w, it.wi); else drawGhost(it.g); });

  data.eqs.forEach((q) => {
    try {
      const text = fx.anyAscii(q.t); if (!text) return;
      let size = Math.max(4, Math.min(q.h, q.fs) * kx);
      const nat = fx.plain.widthOfTextAtSize(text, size);
      if (nat > 0) size *= Math.max(0.3, Math.min(1.5, (q.w * kx) / nat));
      const runEq = () => page.drawText(text, { x: q.x * kx, y: PH - (q.y + q.h * 0.75) * ky, size, font: fx.plain, color: rgb(0, 0, 0), opacity: 0 });
      if (q.txt) withActual(q.txt + ' ', runEq); else runEq();   // copy / search returns the equation's real text (e.g. "1 L = 1000 mL")
    } catch (e) { /* ignore */ }
  });
}

function _vecCanvasHasInk(canvas) {
  try {
    const t = document.createElement('canvas'); t.width = 300; t.height = Math.max(1, Math.round(300 * canvas.height / canvas.width));
    const x = t.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, t.width, t.height);
    x.drawImage(canvas, 0, 0, t.width, t.height);
    const d = x.getImageData(0, 0, t.width, t.height).data;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 246 || d[i + 1] < 246 || d[i + 2] < 246) return true;
    return false;
  } catch (_) { return true; }
}
function _vecCanvasToJpeg(canvas, q) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? b.arrayBuffer().then((x) => resolve(new Uint8Array(x))) : reject(new Error('Canvas export হয়নি'))), 'image/jpeg', q));
}


// Renders all unique equations of the document in as few html2canvas passes as possible (usually ONE).
// Returns the Set of keys that could not be reproduced exactly (those pages are redone the classic way).
async function _vecRenderSprites(list, scale) {
  const bad = new Set();
  try {
    const libs = await ensurePDFRenderLibraries(); _assertPDFRenderLibraries(libs, true);
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (_) {} }
    const P = _VEC_SPRITE_PAD, MAXH = 4200;
    let i = 0;
    while (i < list.length) {
      const sheet = document.createElement('div');
      sheet.style.cssText = 'position:fixed;left:-30000px;top:0;z-index:-1;pointer-events:none;background:transparent;margin:0;padding:0;overflow:visible';
      if (document.body.classList.contains('photocopy-mode')) sheet.classList.add('photocopy-mode');
      document.body.appendChild(sheet);
      const group = []; let h = 0;
      while (i < list.length && (h < MAXH || !group.length)) {
        const u = list[i++];
        const slot = document.createElement('div');
        slot.style.cssText = `display:block;box-sizing:content-box;padding:${P}px;margin:0 0 6px 0;font-size:${u.fs};color:${u.color};white-space:nowrap;` + (u.disp ? `width:${u.w}px;` : 'width:fit-content;');
        slot.appendChild(u.node);
        sheet.appendChild(slot);
        group.push({ u, slot });
        h += u.h + 2 * P + 6;
      }
      try {
        if (typeof nextFrame === 'function') await nextFrame();
        const sr = sheet.getBoundingClientRect();
        const rects = group.map(({ u }) => u.node.getBoundingClientRect());
        group.forEach(({ u }, k) => {                       // verify the stand-alone render matches the in-page size
          const tol = Math.max(2, u.w * 0.04);
          if (Math.abs(rects[k].width - u.w) > tol || Math.abs(rects[k].height - u.h) > Math.max(2, u.h * 0.06)) bad.add(u.key);
        });
        _pdfFixKatexSvg(sheet);
        const sw = Math.ceil(sheet.scrollWidth), sh = Math.ceil(sheet.scrollHeight);
        const canvas = await window.html2canvas(sheet, {
          scale, backgroundColor: null, useCORS: true, allowTaint: false, logging: false, removeContainer: true,
          width: sw, height: sh, windowWidth: sw, windowHeight: sh, scrollX: 0, scrollY: 0, imageTimeout: 4000,
          ignoreElements: (node) => {
            try {
              if (node === sheet || sheet.contains(node) || node.contains(sheet)) return false;
              const tag = node.tagName;
              if (tag === 'STYLE' || tag === 'LINK' || tag === 'SCRIPT' || tag === 'META') return false;
              return !!(node.closest && node.closest('body'));
            } catch (_) { return false; }
          }
        });
        await Promise.all(group.map(({ u }, k) => new Promise((resolve) => {
          if (bad.has(u.key)) return resolve();
          const r = rects[k];
          const sx = Math.max(0, Math.floor((r.left - sr.left - P) * scale)), sy = Math.max(0, Math.floor((r.top - sr.top - P) * scale));
          const cw = Math.min(canvas.width - sx, Math.ceil((r.width + 2 * P) * scale)), ch = Math.min(canvas.height - sy, Math.ceil((r.height + 2 * P) * scale));
          if (cw < 2 || ch < 2) { bad.add(u.key); return resolve(); }
          const c = document.createElement('canvas'); c.width = cw; c.height = ch;
          c.getContext('2d').drawImage(canvas, sx, sy, cw, ch, 0, 0, cw, ch);
          c.toBlob((b) => {
            if (!b) { bad.add(u.key); c.width = 0; return resolve(); }
            b.arrayBuffer().then((buf) => { u.png = new Uint8Array(buf); }).catch(() => bad.add(u.key)).finally(() => { c.width = 0; resolve(); });
          }, 'image/png');
        })));
        canvas.width = 0; canvas.height = 0;
      } catch (e) {
        console.warn('Equation sheet failed; those pages use the classic raster path:', e);
        group.forEach(({ u }) => bad.add(u.key));
      } finally {
        sheet.remove();
      }
    }
  } catch (e) {
    console.warn('Equation sprites unavailable:', e);
    list.forEach((u) => bad.add(u.key));
  }
  return bad;
}

async function _exportTruePDFVectorInBrowser(btn) {
  await _awaitPaginationIdleForExport();
  const toast = (m) => { if (typeof displayToastNotification === 'function') displayToastNotification(m); };
  if (_truePdfRunning) return;
  _truePdfRunning = true;
  _setExportButtonBusy(btn, true, 'PDF');
  let renderPages = null, renderHost = null, fallback = false;
  const docName = getDocumentTopicName() || 'Document';   // read BEFORE anything re-renders the editor
  const prog = _pdfProgressStart('PDF তৈরি হচ্ছে', btn);
  window.__pdfStrictBottomMargin = true;                   // slow mode only: fixed bottom margin, overflow goes to the next page
  try {
    prog.set(2, 'PDF engine লোড হচ্ছে');
    await Promise.all([_vecEnsureLibs(), ensurePDFRenderLibraries(), _vecLoadKalpurushBytes()]);
    await _pdfEnsureDocFonts();        // Times New Roman + Kalpurush must be active BEFORE pages are laid out and measured
    await _pdfEnsureKatexFonts();      // KaTeX_Size1-4 (tall brackets/braces) too
    _pdfWarnIfNoKalpurush();
    prog.set(8, 'ডকুমেন্ট তৈরি হচ্ছে');
    await runPreExportLocalQualityPass();
    prog.set(14, 'পেজ সাজানো হচ্ছে');

    renderPages = await _buildImagePDFRenderPages();
    prog.set(26, 'পেজ তৈরি হচ্ছে');
    const pageList = renderPages.pages || [];     // FIX: declared BEFORE use (was a temporal-dead-zone ReferenceError that aborted the vector export)
    if (!pageList.length) throw new Error('তৈরি করার মতো কোনো পেজ পাওয়া যায়নি।');
    const covSource = _pdfCoverageSource();
    const lostInPages = _pdfCoverageCheck(covSource, pageList.map((pg) => (pg.el ? pg.el.textContent : '')).join(''), 'already missing from the paginated pages');
    try { _pdfStructureCheck(pageList); } catch (_) { /* diagnostic only */ }

    renderHost = document.createElement('div');
    renderHost.id = 'image-pdf-render-host';
    renderHost.style.cssText = `position:fixed;left:-10000px;top:0;width:${PDF_LAYOUT.width}px;height:${PDF_LAYOUT.height}px;overflow:hidden;visibility:visible;opacity:1;pointer-events:none;z-index:9998;background:#fff`;
    if (document.body.classList.contains('photocopy-mode')) renderHost.classList.add('photocopy-mode');
    document.body.appendChild(renderHost);

    const { PDFDocument } = window.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const name = docName;
    try { pdfDoc.setTitle(name.replace(/_/g, ' ')); pdfDoc.setProducer('True PDF (vector)'); } catch (_) { /* optional */ }
    const fx = await _vecMakeFonts(pdfDoc);

    const mobile = typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout();
    // 2x = ~190 dpi for the equation/image layer; text is vector anyway. Long documents get a lighter raster layer:
    // fewer pixels per page = much faster, and far less memory (huge canvases are what made long exports come out blank).
    const nPages = pageList.length;
    const scale = mobile ? (nPages > 25 ? 1.1 : 1.5) : (nPages > 60 ? 1.25 : nPages > 30 ? 1.5 : 2);
    const cancelledAtStart = typeof isCancellationRequested !== 'undefined' && !!isCancellationRequested;   // a stale "stop" flag must not truncate the export
    const PW = 595.28, PH = 841.89;
    let rasterPages = 0, keptWords = 0, rasterFailedPages = 0;
    const timing = {}, tStart = performance.now();
    const items = [];
    const spriteScale = mobile ? 2 : 3;                       // equations are rendered sharper than before (was 2x)
    const renderPage = (i, noSprites) => _renderImagePDFPage(pageList[i].el, renderHost, i + 1, scale, { measure: (el) => _vecMeasurePage(el, fx, { noSprites }), timing });
    const startJpeg = (res) => {                              // encoding runs off the main thread while the next page is prepared
      if (!res.canvas) return null;
      const cv = res.canvas;
      if (!_vecCanvasHasInk(cv)) { cv.width = 0; cv.height = 0; return null; }
      return _vecCanvasToJpeg(cv, (res.data && res.data.kept) ? 0.92 : 0.86)
        .then((bts) => { cv.width = 0; cv.height = 0; return bts; })
        .catch(() => { res.imgFail = true; try { cv.width = 0; cv.height = 0; } catch (_) {} return null; });   // never reject: the page is rescued below
    };
    for (let i = 0; i < pageList.length; i++) {
      if (!cancelledAtStart && typeof isCancellationRequested !== 'undefined' && isCancellationRequested) { toast(`${i} নম্বর পেজে থামানো হয়েছে – আংশিক PDF সেভ হয়েছে।`); break; }
      if (i > 0 && i % 3 === 0) await _yieldToBrowser();      // keep the tab responsive (and rAF alive) on long documents
      prog.set(26 + 54 * (i / pageList.length), `পেজ তৈরি হচ্ছে: ${i + 1} / ${pageList.length}`);
      if (!pageList[i].el) throw new Error(`${i + 1} নম্বর পেজ তৈরি করা যাচ্ছে না।`);
      const res = await renderPage(i, false);
      const page = pdfDoc.addPage([PW, PH]);                  // created now so the page order is fixed
      if (res.rasterFailed) rasterFailedPages++;
      items.push({ i, page, res, jpgJob: startJpeg(res) });
      prog.set(26 + 54 * ((i + 1) / pageList.length));
      renderHost.innerHTML = '';
    }

    // all equations of the document, rendered together
    const uniq = new Map();
    items.forEach((it) => (it.res.data.sprites || []).forEach((sp) => {
      sp.key = sp.node.outerHTML + '|' + Math.round(sp.w) + 'x' + Math.round(sp.h) + '|' + sp.color + '|' + sp.fs;
      if (!uniq.has(sp.key)) uniq.set(sp.key, sp);
    }));
    let badKeys = new Set();
    if (uniq.size) {
      prog.set(82, 'Equation তৈরি হচ্ছে');
      const t0 = performance.now();
      badKeys = await _vecRenderSprites(Array.from(uniq.values()), spriteScale);
      timing.sprites = performance.now() - t0; timing.equationCount = uniq.size; timing.equationRetryCount = badKeys.size;
    }
    // a page with an equation that could not be reproduced exactly is redone the classic (full-page raster) way
    for (const it of items) {
      const ds = it.res.data.sprites || [];
      if (ds.length && ds.some((sp) => badKeys.has(sp.key) || !uniq.get(sp.key).png)) {
        prog.set(88, `পেজ তৈরি হচ্ছে: ${it.i + 1} / ${pageList.length}`);
        const res = await renderPage(it.i, true);
        renderHost.innerHTML = '';
        it.res = res; it.jpgJob = startJpeg(res);
        timing.fallbackPages = (timing.fallbackPages || 0) + 1;
      }
    }

    // ---- blank-page guard ----
    // A page can come out empty when its raster layer failed (canvas too large / out of memory / tab throttled) or when
    // nothing could be measured. Such a page is rendered again as one plain full-page picture (text becomes pixels, but
    // the page is never blank). The export is never allowed to silently deliver an empty page.
    if (!items.length) throw new Error('কোনো পেজ তৈরি হয়নি।');
    let rescuedPages = 0;
    for (const it of items) {
      it.jpgBytes = it.jpgJob ? await it.jpgJob : null;
      const d = it.res.data || {};
      const srcEl = pageList[it.i].el;
      const hasSrc = !!srcEl && (((srcEl.textContent || '').replace(/\s+/g, '').length > 1) || !!srcEl.querySelector('img, svg, canvas, table'));
      const drawn = (d.words && d.words.length) || (d.ghosts && d.ghosts.length) || (d.markers && d.markers.length) || (d.sprites && d.sprites.length) || (d.boxes && d.boxes.length);
      const broken = (!drawn && !it.jpgBytes) || it.res.rasterFailed || it.res.imgFail;
      if (!hasSrc || !broken) continue;
      prog.set(88, `পেজ ঠিক করা হচ্ছে: ${it.i + 1} / ${pageList.length}`);
      try {
        const cv = await _renderImagePDFPage(srcEl, renderHost, it.i + 1, Math.min(scale, 1.4));
        const bts = await _vecCanvasToJpeg(cv, 0.86);
        cv.width = 0; cv.height = 0;
        it.rescued = bts; rescuedPages++;
      } catch (e) { console.warn('Page ' + (it.i + 1) + ' could not be repaired:', e); }
      renderHost.innerHTML = '';
    }
    if (rescuedPages) timing.rescuedPages = rescuedPages;

    prog.set(90, 'পেজ জোড়া দেওয়া হচ্ছে');
    const drawnText = items.map((it) => { const d = it.res.data; return [].concat(d.words.map((w) => w.orig || w.t), (d.ghosts || []).map((g) => g.t), d.markers.map((m) => m.text || '')).join(' '); }).join(' ');
    const lostInPdf = _pdfCoverageCheck(covSource, drawnText, 'not written to the PDF text layer');
    const pngCache = new Map();
    for (const it of items) {
      const { page, res } = it, d = res.data;
      if (it.rescued) {                       // repaired page: one full-page picture already contains everything
        const img = await pdfDoc.embedJpg(it.rescued);
        page.drawImage(img, { x: 0, y: 0, width: PW, height: PH });
        rasterPages++;
        try {
          const label = PAGE_FIT_SPEC.footer.label(it.i, items.length);
          const size = PAGE_FIT_SPEC.footer.sizePt, w = fx.plain.widthOfTextAtSize(label, size);
          page.drawText(label, { x: (PW - w) / 2, y: PAGE_FIT_SPEC.footer.bottomPx * 0.75, size, font: fx.plain, color: window.PDFLib.rgb(0.294, 0.333, 0.388) });
        } catch (_) { /* never block the export */ }
        (d.sprites || []).forEach((sp) => { sp.node = null; });
        continue;
      }
      if (it.jpgBytes) {
        const img = await pdfDoc.embedJpg(it.jpgBytes);
        page.drawImage(img, { x: 0, y: 0, width: PW, height: PH });
        rasterPages++;
        it.jpgBytes = null;
      }
      for (const sp of (d.sprites || [])) {
        const u = uniq.get(sp.key);
        if (!u || !u.png) continue;
        let im = pngCache.get(sp.key);
        if (!im) { im = await pdfDoc.embedPng(u.png); pngCache.set(sp.key, im); }
        sp.pdfImg = im;
      }
      _vecDrawPage(page, d, fx);
      try {   // page number "n/total", always English digits, bottom centre
        const label = PAGE_FIT_SPEC.footer.label(it.i, items.length);
        const size = PAGE_FIT_SPEC.footer.sizePt, w = fx.plain.widthOfTextAtSize(label, size);
        page.drawText(label, { x: (PW - w) / 2, y: PAGE_FIT_SPEC.footer.bottomPx * 0.75, size, font: fx.plain, color: window.PDFLib.rgb(0.294, 0.333, 0.388) });
      } catch (_) { /* never block the export */ }
      keptWords += d.kept || 0;
      (d.sprites || []).forEach((sp) => { sp.node = null; });
    }
    try { console.info('[PDF timing] total ' + Math.round(performance.now() - tStart) + ' ms for ' + pageList.length + ' pages', Object.fromEntries(Object.entries(timing).map(([k, v]) => [k, /(Pages|Count)$/.test(k) ? v : Math.round(v) + ' ms']))); } catch (_) {}

    if (fx_missing.size) console.warn('[PDF] These characters are not in the Bengali font, so their words stay as raster images (shaping/spacing can look wrong). Replace them in the text:', Array.from(fx_missing).join(' '));
    prog.set(95, 'ফাইল সেভ হচ্ছে');
    try { await fx.finishBn(); } catch (e) { console.warn('Bengali font finalisation failed:', e); }
    const bytes = await pdfDoc.save();
    prog.set(98, 'Download হচ্ছে');
    _downloadBlobToDefaultFolder(new Blob([bytes], { type: 'application/pdf' }), name + '.pdf');
    prog.finish();
    if (lostInPages || lostInPdf) toast(`⚠️ ${Math.max(lostInPages, lostInPdf)} টি text block PDF-এ নেই — তালিকা দেখতে browser console (F12) খোলো।`);
    if (rasterFailedPages) toast(`⚠️ ${rasterFailedPages} টি পেজে ছবি/equation আঁকা যায়নি, text ঠিক আছে।`);
    toast(keptWords
      ? `✅ PDF Download হয়েছে — text সিলেক্ট করা যাবে। ${keptWords}টি শব্দ unsupported glyph-এর কারণে 100%-এ স্পষ্ট ছবি হিসেবে আছে।`
      : '✅ PDF Download হয়েছে — text সিলেক্ট করা যাবে, যেকোনো zoom-এ স্পষ্ট।');
  } catch (error) {
    console.error('True PDF (vector) failed:', error);
    toast('⚠️ ' + (error && error.message ? error.message : 'Vector PDF হয়নি') + ' জরুরি বিকল্প ব্যবহার করা হচ্ছে (text layer থাকবে না)।');
    fallback = true;
    prog.close();
  } finally {
    window.__pdfStrictBottomMargin = false;
    if (renderHost && renderHost.parentNode) renderHost.parentNode.removeChild(renderHost);
    if (renderPages && typeof renderPages.dispose === 'function') renderPages.dispose();
    _truePdfRunning = false;
    _setExportButtonBusy(btn, false);
  }
  if (fallback) return _exportTruePDFViaPrintDialog(btn);
}

// ===== TRUE PDF FALLBACK (NO print dialog) =====
// The native print dialog (window.print()) is intentionally never used: it can
// not save in one click. If the vector/server export fails, fall back to the
// Image PDF exporter, which saves straight to the browser's download folder.
async function _exportTruePDFViaPrintDialog(btn) {
  return exportToImagePDF(btn);
}


// ===== IMAGE PDF (RASTERIZED) =====
async function exportToImagePDF(btn) {
  await _awaitPaginationIdleForExport();
  await _pdfEnsureExportFonts();
  if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache();
  const editorPagesBefore = _collectRenderableEditorPages();
  if (!editorPagesBefore.length || _documentIsBlankForExport()) {
    if (typeof displayToastNotification === 'function') displayToastNotification('⚠️ ডকুমেন্ট খালি আছে।');
    return;
  }

  const analyticsStart = Date.now();
  const modelsUsed = new Set();
  let renderPages = null;
  let renderHost = null;

  const staleHost = document.getElementById('image-pdf-render-host');
  if (staleHost && staleHost.parentNode) staleHost.parentNode.removeChild(staleHost);

  _setExportButtonBusy(btn, true, 'PDF');
  const prog = _pdfProgressStart('PDF তৈরি হচ্ছে', btn);

  try {
    prog.set(3);
    const libs = await ensurePDFRenderLibraries();
    _assertPDFRenderLibraries(libs, true);
    await _pdfEnsureDocFonts();
    await _pdfEnsureKatexFonts();
    await runPreExportLocalQualityPass();
    prog.set(12, 'পেজ সাজানো হচ্ছে');

    renderPages = typeof _buildImagePDFRenderPages === 'function' ? await _buildImagePDFRenderPages() : { pages: [] };
    const pageList = renderPages.pages || [];
    if (!pageList.length) throw new Error('তৈরি করার মতো কোনো পেজ পাওয়া যায়নি।');

    renderHost = document.createElement('div');
    renderHost.id = 'image-pdf-render-host';
    renderHost.style.cssText = [
      'position:fixed',
      'left:-10000px',
      'top:0',
      `width:${PDF_LAYOUT.width}px`,
      `height:${PDF_LAYOUT.height}px`,
      'overflow:hidden',
      'visibility:visible',
      'opacity:1',
      'pointer-events:none',
      'z-index:9998',
      'background:#fff'
    ].join(';');
    if (document.body.classList.contains('photocopy-mode')) renderHost.classList.add('photocopy-mode');
    document.body.appendChild(renderHost);

    const pdf = new window.jspdf.jsPDF({
      unit: 'mm',
      format: 'a4',
      orientation: 'portrait',
      compress: true
    });

    let exportedPages = 0;
    for (let i = 0; i < pageList.length; i++) {
      if (typeof isCancellationRequested !== 'undefined' && isCancellationRequested) {
        if (typeof displayToastNotification === 'function') displayToastNotification(`${i} নম্বর পেজে থামানো হয়েছে – আংশিক PDF সেভ হয়েছে।`);
        break;
      }

      prog.set(15 + 78 * (i / pageList.length), `পেজ তৈরি হচ্ছে: ${i + 1} / ${pageList.length}`);
      const sourcePage = pageList[i].el;
      if (!sourcePage) throw new Error(`${i + 1} নম্বর পেজ তৈরি করা যাচ্ছে না।`);

      const canvas = await _renderImagePDFPage(sourcePage, renderHost, i + 1, _getPDFRenderScale());
      if (i > 0) pdf.addPage('a4', 'portrait');
      const imageData = canvas.toDataURL('image/jpeg', typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout() ? 0.84 : 0.90);
      pdf.addImage(imageData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      exportedPages++;

      canvas.width = 0;
      canvas.height = 0;
      renderHost.innerHTML = '';

      if (i < pageList.length - 1 && i % 2 === 1) await _yieldToBrowser();
    }

    if (!exportedPages) throw new Error('কোনো পেজ export হয়নি।');
    try {   // one footer spec, total = pages actually exported (partial export included)
      for (let i = 0; i < exportedPages; i++) {
        pdf.setPage(i + 1);
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(PAGE_FIT_SPEC.footer.sizePt);
        pdf.setTextColor(75, 85, 99);
        pdf.text(PAGE_FIT_SPEC.footer.label(i, exportedPages), 105, 297 - PAGE_FIT_SPEC.footer.bottomPx * 25.4 / 96, { align: 'center' });
      }
    } catch (_) { /* never block the export */ }
    prog.set(97, 'ফাইল সেভ হচ্ছে');
    if (window.__paperlyShareCapture) { var _c2=window.__paperlyShareCapture; window.__paperlyShareCapture=null; _c2({blob:pdf.output('blob'),filename:getDocumentTopicName()+'.pdf'}); }
    else pdf.save(getDocumentTopicName() + '.pdf');
    prog.finish();
    if (typeof displayToastNotification === 'function') {
      displayToastNotification(`✅ Image PDF সেভ হয়েছে — raster পেজ, text layer নেই — ${exportedPages}টি পেজ।`);
    }

    try {
      const analytics = typeof computeDocumentAnalytics === 'function' ? await computeDocumentAnalytics(analyticsStart, modelsUsed) : null;
      if (analytics && typeof appendChatMessageToUI === 'function') {
        appendChatMessageToUI('ai', typeof formatAnalyticsChatMessage === 'function' ? formatAnalyticsChatMessage(analytics) : '');
      }
    } catch (analyticsErr) {
      console.warn('Analytics failed:', analyticsErr);
    }
  } catch (error) {
    console.error('Image PDF export failed:', error);
    prog.close();
    if (typeof displayToastNotification === 'function') {
      displayToastNotification('Image PDF-এ সমস্যা: ' + error.message);
    }
  } finally {
    if (renderHost && renderHost.parentNode) renderHost.parentNode.removeChild(renderHost);
    if (renderPages && typeof renderPages.dispose === 'function') renderPages.dispose();
    _setExportButtonBusy(btn, false);
  }
}

// ===== CANVAS VISIBILITY CHECK =====
function _canvasHasVisibleInk(canvas) {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || !canvas.width || !canvas.height) return false;
    const _sc = document.createElement('canvas'); _sc.width = 160; _sc.height = 220;
    const _sctx = _sc.getContext('2d', { willReadFrequently: true });
    _sctx.drawImage(canvas, 0, 0, 160, 220);
    const data = _sctx.getImageData(0, 0, 160, 220).data;
    let nonWhite = 0;
    let strong = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 8) continue;
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      const lum = (r * 0.299) + (g * 0.587) + (b * 0.114);
      if (lum < 248) nonWhite++;
      if (lum < 220) strong++;
    }
    const pixels = Math.max(1, (data.length / 4));
    return (nonWhite / pixels) > 0.0015 || (strong / pixels) > 0.0005;
  } catch (_) {
    return true;
  }
}

// ===== RENDER IMAGE PDF PAGE =====
async function _renderImagePDFPage(sourcePage, host, pageNumber, requestedScale, vec) {
  let vecData = null;
  const libs = await ensurePDFRenderLibraries();
  _assertPDFRenderLibraries(libs, true);
  const prepare = (el) => {
    el.style.setProperty('visibility', 'visible', 'important');
    el.style.setProperty('display', 'block', 'important');
    el.style.setProperty('opacity', '1', 'important');
    el.style.setProperty('filter', 'none', 'important');
    el.style.setProperty('transform', 'none', 'important');
    el.style.setProperty('contain', 'none', 'important');
    el.style.setProperty('content-visibility', 'visible', 'important');
    el.style.setProperty('width', PDF_LAYOUT.width + 'px', 'important');
    el.style.setProperty('height', PDF_LAYOUT.height + 'px', 'important');
    el.style.setProperty('max-height', PDF_LAYOUT.height + 'px', 'important');
    el.style.setProperty('padding', `${PDF_LAYOUT.padTop}px ${PDF_LAYOUT.padRight}px ${PDF_LAYOUT.padBottom}px ${PDF_LAYOUT.padLeft}px`, 'important');
    el.style.setProperty('box-sizing', 'border-box', 'important');
    el.style.setProperty('overflow', 'hidden', 'important');
    el.style.setProperty('margin', '0', 'important');
    el.style.setProperty('position', 'relative', 'important');
    if (/(?:^|\s)pdf-format-/.test(el.className)) el.style.removeProperty('background');   // themed page: the theme paints it
    else el.style.setProperty('background', '#fff', 'important');
    // The live page element (.doc-page-canvas) carries a subtle on-screen
    // border/rounded corner as a UI affordance — html2canvas is well known
    // for mis-rendering a low-alpha rgba() border combined with
    // border-radius + overflow:hidden clipping at a >1x capture scale: the
    // anti-aliased edge pixels composite wrong and the faint border comes
    // out as a harsh, near-black line (most visible along the tall
    // left/right edges). The editor itself shows no such border to the
    // eye, so the exported page shouldn't either — strip both so the
    // rasterized image matches what's actually on screen.
    el.style.setProperty('border', 'none', 'important');
    el.style.setProperty('border-radius', '0', 'important');
  };

  const capture = async (el, scale) => {
    prepare(el);
    host.innerHTML = '';
    host.appendChild(el);
    _pdfFixForeignBengaliSigns(el);
    _pdfKeepInlineEquationsInline(el);                                // (H⁺) inside a sentence must not get a line of its own                                   // Devanagari ি/ে/ো inside Bengali words -> Bengali signs, BEFORE layout is measured
    const T = vec && vec.timing, now = () => performance.now();
    let t0 = now();
    if (typeof waitForPDFLayoutStable === 'function') await waitForPDFLayoutStable(el);
    if (typeof prepareEquationsForPDF === 'function') prepareEquationsForPDF(el);
    if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(el);
    _pdfNativizeSimpleMath(el);                                       // plain equations (1 L = 1000 mL ...) become real text
    _pdfFixBengaliInMath(el);                                         // Bengali inside equations: one text node per word (matra stay attached)
    if (typeof nextFrame === 'function') await nextFrame();            // one frame is enough for the layout to settle
    _pdfFitWideInlineMath(el);                                        // FIX: only equations wider than a whole line may wrap
    _pdfFixKatexSvg(el);                                              // FIX: tall ( ) [ ] { } are redrawn as ONE svg in the LIVE, laid-out page (before they were only
                                                                      //      redone inside html2canvas' hidden clone, where layout/fonts are not ready -> short, broken brackets)
    if (T) { T.settle = (T.settle || 0) + now() - t0; t0 = now(); }
    if (vec) {                                   // vector mode: measure text/boxes, skip the raster pass if nothing needs it
      vecData = vec.measure(el);
      if (T) { T.measure = (T.measure || 0) + now() - t0; t0 = now(); }
      if (!vecData.needsRaster) { if (T) T.vectorOnlyPages = (T.vectorOnlyPages || 0) + 1; return null; }
      try { console.info('[PDF] page ' + pageNumber + ' needs a picture layer because: ' + (vecData.reasons.join(', ') || '?') + (vecData.sharp ? '  (sharp)' : '  (flat colours only)')); } catch (_) {}
    }
    let canvas;
    try {
    // pages whose text stays in the raster layer (Bengali) are captured sharper so they stay crisp when zoomed
    const mobileLayout = typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout();
    // every page that still needs a raster layer (equations, charts, images, kept words) is captured sharp: Bengali inside equations/charts lives
    // in this layer, and at 1.5x it looked small and blurred (vowel signs smeared away from the letter)
    // SPEED: a 3x full-page capture is only needed when the picture layer holds equations / images / words. When it only holds flat
    // boxes, borders, shadows or a tinted background, 1.5x looks identical and is ~4x fewer pixels (the biggest cost of a long export).
    const rasterScale = (vec && vecData)
      ? (vecData.sharp ? Math.max(scale, mobileLayout ? 2.4 : 3) : Math.min(scale, mobileLayout ? 1.4 : 1.6))
      : scale;
    canvas = await window.html2canvas(el, {
      scale: rasterScale,
      imageTimeout: 4000,
      useCORS: true,
      allowTaint: false,
      backgroundColor: '#fff',
      width: PDF_LAYOUT.width,
      height: PDF_LAYOUT.height,
      windowWidth: PDF_LAYOUT.width,
      windowHeight: PDF_LAYOUT.height,
      scrollX: 0,
      scrollY: 0,
      logging: false,
      removeContainer: true,
      // html2canvas clones the WHOLE document for every capture. Skipping everything that is not this page
      // (editor, chat, toolbars, the other pages) makes each page render several times faster.
      ignoreElements: (node) => {
        try {
          if (node === el || el.contains(node) || node.contains(el)) return false;
          const tag = node.tagName;
          if (tag === 'STYLE' || tag === 'LINK' || tag === 'SCRIPT' || tag === 'META') return false;
          return !!(node.closest && node.closest('body'));
        } catch (_) { return false; }
      },
      onclone: (clonedDoc) => {
        const clonedEl = clonedDoc.querySelector('.doc-page-canvas');
        if (vec && clonedEl) {                   // raster layer = everything EXCEPT the text/boxes drawn as vectors
          clonedEl.classList.add('pdf-vtext');
          const st = clonedDoc.createElement('style');
          st.textContent = VEC_HIDE_CSS;
          clonedDoc.head.appendChild(st);
          _vecHideVectorLayerInClone(clonedEl);
        }
        if (clonedEl) {
          clonedEl.querySelectorAll('.katex-mathml').forEach((e) => e.style.setProperty('display', 'none', 'important'));
          _pdfFixKatexSvg(clonedEl);
          clonedEl.style.visibility = 'visible';
          clonedEl.style.opacity = '1';
          clonedEl.style.display = 'block';
          clonedEl.style.filter = 'none';
          clonedEl.style.transform = 'none';
          clonedEl.style.contain = 'none';
          if (document.body.classList.contains('photocopy-mode')) {
            clonedEl.classList.add('photocopy-mode');
            if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(clonedEl);
            if (typeof autoFitDiagramTextToNodes === 'function') autoFitDiagramTextToNodes(clonedEl);
          }
        }
      }
    });
      if (T) { T.raster = (T.raster || 0) + now() - t0; T.rasterPages = (T.rasterPages || 0) + 1; }
    } catch (rasterErr) {
      if (!vec) throw rasterErr;               // vector mode: keep the real text, only the image/equation layer is lost
      console.warn('Raster layer failed for page ' + pageNumber + '; keeping vector text only:', rasterErr);
      vec.rasterFailed = true;
      return null;
    }
    return canvas;
  };

  const cloneForCapture = () => {
    const clone = sourcePage.cloneNode(true);
    clone.querySelectorAll('.page-footer-number').forEach(f => f.remove());
    clone.className = 'doc-page-canvas pdf-export-measure-page';
    const themeCls = _pdfActiveFormatClass();
    if (themeCls) clone.classList.add(themeCls);                        // keep the selected theme in the exported page
    const textCls = _pdfActiveTextFormatClass();
    if (textCls) clone.classList.add(textCls);
    _pdfApplyLivePageState(clone);
    if (document.body.classList.contains('photocopy-mode')) {
      clone.classList.add('photocopy-mode');
      if (typeof enforceDiagramVisualStyles === 'function') enforceDiagramVisualStyles(clone);
      if (typeof autoFitDiagramTextToNodes === 'function') autoFitDiagramTextToNodes(clone);
    }
    const srcCanvases = Array.from(sourcePage.querySelectorAll('canvas'));
    const dstCanvases = Array.from(clone.querySelectorAll('canvas'));
    srcCanvases.forEach((src, idx) => {
      const dst = dstCanvases[idx];
      if (!dst) return;
      try {
        dst.width = src.width;
        dst.height = src.height;
        const ctx = dst.getContext('2d');
        if (ctx) ctx.drawImage(src, 0, 0);
      } catch (_) {}
    });
    return clone;
  };

  const targetScale = Number.isFinite(requestedScale) ? requestedScale : _getPDFRenderScale();
  let working = cloneForCapture();
  let canvas = await capture(working, targetScale);
  if (vec) return { canvas, data: vecData, rasterFailed: !!vec.rasterFailed };   // vector mode: a blank / absent raster layer is normal

  if (!_canvasHasVisibleInk(canvas)) {
    canvas.width = 0;
    canvas.height = 0;
    working = cloneForCapture();
    working.style.setProperty('overflow', 'visible', 'important');
    canvas = await capture(working, Math.max(1.15, targetScale * 0.82));
  }

  if (!_canvasHasVisibleInk(canvas)) {
    const intentionalBlank = typeof pageHasContent === 'function' && !pageHasContent(sourcePage);
    if (intentionalBlank) return canvas;   // blank/spacer page the author put there: keep it, do not abort
    canvas.width = 0;
    canvas.height = 0;
    throw new Error(`Image PDF-এর ${pageNumber} নম্বর পেজ খালি এসেছে। খালি PDF ঠেকাতে export থামানো হয়েছে।`);
  }
  return canvas;
}

// ===== BUILD IMAGE PDF RENDER PAGES =====
// Export to PDF (slow) only. Pages are measured first and drawn later; drawing changes the layout a little (equations stay
// inline, Bengali words inside equations are re-shaped, tall brackets are redrawn), so a page that fitted when measured could
// end up with its last lines inside the bottom margin. This pass applies those same layout changes BEFORE the final check and moves
// every block that would still cross the margin onto a new page (cascading to the following pages).
async function _pdfStrictBottomPass(result) {
  if (!result || !result.pages || !result.pages.length) return;
  for (const p of result.pages) {
    if (!p || !p.el) continue;
    try {
      _pdfFixForeignBengaliSigns(p.el);
      _pdfKeepInlineEquationsInline(p.el);
      if (typeof waitForPDFLayoutStable === 'function') await waitForPDFLayoutStable(p.el);
      if (typeof prepareEquationsForPDF === 'function') prepareEquationsForPDF(p.el);
      if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(p.el);
      _pdfNativizeSimpleMath(p.el);
      _pdfFixBengaliInMath(p.el);
      _pdfFitWideInlineMath(p.el);
    } catch (e) { console.warn('Strict bottom-margin math pass skipped for a page:', e); }
  }
  // Math fixes can grow a page past the margin: re-run the shared reflow so
  // content is cut at the margin instead of spilling whole blocks.
  if (result.pages.some((p) => p.el && !pageFits(p.el))) {
    const pageEls = result.pages.map((p) => p.el);
    _pdfReflowMeasuredPages(pageEls, _pdfMakeMeasurePageFactory(result, pageEls));
    _pdfRebuildResultPages(result, pageEls);
  }
  result.pages.forEach((p) => {
    if (!pageFits(p.el)) { _fitOversizedVisualsToPage(p.el); shrinkPageToFit(p.el); _pdfScaleTallBlockToFit(p.el); }
    p.html = _exportPageHTMLWithoutFitWrapper(p.el);
    p.overflow = !pageFits(p.el);
  });
}

// Fallback when re-pagination cannot be trusted: the editor pages themselves,
// cloned into measure pages and strict-bottom checked/reflowed — never
// handed to the renderer unchecked (which clipped whatever crossed the margin).
async function _fallbackEditorRenderPages(editorPages) {
  const offscreen = document.createElement('div');
  offscreen.style.cssText = `position:fixed;left:-10000px;top:0;width:${PDF_LAYOUT.width}px;pointer-events:none;visibility:hidden;z-index:-1;`;
  document.body.appendChild(offscreen);
  const result = { offscreen, pages: [] };
  const pageEls = [];
  for (const src of editorPages) {
    const page = createPDFMeasurePage(offscreen);
    const wrapper = _pdfWrapperOf(page);
    const clone = src.cloneNode(true);
    clone.querySelectorAll('.page-footer-number').forEach((f) => f.remove());
    Array.from(clone.childNodes).forEach((n) => wrapper.appendChild(n));
    pageEls.push(page);
  }
  result.pages = pageEls.map((el) => ({ el, html: _exportPageHTMLWithoutFitWrapper(el), overflow: !pageFits(el) }));
  await _pdfStrictBottomPass(result);
  return {
    pages: result.pages,
    dispose: () => { if (offscreen.parentNode) offscreen.parentNode.removeChild(offscreen); }
  };
}
window._fallbackEditorRenderPages = _fallbackEditorRenderPages;

async function _buildImagePDFRenderPages() {
  const result = typeof computeTruePDFPages === 'function' ? await computeTruePDFPages() : { pages: [], offscreen: null };
  if (typeof applyLocalMarginSafetyFixes === 'function') applyLocalMarginSafetyFixes(result);
  await _pdfStrictBottomPass(result);   // image path too, not only slow/vector

  const computedPages = result.pages ? result.pages.filter(p => p.html && p.html.trim()) : [];
  const editorPages = _collectRenderableEditorPages();
  const lost = computedPages.length
    ? _pdfCoverageMissingCount(_exportSourceHTML(), computedPages.map((p) => p.html).join('')) : 0;

  if ((!computedPages.length && editorPages.length) || lost > 0) {
    if (lost > 0) console.warn('[PDF coverage] re-pagination lost ' + lost + ' text piece(s); using strict-checked editor pages.');
    const fallback = await _fallbackEditorRenderPages(editorPages);
    if (typeof disposeTruePDFPages === 'function') disposeTruePDFPages(result);
    return fallback;
  }

  return {
    pages: computedPages.map(p => ({
      el: p.el,
      html: p.html,
      overflow: p.overflow,
      brokenEquations: p.brokenEquations,
      brokenDiagrams: p.brokenDiagrams
    })),
    dispose: () => { if (typeof disposeTruePDFPages === 'function') disposeTruePDFPages(result); }
  };
}

// ===== LIVE PDF IFRAME PREVIEW (Enhanced UX + Scroll Fix) =====
let _pdfPreviewGenerationToken = 0;
let _pdfPreviewDebounceTimer = null;
let _pdfPreviewRunning = false;
let _pdfPreviewPending = false;
let _pdfLayoutCache = { signature: '', chunks: null };
let _pdfMathPreparedSignature = '';
let _pdfDocumentRevision = 0;
let _pdfLastRenderedSignature = '';
let _pdfLastRenderedMode = '';
let _pdfPreviewRetryCount = 0;
const MAX_PREVIEW_RETRIES = 3;

function invalidatePDFPreviewCache() {
  _pdfDocumentRevision++;
  _pdfLayoutCache.signature = '';
  _pdfLayoutCache.chunks = null;
  _pdfMathPreparedSignature = '';
  _pdfLastRenderedSignature = '';
  _pdfLastRenderedMode = '';
  _pdfPreviewRetryCount = 0;
}

function hashPDFPreviewSignature() {
  let hash = 2166136261;
  const container = document.getElementById('document-view-container');
  const pages = container ? container.querySelectorAll('.doc-page-canvas') : [];
  for (let i = 0; i < pages.length; i++) {
    const html = pages[i].innerHTML || '';
    hash ^= html.length;
    hash = Math.imul(hash, 16777619);
    for (let j = 0; j < html.length; j += 193) {
      hash ^= html.charCodeAt(j);
      hash = Math.imul(hash, 16777619);
    }
  }
  // Include dark mode and monochrome state in the signature so theme changes trigger refresh
  const isDark = document.body.classList.contains('dark');
  const isMonochrome = document.body.classList.contains('photocopy-mode');
  return `${_pdfDocumentRevision}:${pages.length}:${(hash >>> 0).toString(16)}:dark${isDark ? '1' : '0'}:mono${isMonochrome ? '1' : '0'}:pc${typeof getPaginateCompactLevel === 'function' ? getPaginateCompactLevel() : 0}`;
}

function prepareDocumentForPDFPreview(signature) {
  if (_pdfMathPreparedSignature === signature && typeof findBrokenEquations === 'function' && !findBrokenEquations(document.getElementById('document-view-container')).length) return;
  const container = document.getElementById('document-view-container');
  if (!container) return;
  if (typeof normalizeAIHTMLTextArtifacts === 'function') normalizeAIHTMLTextArtifacts(container);
  if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(container);
  if (typeof forceRenderAllEquations === 'function') forceRenderAllEquations();
  if (typeof prepareEquationsForPDF === 'function') prepareEquationsForPDF(container);
  _pdfMathPreparedSignature = signature;
}

function generateLivePDFIframePreview() {
  if (_pdfPreviewDebounceTimer) clearTimeout(_pdfPreviewDebounceTimer);
  const isMobile = typeof isMobilePreviewMode === 'function' && isMobilePreviewMode();
  const delay = isMobile ? 120 : 40; // Increased debounce for mobile to reduce re-renders
  const scheduledToken = ++_pdfPreviewGenerationToken;
  _pdfPreviewPending = true;
  _pdfPreviewDebounceTimer = setTimeout(() => {
    _pdfPreviewDebounceTimer = null;
    _pdfPreviewPending = false;
    _runLivePDFIframePreview(scheduledToken);
  }, delay);
}

function _buildSimplePDFPageChunksFallback() {
  try {
    return _collectRenderableEditorPages().map(_serializePageForPDF).filter(html => html && html.trim());
  } catch (_) {
    return [];
  }
}

let _pdfPreviewObjectURL = null;

function _revokePDFPreviewObjectURL() {
  if (_pdfPreviewObjectURL) {
    try { URL.revokeObjectURL(_pdfPreviewObjectURL); } catch (_) {}
    _pdfPreviewObjectURL = null;
  }
}

function _setPDFPreviewFrameHTML(iframe, html) {
  try {
    _revokePDFPreviewObjectURL();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    _pdfPreviewObjectURL = URL.createObjectURL(blob);
    iframe.src = _pdfPreviewObjectURL;
    return true;
  } catch (err) {
    console.warn('Blob PDF preview failed; falling back to srcdoc.', err);
    try {
      iframe.srcdoc = html;
      return true;
    } catch (_) {
      return false;
    }
  }
}

async function _runLivePDFIframePreview(requestedToken) {
  const myToken = requestedToken || ++_pdfPreviewGenerationToken;
  if (myToken !== _pdfPreviewGenerationToken) return;
  const iframe = document.getElementById('pdf-iframe');
  const loadingEl = document.getElementById('pdf-preview-loading');
  const loadingStatusEl = document.getElementById('pdf-preview-loading-status');
  const pdfViewContainer = document.getElementById('pdf-view-container');
  if (pdfViewContainer) {
    pdfViewContainer.style.overflowY = 'auto';
    pdfViewContainer.style.overflowX = 'hidden';
    pdfViewContainer.style.webkitOverflowScrolling = 'touch';
    pdfViewContainer.style.height = '100%';
    pdfViewContainer.style.flex = '1 1 auto';
  }
  if (!iframe) return;

  if (_pdfPreviewRunning) {
    _pdfPreviewPending = true;
    return;
  }

  const earlySignature = hashPDFPreviewSignature();
  const earlyIsDark = document.body.classList.contains('dark');
  const earlyIsMonochrome = document.body.classList.contains('photocopy-mode');
  const earlyPreviewMode = `${earlyIsDark ? 'dark' : 'light'}-${earlyIsMonochrome ? 'mono' : 'color'}`;
  if (_pdfLastRenderedSignature === earlySignature && _pdfLastRenderedMode === earlyPreviewMode && (iframe.src || iframe.srcdoc)) {
    if (loadingEl) {
      loadingEl.classList.remove('active');
      loadingEl.style.display = 'none';
      loadingEl.setAttribute('aria-busy', 'false');
    }
    iframe.classList.remove('pdf-loading');
    iframe.style.opacity = '1';
    return;
  }

  _pdfPreviewRunning = true;
  
  if (loadingEl) {
    loadingEl.classList.add('active');
    loadingEl.setAttribute('aria-busy', 'true');
    loadingEl.style.display = 'flex';
  }
  if (loadingStatusEl) {
    loadingStatusEl.textContent = '📄 PDF preview তৈরি হচ্ছে...';
  }
  iframe.classList.add('pdf-loading');
  iframe.style.opacity = '0.3';
  iframe.style.height = '100%';
  iframe.style.width = '100%';
  iframe.style.border = 'none';
  iframe.style.display = 'block';

  try {
    const signature = hashPDFPreviewSignature();
    const isDark = document.body.classList.contains('dark');
    const isMonochrome = document.body.classList.contains('photocopy-mode');
    const previewMode = `${isDark ? 'dark' : 'light'}-${isMonochrome ? 'mono' : 'color'}`;

    prepareDocumentForPDFPreview(signature);

    let pageChunks = _normalizePDFPageChunks(_collectRenderableEditorPages().map(_serializePageForPDF));
    if (!pageChunks.length) {
      pageChunks = _normalizePDFPageChunks(_buildSimplePDFPageChunksFallback());
    }
    if (!pageChunks.length) throw new Error('তৈরি করার মতো ডকুমেন্টের কোনো পেজ নেই।');
    if (myToken !== _pdfPreviewGenerationToken) return;

    if (loadingStatusEl) {
      loadingStatusEl.textContent = `📄 ${pageChunks.length}টি পেজ তৈরি হচ্ছে...`;
    }

    let loadResolve, loadReject;
    const loadPromise = new Promise((resolve, reject) => {
      loadResolve = resolve;
      loadReject = reject;
    });

    const onLoad = () => {
      if (myToken !== _pdfPreviewGenerationToken) return;
      loadResolve();
    };

    const onError = () => {
      if (myToken !== _pdfPreviewGenerationToken) return;
      loadReject(new Error('Preview frame লোড হয়নি'));
    };

    iframe.onload = onLoad;
    iframe.onerror = onError;

    // Pass dark and monochrome flags to the preview builder
    const previewHTML = typeof buildUnifiedPDFPreviewDocument === 'function' ?
      buildUnifiedPDFPreviewDocument(pageChunks, isMonochrome, isDark) :
      _buildFallbackPreviewHTML(pageChunks, isMonochrome, isDark);

    if (!_setPDFPreviewFrameHTML(iframe, previewHTML)) {
      throw new Error('PDF preview frame চালু করা যাচ্ছে না।');
    }

    await Promise.race([
      loadPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Preview লোড হতে সময় শেষ')), 12000))
    ]);

    _pdfLastRenderedSignature = signature;
    _pdfLastRenderedMode = previewMode;
    _pdfPreviewRetryCount = 0;

    if (loadingStatusEl) loadingStatusEl.textContent = '✅ PDF preview তৈরি';
    if (loadingEl) {
      loadingEl.classList.remove('active');
      loadingEl.style.display = 'none';
      loadingEl.setAttribute('aria-busy', 'false');
    }
    iframe.classList.remove('pdf-loading');
    iframe.style.opacity = '1';

  } catch (error) {
    const _isEmptyDocError = !!(error && error.message === 'তৈরি করার মতো ডকুমেন্টের কোনো পেজ নেই।');
    if (_isEmptyDocError) {
      // Nothing to render (blank project, or Slides mode where the A4 editor
      // is empty) is a normal idle state, not a failure: no retries, no toast.
      console.info('PDF preview skipped: no document pages yet.');
      if (myToken === _pdfPreviewGenerationToken) {
        _pdfPreviewRetryCount = 0;
        if (loadingEl) {
          loadingEl.classList.remove('active');
          loadingEl.style.display = 'none';
          loadingEl.setAttribute('aria-busy', 'false');
        }
        iframe.classList.remove('pdf-loading');
        iframe.style.opacity = '1';
      }
      return;
    }
    console.error('PDF preview generation failed:', error);
    if (myToken === _pdfPreviewGenerationToken) {
      _pdfPreviewRetryCount++;
      if (_pdfPreviewRetryCount <= MAX_PREVIEW_RETRIES) {
        if (loadingStatusEl) {
          loadingStatusEl.textContent = `🔄 আবার preview চেষ্টা হচ্ছে (${_pdfPreviewRetryCount}/${MAX_PREVIEW_RETRIES})...`;
        }
        setTimeout(() => {
          if (_pdfPreviewGenerationToken === myToken) {
            _pdfPreviewRunning = false;
            _runLivePDFIframePreview(myToken);
          }
        }, 1500 * _pdfPreviewRetryCount);
        return;
      }
      if (loadingEl) {
        loadingEl.classList.remove('active');
        loadingEl.style.display = 'none';
        loadingEl.setAttribute('aria-busy', 'false');
      }
      if (loadingStatusEl) {
        loadingStatusEl.textContent = '⚠️ Preview তৈরি হয়নি। Refresh করে আবার চেষ্টা করো।';
      }
      iframe.classList.remove('pdf-loading');
      iframe.style.opacity = '1';
      if (typeof displayToastNotification === 'function') {
        displayToastNotification('⚠️ PDF preview হয়নি: ' + (error && error.message ? error.message : 'অজানা সমস্যা'));
      }
    }
  } finally {
    _pdfPreviewRunning = false;
    if (_pdfPreviewPending) {
      _pdfPreviewPending = false;
      _runLivePDFIframePreview(_pdfPreviewGenerationToken);
    }
  }
}

// ===== FALLBACK PREVIEW HTML (Theme-aware) =====
// ===== PDF VISUAL FORMAT THEME CSS (for print/preview export) =====
// The "True PDF" (print-based) and live-preview documents built below are
// fully self-contained HTML documents (set as an iframe's srcdoc) that do
// NOT load the app's own styles.css — so the .pdf-format-* theme rules
// (aurora/editorial/midnight/etc.) that give each page its own background
// and heading colors were simply absent there, and every export silently
// fell back to the plain white .pdf-page background defined further below,
// even when a colorful format was selected in the editor. This constant is
// the same .doc-page-canvas.pdf-format-* ruleset from styles.css, copied in
// so the exported page (which also carries the doc-page-canvas and
// pdf-format-<id> classes) picks up the correct themed background/colors.
// Keep this in sync with styles.css if a format's colors are ever changed there.
const PDF_FORMAT_THEME_CSS = `
.doc-page-canvas.pdf-format-aurora {
  background:linear-gradient(180deg,#fff,#f0fdfa)!important;
  color:#123b3a;
}
.doc-page-canvas.pdf-format-aurora h1,
.doc-page-canvas.pdf-format-aurora h2 {
  color:#0f766e!important;
  border-left:5px solid #14b8a6!important;
  padding-left:12px;
}
.doc-page-canvas.pdf-format-aurora h3 { color:#115e59!important; }
.doc-page-canvas.pdf-format-aurora table th {
  background:#ccfbf1!important;
  color:#134e4a!important;
}
.dark .doc-page-canvas.pdf-format-aurora {
  background:linear-gradient(180deg,#091d1b,#0f172a)!important;
  color:#ecfeff!important;
}
.dark .doc-page-canvas.pdf-format-aurora h1,
.dark .doc-page-canvas.pdf-format-aurora h2,
.dark .doc-page-canvas.pdf-format-aurora h3 {
  color:#a7f3d0!important;
  border-left-color:#2dd4bf!important;
}
.dark .doc-page-canvas.pdf-format-aurora table th {
  background:#0f766e!important;
  color:#ecfeff!important;
}

.doc-page-canvas.pdf-format-editorial {
  background:#fffaf5!important;
  color:#292524;
}
.doc-page-canvas.pdf-format-editorial h1 {
  font-family:Georgia,serif!important;
  color:#7c2d12!important;
  border-bottom:2px solid #ea580c!important;
  padding-bottom:10px;
}
.doc-page-canvas.pdf-format-editorial h2 {
  font-family:Georgia,serif!important;
  color:#9a3412!important;
}
.doc-page-canvas.pdf-format-editorial h3 { color:#c2410c!important; }
.doc-page-canvas.pdf-format-editorial table th {
  background:#fed7aa!important;
  color:#7c2d12!important;
}
.dark .doc-page-canvas.pdf-format-editorial {
  background:linear-gradient(180deg,#1f120d,#0f172a)!important;
  color:#fef3c7!important;
}
.dark .doc-page-canvas.pdf-format-editorial h1,
.dark .doc-page-canvas.pdf-format-editorial h2,
.dark .doc-page-canvas.pdf-format-editorial h3 {
  color:#fdba74!important;
  border-bottom-color:#fb923c!important;
}
.dark .doc-page-canvas.pdf-format-editorial table th {
  background:#9a4d17!important;
  color:#fff7ed!important;
}

.doc-page-canvas.pdf-format-midnight {
  background:#f7f7ff!important;
  color:#1e1b4b;
}
.doc-page-canvas.pdf-format-midnight h1 {
  color:#fff!important;
  background:linear-gradient(135deg,#312e81,#6366f1)!important;
  padding:16px 20px;
  border-radius:12px;
}
.doc-page-canvas.pdf-format-midnight h2 {
  color:#4338ca!important;
  border-bottom:2px solid #818cf8!important;
  padding-bottom:7px;
}
.doc-page-canvas.pdf-format-midnight h3 { color:#4f46e5!important; }
.doc-page-canvas.pdf-format-midnight table th {
  background:#c7d2fe!important;
  color:#312e81!important;
}
.dark .doc-page-canvas.pdf-format-midnight {
  background:linear-gradient(180deg,#0f132b,#090d18)!important;
  color:#e2e8f0!important;
}
.dark .doc-page-canvas.pdf-format-midnight h1 {
  background:linear-gradient(135deg,#312e81,#6d5ef8)!important;
  color:#f8fafc!important;
}
.dark .doc-page-canvas.pdf-format-midnight h2,
.dark .doc-page-canvas.pdf-format-midnight h3 {
  color:#c4b5fd!important;
  border-bottom-color:#8b5cf6!important;
}
.dark .doc-page-canvas.pdf-format-midnight table th {
  background:#312e81!important;
  color:#e0e7ff!important;
}

.doc-page-canvas.pdf-format-blueprint {
  background-color:#f8fafc!important;
  background-image:linear-gradient(rgba(56,189,248,.08) 1px,transparent 1px),linear-gradient(90deg,rgba(56,189,248,.08) 1px,transparent 1px)!important;
  background-size:24px 24px!important;
  color:#0f172a;
}
.doc-page-canvas.pdf-format-blueprint h1 {
  color:#0c4a6e!important;
  border-left:6px solid #0284c7!important;
  background:rgba(224,242,254,.88)!important;
  padding:12px 16px!important;
}
.doc-page-canvas.pdf-format-blueprint h2 {
  color:#075985!important;
  border-bottom:2px solid #38bdf8!important;
  padding-bottom:7px!important;
}
.doc-page-canvas.pdf-format-blueprint h3 { color:#0369a1!important; }
.doc-page-canvas.pdf-format-blueprint table th {
  background:#bae6fd!important;
  color:#0c4a6e!important;
}
.dark .doc-page-canvas.pdf-format-blueprint {
  background-color:#071827!important;
  background-image:linear-gradient(rgba(125,211,252,.08) 1px,transparent 1px),linear-gradient(90deg,rgba(125,211,252,.08) 1px,transparent 1px)!important;
  color:#e0f2fe!important;
}
.dark .doc-page-canvas.pdf-format-blueprint h1,
.dark .doc-page-canvas.pdf-format-blueprint h2,
.dark .doc-page-canvas.pdf-format-blueprint h3 {
  color:#bae6fd!important;
  border-color:#38bdf8!important;
}
.dark .doc-page-canvas.pdf-format-blueprint table th {
  background:#0f4c81!important;
  color:#e0f2fe!important;
}

.doc-page-canvas.pdf-format-sage {
  background:linear-gradient(180deg,#fff,#f7fee7)!important;
  color:#27351b;
}
.doc-page-canvas.pdf-format-sage h1 {
  color:#365314!important;
  border-bottom:4px solid #84cc16!important;
  padding-bottom:9px!important;
}
.doc-page-canvas.pdf-format-sage h2 {
  color:#4d7c0f!important;
  border-left:4px solid #a3e635!important;
  padding-left:10px!important;
}
.doc-page-canvas.pdf-format-sage h3 { color:#3f6212!important; }
.doc-page-canvas.pdf-format-sage table th {
  background:#ecfccb!important;
  color:#365314!important;
}
.dark .doc-page-canvas.pdf-format-sage {
  background:linear-gradient(180deg,#111b10,#0b1220)!important;
  color:#ecfccb!important;
}
.dark .doc-page-canvas.pdf-format-sage h1,
.dark .doc-page-canvas.pdf-format-sage h2,
.dark .doc-page-canvas.pdf-format-sage h3 {
  color:#bef264!important;
  border-color:#a3e635!important;
}
.dark .doc-page-canvas.pdf-format-sage table th {
  background:#365314!important;
  color:#ecfccb!important;
}

.doc-page-canvas.pdf-format-minimal {
  background:linear-gradient(180deg,#ffffff,#f8fafc)!important;
  color:#1f2937;
}
.doc-page-canvas.pdf-format-minimal h1 {
  color:#111827!important;
  border-bottom:2px solid #cbd5e1!important;
  padding-bottom:8px!important;
}
.doc-page-canvas.pdf-format-minimal h2 {
  color:#334155!important;
  border-bottom:1px solid #e2e8f0!important;
  padding-bottom:6px!important;
}
.doc-page-canvas.pdf-format-minimal h3 { color:#475569!important; }
.doc-page-canvas.pdf-format-minimal table th {
  background:#e2e8f0!important;
  color:#111827!important;
}
.dark .doc-page-canvas.pdf-format-minimal {
  background:linear-gradient(180deg,#0d1422,#0a0f1a)!important;
  color:#e5e7eb!important;
}
.dark .doc-page-canvas.pdf-format-minimal h1,
.dark .doc-page-canvas.pdf-format-minimal h2,
.dark .doc-page-canvas.pdf-format-minimal h3 {
  color:#e5e7eb!important;
  border-color:#94a3b8!important;
}
.dark .doc-page-canvas.pdf-format-minimal table th {
  background:#334155!important;
  color:#f8fafc!important;
}

.doc-page-canvas.pdf-format-rose {
  background:linear-gradient(180deg,#fff8fb,#fff1f2)!important;
  color:#4c1d2d;
}
.doc-page-canvas.pdf-format-rose h1 {
  color:#9f1239!important;
  border-bottom:3px solid #f9a8d4!important;
  padding-bottom:8px!important;
}
.doc-page-canvas.pdf-format-rose h2 {
  color:#be185d!important;
  border-left:4px solid #f9a8d4!important;
  padding-left:10px!important;
}
.doc-page-canvas.pdf-format-rose h3 { color:#9d174d!important; }
.doc-page-canvas.pdf-format-rose table th {
  background:#fbcfe8!important;
  color:#831843!important;
}
.dark .doc-page-canvas.pdf-format-rose {
  background:linear-gradient(180deg,#1f1024,#120d18)!important;
  color:#ffe4e6!important;
}
.dark .doc-page-canvas.pdf-format-rose h1,
.dark .doc-page-canvas.pdf-format-rose h2,
.dark .doc-page-canvas.pdf-format-rose h3 {
  color:#f9a8d4!important;
  border-color:#f472b6!important;
}
.dark .doc-page-canvas.pdf-format-rose table th {
  background:#9d174d!important;
  color:#fff1f2!important;
}

.doc-page-canvas.pdf-format-ocean {
  background:linear-gradient(180deg,#f0f9ff,#ecfeff)!important;
  color:#082f49;
}
.doc-page-canvas.pdf-format-ocean h1 {
  color:#0f172a!important;
  border-bottom:3px solid #38bdf8!important;
  padding-bottom:9px!important;
}
.doc-page-canvas.pdf-format-ocean h2 {
  color:#075985!important;
  border-left:4px solid #7dd3fc!important;
  padding-left:10px!important;
}
.doc-page-canvas.pdf-format-ocean h3 { color:#155e75!important; }
.doc-page-canvas.pdf-format-ocean table th {
  background:#bae6fd!important;
  color:#082f49!important;
}
.dark .doc-page-canvas.pdf-format-ocean {
  background:linear-gradient(180deg,#081827,#0b1120)!important;
  color:#dbeafe!important;
}
.dark .doc-page-canvas.pdf-format-ocean h1,
.dark .doc-page-canvas.pdf-format-ocean h2,
.dark .doc-page-canvas.pdf-format-ocean h3 {
  color:#7dd3fc!important;
  border-color:#38bdf8!important;
}
.dark .doc-page-canvas.pdf-format-ocean table th {
  background:#0f4c81!important;
  color:#f0f9ff!important;
}

.doc-page-canvas.pdf-format-highcontrast {
  background:#ffffff!important;
  color:#0f172a;
}
.doc-page-canvas.pdf-format-highcontrast h1 {
  color:#000000!important;
  background:#f8fafc!important;
  border-left:6px solid #111827!important;
  padding:10px 14px!important;
}
.doc-page-canvas.pdf-format-highcontrast h2 {
  color:#111827!important;
  border-bottom:2px solid #000!important;
  padding-bottom:7px!important;
}
.doc-page-canvas.pdf-format-highcontrast h3 { color:#111827!important; }
.doc-page-canvas.pdf-format-highcontrast table th {
  background:#111827!important;
  color:#ffffff!important;
}
.dark .doc-page-canvas.pdf-format-highcontrast {
  background:#0b0f17!important;
  color:#f8fafc!important;
}
.dark .doc-page-canvas.pdf-format-highcontrast h1,
.dark .doc-page-canvas.pdf-format-highcontrast h2,
.dark .doc-page-canvas.pdf-format-highcontrast h3 {
  color:#f8fafc!important;
  border-color:#f8fafc!important;
}
.dark .doc-page-canvas.pdf-format-highcontrast table th {
  background:#f8fafc!important;
  color:#0b0f17!important;
}
`;

// ========================================================================
// FIGURE SIZE / PLACEMENT VARIANTS — kept byte-for-byte in sync with the
// live editor's styles.css (.figure-pro.figure-compact / .figure-float-left
// / .figure-float-right). Without these, an AI-authored figure that the
// live editor renders as a small centered or side-floated illustration
// falls back to plain block width in the exported/printed PDF — the figure
// (and any colored background baked into its wrapper) ends up a different
// size/position than what the person saw while editing.
// ========================================================================
const PDF_FIGURE_LAYOUT_CSS = `
.figure-pro.figure-compact {
  max-width: 380px;
  margin-left: auto;
  margin-right: auto;
}
.figure-pro.figure-compact .figure-frame {
  max-width: 100%;
}
.figure-pro.figure-float-left,
.figure-pro.figure-float-right {
  max-width: 300px;
  margin-bottom: 10pt;
  clear: none;
}
.figure-pro.figure-float-left {
  float: left;
  margin-right: 18px;
}
.figure-pro.figure-float-right {
  float: right;
  margin-left: 18px;
}
.pdf-page h1,
.pdf-page h2,
.pdf-page h3 {
  clear: both;
}
`;

// ===== FONT POLICY: Bengali = Kalpurush, English = Times New Roman (always) =====
// Times New Roman has no Bengali glyphs, so the browser uses Kalpurush for Bengali
// characters automatically. The preview/print document is a separate HTML document,
// so it needs its own @font-face (absolute URL: it may be a blob/srcdoc page).
const PDF_DOC_FONT_STACK = "'Times New Roman','Tinos','Liberation Serif',Times,'Kalpurush',serif";
const PDF_MONO_INK = '#1f1f1f';
function _pdfFontFaceCSS() {
  let base = '';
  try { base = new URL('fonts/', document.baseURI).href; } catch (_) { base = 'fonts/'; }
  return `@font-face{font-family:'Kalpurush';src:local('Kalpurush'),local('kalpurush'),url('${base}Kalpurush.woff2') format('woff2'),url('${base}Kalpurush.ttf') format('truetype');font-weight:normal;font-style:normal;font-display:swap;}
      .pdf-page:not([class*="pdf-format-"]):not([class*="text-format-"]),.pdf-page:not([class*="pdf-format-"]):not([class*="text-format-"]) :not(.katex):not(.katex *):not(svg):not(svg *):not(pre):not(pre *):not(code):not(.katex-eq):not(.katex-eq *){font-family:${PDF_DOC_FONT_STACK} !important;}
      /* FIX: do NOT force a font on .katex descendants. KaTeX's own CSS assigns KaTeX_Math / KaTeX_Main /
         KaTeX_AMS / KaTeX_Size1-4 per glyph class; overriding them breaks glyph->Unicode mapping and
         makes the equation text un-extractable / wrong in the PDF text layer. */
      .pdf-page .katex-eq .katex{font-family:KaTeX_Main,'Times New Roman',serif;}
      .photocopy-mode, .photocopy-mode *{text-shadow:none !important;-webkit-text-stroke:0 !important;}`;
}



// ===== FONT READINESS (a missing font silently changes line breaks -> different page breaks) =====
async function _pdfEnsureExportFonts() {
  try {
    if (!document.fonts || typeof document.fonts.load !== 'function') return { ok: true, missing: [] };
    const specs = ['12pt "Times New Roman"', 'bold 22pt Arial', 'bold 16pt Arial', 'bold 13pt Arial'];
    await Promise.all(specs.map(sp => document.fonts.load(sp, 'Aa\u0985').catch(() => null)));
    if (document.fonts.ready) await document.fonts.ready;
    const missing = specs.filter(sp => { try { return !document.fonts.check(sp); } catch (_) { return false; } });
    if (missing.length) console.warn('[export parity] fonts not available, line breaks may differ from the editor:', missing);
    return { ok: !missing.length, missing };
  } catch (e) { return { ok: true, missing: [] }; }
}

// ===== PARITY CHECK: editor vs export, computed-style by computed-style =====
// Run from the console:  await runExportParityCheck()      -> prints a table, returns { ok, diffs }
// Builds the real export document (the same builder the preview/print uses) in a hidden iframe and compares what the
// browser actually computes there with what it computes in the editor. Any difference is a mismatch.
async function runExportParityCheck(opts) {
  const o = opts || {};
  const PROPS = ['font-family','font-size','font-weight','font-style','color','line-height','margin-top','margin-bottom',
    'margin-left','margin-right','padding-top','padding-bottom','padding-left','border-bottom-width','text-align'];
  const sample = '<h1>Heading 1</h1><h2>Heading 2</h2><h3>Heading 3</h3><p>Paragraph text <b>bold</b> <i>italic</i>.</p>'
    + '<ul><li>List item</li></ul><ol><li>Numbered item</li></ol>'
    + '<table><thead><tr><th>Head</th></tr></thead><tbody><tr><td>Cell</td></tr></tbody></table>';
  const tags = ['h1','h2','h3','p','ul','ol','li','th','td'];
  await _pdfEnsureExportFonts();

  const classes = (typeof _getActivePDFFormatClasses === 'function') ? _getActivePDFFormatClasses(false, false) : '';
  const edPage = document.createElement('div');
  edPage.className = 'doc-page-canvas pdf-export-parity-probe' + (classes ? ' ' + classes : '');
  edPage.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;';
  edPage.innerHTML = sample;
  document.body.appendChild(edPage);   // NOT inside #document-view-container: it is watched by MutationObservers (reflow / history)

  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:1000px;height:1200px;border:0;visibility:hidden;';
  document.body.appendChild(iframe);
  try {
    const builder = (typeof buildUnifiedPDFPreviewDocument === 'function') ? buildUnifiedPDFPreviewDocument : _buildFallbackPreviewHTML;
    iframe.srcdoc = builder([sample], false, false, {});
    await new Promise(res => { iframe.onload = res; setTimeout(res, 4000); });
    const exDoc = iframe.contentDocument;
    if (exDoc.fonts && exDoc.fonts.ready) { try { await exDoc.fonts.ready; } catch (_) {} }
    const exPage = exDoc.querySelector('.pdf-page');
    if (!exPage) throw new Error('export পেজ পাওয়া যায়নি');
    const diffs = [];
    for (const tag of tags) {
      const a = edPage.querySelector(tag), b = exPage.querySelector(tag);
      if (!a || !b) { diffs.push({ tag, prop: '(element)', editor: !!a, export: !!b }); continue; }
      const ca = getComputedStyle(a), cb = exDoc.defaultView.getComputedStyle(b);
      for (const prop of PROPS) {
        const va = ca.getPropertyValue(prop), vb = cb.getPropertyValue(prop);
        if (va !== vb) diffs.push({ tag, prop, editor: va, export: vb });
      }
    }
    const pa = getComputedStyle(edPage), pb = exDoc.defaultView.getComputedStyle(exPage);
    for (const prop of ['width','height','padding-top','padding-right','padding-bottom','padding-left','font-size','line-height']) {
      const va = pa.getPropertyValue(prop), vb = pb.getPropertyValue(prop);
      if (va !== vb) diffs.push({ tag: '.page', prop, editor: va, export: vb });
    }
    const ok = diffs.length === 0;
    if (!o.silent) { console.log(ok ? '[export parity] OK - editor and export match' : '[export parity] MISMATCH'); if (!ok) console.table(diffs); }
    return { ok, diffs };
  } finally {
    edPage.remove(); iframe.remove();
  }
}
if (typeof window !== 'undefined') window.runExportParityCheck = runExportParityCheck;

// ===== SINGLE SOURCE OF TRUTH FOR EXPORT <-> EDITOR PARITY =====
// Everything that decides how a page LOOKS is defined once here and consumed by
//   - the live editor            (document-editor.js -> _syncPageMarginCSS)
//   - the PDF preview builder    (_buildFallbackPreviewHTML)
//   - the print / PDF builder    (buildUnifiedPDFPreviewDocument)
// so a change made in ONE place reaches all of them. The word export reads PDF_TYPE too.
const PDF_TYPE = {
  // The editor forces --font-doc (Times stack) on every non-math element with !important, so headings render in the
  // document font, NOT in the Arial named by the static h1/h2/h3 rules. Keep the export identical to what is on screen.
  headingFont: PDF_DOC_FONT_STACK,
  lineHeight: 1.38,
  paragraphMargin: '0 0 7pt',
  listMargin: '6pt 0 8pt 20pt',
  listPaddingLeft: '20pt',
  footerFallbackBottom: 22,
  h1: { size: '22pt', margin: '0 0 10pt',  color: '#172554', lineHeight: 1.2,  paddingBottom: '6px' },
  h2: { size: '16pt', margin: '12pt 0 6pt', color: '#1e3a8a', lineHeight: 1.25 },
  h3: { size: '13pt', margin: '10pt 0 4pt', color: '#075985', lineHeight: 1.28 },
  h4: { size: '12pt', margin: '8pt 0 3pt',  color: '#334155', lineHeight: 1.3 },
  h5: { size: '11.5pt', margin: '7pt 0 3pt', color: '#334155', lineHeight: 1.3 },
  h6: { size: '11pt', margin: '6pt 0 2pt',  color: '#475569', lineHeight: 1.3 }
};

function _pdfTypographyCSS(mono) {
  const T = PDF_TYPE;
  const ink = (typeof PDF_MONO_INK !== 'undefined') ? PDF_MONO_INK : '#1f1f1f';
  const col = (c) => (mono ? ink : c);
  const sel = (tag) => `.doc-page-canvas ${tag}, .pdf-page ${tag}`;
  return `
${sel('h1')} { font-size:${T.h1.size}; margin:${T.h1.margin}; font-family:${T.headingFont}; font-weight:bold; color:${col(T.h1.color)} !important; border-bottom:0; padding-bottom:${T.h1.paddingBottom}; line-height:${T.h1.lineHeight}; }
${sel('h2')} { font-size:${T.h2.size}; margin:${T.h2.margin}; font-family:${T.headingFont}; font-weight:bold; color:${col(T.h2.color)} !important; line-height:${T.h2.lineHeight}; }
${sel('h3')} { font-size:${T.h3.size}; margin:${T.h3.margin}; font-family:${T.headingFont}; font-weight:bold; color:${col(T.h3.color)} !important; line-height:${T.h3.lineHeight}; }
${sel('h4')} { font-size:${T.h4.size}; margin:${T.h4.margin}; font-family:${T.headingFont}; font-weight:bold; color:${col(T.h4.color)} !important; line-height:${T.h4.lineHeight}; }
${sel('h5')} { font-size:${T.h5.size}; margin:${T.h5.margin}; font-family:${T.headingFont}; font-weight:bold; color:${col(T.h5.color)} !important; line-height:${T.h5.lineHeight}; }
${sel('h6')} { font-size:${T.h6.size}; margin:${T.h6.margin}; font-family:${T.headingFont}; font-weight:bold; color:${col(T.h6.color)} !important; line-height:${T.h6.lineHeight}; }
${sel('p')} { margin:${T.paragraphMargin}; line-height:${T.lineHeight}; }
${sel('ul')}, ${sel('ol')} { margin:${T.listMargin}; padding-left:${T.listPaddingLeft}; }
`;
}

function _pdfFooterCSS(footerColor) {
  const fb = Number(PDF_LAYOUT.footerBottom);
  const bottom = Number.isFinite(fb) ? fb : PDF_TYPE.footerFallbackBottom;
  return `.pdf-footer { position:absolute; bottom:${bottom}px; left:0; right:0; text-align:center; font-size:${PAGE_FIT_SPEC.footer.sizePt}pt; color:${footerColor}; font-family:${PDF_DOC_FONT_STACK}; }`;
}

// Live mirror of the editor's own stylesheet: every rule that styles a page or its CONTENT is copied into the export
// document, so new editor CSS is exported automatically and the export cannot drift from what is on screen.
// Copied: ".doc-page-canvas <anything>" rules, theme rules (.pdf-format-* / .text-format-*), content classes the editor
// styles without the page prefix, the editor's light-mode ":root" custom properties, and the TYPOGRAPHIC part of the
// bare ".doc-page-canvas" rule (font, line-height, wrapping ...). The page BOX (size, margin, padding, border, shadow)
// is owned by PDF_LAYOUT and is never copied. Skipped: dark-mode wrappers, editing UI (hover/focus/handles), @media.
const PDF_MIRROR_PAGE_PROPS = /^(font(-|$)|line-height$|color$|text-(align|indent|transform|decoration|shadow|rendering)|overflow-wrap$|word-(break|spacing)$|letter-spacing$|white-space$|hyphens$|direction$|tab-size$|-webkit-font-smoothing$)/;
const PDF_MIRROR_CONTENT_EXTRA = /^\.(block-|sol-|math-|figure-|fc-|katex|eq-line|quiz-|cq-|omr-|diagram|callout|exam-|answer-|mcq|option-|pdf-table|table-|code-|blockquote)/;

function _pdfRootVarsCSS() {
  const decl = [];
  try {
    for (const sheet of Array.from(document.styleSheets || [])) {
      let rules; try { rules = sheet.cssRules; } catch (_) { continue; }
      for (const r of Array.from(rules || [])) {
        if (r.type !== 1 || !r.selectorText) continue;
        if (!/^(:root|html)(\s*,\s*(:root|html))*$/.test(r.selectorText.trim())) continue;   // light-mode root only
        for (let i = 0; i < r.style.length; i++) {
          const n = r.style[i];
          if (n.startsWith('--')) decl.push(n + ':' + r.style.getPropertyValue(n) + ';');
        }
      }
    }
  } catch (e) { console.warn('[root vars]', e); }
  return decl.length ? ':root{' + decl.join('') + '}' : '';
}

// Chrome serialises a shorthand that contains var() (e.g. "border:2px solid var(--t-line)") into EMPTY longhands, so
// rule.cssText silently loses it. Detect that and rebuild the declarations from the style object instead.
const PDF_SHORTHANDS_WITH_VAR = ['border','border-top','border-right','border-bottom','border-left','border-width','border-style','border-color',
  'border-radius','border-block','border-inline','margin','padding','background','font','outline','flex','inset','gap','text-decoration',
  'list-style','overflow','transition','animation','columns','place-items','place-content','place-self','mask','-webkit-mask'];
function _pdfRuleCSS(r) {
  const css = r.cssText;
  if (!/:\s*(!important)?\s*;/.test(css)) return css;           // faithful as is
  const st = r.style, d = [];
  for (const sh of PDF_SHORTHANDS_WITH_VAR) {
    const v = st.getPropertyValue(sh);
    if (v && /var\(/.test(v)) d.push(sh + ':' + v + (st.getPropertyPriority(sh) ? ' !important' : '') + ';');
  }
  for (let i = 0; i < st.length; i++) {
    const n = st[i], v = st.getPropertyValue(n);
    if (!v) continue;                                            // empty longhand produced by a var() shorthand
    d.push(n + ':' + v + (st.getPropertyPriority(n) ? ' !important' : '') + ';');
  }
  return r.selectorText + '{' + d.join('') + '}';
}

// ---- raw stylesheet source (the CSSOM is lossy: e.g. "border:2px solid var(--x)" is dropped from rule.style) ----
const _pdfCSSTextCache = {};
function _pdfSheetSourceText(sheet) {
  try {
    const node = sheet.ownerNode;
    if (!node) return null;
    let text = null;
    if (node.tagName === 'STYLE') text = node.textContent;
    else if (node.tagName === 'LINK' && sheet.href) {
      if (_pdfCSSTextCache[sheet.href] !== undefined) return _pdfCSSTextCache[sheet.href];
      const x = new XMLHttpRequest();            // same-origin stylesheet, normally answered from the HTTP cache
      x.open('GET', sheet.href, false); x.send(null);
      text = (x.status === 0 || (x.status >= 200 && x.status < 300)) ? x.responseText : null;
      _pdfCSSTextCache[sheet.href] = text;
    }
    if (text !== null && !String(text).trim() && sheet.cssRules && sheet.cssRules.length) return null;  // rules added via insertRule()
    return text;
  } catch (_) { return null; }
}

// top-level qualified rules only ({prelude, block}); at-rules (@media, @font-face, @keyframes ...) are skipped with their blocks
function _pdfSplitCSSRules(text) {
  text = String(text).replace(/\/\*[\s\S]*?\*\//g, '');
  const out = []; const n = text.length; let i = 0;
  while (i < n) {
    const start = i; let q = null, paren = 0;
    while (i < n) {
      const c = text[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '(') paren++;
      else if (c === ')') paren--;
      else if (paren <= 0 && (c === '{' || c === ';')) break;
      i++;
    }
    if (i >= n) break;
    const prelude = text.slice(start, i).trim();
    if (text[i] === ';') { i++; continue; }
    const bstart = i; let depth = 0; q = null;
    for (; i < n; i++) {
      const c = text[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'") q = c;
      else if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { i++; break; } }
    }
    const block = text.slice(bstart + 1, Math.max(bstart + 1, i - 1));
    if (prelude && prelude[0] !== '@') out.push({ prelude, block });
  }
  return out;
}

function _pdfSplitDeclarations(block) {
  const out = []; let q = null, paren = 0, cur = '';
  for (let i = 0; i < block.length; i++) {
    const c = block[i];
    if (q) { cur += c; if (c === '\\') { cur += block[++i] || ''; } else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(') paren++; else if (c === ')') paren--;
    if (c === ';' && paren <= 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// split a selector list on top-level commas only (commas inside :is(...), :not(...), [attr="a,b"] stay together)
function _pdfSplitSelectors(sel) {
  const out = []; let depth = 0, q = null, cur = '';
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (q) { cur += c; if (c === '\\') cur += sel[++i] || ''; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++; else if (c === ')' || c === ']') depth--;
    if (c === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function _pdfEditorMirrorCSS(dark) {
  const out = [];
  try {
    // Light export: dark-mode wrappers are never copied. Dark preview: they are copied verbatim - the preview <body> carries
    // .dark, so the editor's own ":is(html.dark, html .dark) .doc-page-canvas ..." selectors match exactly as in the editor.
    const SKIP = new RegExp(
      (dark ? '' : '\\.dark\\b|editor-page-light|(^|[\\s,>+~(])html\\b|') +
      '(^|[\\s,>+~(])body\\b(?!\\.exam-document|:not\\(\\.exam-document\\))|pdf-export-measure-page|data-oversized|data-paginate|photocopy|:hover|:focus|:active|' +
      '::selection|::-webkit|\\.selected|resize|handle|toolbar|contenteditable|:empty|placeholder|\\.at-|\\.chat|\\.sidebar|\\.modal', 'i');
    const UNIVERSAL = /^\*$/;                                   // the editor's global reset (margin:0; padding:0; box-sizing)
    const TAGS = /^(a|img|svg|hr|mark|sub|sup|code|pre|kbd|samp|small|del|ins|b|strong|em|i|u|blockquote|table|thead|tbody|tfoot|tr|th|td|caption|figure|figcaption|ul|ol|li|dl|dt|dd|p|h[1-6])(\.[\w-]+|:not\([^)]*\))*$/;   // bare content tags
    const EXAM = /^body(\.exam-document|:not\(\.exam-document\))\s+\S/;               // quiz / exam layout switches on <body>
    const ID = '(#document-view-container\\s+)?';   // the editor scopes many rules to its container; the export wraps its pages in the same id
    const BASE = new RegExp('^' + ID + '\\.doc-page-canvas$');
    const CONTENT = new RegExp('^(:root\\s+)?' + ID + '\\.doc-page-canvas((\\.|:not\\()[^\\s]*)?\\s+\\S');
    const THEME_PAGE = new RegExp('^(:root\\s+)?' + ID + '\\.doc-page-canvas(\\.(pdf|text)-format-[\\w-]+)+(:not\\([^)]*\\))*$');
    const DARK_PART = new RegExp('^(:is\\(.*\\)|\\.dark)\\s+' + ID + '\\.doc-page-canvas');   // only reached when dark === true
    // -> 'skip' | 'base' (page rule: typography only) | 'copy'
    const classify = (selText) => {
      // the editor's dark rules are guarded with :not(.pdf-export-measure-page); that guard is not a measuring-page rule
      if (SKIP.test(selText.replace(/:not\(\.pdf-export-measure-page\)/g, ''))) return 'skip';
      const parts = _pdfSplitSelectors(selText).map(x => x.replace(/\s+/g, ' '));
      const ok = parts.every(x => UNIVERSAL.test(x) || TAGS.test(x) || EXAM.test(x) || BASE.test(x) || CONTENT.test(x) || THEME_PAGE.test(x) ||
        PDF_MIRROR_CONTENT_EXTRA.test(x) || (dark && DARK_PART.test(x)));
      if (!ok) return 'skip';
      return parts.some(x => BASE.test(x)) ? 'base' : 'copy';
    };
    const baseDecls = (decls) => decls.filter(d => { const k = d.indexOf(':'); return k > 0 && PDF_MIRROR_PAGE_PROPS.test(d.slice(0, k).trim().toLowerCase()); });

    for (const sheet of Array.from(document.styleSheets || [])) {
      const raw = _pdfSheetSourceText(sheet);
      if (raw !== null) {                                       // exact source text: nothing is lost
        for (const { prelude, block } of _pdfSplitCSSRules(raw)) {
          const m = classify(prelude);
          if (m === 'skip') continue;
          if (m === 'base') { const d = baseDecls(_pdfSplitDeclarations(block)); if (d.length) out.push(prelude + '{' + d.join(';') + '}'); }
          else out.push(prelude + '{' + block + '}');
        }
        continue;
      }
      let rules;                                                // fallback: CSSOM (same-origin only)
      try { rules = sheet.cssRules; } catch (_) { continue; }
      for (const r of Array.from(rules || [])) {
        if (r.type !== 1 || !r.selectorText) continue;
        const m = classify(r.selectorText);
        if (m === 'skip') continue;
        if (m === 'base') {
          const d = [];
          for (let i = 0; i < r.style.length; i++) {
            const nme = r.style[i], v = r.style.getPropertyValue(nme);
            if (v && PDF_MIRROR_PAGE_PROPS.test(nme)) d.push(nme + ':' + v + (r.style.getPropertyPriority(nme) ? ' !important' : ''));
          }
          if (d.length) out.push(r.selectorText + '{' + d.join(';') + '}');
        } else out.push(_pdfRuleCSS(r));
      }
    }
  } catch (e) { console.warn('[editor mirror css]', e); }
  return out.join('\n');
}

function _pdfSharedPageCSS(opts) {
  const o = opts || {};
  return [
    o.mono ? '' : _pdfRootVarsCSS(),       // the editor's light-mode custom properties (var(--c-*), --font-doc ...)
    o.mono ? '' : _pdfEditorMirrorCSS(!!o.dark),   // live copy of the editor's content/theme rules (monochrome keeps its own black/white rules)
    // colour export: NO token CSS - styles.css is the only source, so editing it changes editor and export together.
    // monochrome has no editor equivalent (photocopy mode), so it keeps its token-driven heading rules.
    o.mono ? _pdfTypographyCSS(true) : '',
    // Background toggle OFF: exported page stays white (plain dark in dark preview)
    (!o.mono && typeof window.paperlyPageBackgroundOn === 'function' && !window.paperlyPageBackgroundOn())
      ? `.pdf-page.doc-page-canvas[class]{background:${o.dark ? '#16171c' : '#ffffff'} !important;}` : '',
    PDF_TIGHT_CSS,
    _pdfFooterCSS(o.footerColor || PAGE_FIT_SPEC.footer.color)
  ].join('\n');
}

// ===== ONE MARGIN FOR EVERYTHING =====
// PDF_LAYOUT is the single source of truth for the page margins. Every page surface (editor page, measuring page,
// preview, print / PDF page) gets exactly these paddings with !important so no theme, format class or stylesheet
// can give one of them a different margin.
function _pdfMarginCSS() {
  const L = PDF_LAYOUT;
  let css = `.pdf-page, .doc-page-canvas { box-sizing:border-box !important; padding:${L.padTop}px ${L.padRight}px ${L.padBottom}px ${L.padLeft}px !important; }`;
  if (Number.isFinite(Number(L.footerBottom))) css += ` .pdf-footer, .page-footer-number { bottom:${Number(L.footerBottom)}px !important; }`;
  return css;
}

function _buildFallbackPreviewHTML(pageChunks, isMonochromeMode, isDark) {
  const pageClasses = _getActivePDFFormatClasses(isMonochromeMode, isDark);
  const pageClassAttr = pageClasses ? ` ${pageClasses}` : '';

  const bgColor = '#f3f4f6';
  const pageBg = '#ffffff';
  const textColor = isMonochromeMode ? PDF_MONO_INK : '#111827';
  const headingColor = isMonochromeMode ? PDF_MONO_INK : '#172554';
  const headingBorderColor = isMonochromeMode ? '#000000' : '#2563eb';
  const borderColor = isMonochromeMode ? '#000000' : '#d1d5db';
  const footerColor = isMonochromeMode ? '#111111' : '#4b5563';
  const pageShadow = isMonochromeMode ? 'none' : '0 18px 26px -22px rgba(15,23,42,0.28)';
  // a real border would shrink the content box by 2px and shift every line -> use a ring that takes no layout space
  const pageRing = isMonochromeMode ? 'inset 0 0 0 1px #000000' : '0 0 0 1px rgba(15,23,42,0.08)';
  const pageShadowFull = [pageShadow === 'none' ? '' : pageShadow, pageRing].filter(Boolean).join(',');

  const pagesHTML = pageChunks.map((html, idx) =>
    `<div class="pdf-page-wrap"><div class="pdf-page doc-page-canvas${pageClassAttr}"${_pdfPageStateAttrs()} style="${isMonochromeMode ? `color:${textColor};` : ''}${_pdfPageStateStyle()}border:0;box-shadow:${pageShadowFull};">${html}<div class="pdf-footer" style="color:${footerColor};">${PAGE_FIT_SPEC.footer.label(idx, pageChunks.length)}</div></div></div>`
  ).join('');

  return `<!DOCTYPE html><html><head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css">
    <style>
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      html, body { margin:0; padding:0; background:${bgColor}; font-family:${PDF_DOC_FONT_STACK}; line-height:1.38; font-size:12pt; display:flex; flex-direction:column; align-items:center; padding:20px; }
      .pdf-page-wrap { width:${PDF_LAYOUT.width}px; height:${PDF_LAYOUT.height}px; margin:0 auto 18px; overflow:hidden; flex:0 0 auto; contain:layout style paint; content-visibility:auto; contain-intrinsic-size:${PDF_LAYOUT.height}px; }
      .pdf-page { background:${pageBg}; color:${textColor}; width:${PDF_LAYOUT.width}px; height:${PDF_LAYOUT.height}px; padding:${PDF_LAYOUT.padTop}px ${PDF_LAYOUT.padRight}px ${PDF_LAYOUT.padBottom}px ${PDF_LAYOUT.padLeft}px; box-sizing:border-box; position:relative; overflow:hidden; text-align:left; line-height:1.38; font-size:12pt; }
      ${isMonochromeMode ? PDF_FORMAT_THEME_CSS : ''}
      ${_pdfMarginCSS()}
      ${PDF_FIGURE_LAYOUT_CSS}
      ${_pdfFontFaceCSS()}
      ${isMonochromeMode ? `
      /* FIX: this fallback builder had no table/img/svg rules at all -- see the
         matching fix in buildUnifiedPDFPreviewDocument() above for why these
         are needed (image/table content otherwise renders unstyled/oversized). */
      table{width:100%;border-collapse:collapse;margin:10pt 0} th{background:${isMonochromeMode ? '#000000' : '#2563eb'};color:#ffffff;font-weight:bold;padding:8px;border:1px solid ${borderColor};text-align:left} td{border:1px solid ${borderColor};padding:6px 8px;text-align:left;word-break:break-word} tr:nth-child(even){background:${isMonochromeMode ? 'transparent' : '#f8fafc'}} img{max-width:100%;height:auto;object-fit:contain} svg{max-width:100%;height:auto}
      ` : ''}
      ${isMonochromeMode ? `
      .katex-eq { display:inline-block; max-width:100%; background:transparent !important; border:none !important; box-shadow:none !important; overflow:visible !important; color:${textColor} !important; }
      ${isMonochromeMode ? `.katex-eq .katex { color:${textColor} !important; }` : ''}
      .katex-display { overflow:visible !important; max-width:100%; scrollbar-width:none !important; }
      .katex-display::-webkit-scrollbar { display:none !important; }
      .katex-eq.katex-render-failed { background-color:#fee2e2; color:#dc2626; border:1px solid #fca5a5; padding:2px 6px; border-radius:4px; display:inline-block; font-weight:600; }
      .katex-eq.katex-render-failed .katex-fallback { color:#dc2626; font-weight:600; }
      ` : ''}
      ${isMonochromeMode ? `
      .fc-wrapper svg text, .fc-wrapper svg .fc-node-text, .fc-wrapper svg .fc-node-note { fill:#000 !important; color:#000 !important; }
      svg .fc-node-rect, svg .fc-line { stroke:#000 !important; }
      svg .fc-node-rect { fill:#fff !important; }
      svg .fc-label-pill { fill:#fff !important; stroke:#000 !important; }
      @media screen { .figure-frame svg, .figure-pro svg { filter: grayscale(1); } }
      @media print { .figure-frame svg, .figure-pro svg { filter: none !important; } }
      @media screen { img, canvas { filter: grayscale(1); } }
      ` : ''}
      @media screen and (max-width:850px) { body{padding:8px 0 !important;} .pdf-page-wrap { overflow:hidden; margin:0 auto 12px; } .pdf-page { transform-origin:top left; } }
      @page { size:210mm 297mm; margin:0; }
      @media print { html, body { height:auto !important; overflow:visible !important; } .pdf-page-wrap { width:209.5mm !important; height:296.5mm !important; background:${pageBg} !important; content-visibility:visible !important; contain-intrinsic-size:auto !important; page-break-before:always !important; break-before:page !important; page-break-after:avoid !important; break-after:avoid !important; margin:0 !important; } .pdf-page-wrap:first-of-type { page-break-before:auto !important; break-before:auto !important; } .pdf-page { width:209.5mm !important; height:296.5mm !important; } body { padding:0; background:${pageBg} !important; } }
      ${typeof getPaginateCompactCSS === 'function' ? getPaginateCompactCSS('.pdf-page') : ''}
      ${PDF_SPLIT_CONTINUATION_CSS}
      ${PDF_EDITOR_PARITY_CSS}
      ${_pdfSharedPageCSS({ mono: isMonochromeMode, dark: !!isDark, footerColor })}
    </style>
  </head><body${_pdfBodyClasses(pageClasses) ? ` class="${_pdfBodyClasses(pageClasses)}"` : ''}><div id="document-view-container" style="display:contents">${pagesHTML}</div>
  <script>
    function fitPages(){
      var vw=document.documentElement.clientWidth||window.innerWidth||360;
      if(vw<=850){
        var scale=Math.min(1,Math.max(0.48,(vw-8)/794));
        var sw=794*scale, sh=1123*scale;
        document.body.style.padding='8px 0';
        document.body.style.alignItems='center';
        document.querySelectorAll('.pdf-page-wrap').forEach(function(w){
          var page=w.querySelector('.pdf-page');
          if(page){ page.style.transformOrigin='top left'; page.style.transform='scale('+scale+')'; page.style.width='794px'; page.style.height='1123px'; }
          w.style.overflow='hidden'; w.style.width=sw+'px'; w.style.height=sh+'px'; w.style.margin='0 auto 12px'; w.style.transform='';
        });
      } else {
        document.querySelectorAll('.pdf-page-wrap').forEach(function(w){
          var page=w.querySelector('.pdf-page');
          if(page){ page.style.transform=''; page.style.transformOrigin=''; }
          w.style.width='794px'; w.style.height='1123px'; w.style.margin='0 auto 20px';
        });
      }
    }
    fitPages(); window.addEventListener('resize',fitPages);
    document.addEventListener('DOMContentLoaded', fitPages);
    window.addEventListener('load', function(){ fitPages(); setTimeout(fitPages,150); setTimeout(fitPages,500); });
    if (typeof ResizeObserver === 'function') {
      var __lastW2 = 0;
      var ro2 = new ResizeObserver(function(entries){
        var w = Math.round((entries[0] && entries[0].contentRect && entries[0].contentRect.width) || 0);
        if (w > 0 && w !== __lastW2) { __lastW2 = w; fitPages(); }
      });
      ro2.observe(document.documentElement);
    }
    setTimeout(function(){ try{ parent.postMessage('pdf-iframe-ready','*'); }catch(e){} }, 500);
  <\/script></body></html>`;
}

// ===== FORWARD THE HOST APP'S OWN STYLESHEETS INTO THE PRINT/PREVIEW IFRAME =====
function _collectHostStylesheetLinksHTML() {
  // The export preview must not inherit the app's dark theme CSS or UI styling.
  // Keep the PDF document self-contained and neutral so downloaded files remain readable.
  return '';
}

function _pdfBodyClasses(pageClasses) {
  const c = [];
  if (pageClasses) c.push(pageClasses);
  try { if (document.body && document.body.classList.contains('exam-document')) c.push('exam-document'); } catch (_) {}
  return c.join(' ');
}

function _getActivePDFFormatClasses(isMonochromeMode, isDark) {
  const classes = [];
  if (!isMonochromeMode) {
    const fmt = _pdfActiveFormatClass();
    if (fmt) classes.push(fmt);
    const txt = _pdfActiveTextFormatClass();
    if (txt) classes.push(txt);
  }
  if (isMonochromeMode) classes.push('monochrome-document', 'photocopy-mode');
  if (isDark) classes.push('dark');
  return classes.join(' ');
}

function _stripPageFooterHTML(html) {
  return String(html || '').replace(/<(div|span)\s+[^>]*class=["'][^"']*page-footer-number[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi, '');
}

function _normalizePDFPageChunks(pageChunks) {
  const safeChunks = Array.isArray(pageChunks) ? pageChunks : [];
  const normalized = [];

  for (const chunk of safeChunks) {
    if (chunk === null || chunk === undefined) continue;
    let html = String(chunk || '').trim();
    if (!html) continue;
    html = _stripPageFooterHTML(html);
    html = html.replace(/<script[\s\S]*?<\/script>/gi, '');

    // The real PDF page fit engine uses a .pdf-fit-wrapper as an internal
    // measurement envelope. It should never survive into the public preview
    // chunk stream as an outer block, because that dummy wrapper is what
    // creates the false leading break and odd page-scoping behavior.
    const parser = document.createElement('div');
    parser.innerHTML = html;
    // Remove HTML <style> blocks but keep <style> that lives inside an <svg> (diagram/chart class rules).
    parser.querySelectorAll('style').forEach(st => { if (!st.closest('svg')) st.remove(); });
    const wrappers = Array.from(parser.querySelectorAll('.pdf-fit-wrapper'));
    for (const wrapper of wrappers) {
      const _fs = wrapper.style.fontSize, _zm = wrapper.style.zoom;
      if ((_fs && _fs !== '100%') || (_zm && _zm !== '1')) continue;   // shrunk page: keep the shrink
      const parent = wrapper.parentNode;
      if (!parent) continue;
      while (wrapper.firstChild) {
        parent.insertBefore(wrapper.firstChild, wrapper);
      }
      parent.removeChild(wrapper);
    }
    html = parser.innerHTML;

    html = html.replace(/\n\s*\n/g, '\n');
    const cleanText = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanText && !/<(img|svg|canvas|table|hr|figure)\b/i.test(html) &&
        !/blank-page-spacer|data-blank-cover/.test(html)) continue;   // intentional blank/cover page
    if (/^(start typing here|ask ai on the left to generate notes|page\s*\d+\s*of\s*\d+|page\s*\d+)$/i.test(cleanText)) continue;
    normalized.push(html);
  }

  return normalized;
}

// ===== SHARED PAGE-REFLOW ENGINE (used by BOTH export modes) =====
// WHY: pages used to be decided one block at a time, as the blocks arrived. A paragraph that did not fit jumped whole to the next page, a
// list / box / table inside a box moved as one piece, and the print layout (fast mode) measures a little differently from the editor,
// so pages were left part-empty ("unnecessary blank space"). A small overflow could even leave an almost empty page.
// HOW: this engine takes every block of every page, glues blocks that were cut at a page border back together, and lays the whole
// document out again in the REAL layout of the pages it is given: a page is filled until the next block no longer fits, and what does
// not fit is CUT instead of moved whole:
//   - a paragraph is cut between words (at least 2 lines stay on each page, like Word's widow / orphan control),
//   - a list between its items (an <ol> keeps counting), a table between its rows (header row repeated),
//   - a box (callout, solution panel ...) between its children, going deeper when a child is a list / table / paragraph / box itself.
// A heading is never left alone at the bottom of a page, manual page breaks are kept, one block taller than a page is scaled down.
// It is generic: cfg tells it where the blocks of a page live (hostOf), what is page furniture (isChrome: the footer), how to test
// "does this page still fit" (fits), how to make / drop a page, and how to scale an oversize block (squeeze).
// It is self-contained (it is also embedded as source text into the print document), so it must not use anything outside cfg, and its
// source must never contain a closing script tag. It returns the list of pages that are in use afterwards; it throws if it fails, the
// caller restores the original pages.
function __pdfReflowEngine(cfg) {
  var HEAD = /^H[1-6]$/;
  var ATOMIC = '.katex-eq, .katex-display, .katex, .fc-wrapper, .fc-svg-wrapper, .figure-pro, .figure-frame, figure, svg, img, canvas, hr';   // pre is NOT atomic: a tall code block splits by lines
  var INLINE_ATOM = '.katex-eq, .katex, svg, img, canvas, .pdf-native-math, script, style';
  var pages = cfg.pages.slice();
  if (!pages.length) return pages;
  var isChrome = cfg.isChrome || function () { return false; };
  function hostOf(pg) { return cfg.hostOf(pg); }
  function fits(pg) { return cfg.fits(pg); }

  // ---------- helpers ----------
  function blocksOf(pg) {
    var h = hostOf(pg), out = [];
    for (var c = h.firstElementChild; c; c = c.nextElementSibling) if (!isChrome(c)) out.push(c);
    return out;
  }
  function put(pg, el) {
    var h = hostOf(pg), ref = null;
    for (var c = h.firstElementChild; c; c = c.nextElementSibling) if (isChrome(c)) { ref = c; break; }
    if (ref) h.insertBefore(el, ref); else h.appendChild(el);
  }
  function hasOwnText(el) {
    for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && /\S/.test(c.nodeValue)) return true;
    return false;
  }
  function shell(el) {                                  // empty copy of a container (never copies the id / a hard-break flag)
    var s = el.cloneNode(false);
    s.removeAttribute('id'); s.removeAttribute('data-pdf-hard-break'); s.removeAttribute('data-pdf-tal');
    return s;
  }
  function tableOf(el) {                                // the table itself, or a wrapper that holds nothing but one table
    if (!el || el.nodeType !== 1) return null;
    if (el.tagName === 'TABLE') return el;
    if (el.children.length === 1 && el.firstElementChild.tagName === 'TABLE' && !hasOwnText(el)) return el.firstElementChild;
    return null;
  }
  function isBlank(el) {
    if (el.hasAttribute('data-pdf-hard-break')) return false;
    if (el.classList.contains('blank-page-spacer') || el.hasAttribute('data-blank-cover') ||
        (el.querySelector && el.querySelector('.blank-page-spacer, [data-blank-cover]'))) return false;
    if (/^(IMG|SVG|CANVAS|TABLE|HR|IFRAME|VIDEO)$/i.test(el.tagName)) return false;
    if (el.querySelector('img, svg, canvas, table, hr, iframe, video, .katex-eq, .katex')) return false;
    return !/\S/.test((el.textContent || '').replace(/[\u00a0\u200b]/g, ' '));
  }
  function blockLevel(c) {
    var d = getComputedStyle(c).display;
    return d === 'block' || d === 'flex' || d === 'grid' || d === 'table' || d === 'list-item' || d === 'flow-root' || d === 'none' || d === 'table-cell' || d === 'table-row';
  }
  function splittableContainer(x) {                     // a box that only holds block children can be cut between them
    if (!/^(DIV|SECTION|BLOCKQUOTE|ARTICLE|ASIDE|LI|TD|TH)$/.test(x.tagName)) return false;
    if (x.matches(ATOMIC) || !x.children.length || hasOwnText(x)) return false;
    for (var i = 0; i < x.children.length; i++) if (!blockLevel(x.children[i])) return false;
    return true;
  }
  function isTextBlock(x) {                             // a paragraph / pre / li / cell: only text and inline pieces
    if (!/^(P|DIV|PRE|LI|TD|TH|BLOCKQUOTE)$/.test(x.tagName)) return false;
    if (x.matches(ATOMIC) || x.querySelector('p, div, ul, ol, table, h1, h2, h3, h4, h5, h6, li, blockquote, hr')) return false;
    if (x.tagName !== 'PRE' && x.querySelector('pre')) return false;
    return /\S/.test(x.textContent || '');
  }

  // ---------- 1) glue pieces that were cut at a page border back together ----------
  function mergeInto(a, b, viaShell) {
    if (!a || !b || b.hasAttribute('data-pdf-hard-break')) return false;
    var ta = tableOf(a), tb = tableOf(b);
    if (ta && tb && (viaShell || (ta.classList.contains('pdf-table-cont-next') && tb.classList.contains('pdf-table-cont-prev')))) {
      var dst = ta.tBodies.length ? ta.tBodies[ta.tBodies.length - 1] : ta.appendChild(document.createElement('tbody'));
      Array.prototype.slice.call(tb.rows).forEach(function (r) { if (!r.parentNode || r.parentNode.tagName !== 'THEAD') dst.appendChild(r); });   // the repeated header row is dropped
      Array.prototype.slice.call(tb.children).forEach(function (ch) {   // caption/colgroup/tfoot are never lost in a merge
        if (ch.tagName === 'CAPTION' || ch.tagName === 'COLGROUP') {
          if (!ta.querySelector(':scope > ' + ch.tagName.toLowerCase())) ta.insertBefore(ch, ta.firstChild); else ch.remove();
        } else if (ch.tagName === 'TFOOT') {
          var oldFoot = ta.querySelector(':scope > tfoot');
          if (oldFoot && oldFoot !== ch) oldFoot.remove();
          ta.appendChild(ch);
        }
      });
      if (!tb.classList.contains('pdf-table-cont-next')) ta.classList.remove('pdf-table-cont-next');
      if (b.parentNode) b.parentNode.removeChild(b);
      return true;
    }
    if (a.tagName === b.tagName && a.classList.contains('pdf-split-next') && b.classList.contains('pdf-split-prev')) {
      var aLast = a.lastElementChild, bFirst = b.firstElementChild, keepNext = b.classList.contains('pdf-split-next');
      while (b.firstChild) a.appendChild(b.firstChild);
      if (!keepNext) a.classList.remove('pdf-split-next');
      if (a.hasAttribute('data-pdf-tal')) { a.style.textAlignLast = ''; a.removeAttribute('data-pdf-tal'); }
      a.normalize();                                     // the two halves of a cut word-run become one text node again
      if (b.parentNode) b.parentNode.removeChild(b);
      if (aLast && bFirst && !isTextBlock(a)) mergeInto(aLast, bFirst, true);   // the cut can run through nested boxes / a table inside the box (merge across shells)
      return true;
    }
    return false;
  }

  // ---------- 2) cutting a block that does not fit ----------
  // cut(page, x): x is the LAST block of the page (or the last child of the last block, going down) and the page does not fit.
  // Afterwards the page fits again. Returns the tail that still has to be placed (a new element), or x itself when nothing of x
  // fits (x has then been taken out of its parent).
  function cutList(page, ul) {
    var items = Array.prototype.filter.call(ul.children, function (c) { return c.tagName === 'LI'; });
    if (!items.length) return null;
    var moved = [];
    while (items.length > 1 && !fits(page)) { var it = items.pop(); ul.removeChild(it); moved.unshift(it); }
    if (!fits(page)) {
      // The one remaining item is itself too tall: cut INSIDE it.
      var lastItem = items[0], sub = lastItem ? cut(page, lastItem) : null;
      if (sub && sub !== lastItem) moved.unshift(sub);
      else { if (lastItem && !lastItem.parentNode) ul.appendChild(lastItem); moved.forEach(function (m) { ul.appendChild(m); }); return null; }
    }
    if (!moved.length) return null;
    var rest = shell(ul);
    if (rest.tagName === 'OL') { var st = ul.start; var realHead = items.filter(function (c) { return !c.classList.contains('split-tail'); }).length; rest.setAttribute('start', String((isFinite(st) ? st : 1) + realHead)); }   // numbering goes on
    moved.forEach(function (m) { rest.appendChild(m); });
    ul.classList.add('pdf-split-next'); rest.classList.add('pdf-split-prev');
    return rest;
  }
  function cutTable(page, x) {
    var table = tableOf(x), outer = (table === x) ? null : x;
    var all = Array.prototype.slice.call(table.rows);
    var head = table.tHead ? Array.prototype.slice.call(table.tHead.rows) : [];
    if (!head.length && all.length > 1 && all[0].cells.length && Array.prototype.every.call(all[0].cells, function (c) { return c.tagName === 'TH'; })) head = [all[0]];
    var foot = table.tFoot || null;
    var body = all.filter(function (r) { return head.indexOf(r) < 0 && !(foot && foot.contains(r)); });
    if (!body.length) return null;
    var moved = [];
    while (body.length > 1 && !fits(page)) { var r = body.pop(); moved.unshift({ row: r, parent: r.parentNode }); r.parentNode.removeChild(r); }
    if (!fits(page)) {
      // One body row left and it alone is too tall: cut inside its cells.
      var tallRow = body[0], rowTail = tallRow ? cutRow(page, tallRow) : null;
      if (rowTail) moved.unshift({ row: rowTail, parent: null });
      else { moved.forEach(function (m) { if (m.parent) m.parent.appendChild(m.row); }); return null; }
    }
    if (!moved.length) return null;
    var t = table.cloneNode(false); t.removeAttribute('id');
    Array.prototype.forEach.call(table.children, function (c) {
      if (c.tagName === 'COLGROUP' || c.tagName === 'CAPTION') t.appendChild(c.cloneNode(true));   // caption carried into every chunk
    });
    if (head.length) {                                   // header row repeats
      var th = document.createElement('thead');
      head.forEach(function (h) { var hc = h.cloneNode(true); th.appendChild(hc); if (cfg.afterClone) cfg.afterClone(hc); });
      t.appendChild(th);
    }
    var tb = document.createElement('tbody'); moved.forEach(function (m) { tb.appendChild(m.row); }); t.appendChild(tb);
    if (foot) t.appendChild(foot);   // tfoot belongs with the final fragment
    table.classList.add('pdf-table-cont-next'); t.classList.add('pdf-table-cont-prev');
    if (!outer) return t;
    var holder = shell(outer); holder.appendChild(t);
    return holder;
  }
  function cutContainer(page, x) {
    var kids = Array.prototype.slice.call(x.children), moved = [];
    while (kids.length > 1 && !fits(page)) { var c = kids.pop(); x.removeChild(c); moved.unshift(c); }
    if (fits(page)) {
      if (!moved.length) return null;
      var st = moved[0];                                  // the child that crossed the page end may stay partly on this page
      x.appendChild(st);
      if (!fits(page)) { var sub = cut(page, st); if (sub !== st && sub) moved[0] = sub; }
      else moved.shift();
    } else {                                              // a single child is left and it alone does not fit
      var only = kids[0];
      x.removeChild(only);
      var shellFits = fits(page);
      x.appendChild(only);
      var sub2 = shellFits ? cut(page, only) : only;
      if (sub2 === only || !sub2) {                       // nothing of it fits: the whole box moves on
        if (only.parentNode !== x) x.appendChild(only);
        moved.forEach(function (m) { x.appendChild(m); });
        return null;
      }
      moved.unshift(sub2);
    }
    if (!moved.length || !x.children.length) {
      moved.forEach(function (m) { x.appendChild(m); });
      return null;
    }
    var rest = shell(x);
    moved.forEach(function (m) { rest.appendChild(m); });
    x.classList.add('pdf-split-next'); rest.classList.add('pdf-split-prev');
    return rest;
  }

  // ----- a paragraph is cut between words -----
  function textNodesOf(root) {                           // text that may be cut (never the inside of an equation / image)
    var out = [], w = document.createTreeWalker(root, 4, null, false), n;
    while ((n = w.nextNode())) {
      var skip = false;
      for (var a = n.parentNode; a && a !== root; a = a.parentNode) if (a.nodeType === 1 && a.matches(INLINE_ATOM)) { skip = true; break; }
      if (!skip) out.push(n);
    }
    return out;
  }
  function headClone(p, c) {                             // a throw-away copy of p that ends at cut point c (only used for measuring)
    var h = p.cloneNode(true), n = textNodesOf(h)[c.ti];
    var r = document.createRange(); r.setStart(n, c.off); r.setEndAfter(h.lastChild); r.deleteContents();
    return h;
  }
  function cutParagraph(page, p) {
    var cs = getComputedStyle(p);
    var lh = parseFloat(cs.lineHeight); if (!(lh > 0)) lh = (parseFloat(cs.fontSize) || 16) * 1.4;
    var totalLines = Math.round(p.offsetHeight / lh);
    if (totalLines < 4) return null;                     // too short to leave 2 lines on both pages: it moves whole
    var nodes = textNodesOf(p), cands = [];
    var lineOnly = p.tagName === 'PRE';   // code splits between lines, never mid-line
    nodes.forEach(function (n, ti) {
      var s = n.nodeValue;
      for (var i = 0; i < s.length; i++) {
        if (lineOnly ? s.charAt(i) !== '\n' : !/\s/.test(s.charAt(i))) continue;
        if (i + 1 < s.length ? /\s/.test(s.charAt(i + 1)) : ti === nodes.length - 1) continue;   // break before the next word, not inside a run of spaces
        cands.push({ ti: ti, off: i + 1 });
      }
    });
    if (cands.length < 3) return null;
    var cur = p;
    function show(el) { if (el === cur) return; cur.parentNode.replaceChild(el, cur); cur = el; }
    var lo = 0, hi = cands.length - 1, best = -1;
    while (lo <= hi) {                                   // the longest start of the paragraph that still fits, leaving a tail of >= 2 lines
      var mid = (lo + hi) >> 1, probe = headClone(p, cands[mid]);
      show(probe);
      var lines = Math.round(probe.offsetHeight / lh);
      if (fits(page) && lines <= totalLines - 2) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    show(p);
    if (best < 0) return null;
    var c = cands[best];
    var r = document.createRange(); r.setStart(nodes[c.ti], c.off); r.setEndAfter(p.lastChild);
    var frag = r.extractContents();                      // the tail is MOVED (not copied): equation canvases / images stay intact
    var tail = shell(p); tail.appendChild(frag);
    var headLines = Math.round(p.offsetHeight / lh);
    if (!fits(page) || headLines < 2 || !/\S/.test(tail.textContent || '')) {      // not as measured: undo, move the paragraph whole
      while (tail.firstChild) p.appendChild(tail.firstChild);
      p.normalize();
      return null;
    }
    if (getComputedStyle(p).textAlign === 'justify') { p.style.textAlignLast = 'justify'; p.setAttribute('data-pdf-tal', '1'); }   // no ragged line at the cut
    if (parseFloat(cs.textIndent) > 0) tail.style.textIndent = '0';
    p.classList.add('pdf-split-next'); tail.classList.add('pdf-split-prev');
    if (p.tagName === 'LI') { tail.classList.add('split-tail'); tail.style.listStyle = 'none'; }
    return tail;
  }

  function cutRow(page, row) {
    var tailRow = shell(row), any = false;
    Array.prototype.slice.call(row.children).forEach(function (cell) {
      var tailCell = shell(cell);
      if (!fits(page)) {
        var sub = null;
        if (splittableContainer(cell)) sub = cutContainer(page, cell);
        else if (isTextBlock(cell)) sub = cutParagraph(page, cell);
        if (sub && sub !== cell) {
          // sub is a tail cell/container: move its children into the tail cell
          while (sub.firstChild) tailCell.appendChild(sub.firstChild);
          any = true;
        }
      }
      tailRow.appendChild(tailCell);
    });
    return any && fits(page) ? tailRow : null;
  }
  function cut(page, x) {
    if (fits(page)) return null;
    var rest = null;
    if (x.tagName === 'UL' || x.tagName === 'OL') rest = cutList(page, x);
    else if (x.tagName === 'TR') rest = cutRow(page, x);
    else if (tableOf(x)) rest = cutTable(page, x);
    else if (splittableContainer(x)) rest = cutContainer(page, x);
    else if (cfg.splitParagraphs !== false && isTextBlock(x)) rest = cutParagraph(page, x);
    if (rest === null) { if (x.parentNode) x.parentNode.removeChild(x); return x; }
    return rest;
  }

  // ---------- take every block out of its page ----------
  var blocks = [];
  pages.forEach(function (pg) {
    var h = hostOf(pg);
    Array.prototype.slice.call(h.childNodes).forEach(function (n) {
      if (n.nodeType === 1) {
        if (isChrome(n)) return;
        h.removeChild(n); blocks.push(n);
      } else if (n.nodeType === 3 && /\S/.test(String(n.nodeValue).replace(/[\u00a0\u200b]/g, ' '))) {
        var p = document.createElement('p'); p.appendChild(n); blocks.push(p);        // stray text becomes a paragraph, never lost
      } else if (n.parentNode) h.removeChild(n);
    });
  });
  var merged = [];
  blocks.forEach(function (b) { var prev = merged[merged.length - 1]; if (prev && mergeInto(prev, b)) return; merged.push(b); });

  // ---------- lay the document out again ----------
  var pageIdx = 0, page, queue = merged.slice(), guard = 0;
  function pageAt(i) { while (pages.length <= i) pages.push(cfg.makePage(pages[pages.length - 1])); return pages[i]; }
  function next(carryHeadings) {
    if (carryHeadings) {                                 // a heading is never the last thing on a page
      var bl = blocksOf(page);
      while (bl.length > 1 && HEAD.test(bl[bl.length - 1].tagName)) { var h = bl.pop(); h.parentNode.removeChild(h); queue.unshift(h); }
    }
    pageIdx++; page = pageAt(pageIdx);
  }
  page = pageAt(0);
  while (queue.length) {
    if (guard++ > 40000) throw new Error('পেজ সাজানো শেষ হয়নি');
    var b = queue.shift();
    var hasBlocks = blocksOf(page).length > 0;
    if (b.classList.contains('manual-page-break')) { if (hasBlocks) next(false); continue; }          // manual break: what follows starts a new page
    if (b.hasAttribute('data-pdf-hard-break') && hasBlocks) { next(false); hasBlocks = false; }
    if (!hasBlocks && isBlank(b)) continue;                                                           // a page never starts with an empty line
    put(page, b);
    if (fits(page)) continue;
    var rest = cut(page, b);
    if (rest === b) {                                                                                 // nothing of b fits on this page
      if (!hasBlocks) { put(page, b); if (cfg.squeeze) cfg.squeeze(page, b); continue; }              // taller than a whole page: keep it, scaled
      queue.unshift(b); next(true); continue;
    }
    if (rest) { queue.unshift(rest); next(true); }
  }

  // ---------- tidy up ----------
  var used = pageIdx + 1;
  if (pageIdx > 0 && !blocksOf(page).length) used = pageIdx;
  pages.slice(used).forEach(function (pg) { cfg.removePage(pg); });
  return pages.slice(0, used);
}

// Runs INSIDE the print document (Export to PDF (fast)): the page limit is the real, measured print layout.
function __pdfReflowPagesInIframe() {
  var LIM = (Number(window.__PDF_LIMIT) || 0) + 1;
  var wraps = Array.prototype.slice.call(document.querySelectorAll('.pdf-page-wrap'));
  if (!wraps.length || LIM < 2) return false;
  var parent = wraps[0].parentNode, anchor = wraps[wraps.length - 1].nextSibling;
  var snapshot = wraps.map(function (w) { return w.cloneNode(true); });
  function restore() {
    Array.prototype.slice.call(document.querySelectorAll('.pdf-page-wrap')).forEach(function (w) { if (w.parentNode) w.parentNode.removeChild(w); });
    snapshot.forEach(function (w) { parent.insertBefore(w, anchor); });
  }
  function bottomOf(page) {
    var b = 0, kids = page.children;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.classList.contains('pdf-footer')) continue;
      var cs = getComputedStyle(k);
      if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') continue;
      var mb = parseFloat(cs.marginBottom) || 0;
      var bt = k.offsetTop + k.offsetHeight + (mb > 0 ? mb : 0);
      if (bt > b) b = bt;
    }
    return b;
  }
  try {
    var tmpl = wraps[0].cloneNode(true);                 // an empty page: only its footer stays
    Array.prototype.slice.call(tmpl.querySelector('.pdf-page').children).forEach(function (c) { if (!c.classList.contains('pdf-footer')) tmpl.querySelector('.pdf-page').removeChild(c); });
    var tp = tmpl.querySelector('.pdf-page'); tp.style.fontSize = '';
    var pgs = wraps.map(function (w) { return w.querySelector('.pdf-page'); });
    var used = __pdfReflowEngine({
      pages: pgs,
      hostOf: function (pg) { return pg; },
      isChrome: function (el) { return el.classList.contains('pdf-footer'); },
      fits: function (pg) { return bottomOf(pg) <= LIM; },
      makePage: function (last) {
        var nw = tmpl.cloneNode(true), lw = last.closest('.pdf-page-wrap');
        lw.parentNode.insertBefore(nw, lw.nextSibling);
        return nw.querySelector('.pdf-page');
      },
      removePage: function (pg) { var w = pg.closest('.pdf-page-wrap'); if (w && w.parentNode) w.parentNode.removeChild(w); },
      squeeze: function (pg, el) {                       // one block taller than a whole page: scale it down so nothing is clipped
        var avail = LIM - 1 - el.offsetTop - 2, hh = el.offsetHeight;
        if (hh > 0 && avail > 0) el.style.zoom = String(Math.max(0.35, Math.min(1, avail / hh)));
      }
    });
    var all = document.querySelectorAll('.pdf-page-wrap');
    for (var n = 0; n < all.length; n++) {
      var f = all[n].querySelector('.pdf-footer');
      if (f) f.textContent = 'Page ' + (n + 1) + ' of ' + all.length; // PAGE_FIT_SPEC.footer.label
    }
    return used.length > 0;
  } catch (err) {
    try { console.warn('[PDF] page reflow failed, using the simple margin guard instead:', err); } catch (_) {}
    restore();
    return false;
  }
}

// Slow mode (and the pages that fast mode starts from): re-flow the measured pages. Returns true if the pages were re-flowed.
function _pdfReflowMeasuredPages(pageEls, createPage) {
  if (typeof __pdfReflowEngine !== 'function' || !pageEls.length || typeof pageFits !== 'function') return false;
  const original = pageEls.slice();
  const backups = original.map((p) => _pdfWrapperOf(p).cloneNode(true));
  const created = [];
  const drop = (p) => { if (p && p.parentNode) p.parentNode.removeChild(p); };
  try {
    const used = __pdfReflowEngine({
      pages: original,
      hostOf: _pdfWrapperOf,
      fits: (p) => pageFits(p),
      makePage: () => { const p = createPage(); created.push(p); return p; },     // createPage() also registers the page in pageEls
      removePage: drop,
      afterClone: (el) => {
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(el);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(el);
      },
      squeeze: (p) => { if (typeof _fitOversizedVisualsToPage === 'function') _fitOversizedVisualsToPage(p); }
    });
    pageEls.length = 0;
    used.forEach((p) => pageEls.push(p));
    return true;
  } catch (e) {
    console.warn('[PDF] page reflow failed, keeping the first layout:', e);
    created.forEach(drop);
    original.forEach((p, i) => {
      const w = _pdfWrapperOf(p);
      while (w.firstChild) w.removeChild(w.firstChild);
      while (backups[i].firstChild) w.appendChild(backups[i].firstChild);
    });
    pageEls.length = 0;
    original.forEach((p) => pageEls.push(p));
    return false;
  }
}

// ===== BOTTOM-MARGIN GUARD FOR THE PRINT DOCUMENT (used by Export to PDF (fast)) =====
// The slow exporter keeps text out of the bottom margin because it measures each page with pageFits():
// content must end above  padTop + contentHeight - PDF_BOTTOM_SAFETY.  The print document is laid out again by the browser with
// its own CSS, so a page can come out taller than it was measured. This script runs INSIDE the print document, after fonts and
// equations are ready, measures every page in that real layout and applies the same limit.
// enforcePageMargins() = __pdfReflowPagesInIframe(): the whole document is laid out again in the real print layout (pages are
// refilled, so a page can never be left half empty by an overflow elsewhere). enforcePageMarginsLegacy() is the old per-page guard,
// kept only as the fallback if the reflow throws:
//   1) text only slightly too low  -> the page text is set a little smaller (11pt instead of 12pt, like shrinkPageToFit)
//   2) still too low               -> whole trailing blocks move to a new page (a heading is never left alone at the bottom)
//   3) one block taller than a page -> that block is scaled down to fit
// Footers ("Page n of N") are renumbered afterwards. Measurements use offsetTop/offsetHeight, so the mobile preview scale does not
// disturb them. Returned as source text because it is embedded in the generated document.
function _pdfEnforceMarginScript() {
  const contentH = Number(PDF_LAYOUT.contentHeight) || (PDF_LAYOUT.height - PDF_LAYOUT.padTop - PDF_LAYOUT.padBottom);
  const limit = PAGE_FIT_SPEC.contentBottomLimit;
  return [
    'var __PDF_LIMIT = ' + limit + ';',
    'function __pdfBottomOf(page){',
    '  var b = 0, kids = page.children;',
    '  for (var i = 0; i < kids.length; i++) {',
    '    var k = kids[i];',
    "    if (k.classList.contains('pdf-footer')) continue;",
    '    var cs = getComputedStyle(k);',
    "    if (cs.display === 'none' || cs.position === 'absolute' || cs.position === 'fixed') continue;",
    '    var mb = parseFloat(cs.marginBottom) || 0;',
    '    var bt = k.offsetTop + k.offsetHeight + (mb > 0 ? mb : 0);',
    '    if (bt > b) b = bt;',
    '  }',
    '  return b;',
    '}',
    'function __pdfBlocksOf(page){',
    '  var out = [], kids = page.children;',
    "  for (var i = 0; i < kids.length; i++) { if (!kids[i].classList.contains('pdf-footer')) out.push(kids[i]); }",
    '  return out;',
    '}',
    'function enforcePageMarginsLegacy(){',
    // content-visibility:auto skips the layout of off-screen pages, which would make their blocks measure as 0
    "  if (!document.getElementById('pdf-measure-override')) {",
    "    var st = document.createElement('style'); st.id = 'pdf-measure-override';",
    "    st.textContent = '.pdf-page-wrap{content-visibility:visible !important;contain:none !important;}';",
    '    document.head.appendChild(st);',
    '  }',
    "  var wraps = Array.prototype.slice.call(document.querySelectorAll('.pdf-page-wrap'));",
    '  var LIM = __PDF_LIMIT + 1, guard = 0, changed = false;',
    '  for (var i = 0; i < wraps.length && guard < 600; i++) {',
    "    var wrap = wraps[i], page = wrap.querySelector('.pdf-page');",
    '    if (!page) continue;',
    '    guard++;',
    // a heading must never be the last thing on a page: carry it to the top of the next page (like the slow exporter)
    '    if (i < wraps.length - 1) {',
    "      var nxt = wraps[i + 1].querySelector('.pdf-page'), cur = __pdfBlocksOf(page);",
    '      while (nxt && cur.length > 1 && /^H[1-6]$/.test(cur[cur.length - 1].tagName)) {',
    '        var hd0 = cur.pop(); page.removeChild(hd0); nxt.insertBefore(hd0, nxt.firstChild); changed = true;',
    '      }',
    '    }',
    '    if (__pdfBottomOf(page) <= LIM) continue;',
    '    changed = true;',
    // 1) slightly smaller text
    '    var baseFs = page.style.fontSize;',
    "    page.style.fontSize = '11pt';",
    '    if (__pdfBottomOf(page) <= LIM) continue;',
    '    page.style.fontSize = baseFs;',
    // 2) move trailing blocks to a continuation page
    '    var blocks = __pdfBlocksOf(page), queued = [];',
    '    while (blocks.length > 1 && __pdfBottomOf(page) > LIM) { var last = blocks.pop(); queued.unshift(last); page.removeChild(last); }',
    '    while (blocks.length > 1 && /^H[1-6]$/.test(blocks[blocks.length - 1].tagName)) { var hd = blocks.pop(); queued.unshift(hd); page.removeChild(hd); }',
    '    if (queued.length) {',
    '      var nw = wrap.cloneNode(false), np = page.cloneNode(false);',
    "      var footer = page.querySelector('.pdf-footer');",
    '      queued.forEach(function(q){ np.appendChild(q); });',
    '      if (footer) np.appendChild(footer.cloneNode(true));',
    '      nw.appendChild(np);',
    '      wrap.parentNode.insertBefore(nw, wrap.nextSibling);',
    '      wraps.splice(i + 1, 0, nw);',
    '    }',
    // 3) a single block that is taller than the whole page: scale it down
    '    if (__pdfBottomOf(page) > LIM) {',
    '      var only = __pdfBlocksOf(page)[0];',
    '      if (only) {',
    '        var avail = __PDF_LIMIT - only.offsetTop - 2, hh = only.offsetHeight;',
    "        if (hh > 0 && avail > 0) only.style.zoom = String(Math.max(0.35, Math.min(1, avail / hh)));",
    '      }',
    '    }',
    '  }',
    "  var all = document.querySelectorAll('.pdf-page-wrap');",
    '  for (var n = 0; n < all.length; n++) {',
    "    var f = all[n].querySelector('.pdf-footer');",
    "    if (f) f.textContent = 'Page ' + (n + 1) + ' of ' + all.length; // PAGE_FIT_SPEC.footer.label",
    '  }',
    '  return changed;',
    '}',
    // the real fix: a full reflow in the print layout. The guard above is only the fallback if the reflow throws.
    String(__pdfReflowEngine),
    String(__pdfReflowPagesInIframe),
    'function enforcePageMargins(){',
    '  var ok = false;',
    '  try { ok = __pdfReflowPagesInIframe(); } catch (e) { ok = false; }',
    '  if (!ok) { try { return enforcePageMarginsLegacy(); } catch (e2) { return false; } }',
    '  return ok;',
    '}'
  ].join('\n    ');
}

// ===== BUILD UNIFIED PDF PREVIEW DOCUMENT (Theme-aware) =====
function buildUnifiedPDFPreviewDocument(pageChunks, isMonochromeMode, isDark, opts) {
  const pageClasses = _getActivePDFFormatClasses(isMonochromeMode, isDark);
  const pageClassAttr = pageClasses ? ` ${pageClasses}` : '';

  const bgColor = '#f3f4f6';
  const pageBg = '#ffffff';
  const textColor = isMonochromeMode ? PDF_MONO_INK : '#111827';
  const headingColor = isMonochromeMode ? PDF_MONO_INK : '#172554';
  const headingBorderColor = isMonochromeMode ? '#000000' : '#2563eb';
  const borderColor = isMonochromeMode ? '#000000' : '#d1d5db';
  const footerColor = isMonochromeMode ? '#111111' : '#4b5563';
  const pageShadow = isMonochromeMode ? 'none' : '0 18px 26px -22px rgba(15,23,42,0.28)';
  // a real border would shrink the content box by 2px and shift every line -> use a ring that takes no layout space
  const pageRing = isMonochromeMode ? 'inset 0 0 0 1px #000000' : '0 0 0 1px rgba(15,23,42,0.08)';
  const pageShadowFull = [pageShadow === 'none' ? '' : pageShadow, pageRing].filter(Boolean).join(',');

  const pagesHTML = pageChunks.map((html, idx) =>
    `<div class="pdf-page-wrap"><div class="pdf-page doc-page-canvas${pageClassAttr}"${_pdfPageStateAttrs()} style="${isMonochromeMode ? `color:${textColor};` : ''}${_pdfPageStateStyle()}border:0;box-shadow:${pageShadowFull};">${html}<div class="pdf-footer" style="color:${footerColor};">${PAGE_FIT_SPEC.footer.label(idx, pageChunks.length)}</div></div></div>`
  ).join('');

  return `<!DOCTYPE html><html><head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css">
    <style>
      @page { size: 210mm 297mm; margin: 0; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
      html, body { margin:0; padding:0; height:100%; overflow-y:auto; overflow-x:hidden; -webkit-overflow-scrolling:touch; }
      body { background:${bgColor}; font-family:${PDF_DOC_FONT_STACK}; line-height:1.38; font-size:12pt; display:flex; flex-direction:column; align-items:center; padding:20px 10px; }
      .pdf-page-wrap { width:${PDF_LAYOUT.width}px; height:${PDF_LAYOUT.height}px; margin:0 auto 18px; overflow:hidden; flex:0 0 auto; break-inside:avoid; page-break-inside:avoid; contain:layout style paint; content-visibility:auto; contain-intrinsic-size:${PDF_LAYOUT.width}px ${PDF_LAYOUT.height}px; }
      .pdf-page { background:${pageBg}; color:${textColor}; width:${PDF_LAYOUT.width}px; height:${PDF_LAYOUT.height}px; padding:${PDF_LAYOUT.padTop}px ${PDF_LAYOUT.padRight}px ${PDF_LAYOUT.padBottom}px ${PDF_LAYOUT.padLeft}px; box-sizing:border-box; position:relative; overflow:hidden; text-align:left; border-radius:0; box-shadow:${pageShadow}; break-inside:avoid; page-break-inside:avoid; line-height:1.38; font-size:12pt; }
      ${isMonochromeMode ? PDF_FORMAT_THEME_CSS : ''}
      ${_pdfMarginCSS()}
      ${PDF_FIGURE_LAYOUT_CSS}
      ${_pdfFontFaceCSS()}
      ${isMonochromeMode ? `
      .pdf-page :not(th):not([style*="background"]):not(.block-example):not(.block-example *):not(.block-definition):not(.block-definition *):not(.block-warning):not(.block-warning *):not(.block-important):not(.block-important *):not(.block-note):not(.block-note *):not(.block-solution):not(.block-solution *):not(.block-accent):not(.pdf-footer) { background-color:transparent !important; }
      ` : ''}
      ${isMonochromeMode ? `
      /* h2/h3/h4 below have their own hardcoded blue/cyan/slate colors that
         only get overridden here, in monochrome mode, so printed headings
         stay pure black. In colorful mode this rule is skipped entirely so
         those heading colors (and any other intentionally-colored text)
         come through as authored instead of being flattened to one gray. */
      .pdf-page :not(th):not(.block-example):not(.block-example *):not(.block-definition):not(.block-definition *):not(.block-warning):not(.block-warning *):not(.block-important):not(.block-important *):not(.block-note):not(.block-note *):not(.block-solution):not(.block-solution *):not(.block-accent):not(.pdf-footer) { color:${PDF_MONO_INK} !important; }
      ` : ''}
      .pdf-page p, .pdf-page li, .pdf-page h1, .pdf-page h2, .pdf-page h3, .pdf-page h4, .pdf-page blockquote, .pdf-page table, .pdf-page pre, .pdf-page code, .pdf-page img { orphans:2; widows:2; break-inside:avoid; page-break-inside:avoid; }
      .pdf-page > h1:first-child { margin-top:0; }
      .pdf-page > h2:first-child { margin-top:0; }
      ${isMonochromeMode ? `
      h4{font-family:${PDF_DOC_FONT_STACK};font-size:12.8pt;margin:8pt 0 4pt;color:#334155;line-height:1.32}
      table{width:100%;border-collapse:collapse;table-layout:fixed;margin:10pt 0;font-size:10.6pt} th{background:${isMonochromeMode ? '#000000' : '#2563eb'};color:#ffffff;padding:7px 8px;border:1px solid ${borderColor};text-align:left;font-size:10.8pt;line-height:1.3} td{border:1px solid ${borderColor};padding:6px 8px;word-break:break-word;line-height:1.34;vertical-align:top} tr:nth-child(even){background:${isMonochromeMode ? 'transparent' : '#f8fafc'}}
      /* FIX: styles.css's ".doc-page-canvas svg { max-width:100%; height:auto; }"
         has no equivalent here. AI-drawn figures/diagrams (illustration-library.js,
         diagram-library.js) are raw <svg viewBox="0 0 W H"> with no width/height
         attribute, so without this rule the svg has no size constraint tying it to
         its container -- the .figure-pro.figure-compact wrapper above can cap the
         FIGURE at 380px, but the svg inside it still needs its own max-width:100%
         to actually shrink to fit, which is why it was rendering oversized even
         with PDF_FIGURE_LAYOUT_CSS in place. */
      svg{max-width:100%;height:auto} img{max-width:100%;height:auto;object-fit:contain}
      pre,code{max-width:100%;overflow-wrap:anywhere;white-space:pre-wrap}
      ` : ''}
      ${isMonochromeMode ? `
      /* PHOTOCOPY-STANDARD callouts. No box, no left rule — just plain
         body text. The bold label already written inside each one
         ("Definition:", "Example:", ...) is what tells them apart. */
      .block-example,.block-definition,.block-warning,.block-important,.block-note{background:transparent;border:none;padding:0;margin:10px 0;border-radius:0}
      .block-accent{background:transparent !important;border:none !important;border-left:3.5pt solid #000 !important;padding:8px 14px;margin:10px 0}.block-solution{background:transparent;border:none;border-radius:0;padding:0;margin:14px 0}
      ` : ''}
      .photocopy-mode .quiz-answer-key { background:#fff !important; border-color:#000 !important; }
      ${isMonochromeMode ? `
      /* Diagram handling for monochrome PDF preview/export — mirrors the
         live-editor rules. The simple concept-map system (.fc-wrapper) always
         pairs a light box with dark text, so it is safe to force pure
         black/white. The freeform "figure-pro" system is AI-authored SVG that
         may use a dark box with light text intentionally; converting it with
         a grayscale filter (instead of forcing black text on an unrelated
         dark fill) keeps it readable instead of looking like a solid block. */
      .fc-wrapper svg text, .fc-wrapper svg .fc-node-text, .fc-wrapper svg .fc-node-note { fill:#000 !important; color:#000 !important; }
      svg .fc-node-rect, svg .fc-line { stroke:#000 !important; }
      svg .fc-node-rect { fill:#fff !important; }
      svg .fc-label-pill { fill:#fff !important; stroke:#000 !important; }
      @media screen { .figure-frame svg, .figure-pro svg { filter: grayscale(1); } }
      @media print { .figure-frame svg, .figure-pro svg { filter: none !important; } }
      ` : ''}
      ${isMonochromeMode ? `.katex-eq .katex { color:${textColor} !important; }` : ''}
      @media print { .pdf-page-wrap{content-visibility:visible !important;contain:none !important;contain-intrinsic-size:auto !important;} .pdf-page,.pdf-page *{filter:none !important;backdrop-filter:none !important;mix-blend-mode:normal !important;text-shadow:none !important;} .katex-eq,.katex-eq *{opacity:1 !important;} html, body { height:auto !important; overflow:visible !important; -webkit-overflow-scrolling:auto !important; } body{padding:0 !important;background:${pageBg} !important; display:block !important;} .pdf-page-wrap{width:209.5mm !important;height:296.5mm !important;background:${pageBg} !important;margin:0 !important;overflow:hidden !important;page-break-before:always !important; break-before:page !important; page-break-after:avoid !important; break-after:avoid !important; page-break-inside:avoid !important; break-inside:avoid !important;} .pdf-page-wrap:first-of-type{page-break-before:auto !important; break-before:auto !important;} .pdf-page{width:209.5mm !important;height:296.5mm !important;transform:none !important;box-shadow:none !important; border:none !important; border-radius:0 !important; page-break-inside:avoid !important; break-inside:avoid !important;} }
      @media screen and (max-width:850px) { body{padding:8px 0 !important; align-items:center;} .pdf-page-wrap{margin:0 auto 12px; overflow:hidden;} .pdf-page{transform-origin:top left;} }
      ${typeof getPaginateCompactCSS === 'function' ? getPaginateCompactCSS('.pdf-page') : ''}
      ${PDF_SPLIT_CONTINUATION_CSS}
      ${PDF_EDITOR_PARITY_CSS}
      ${_pdfSharedPageCSS({ mono: isMonochromeMode, dark: !!isDark, footerColor })}
    </style>
  </head><body${_pdfBodyClasses(pageClasses) ? ` class="${_pdfBodyClasses(pageClasses)}"` : ''}><div id="document-view-container" style="display:contents">${pagesHTML}</div>
  <script>
    ${opts && opts.enforceMargins ? _pdfEnforceMarginScript() : ''}
    function fitPagesToScreen(){
      var vw = document.documentElement.clientWidth || window.innerWidth || 360;
      var pageWidth = ${PDF_LAYOUT.width};
      var pageHeight = ${PDF_LAYOUT.height};
      if (vw <= 850) {
        var available = Math.max(1, vw - 4);
        var scale = Math.min(1, Math.max(0.48, available / pageWidth));
        var scaledW = pageWidth * scale;
        var scaledH = pageHeight * scale;
        document.body.style.padding = '4px 0';
        document.body.style.alignItems = 'center';
        document.querySelectorAll('.pdf-page-wrap').forEach(function(wrap){
          var page = wrap.querySelector('.pdf-page');
          if (!page) return;
          page.style.width = pageWidth + 'px';
          page.style.height = pageHeight + 'px';
          page.style.transformOrigin = 'top left';
          page.style.transform = 'scale(' + scale + ')';
          wrap.style.overflow = 'hidden';
          wrap.style.width = scaledW + 'px';
          wrap.style.height = scaledH + 'px';
          wrap.style.margin = '0 auto 8px';
          wrap.style.transform = '';
          wrap.style.transformOrigin = '';
        });
      } else {
        document.body.style.padding = '';
        document.querySelectorAll('.pdf-page-wrap').forEach(function(wrap){
          var page = wrap.querySelector('.pdf-page');
          if (!page) return;
          page.style.transform = '';
          page.style.transformOrigin = '';
          wrap.style.width = pageWidth + 'px';
          wrap.style.height = pageHeight + 'px';
          wrap.style.margin = '0 auto 20px';
          wrap.style.overflow = 'hidden';
        });
      }
    }
    function fixInlineEquations(){
      try {
        var eqs = document.querySelectorAll('.pdf-page .katex-eq');
        for (var i = 0; i < eqs.length; i++) {
          var eq = eqs[i];
          if (eq.querySelector('.katex-display') || eq.closest('.katex-display')) continue;
          if (eq.parentElement && eq.parentElement.closest('.katex-eq')) continue;
          var host = eq, found = false, chain = [];
          for (var k = 0; k < 5; k++) {
            var par = host.parentElement;
            if (!par) break;
            var sib = par.childNodes;
            for (var j = 0; j < sib.length; j++) {
              var c = sib[j];
              if (c === host) continue;
              if (c.nodeType === 3 && (c.nodeValue || '').replace(/\s+/g, '')) { found = true; break; }
              if (c.nodeType === 1 && !/^(BR|SCRIPT|STYLE)$/i.test(c.tagName)) {
                var d = getComputedStyle(c).display;
                var isEq = c.classList && c.classList.contains('katex-eq') && !c.querySelector('.katex-display');
                if (((d === 'inline' || d === 'inline-block') || isEq) && (c.textContent || '').replace(/\s+/g, '')) { found = true; break; }
              }
            }
            if (found) break;
            if (!/^(SPAN|A|B|I|EM|STRONG|U|FONT|SMALL|MARK)$/i.test(par.tagName) || par.classList.contains('pdf-page')) break;
            chain.push(par); host = par;
          }
          if (!found) continue;
          [eq].concat(chain).forEach(function(el, idx){
            var dsp = getComputedStyle(el).display;
            if (dsp !== 'inline-block' && dsp !== 'inline') el.style.setProperty('display', idx === 0 ? 'inline-block' : 'inline', 'important');
            el.style.setProperty('width', 'auto', 'important');
            el.style.setProperty('float', 'none', 'important');
            el.style.setProperty('margin-left', '0', 'important');
            el.style.setProperty('margin-right', '0', 'important');
            el.style.setProperty('vertical-align', 'baseline', 'important');
            if (idx === 0) el.style.setProperty('max-width', '100%', 'important');
          });
        }
      } catch (e) {}
    }
    try { fixInlineEquations(); } catch (e) {}
    function shrinkKatexToFit(){
      document.querySelectorAll('.katex-display').forEach(function(d){
        d.style.overflow = 'visible';
        var w = d.closest('.katex-eq') || d.parentElement;
        if (w) { w.style.overflow = 'visible'; w.style.background = 'transparent'; w.style.border = 'none'; w.style.boxShadow = 'none'; }
        var a = (w && w.clientWidth) || d.clientWidth;
        var c = d.scrollWidth;
        if (a > 0 && c > a + 1) {
          var r = Math.max(0.15, Math.min(a / c, 1));   // very wide math may scale below 0.4 rather than overflow
          var b = parseFloat(getComputedStyle(d).fontSize) || 16;
          d.style.fontSize = (b * r) + 'px';
        }
      });
    }
    var readySent = false;
    function allImagesLoaded(){
      var imgs = document.querySelectorAll('img');
      for (var i = 0; i < imgs.length; i++) {
        if (!imgs[i].complete) return false;   // complete+naturalWidth 0 = broken: settled, do not wait forever
      }
      return true;
    }
    function waitForImagesThenReady(){
      if (allImagesLoaded()) { notifyPrintReady(); return; }
      var imgs = document.querySelectorAll('img');
      var remaining = 0;
      var settle = function(){ remaining--; if (remaining <= 0) notifyPrintReady(); };
      Array.prototype.forEach.call(imgs, function(img){
        if (img.complete && img.naturalWidth > 0) return;
        remaining++;
        img.addEventListener('load', settle, { once: true });
        img.addEventListener('error', settle, { once: true });
      });
      if (remaining === 0) { notifyPrintReady(); return; }
      setTimeout(notifyPrintReady, 8000);
    }
    var __fontsPrimed = null;
    function primeFontsForPrint(){
      if (__fontsPrimed) return __fontsPrimed;
      if (!(document.fonts && document.fonts.load)) { __fontsPrimed = Promise.resolve(); return __fontsPrimed; }
      var specs = [
        ['16px KaTeX_Main','x'], ['bold 16px KaTeX_Main','x'], ['italic 16px KaTeX_Main','x'],
        ['italic 16px KaTeX_Math','x'], ['16px KaTeX_AMS','x'],
        ['16px KaTeX_Size1','x'], ['16px KaTeX_Size2','x'], ['16px KaTeX_Size3','x'], ['16px KaTeX_Size4','x'],
        ['16px Kalpurush','\u0985\u0995']
      ];
      var loads = specs.map(function(sp){ try { return document.fonts.load(sp[0], sp[1]).catch(function(){}); } catch(e){ return Promise.resolve(); } });
      var settled = Promise.all(loads)
        .then(function(){ return new Promise(function(r){ setTimeout(r, 80); }); })   // let layout request any remaining faces
        .then(function(){ return document.fonts.ready; });
      __fontsPrimed = Promise.race([settled, new Promise(function(r){ setTimeout(r, 8000); })]);
      return __fontsPrimed;
    }
    function notifyPrintReady(){
      if (readySent) return;
      readySent = true;
      // Wait for KaTeX/Kalpurush faces BEFORE measuring (shrinkKatexToFit) and BEFORE the parent prints.
      primeFontsForPrint().then(function(){
        fixInlineEquations();
        shrinkKatexToFit();
        if (typeof enforcePageMargins === 'function') { try { enforcePageMargins(); } catch(e) {} }
        fitPagesToScreen();
        try { parent.postMessage('pdf-iframe-ready', '*'); } catch(e) {}
      });
    }
    fitPagesToScreen();
    window.addEventListener('resize', function(){ requestAnimationFrame(fitPagesToScreen); });
    document.addEventListener('DOMContentLoaded', fitPagesToScreen);
    window.addEventListener('load', function(){
      fitPagesToScreen();
      setTimeout(fitPagesToScreen, 150);
      setTimeout(fitPagesToScreen, 500);
    });
    if (typeof ResizeObserver === 'function') {
      var __lastW = 0;
      var ro = new ResizeObserver(function(entries){
        var w = Math.round((entries[0] && entries[0].contentRect && entries[0].contentRect.width) || 0);
        if (w > 0 && w !== __lastW) { __lastW = w; fitPagesToScreen(); }
      });
      ro.observe(document.documentElement);
    }
    window.addEventListener('orientationchange', function(){ setTimeout(fitPagesToScreen, 200); });
    function resetInlineStylesForPrint(){
      document.querySelectorAll('.pdf-page-wrap').forEach(function(wrap){
        wrap.style.width = ''; wrap.style.height = ''; wrap.style.margin = ''; wrap.style.transform = ''; wrap.style.transformOrigin = '';
        var page = wrap.querySelector('.pdf-page');
        if (page) { page.style.transform = ''; page.style.transformOrigin = ''; page.style.width = ''; page.style.height = ''; }
      });
    }
    window.addEventListener('beforeprint', resetInlineStylesForPrint);
    window.addEventListener('afterprint', function(){ setTimeout(fitPagesToScreen, 50); });
    if (window.matchMedia) {
      var printMql = window.matchMedia('print');
      var onPrintChange = function(mql){ if (mql.matches) resetInlineStylesForPrint(); else setTimeout(fitPagesToScreen, 50); };
      if (printMql.addEventListener) printMql.addEventListener('change', onPrintChange);
      else if (printMql.addListener) printMql.addListener(onPrintChange);
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(waitForImagesThenReady).catch(waitForImagesThenReady);
    } else {
      window.addEventListener('load', waitForImagesThenReady, { once: true });
    }
    waitForImagesThenReady();
  <\/script></body></html>`;
}

// ===== COMPUTE TRUE PDF PAGES =====
// getAllCanvasHTML() joins the editor pages but drops the manual page breaks (the editor keeps a break as data-hard-break on the page that
// follows it; only getCanvasSnapshotHTML() writes them out). Without them the export pulled content up across a break the editor shows.
// The same page HTML is rebuilt here with a break in front of every page that started after one. If the rebuilt text is not exactly
// what getAllCanvasHTML() returned (pagination in flight, stale cache) nothing is changed.
function _pdfHTMLWithManualBreaks(base) {
  try {
    const pages = Array.from(document.querySelectorAll('#document-view-container .doc-page-canvas'));
    if (!base || !pages.some((p) => p.dataset && p.dataset.hardBreak)) return base;
    const parts = [], hard = [];
    for (const page of pages) {
      if (typeof pageHasContent === 'function' && !pageHasContent(page)) continue;
      const clone = page.cloneNode(true);
      clone.querySelectorAll('.page-footer-number').forEach((f) => f.remove());
      if (typeof stripEmojiFromNode === 'function') stripEmojiFromNode(clone);
      parts.push(clone.innerHTML);
      hard.push(!!(page.dataset && page.dataset.hardBreak));
    }
    if (parts.join('') !== base) return base;
    return parts.map((h, i) => (hard[i] && i > 0 ? '<div class="manual-page-break"></div>' : '') + h).join('');
  } catch (e) { return base; }
}

async function computeTruePDFPages(htmlOverride) {
  // Snapshot HTML preserves manual breaks, blank spacer pages and covers.
  const rawHtml = htmlOverride !== undefined ? htmlOverride : _exportSourceHTML();

  const offscreen = document.createElement('div');
  offscreen.style.cssText = `position:fixed;left:-10000px;top:0;width:${PDF_LAYOUT.width}px;pointer-events:none;visibility:hidden;z-index:-1;`;
  document.body.appendChild(offscreen);

  const tempSource = document.createElement('div');
  tempSource.innerHTML = typeof processMathEquationsToHTML === 'function' ? processMathEquationsToHTML(typeof sanitizeHTML === 'function' ? sanitizeHTML(rawHtml) : rawHtml) : rawHtml;
  if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(tempSource);
  if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(tempSource);
  
  const topLevelNodes = typeof flattenContentTopLevelNodes === 'function' ? flattenContentTopLevelNodes(tempSource) : Array.from(tempSource.childNodes);

  const pageEls = [];
  const createPage = () => {
    const page = typeof createPDFMeasurePage === 'function' ? createPDFMeasurePage(offscreen) : null;
    if (page) {
      if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
      if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(page);
      pageEls.push(page);
    }
    return page;
  };

  let currentPage = createPage();
  for (let i = 0; i < topLevelNodes.length; i++) {
    if (typeof appendNodeWithPagination === 'function') {
      currentPage = await appendNodeWithPagination(topLevelNodes[i], currentPage, createPage);
    }
    if (i % (typeof isMobilePreviewMode === 'function' && isMobilePreviewMode() ? 2 : 6) === 5) await new Promise(r => setTimeout(r, 0));
  }

  try { _keepHeadingsWithNext(pageEls); } catch (e) { console.warn('keep-with-next pass failed:', e); }

  // Pages that start after a MANUAL page break: flag their first block, so the print layout (fast export) re-flows the
  // document without ever pulling content across that break. The flag lives on a real block, the page chunk stays unchanged.
  pageEls.forEach((el) => {
    try {
      if (el.hasAttribute && el.hasAttribute('data-pdf-hard-page')) {
        const first = _pdfWrapperOf(el).firstElementChild;
        if (first) first.setAttribute('data-pdf-hard-break', '1');
      }
    } catch (_) { /* cosmetic flag only */ }
  });

  // Re-flow the measured pages (fill every page, cut paragraphs / lists / tables / boxes instead of moving them whole). Both export modes
  // start from these pages, so this is what removes the blank space at the bottom of a page.
  try { _pdfReflowMeasuredPages(pageEls, createPage); } catch (e) { console.warn('[PDF] measured-page reflow skipped:', e); }

  for (const page of pageEls) {
    _pdfFitWideInlineMath(page);
    if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(page);
    if (typeof waitForPDFLayoutStable === 'function') await waitForPDFLayoutStable(page);
    if (typeof shrinkPageToFit === 'function') {
      shrinkPageToFit(page);
    }
  }

  const pages = pageEls.map(el => ({
    el,
    html: _exportPageHTMLWithoutFitWrapper(el),
    overflow: typeof pageFits === 'function' ? !pageFits(el) : false,
    brokenEquations: typeof findBrokenEquations === 'function' ? findBrokenEquations(el) : [],
    brokenDiagrams: typeof findBrokenDiagrams === 'function' ? findBrokenDiagrams(el) : []
  })).filter(p => {
    const clone = p.el.cloneNode(true);
    const footer = clone.querySelector('.page-footer-number');
    if (footer) footer.remove();
    const text = ((clone.innerText || clone.textContent || '')).replace(/\s+/g, ' ').trim();
    const hasVisual = !!clone.querySelector('img, svg, table, .katex-eq, .fc-wrapper, .figure-pro, .block-solution');
    let hasCanvasInk = false;
    const canvases = clone.querySelectorAll('canvas');
    for (const canvas of canvases) {
      if (_canvasHasVisibleInk(canvas)) { hasCanvasInk = true; break; }
    }
    const hasContent = text.length > 0 || hasVisual || hasCanvasInk ||
      (typeof pageIsExportable === 'function' && pageIsExportable(p.el));
    return hasContent;
  });

  return { offscreen, pages };
}

// A heading must never be the last thing on a page (its content would start on the next one).
function _pdfWrapperOf(page) { return (page && page.querySelector && page.querySelector('.pdf-fit-wrapper')) || page; }
function _keepHeadingsWithNext(pageEls) {
  const isHeading = (el) => !!el && el.nodeType === 1 && /^H[1-6]$/.test(el.tagName);
  for (let i = 0; i < pageEls.length - 1; i++) {
    if (pageEls[i + 1].hasAttribute && pageEls[i + 1].hasAttribute('data-pdf-hard-page')) continue;   // a manual page break stays where the author put it
    const cur = _pdfWrapperOf(pageEls[i]), nxt = _pdfWrapperOf(pageEls[i + 1]);
    const isEmptyBlock = (el) => !!el && el.nodeType === 1 && !(el.textContent || '').trim() && !el.querySelector('img, svg, canvas, table, hr, .katex-eq');
    while (cur.lastElementChild && cur.children.length > 1 && isEmptyBlock(cur.lastElementChild)) cur.removeChild(cur.lastElementChild);
    const moved = [];
    while (cur.lastElementChild && isHeading(cur.lastElementChild) && cur.children.length > 1) {
      moved.unshift(cur.lastElementChild);
      cur.removeChild(cur.lastElementChild);
    }
    if (!moved.length) continue;
    const ref = nxt.firstChild;
    moved.forEach((h) => nxt.insertBefore(h, ref));
    if (!pageFits(pageEls[i + 1])) {            // the next page has no room: put them back
      moved.forEach((h) => h.remove());
      moved.forEach((h) => cur.appendChild(h));
    }
  }
}

function disposeTruePDFPages(result) {
  if (result && result.offscreen && result.offscreen.parentNode) {
    result.offscreen.parentNode.removeChild(result.offscreen);
  }
}

async function computeTruePDFPageChunks(options = {}) {
  const signature = options.signature || (typeof hashPDFPreviewSignature === 'function' ? hashPDFPreviewSignature() : '');
  if (options.allowCache !== false && _pdfLayoutCache.signature === signature && _pdfLayoutCache.chunks) {
    return _pdfLayoutCache.chunks;
  }
  const result = await computeTruePDFPages();
  try {
    if (typeof applyLocalMarginSafetyFixes === 'function') applyLocalMarginSafetyFixes(result);
    const chunks = result.pages.map(p => p.html);
    if (options.allowCache !== false) _pdfLayoutCache = { signature, chunks };
    return chunks;
  } finally {
    disposeTruePDFPages(result);
  }
}

// ===== WORD-LIKE PAGE FLOW: constants + continuation styles =====
// Safety band kept clear above the bottom margin. Layout can still grow a little AFTER a page is measured
// (Bengali shaping, equation sprites, font swaps), and that growth used to push the last lines into the
// bottom margin / page number. Raise it if text still gets too close to the footer, lower it to pack more in.
const PDF_BOTTOM_SAFETY = PAGE_FIT_SPEC.bottomSafety;

// A block (callout panel / equation panel / table) that is cut by a page break must look like ONE block:
// the open edge is flat, has no margin and no border, so the two halves join the way a Word table does.
// Rules the EDITOR injects into its own document (document-editor.js: injectEquationStyles / injectTightPageStyles). The pages are measured
// inside the app document (where these rules exist) but printed in a separate document (where they did not), so every display equation
// came out ~20px taller in the print (katex.css gives .katex-display a 1em margin, the editor sets it to 0) and split paragraphs / list
// items got a margin or a bullet at the cut. Keep this block identical to those editor rules.
const PDF_EDITOR_PARITY_CSS = `
.eq-line{display:block;text-align:center;text-indent:0;margin:6px 0;max-width:100%;}
.eq-line .katex-display{margin:0 !important;text-align:center;}
li.split-tail{list-style:none;counter-increment:list-item 0;}
.doc-page-canvas > img, .doc-page-canvas > svg, .doc-page-canvas > canvas, .pdf-page > img, .pdf-page > svg, .pdf-page > canvas { max-height:991px; max-width:100%; width:auto; height:auto; object-fit:contain; }
.split-head{margin-bottom:0 !important;}
.split-tail{margin-top:0 !important;text-indent:0 !important;}
`;
const PDF_SPLIT_CONTINUATION_CSS = `
.pdf-split-next{margin-bottom:0 !important;border-bottom-left-radius:0 !important;border-bottom-right-radius:0 !important;border-bottom-width:0 !important;}
.pdf-split-prev{margin-top:0 !important;border-top-left-radius:0 !important;border-top-right-radius:0 !important;border-top-width:0 !important;}
.pdf-table-cont-next{margin-bottom:0 !important;}
.pdf-table-cont-prev{margin-top:0 !important;}
`;
(function _pdfInstallSplitStyles() {
  try {
    if (typeof document === 'undefined' || document.getElementById('pdf-split-continuation-css')) return;
    const st = document.createElement('style');
    st.id = 'pdf-split-continuation-css';
    st.textContent = PDF_SPLIT_CONTINUATION_CSS;
    (document.head || document.documentElement).appendChild(st);
  } catch (_) { /* cosmetic */ }
})();

// ===== PAGE MEASUREMENT HELPERS =====
function createPDFMeasurePage(offscreen) {
  const page = document.createElement('div');
  page.className = 'doc-page-canvas pdf-export-measure-page';
  page.style.setProperty('width', PDF_LAYOUT.width + 'px', 'important');
  page.style.setProperty('height', PDF_LAYOUT.height + 'px', 'important');
  page.style.setProperty('max-height', PDF_LAYOUT.height + 'px', 'important');
  page.style.setProperty('padding', `${PDF_LAYOUT.padTop}px ${PDF_LAYOUT.padRight}px ${PDF_LAYOUT.padBottom}px ${PDF_LAYOUT.padLeft}px`, 'important');
  page.style.setProperty('box-sizing', 'border-box', 'important');
  page.style.setProperty('overflow', 'hidden', 'important');
  page.style.setProperty('margin', '0', 'important');
  page.style.setProperty('position', 'relative', 'important');
  const _fmt = _pdfActiveFormatClass();
  if (_fmt) page.classList.add(_fmt);                                   // theme decides the page background
  else page.style.setProperty('background', '#fff', 'important');
  const _txt = _pdfActiveTextFormatClass();
  if (_txt) page.classList.add(_txt);
  _pdfApplyLivePageState(page);

  const wrapper = document.createElement('div');
  wrapper.className = 'pdf-fit-wrapper';
  wrapper.style.setProperty('font-size', '100%', 'important');
  wrapper.style.setProperty('line-height', String(PDF_TYPE.lineHeight), 'important');   // 1.38, same as editor/print (was 1.6: measured taller than printed)
  // flow-root: the last block's bottom margin used to collapse OUT of the wrapper, so scrollHeight ignored it and
  // the page filled ~10-25px past the real bottom margin (text ended up almost touching the page number).
  wrapper.style.setProperty('display', 'flow-root', 'important');
  page.appendChild(wrapper);

  offscreen.appendChild(page);
  return page;
}

function pageFits(page) {
  if (!page) return false;
  const wrapper = page && page.querySelector ? page.querySelector('.pdf-fit-wrapper') : null;
  // Measure the page the way it will be drawn: an equation inside a sentence stays inline (otherwise every
  // equation would take a line of its own while measuring and the page break would land in the wrong place).
  try { if (typeof _pdfKeepInlineEquationsInline === 'function') _pdfKeepInlineEquationsInline(wrapper || page); } catch (_) { /* measuring must never fail */ }

  // IMPORTANT: the wrapper sits *inside* the page's own padding box, so its
  // scrollHeight is the content height only — it does NOT include the
  // page's top+bottom padding. Comparing that against the page's *full*
  // height (which already reserves ~120px for that padding) let content run
  // up to 120px taller than what actually fits inside the printable area.
  // The overflow then either got clipped by the page's overflow:hidden
  // (showing as missing text or a mostly-empty figure box) or spilled down
  // far enough to collide visually with the absolutely-positioned page
  // number footer. The fit check must use the available *content* height
  // (page height minus top/bottom padding), not the full page height.
  const pageHeight = wrapper
    ? (PAGE_FIT_SPEC.contentBottomLimit - PDF_LAYOUT.padTop)
    : PAGE_FIT_SPEC.contentBottomLimit;

  // Prefer the wrapper content height whenever the exporter has already
  // normalized the page into the PDF preview fit shell. That height is the
  // same measurement view that the HTML preview and image PDF reuse, while
  // page.scrollHeight can include the stale page frame's hidden padding and
  // artificially report an overflow for a page that is otherwise fit.
  let measuredHeight = wrapper
    ? Number(wrapper.scrollHeight || wrapper.offsetHeight || wrapper.clientHeight || 0)
    : (typeof _pageContentBottom === 'function' ? _pageContentBottom(page)
       : Number(page.scrollHeight || page.offsetHeight || page.clientHeight || 0));

  // Geometric double-check: where does the last block REALLY end (its bottom margin included)? scrollHeight can
  // under-report when a margin collapses through or a block is floated/positioned.
  if (wrapper && wrapper.lastElementChild) {
    try {
      const last = wrapper.lastElementChild;
      const wr = wrapper.getBoundingClientRect();
      const lr = last.getBoundingClientRect();
      if (lr.height || lr.width) {
        const mb = parseFloat(getComputedStyle(last).marginBottom) || 0;
        measuredHeight = Math.max(measuredHeight, Math.ceil(lr.bottom - wr.top + mb));
      }
    } catch (_) { /* fall back to scrollHeight */ }
  }

  return measuredHeight <= pageHeight + 1;
}

function _exportPageHTMLWithoutFitWrapper(pageEl) {
  if (!pageEl || typeof pageEl.querySelector !== 'function') return '';
  const wrapper = pageEl.querySelector('.pdf-fit-wrapper');
  if (!wrapper) return pageEl.innerHTML;
  // A shrunk page (font-size/zoom on the wrapper) must print shrunk too:
  // dropping the wrapper used to drop the shrink and re-overflow the page.
  const fs = wrapper.style.fontSize, lh = wrapper.style.lineHeight, zm = wrapper.style.zoom;
  const shrunk = (fs && fs !== '100%') || (zm && zm !== '1');
  if (!shrunk) return wrapper.innerHTML;
  const style = [fs ? `font-size:${fs}` : '', lh ? `line-height:${lh}` : '', zm ? `zoom:${zm}` : ''].join(';');
  return `<div class="pdf-fit-wrapper" style="${style.replace(/"/g, '')}">${wrapper.innerHTML}</div>`;
}

// ===== MARGIN SAFETY FIXES =====
// Overflow is fixed by re-running the SHARED reflow engine (paragraphs/lists/
// tables/boxes are cut at the margin), never by spilling whole trailing
// blocks onto a continuation page. A single block taller than a page is
// capped/scaled so it is never clipped.
function _pdfRebuildResultPages(result, pageEls) {
  result.pages = pageEls.map((el) => ({
    el,
    html: _exportPageHTMLWithoutFitWrapper(el),
    overflow: !pageFits(el),
    brokenEquations: typeof findBrokenEquations === 'function' ? findBrokenEquations(el) : [],
    brokenDiagrams: typeof findBrokenDiagrams === 'function' ? findBrokenDiagrams(el) : []
  })).filter((pg) => typeof pageIsExportable !== 'function' || pageIsExportable(pg.el) ||
    (pg.html && pg.html.replace(/<[^>]+>/g, '').trim()));
}
function _pdfMakeMeasurePageFactory(result, pageEls) {
  return () => {
    const page = createPDFMeasurePage(result.offscreen);
    if (page) pageEls.push(page);
    return page;
  };
}
function applyLocalMarginSafetyFixes(result) {
  if (!result || !result.pages || !result.pages.length) return;
  result.pages.forEach((pg) => {
    if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(pg.el);
  });
  if (result.pages.some((pg) => !pageFits(pg.el))) {
    const pageEls = result.pages.map((pg) => pg.el);
    _pdfReflowMeasuredPages(pageEls, _pdfMakeMeasurePageFactory(result, pageEls));
    _pdfRebuildResultPages(result, pageEls);
  }
  // Single tall block left on a page: cap/scale it, never clip it.
  result.pages.forEach((pg) => {
    if (pageFits(pg.el)) { pg.html = _exportPageHTMLWithoutFitWrapper(pg.el); pg.overflow = false; return; }
    _fitOversizedVisualsToPage(pg.el);
    if (!pageFits(pg.el)) shrinkPageToFit(pg.el);
    if (!pageFits(pg.el)) _pdfScaleTallBlockToFit(pg.el);
    pg.html = _exportPageHTMLWithoutFitWrapper(pg.el);
    pg.overflow = !pageFits(pg.el);
  });
}
// Last resort for one block taller than a whole page: zoom it down to the
// shared content limit (below any usual floor if that is what it takes).
function _pdfScaleTallBlockToFit(pageEl) {
  try {
    const wrapper = _pdfWrapperOf(pageEl);
    const blocks = Array.from(wrapper.children).filter((c) => !c.classList.contains('page-footer-number'));
    if (blocks.length !== 1) return false;
    const block = blocks[0];
    const bottom = typeof _pageContentBottom === 'function' ? _pageContentBottom(pageEl) : 0;
    const limit = PAGE_FIT_SPEC.contentBottomLimit;
    if (!(bottom > limit)) return false;
    const avail = Math.max(60, limit - PDF_LAYOUT.padTop);
    const cur = parseFloat(block.style.zoom) || 1;
    block.style.zoom = String(Math.max(0.1, Math.min(cur, cur * avail / Math.max(1, bottom - PDF_LAYOUT.padTop))));
    return pageFits(pageEl);
  } catch (_) { return false; }
}

// ===== SWITCH PREVIEW TAB =====
function switchPreviewTab(tabName) {
  // There is no A4 "document editor" view for a slide-deck tab — its own
  // editor IS the Slides view. Every "Editor" entry point (desktop tab
  // button, mobile nav button, setMobileView) used to hard-request
  // 'editor' unconditionally, which — while a slide deck was the active
  // tab's content — hid the slide editor and showed the (empty/wrong) A4
  // document view instead. Centralizing the redirect here means every
  // caller of switchPreviewTab('editor') is fixed at once: whenever the
  // active tab currently holds a real slide deck, an 'editor' request is
  // treated as a 'slides' request instead.
  if (tabName === 'editor' && window.APP_STATE && window.APP_STATE.slideDeck &&
      Array.isArray(window.APP_STATE.slideDeck.slides) && window.APP_STATE.slideDeck.slides.length &&
      !(typeof _isBlankSlideDeck === 'function' && _isBlankSlideDeck(window.APP_STATE.slideDeck))) {
    tabName = 'slides';
  }

  const docView = document.getElementById('document-view-container');
  const pdfView = document.getElementById('pdf-view-container');
  const slideView = document.getElementById('slide-view-container');
  const main = document.getElementById('main-container');
  const toolbar = document.getElementById('editor-toolbar');
  const btnChat = document.getElementById('tab-chat-btn-desktop');
  const btnEditor = document.getElementById('tab-editor-btn');
  const btnPdf = document.getElementById('tab-pdf-btn');
  const btnEditorDesktop = document.getElementById('tab-editor-btn-desktop');
  const btnPdfDesktop = document.getElementById('tab-pdf-btn-desktop');
  const btnViewSlides = document.getElementById('view-slides-btn');

  if (btnChat) btnChat.classList.toggle('active', tabName === 'chat');
  if (btnEditor) btnEditor.classList.toggle('active', tabName === 'editor');
  if (btnPdf) btnPdf.classList.toggle('active', tabName === 'pdf');
  if (btnEditorDesktop) btnEditorDesktop.classList.toggle('active', tabName === 'editor');
  if (btnPdfDesktop) btnPdfDesktop.classList.toggle('active', tabName === 'pdf');
  if (btnViewSlides) btnViewSlides.classList.toggle('active', tabName === 'slides');

  const setDisplay = (el, display) => {
    if (el) el.style.setProperty('display', display, 'important');
  };

  if (main) {
    main.classList.remove('mobile-view-chat', 'mobile-view-editor', 'mobile-view-pdf', 'mobile-view-slides', 'desktop-view-chat', 'desktop-view-editor', 'desktop-view-pdf', 'desktop-view-slides');
    if (typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout()) {
      main.classList.add('mobile-view-' + tabName);
      document.querySelectorAll('.mobile-nav-btn').forEach(btn => btn.classList.remove('active'));
      const mobBtn = document.getElementById('mob-btn-' + (tabName === 'slides' ? 'editor' : tabName));
      if (mobBtn) mobBtn.classList.add('active');
    } else {
      main.classList.add('desktop-view-' + tabName);
    }
  }

  if (tabName === 'chat') {
    if (typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout()) {
      setDisplay(docView, 'none');
      setDisplay(toolbar, 'none');
      setDisplay(pdfView, 'none');
      setDisplay(slideView, 'none');
      return;
    }

    setDisplay(docView, 'flex');
    setDisplay(toolbar, 'flex');
    setDisplay(pdfView, 'none');
    setDisplay(slideView, 'none');
    return;
  }

  if (tabName === 'editor') {
    setDisplay(docView, 'flex');
    setDisplay(toolbar, 'flex');
    setDisplay(pdfView, 'none');
    setDisplay(slideView, 'none');
    const strayHost = document.getElementById('image-pdf-render-host');
    if (strayHost && strayHost.parentNode) strayHost.parentNode.removeChild(strayHost);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen();
        setTimeout(() => { if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen(); }, 150);
        setTimeout(() => { if (typeof fitEditorPagesToScreen === 'function') fitEditorPagesToScreen(); }, 400);
      });
    }
    return;
  }

  if (tabName === 'slides') {
    setDisplay(docView, 'none');
    setDisplay(toolbar, 'none');
    setDisplay(pdfView, 'none');
    setDisplay(slideView, 'flex');
    if (typeof renderSlideDeckPreview === 'function') renderSlideDeckPreview(typeof APP_STATE !== 'undefined' ? APP_STATE.slideDeck : null);
    return;
  }

  {
    setDisplay(docView, 'none');
    setDisplay(toolbar, 'none');
    setDisplay(slideView, 'none');
    setDisplay(pdfView, 'flex');
    if (pdfView) {
      pdfView.style.flexDirection = 'column';
      pdfView.style.height = '100%';
      pdfView.style.overflowY = 'auto';
      pdfView.style.overflowX = 'hidden';
      pdfView.style.webkitOverflowScrolling = 'touch';
      const iframe = document.getElementById('pdf-iframe');
      if (iframe) {
        iframe.style.height = '100%';
        iframe.style.width = '100%';
        iframe.style.border = 'none';
        iframe.style.display = 'block';
        iframe.style.flex = '1 1 auto';
      }
    }
    const iframeForCheck = document.getElementById('pdf-iframe');
    const willReuseCache = iframeForCheck && (iframeForCheck.src || iframeForCheck.srcdoc) &&
      typeof hashPDFPreviewSignature === 'function' &&
      hashPDFPreviewSignature() === _pdfLastRenderedSignature &&
      ((document.body.classList.contains('dark') ? 'dark' : 'light') + '-' + (document.body.classList.contains('photocopy-mode') ? 'mono' : 'color')) === _pdfLastRenderedMode;
    const loadingEl = document.getElementById('pdf-preview-loading');
    if (loadingEl && !willReuseCache) {
      loadingEl.style.display = 'flex';
      loadingEl.classList.add('active');
      const statusEl = document.getElementById('pdf-preview-loading-status');
      if (statusEl) statusEl.textContent = '📄 PDF preview লোড হচ্ছে...';
    }
    if (typeof generateLivePDFIframePreview === 'function') generateLivePDFIframePreview();
    _refitPDFIframeSoon();
    setTimeout(_refitPDFIframeSoon, 300);
    setTimeout(_refitPDFIframeSoon, 700);
  }
}

function _refitPDFIframeSoon() {
  const iframe = document.getElementById('pdf-iframe');
  if (!iframe) return;
  const isMobile = typeof isMobileDeviceLayout === 'function' && isMobileDeviceLayout();
  const tryRefit = () => {
    try {
      if (iframe.contentWindow && typeof iframe.contentWindow.fitPagesToScreen === 'function') {
        iframe.contentWindow.fitPagesToScreen();
      }
    } catch (_) { /* cross-origin or not ready yet — ignore */ }
  };
  // Fewer refits on mobile to improve performance
  const delays = isMobile ? [200, 600] : [120, 400, 900];
  delays.forEach(delay => setTimeout(tryRefit, delay));
}
if (!window.__pdfPanelResizeBound && typeof ResizeObserver === 'function') {
  window.__pdfPanelResizeBound = true;
  document.addEventListener('DOMContentLoaded', () => {
    const pdfView = document.getElementById('pdf-view-container');
    if (!pdfView) return;
    let lastW = 0;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round((entries[0] && entries[0].contentRect && entries[0].contentRect.width) || 0);
      if (w > 0 && w !== lastW) {
        lastW = w;
        if (typeof _refitPDFIframeSoon === 'function') _refitPDFIframeSoon();
      }
    });
    ro.observe(pdfView);
  });
}

// ===== WAIT FOR LAYOUT STABLE =====
async function waitForPDFLayoutStable(container) {
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  } catch (_) {}
  if (typeof waitForImagesToLoad === 'function') await waitForImagesToLoad(container);
  if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(container);
  await (typeof nextFrame === 'function' ? nextFrame() : Promise.resolve());
}

function nextFrame() {
  return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

function waitForImagesToLoad(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return Promise.resolve();
  const imgs = Array.from(container.querySelectorAll('img'));
  return Promise.all(imgs.map(img => {
    if (img.complete) return Promise.resolve();   // loaded or broken: settled either way
    return new Promise(resolve => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 8000);
    });
  }));
}

// ===== AUTO-FIT PAGE WITHIN MARGINS =====
function autoFitPageWithinMargins(pageEl, createContinuationPage, steps) {
  if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(pageEl);
  if (pageFits(pageEl)) return { fixed: true, extraPages: [] };
  if (typeof shrinkPageToFit === 'function' && shrinkPageToFit(pageEl, steps)) return { fixed: true, extraPages: [] };
  // Move whole trailing blocks (in order) to a continuation page. The old code went straight to
  // splitOversizedTableToFit, which pulled the LAST TABLE ROW onto a new page placed right after this one while the
  // paragraphs that followed the table stayed behind: wrong order, a duplicated header row and a nearly empty page.
  const spilled = _spillTrailingBlocks(pageEl, createContinuationPage);
  if (spilled.length) { if (typeof shrinkPageToFit === 'function') shrinkPageToFit(pageEl, steps); return { fixed: pageFits(pageEl), extraPages: spilled }; }
  const extraPages = typeof splitOversizedTableToFit === 'function' ? splitOversizedTableToFit(pageEl, createContinuationPage) : [];
  if (typeof shrinkPageToFit === 'function') shrinkPageToFit(pageEl, steps);
  return { fixed: pageFits(pageEl), extraPages };
}

function _spillTrailingBlocks(pageEl, createContinuationPage) {
  if (!createContinuationPage) return [];
  const wrapper = _pdfWrapperOf(pageEl);
  if (!wrapper || wrapper.children.length <= 1) return [];
  const queued = [];
  let guard = 0;
  while (!pageFits(pageEl) && wrapper.children.length > 1 && guard++ < 300) {
    const last = wrapper.lastElementChild;
    queued.unshift(last);
    wrapper.removeChild(last);
  }
  while (wrapper.lastElementChild && /^H[1-6]$/.test(wrapper.lastElementChild.tagName) && wrapper.children.length > 1) {
    const h = wrapper.lastElementChild;           // never leave a heading stranded at the bottom
    queued.unshift(h);
    wrapper.removeChild(h);
  }
  if (!queued.length) return [];
  const cont = createContinuationPage();
  if (!cont) { queued.forEach((q) => wrapper.appendChild(q)); return []; }
  const cw = ensurePageFitWrapper(cont);
  queued.forEach((q) => cw.appendChild(q));
  return [cont];
}

function shrinkPageToFit(pageEl, steps) {
  const wrapper = ensurePageFitWrapper(pageEl);
  let shrinkSteps = steps || [1, 11 / 12];
  // Export to PDF (slow): the bottom margin is fixed. Text is NOT squeezed smaller to stay on the page: whatever would
  // run below the margin moves to the next page. A page holding one single block (nothing to move) may still shrink.
  if (wrapper.children.length > 1) shrinkSteps = [1];   // strict bottom on every path: overflow reflows, text is not squeezed
  for (const scale of shrinkSteps) {
    wrapper.style.fontSize = (scale * 100) + '%';
    wrapper.style.lineHeight = String(scale >= 0.99 ? PDF_TYPE.lineHeight : 1.34);
    if (pageFits(pageEl)) return true;
  }
  // Text-only shrinking cannot help a figure/diagram: an <svg> with explicit
  // width/height attributes does not resize with font-size, so a large
  // AI-drawn figure that is taller than the page was previously left
  // overflowing and got silently clipped by the page's overflow:hidden —
  // this is what produced "an empty box with the rest of the figure
  // missing" in the exported PDF. Scale such visuals down to fit instead.
  if (typeof _fitOversizedVisualsToPage === 'function' && _fitOversizedVisualsToPage(pageEl)) {
    if (pageFits(pageEl)) return true;
  }
  return pageFits(pageEl);
}

// ===== SCALE DOWN OVERSIZED FIGURES/IMAGES SO THEY FIT WITHIN ONE PAGE =====
// AI-authored diagrams (.fc-svg-wrapper svg, .figure-frame svg/img) can come
// back taller than a single printable page. Because a figure must not be
// split across pages, the only safe option when it doesn't fit — even alone
// on an otherwise empty page — is to scale the whole figure down uniformly
// so it fits, rather than leaving it to overflow and get clipped (which
// previously showed as a mostly-empty box with the diagram content missing).
function _fitOversizedVisualsToPage(pageEl) {
  if (!pageEl) return false;
  const wrapper = pageEl.querySelector('.pdf-fit-wrapper') || pageEl;
  const targets = Array.from(wrapper.querySelectorAll('.fc-svg-wrapper svg, .figure-frame svg, .figure-frame img, img, svg, canvas'));
  if (!targets.length) return false;

    const contentHeight = PAGE_FIT_SPEC.contentBottomLimit - PDF_LAYOUT.padTop;
  let changed = false;

  targets.forEach(el => {
    const rect = el.getBoundingClientRect();
    if (!rect.height || !rect.width) return;
    const wrapRect = wrapper.getBoundingClientRect();
    const usedAbove = Math.max(0, rect.top - wrapRect.top);
    // Leave a little breathing room below the figure for caption/margins.
    const available = Math.max(140, contentHeight - usedAbove - 16);
    if (rect.height <= available + 1) return;

    const scale = Math.max(0.1, Math.min(1, available / rect.height));
    if (el.tagName.toLowerCase() === 'svg') {
      const curW = parseFloat(el.getAttribute('width')) || rect.width;
      const curH = parseFloat(el.getAttribute('height')) || rect.height;
      el.setAttribute('width', Math.max(1, Math.round(curW * scale)));
      el.setAttribute('height', Math.max(1, Math.round(curH * scale)));
      el.style.setProperty('width', '100%', 'important');
      el.style.setProperty('height', 'auto', 'important');
      el.style.setProperty('max-height', available + 'px', 'important');
    } else {
      el.style.setProperty('max-height', available + 'px', 'important');
      el.style.setProperty('width', 'auto', 'important');
      el.style.setProperty('height', 'auto', 'important');
      el.style.setProperty('object-fit', 'contain', 'important');
    }
    changed = true;
  });

  return changed;
}

function ensurePageFitWrapper(pageEl) {
  const existing = Array.from(pageEl.children).find(c => c.classList && c.classList.contains('pdf-fit-wrapper'));
  if (existing) return existing;
  const footer = Array.from(pageEl.children).find(c => c.classList && c.classList.contains('page-footer-number'));
  const wrapper = document.createElement('div');
  wrapper.className = 'pdf-fit-wrapper';
  wrapper.style.setProperty('display', 'flow-root', 'important');
  wrapper.style.setProperty('font-size', '100%', 'important');
  wrapper.style.setProperty('line-height', String(PDF_TYPE.lineHeight), 'important');
  const toMove = Array.from(pageEl.childNodes).filter(n => n !== footer);
  toMove.forEach(n => wrapper.appendChild(n));
  pageEl.insertBefore(wrapper, footer || null);
  return wrapper;
}

function splitOversizedTableToFit(pageEl, createContinuationPage) {
  const newPages = [];
  if (!createContinuationPage) return newPages;
  const wrapper = Array.from(pageEl.children).find(c => c.classList && c.classList.contains('pdf-fit-wrapper')) || pageEl;
  const table = wrapper.querySelector('table');
  if (!table) return newPages;
  const thead = table.querySelector('thead');
  let headerRow = null;
  if (!thead) {
    const firstRow = table.querySelector('tr');
    if (firstRow && firstRow.querySelector('th')) headerRow = firstRow;
  }

  // Step 1: pull rows off the back of the source table (kept in original
  // order) until the source page itself fits.
  const queued = [];
  let guard = 0;
  while (!pageFits(pageEl) && guard < 300) {
    guard++;
    const rows = Array.from(table.querySelectorAll('tr')).filter(r => r !== headerRow && !r.closest('thead'));
    if (rows.length <= 1) break;
    const lastRow = rows[rows.length - 1];
    lastRow.remove();
    queued.unshift(lastRow);
  }
  if (!queued.length) return newPages;

  // Step 2: lay the queued rows onto continuation page(s), checking the
  // TARGET page's own fit as each row lands — not the source page's — so a
  // table spanning several pages gets one header per *actual* page instead
  // of a brand-new page + repeated header for almost every single row.
  let targetPage = null, targetTable = null;
  const newContinuationTable = () => {
    targetPage = createContinuationPage();
    newPages.push(targetPage);
    const targetWrapper = ensurePageFitWrapper(targetPage);
    targetTable = table.cloneNode(false);
    Array.from(table.children).forEach((c) => {
      if (/^(CAPTION|COLGROUP)$/i.test(c.tagName)) targetTable.appendChild(c.cloneNode(true));
    });
    if (thead) targetTable.appendChild(thead.cloneNode(true));
    else if (headerRow) targetTable.appendChild(headerRow.cloneNode(true));
    targetWrapper.appendChild(targetTable);
  };
  newContinuationTable();

  for (const row of queued) {
    targetTable.appendChild(row);
    if (!pageFits(targetPage)) {
      targetTable.removeChild(row);
      newContinuationTable();
      targetTable.appendChild(row);
    }
  }
  const tfootEl = table.tFoot;
  if (tfootEl) {   // tfoot ends on the final fragment, not stranded on the first
    if (tfootEl.parentNode === table) table.removeChild(tfootEl);
    targetTable.appendChild(tfootEl);
  }
  return newPages;
}

// ===== splitPlainTextElement (FIXED: never flatten the paragraph to plain text) =====
// The old version did `el.textContent = words.join(' ')`, which threw away every inline child:
// KaTeX equations turned into "H+H^+H+" (MathML text + TeX annotation + HTML glyphs), and bold /
// italic / links / <sub> / <sup> were lost. A paragraph that does not fit the rest of the page is
// now moved to the next page AS IS (a deep clone), keeping all of its markup.
async function splitPlainTextElement(node, currentPage, createPage) {
    const hasText = !!((node.textContent || '').trim());
    const hasVisual = !!(node.querySelector && node.querySelector('img, svg, canvas, .katex-eq, .katex'));
    if (!hasText && !hasVisual) {
        return { page: currentPage, didSplit: false };
    }

    let page = currentPage;
    const prep = async (el) => {
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(el);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(el);
        await waitForImagesToLoad(el);
        if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(el);
    };

    // The current page is already over-full: start the paragraph on a fresh page.
    if (pageHasContent(page) && !pageFits(page)) {
        page = createPage();
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(page);
    }

    const whole = node.cloneNode(true);
    whole.removeAttribute('contenteditable');
    whole.removeAttribute('spellcheck');
    appendToFitWrapper(page, whole);
    await prep(whole);

    // Fits cleanly: keep it here as one block.
    if (pageFits(page)) {
        return { page, didSplit: false };
    }

    // Does not fit: if the page already holds something else, move the whole block to a new page.
    if (whole.parentNode && page.querySelector('.pdf-fit-wrapper') && whole.parentNode.children.length > 1) {
        whole.remove();
        page = createPage();
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(page);
        const moved = node.cloneNode(true);
        moved.removeAttribute('contenteditable');
        moved.removeAttribute('spellcheck');
        appendToFitWrapper(page, moved);
        await prep(moved);
        if (!pageFits(page) && typeof shrinkPageToFit === 'function') shrinkPageToFit(page);
        return { page, didSplit: true };
    }

    // Alone on an empty page and still too tall: shrink slightly instead of dropping anything.
    if (typeof shrinkPageToFit === 'function') shrinkPageToFit(page);
    return { page, didSplit: false };
}

// ===== appendNodeWithPagination =====
async function appendNodeWithPagination(node, currentPage, createPage) {
    if (node.nodeType === Node.TEXT_NODE) {
        if (!node.textContent.trim()) return currentPage;
        const wrapper = document.createElement('p');
        wrapper.textContent = node.textContent.trim();
        const result = await splitPlainTextElement(wrapper, currentPage, createPage);
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(result.page);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(result.page);
        return result.page;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return currentPage;
    if (node.classList && (node.classList.contains('blank-page-spacer') || node.hasAttribute('data-blank-cover')) ||
        /^HR$/i.test(node.tagName)) {
        appendClone(currentPage, node);   // blank/spacer/hr/cover token: preserved through pagination
        return currentPage;
    }
    if (node.classList && node.classList.contains('manual-page-break')) {
        if (!pageHasContent(currentPage)) return currentPage;
        const _breakPage = createPage();
        if (_breakPage && _breakPage.setAttribute) _breakPage.setAttribute('data-pdf-hard-page', '1');   // see computeTruePDFPages
        return _breakPage;
    }

    if (/^(UL|OL)$/i.test(node.tagName)) {
        if (pageHasContent(currentPage) && !pageFits(currentPage)) currentPage = createPage();
        const result = await splitListElement(node, currentPage, createPage);
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(result.page);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(result.page);
        return result.page;
    }

    const testClone2 = appendClone(currentPage, node);
    if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(testClone2);
    if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(testClone2);
    await waitForImagesToLoad(testClone2);
    if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(testClone2);

    if (pageFits(currentPage)) return currentPage;

    if (testClone2 && testClone2.parentNode) {
        testClone2.parentNode.removeChild(testClone2);
    }

    const childElements = Array.from(node.children || []);
    const hasOnlyText = childElements.length === 0;
    const hasOnlyInlineTextChildren = childElements.length > 0 &&
      childElements.every(el => /^(SPAN|EM|STRONG|A|B|I|U|SMALL|SUB|SUP|CODE)$/i.test(el.tagName));
    // Treat only actual text-bearing block containers as breakable text.
    // Generic DIV/SPAN wrappers can contain nested inline formatting and should
    // stay as one flow block instead of being force-fed through plain-text
    // word splitting, which creates the one-line-per-page fragmentation seen.
    const isBreakableText = /^(P|LI|BLOCKQUOTE|PRE|CODE)$/i.test(node.tagName) &&
      (hasOnlyText || hasOnlyInlineTextChildren);
    
    if (isBreakableText) {
        if (pageHasContent(currentPage) && !pageFits(currentPage)) currentPage = createPage();
        const result = await splitPlainTextElement(node, currentPage, createPage);
        return result.page;
    }

    if (childElements.length && !/^(IMG|SVG|CANVAS|TABLE|HR)$/i.test(node.tagName)) {
        if (pageHasContent(currentPage) && !pageFits(currentPage)) currentPage = createPage();
        const result = await splitChildFlowElement(node, currentPage, createPage);
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(result.page);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(result.page);
        return result.page;
    }

    // TABLES flow across pages like in Word (header row repeated, rows never cut) instead of jumping whole to the
    // next page and leaving the rest of this page empty.
    {
        const _tinfo = typeof _pdfTableInfo === 'function' ? _pdfTableInfo(node) : null;
        if (_tinfo && _tinfo.table.rows && _tinfo.table.rows.length > 1) {
            const _fw0 = currentPage && currentPage.querySelector ? currentPage.querySelector('.pdf-fit-wrapper') : null;
            let _page = currentPage;
            const _nextCtx = () => {
                _page = createPage();
                if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(_page);
                if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(_page);
                return { page: _page, host: _page.querySelector('.pdf-fit-wrapper') || _page };
            };
            const _res = await _splitTableAcrossPages(_tinfo, { page: currentPage, host: _fw0 || currentPage }, _nextCtx);
            return _res.page;
        }
    }

    // FIX (blank / heading-only page): we only get here when this unsplittable block (heading, table,
    // image, hr, empty-child div ...) did NOT fit on the current page, and its test clone was removed
    // above. The old guard `pageHasContent && !pageFits` was therefore always false (the page "fit"
    // again after the removal), so the block was re-appended to the SAME page, overflowed it, and later
    // pages were created while this one stayed overfull. applyLocalMarginSafetyFixes() then spilled the
    // block onto a continuation page inserted BETWEEN pages -> a page with only a heading (page 2) and
    // a table pushed away from the text that followed it (pages 4/5). Start a new page right here instead.
    {
        const _fw = currentPage && currentPage.querySelector ? currentPage.querySelector('.pdf-fit-wrapper') : null;
        const _hasBlocks = _fw ? _fw.children.length > 0 : pageHasContent(currentPage);
        if (_hasBlocks) currentPage = createPage();
    }
    const finalClone = appendClone(currentPage, node);
    if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(finalClone);
    if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(finalClone);
    await waitForImagesToLoad(finalClone);
    if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(finalClone);

    if (!pageFits(currentPage)) {
        if (typeof shrinkPageToFit === 'function') {
            shrinkPageToFit(currentPage);
        }
    }

    return currentPage;
}

function appendToFitWrapper(page, child) {
    const wrapper = page && page.querySelector ? page.querySelector('.pdf-fit-wrapper') : null;
    if (wrapper) {
        wrapper.appendChild(child);
    } else {
        page.appendChild(child);
    }
    return child;
}

function appendClone(page, sourceNode) {
    const clone = sourceNode.cloneNode(true);
    return appendToFitWrapper(page, clone);
}

function cloneElementShell(node) {
    const shell = node.cloneNode(false);
    shell.removeAttribute('contenteditable');
    shell.removeAttribute('spellcheck');
    return shell;
}

// ===== TABLE SPLITTING (Word-like) =====
// A table is either the node itself or a <div> that holds nothing but that table.
function _pdfTableInfo(node) {
  if (!node || node.nodeType !== 1) return null;
  if (/^TABLE$/i.test(node.tagName)) return { outer: null, table: node };
  if (!/^(DIV|SECTION)$/i.test(node.tagName)) return null;
  const els = Array.from(node.children);
  if (els.length !== 1 || !/^TABLE$/i.test(els[0].tagName)) return null;
  const stray = Array.from(node.childNodes).some((n) => n.nodeType === 3 && (n.textContent || '').trim());
  return stray ? null : { outer: node, table: els[0] };
}

function _pdfPageHasBlocks(page) {
  const w = _pdfWrapperOf(page);
  if (!w) return false;
  return Array.from(w.children).some((c) => (c.textContent || '').trim() || (c.querySelector && c.querySelector('img, svg, canvas, table, hr, .katex-eq')));
}

// Lays a table onto `ctx.page` and continues on new pages (made by nextCtx) when the rows run out of room.
// Rows are never cut; the header row(s) repeat on every page; the pieces carry pdf-table-cont-* classes so they join.
async function _splitTableAcrossPages(info, ctx, nextCtx) {
  const { outer, table } = info;
  const allRows = Array.from(table.rows);
  let headRows = table.tHead ? Array.from(table.tHead.rows) : [];
  if (!headRows.length && allRows.length > 1 && allRows[0].cells.length && Array.from(allRows[0].cells).every((c) => c.tagName === 'TH')) headRows = [allRows[0]];
  const bodyRows = allRows.filter((r) => !headRows.includes(r));
  const colgroups = Array.from(table.children).filter((c) => /^COLGROUP$/i.test(c.tagName));
  const caption = Array.from(table.children).find((c) => /^CAPTION$/i.test(c.tagName)) || null;
  const tfoot = table.tFoot || null;
  const bodyRowsOnly = bodyRows.filter((r) => !(tfoot && tfoot.contains(r)));

  const prep = async (el) => {
    if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(el);
    if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(el);
    await waitForImagesToLoad(el);
    if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(el);
  };

  let cur = ctx;
  const makeChunk = async (c) => {
    const holder = outer ? cloneElementShell(outer) : null;
    const t = table.cloneNode(false);
    if (caption) t.appendChild(caption.cloneNode(true));   // caption carried into every chunk
    colgroups.forEach((cg) => t.appendChild(cg.cloneNode(true)));
    if (headRows.length) {
      const th = document.createElement('thead');
      headRows.forEach((r) => th.appendChild(r.cloneNode(true)));
      t.appendChild(th);
    }
    const tb = document.createElement('tbody');
    t.appendChild(tb);
    if (holder) holder.appendChild(t);
    c.host.appendChild(holder || t);
    await prep(t);
    return { t, tb, el: holder || t, rows: 0 };
  };

  // nothing to split (header only / no body rows): behave like any other unsplittable block
  if (!bodyRowsOnly.length) {
    const whole = (outer || table).cloneNode(true);
    cur.host.appendChild(whole);
    await prep(whole);
    if (!pageFits(cur.page) && typeof shrinkPageToFit === 'function') shrinkPageToFit(cur.page);
    return cur;
  }

  let chunk = await makeChunk(cur);
  let pieces = 1;
  for (const row of bodyRowsOnly) {
    const rc = row.cloneNode(true);
    chunk.tb.appendChild(rc);
    await prep(rc);
    if (pageFits(cur.page)) { chunk.rows++; continue; }
    chunk.tb.removeChild(rc);

    if (chunk.rows === 0) {
      // not even ONE body row fits under what is already on this page
      chunk.el.remove();
      if (_pdfPageHasBlocks(cur.page)) {
        cur = nextCtx();                                  // start the table on a fresh page (with its header)
        chunk = await makeChunk(cur);
        if (pieces > 1) chunk.t.classList.add('pdf-table-cont-prev');
      } else {
        cur.host.appendChild(chunk.el);                   // empty page and the row is still too tall: keep it, shrink to fit
      }
      chunk.tb.appendChild(rc);
      await prep(rc);
      chunk.rows++;
      if (!pageFits(cur.page) && typeof shrinkPageToFit === 'function') shrinkPageToFit(cur.page);
      continue;
    }

    // this page is full: close the piece and continue on the next page, joined to it
    chunk.t.classList.add('pdf-table-cont-next');
    cur = nextCtx();
    chunk = await makeChunk(cur);
    pieces++;
    chunk.t.classList.add('pdf-table-cont-prev');
    chunk.tb.appendChild(rc);
    await prep(rc);
    chunk.rows++;
    if (!pageFits(cur.page) && typeof shrinkPageToFit === 'function') shrinkPageToFit(cur.page);
  }
  if (tfoot) {   // tfoot stays with the final chunk
    const tf = tfoot.cloneNode(true);
    chunk.t.appendChild(tf);
    await prep(tf);
    if (!pageFits(cur.page) && chunk.rows > 1) {
      const lastRow = chunk.tb.lastElementChild;
      chunk.t.removeChild(tf);
      if (lastRow) chunk.tb.removeChild(lastRow);
      chunk.t.classList.add('pdf-table-cont-next');
      cur = nextCtx();
      chunk = await makeChunk(cur);
      chunk.t.classList.add('pdf-table-cont-prev');
      if (lastRow) { chunk.tb.appendChild(lastRow); chunk.rows++; }
      chunk.t.appendChild(tf);
      await prep(tf);
    }
    if (!pageFits(cur.page) && typeof shrinkPageToFit === 'function') shrinkPageToFit(cur.page);
  }
  return cur;
}

async function splitListElement(node, currentPage, createPage) {
    const items = Array.from(node.children || []).filter(el => /^(LI)$/i.test(el.tagName));
    if (!items.length) return { page: currentPage, didSplit: false };

    let page = currentPage;
    let list = cloneElementShell(node);
    appendToFitWrapper(page, list);
    list.innerHTML = '';
    let didSplit = false;
    // A list cut by a page break: the next piece must CONTINUE the numbering of an <ol> (it used to restart at 1), and both
    // pieces are flagged so the print layout can glue them back together when the page has room (see __pdfReflowPagesInIframe).
    let placedItems = 0;                 // <li> already laid out in earlier pieces
    let lastPiece = null;                // the previous non-empty piece
    const baseStart = /^OL$/i.test(node.tagName) ? (parseInt(node.getAttribute('start'), 10) || 1) : 0;

    for (const item of items) {
        const itemClone = item.cloneNode(true);
        list.appendChild(itemClone);

        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(itemClone);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(itemClone);
        await waitForImagesToLoad(itemClone);
        if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(itemClone);

        // If this LI alone pushes the current list page over the real PDF page
        // height, move that LI to a brand new list page instead of trying to
        // carry an already-overflowing page state to the next page.
        if (!pageFits(page)) {
            list.removeChild(itemClone);
            if (!list.children.length && list.parentNode) list.parentNode.removeChild(list);   // do not leave an empty <ul> behind (it hid a stranded heading)
            else { placedItems += list.children.length; lastPiece = list; }
            page = createPage();
            if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
            if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(page);

            list = cloneElementShell(node);
            appendToFitWrapper(page, list);
            list.innerHTML = '';
            if (baseStart && placedItems) list.setAttribute('start', String(baseStart + placedItems));
            if (lastPiece) { lastPiece.classList.add('pdf-split-next'); list.classList.add('pdf-split-prev'); }
            list.appendChild(itemClone);
            didSplit = true;
        }
    }

    return { page, didSplit };
}

async function splitChildFlowElement(node, currentPage, createPage) {
    const children = Array.from(node.childNodes || []);
    if (!children.length) return { page: currentPage, didSplit: false };

    let page = currentPage;
    let shell = cloneElementShell(node);
    appendToFitWrapper(page, shell);
    let didSplit = false;

    // Opens the next page + a fresh copy of this block. If the block already has content on the page we are
    // leaving, both halves are flagged so they join (flat edge, no margin, no rounded corner / border at the cut).
    const openNextPage = () => {
        const oldShell = shell;
        const hadContent = oldShell.childNodes.length > 0;
        if (!hadContent && oldShell.parentNode) oldShell.parentNode.removeChild(oldShell);   // never leave an empty shell behind
        page = createPage();
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(page);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(page);
        shell = cloneElementShell(node);
        appendToFitWrapper(page, shell);
        if (hadContent) {
            oldShell.classList.add('pdf-split-next');
            shell.classList.add('pdf-split-prev');
        }
        didSplit = true;
        return { page, host: shell };
    };

    for (const child of children) {
        // a table inside this block flows over the page break instead of jumping to the next page as a whole
        const tinfo = child.nodeType === Node.ELEMENT_NODE && typeof _pdfTableInfo === 'function' ? _pdfTableInfo(child) : null;
        if (tinfo && tinfo.table.rows && tinfo.table.rows.length > 1) {
            await _splitTableAcrossPages(tinfo, { page, host: shell }, openNextPage);
            continue;
        }

        const childClone = child.cloneNode(true);
        shell.appendChild(childClone);
        if (childClone.nodeType === Node.ELEMENT_NODE) {
            if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(childClone);
            if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(childClone);
            await waitForImagesToLoad(childClone);
            if (typeof shrinkOverflowingKatexEquations === 'function') shrinkOverflowingKatexEquations(childClone);
        }
        if (!pageFits(page)) {
            shell.removeChild(childClone);
            openNextPage();
            shell.appendChild(childClone);
            // A figure/diagram can still be taller than a whole empty page.
            // It must not be split across pages, so scale it down to fit
            // instead of leaving it to overflow and get silently clipped.
            if (!pageFits(page) && typeof _fitOversizedVisualsToPage === 'function') {
                _fitOversizedVisualsToPage(page);
            }
        }
    }
    return { page, didSplit };
}

// ===== MENU: single "Download as PDF" entry (Image PDF option removed) =====
function _applyPDFMenuChanges() {
  try {
    const sel = 'button, a, li, [role="menuitem"], .dropdown-item, .menu-item, .export-option, [onclick], [data-action], [data-export]';
    document.querySelectorAll(sel).forEach((el) => {
      if (el.dataset && el.dataset.pdfMenuDone) return;
      const attrs = ((el.getAttribute('onclick') || '') + ' ' + (el.id || '') + ' ' + (el.getAttribute('data-action') || '') + ' ' + (el.getAttribute('data-export') || '')).toLowerCase();
      const own = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.nodeValue).join(' ');
      const label = ((el.children.length ? own : el.textContent) || '').trim().toLowerCase();
      if (/exporttoimagepdf|image[-_ ]?pdf/.test(attrs) || /^image\s*pdf\b/.test(label) || label.includes('ছবির pdf')) { el.remove(); return; }
      // '.aipdf' jargon -> সহজ label (কাজটা পরে আবার খোলার জন্য সেভ)
      if (/\.aipdf|project\s*সেভ|saveprojectfile/.test(attrs + ' ' + label) && !el.dataset.paperlyAipdfDone) {
        el.dataset.paperlyAipdfDone = '1';
        el.textContent = 'কাজটা সেভ করো (পরে আবার খুলতে)';
        el.title = 'এখনকার কাজটা ফাইলে সেভ করো, পরে Paperly-তে আবার খুলতে পারবে';
      }
      // PDF vs PDF (দ্রুত): এক লাইনের ব্যাখ্যা
      const _explain = (txt) => {
        if (el.querySelector && el.querySelector('.paperly-export-note')) return;
        const n = document.createElement('span');
        n.className = 'paperly-export-note';
        n.style.cssText = 'display:block;font-size:.78em;opacity:.7;font-weight:400;margin-top:2px;white-space:normal;';
        n.textContent = txt; el.appendChild(n);
      };
      if (/exporttopdffast|pdf-fast|দ্রুত/.test(attrs + ' ' + label)) {
        _explain('দ্রুত, কিন্তু browser-এর print জানালা আসবে — সেখানে “Save as PDF” বেছে নাও, Margins: None আর Scale: 100% রাখো।');
      } else if (/exporttohighqualitypdf|exporttopdfslow|truepdf|pdf download|↓ pdf/.test(attrs + ' ' + label)) {
        _explain('এক চাপেই PDF নেমে যাবে, print জানালা আসবে না। একটু সময় লাগতে পারে।');
      }
      if (/exporttohighqualitypdf|true[-_ ]?pdf/.test(attrs) || /^true\s*pdf\b/.test(label)) {
        el.dataset.pdfMenuDone = '1';
        let done = false;
        const walk = (n) => { n.childNodes.forEach((c) => {
          if (c.nodeType === 3 && /true\s*pdf/i.test(c.nodeValue)) { c.nodeValue = c.nodeValue.replace(/true\s*pdf[^\n]*/i, 'Download as PDF'); done = true; }
          else if (c.nodeType === 1) walk(c);
        }); };
        walk(el);
        if (!done && !el.children.length) el.textContent = 'Download as PDF';
        if (el.title && /true\s*pdf/i.test(el.title)) el.title = 'Download as PDF';
        if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', 'Download as PDF');
      }
    });
  } catch (_) { /* cosmetic only */ }
}
(function watchPDFMenu() {
  const run = () => { _applyPDFMenuChanges(); try { new MutationObserver(() => _applyPDFMenuChanges()).observe(document.body, { childList: true, subtree: true }); } catch (_) {} };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true }); else run();
})();


// ===== SHARE (Messenger/WhatsApp): direct PDF blob, never the print dialog =====
// Slide PDF used to go through window.print(), so Share opened the print
// dialog and no file ever arrived. Here slides are rasterized page-by-page
// into a real PDF blob (jsPDF), documents reuse the vector exporter capture,
// then Web Share sends the file; without file-share support it downloads.
async function _slideDeckToPDFBlob() {
  const deck = (typeof APP_STATE !== 'undefined' && APP_STATE.slideDeck) || null;
  if (!deck || !Array.isArray(deck.slides) || !deck.slides.length) throw new Error('শেয়ার করার মতো স্লাইড নেই।');
  if (typeof buildSlideDeckPDFDocument !== 'function') throw new Error('স্লাইড PDF তৈরি করা যাচ্ছে না।');
  const libs = await ensurePDFRenderLibraries();
  _assertPDFRenderLibraries(libs, true);
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:1280px;height:800px;border:0;visibility:hidden;';
  document.body.appendChild(iframe);
  try {
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      iframe.onload = () => setTimeout(finish, 350);
      iframe.srcdoc = buildSlideDeckPDFDocument(deck);
      setTimeout(finish, 6000);
    });
    const doc = iframe.contentDocument;
    try { if (doc.fonts && doc.fonts.ready) await Promise.race([doc.fonts.ready, new Promise(r => setTimeout(r, 2500))]); } catch (_) {}
    // Dense slides shrink-to-fit inside the PDF document; refit now that
    // fonts have settled so the capture matches the printed layout.
    try { if (doc.defaultView && doc.defaultView.__slidePdfFitAll) doc.defaultView.__slidePdfFitAll(); } catch (_) {}
    const pages = Array.from(doc.querySelectorAll('.slide-pdf-page'));
    if (!pages.length) throw new Error('স্লাইড পেজ পাওয়া যায়নি।');
    let pdf = null;
    for (let i = 0; i < pages.length; i++) {
      const canvas = await window.html2canvas(pages[i], { backgroundColor: '#ffffff', scale: 1.6, logging: false });
      const wMm = 297, hMm = Math.round(297 * canvas.height / Math.max(1, canvas.width));
      if (!pdf) pdf = new window.jspdf.jsPDF({ unit: 'mm', format: [wMm, hMm], orientation: wMm >= hMm ? 'landscape' : 'portrait', compress: true });
      else pdf.addPage([wMm, hMm], wMm >= hMm ? 'landscape' : 'portrait');
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, wMm, hMm, undefined, 'FAST');
      canvas.width = 0; canvas.height = 0;
    }
    const name = ((deck.title || (typeof getDocumentTopicName === 'function' ? getDocumentTopicName() : '') || 'Paperly Slide') + '').replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Paperly Slide';
    return { blob: pdf.output('blob'), filename: name + '.pdf' };
  } finally {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }
}

async function paperlySharePDFBlob(blob, filename) {
  const name = filename || 'Paperly.pdf';
  const file = new File([blob], name, { type: blob.type || 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
    await navigator.share({ files: [file], title: name.replace(/\.pdf$/i, ''), text: 'Paperly দিয়ে বানানো' });
    return 'shared';
  }
  _downloadBlobToDefaultFolder(blob, name);   // fallback: download, then send it yourself
  if (typeof displayToastNotification === 'function') {
    displayToastNotification('ফাইল download হলো — এখন Messenger/WhatsApp-এ পাঠাও।');
  }
  return 'downloaded';
}

let _paperlyShareInFlight = false;
async function paperlyShareFileDirect(btn) {
  // Double-tap guard BEFORE any await: a second tap must not start a
  // second export/share sheet while the first is still preparing.
  if (_paperlyShareInFlight) return;
  _paperlyShareInFlight = true;
  if (btn) btn.disabled = true;
  try {
  await _awaitPaginationIdleForExport();
  const toast = (m) => { if (typeof displayToastNotification === 'function') displayToastNotification(m); };
  _setExportButtonBusy(btn, true, 'শেয়ার');
  try {
    toast('শেয়ারের জন্য PDF তৈরি হচ্ছে…');
    const isSlides = typeof APP_STATE !== 'undefined' && APP_STATE.creationMode === 'slides' &&
      APP_STATE.slideDeck && APP_STATE.slideDeck.slides && APP_STATE.slideDeck.slides.length;
    let captured;
    const _captureWork = (async () => {
    if (isSlides) {
      return await _slideDeckToPDFBlob();          // direct blob, no print dialog
    } else {
      return await new Promise((resolve) => {
        window.__paperlyShareCapture = resolve;
        Promise.resolve(exportToHighQualityPDF(btn)).then(() => setTimeout(() => {
          if (window.__paperlyShareCapture) { window.__paperlyShareCapture = null; resolve(null); }
        }, 300)).catch(() => {
          if (window.__paperlyShareCapture) { window.__paperlyShareCapture = null; resolve(null); }
        });
      });
    }
    })();
    // Generation timeout: a hung export must not leave Share dead forever.
    // (No timeout on navigator.share itself — that is the user's sheet.)
    captured = await Promise.race([_captureWork, new Promise((resolve) => {
      setTimeout(() => { window.__paperlyShareCapture = null; resolve(null); }, 180000);
    })]);
    if (!captured || !captured.blob) { toast('শেয়ার করা গেল না — Download করে পাঠাও।'); return; }
    await paperlySharePDFBlob(captured.blob, captured.filename);
  } catch (e) {
    if (e && e.name === 'AbortError') return;          // user closed the share sheet
    console.error('[Paperly] share failed:', e);
    toast('শেয়ার করা গেল না — Download করে পাঠাও।');
  } finally {
    _setExportButtonBusy(btn, false);
    _paperlyShareInFlight = false;
    if (btn) btn.disabled = false;
  }
  } finally {
    _paperlyShareInFlight = false;
    if (btn) btn.disabled = false;
  }
}
window.paperlySharePDFBlob = paperlySharePDFBlob;
window.exportSlideDeckToPdfBlob = _slideDeckToPDFBlob;
// pdf-export.js loads after ui-helpers.js, so this replaces the print-dialog share.
window.paperlyShareFile = paperlyShareFileDirect;

// PPTX progress spinner: slide-studio loads after this file, so wrap when it appears.
(function _wrapPptxSpinner() {
  let tries = 0;
  const wrap = () => {
    const fn = window.exportSlideDeckToPptx;
    if (typeof fn === 'function' && !fn.__paperlySpinner) {
      const wrapped = async function (btn) {
        _setExportButtonBusy(btn, true, 'PowerPoint তৈরি হচ্ছে…');
        try { return await fn.apply(this, arguments); }
        finally { _setExportButtonBusy(btn, false); }
      };
      wrapped.__paperlySpinner = true;
      window.exportSlideDeckToPptx = wrapped;
      return;
    }
    if (++tries < 40) setTimeout(wrap, 500);
  };
  wrap();
})();

// ============================================================
// WINDOW EXPOSURE – PDF Export
// ============================================================
window.runPreExportLocalQualityPass = runPreExportLocalQualityPass;
window.exportToHighQualityPDF = exportToHighQualityPDF;   // = "Export to PDF (slow)" (vector exporter)
window.exportToPDFSlow = exportToHighQualityPDF;
window.exportToPDFFast = exportToPDFFast;                 // = "Export to PDF (fast)" (native print engine)
window.exportToImagePDF = exportToImagePDF;
window.exportToWordDocumentLegacy = exportToWordDocumentLegacy;
// Safety net only: word-export.js loads after this file and replaces this with
// the native .docx exporter. If that file ever fails to load, the Word button
// still works via the legacy path instead of throwing a ReferenceError.
window.exportToWordDocument = window.exportToWordDocument || exportToWordDocumentLegacy;
window.generateLivePDFIframePreview = generateLivePDFIframePreview;
window.invalidatePDFPreviewCache = invalidatePDFPreviewCache;
window.hashPDFPreviewSignature = hashPDFPreviewSignature;
window.prepareDocumentForPDFPreview = prepareDocumentForPDFPreview;
window.buildUnifiedPDFPreviewDocument = buildUnifiedPDFPreviewDocument;
window.computeTruePDFPages = computeTruePDFPages;
window.disposeTruePDFPages = disposeTruePDFPages;
window.computeTruePDFPageChunks = computeTruePDFPageChunks;
window.createPDFMeasurePage = createPDFMeasurePage;
window.pageFits = pageFits;
window.applyLocalMarginSafetyFixes = applyLocalMarginSafetyFixes;
window.switchPreviewTab = switchPreviewTab;
window.waitForPDFLayoutStable = waitForPDFLayoutStable;
window.nextFrame = nextFrame;
window.waitForImagesToLoad = waitForImagesToLoad;
window.autoFitPageWithinMargins = autoFitPageWithinMargins;
window.shrinkPageToFit = shrinkPageToFit;
window._fitOversizedVisualsToPage = _fitOversizedVisualsToPage;
window.ensurePageFitWrapper = ensurePageFitWrapper;
window.splitOversizedTableToFit = splitOversizedTableToFit;
window.appendNodeWithPagination = appendNodeWithPagination;
window.appendClone = appendClone;
window.cloneElementShell = cloneElementShell;
window.splitPlainTextElement = splitPlainTextElement;
window.splitListElement = splitListElement;
window.splitChildFlowElement = splitChildFlowElement;
