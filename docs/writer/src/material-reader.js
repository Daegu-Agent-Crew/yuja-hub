/* Preview-only source reader. Remote HTML is never inserted into the document. */
(function () {
  'use strict';
  const app = window.__aiw;
  if (!app) return;
  const $ = id => document.getElementById(id);
  const studio = app.studio, modal = $('source-modal');
  const cache = new Map();
  const nativeRequests = new Map();
  window.__androidMaterialSourceResult = (id, payload) => {
    const request = nativeRequests.get(id);
    if (!request) return;
    try {
      const data = JSON.parse(payload);
      if (data.error || !data.text) throw new Error(data.error || '원문이 없습니다.');
      request.finish(null, data);
    } catch (error) { request.finish(error); }
  };
  async function readSource(url, signal) {
    if (typeof window.AndroidApp?.readMaterialSource === 'function') {
      return new Promise((resolve, reject) => {
        if (signal.aborted) { reject(new Error('취소되었습니다.')); return; }
        const pending = window.AndroidApp.readMaterialSource(url);
        if (!pending.startsWith('pending:')) { reject(new Error(pending)); return; }
        const id = pending.slice(8);
        const abort = () => finish(new Error('취소되었습니다.'));
        const finish = (error, data) => {
          nativeRequests.delete(id); signal.removeEventListener('abort', abort);
          if (error) reject(error); else resolve(data);
        };
        nativeRequests.set(id, {finish});
        signal.addEventListener('abort', abort, {once:true});
      });
    }
    const response = await fetch('/api/material-source', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({url}), signal
    });
    const data = await response.json();
    if (!response.ok || !data.text) throw new Error(data.error || '원문을 불러오지 못했습니다.');
    return data;
  }
  let current = null, controller = null, selected = '', returnFocus = null;
  function syncSelection() {
    const footer = $('materials-drawer').querySelector('.mat-foot');
    if (!footer) return;
    let count = footer.querySelector('.material-selection-count');
    if (!count) {
      count = document.createElement('span');
      count.className = 'material-selection-count';
      count.setAttribute('role', 'status');
      footer.prepend(count);
    }
    count.textContent = WC.checkedMaterials(app.store.session.materials || []).length + '개 선택';
    footer.querySelector('[data-act="insert-weave"]').textContent = '맥락에 맞게';
    footer.querySelector('[data-act="insert-quote"]').textContent = '원문 그대로';
  }
  const onClick = studio.onClick;
  studio.onClick = function (event) {
    onClick.call(this, event);
    if (event.target.closest('[data-act="mat-check"]')) syncSelection();
  };
  const renderDrawer = studio.renderDrawer;
  studio.renderDrawer = function (session) {
    renderDrawer.call(this, session);
    $('materials-drawer').querySelectorAll('label.mat-card').forEach(label => {
      const card = document.createElement('div');
      card.className = label.className;
      while (label.firstChild) card.appendChild(label.firstChild);
      label.replaceWith(card);
      card.querySelector('[data-act="mat-edit"]')?.remove();
      const checkbox = card.querySelector('.mat-check');
      const content = card.querySelector('.mat-main');
      checkbox.setAttribute('aria-label', content.querySelector('.mat-title').textContent + ' 선택');
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'material-open';
      button.dataset.sourceId = checkbox.dataset.mat;
      button.setAttribute('aria-haspopup', 'dialog');
      content.replaceWith(button); button.appendChild(content);
    });
    syncSelection();
  };
  function mode() { return modal.querySelector('[name="source-mode"]:checked').value; }
  function selectMode(value) { modal.querySelector('[name="source-mode"][value="' + value + '"]').checked = true; }
  function updateLength() {
    const length = Array.from($('source-extract').value.trim()).length;
    $('source-length').textContent = length + ' / 300자';
    $('source-error').textContent = length > 300 ? '자료 한 건에는 최대 300자를 담습니다. 가져올 부분을 조금 줄여 주세요.' : '';
    $('source-apply').disabled = !length || length > 300 || !$('source-title').value.trim();
  }
  function showSource(text, note) {
    $('source-text').value = text;
    $('source-text').placeholder = text ? '' : '표시할 원문이 없습니다.';
    $('source-status').textContent = note;
  }
  function close() {
    if (controller) controller.abort();
    controller = null; current = null;
    modal.classList.add('hidden');
    if (returnFocus && returnFocus.isConnected) returnFocus.focus();
    else $('materials-drawer').querySelector('.x')?.focus();
  }
  async function open(id, trigger) {
    const material = app.store.session.materials.find(item => item.id === id);
    if (!material) return;
    if (controller) controller.abort();
    controller = new AbortController();
    const requestController = controller;
    const signal = controller.signal;
    current = {id, summary:material.snippet || '', url:material.url || ''};
    returnFocus = trigger;
    selected = '';
    $('source-title').value = material.title;
    $('source-tags').value = (material.tags || []).join(', ');
    $('source-delete').dataset.mat = id;
    $('source-extract').value = current.summary;
    $('source-paste').open = false;
    $('source-paste-text').value = '';
    selectMode('summary'); updateLength();
    const link = $('source-link');
    link.hidden = !/^https?:\/\//i.test(current.url);
    if (link.hidden) link.removeAttribute('href'); else link.href = current.url;
    modal.classList.remove('hidden');
    modal.querySelector('.sheet-body').scrollTop = 0;
    $('source-close').focus();
    if (!current.url) {
      showSource('', material.kind === 'ai' ? 'AI 생성 자료로 연결된 외부 원문이 없습니다. 현재 요약을 사용하거나 직접 원문을 붙여넣으세요.' : '이 자료에는 원문 링크가 없습니다. 원문을 붙여넣으면 원하는 부분을 추출할 수 있습니다.');
      $('source-paste').open = true;
      return;
    }
    if (cache.has(current.url)) { showSource(cache.get(current.url), '원문에서 가져올 부분을 선택하세요.'); return; }
    showSource('', '원문을 불러오는 중…');
    const timeout = setTimeout(() => requestController.abort(), 16000);
    try {
      const data = await readSource(current.url, signal);
      if (signal.aborted || controller !== requestController || !current || current.id !== id) return;
      cache.set(current.url, data.text);
      showSource(data.text, '원문에서 가져올 부분을 선택하세요.');
    } catch (error) {
      if (controller !== requestController || !current || current.id !== id) return;
      showSource('', '원문을 불러오지 못했습니다. 원문 사이트에서 내용을 복사해 아래에 붙여넣거나 현재 요약을 사용하세요.');
      $('source-paste').open = true;
    } finally { clearTimeout(timeout); }
  }
  $('materials-drawer').addEventListener('click', event => {
    const button = event.target.closest('[data-source-id]');
    if (button) open(button.dataset.sourceId, button);
  });
  $('source-text').addEventListener('select', () => {
    const text = $('source-text');
    // A delayed selection event on blur must not undo a user's summary choice.
    if (document.activeElement !== text) return;
    const selection = text.value.slice(text.selectionStart, text.selectionEnd).trim();
    if (!selection) return;
    selected = selection;
    selectMode('selection');
    $('source-extract').value = selected;
    updateLength();
  });
  modal.querySelectorAll('[name="source-mode"]').forEach(radio => radio.addEventListener('change', () => {
    $('source-extract').value = mode() === 'selection' ? selected : current.summary;
    updateLength();
  }));
  $('source-use-paste').addEventListener('click', () => {
    const text = $('source-paste-text').value.trim();
    if (!text) return;
    if (controller) controller.abort();
    controller = null;
    showSource(text, '직접 붙여넣은 원문입니다. 가져올 부분을 선택하세요.');
    $('source-paste').open = false;
    $('source-text').focus();
  });
  $('source-extract').addEventListener('input', updateLength);
  $('source-title').addEventListener('input', updateLength);
  $('source-apply').addEventListener('click', () => {
    if (!current || $('source-apply').disabled) return;
    const session = app.store.session;
    session.materials = WC.updateMaterial(session.materials, current.id, {
      title:$('source-title').value, snippet:$('source-extract').value, tags:$('source-tags').value
    });
    const material = session.materials.find(item => item.id === current.id);
    if (material?.saved) studio.setLibrary(WC.saveToLibrary(studio.library(), material));
    app.save();
    studio.renderDrawer(session);
    close();
  });
  $('source-close').addEventListener('click', close);
  $('source-cancel').addEventListener('click', close);
  $('source-delete').addEventListener('click', event => {
    if (!current) return;
    studio.onClick(event);
    close();
  });
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  // Capture Escape so the existing app does not also close the underlying list.
  document.addEventListener('keydown', e => {
    if (modal.classList.contains('hidden') || !$('feedback-modal').classList.contains('hidden')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
    if (e.key === 'Tab') {
      const nodes = Array.from(modal.querySelectorAll('button:not(:disabled),input,textarea,a[href],summary')).filter(n => n.getClientRects().length);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }, true);
  studio.renderDrawer(app.store.session);
})();
