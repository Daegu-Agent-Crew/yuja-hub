/*──────────────────────────────────────────────────────────────
  simple-v341.js — 심플 앱(v3.4.1) 전용 화면 다듬기

  1) ··· 메뉴의 [새글]
  2) 주제 영역을 펼치면 각도 칸이 두 줄(textarea) — 펼친 높이가 두 줄만큼 넉넉해진다
  3) 참고 자료 시트: 조사 영역과 목록 영역을 나눠 각각 스크롤
  4) 목록 [전체 선택/해제] · [선택 삭제], ★보관함 탭에서 보관·해제·삭제

  원래 화면(index.html)은 이 파일을 읽지 않는다. studio/app 의 동작은 건드리지 않고
  이미 그려진 DOM 만 다시 배치한다.
──────────────────────────────────────────────────────────────*/
(function () {
  "use strict";
  const app = window.__aiw;
  if (!app) return;
  const WC = window.WC;
  const $ = id => document.getElementById(id);
  const studio = app.studio;
  const menu = $("simple-menu");
  const materialModal = $("materials-modal");
  const drawer = $("materials-drawer");

  /* ── 1) ··· 메뉴의 [새글] ───────────────────────────────── */

  const newBtn = $("btn-new-article");
  if (newBtn) {
    newBtn.addEventListener("click", () => {
      const s = app.store.session || {};
      const hasWork = (s.messages || []).length > 0 || (s.sections || []).some(sec => String(sec.text || "").trim());
      if (hasWork && !window.confirm("새 글을 시작할까요? 지금 원고는 화면에서 사라집니다(저장한 글은 GitHub에 남습니다).")) return;
      tab = "session";
      app.actions.newArticle();
    });
  }

  /* ── 2) 주제 영역: 펼치면 각도 칸 두 줄 ─────────────────── */

  const renderMeta = studio.renderMeta;
  studio.renderMeta = function (session) {
    renderMeta.call(this, session);
    const strip = $("meta-strip");
    const input = strip && strip.querySelector(".meta-angle-input");
    if (!input || input.tagName === "TEXTAREA") return;
    const area = document.createElement("textarea");
    area.className = input.className + " meta-angle-area";
    area.rows = 2;
    area.value = input.value;
    area.placeholder = input.placeholder || "";
    area.autocomplete = "off";
    area.dataset.act = "angle-input";
    area.setAttribute("aria-label", "핵심 주제/각도");
    input.replaceWith(area);
    /* 펼치면 주제·각도가 먼저 보이고, 제목 후보가 그 아래로 간다. */
    const body = strip.querySelector(".meta-body");
    const angle = body && body.querySelector(".mb-angle");
    const titles = body && body.querySelector(".mb-titles");
    if (body && angle && titles && titles.previousElementSibling !== angle) body.insertBefore(angle, titles);
  };

  /* ── 3·4) 참고 자료 시트: 조사/목록 분리 · 전체 선택 · 보관함 ── */

  let tab = "session";
  const picked = new Set();
  let prevScroll = 0;
  let prevLibScroll = 0;

  function library() {
    return WC.normalizeLibrary((app.store.vault && app.store.vault.library) || []);
  }
  function setLibrary(list) {
    app.store.vault.library = WC.normalizeLibrary(list);
    app.save();
  }
  function sessionMaterials() {
    return app.store.session.materials || [];
  }
  function refresh() {
    studio.renderDrawer(app.store.session);
  }
  function label(m) {
    return WC.materialKindLabel(m.kind);
  }
  function element(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function tabBar(session, lib) {
    const bar = element("div", "mat-tabs");
    bar.setAttribute("role", "tablist");
    bar.setAttribute("aria-label", "자료 보기");
    [["session", "이번 글", (session.materials || []).length], ["library", "★ 보관함", lib.length]].forEach(function (item) {
      const b = element("button", "mat-tab" + (tab === item[0] ? " on" : ""), item[1] + " " + item[2]);
      b.type = "button";
      b.dataset.matTab = item[0];
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(tab === item[0]));
      bar.appendChild(b);
    });
    return bar;
  }

  function toolbar(session, lib) {
    const bar = element("div", "mat-toolbar");
    const all = element("label", "mat-select-all");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "mat-select-all";
    const items = tab === "library" ? lib : (session.materials || []);
    const chosen = tab === "library" ? items.filter(m => picked.has(m.id)).length : WC.checkedMaterials(items).length;
    box.checked = items.length > 0 && chosen === items.length;
    box.indeterminate = chosen > 0 && chosen < items.length;
    bar.appendChild(all);
    all.appendChild(box);
    all.appendChild(element("span", "", "전체 선택"));
    const count = element("span", "mat-sel-count", chosen ? chosen + "개 선택" : "");
    count.setAttribute("role", "status");
    bar.appendChild(count);
    const del = element("button", "btn tiny danger mat-bulk-del", tab === "library" ? "선택 삭제" : "선택 삭제");
    del.type = "button";
    del.disabled = chosen === 0;
    bar.appendChild(del);
    return bar;
  }

  function libraryList(lib) {
    const list = element("div", "library-list");
    if (!lib.length) {
      list.appendChild(element("div", "draft-empty", "★보관함이 비어 있습니다. 이번 글에서 자료의 ☆를 눌러 보관하면 다음 글에도 이어집니다."));
      return list;
    }
    lib.forEach(function (m) {
      const row = element("div", "lib-card" + (picked.has(m.id) ? " on" : ""));
      row.dataset.lib = m.id;
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "lib-check";
      cb.checked = picked.has(m.id);
      cb.dataset.lib = m.id;
      cb.setAttribute("aria-label", (m.title || "자료") + " 선택");
      row.appendChild(cb);

      const main = element("div", "lib-main");
      const top = element("div", "mat-top");
      top.appendChild(element("span", "mat-badge k-" + m.kind, label(m)));
      top.appendChild(element("span", "mat-source", m.source + (m.date ? " · " + m.date : "")));
      main.appendChild(top);
      main.appendChild(element("div", "mat-title", m.title));
      if (m.snippet) main.appendChild(element("div", "mat-snip", m.snippet.length > 90 ? m.snippet.slice(0, 90) + "…" : m.snippet));
      if ((m.tags || []).length) main.appendChild(element("div", "mat-tagline", m.tags.map(t => "#" + t).join(" ")));
      row.appendChild(main);

      const side = element("div", "lib-side");
      const add = element("button", "lib-btn", "＋ 이번 글");
      add.type = "button";
      add.dataset.libAdd = m.id;
      add.title = "이번 글 자료 목록에 넣기(보관함에는 그대로)";
      side.appendChild(add);
      const drop = element("button", "lib-btn danger", "✕");
      drop.type = "button";
      drop.dataset.libDel = m.id;
      drop.title = "보관함에서 지우기";
      drop.setAttribute("aria-label", "보관함에서 지우기");
      side.appendChild(drop);
      row.appendChild(side);
      list.appendChild(row);
    });
    return list;
  }

  function updateInsertCount() {
    const insert = drawer.querySelector("[data-act='insert-weave']");
    if (!insert) return;
    /* 심플 화면의 버튼 이름은 "맥락에 맞게" — 고른 수는 발치의 "N개 선택"이 보여 준다. */
    const simple = insert.textContent.indexOf("맥락에 맞게") >= 0;
    const n = WC.checkedMaterials(sessionMaterials()).length;
    insert.textContent = simple ? "맥락에 맞게" : "커서에 녹여 넣기" + (n ? " · " + n : "");
  }

  /** 발치의 "N개 선택" 도 목록 상태와 맞춘다. */
  function syncFootCount() {
    const foot = drawer.querySelector(".mat-foot .material-selection-count");
    if (foot) foot.textContent = WC.checkedMaterials(sessionMaterials()).length + "개 선택";
  }

  /* 목록에서 한 건씩 체크해도 전체 선택·일괄 삭제 상태가 따라온다. */
  drawer.addEventListener("change", function (e) {
    if (!e.target.classList.contains("mat-check")) return;
    const body = drawer.querySelector(".sheet-body");
    if (!body) return;
    const boxes = Array.prototype.slice.call(body.querySelectorAll(".mat-list .mat-check"));
    const chosen = boxes.filter(function (b) { return b.checked; }).length;
    const del = body.querySelector(".mat-bulk-del");
    if (del) del.disabled = chosen === 0;
    const count = body.querySelector(".mat-sel-count");
    if (count) count.textContent = chosen ? chosen + "개 선택" : "";
    const all = body.querySelector("#mat-select-all");
    if (all) {
      all.checked = boxes.length > 0 && chosen === boxes.length;
      all.indeterminate = chosen > 0 && chosen < boxes.length;
    }
    const sess = sessionMaterials();
    boxes.forEach(function (b) {
      const m = sess.filter(function (x) { return x && x.id === b.dataset.mat; })[0];
      if (m) m.checked = b.checked;
    });
    app.save();
    updateInsertCount();
    syncFootCount();
  });

  function bulkDelete() {
    if (tab === "library") {
      const lib = library();
      const ids = lib.filter(m => picked.has(m.id)).map(m => m.id);
      if (!ids.length) return;
      if (!window.confirm("보관함에서 " + ids.length + "건을 지울까요? 지운 자료는 다음 글에 이어지지 않습니다.")) return;
      setLibrary(WC.removeManyFromLibrary(lib, ids));
      const sess = sessionMaterials();
      let touched = false;
      const next = sess.map(function (m) {
        if (!m || ids.indexOf(m.id) < 0) return m;
        touched = true;
        return Object.assign({}, m, { saved: false });
      });
      if (touched) { app.store.session.materials = next; app.save(); }
      ids.forEach(id => picked.delete(id));
      refresh();
      studio.toast("보관함에서 " + ids.length + "건을 지웠어요.", "", 2400);
      return;
    }
    const sess = sessionMaterials();
    const chosen = WC.checkedMaterials(sess);
    if (!chosen.length) return;
    const inLibrary = chosen.filter(m => m.saved).length;
    const msg = "선택한 " + chosen.length + "건을 지웁니다." +
      (inLibrary ? "\n★보관함에 있는 " + inLibrary + "건은 보관함에서도 지웁니다." : "");
    if (!window.confirm(msg)) return;
    const ids = chosen.map(m => m.id);
    app.store.session.materials = WC.removeMaterialsByIds(sess, ids);
    if (inLibrary) setLibrary(WC.removeManyFromLibrary(library(), ids));
    refresh();
    studio.toast(ids.length + "건을 지웠어요" + (inLibrary ? "(보관함 " + inLibrary + "건 포함)." : "."), "", 2400);
  }

  function bindPanel(body, session, lib) {
    body.querySelectorAll("[data-mat-tab]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (tab === b.dataset.matTab) return;
        tab = b.dataset.matTab;
        refresh();
      });
    });
    const all = body.querySelector("#mat-select-all");
    if (all) {
      all.addEventListener("change", function () {
        const on = all.checked;
        if (tab === "library") {
          lib.forEach(m => { if (on) picked.add(m.id); else picked.delete(m.id); });
          body.querySelectorAll(".lib-check").forEach(cb => { cb.checked = on; cb.closest(".lib-card")?.classList.toggle("on", on); });
        } else {
          app.store.session.materials = WC.setAllMaterialsChecked(sessionMaterials(), on);
          body.querySelectorAll(".mat-list .mat-check").forEach(function (cb) {
            cb.checked = on;
            cb.closest(".mat-card")?.classList.toggle("on", on);
          });
          updateInsertCount();
          syncFootCount();
          app.save();
        }
        const del = body.querySelector(".mat-bulk-del");
        if (del) del.disabled = !on;
        const count = body.querySelector(".mat-sel-count");
        if (count) count.textContent = on ? (tab === "library" ? lib.length : sessionMaterials().length) + "개 선택" : "";
        all.indeterminate = false;
      });
    }
    const bulk = body.querySelector(".mat-bulk-del");
    if (bulk) bulk.addEventListener("click", bulkDelete);

    body.querySelectorAll(".lib-check").forEach(function (cb) {
      cb.addEventListener("change", function () {
        if (cb.checked) picked.add(cb.dataset.lib); else picked.delete(cb.dataset.lib);
        cb.closest(".lib-card")?.classList.toggle("on", cb.checked);
        const count = body.querySelector(".mat-sel-count");
        const chosen = lib.filter(m => picked.has(m.id)).length;
        if (count) count.textContent = chosen ? chosen + "개 선택" : "";
        const del = body.querySelector(".mat-bulk-del");
        if (del) del.disabled = chosen === 0;
        const allBox = body.querySelector("#mat-select-all");
        if (allBox) {
          allBox.checked = lib.length > 0 && chosen === lib.length;
          allBox.indeterminate = chosen > 0 && chosen < lib.length;
        }
      });
    });

    body.querySelectorAll("[data-lib-add]").forEach(function (b) {
      b.addEventListener("click", function () {
        const id = b.dataset.libAdd;
        const item = library().filter(m => m.id === id)[0];
        if (!item) return;
        const before = sessionMaterials().length;
        const next = WC.addLibraryMaterial(sessionMaterials(), library(), id);
        app.store.session.materials = next;
        app.save();
        studio.toast(next.length === before ? "이미 이번 글에 있는 자료입니다." : "이번 글 자료에 넣었어요 — ☆는 그대로 보관함에 있습니다.", "", 2600);
        if (next.length !== before) { tab = "session"; }
        refresh();
      });
    });

    body.querySelectorAll("[data-lib-del]").forEach(function (b) {
      b.addEventListener("click", function () {
        const id = b.dataset.libDel;
        const item = library().filter(m => m.id === id)[0];
        if (!item) return;
        if (!window.confirm("보관함에서 이 자료를 지울까요?\n\n" + (item.title || ""))) return;
        setLibrary(WC.removeManyFromLibrary(library(), [id]));
        const sess = sessionMaterials();
        let touched = false;
        app.store.session.materials = sess.map(function (m) {
          if (!m || m.id !== id) return m;
          touched = true;
          return Object.assign({}, m, { saved: false });
        });
        picked.delete(id);
        if (touched) app.save();
        refresh();
        studio.toast("보관함에서 지웠어요.", "", 2200);
      });
    });
  }

  const renderDrawer = studio.renderDrawer;
  studio.renderDrawer = function (session) {
    const wasOpen = !materialModal.classList.contains("hidden");
    const oldScroll = drawer.querySelector(".mat-list-scroll");
    if (oldScroll) prevScroll = oldScroll.scrollTop;
    const oldLib = drawer.querySelector(".library-scroll");
    if (oldLib) prevLibScroll = oldLib.scrollTop;
    renderDrawer.call(this, session);
    if (!this.state.drawerOpen) return;

    const body = drawer.querySelector(".sheet-body");
    if (!body || body.dataset.v341 === "1") return;
    body.dataset.v341 = "1";

    const lib = library();
    if (!wasOpen) tab = (session.materials || []).length ? "session" : (lib.length ? "library" : "session");

    const count = body.querySelector(".drawer-count");
    const cursor = body.querySelector(".drawer-cursor");
    const ai = body.querySelector(".mat-ai");
    const tags = body.querySelector(".mat-tags");
    const list = body.querySelector(".mat-list");
    const foot = drawer.querySelector(".mat-foot");

    body.innerHTML = "";
    body.classList.add("mat-sheet");
    if (count) body.appendChild(count);
    if (cursor) body.appendChild(cursor);
    body.appendChild(tabBar(session, lib));
    if (ai) body.appendChild(ai);
    body.appendChild(toolbar(session, lib));
    if (tags) body.appendChild(tags);

    const scroller = element("div", "mat-list-scroll");
    if (list) scroller.appendChild(list);
    scroller.hidden = tab !== "session";
    body.appendChild(scroller);

    const libScroll = element("div", "mat-list-scroll library-scroll");
    libScroll.appendChild(libraryList(lib));
    libScroll.hidden = tab !== "library";
    body.appendChild(libScroll);

    scroller.scrollTop = prevScroll;
    libScroll.scrollTop = prevLibScroll;

    /* 보관함 탭에서는 이번 글 전용 조작(태그 거르기·커서에 넣기)을 감춘다. */
    if (tags) tags.hidden = tab !== "session";
    if (foot) {
      const weave = foot.querySelector("[data-act='insert-weave']");
      const quote = foot.querySelector("[data-act='insert-quote']");
      const sel = foot.querySelector(".material-selection-count");
      [weave, quote, sel].forEach(node => { if (node) node.hidden = tab !== "session"; });
      let hint = foot.querySelector(".lib-foot-hint");
      if (tab === "library") {
        if (!hint) {
          hint = element("span", "lib-foot-hint", "★보관함은 다음 글에도 이어집니다. ‘＋ 이번 글’을 누르면 이번 글 서랍에 들어갑니다.");
          foot.prepend(hint);
        }
        hint.hidden = false;
      } else if (hint) {
        hint.hidden = true;
      }
    }

    bindPanel(body, session, lib);
  };

  studio.render();
})();
