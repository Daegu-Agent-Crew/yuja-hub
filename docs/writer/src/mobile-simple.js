/* Preview-only presentation adapter; writing actions still use the original app. */
(function () {
  'use strict';
  const app = window.__aiw;
  if (!app) return;
  const $ = id => document.getElementById(id);
  const studio = app.studio;
  const menu = $('simple-menu');
  const chat = $('messenger-pane');
  const chatBody = $('chat-body');
  const chatToggle = $('chat-toggle');
  const materialModal = $('materials-modal');
  let headingEdit = null;
  function finishHeading(cancel = false, focus = false) {
    if (!headingEdit) return;
    const {input, title, button, session, section} = headingEdit;
    headingEdit = null;
    const value = input.value.trim();
    if (!cancel && value && app.store.session === session && session.sections.includes(section)) {
      section.heading = value;
      app.save();
      studio.renderOutline(session);
      studio.renderDrawer(session);
      studio.renderStats(session);
    }
    button.textContent = section.heading;
    button.setAttribute('aria-label', section.heading + ' 제목 수정');
    title.replaceChildren(button);
    if (focus) button.focus({preventScroll:true});
  }
  function editableHeading(title, session) {
    const section = session.sections.find(item => item.id === title.dataset.sec);
    if (!section) return;
    delete title.dataset.act;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'section-title-button';
    button.textContent = section.heading;
    button.setAttribute('aria-label', section.heading + ' 제목 수정');
    button.title = '눌러서 제목 수정';
    title.replaceChildren(button);
    button.addEventListener('click', () => {
      finishHeading();
      const input = document.createElement('input');
      input.type = 'text'; input.className = 'section-title-input';
      input.value = section.heading;
      input.setAttribute('aria-label', '섹션 제목');
      input.enterKeyHint = 'done';
      headingEdit = {input, title, button, session, section};
      title.replaceChildren(input);
      input.addEventListener('blur', () => finishHeading());
      input.addEventListener('keydown', event => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault(); event.stopPropagation();
          finishHeading(event.key === 'Escape', true);
        }
      });
      input.focus({preventScroll:true}); input.select();
    });
  }
  // Keep the existing action elements and their bound references after each
  // manuscript render, but place them after the final paragraph in its scroller.
  const manuscriptActions = document.querySelector('.live-actions');
  const renderSheet = studio.renderSheet;
  studio.renderSheet = function (session) {
    finishHeading();
    const top = $('live-sheet').scrollTop;
    renderSheet.call(this, session);
    $('live-sheet').querySelectorAll('.sec-title').forEach(title => editableHeading(title, session));
    $('live-sheet').appendChild(manuscriptActions);
    if (session.sections?.length) $('live-sheet').scrollTop = top;
  };
  let chatOpen = !['draft', 'review', 'done'].includes(app.store.session.stage);
  let messageCount = app.store.session.messages.length;
  function syncChatPeek() {
    const messages = app.store.session.messages;
    const latest = [...messages].reverse().find(message => message.text?.trim());
    $('chat-peek').textContent = latest ? latest.text.replace(/\s+/g, ' ').trim() : '';
  }
  function syncChat() {
    chat.classList.toggle('chat-collapsed', !chatOpen);
    chatBody.hidden = !chatOpen;
    chatToggle.setAttribute('aria-expanded', String(chatOpen));
    chatToggle.setAttribute('aria-label', chatOpen ? '지난 대화 접기' : '지난 대화 펼치기');
    if (chatOpen) $('chat-unread').hidden = true;
    syncChatPeek();
  }
  chatToggle.addEventListener('click', () => {
    chatOpen = !chatOpen;
    syncChat();
    if (chatOpen) {
      const input = $('composer-input');
      input.style.height = 'auto';
      input.style.height = Math.max(38, Math.min(110, input.scrollHeight)) + 'px';
      $('timeline').scrollTop = $('timeline').scrollHeight;
    }
  });
  new MutationObserver(() => {
    const count = app.store.session.messages.length;
    if (!chatOpen && count > messageCount) $('chat-unread').hidden = false;
    messageCount = count;
    syncChatPeek();
  }).observe($('timeline'), {childList:true, subtree:true, characterData:true});
  function syncMode() {
    $('progress-toggle').setAttribute('aria-checked', String(app.store.session.mode === 'auto'));
  }
  $('progress-toggle').addEventListener('click', () => {
    $(app.store.session.mode === 'auto' ? 'mode-control' : 'mode-auto').click();
    syncMode();
  });
  $('progress-toggle').addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    $(e.key === 'ArrowRight' ? 'mode-auto' : 'mode-control').click();
    syncMode();
  });
  new MutationObserver(syncMode).observe($('mode-auto'), {attributes:true,attributeFilter:['class']});
  syncMode();
  // Use the same font and title header for both topic states.
  const renderMeta = studio.renderMeta;
  studio.renderMeta = function (session) {
    renderMeta.call(this, session);
    const kicker = $('meta-strip').querySelector('.ms-kicker');
    if (kicker) kicker.remove();
    const toggle = $('meta-strip').querySelector('.meta-sum');
    if (toggle) toggle.setAttribute('aria-label', '주제 ' + (session.meta.open ? '접기' : '펼치기'));
  };
  // Match the actual topic header, including wrapped titles and viewport changes.
  new ResizeObserver(() => {
    const header = $('meta-strip').querySelector('.meta-sum');
    const height = header?.getBoundingClientRect().height;
    if (height) $('workspace').style.setProperty('--folded-region-height', height + 'px');
  }).observe($('meta-strip'));
  const renderOutline = studio.renderOutline;
  studio.renderOutline = function (session) {
    const top = $('outline-bar').scrollTop;
    renderOutline.call(this, session);
    $('outline-bar').scrollTop = top;
    $('btn-outline').setAttribute('aria-expanded', String(this.state.outlineOpen));
    $('btn-outline').setAttribute('aria-label', this.state.outlineOpen ? '목차 접기' : '목차 펼치기');
    $('outline-peek').textContent = (session.sections || []).map((section, i) => (i + 1) + ' ' + section.heading).join('　·　');
  };
  // Keep the existing material controls, arranged as a management sheet like My Context.
  const renderDrawer = studio.renderDrawer;
  studio.renderDrawer = function (session) {
    const wasOpen = !materialModal.classList.contains('hidden');
    const oldBody = $('materials-drawer').querySelector('.sheet-body');
    const top = oldBody ? oldBody.scrollTop : 0;
    renderDrawer.call(this, session);
    materialModal.classList.toggle('hidden', !this.state.drawerOpen);
    if (!this.state.drawerOpen) {
      if (wasOpen && materialModal.contains(document.activeElement)) menu.querySelector('summary').focus();
      return;
    }
    const drawer = $('materials-drawer');
    const head = drawer.querySelector('.drawer-head');
    head.className = 'sheet-head';
    const title = document.createElement('h2');
    title.id = 'materials-title'; title.textContent = '참고 자료';
    head.querySelector('b').replaceWith(title);
    const count = head.querySelector('.drawer-count');
    const close = head.querySelector('[data-act="mat-close"]');
    close.className = 'x'; close.setAttribute('aria-label', '참고 자료 닫기');
    const body = document.createElement('div'); body.className = 'sheet-body';
    body.appendChild(count);
    const foot = drawer.querySelector('.mat-foot');
    Array.from(drawer.children).filter(node => node !== head && node !== foot).forEach(node => body.appendChild(node));
    drawer.insertBefore(body, foot);
    body.scrollTop = top;
    if (!wasOpen) close.focus();
  };
  // The sheet lives outside the manuscript, so retain its original delegated actions.
  ['click','input','keydown'].forEach((event, i) => {
    materialModal.addEventListener(event, e => studio[['onClick','onInput','onKey'][i]](e));
  });
  materialModal.addEventListener('click', e => {
    if (e.target === materialModal) { studio.state.drawerOpen = false; studio.renderDrawer(app.store.session); }
  });
  document.addEventListener('keydown', e => {
    if (materialModal.classList.contains('hidden') || !$('feedback-modal').classList.contains('hidden') || !$('source-modal').classList.contains('hidden')) return;
    if (e.key === 'Escape') {
      studio.state.drawerOpen = false; studio.renderDrawer(app.store.session);
      menu.querySelector('summary').focus();
    }
    if (e.key === 'Tab') {
      const nodes = Array.from(materialModal.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),a[href]')).filter(n => n.getClientRects().length);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  menu.addEventListener('click', e => { if (e.target.closest('button,a')) menu.open = false; });
  document.addEventListener('click', e => { if (!menu.contains(e.target)) menu.open = false; });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  new MutationObserver(() => {
    if ($('workspace').classList.contains('hidden')) { chatOpen = true; syncChat(); }
  }).observe($('workspace'), {attributes:true,attributeFilter:['class']});
  function viewport() {
    const vv = window.visualViewport;
    const keyboard = innerWidth < 900 && vv && innerHeight - vv.height > 120;
    document.body.style.height = keyboard ? vv.height + 'px' : '';
  }
  if (window.visualViewport) window.visualViewport.addEventListener('resize', viewport);
  window.addEventListener('pagehide', () => { finishHeading(); app.save(); });
  syncChat();
  studio.render();
})();
