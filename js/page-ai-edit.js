// Paperly — per-page AI edit.
// Every document page gets a small AI pencil button in its top corner.
// Tapping it opens a small sheet (bottom half-sheet on mobile, centred
// modal on desktop) where the user writes what to change on THAT page.
// The previous and next pages are sent as read-only context so the edit
// stays relevant to the flow, numbering and style around it; only the
// target page is replaced. Undo goes through the editor HISTORY.
(function () {
  'use strict';
  var layer = null, modal = null, currentPage = 0, busy = false, lastSummary = '', popEsc = null;
  var PENCIL = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  function t(s) { try { return window.paperlyI18n ? window.paperlyI18n.t(s) : s; } catch (e) { return s; } }
  function toast(m) { if (typeof displayToastNotification === 'function') displayToastNotification(m); }
  function pages() {
    var c = document.getElementById('document-view-container');
    return c ? Array.from(c.querySelectorAll(':scope > .doc-page-canvas')) : [];
  }
  function pageHasRealContent(p) {
    if (!p || p.querySelector('[data-blank-cover]')) return false;
    if (typeof pageHasContent === 'function') { try { return !!pageHasContent(p); } catch (e) {} }
    var txt = (p.textContent || '').replace(/Start typing here[^\n]*/g, '')
      .replace(/এখানে লেখা শুরু করো[^\n]*/g, '').replace(/Page \d+ of \d+/g, '').trim();
    return txt.length > 0 || !!p.querySelector('img,table,svg,canvas');
  }
  function ensureLayer() {
    var area = document.getElementById('preview-content-area');
    if (!area) return null;
    if (!layer || !layer.isConnected) {
      layer = document.createElement('div');
      layer.id = 'page-ai-edit-layer';
      layer.setAttribute('aria-hidden', 'false');
      area.appendChild(layer);
    }
    return layer;
  }
  var rafPending = false;
  function scheduleSync() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(function () { rafPending = false; sync(); });
  }
  function sync() {
    var area = document.getElementById('preview-content-area');
    var container = document.getElementById('document-view-container');
    if (!area || !container || !ensureLayer()) return;
    var visible = container.offsetParent !== null &&
      getComputedStyle(container).display !== 'none';
    var list = visible ? pages() : [];
    var areaRect = area.getBoundingClientRect();
    var seen = {};
    list.forEach(function (page, i) {
      var n = i + 1;
      if (!pageHasRealContent(page)) return;
      var r = page.getBoundingClientRect();
      if (r.bottom < areaRect.top || r.top > areaRect.bottom) return; // off-screen
      seen[n] = true;
      var btn = layer.querySelector('[data-page="' + n + '"]');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'page-ai-edit-btn';
        btn.dataset.page = n;
        btn.innerHTML = PENCIL;
        btn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          openModal(parseInt(btn.dataset.page, 10));
        });
        // Never steal the editor caret/selection.
        btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
        layer.appendChild(btn);
      }
      btn.title = t('এই পেজটা AI দিয়ে বদলাও');
      btn.setAttribute('aria-label', n + ' ' + t('নম্বর পেজ AI দিয়ে বদলাও'));
      btn.style.top = Math.max(6, r.top - areaRect.top + 10) + 'px';
      btn.style.left = Math.min(areaRect.width - 48, r.right - areaRect.left - 48) + 'px';
    });
    Array.from(layer.children).forEach(function (b) {
      if (!seen[b.dataset.page]) b.remove();
    });
  }
  function buildModal() {
    if (modal && modal.isConnected) return modal;
    modal = document.createElement('div');
    modal.id = 'page-ai-edit-modal';
    modal.innerHTML =
      '<div class="pae-backdrop" data-pae-close></div>' +
      '<div class="pae-sheet" role="dialog" aria-modal="true" aria-labelledby="pae-title">' +
      '<div class="pae-grab" aria-hidden="true"></div>' +
      '<div class="pae-head"><div><div class="pae-title" id="pae-title"></div>' +
      '<div class="pae-sub"></div></div>' +
      '<button type="button" class="pae-x" data-pae-close aria-label="বন্ধ করো">✕</button></div>' +
      '<textarea class="pae-input" rows="4"></textarea>' +
      '<div class="pae-error" role="alert" hidden></div>' +
      '<div class="pae-done" hidden></div>' +
      '<div class="pae-actions">' +
      '<button type="button" class="pae-btn pae-undo" hidden></button>' +
      '<button type="button" class="pae-btn pae-cancel" data-pae-close></button>' +
      '<button type="button" class="pae-btn pae-apply"></button>' +
      '</div></div>';
    document.body.appendChild(modal);
    modal.querySelectorAll('[data-pae-close]').forEach(function (el) {
      el.addEventListener('click', function () { if (!busy) closeModal(); });
    });
    modal.querySelector('.pae-apply').addEventListener('click', applyEdit);
    modal.querySelector('.pae-undo').addEventListener('click', function () {
      if (window.HISTORY && HISTORY.undo) HISTORY.undo();
      modal.querySelector('.pae-undo').hidden = true;
      modal.querySelector('.pae-done').hidden = true;
      toast(t('আগের অবস্থায় ফিরিয়ে দিলাম।'));
      scheduleSync();
    });
    modal.querySelector('.pae-input').addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') applyEdit();
    });
    document.addEventListener('keydown', function (e) {
      // Fallback only when the shared Esc stack is unavailable; with the
      // stack, openModal registers this sheet as the top layer.
      if (e.key === 'Escape' && !window.paperlyPushEsc &&
          modal.classList.contains('open') && !busy) closeModal();
    });
    return modal;
  }
  function openModal(n) {
    if (!n || busy) return;
    currentPage = n;
    buildModal();
    modal.querySelector('.pae-title').textContent = n + ' ' + t('নম্বর পেজ বদলাও');
    modal.querySelector('.pae-sub').textContent =
      t('শুধু এই পেজটাই বদলাবে। আগের ও পরের পেজের সাথে মিল রেখে AI বদলে দেবে।');
    var input = modal.querySelector('.pae-input');
    input.placeholder = t('কী বদলাতে চাও লেখো… যেমন: এই পেজটা আরো সহজ করে উদাহরণ যোগ করো');
    modal.querySelector('.pae-cancel').textContent = t('বাতিল');
    modal.querySelector('.pae-undo').textContent = t('আগেরটায় ফিরো');
    modal.querySelector('.pae-undo').hidden = true;
    modal.querySelector('.pae-done').hidden = true;
    setError('');
    setBusy(false);
    modal.classList.add('open');
    if (window.paperlyPushEsc && !popEsc) {
      popEsc = window.paperlyPushEsc(function () { if (!busy) closeModal(); });
    }
    setTimeout(function () { input.focus(); }, 60);
  }
  function closeModal() {
    if (popEsc) { var pop = popEsc; popEsc = null; pop(); }
    if (modal) modal.classList.remove('open');
  }
  function setError(msg) {
    var el = modal.querySelector('.pae-error');
    el.textContent = msg || '';
    el.hidden = !msg;
  }
  function setBusy(on) {
    busy = on;
    var apply = modal.querySelector('.pae-apply');
    apply.disabled = on;
    apply.textContent = on ? t('AI বদলাচ্ছে…') : t('AI দিয়ে বদলাও');
    apply.classList.toggle('pae-loading', on);
    modal.querySelector('.pae-input').disabled = on;
  }
  async function applyEdit() {
    if (busy || !currentPage) return;
    var request = modal.querySelector('.pae-input').value.trim();
    if (!request) { setError(t('আগে লেখো কী বদলাতে চাও।')); return; }
    if (typeof callAIAPI !== 'function' || typeof getPageRangeContext !== 'function' ||
        typeof updateSpecificPageByNumber !== 'function') {
      setError(t('Editor এখনো তৈরি হয়নি, একটু পরে আবার চেষ্টা করো।')); return;
    }
    var ctx = getPageRangeContext(currentPage);
    if (!ctx) { setError(t('এই পেজটা আর পাওয়া যাচ্ছে না।')); return; }
    setError('');
    modal.querySelector('.pae-done').hidden = true;
    modal.querySelector('.pae-undo').hidden = true;
    setBusy(true);
    try {
      var mono = document.body.classList.contains('photocopy-mode');
      var lang = typeof detectOutputLanguage === 'function' ? detectOutputLanguage(request) : 'bn';
      var rules = typeof buildSharedRules === 'function'
        ? buildSharedRules(mono, lang, { needs: typeof _computePromptNeeds === 'function'
            ? _computePromptNeeds(request + '\n' + ctx.contextString.slice(0, 6000),
                { stage: 'edit', intent: 'edit', hasFiles: false }) : undefined })
        : '';
      var system =
        'You are the per-page edit engine for an existing A4 document.\n' + rules + '\n' +
        'Edit ONLY page ' + currentPage + ' (marked TARGET). The previous and next pages are ' +
        'read-only context: never rewrite, repeat or move their content.\n' +
        'COHERENCE RULES: keep the edited page relevant to its neighbours — continue the topic, ' +
        'terminology, notation, heading/section numbering, list and question numbering, difficulty ' +
        'and writing style exactly where the previous page leaves off, and end so the next page ' +
        'still follows naturally. Do not introduce a new topic that breaks the flow, do not repeat ' +
        'what the previous page already covered, and do not steal content that belongs to the next page.\n' +
        'Preserve every fact, number, formula, table value and useful visual on the target page ' +
        'unless the user explicitly asks to change it. Keep roughly the same length so pagination ' +
        'stays stable unless the user asks for more or less.\n' +
        'Return ONLY JSON: {"action":"update_page","page_number":' + currentPage +
        ',"new_html":"<complete HTML of page ' + currentPage + '>","chat_summary":"<one short sentence>"}.\n' +
        'Return valid JSON only. Do not use markdown fences.';
      var result = await callAIAPI([
        { role: 'system', content: system },
        { role: 'user', content: 'USER EDIT REQUEST:\n' + request +
          '\n\nTARGET PAGE: ' + currentPage + ' of ' + ctx.totalPages +
          '\n\nPAGE CONTEXT (previous + target + next):\n' + ctx.contextString }
      ], { forceJson: true, modelsUsedSet: new Set(), maxTokens: undefined });
      var parsed = typeof safeParseAIJson === 'function' ? safeParseAIJson(result.content, null) : null;
      if (!parsed && typeof attemptRepairAndParse === 'function') parsed = attemptRepairAndParse(result.content);
      var updates = typeof _normalizeFastEditUpdates === 'function'
        ? _normalizeFastEditUpdates(parsed, [currentPage], result.content) : null;
      if (!updates || !updates.length || !updates[0].new_html) {
        throw new Error(result.finishReason && /length|max/i.test(result.finishReason)
          ? t('AI-এর উত্তর মাঝপথে কেটে গেছে, আরেকবার চেষ্টা করো।')
          : t('AI-এর উত্তরটা পেজে বসানো গেল না, আরেকবার চেষ্টা করো।'));
      }
      if (window.HISTORY && HISTORY.saveState) HISTORY.saveState();
      var applied = updateSpecificPageByNumber(currentPage, updates[0].new_html);
      if (!applied) throw new Error(t('পেজটা বদলানো গেল না, ডকুমেন্ট অপরিবর্তিত আছে।'));
      var container = document.getElementById('document-view-container');
      if (container) {
        if (typeof processMathEquationsInContainer === 'function') processMathEquationsInContainer(container);
        if (typeof renderAllKatexVisuals === 'function') renderAllKatexVisuals(container);
      }
      if (typeof invalidatePDFPreviewCache === 'function') invalidatePDFPreviewCache();
      lastSummary = (parsed && parsed.chat_summary) || (currentPage + ' ' + t('নম্বর পেজ বদলে দিলাম।'));
      var done = modal.querySelector('.pae-done');
      done.textContent = lastSummary;
      done.hidden = false;
      modal.querySelector('.pae-undo').hidden = false;
      modal.querySelector('.pae-input').value = '';
      toast(lastSummary);
      scheduleSync();
    } catch (e) {
      var msg = String((e && e.message) || e || '');
      if (/api key|no model|not configured|key/i.test(msg) && msg.length < 160) {
        msg = t('আগে API key বসাও: সেটিংস → API key → key বসিয়ে Save করো।');
      }
      setError(msg || t('বদলানো গেল না, আরেকবার চেষ্টা করো।'));
    } finally {
      setBusy(false);
    }
  }
  function init() {
    var container = document.getElementById('document-view-container');
    if (!container) { setTimeout(init, 400); return; }
    container.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('resize', scheduleSync);
    if (window.MutationObserver) {
      new MutationObserver(scheduleSync).observe(container, { childList: true, subtree: false });
      var area = document.getElementById('preview-content-area');
      if (area) new MutationObserver(scheduleSync).observe(area, { attributes: true, subtree: true, attributeFilter: ['style', 'class'] });
    }
    setInterval(scheduleSync, 1500); // tab switches / late pagination
    scheduleSync();
  }
  window.paperlyOpenPageAIEdit = openModal;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
