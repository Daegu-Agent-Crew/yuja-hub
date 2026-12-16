/*──────────────────────────────────────────────────────────────
  app.js — v3.0 화면: 스타터 홈 + 라이브 원고 분할 + 메신저

  흐름
    스타터   한 줄 + 포맷 칩 4종 → 즉시 분할 화면 + 목차 뼈대
    ① 목차   목차 확정 / 다시 짜기            (Control·Auto 공통 게이트)
    ② 초안   테제·답 고르기 → 섹션 채우기     (Control 은 여기서 멈춤)
    ③ 퇴고   10% 덜어내기 → 확정              (Auto 는 승인 뒤 한 번에)
    라이브   문단 탭 지시 · 커서 핀 + 자료 삽입 · Diff [유지]/[되돌리기]
──────────────────────────────────────────────────────────────*/
(function () {
  "use strict";

  const WC = window.WC;
  const Agent = window.Agent;
  const Research = window.Research || null;
  const Gemini = window.Gemini;
  const GH = window.GitHubIssues;
  const Studio = window.Studio;

  if (!WC || !Agent || !Gemini || !GH || !Studio) {
    const box = document.getElementById("boot-error");
    if (box) {
      box.classList.remove("hidden");
      box.textContent = "앱 스크립트를 불러오지 못했습니다. 페이지를 새로고침해 주세요.";
    }
    return;
  }

  const LS_KEY = WC.LS_KEY;
  const $ = function (id) { return document.getElementById(id); };

  const el = {
    home: $("home"),
    workspace: $("workspace"),
    homeLine: $("home-line"),
    homeForm: $("home-form"),
    formatChips: $("format-chips"),
    homeDemo: $("home-demo"),
    homeResume: $("home-resume"),
    messenger: $("messenger-pane"),
    live: $("live-pane"),
    splitter: $("splitter"),
    timeline: $("timeline"),
    quickChips: $("quick-chips"),
    input: $("composer-input"),
    send: $("send"),
    mic: $("mic"),
    micLive: $("mic-live"),
    conn: $("conn-line"),
    brandSub: $("brand-sub"),
    toasts: $("toasts"),
    meta: $("meta-strip"),
    outline: $("outline-bar"),
    sheet: $("live-sheet"),
    drawer: $("materials-drawer"),
    matCount: $("mat-count"),
    stats: $("live-stats"),
    btnOutline: $("btn-outline"),
    btnMaterials: $("btn-materials"),
    btnLiveBig: $("btn-live-big"),
    btnChatBig: $("btn-chat-big"),
    modeControl: $("mode-control"),
    modeAuto: $("mode-auto"),
    msgStatus: $("msg-status"),
    liveActions: document.querySelector(".live-actions"),
    vaultModal: $("vault-modal"),
    settingsModal: $("settings-modal"),
    draftsModal: $("drafts-modal"),
    vaultRole: $("vault-role"),
    vaultProjects: $("vault-projects"),
    vaultAudience: $("vault-audience"),
    vaultGitStatus: $("vault-git-status"),
    vaultGitList: $("vault-git-list"),
    vaultStyleCount: $("vault-style-count"),
    vaultStyleList: $("vault-style-list"),
    vaultArticles: $("vault-articles"),
    vaultMemos: $("vault-memo-list"),
    vaultMemoInput: $("vault-memo-input"),
    vaultMemoCount: $("vault-memo-count"),
    setGemini: $("set-gemini"),
    setModel: $("set-model"),
    setModelCustom: $("set-model-custom"),
    setPat: $("set-pat"),
    setRepo: $("set-repo"),
    setLabel: $("set-label"),
    setStyleLabel: $("set-style-label"),
    setSoul: $("set-soul"),
    setDemo: $("set-demo"),
    setGrounding: $("set-grounding"),
    testGeminiResult: $("test-gemini-result"),
    testGithubResult: $("test-github-result"),
    draftsList: $("drafts-list"),
    draftsStatus: $("drafts-status"),
    draftsRepo: $("drafts-repo"),
    draftsAll: $("drafts-all")
  };

  /* ═══════════ 저장소 ═══════════ */

  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      const vault = WC.normalizeVault(data.vault);
      const session = WC.mergeSession(WC.newSession(), data.session);
      return { settings: WC.normalizeSettings(data.settings), session: session, vault: vault };
    } catch (e) { return null; }
  }

  const store = load() || {
    settings: WC.defaultSettings(),
    session: WC.newSession(),
    vault: WC.emptyVault()
  };

  if (!store.vault.style.principles.length && store.settings.styleProfile.length) {
    store.vault.style.principles = store.settings.styleProfile.slice(0, 12);
    store.vault.style.at = new Date().toISOString();
  }

  const storageOK = (function () {
    try {
      localStorage.setItem("__aiw_probe", "1");
      localStorage.removeItem("__aiw_probe");
      return true;
    } catch (e) { return false; }
  })();

  function saveNow() {
    store.session.updatedAt = new Date().toISOString();
    if (!storageOK) return;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        v: WC.STORE_VERSION,
        settings: store.settings,
        session: store.session,
        vault: store.vault
      }));
    } catch (e) { toast("자동 저장 실패(용량 부족?)", "err"); }
  }

  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  }

  const ui = {
    busy: false,
    ratio: WC.clampRatio(store.session.split && store.session.split.ratio),
    lastCtx: null,
    recognition: null
  };

  const DEFAULT_TOPICS = {
    threads: "어제 리뷰에서 LGTM만 세 번 누르고 나왔다",
    blog: "어제 리뷰에서 LGTM만 세 번 누르고 나왔다",
    ebook: "이번 주 작업에서 배운 것",
    newsletter: "이번 주 AI 도구 소식 세 건"
  };

  function isDemo() { return WC.isDemo(store.settings); }

  /* ═══════════ 작은 도구 ═══════════ */

  function h(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  /* Gemini 호출을 한 번 감싼다 — 고른 모델이 막혀 대체 모델이 답했으면 한 번만 알려 준다. */
  const GeminiUI = {
    generate: async function (o) {
      const r = await Gemini.generate(o);
      if (r && r.fellBack && ui.fallbackNoted !== r.requested + ">" + r.model) {
        ui.fallbackNoted = r.requested + ">" + r.model;
        toast("‘" + r.requested + "’이(가) 막혀서 ‘" + r.model + "’로 대신 썼습니다. 설정에서 모델을 바꿀 수 있어요.", "", 4200);
      }
      return r;
    }
  };

  function toast(msg, kind, ms) {
    const d = h("div", "toast" + (kind ? " " + kind : ""), msg);
    el.toasts.appendChild(d);
    while (el.toasts.children.length > 3) el.toasts.firstElementChild.remove();
    setTimeout(function () {
      d.classList.add("out");
      setTimeout(function () { d.remove(); }, 220);
    }, ms || 3000);
  }

  function setBusy(btn, on, label) {
    if (!btn) return;
    if (on) {
      if (!btn.disabled) btn.dataset.label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = "";
      btn.appendChild(h("span", "spin"));
      if (label) btn.appendChild(document.createTextNode(" " + label));
    } else {
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    }
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return (d.getMonth() + 1) + "/" + d.getDate() + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  function findMsg(id) {
    for (let i = store.session.messages.length - 1; i >= 0; i--) {
      if (store.session.messages[i].id === id) return store.session.messages[i];
    }
    return null;
  }

  function msgIndex(id) {
    return store.session.messages.findIndex(function (m) { return m.id === id; });
  }

  function pushMsg(msg) { store.session.messages.push(msg); return msg; }

  function pushPending(text) {
    return pushMsg({
      id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      role: "agent", kind: "text", text: text, at: new Date().toISOString(), pending: true, card: null
    });
  }

  function removeMsg(id) {
    const i = msgIndex(id);
    if (i >= 0) store.session.messages.splice(i, 1);
  }

  function scrollBottom(force) {
    const t = el.timeline;
    const near = t.scrollHeight - t.scrollTop - t.clientHeight < 220;
    if (!force && !near) return;
    requestAnimationFrame(function () { t.scrollTop = t.scrollHeight; });
  }

  function autoGrow() {
    const t = el.input;
    if (!t) return;
    /* 숨은 화면(display:none)에서는 scrollHeight 가 0이라 2px 짜리 입력칸이 된다(v3.3.1 이전 버그).
       잴 수 없는 때는 직접 넣은 높이를 지우고 CSS 기본값으로 돌려 둔다. */
    if (!t.clientWidth) { t.style.height = ""; return; }
    /* 빈 칸은 언제나 한 줄 — 안내 문구가 두 줄로 접혀도 입력칸은 커지지 않는다(하단 여백). */
    if (!t.value) { t.style.height = ""; return; }
    t.style.height = "auto";
    const natural = t.scrollHeight + 2;
    t.style.height = Math.max(42, Math.min(natural, 132)) + "px";
  }

  function ctxFromVault(extra) {
    const v = store.vault;
    return Object.assign({
      demo: isDemo(),
      at: v.at,
      git: { at: v.git.at, login: v.git.login, repo: v.git.repo, items: v.git.items || [], error: v.git.error },
      news: { at: v.news.at, items: v.news.items || [], error: v.news.error },
      style: { at: v.style.at, principles: WC.uniq((v.style.principles || []).concat(store.settings.styleProfile || [])) },
      profile: v.profile
    }, extra || {});
  }

  function nativeSearch() {
    return !!(window.AndroidApp && typeof window.AndroidApp.searchWeb === "function");
  }

  /* ═══════════ 헤더·모드 ═══════════ */

  function updateConn() {
    const s = store.settings;
    const bits = [];
    if (isDemo()) bits.push("데모 모드 — 키 없이 전체 흐름 체험");
    else bits.push("Gemini · " + WC.resolveModel(s));
    const repo = GH.parseRepo(s.repo);
    if (s.ghPat && repo) bits.push("GitHub · " + repo.full);
    else bits.push("GitHub 미연결");
    const principles = WC.uniq((store.vault.style.principles || []).concat(s.styleProfile || [])).length;
    if (principles) bits.push("문체 원칙 " + principles);
    if (el.conn) el.conn.textContent = bits.join(" · ");
    if (el.brandSub) el.brandSub.textContent = (isDemo() ? "데모" : WC.resolveModel(s)) + " · v" + WC.VERSION;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", s.theme === "dark" ? "#171512" : "#f6f1e9");
    updateModeUI();
  }

  function updateModeUI() {
    const mode = store.session.mode === "auto" ? "auto" : "control";
    if (el.modeControl) el.modeControl.classList.toggle("on", mode === "control");
    if (el.modeAuto) el.modeAuto.classList.toggle("on", mode === "auto");
    if (el.msgStatus) {
      const stageName = { starter: "시작 전", outline: "① 목차", plan: "② 초안 준비", draft: "② 초안", review: "③ 퇴고", done: "완료" }[store.session.stage] || "";
      el.msgStatus.textContent = (mode === "auto" ? "Auto" : "Control") + (stageName ? " · " + stageName : "");
    }
  }

  /* ═══════════ 레이아웃·분할 ═══════════ */

  function isDesktop() {
    return window.matchMedia("(min-width: 900px)").matches;
  }

  /* 휴대폰에서 글자를 입력 중인지 — 화면이 낮아졌고(키보드) 작업 화면 안 입력칸에 초점이 있을 때.
     메신저 입력이면 "chat", 원고 쪽(문단 지시·각도 수정 등)이면 "live". */
  function phoneTypingFocus() {
    const vh = Math.min(window.innerHeight, window.visualViewport ? window.visualViewport.height : Infinity);
    if (isDesktop() || vh >= 600) return "";
    const a = document.activeElement;
    if (!a || !el.workspace.contains(a)) return "";
    const tag = (a.tagName || "").toLowerCase();
    const typing = tag === "textarea" || (tag === "input" && !/^(checkbox|radio|button|submit)$/i.test(a.type || "")) || a.isContentEditable;
    if (!typing) return "";
    return el.messenger.contains(a) ? "chat" : (el.live.contains(a) ? "live" : "");
  }

  function applySplit() {
    const r0 = WC.clampRatio(ui.ratio);
    ui.ratio = r0;
    const phone = !isDesktop();
    const wsOn = !el.workspace.classList.contains("hidden");
    const focus = phone ? phoneTypingFocus() : "";
    /* 휴대폰 작업 화면: 접속 줄 숨김·가장자리까지 쓰기. 입력 중이면 머리·보조 줄도 접는다. */
    document.body.classList.toggle("ws-phone", phone && wsOn);
    document.body.classList.toggle("ws-typing", !!focus && wsOn);
    const r = WC.focusRatio(r0, focus);
    const chat = 1 - r;
    const gap = "10px";
    if (!phone) {
      el.workspace.style.flexDirection = "row";
      el.messenger.style.flex = "0 0 calc(" + (chat * 100).toFixed(2) + "% - " + gap + ")";
      el.live.style.flex = "0 0 calc(" + (r * 100).toFixed(2) + "% - " + gap + ")";
      el.splitter.setAttribute("aria-orientation", "vertical");
      el.workspace.dataset.layout = "desktop";
    } else {
      el.workspace.style.flexDirection = "column-reverse";
      el.live.style.flex = "0 0 calc(" + (r * 100).toFixed(2) + "% - 5px)";
      el.messenger.style.flex = "0 0 calc(" + (chat * 100).toFixed(2) + "% - 5px)";
      el.splitter.setAttribute("aria-orientation", "horizontal");
      el.workspace.dataset.layout = "mobile";
    }
    el.btnLiveBig.classList.toggle("on", r0 > 0.62);
    el.btnChatBig.classList.toggle("on", r0 < 0.45);
  }

  /* 휴대폰은 목차 단계에만 목차 바를 펼치고, 단계가 바뀌면 다시 정한다(그 단계 안의 수동 토글은 존중). */
  function syncOutlineFold() {
    const stage = store.session.stage || "starter";
    if (ui.outlineStage === stage) return;
    ui.outlineStage = stage;
    if (!isDesktop()) Studio.state.outlineOpen = WC.outlineOpenByDefault(stage, true);
  }

  function wireSplit() {
    let dragging = false;
    function move(e) {
      if (!dragging) return;
      const rect = el.workspace.getBoundingClientRect();
      let r;
      if (isDesktop()) r = 1 - (e.clientX - rect.left) / Math.max(1, rect.width);
      else r = (rect.bottom - e.clientY) / Math.max(1, rect.height);
      ui.ratio = WC.clampRatio(r);
      store.session.split = { ratio: ui.ratio };
      applySplit();
    }
    el.splitter.addEventListener("pointerdown", function (e) {
      dragging = true;
      document.body.classList.add("dragging");
      try { el.splitter.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", function () {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("dragging");
      scheduleSave();
    });
    el.btnLiveBig.addEventListener("click", function () { setPreset("live"); });
    el.btnChatBig.addEventListener("click", function () { setPreset("chat"); });

    /* 화면 회전·창 크기 변경·키보드 올라옴/내려감, 입력칸 초점 이동 때마다 다시 나눈다. */
    let queued = false;
    function relayout() {
      if (queued) return;
      queued = true;
      const run = function () { queued = false; applySplit(); };
      if (window.requestAnimationFrame) window.requestAnimationFrame(run); else setTimeout(run, 16);
    }
    window.addEventListener("resize", relayout);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", relayout);
    document.addEventListener("focusin", relayout);
    document.addEventListener("focusout", function () { setTimeout(relayout, 60); });
  }

  function setPreset(kind) {
    const target = kind === "live" ? 0.74 : 0.32;
    const active = Math.abs(ui.ratio - target) < 0.03;
    ui.ratio = active ? 0.55 : target;
    store.session.split = { ratio: ui.ratio };
    applySplit();
    scheduleSave();
  }

  /* ═══════════ 홈 ↔ 작업 화면 ═══════════ */

  function renderFormatChips() {
    el.formatChips.innerHTML = "";
    WC.FORMATS.forEach(function (f) {
      const b = h("button", "format-chip");
      b.type = "button";
      b.dataset.act = "format";
      b.dataset.format = f.key;
      b.appendChild(h("span", "fc-icon", f.icon));
      b.appendChild(h("span", "fc-label", f.label));
      b.appendChild(h("span", "fc-hint", f.hint));
      el.formatChips.appendChild(b);
    });
  }

  function showHome() {
    el.home.classList.remove("hidden");
    el.workspace.classList.add("hidden");
    applySplit();
    el.homeResume.classList.toggle("hidden", !hasWork());
    updateConn();
  }

  function showWorkspace() {
    el.home.classList.add("hidden");
    el.workspace.classList.remove("hidden");
    applySplit();
    updateConn();
    /* 숨은 동안 잰 높이는 믿을 수 없다 — 보이자마자 다시 잰다. */
    autoGrow();
  }

  function hasWork() {
    const s = store.session;
    return (s.sections || []).length > 0 || (s.messages || []).length > 0 || !!WC.articleText(s);
  }

  /* ═══════════ 타임라인 렌더 ═══════════ */

  function render() {
    renderTimeline();
    syncOutlineFold();
    Studio.render();
    updateModeUI();
    renderQuickChips();
  }

  function renderTimeline() {
    el.timeline.innerHTML = "";
    if (!store.session.messages.length) el.timeline.appendChild(introNode());
    store.session.messages.forEach(function (m) { renderMessage(m); });
    if (ui.busy) {
      const row = h("div", "msg agent");
      row.appendChild(h("div", "avatar", "🖊️"));
      const st = h("div", "stack");
      const b = h("div", "bubble");
      const t = h("span", "typing");
      t.appendChild(h("i")); t.appendChild(h("i")); t.appendChild(h("i"));
      b.appendChild(t);
      st.appendChild(b);
      row.appendChild(st);
      el.timeline.appendChild(row);
    }
    scrollBottom();
  }

  function introNode() {
    const row = h("div", "msg agent");
    row.appendChild(h("div", "avatar", "🖊️"));
    const st = h("div", "stack");
    st.appendChild(h("div", "bubble", "한 줄만 던지면 됩니다. 목차부터 세우고, 원고는 옆에서 자랍니다."));
    const card = h("div", "card");
    const top = h("div", "card-top");
    top.appendChild(h("div", "card-kicker", "이 편집자가 하는 일"));
    const chips = h("div", "chips detail");
    [
      "📑 목차 3~5섹션 — 순서·추가·삭제, 섹션 점프",
      "✍️ 섹션 단위로 채우고, 문단을 눌러 그 자리에서 지시",
      "📚 조사 자료 + Context Vault 메모를 커서에 녹여 넣기",
      "🟦 바뀐 문단만 Diff — 유지 / 되돌리기",
      "⚙️ Control 은 단계마다 확인, Auto 는 한 번에"
    ].forEach(function (t) { chips.appendChild(h("span", "chip", t)); });
    top.appendChild(chips);
    card.appendChild(top);
    const sub = h("p", "card-sub", isDemo()
      ? "지금은 데모입니다. 조사·목차·본문·퇴고까지 시뮬레이션해서 전 흐름을 보여 드립니다."
      : "Gemini · GitHub가 연결되어 있습니다. 첫 줄을 던져 보세요.");
    top.appendChild(sub);
    const foot = h("div", "card-foot");
    const b = h("button", "btn small", "🧠 내 맥락 채우기");
    b.type = "button";
    b.dataset.act = "open-vault";
    foot.appendChild(b);
    card.appendChild(foot);
    st.appendChild(card);
    row.appendChild(st);
    return row;
  }

  function renderMessage(m) {
    const row = h("div", "msg " + (m.role === "user" ? "user" : "agent"));
    if (m.role === "agent") row.appendChild(h("div", "avatar", "🖊️"));
    const stack = h("div", "stack");

    if (m.pending) {
      const b = h("div", "bubble");
      const t = h("span", "typing");
      t.appendChild(h("i")); t.appendChild(h("i")); t.appendChild(h("i"));
      b.appendChild(t);
      if (m.text) b.appendChild(document.createTextNode(" " + m.text));
      stack.appendChild(b);
      row.appendChild(stack);
      el.timeline.appendChild(row);
      return;
    }

    if (m.text) {
      if (m.kind === "note") stack.appendChild(noteCard(m));
      else stack.appendChild(h("div", "bubble", m.text));
    }
    if (m.kind === "plan" && m.card) stack.appendChild(planCard(m));
    else if (m.kind === "outline" && m.card) stack.appendChild(outlineCard(m));
    else if (m.kind === "gate" && m.card) stack.appendChild(gateCard(m));
    else if (m.kind === "suggest" && m.card) stack.appendChild(suggestCard(m));
    else if (m.kind === "learn" && m.card) stack.appendChild(learnCard(m));
    else if (m.kind === "article" && m.card) stack.appendChild(articleCard(m));
    else if (m.kind === "draft" && m.card) stack.appendChild(legacyDraftCard(m));
    if (!stack.children.length) stack.appendChild(h("div", "bubble", m.text || ""));
    row.appendChild(stack);
    el.timeline.appendChild(row);
  }

  function noteCard(m) {
    const card = h("div", "card");
    const top = h("div", "card-top");
    top.appendChild(h("div", "card-kicker", "안내"));
    top.appendChild(h("p", "card-sub", m.text));
    card.appendChild(top);
    if (m.card && m.card.retry) {
      const foot = h("div", "card-foot");
      const b = h("button", "btn primary small", "↻ 다시 시도");
      b.type = "button";
      b.dataset.act = "retry";
      b.dataset.msg = m.id;
      foot.appendChild(b);
      card.appendChild(foot);
    }
    return card;
  }

  function chipsRow(chips) {
    const wrap = h("div", "chips");
    (chips || []).forEach(function (c) {
      const chip = h("span", "chip" + (c.ok === false ? " off" : ""));
      chip.appendChild(document.createTextNode((c.icon ? c.icon + " " : "") + c.label));
      if (c.meta) chip.appendChild(document.createTextNode(" · " + WC.clip(c.meta, 44)));
      chip.title = (c.label || "") + (c.meta ? " — " + c.meta : "");
      wrap.appendChild(chip);
    });
    return wrap;
  }

  /* ── 계획 카드 (테제·경험 질문) ── */

  function planCard(m) {
    const card = m.card;
    const wrap = h("div", "card plan");
    wrap.dataset.msg = m.id;

    const top = h("div", "card-top");
    top.appendChild(h("div", "card-kicker", "테제와 경험 · 2단계 준비"));
    top.appendChild(chipsRow(card.chips));
    if (card.summary) top.appendChild(h("p", "card-sub", card.summary));
    wrap.appendChild(top);

    const theses = h("div", "theses");
    (card.theses || []).forEach(function (t) {
      const b = h("button", "thesis" + (card.selected === t.label ? " on" : ""));
      b.type = "button";
      b.dataset.act = "thesis";
      b.dataset.msg = m.id;
      b.dataset.label = t.label;
      b.appendChild(h("span", "t-label", t.label));
      b.appendChild(h("span", "t-text", t.thesis));
      if (t.why) b.appendChild(h("span", "t-why", t.why));
      theses.appendChild(b);
    });
    wrap.appendChild(theses);

    (card.questions || []).forEach(function (q, qi) {
      const box = h("div", "q");
      box.appendChild(h("div", "q-text", q.q));
      const row = h("div", "choice-row");
      (q.choices || []).forEach(function (c, ci) {
        const b = h("button", "choice" + (c.checked ? " on" : ""), c.text);
        b.type = "button";
        b.dataset.act = "choice";
        b.dataset.msg = m.id;
        b.dataset.q = String(qi);
        b.dataset.choice = String(ci);
        row.appendChild(b);
      });
      box.appendChild(row);
      const input = h("input", "oneline");
      input.type = "text";
      input.placeholder = "직접 한 줄 (선택)";
      input.value = q.answer || "";
      input.dataset.act = "q-answer";
      input.dataset.msg = m.id;
      input.dataset.q = String(qi);
      input.autocomplete = "off";
      box.appendChild(input);
      wrap.appendChild(box);
    });

    const noteLine = h("input", "oneline");
    noteLine.type = "text";
    noteLine.placeholder = "덧붙일 한 줄 (선택) — 예: 어제 커밋한 그 버그";
    noteLine.value = card.note || "";
    noteLine.dataset.act = "plan-note";
    noteLine.dataset.msg = m.id;
    noteLine.autocomplete = "off";
    wrap.appendChild(noteLine);

    const foot = h("div", "card-foot");
    foot.appendChild(h("span", "stats", card.reader ? "독자: " + card.reader : ""));
    foot.appendChild(h("span", "spacer"));
    const btn = h("button", "btn primary", "✦ 본문 채우기");
    btn.type = "button";
    btn.dataset.act = "build-draft";
    btn.dataset.msg = m.id;
    btn.disabled = !card.selected;
    foot.appendChild(btn);
    wrap.appendChild(foot);
    return wrap;
  }

  /* ── 목차 카드 ── */

  function outlineCard(m) {
    const c = m.card || {};
    const wrap = h("div", "card outline-card");
    wrap.dataset.msg = m.id;
    const top = h("div", "card-top");
    top.appendChild(h("div", "card-kicker", "목차 · 1단계"));
    if (c.angle) top.appendChild(h("p", "card-sub", "각도 — " + c.angle));
    wrap.appendChild(top);

    const list = h("ol", "oc-list");
    (c.sections || []).forEach(function (s) {
      const li = h("li", "oc-item");
      li.appendChild(h("b", "oc-head", s.heading));
      if (s.brief) li.appendChild(h("span", "oc-brief", s.brief));
      list.appendChild(li);
    });
    wrap.appendChild(list);

    const foot = h("div", "card-foot");
    foot.appendChild(h("span", "stats", (c.sections || []).length + "섹션 · " + (c.mode === "auto" ? "Auto — 승인 뒤 한 번에" : "Control — 단계마다 확인")));
    foot.appendChild(h("span", "spacer"));
    const ok = h("button", "btn primary", "이 목차로");
    ok.type = "button";
    ok.dataset.act = "approve-outline";
    ok.dataset.msg = m.id;
    foot.appendChild(ok);
    const no = h("button", "btn ghost", "다시 짜기");
    no.type = "button";
    no.dataset.act = "redo-outline";
    no.dataset.msg = m.id;
    foot.appendChild(no);
    wrap.appendChild(foot);
    return wrap;
  }

  /* ── 게이트 카드 ── */

  function gateCard(m) {
    const c = m.card || {};
    const wrap = h("div", "card gate-card");
    wrap.dataset.msg = m.id;
    const top = h("div", "card-top");
    top.appendChild(h("div", "card-kicker", c.kicker || "확인"));
    top.appendChild(h("p", "card-sub", m.text || c.sub || ""));
    wrap.appendChild(top);
    const foot = h("div", "card-foot");
    foot.appendChild(h("span", "stats", c.stats || ""));
    foot.appendChild(h("span", "spacer"));
    (c.actions || []).forEach(function (a) {
      const b = h("button", "btn " + (a.kind === "primary" ? "primary" : a.kind === "ghost" ? "ghost" : "small"), a.label);
      b.type = "button";
      b.dataset.act = "gate";
      b.dataset.key = a.act;
      b.dataset.msg = m.id;
      foot.appendChild(b);
    });
    wrap.appendChild(foot);
    return wrap;
  }

  function suggestCard(m) {
    const c = m.card || {};
    const wrap = h("div", "card suggest-card");
    wrap.dataset.msg = m.id;
    wrap.appendChild(h("div", "card-kicker", m.text || "다음 수"));
    const row = h("div", "sug-row");
    (c.actions || []).forEach(function (a) {
      const b = h("button", "sug", a.label);
      b.type = "button";
      b.dataset.act = "suggest";
      b.dataset.key = a.key;
      row.appendChild(b);
    });
    wrap.appendChild(row);
    return wrap;
  }

  function learnCard(m) {
    const c = m.card;
    const wrap = h("div", "card learn-card");
    wrap.dataset.msg = m.id;
    const top = h("div", "card-top");
    top.appendChild(h("div", "card-kicker", "채택/거절 분석 · 학습"));
    top.appendChild(h("p", "card-sub", c.summary || "이번 글에서 남길 문체 원칙입니다."));
    wrap.appendChild(top);

    const list = h("div", "vlist");
    (c.principles || []).forEach(function (p, i) {
      const row = h("label", "principle");
      const cb = h("input");
      cb.type = "checkbox";
      cb.checked = p.checked !== false;
      cb.dataset.act = "principle";
      cb.dataset.msg = m.id;
      cb.dataset.idx = String(i);
      row.appendChild(cb);
      const main = h("div", "vi-main");
      main.appendChild(h("div", "p-text", p.text));
      if (p.evidence) main.appendChild(h("div", "p-ev", "근거: " + p.evidence));
      row.appendChild(main);
      list.appendChild(row);
    });
    wrap.appendChild(list);

    const foot = h("div", "card-foot");
    foot.appendChild(h("span", "chip", c.saved ? "🧬 Vault + GitHub #" + c.saved.number : "🧬 내 맥락에 저장됨"));
    foot.appendChild(h("span", "spacer"));
    if (!c.saved) {
      const save = h("button", "btn small", "📤 GitHub에 문체 자산으로 저장");
      save.type = "button"; save.dataset.act = "save-style"; save.dataset.msg = m.id;
      foot.appendChild(save);
    }
    const nb = h("button", "btn small ghost", "＋ 새 글");
    nb.type = "button"; nb.dataset.act = "new-session";
    foot.appendChild(nb);
    wrap.appendChild(foot);
    return wrap;
  }

  function articleCard(m) {
    const c = m.card || {};
    const wrap = h("div", "card");
    const top = h("div", "card-top");
    top.appendChild(h("div", "card-kicker", "저장된 글"));
    top.appendChild(h("h3", "card-title", c.title || "제목 없음"));
    wrap.appendChild(top);
    wrap.appendChild(h("div", "article-text", c.text || ""));
    const foot = h("div", "card-foot");
    const copy = h("button", "btn small", "📋 복사");
    copy.type = "button"; copy.dataset.act = "copy-article"; copy.dataset.msg = m.id;
    foot.appendChild(copy);
    const nb = h("button", "btn small ghost", "＋ 새 글");
    nb.type = "button"; nb.dataset.act = "new-session";
    foot.appendChild(nb);
    wrap.appendChild(foot);
    return wrap;
  }

  function legacyDraftCard(m) {
    const c = m.card || {};
    const wrap = h("div", "card");
    const top = h("div", "card-top");
    top.appendChild(h("div", "card-kicker", "이전 버전 초안"));
    top.appendChild(h("h3", "card-title", c.title || "제목 없음"));
    wrap.appendChild(top);
    wrap.appendChild(h("div", "article-text", String(c.text || "")));
    return wrap;
  }

  function renderQuickChips() {
    if (!el.quickChips) return;
    el.quickChips.innerHTML = "";
    if (store.session.messages.length || el.workspace.classList.contains("hidden")) {
      el.quickChips.classList.add("hidden");
      return;
    }
    el.quickChips.classList.remove("hidden");
    WC.QUICK_CHIPS.forEach(function (text) {
      const b = h("button", "qchip", text);
      b.type = "button";
      b.dataset.act = "quick";
      b.dataset.text = text;
      el.quickChips.appendChild(b);
    });
  }

  /* ═══════════ 흐름: 시작 ═══════════ */

  async function startWork(input) {
    if (ui.busy) return;
    const line = String((input && input.line) || "").trim();
    const format = WC.formatOf((input && input.format) || "blog").key;
    const topic = line || DEFAULT_TOPICS[format] || "이번 주에 겪은 일";

    store.session = WC.newSession();
    store.session.format = format;
    store.session.topic = topic;
    store.session.mode = WC.MODES.some(function (m) { return m.key === (input && input.mode); }) ? input.mode : "control";
    store.session.split = { ratio: ui.ratio };
    store.session.sections = WC.outlineFor(format);
    store.session.meta.angle = WC.formatOf(format).hint;
    showWorkspace();
    pushMsg(WC.newCardMessage("user", "text", line || "(" + WC.formatOf(format).label + ") " + topic));
    const pending = pushPending("맥락을 꺼내고 목차를 세우는 중…");
    ui.busy = true;
    render();
    scrollBottom(true);

    try {
      const ctx = await Agent.gatherContext({
        settings: store.settings, vault: store.vault, line: topic,
        github: GH, research: Research, native: nativeSearch()
      });
      ui.lastCtx = ctx;
      /* v3.4.1 심플 — 새 글 서랍에는 ★보관함에 남긴 자료만 싣는다. */
      store.session.materials = WC.SIMPLE_UI
        ? WC.libraryMaterialsFrom(store.vault)
        : WC.materialsFrom(ctx, store.vault);
      const out = await Agent.makeOutline({
        settings: store.settings, ctx: ctx, format: format, topic: topic,
        plan: null, gemini: GeminiUI, demo: isDemo()
      });
      store.session.sections = WC.normalizeSections(out.sections);
      store.session.meta.angle = out.angle || store.session.meta.angle;
      try {
        const t = await Agent.suggestTitles({
          settings: store.settings, ctx: ctx, topic: topic, format: format,
          sections: store.session.sections, text: "", gemini: GeminiUI, demo: isDemo()
        });
        store.session.meta.titles = t.titles || [];
        store.session.meta.title = (t.titles || [])[0] || "";
        if (t.angle) store.session.meta.angle = t.angle;
      } catch (e) { /* 제목은 나중에 */ }

      removeMsg(pending.id);
      pushMsg(WC.newCardMessage(
        "agent", "outline",
        "목차 뼈대를 세웠습니다. 확정하면 본문을 채웁니다.",
        {
          sections: store.session.sections.map(function (s) { return { heading: s.heading, brief: s.brief }; }),
          angle: store.session.meta.angle,
          mode: store.session.mode
        }
      ));
      pushMsg(WC.newCardMessage("agent", "suggest", "", { actions: WC.nextActions("outline").slice(0, 2) }));
      store.session.stage = "outline";
      scheduleSave();
    } catch (e) {
      removeMsg(pending.id);
      pushMsg({
        id: "e" + Date.now().toString(36), role: "agent", kind: "note",
        text: "막혔습니다 — " + (e.message || "다시 시도해 주세요."),
        at: new Date().toISOString(),
        card: { retry: true, line: line || topic, format: format }
      });
    } finally {
      ui.busy = false;
      render();
      scrollBottom(true);
    }
  }

  /* ═══════════ ② 목차 확정 → 테제 → 본문 ═══════════ */

  async function approveOutline() {
    if (ui.busy) return;
    if (!(store.session.sections || []).length) { toast("목차가 없습니다.", "err"); return; }
    pushMsg(WC.newCardMessage("user", "text", "이 목차로"));
    store.session.stage = "plan";
    ui.busy = true;
    render();
    scrollBottom(true);
    try {
      const plan = await Agent.makePlan({
        settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
        line: store.session.topic, topic: store.session.topic, gemini: GeminiUI, demo: isDemo()
      });
      store.session.plan = Object.assign({}, plan, { selectedThesis: null });
      pushMsg(WC.newCardMessage(
        "agent", "plan",
        "테제 하나를 고르고 아는 것만 보태면 본문을 채웁니다.",
        {
          chips: WC.evidenceChips(ctxFromVault({ demo: isDemo() })),
          summary: plan.summary, reader: plan.reader,
          theses: plan.theses, questions: plan.questions,
          selected: "", note: ""
        }
      ));
      scheduleSave();
      if (store.session.mode === "auto") {
        await runAutoPlan();
      }
    } catch (e) {
      pushMsg({
        id: "e" + Date.now().toString(36), role: "agent", kind: "note",
        text: "테제를 만들지 못했습니다 — " + (e.message || ""),
        at: new Date().toISOString(), card: { retry: true, line: "" }
      });
    } finally {
      ui.busy = false;
      render();
      scrollBottom(true);
    }
  }

  async function runAutoPlan() {
    const plan = store.session.plan || {};
    const thesis = (plan.theses || [])[0];
    if (!thesis) return;
    plan.selected = thesis.label;
    plan.selectedThesis = thesis;
    pushMsg(WC.newCardMessage("user", "text", "Auto — " + thesis.label + "로 끝까지"));
    await fillAll({ auto: true });
    await insertTopMaterials(2);
    await doTrim({ auto: true });
  }

  async function buildDraftFromPlan(msgId) {
    if (ui.busy) return;
    const m = findMsg(msgId);
    if (!m || !m.card) return;
    const card = m.card;
    const thesis = (card.theses || []).filter(function (t) { return t.label === card.selected; })[0];
    if (!thesis) { toast("테제 하나를 고르세요.", "err"); return; }

    store.session.plan = {
      topic: store.session.topic,
      summary: card.summary,
      reader: card.reader,
      theses: card.theses,
      questions: card.questions,
      selected: thesis.label,
      selectedThesis: thesis,
      note: card.note || ""
    };
    await fillAll({ auto: store.session.mode === "auto" });
    if (store.session.mode === "auto") {
      await insertTopMaterials(2);
      await doTrim({ auto: true });
    }
  }

  /* ═══════════ ② 본문 채우기 ═══════════ */

  async function fillAll(opts) {
    const o = opts || {};
    const plan = store.session.plan || {};
    const thesis = plan.selectedThesis || (plan.theses || [])[0] || null;
    if (thesis) { plan.selectedThesis = thesis; plan.selected = thesis.label; }
    const pending = pushPending("섹션을 채우는 중…");
    store.session.stage = "draft";
    ui.busy = true;
    render();
    scrollBottom(true);

    const secs = store.session.sections.slice();
    let failed = 0;
    try {
      for (let i = 0; i < secs.length; i++) {
        const sec = secs[i];
        pending.text = "섹션 " + (i + 1) + "/" + secs.length + " — " + sec.heading + " 채우는 중…";
        renderTimeline();
        scrollBottom(true);
        const before = String(sec.text || "");
        try {
          const out = await Agent.fillSection({
            settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
            plan: store.session.plan, topic: store.session.topic, format: store.session.format,
            section: sec, sections: secs, index: i, materials: store.session.materials,
            gemini: GeminiUI, demo: isDemo()
          });
          if (!out.text) throw new Error("빈 본문");
          sec.text = out.text;
          sec.status = "filled";
          store.session.diffs = (store.session.diffs || []).filter(function (d) { return d.secId !== sec.id; })
            .concat([WC.makeDiff(sec.id, before, out.text, "fill")]);
          scheduleSave();
          render();
        } catch (e) {
          failed++;
        }
      }
      removeMsg(pending.id);
      store.session.diffs = (store.session.diffs || []).slice(-8);
      const filled = WC.filledSections(store.session).length;

      if (!o.auto) {
        pushMsg(WC.newCardMessage(
          "agent", "gate",
          "초안을 채웠습니다 (" + filled + "/" + secs.length + "섹션). 라이브 원고에서 [유지]/[되돌리기]로 먼저 정리하고, 퇴고로 넘어가세요." +
            (failed ? " " + failed + "개 섹션은 비어 있습니다 — [AI로 채우기]로 다시 시도할 수 있습니다." : ""),
          {
            kicker: "② 초안",
            actions: [
              { label: "✂️ 퇴고 시작", act: "start-trim", kind: "primary" },
              { label: "제목 후보", act: "titles", kind: "ghost" }
            ]
          }
        ));
        pushMsg(WC.newCardMessage("agent", "suggest", "", { actions: WC.nextActions("draft") }));
      }
      scheduleSave();
    } catch (e) {
      removeMsg(pending.id);
      toast("본문을 채우지 못했습니다 — " + (e.message || ""), "err", 4800);
    } finally {
      ui.busy = false;
      render();
      scrollBottom(true);
    }
  }

  async function fillSection(secId, rewrite) {
    if (ui.busy) return;
    const sec = (store.session.sections || []).filter(function (s) { return s.id === secId; })[0];
    if (!sec) return;
    if (!store.session.plan) {
      try {
        const plan = await Agent.makePlan({
          settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
          line: store.session.topic, topic: store.session.topic, gemini: GeminiUI, demo: isDemo()
        });
        store.session.plan = plan;
      } catch (e) { /* 기본 테제로 */ }
    }
    pushMsg(WC.newCardMessage("user", "text", "“" + sec.heading + "” " + (rewrite ? "다시 쓰기" : "AI로 채우기")));
    const pending = pushPending("“" + sec.heading + "” " + (rewrite ? "다시 쓰는 중…" : "채우는 중…"));
    ui.busy = true;
    render();
    try {
      const idx = store.session.sections.indexOf(sec);
      const before = String(sec.text || "");
      const out = await Agent.fillSection({
        settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
        plan: store.session.plan, topic: store.session.topic, format: store.session.format,
        section: sec, sections: store.session.sections, index: idx, materials: store.session.materials,
        gemini: GeminiUI, demo: isDemo()
      });
      sec.text = out.text;
      sec.status = rewrite ? "revised" : "filled";
      store.session.diffs = (store.session.diffs || []).filter(function (d) { return d.secId !== sec.id; })
        .concat([WC.makeDiff(sec.id, before, out.text, rewrite ? "rewrite" : "fill")]);
      if (store.session.stage === "outline" || store.session.stage === "plan") store.session.stage = "draft";
      removeMsg(pending.id);
      pushMsg(WC.newCardMessage("agent", "text", "“" + sec.heading + "” 섹션을 " + (rewrite ? "다시 썼습니다" : "채웠습니다") + ". 라이브 원고에서 [유지]/[되돌리기]로 정하세요."));
      pushMsg(WC.newCardMessage("agent", "suggest", "", { actions: WC.nextActions(store.session.stage) }));
      scheduleSave();
    } catch (e) {
      removeMsg(pending.id);
      pushMsg({
        id: "e" + Date.now().toString(36), role: "agent", kind: "note",
        text: "섹션을 채우지 못했습니다 — " + (e.message || ""),
        at: new Date().toISOString(), card: null
      });
    } finally {
      ui.busy = false;
      render();
      scrollBottom(true);
    }
  }

  /* ═══════════ 라이브 문단 지시 ═══════════ */

  async function runDirective(secId, para, directive) {
    const sec = (store.session.sections || []).filter(function (s) { return s.id === secId; })[0];
    if (!sec || ui.busy) return;
    const before = String(sec.text || "");
    const paragraph = WC.paraAt(before, para);
    if (!paragraph) { toast("그 자리에서 문단을 찾지 못했습니다.", "err"); return; }

    pushMsg(WC.newCardMessage("user", "text", "“" + WC.clip(paragraph, 40) + "” — " + directive));
    const pending = pushPending("그 문단만 고치는 중…");
    ui.busy = true;
    render();
    scrollBottom(true);
    try {
      const out = await Agent.reviseParagraph({
        settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
        paragraph: paragraph, directive: directive, materials: store.session.materials,
        sectionHeading: sec.heading, gemini: GeminiUI, demo: isDemo()
      });
      const after = WC.withParagraph(before, para, out.text);
      sec.text = after;
      sec.status = "revised";
      store.session.diffs = (store.session.diffs || []).filter(function (d) { return d.secId !== sec.id; })
        .concat([WC.makeDiff(sec.id, before, after, "directive")]);
      if (store.session.stage === "outline" || store.session.stage === "plan") store.session.stage = "draft";
      removeMsg(pending.id);
      pushMsg(WC.newCardMessage("agent", "text", "그 문단만 고쳤습니다. 라이브 원고에서 [유지]/[되돌리기]로 정하세요." + (out.notes ? " (" + out.notes + ")" : "")));
      pushMsg(WC.newCardMessage("agent", "suggest", "", { actions: WC.nextActions(store.session.stage) }));
      scheduleSave();
    } catch (e) {
      removeMsg(pending.id);
      pushMsg({
        id: "e" + Date.now().toString(36), role: "agent", kind: "note",
        text: "문단을 고치지 못했습니다 — " + (e.message || ""),
        at: new Date().toISOString(), card: { retry: true, line: "" }
      });
    } finally {
      ui.busy = false;
      render();
      scrollBottom(true);
    }
  }

  /* ═══════════ 자료 삽입(Auto) ═══════════ */

  async function insertTopMaterials(n) {
    const mats = (store.session.materials || []).slice(0, n);
    if (!mats.length || !(store.session.sections || []).length) return;
    const target = store.session.sections[Math.min(1, store.session.sections.length - 1)];
    const before = String(target.text || "");
    if (!before.trim()) return;
    mats.forEach(function (m) { m.checked = true; });
    const sentence = WC.weaveSentence(mats[0], target.heading);
    target.text = WC.appendToParagraph(before, WC.paragraphsOf(before).length - 1, sentence);
    target.status = "revised";
    store.session.diffs = (store.session.diffs || []).filter(function (d) { return d.secId !== target.id; })
      .concat([WC.makeDiff(target.id, before, target.text, "material")]);
    pushMsg(WC.newCardMessage("user", "text", "Auto — 자료 " + mats.length + "건을 “" + target.heading + "”에 반영"));
    pushMsg(WC.newCardMessage("agent", "text", "자료를 문단에 녹였습니다. 라이브 원고에서 [유지]/[되돌리기]로 정하세요."));
    scheduleSave();
    render();
  }

  /* ═══════════ ③ 퇴고 ═══════════ */

  async function doTrim(opts) {
    const o = opts || {};
    if (ui.busy) return;
    const before = store.session.sections.map(function (s) { return Object.assign({}, s); });
    const pending = pushPending("퇴고 — 10% 덜어내는 중…");
    ui.busy = true;
    render();
    scrollBottom(true);
    try {
      const out = await Agent.trimArticle({
        settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
        sections: store.session.sections, gemini: GeminiUI, demo: isDemo()
      });
      out.sections.forEach(function (s, i) {
        if (!store.session.sections[i]) return;
        store.session.sections[i].text = s.text;
        store.session.sections[i].status = s.status || "revised";
      });
      store.session.diffs = store.session.sections.map(function (s, i) {
        const b = String((before[i] && before[i].text) || "");
        return b !== String(s.text || "") ? WC.makeDiff(s.id, b, s.text, "trim") : null;
      }).filter(Boolean);
      store.session.stage = "review";
      removeMsg(pending.id);
      pushMsg(WC.newCardMessage(
        "agent", "gate",
        "퇴고했습니다. " + (out.stats ? out.stats.formatted : "") + ". 원고에서 유지/되돌리기를 정하고 확정하세요.",
        {
          kicker: "③ 퇴고",
          stats: out.stats ? out.stats.formatted : "",
          actions: [
            { label: "✅ 확정", act: "finalize", kind: "primary" },
            { label: "원문 유지", act: "undo-trim", kind: "ghost" }
          ]
        }
      ));
      pushMsg(WC.newCardMessage("agent", "suggest", "", { actions: WC.nextActions("review") }));
      scheduleSave();
    } catch (e) {
      removeMsg(pending.id);
      pushMsg({
        id: "e" + Date.now().toString(36), role: "agent", kind: "note",
        text: "퇴고하지 못했습니다 — " + (e.message || ""),
        at: new Date().toISOString(), card: null
      });
    } finally {
      ui.busy = false;
      render();
      scrollBottom(true);
    }
  }

  function undoTrim() {
    const trims = (store.session.diffs || []).filter(function (d) { return d.kind === "trim"; });
    trims.forEach(function (d) {
      const sec = (store.session.sections || []).filter(function (x) { return x.id === d.secId; })[0];
      if (sec) { sec.text = d.before; sec.status = String(d.before || "").trim() ? "filled" : "skeleton"; }
    });
    store.session.diffs = (store.session.diffs || []).filter(function (d) { return d.kind !== "trim"; });
    store.session.stage = "draft";
    scheduleSave();
    render();
    toast("퇴고 전 본문으로 돌렸습니다.", "", 2000);
  }

  async function finalize() {
    if (ui.busy) return;
    store.session.diffs = [];
    store.session.stage = "done";
    store.session.article = {
      title: WC.deriveTitle(store.session),
      text: WC.articleText(store.session),
      at: new Date().toISOString()
    };
    pushMsg(WC.newCardMessage("user", "text", "이걸로 확정"));
    const pending = pushPending("고른 것과 버린 것을 비교하는 중…");
    ui.busy = true;
    render();
    scrollBottom(true);
    try {
      const learned = await Agent.learn({
        settings: store.settings, plan: store.session.plan,
        draft: { applied: [], kept: [] }, gemini: GeminiUI, demo: isDemo()
      });
      removeMsg(pending.id);
      const card = {
        principles: learned.principles, summary: learned.summary,
        rejected: learned.rejected, kept: learned.kept, saved: null, localOnly: !store.settings.ghPat
      };
      pushMsg(WC.newCardMessage("agent", "learn", "이번 글에서 남길 원칙을 뽑았습니다. 체크한 것만 다음 글에 실립니다.", card));
      rememberPrinciples((learned.principles || []).filter(function (p) { return p.checked !== false; }).map(function (p) { return p.text; }));
      store.session.learn = card;
      scheduleSave();
      ui.busy = false;
      render();
      scrollBottom(true);
      if (store.settings.ghPat && (learned.principles || []).length) await saveStyleAsset(card, true);
    } catch (e) {
      removeMsg(pending.id);
      pushMsg({ id: "e" + Date.now().toString(36), role: "agent", kind: "note", text: "원칙을 뽑지 못했습니다 — " + (e.message || ""), at: new Date().toISOString(), card: null });
    } finally {
      ui.busy = false;
      render();
      scrollBottom(true);
    }
  }

  function rememberPrinciples(list) {
    const cur = WC.uniq((store.vault.style.principles || []).concat(store.settings.styleProfile || []));
    const next = WC.uniq(cur.concat(list || [])).slice(-12);
    store.vault.style.principles = next;
    store.vault.style.at = new Date().toISOString();
    store.settings.styleProfile = next;
    scheduleSave();
    renderVault();
  }

  /** v3.4.1 — 문체 원칙 목록을 내 맥락과 프롬프트용 설정에 같이 반영한다. */
  function setStylePrinciples(list) {
    const next = WC.uniq(list || []).slice(0, 12);
    store.vault.style.principles = next;
    store.vault.style.at = new Date().toISOString();
    store.settings.styleProfile = next;
    saveNow();
    updateConn();
  }

  /* ═══════════ 제목·목차 다시 ═══════════ */

  async function refreshTitles() {
    if (ui.busy) return;
    const pending = pushPending("제목 후보를 다시 뽑는 중…");
    ui.busy = true;
    render();
    try {
      const out = await Agent.suggestTitles({
        settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
        topic: store.session.topic, format: store.session.format,
        sections: store.session.sections, text: WC.articleText(store.session),
        plan: store.session.plan, gemini: GeminiUI, demo: isDemo()
      });
      store.session.meta.titles = out.titles || [];
      if ((out.titles || []).length) store.session.meta.title = out.titles[0];
      if (out.angle) store.session.meta.angle = out.angle;
      store.session.meta.open = true;
      removeMsg(pending.id);
      pushMsg(WC.newCardMessage("agent", "text", "제목 후보 3개를 뽑았습니다. 라이브 창의 제목 줄을 누르면 고를 수 있습니다."));
      scheduleSave();
    } catch (e) {
      removeMsg(pending.id);
      toast("제목을 뽑지 못했습니다 — " + (e.message || ""), "err", 4200);
    } finally {
      ui.busy = false;
      render();
    }
  }

  /** v3.1 — 자료 서랍의 [✦ AI 자료]. 커서 자리(섹션·문단)와 이미 모은 자료를 근거로 카드를 만든다. */
  async function makeAiMaterials(request) {
    const s = store.session;
    const cur = s.cursor || null;
    const sec = cur ? (s.sections || []).filter(function (x) { return x.id === cur.secId; })[0] : null;
    const paras = sec ? WC.paragraphsOf(sec.text || "") : [];
    return Agent.makeMaterials({
      settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
      topic: s.topic, angle: s.meta && s.meta.angle,
      section: sec ? { heading: sec.heading, brief: sec.brief } : null,
      paragraph: sec && cur ? (paras[Number(cur.para) || 0] || "") : "",
      materials: s.materials || [], request: request,
      gemini: GeminiUI, demo: isDemo()
    });
  }

  /** v3.1 — 자료 서랍의 [🔎 조사]. 설정에서 Google 검색을 켰으면 그라운딩, 아니면 앱의 무료 검색 + Gemini 정리. */
  async function researchForDrawer(request) {
    const s = store.session;
    const cur = s.cursor || null;
    const sec = cur ? (s.sections || []).filter(function (x) { return x.id === cur.secId; })[0] : null;
    return Agent.researchMaterials({
      settings: store.settings, request: request, topic: s.topic,
      section: sec ? { heading: sec.heading } : null,
      research: Research, native: nativeSearch(),
      gemini: isDemo() ? null : GeminiUI, demo: isDemo()
    });
  }

  async function redoOutline() {
    if (ui.busy) return;
    pushMsg(WC.newCardMessage("user", "text", "목차 다시 짜기"));
    const pending = pushPending("목차를 다시 짜는 중…");
    ui.busy = true;
    render();
    try {
      const out = await Agent.makeOutline({
        settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
        format: store.session.format, topic: store.session.topic,
        plan: store.session.plan, gemini: GeminiUI, demo: isDemo()
      });
      store.session.sections = WC.normalizeSections(out.sections);
      store.session.diffs = [];
      store.session.cursor = null;
      store.session.stage = "outline";
      if (out.angle) store.session.meta.angle = out.angle;
      removeMsg(pending.id);
      pushMsg(WC.newCardMessage("agent", "outline", "목차를 다시 짰습니다. 확정하면 본문을 채웁니다.", {
        sections: store.session.sections.map(function (s) { return { heading: s.heading, brief: s.brief }; }),
        angle: store.session.meta.angle, mode: store.session.mode
      }));
      scheduleSave();
    } catch (e) {
      removeMsg(pending.id);
      toast("목차를 다시 짜지 못했습니다 — " + (e.message || ""), "err", 4200);
    } finally {
      ui.busy = false;
      render();
    }
  }

  /* ═══════════ 다음 수 ═══════════ */

  function handleSuggestion(key) {
    if (key === "trim") { doTrim(); return; }
    if (key === "title") { refreshTitles(); return; }
    if (key === "outline") { Studio.state.outlineOpen = true; Studio.render(); return; }
    if (key === "outline-add") { Studio.addSection(); toast("섹션을 추가했습니다. 제목을 눌러 고치세요.", "", 2200); return; }
    if (key === "redo-outline") { redoOutline(); return; }
    if (key === "new-session") { newArticle(); return; }
    if (key === "sec-rewrite" || key === "sec-fill") {
      const filled = (store.session.sections || []).filter(function (s) { return String(s.text || "").trim(); });
      const empty = (store.session.sections || []).filter(function (s) { return !String(s.text || "").trim(); });
      const target = key === "sec-fill" ? empty[0] : filled.slice().sort(function (a, b) { return WC.countChars(b.text) - WC.countChars(a.text); })[0];
      if (target) fillSection(target.id, key === "sec-rewrite");
      else toast("대상 섹션이 없습니다.", "", 2000);
    }
  }

  /* ═══════════ 복사·파일·저장 ═══════════ */

  async function copyText(text) {
    const t = String(text || "").trim();
    if (!t) { toast("복사할 본문이 없습니다.", "err"); return; }
    if (window.AndroidApp && window.AndroidApp.copyText) {
      try { if (window.AndroidApp.copyText(t)) { toast("복사했습니다. 무엇이든 붙여 넣으세요.", "ok", 1800); return; } } catch (e) {}
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(t);
      else {
        const ta = document.createElement("textarea");
        ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
      }
      toast("복사했습니다.", "ok", 1800);
    } catch (e) { toast("복사하지 못했습니다.", "err"); }
  }

  function downloadMd() {
    const title = WC.deriveTitle(store.session);
    const content = WC.compileManuscript(store.session);
    const name = (String(title || "글").replace(/[\\/:*?"<>|]/g, "_").slice(0, 60) || "글") + ".md";
    if (window.AndroidApp && window.AndroidApp.saveTextFile) {
      try {
        const res = window.AndroidApp.saveTextFile(name, content);
        toast(res && res !== "ok" ? "저장: " + res : "저장했습니다: 다운로드/AI와 글쓰기/" + name, "ok", 3200);
        return;
      } catch (e) {}
    }
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
    toast("내려받았습니다: " + name, "ok", 2600);
  }

  async function saveArticle() {
    if (!String(WC.articleText(store.session) || "").trim()) { toast("저장할 본문이 없습니다.", "err"); return; }
    if (!store.settings.ghPat) {
      toast("GitHub PAT가 없습니다. 설정에서 연결하면 이슈로 저장합니다.", "", 4200);
      openModal("settings");
      return;
    }
    store.session.article = {
      title: WC.deriveTitle(store.session),
      text: WC.articleText(store.session),
      at: new Date().toISOString(),
      issue: store.session.article && store.session.article.issue ? store.session.article.issue : null
    };
    const labels = [];
    if (store.settings.label) labels.push(store.settings.label);
    labels.push("v3.0");
    const payload = WC.buildIssuePayload({ session: store.session, labels: labels });
    try {
      let res;
      const existing = store.session.article.issue;
      res = existing && existing.number
        ? await GH.updateIssue({ token: store.settings.ghPat, repo: store.settings.repo, number: existing.number, title: payload.title, body: payload.body, labels: payload.labels })
        : await GH.createIssue({ token: store.settings.ghPat, repo: store.settings.repo, title: payload.title, body: payload.body, labels: payload.labels });
      store.session.article.issue = { number: res.issue.number, url: res.issue.url, at: new Date().toISOString() };
      store.vault.articles = [{ title: payload.title, url: res.issue.url, at: new Date().toISOString() }]
        .concat((store.vault.articles || []).filter(function (a) { return a.url !== res.issue.url; })).slice(0, 12);
      scheduleSave();
      renderVault();
      toast("GitHub 이슈 #" + res.issue.number + " 저장", "ok", 3200);
      if (res.warning) toast(res.warning, "", 4000);
    } catch (e) {
      toast("저장 실패 — " + (e.message || ""), "err", 5400);
    }
  }

  async function saveStyleAsset(card, silent) {
    if (!store.settings.ghPat) { card.localOnly = true; scheduleSave(); return; }
    const checked = (card.principles || []).filter(function (p) { return p.checked !== false; });
    if (!checked.length) { if (!silent) toast("남길 원칙을 하나 이상 체크하세요.", "err"); return; }
    try {
      const title = "[스타일 자산] " + new Date().toISOString().slice(0, 10) + " — " + WC.deriveTitle(store.session);
      const body = WC.buildStyleIssueBody({
        title: WC.deriveTitle(store.session),
        principles: checked.map(function (p) { return { text: p.text, evidence: p.evidence }; }),
        rejected: card.rejected, kept: card.kept, summary: card.summary
      });
      const res = await GH.createIssue({
        token: store.settings.ghPat, repo: store.settings.repo, title: title, body: body,
        labels: [store.settings.styleLabel || "style-asset"]
      });
      card.saved = { number: res.issue.number, url: res.issue.url, at: new Date().toISOString() };
      store.session.learn = card;
      scheduleSave();
      render();
      if (!silent) toast("문체 자산 #" + res.issue.number + " 저장 — 다음 글에 자동 적용됩니다.", "ok", 3600);
    } catch (e) {
      toast("문체 자산 저장 실패 — " + (e.message || ""), "err", 5000);
    }
  }

  /* ═══════════ 맥락 Vault ═══════════ */

  function renderVault() {
    const p = store.vault.profile || {};
    if (el.vaultRole) el.vaultRole.value = p.role || "";
    if (el.vaultProjects) el.vaultProjects.value = p.projects || "";
    if (el.vaultAudience) el.vaultAudience.value = p.audience || "";

    if (el.vaultMemos) {
      el.vaultMemos.innerHTML = "";
      const memos = store.vault.memos || [];
      if (el.vaultMemoCount) el.vaultMemoCount.textContent = memos.length ? memos.length + "개" : "없음";
      if (!memos.length) el.vaultMemos.appendChild(h("div", "draft-empty", "자료로 쓸 메모를 한 줄씩 쌓아 두세요. 자료 서랍에 함께 뜹니다."));
      memos.forEach(function (text, i) {
        const row = h("div", "vitem");
        const main = h("div", "vi-main");
        main.appendChild(h("div", "vi-t", "📝 " + text));
        row.appendChild(main);
        const del = h("button", "vdel", "✕");
        del.type = "button";
        del.dataset.act = "del-memo";
        del.dataset.idx = String(i);
        del.title = "삭제";
        row.appendChild(del);
        el.vaultMemos.appendChild(row);
      });
    }

    if (el.vaultGitStatus) {
      const g = store.vault.git;
      el.vaultGitStatus.textContent = g.items && g.items.length
        ? g.items.length + "건 · " + (g.at ? fmtDate(g.at) : "")
        : (store.settings.ghPat ? "동기화 전" : "PAT 없음");
    }
    if (el.vaultGitList) {
      el.vaultGitList.innerHTML = "";
      const items = (store.vault.git.items || []).slice(0, 6);
      if (!items.length) {
        el.vaultGitList.appendChild(h("div", "draft-empty", store.settings.ghPat ? "아직 동기화하지 않았습니다. [지금 동기화]를 누르세요." : "설정에 GitHub PAT를 넣으면 최근 커밋·이슈가 자동으로 쌓입니다."));
      }
      items.forEach(function (it) {
        const row = h("div", "vitem");
        const main = h("div", "vi-main");
        main.appendChild(h("div", "vi-t", it.text));
        main.appendChild(h("div", "vi-m", it.meta || ""));
        row.appendChild(main);
        el.vaultGitList.appendChild(row);
      });
    }

    if (el.vaultStyleCount) {
      const n = (store.vault.style.principles || []).length;
      el.vaultStyleCount.textContent = n ? n + "개" : "없음";
    }
    if (el.vaultStyleList) {
      el.vaultStyleList.innerHTML = "";
      const principles = store.vault.style.principles || [];
      principles.forEach(function (text, i) {
        if (ui.styleEdit === i) {
          const box = h("div", "vitem vitem-edit");
          const input = h("input", "oneline grow");
          input.type = "text";
          input.value = text;
          input.dataset.act = "principle-input";
          input.setAttribute("aria-label", "문체 원칙 고치기");
          input.autocomplete = "off";
          box.appendChild(input);
          const save = h("button", "btn small", "저장");
          save.type = "button"; save.dataset.act = "save-principle"; save.dataset.idx = String(i);
          box.appendChild(save);
          const cancel = h("button", "btn small ghost", "취소");
          cancel.type = "button"; cancel.dataset.act = "cancel-principle"; cancel.dataset.idx = String(i);
          box.appendChild(cancel);
          el.vaultStyleList.appendChild(box);
          return;
        }
        const row = h("div", "vitem");
        const main = h("div", "vi-main");
        main.appendChild(h("div", "vi-t", "🧬 " + text));
        row.appendChild(main);
        const edit = h("button", "vedit", "✎");
        edit.type = "button";
        edit.dataset.act = "edit-principle";
        edit.dataset.idx = String(i);
        edit.title = "고치기";
        edit.setAttribute("aria-label", "문체 원칙 고치기");
        row.appendChild(edit);
        const del = h("button", "vdel", "✕");
        del.type = "button";
        del.dataset.act = "del-principle";
        del.dataset.idx = String(i);
        del.title = "삭제";
        del.setAttribute("aria-label", "문체 원칙 삭제");
        row.appendChild(del);
        el.vaultStyleList.appendChild(row);
      });
      if (!principles.length) {
        el.vaultStyleList.appendChild(h("div", "draft-empty", "아래에 한 줄 적어 [원칙 추가]를 누르면 여기에 쌓입니다. 글을 저장할 때 뽑힌 원칙도 함께 들어옵니다."));
      }
    }

    /* v3.4.1 — 편집자 헌법은 내 맥락에서 직접 고칩니다(입력 중인 글은 건드리지 않음). */
    if (el.setSoul && document.activeElement !== el.setSoul) {
      el.setSoul.value = store.settings.soul || WC.SOUL_DEFAULT;
    }

    if (el.vaultArticles) {
      el.vaultArticles.innerHTML = "";
      const list = (store.vault.articles || []).slice(0, 6);
      if (!list.length) el.vaultArticles.appendChild(h("div", "draft-empty", "아직 저장한 글이 없습니다."));
      list.forEach(function (a) {
        const row = h("div", "vitem");
        const main = h("div", "vi-main");
        main.appendChild(h("div", "vi-t", a.title));
        main.appendChild(h("div", "vi-m", a.at ? fmtDate(a.at) : ""));
        row.appendChild(main);
        if (a.url) {
          const link = h("a", "", "열기 ↗");
          link.href = a.url; link.target = "_blank"; link.rel = "noopener";
          row.appendChild(link);
        }
        el.vaultArticles.appendChild(row);
      });
    }
  }

  async function syncVaultNow() {
    if (!store.settings.ghPat && !isDemo()) { toast("GitHub PAT를 먼저 넣어 주세요.", "err"); openModal("settings"); return; }
    const btn = $("vault-sync");
    setBusy(btn, true, "동기화…");
    try {
      const ctx = await Agent.gatherContext({
        settings: store.settings, vault: store.vault, line: store.session.topic || "최근 작업",
        github: GH, research: null, reuseGit: false
      });
      if ((ctx.git.items || []).length) {
        store.vault.git = { at: ctx.git.at || new Date().toISOString(), login: ctx.git.login || "", repo: ctx.git.repo || store.settings.repo, items: ctx.git.items, error: "" };
      }
      scheduleSave();
      renderVault();
      toast((ctx.git.items || []).length ? "최근 작업 " + ctx.git.items.length + "건 동기화" : "가져온 작업이 없습니다.", (ctx.git.items || []).length ? "ok" : "", 3000);
    } catch (e) {
      toast("동기화 실패 — " + (e.message || ""), "err", 4600);
    } finally {
      setBusy(btn, false);
    }
  }

  async function loadStyleFromGitHub() {
    if (!store.settings.ghPat) { toast("GitHub PAT를 먼저 넣어 주세요.", "err"); openModal("settings"); return; }
    const btn = $("vault-load-style");
    setBusy(btn, true, "불러오는 중…");
    try {
      const list = await GH.listIssues({ token: store.settings.ghPat, repo: store.settings.repo, label: store.settings.styleLabel || "style-asset" });
      if (!list.length) { toast("저장된 문체 자산이 없습니다.", "", 3200); return; }
      const issue = await GH.getIssue({ token: store.settings.ghPat, repo: store.settings.repo, number: list[0].number });
      const meta = WC.parseStyleIssueBody(issue.body);
      const texts = meta ? (meta.principles || []).map(function (p) { return p.text; }) : [];
      if (!texts.length) { toast("이슈에서 원칙을 읽지 못했습니다.", "err", 3600); return; }
      rememberPrinciples(texts);
      renderVault();
      toast("문체 원칙 " + texts.length + "개를 불러왔습니다.", "ok", 3000);
    } catch (e) {
      toast(e.message || "불러오지 못했습니다.", "err", 5000);
    } finally {
      setBusy(btn, false);
    }
  }

  /* ═══════════ 내 글 ═══════════ */

  async function loadDrafts() {
    if (!store.settings.ghPat) {
      el.draftsList.innerHTML = "";
      el.draftsList.appendChild(h("div", "draft-empty", "GitHub 토큰이 없습니다. 설정에서 PAT를 넣으면 저장한 글이 보입니다."));
      el.draftsStatus.textContent = "";
      return;
    }
    const repo = GH.parseRepo(store.settings.repo);
    if (!repo) { el.draftsList.innerHTML = ""; el.draftsList.appendChild(h("div", "draft-empty", "저장소 이름이 올바르지 않습니다 (owner/repo).")); return; }
    el.draftsRepo.textContent = "· " + repo.full;
    el.draftsStatus.textContent = "불러오는 중…";
    el.draftsList.innerHTML = "";
    try {
      const list = await GH.listIssues({
        token: store.settings.ghPat, repo: store.settings.repo,
        label: el.draftsAll.checked ? "" : store.settings.label
      });
      el.draftsStatus.textContent = list.length + "건";
      if (!list.length) {
        el.draftsList.appendChild(h("div", "draft-empty", "아직 저장한 글이 없습니다. 라이브 원고의 [📤 저장]을 눌러 보세요."));
        return;
      }
      list.forEach(function (issue) {
        const b = h("button", "draft-item");
        b.type = "button";
        b.dataset.act = "open-issue";
        b.dataset.number = String(issue.number);
        b.appendChild(h("span", "di-num", "#" + issue.number));
        const main = h("div", "di-main");
        main.appendChild(h("div", "di-title", issue.title));
        main.appendChild(h("div", "di-meta", [(issue.labels || []).join(", "), fmtDate(issue.updatedAt)].filter(Boolean).join(" · ")));
        b.appendChild(main);
        el.draftsList.appendChild(b);
      });
    } catch (e) {
      el.draftsStatus.textContent = "실패";
      el.draftsList.innerHTML = "";
      el.draftsList.appendChild(h("div", "draft-empty", e.message || "목록을 불러오지 못했습니다."));
    }
  }

  async function openIssue(number) {
    if (!store.settings.ghPat) { toast("GitHub PAT가 필요합니다.", "err"); return; }
    el.draftsStatus.textContent = "#" + number + " 불러오는 중…";
    try {
      const issue = await GH.getIssue({ token: store.settings.ghPat, repo: store.settings.repo, number: number });
      const meta = WC.parseIssueBody(issue.body);
      const text = String(issue.body || "").split(/<details>/)[0].replace(/<!--[\s\S]*?-->/g, "").trim();
      let session;
      if (meta && meta.session) {
        session = WC.mergeSession(WC.newSession(), meta.session);
        if (!session.sections.length) {
          session.sections = [{ id: "s1", heading: "불러온 글", brief: "", text: text, status: "filled" }];
          session.stage = "done";
        }
      } else {
        session = WC.newSession();
        session.sections = [{ id: "s1", heading: "불러온 글", brief: "", text: text, status: "filled" }];
        session.meta.title = issue.title;
        session.stage = "done";
      }
      session.topic = session.topic || issue.title;
      store.session = session;
      scheduleSave();
      closeModal("drafts");
      Studio.state.sel = null;
      showWorkspace();
      render();
      toast("#" + issue.number + " “" + (issue.title || "") + "” 불러왔습니다.", "ok", 3000);
    } catch (e) {
      el.draftsStatus.textContent = "실패";
      toast(e.message || "이슈를 불러오지 못했습니다.", "err", 5000);
    }
  }

  /* ═══════════ 모달 ═══════════ */

  function openModal(name) {
    const m = $({ vault: "vault-modal", settings: "settings-modal", drafts: "drafts-modal" }[name]);
    if (!m) return;
    if (name === "vault") renderVault();
    if (name === "settings") { fillSettings(); refreshSetupNote(); }
    m.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeModal(name) {
    const m = $({ vault: "vault-modal", settings: "settings-modal", drafts: "drafts-modal" }[name]);
    if (!m) return;
    m.classList.add("hidden");
    if (!document.querySelector(".modal:not(.hidden)")) document.body.style.overflow = "";
  }

  function fillSettings() {
    const s = store.settings;
    el.setGemini.value = s.geminiKey || "";
    el.setPat.value = s.ghPat || "";
    el.setRepo.value = s.repo || "";
    el.setLabel.value = s.label || "";
    el.setStyleLabel.value = s.styleLabel || "";
    el.setDemo.checked = !!s.demo;
    if (el.setGrounding) el.setGrounding.checked = !!s.searchGrounding;
    /* v3.4.1 심플 — 헌법 입력창은 내 맥락으로 옮겨서 여기서 건드리지 않는다. */
    if (!WC.SIMPLE_UI) el.setSoul.value = s.soul || WC.SOUL_DEFAULT;
    const known = WC.MODELS.indexOf(s.model) >= 0;
    el.setModel.value = known ? s.model : "__custom__";
    el.setModelCustom.classList.toggle("hidden", known);
    el.setModelCustom.value = known ? "" : (s.model || "");
    el.testGeminiResult.textContent = ""; el.testGeminiResult.className = "test-result small";
    el.testGithubResult.textContent = ""; el.testGithubResult.className = "test-result small";
  }

  /* ═══════════ 시작할 때 설정 (issue #6) ═══════════ */

  /** Gemini API 키·GitHub PAT 처럼 시작에 필요한데 비어 있는 것들. */
  function missingSetupKeys() {
    const s = store.settings || {};
    const missing = [];
    if (!String(s.geminiKey || "").trim()) missing.push("Gemini API 키");
    if (!String(s.ghPat || "").trim()) missing.push("GitHub PAT");
    return missing;
  }

  /** 설정 화면 위쪽에 "아직 무엇이 빠졌는지"를 써 둔다. 다 채우면 줄을 감춘다. */
  function refreshSetupNote() {
    const note = $("settings-setup-note");
    if (!note) return;
    const missing = missingSetupKeys();
    note.hidden = !missing.length;
    note.textContent = missing.length
      ? "아직 " + missing.join(" · ") + " 이(가) 없습니다. 넣고 [설정 저장]을 누르면 바로 시작합니다."
      : "";
  }

  /**
   * 시작할 때 키나 PAT 가 없으면 설정 화면을 바로 연다.
   * 설정에서 [데모 모드]를 골라 둔 때는 키 없이 쓰는 중이므로 열지 않는다.
   */
  function openSetupOnStart() {
    refreshSetupNote();
    const missing = missingSetupKeys();
    /* 설정 화면 안의 안내 줄이 같은 말을 하므로 토스트는 띄우지 않는다. */
    if (!missing.length || store.settings.demo) return false;
    openModal("settings");
    return true;
  }

  function saveSettingsFromForm() {
    const modelVal = el.setModel.value === "__custom__" ? el.setModelCustom.value.trim() : el.setModel.value;
    store.settings = Object.assign(store.settings, {
      geminiKey: el.setGemini.value.trim(),
      model: modelVal ? WC.migrateModel(modelVal) : WC.DEFAULT_MODEL,
      ghPat: el.setPat.value.trim(),
      repo: el.setRepo.value.trim() || "Daegu-Agent-Crew/ai-writing-app",
      label: el.setLabel.value.trim() || "writing",
      styleLabel: el.setStyleLabel.value.trim() || "style-asset",
      soul: WC.SIMPLE_UI ? store.settings.soul : el.setSoul.value,
      demo: el.setDemo.checked,
      searchGrounding: !!(el.setGrounding && el.setGrounding.checked)
    });
    saveNow();
    updateConn();
    refreshSetupNote();
    render();
    closeModal("settings");
    toast("설정을 저장했습니다.", "ok");
  }

  async function testGemini() {
    const key = el.setGemini.value.trim();
    const model = el.setModel.value === "__custom__" ? (el.setModelCustom.value.trim() || WC.DEFAULT_MODEL) : el.setModel.value;
    el.testGeminiResult.className = "test-result small pending";
    el.testGeminiResult.textContent = "확인 중…";
    try {
      const r = await Gemini.testConnection({ apiKey: key, model: model });
      el.testGeminiResult.className = "test-result small ok";
      el.testGeminiResult.textContent = "연결됨 · " + r.model + (r.displayName ? " (" + r.displayName + ")" : "");
    } catch (e) {
      el.testGeminiResult.className = "test-result small bad";
      el.testGeminiResult.textContent = e.message || "실패";
    }
  }

  async function testGithub() {
    const token = el.setPat.value.trim();
    const repo = el.setRepo.value.trim();
    el.testGithubResult.className = "test-result small pending";
    el.testGithubResult.textContent = "확인 중…";
    try {
      const r = await GH.test({ token: token, repo: repo });
      el.testGithubResult.className = "test-result small ok";
      el.testGithubResult.textContent = "연결됨 · " + r.repo + (r.login ? " (" + r.login + ")" : "") + (r.hasIssues === false ? " · ⚠ Issues 꺼짐" : "");
    } catch (e) {
      el.testGithubResult.className = "test-result small bad";
      el.testGithubResult.textContent = e.message || "실패";
    }
  }

  function newArticle() {
    if (ui.busy) return;
    store.session = WC.newSession();
    Studio.state.sel = null;
    Studio.state.drawerOpen = false;
    Studio.state.outlineOpen = true;
    ui.lastCtx = null;
    scheduleSave();
    showHome();
    render();
    el.homeLine.focus();
  }

  /* ═══════════ 음성 ═══════════ */

  function wireSpeech() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = el.mic;
    const target = el.input;
    if (!btn) return;
    if (!SR) {
      btn.title = "이 브라우저는 음성 입력을 지원하지 않습니다";
      btn.addEventListener("click", function () {
        toast("이 브라우저는 음성 입력을 지원하지 않습니다. 앱(APK)에서 됩니다.", "err", 4200);
      });
      btn.dataset.unsupported = "1";
      return;
    }
    let rec = null;
    btn.addEventListener("click", function () {
      if (rec) { try { rec.stop(); } catch (e) {} return; }
      try { rec = new SR(); } catch (e) { toast("음성 입력을 시작하지 못했습니다.", "err"); return; }
      rec.lang = "ko-KR";
      rec.continuous = true;
      rec.interimResults = true;
      const base = target.value ? target.value.replace(/\s*$/, " ") : "";
      let finalText = "";
      rec.onresult = function (ev) {
        let interim = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) finalText += r[0].transcript + " ";
          else interim += r[0].transcript;
        }
        target.value = base + finalText + interim;
        autoGrow();
      };
      rec.onerror = function (ev) {
        const code = ev && ev.error;
        if (code === "not-allowed" || code === "service-not-allowed") toast("마이크 권한이 거부되었습니다.", "err", 4000);
        else if (code === "no-speech") toast("말소리가 들리지 않았습니다.", "");
        else if (code !== "aborted") toast("음성 입력 오류: " + code, "err", 3600);
      };
      rec.onend = function () {
        rec = null;
        el.micLive.classList.add("hidden");
        btn.classList.remove("active");
      };
      try {
        rec.start();
        el.micLive.classList.remove("hidden");
        btn.classList.add("active");
        toast("듣고 있습니다. 말하면 그대로 받아 적습니다.", "", 2000);
      } catch (e) { rec = null; toast("음성 입력을 시작하지 못했습니다.", "err"); }
    });
  }

  /* ═══════════ 이벤트 ═══════════ */

  function onTimelineClick(e) {
    const node = e.target.closest("[data-act]");
    if (!node) return;
    const act = node.dataset.act;
    const msgId = node.dataset.msg;

    if (act === "open-vault") { openModal("vault"); return; }
    if (act === "quick") { el.input.value = node.dataset.text; autoGrow(); el.input.focus(); return; }
    if (act === "thesis") {
      const m = findMsg(msgId); if (!m) return;
      m.card.selected = node.dataset.label;
      Array.prototype.forEach.call(document.querySelectorAll("[data-act='thesis'][data-msg='" + msgId + "']"), function (b) {
        b.classList.toggle("on", b.dataset.label === m.card.selected);
      });
      const btn = document.querySelector("[data-act='build-draft'][data-msg='" + msgId + "']");
      if (btn) btn.disabled = !m.card.selected;
      scheduleSave();
      return;
    }
    if (act === "choice") {
      const m = findMsg(msgId); if (!m) return;
      const q = m.card.questions[Number(node.dataset.q)];
      const c = q && q.choices[Number(node.dataset.choice)];
      if (!c) return;
      c.checked = !c.checked;
      node.classList.toggle("on", c.checked);
      scheduleSave();
      return;
    }
    if (act === "build-draft") { buildDraftFromPlan(msgId); return; }
    if (act === "approve-outline") { approveOutline(); return; }
    if (act === "redo-outline") { redoOutline(); return; }
    if (act === "gate") {
      const key = node.dataset.key;
      if (key === "start-trim") doTrim();
      else if (key === "finalize") finalize();
      else if (key === "undo-trim") undoTrim();
      else if (key === "titles") refreshTitles();
      return;
    }
    if (act === "suggest") { handleSuggestion(node.dataset.key); return; }
    if (act === "retry") {
      const m = findMsg(msgId);
      const line = (m && m.card && m.card.line) || "";
      const format = (m && m.card && m.card.format) || "blog";
      if (m) m.card.retry = false;
      if (line) { removeMsg(msgId); startWork({ line: line, format: format }); }
      return;
    }
    if (act === "save-style") {
      const m = findMsg(msgId);
      if (m && m.card) saveStyleAsset(m.card, false);
      return;
    }
    if (act === "new-session") { newArticle(); return; }
    if (act === "copy-article") {
      const m = findMsg(msgId);
      if (m && m.card) copyText(m.card.text);
      return;
    }
    if (act === "open-issue") { openIssue(Number(node.dataset.number)); return; }
  }

  function onTimelineInput(e) {
    const node = e.target;
    const act = node.dataset && node.dataset.act;
    if (!act) return;
    const m = findMsg(node.dataset.msg);
    if (!m) return;
    if (act === "q-answer" && m.card) {
      const q = m.card.questions[Number(node.dataset.q)];
      if (q) { q.answer = node.value; scheduleSave(); }
      return;
    }
    if (act === "plan-note" && m.card) { m.card.note = node.value; scheduleSave(); return; }
  }

  function onLiveAction(e) {
    const node = e.target.closest("[data-act]");
    if (!node) return;
    const act = node.dataset.act;
    if (act === "copy") copyText(WC.articleText(store.session));
    else if (act === "md") downloadMd();
    else if (act === "save") saveArticle();
  }

  /* ═══════════ 원고 전체 지시 (issue #6) ═══════════ */

  /** 핀 없이 들어온 지시는 원고 전체에 적용한다. 전 섹션 본문을 그대로 보낸다. */
  async function runArticleDirective(directive) {
    const text = String(directive || "").trim();
    if (!text || ui.busy) return;
    const filled = (store.session.sections || []).filter(function (s) { return String(s.text || "").trim(); });
    if (!filled.length) {
      pushMsg(WC.newCardMessage("user", "text", text));
      pushMsg(WC.newCardMessage(
        "agent", "text",
        "아직 원고 본문이 없습니다. 목차를 확정하거나 원고의 [AI로 채우기]로 본문을 먼저 만들면, 그 다음부터 이 지시를 원고 전체에 적용합니다."
      ));
      render();
      scrollBottom(true);
      return;
    }

    const before = {};
    filled.forEach(function (s) { before[s.id] = String(s.text || ""); });
    pushMsg(WC.newCardMessage("user", "text", "원고 전체 — " + text));
    const pending = pushPending("원고 전체를 고치는 중…");
    ui.busy = true;
    render();
    scrollBottom(true);
    try {
      const out = await Agent.reviseArticle({
        settings: store.settings, ctx: ctxFromVault({ demo: isDemo() }),
        sections: filled, directive: text, materials: store.session.materials,
        title: WC.deriveTitle(store.session), gemini: GeminiUI, demo: isDemo()
      });
      const changed = [];
      (out.sections || []).forEach(function (item) {
        const sec = (store.session.sections || []).filter(function (x) { return x.id === item.id; })[0];
        if (!sec) return;
        const b = String(before[sec.id] != null ? before[sec.id] : (sec.text || ""));
        if (item.text === b) return;
        sec.text = item.text;
        sec.status = "revised";
        store.session.diffs = (store.session.diffs || []).filter(function (d) { return d.secId !== sec.id; })
          .concat([WC.makeDiff(sec.id, b, item.text, "article")]);
        changed.push(sec);
      });
      if (store.session.stage === "outline" || store.session.stage === "plan") store.session.stage = "draft";
      removeMsg(pending.id);
      pushMsg(WC.newCardMessage(
        "agent", "text",
        (changed.length
          ? changed.length + "개 섹션을 지시대로 고쳤습니다. 라이브 원고에서 [유지]/[되돌리기]로 정하세요."
          : "지시를 반영할 곳을 찾지 못했습니다. 원고는 그대로 두었습니다.") +
        (out.notes ? " (" + out.notes + ")" : "")
      ));
      pushMsg(WC.newCardMessage("agent", "suggest", "", { actions: WC.nextActions(store.session.stage) }));
      scheduleSave();
    } catch (e) {
      removeMsg(pending.id);
      pushMsg({
        id: "e" + Date.now().toString(36), role: "agent", kind: "note",
        text: "원고 전체를 고치지 못했습니다 — " + (e.message || ""),
        at: new Date().toISOString(), card: null
      });
    } finally {
      ui.busy = false;
      render();
      scrollBottom(true);
    }
  }

  function onSend() {
    const text = el.input.value.trim();
    if (!text) return;
    if (ui.busy) { toast("아직 처리 중입니다.", "", 1600); return; }
    el.input.value = "";
    autoGrow();
    if (!hasWork()) { startWork({ line: text, format: "blog" }); return; }

    if (/덜어|10%|퇴고/.test(text)) { pushMsg(WC.newCardMessage("user", "text", text)); doTrim(); return; }
    if (/목차.*(다시|새로)|아웃라인.*(다시|새로)/.test(text)) { pushMsg(WC.newCardMessage("user", "text", text)); redoOutline(); return; }
    if (/제목/.test(text)) { pushMsg(WC.newCardMessage("user", "text", text)); refreshTitles(); return; }

    /* issue #6 — 그 밖의 지시도 AI 에게 보낸다.
       원고에서 문단을 짚어 두었으면 그 문단, 아니면 원고 전체에 적용한다. */
    const sel = Studio.state.sel;
    if (sel && sel.secId) {
      /* 짚어 둔 문단이 있으면 그 문단만 — 보낸 뒤 핀은 풀린다(문단 입력창의 [보내기]와 같은 규칙). */
      const secId = sel.secId, para = sel.para;
      Studio.state.sel = null;
      runDirective(secId, para, text);
      return;
    }
    if (WC.articleText(store.session).trim()) { runArticleDirective(text); return; }

    pushMsg(WC.newCardMessage("user", "text", text));
    pushMsg(WC.newCardMessage(
      "agent", "suggest",
      "아직 원고 본문이 없습니다. 목차를 확정하거나 원고의 [AI로 채우기]로 본문을 먼저 만들어 주세요.",
      { actions: WC.nextActions(store.session.stage) }
    ));
    render();
    scrollBottom(true);
  }

  function bind() {
    el.timeline.addEventListener("click", onTimelineClick);
    el.timeline.addEventListener("input", onTimelineInput);
    if (el.liveActions) el.liveActions.addEventListener("click", onLiveAction);

    el.send.addEventListener("click", onSend);
    el.input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSend(); }
    });
    el.input.addEventListener("input", autoGrow);

    el.homeForm.addEventListener("submit", function (e) {
      e.preventDefault();
      startWork({ line: el.homeLine.value, format: (ui.lastFormat || "blog") });
    });
    el.formatChips.addEventListener("click", function (e) {
      const b = e.target.closest("[data-format]");
      if (!b) return;
      ui.lastFormat = b.dataset.format;
      startWork({ line: el.homeLine.value, format: b.dataset.format });
    });
    el.homeDemo.addEventListener("click", function () {
      store.settings.demo = true;
      saveNow();
      startWork({ line: el.homeLine.value, format: (ui.lastFormat || "blog"), mode: "control" });
    });
    el.homeResume.addEventListener("click", function () { showWorkspace(); render(); });

    el.btnOutline.addEventListener("click", function () {
      Studio.state.outlineOpen = !Studio.state.outlineOpen;
      Studio.render();
    });
    el.btnMaterials.addEventListener("click", function () {
      Studio.state.drawerOpen = !Studio.state.drawerOpen;
      Studio.render();
    });

    el.modeControl.addEventListener("click", function () { setMode("control"); });
    el.modeAuto.addEventListener("click", function () { setMode("auto"); });

    $("btn-vault").addEventListener("click", function () { openModal("vault"); });
    $("btn-settings").addEventListener("click", function () { openModal("settings"); });
    $("btn-drafts").addEventListener("click", function () { openModal("drafts"); loadDrafts(); });
    $("btn-theme").addEventListener("click", toggleTheme);
    $("btn-brand").addEventListener("click", function () {
      if (hasWork()) {
        if (window.confirm("새 글을 시작할까요? 지금 원고는 화면에서 사라집니다(저장한 글은 GitHub에 남습니다).")) newArticle();
      } else {
        showHome();
      }
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-close]"), function (b) {
      b.addEventListener("click", function () { closeModal(b.dataset.close); });
    });
    [el.vaultModal, el.settingsModal, el.draftsModal].forEach(function (m) {
      m.addEventListener("click", function (e) { if (e.target === m) closeModal(m.id.replace("-modal", "")); });
    });

    $("vault-save-profile").addEventListener("click", function () {
      store.vault.profile = {
        role: el.vaultRole.value.trim(),
        projects: el.vaultProjects.value.trim(),
        audience: el.vaultAudience.value.trim()
      };
      store.vault.at = new Date().toISOString();
      scheduleSave();
      updateConn();
      toast("프로필을 저장했습니다. 다음 응답부터 근거 칩에 반영됩니다.", "ok", 3200);
    });
    $("vault-memo-add").addEventListener("click", function () {
      const text = String(el.vaultMemoInput.value || "").trim();
      if (!text) { toast("메모를 한 줄 적어 주세요.", "err"); return; }
      store.vault.memos = WC.uniq((store.vault.memos || []).concat([text])).slice(-12);
      el.vaultMemoInput.value = "";
      scheduleSave();
      renderVault();
      toast("메모를 추가했습니다 — 자료 서랍에 함께 뜹니다.", "ok", 2600);
    });
    el.vaultMemos.addEventListener("click", function (e) {
      const b = e.target.closest("[data-act='del-memo']");
      if (!b) return;
      const i = Number(b.dataset.idx);
      store.vault.memos = (store.vault.memos || []).filter(function (x, idx) { return idx !== i; });
      saveNow();
      renderVault();
    });
    $("vault-sync").addEventListener("click", syncVaultNow);
    $("vault-load-style").addEventListener("click", loadStyleFromGitHub);
    $("vault-clear-style").addEventListener("click", function () {
      store.vault.style.principles = [];
      store.settings.styleProfile = [];
      saveNow();
      renderVault();
      updateConn();
      toast("문체 원칙을 지웠습니다.", "", 2400);
    });
    el.vaultStyleList.addEventListener("click", function (e) {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      const act = b.dataset.act;
      const i = Number(b.dataset.idx);
      if (act === "edit-principle") { ui.styleEdit = i; renderVault(); return; }
      if (act === "cancel-principle") { ui.styleEdit = null; renderVault(); return; }
      if (act === "save-principle") {
        const input = el.vaultStyleList.querySelector("[data-act='principle-input']");
        const value = input ? String(input.value || "").trim() : "";
        if (!value) { toast("고칠 문장을 적어 주세요.", "err", 2400); return; }
        setStylePrinciples(WC.updateStylePrinciple(store.vault.style.principles, i, value));
        ui.styleEdit = null;
        renderVault();
        toast("문체 원칙을 고쳤습니다.", "ok", 2400);
        return;
      }
      if (act === "del-principle") {
        const removed = store.vault.style.principles[i];
        store.vault.style.principles = store.vault.style.principles.filter(function (x, idx) { return idx !== i; });
        store.settings.styleProfile = (store.settings.styleProfile || []).filter(function (x) { return x !== removed; });
        ui.styleEdit = null;
        saveNow();
        renderVault();
        updateConn();
        toast("문체 원칙을 지웠습니다.", "", 2000);
      }
    });
    el.vaultStyleList.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || !e.target.closest("[data-act='principle-input']")) return;
      if (e.isComposing) return;
      e.preventDefault();
      const save = el.vaultStyleList.querySelector("[data-act='save-principle']");
      if (save) save.click();
    });
    (function () {
      const add = $("vault-style-add");
      const input = $("vault-style-input");
      if (!add || !input) return;
      function addPrinciple() {
        const text = String(input.value || "").trim();
        if (!text) { toast("문체 원칙을 한 줄 적어 주세요.", "err", 2400); return; }
        const before = (store.vault.style.principles || []).length;
        const next = WC.addStylePrinciple(store.vault.style.principles, text);
        if (next.length === before) { toast("이미 있는 원칙입니다.", "", 2400); return; }
        setStylePrinciples(next);
        input.value = "";
        renderVault();
        toast("문체 원칙을 추가했습니다.", "ok", 2400);
      }
      add.addEventListener("click", addPrinciple);
      input.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        addPrinciple();
      });
    })();

    $("save-settings").addEventListener("click", saveSettingsFromForm);
    $("test-gemini").addEventListener("click", testGemini);
    $("test-github").addEventListener("click", testGithub);
    $("soul-reset").addEventListener("click", function () { el.setSoul.value = WC.SOUL_DEFAULT; toast("기본 편집자 헌법을 불러왔습니다. 저장을 눌러 적용하세요.", "", 2600); });
    $("soul-columnist").addEventListener("click", function () {
      el.setSoul.value = WC.SOUL_COLUMNIST;
      el.setSoul.focus();
      toast("전속 칼럼니스트 헌법을 불러왔습니다. 고쳐서 저장을 누르세요.", "", 3000);
    });
    $("soul-save").addEventListener("click", function () {
      store.settings.soul = el.setSoul.value;
      saveNow();
      toast("편집자 헌법을 저장했습니다.", "ok", 2600);
    });
    el.setModel.addEventListener("change", function () {
      el.setModelCustom.classList.toggle("hidden", el.setModel.value !== "__custom__");
    });
    $("clear-data").addEventListener("click", function () {
      if (!window.confirm("이 브라우저의 키·대화·원고를 모두 지웁니다. 계속할까요?")) return;
      try { localStorage.removeItem(LS_KEY); } catch (e) {}
      location.reload();
    });
    el.draftsAll.addEventListener("change", loadDrafts);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (Studio.state.sel) { Studio.state.sel = null; Studio.render(); }
        else if (Studio.state.drawerOpen) { Studio.state.drawerOpen = false; Studio.render(); }
      }
    });

    wireSpeech();
    wireSplit();
    autoGrow();
    bootFeedback();
  }

  function setMode(mode) {
    store.session.mode = mode === "auto" ? "auto" : "control";
    scheduleSave();
    updateModeUI();
    toast(mode === "auto"
      ? "Auto — 목차 승인 뒤 본문·자료·10%까지 한 번에 진행합니다."
      : "Control — 목차 → 초안 → 퇴고마다 확인합니다.", "", 3000);
  }

  function toggleTheme() {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    store.settings.theme = next;
    saveNow();
    updateConn();
  }

  /* ═══════════ 피드백 (v3.2) ═══════════
     💬 을 누르면 지금 화면을 담고, 캡처 위에 펜·요소 짚기·오류 로그를 붙여 GitHub 이슈로 보낸다. */

  function bootFeedback() {
    const Feedback = window.Feedback;
    if (!Feedback) return;
    Feedback.errors.install(window);
    ui.feedback = Feedback.createUI({
      settings: function () { return store.settings; },
      toast: toast,
      context: function () {
        const s = store.session || {};
        return {
          version: WC.VERSION,
          versionCode: WC.VERSION_CODE,
          stage: s.stage || "starter",
          mode: s.mode || "control",
          format: s.format || "",
          model: WC.resolveModel(store.settings),
          viewport: { w: window.innerWidth, h: window.innerHeight },
          dpr: window.devicePixelRatio || 1,
          extra: {
            "섹션": (s.sections || []).length,
            "대화": (s.messages || []).length,
            "자료": (s.materials || []).length,
            "키보드 포커스": document.activeElement && document.activeElement.id ? document.activeElement.id : "없음"
          }
        };
      }
    });
  }

  /* ═══════════ 시작 ═══════════ */

  /* 모달이 하나라도 열려 있으면 body.modal-open — 떠 있는 💬 가 시트 위에 겹치지 않게. */
  function watchModals() {
    const modals = Array.prototype.slice.call(document.querySelectorAll(".modal"));
    function sync() {
      const open = modals.some(function (m) { return !m.classList.contains("hidden"); });
      document.body.classList.toggle("modal-open", open);
    }
    if (window.MutationObserver) {
      const mo = new MutationObserver(sync);
      modals.forEach(function (m) { mo.observe(m, { attributes: true, attributeFilter: ["class"] }); });
    }
    sync();
  }

  function boot() {
    /* 앱(WebView)에서는 창이 이미 상태바·내비게이션바·키보드만큼 들어와 있다 — env() 를 다시 더하지 않는다. */
    if (WC.isInApp(navigator.userAgent)) document.documentElement.classList.add("in-app");
    document.documentElement.setAttribute("data-theme", store.settings.theme === "dark" ? "dark" : "light");
    /* 평소에는 2줄로 접힌 메타 스트립 — 열어 둔 상태는 새로 열 때 접는다. */
    if (store.session.meta) store.session.meta.open = false;
    renderFormatChips();
    bind();
    Studio.init({
      els: { pane: el.live, meta: el.meta, outline: el.outline, sheet: el.sheet, drawer: el.drawer, stats: el.stats, matCount: el.matCount, btnOutline: el.btnOutline },
      hooks: {
        session: function () { return store.session; },
        save: scheduleSave,
        toast: toast,
        titles: refreshTitles,
        makeMaterials: makeAiMaterials,
        research: researchForDrawer,
        getLibrary: function () { return (store.vault && store.vault.library) || []; },
        setLibrary: function (list) { store.vault.library = WC.normalizeLibrary(list); scheduleSave(); },
        fillSection: fillSection,
        directive: runDirective,
        afterInsert: function (mode, sec, m) {
          pushMsg(WC.newCardMessage("user", "text", (mode === "quote" ? "원문 인용" : "커서에 녹여 넣기") + " — " + m.title));
          pushMsg(WC.newCardMessage("agent", "text",
            (mode === "quote" ? "인용 블록을 커서 자리에 넣었습니다. " : "자료를 커서 문단에 녹였습니다. ") +
            "라이브 원고에서 [유지]/[되돌리기]로 정하세요."));
          renderTimeline();
          scrollBottom(true);
        }
      }
    });
    renderVault();
    watchModals();
    if (hasWork()) { showWorkspace(); render(); } else { showHome(); }
    Studio.render();
    if (hasWork()) scrollBottom(true);
    updateConn();
    if (el.homeLine) el.homeLine.focus();
    /* issue #6 — 키·PAT 가 없으면 설정 화면을 바로 연다. */
    openSetupOnStart();
    window.__aiw = {
      store: store, ui: ui, studio: Studio,
      render: render, save: saveNow,
      actions: {
        send: startWork, approve: approveOutline, trim: doTrim, finalize: finalize,
        fill: fillSection, directive: runDirective, articleDirective: runArticleDirective, newArticle: newArticle
      }
    };
  }

  boot();
})();
