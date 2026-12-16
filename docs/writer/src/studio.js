/*──────────────────────────────────────────────────────────────
  studio.js — v3.0 라이브 원고 창 (DOM)

  라이브 창의 다섯 가지를 맡는다.
    1) 접이식 메타 스트립 : 제목 후보 · 핵심 주제/각도
    2) 목차 아웃라인 바   : 점프 · 순서(↑/↓) · 추가 · 삭제 · 섹션 AI 채우기
    3) 문단 선택 지시      : 문장 탭 → 플로팅 입력 + 추천 칩 4종
    4) 자료 서랍 + 커서 핀 : [📚 자료] → 체크 → [커서에 녹여 넣기]/[원문 인용]
    5) 가시적 Diff        : 바뀐 문단 하이라이트 + [유지]/[되돌리기]

  세션 상태는 app.js 가 소유한다. 이 모듈은 읽고, 직접 고칠 수 있는 것만
  고친 뒤 hooks.save() 로 알린다. AI 호출은 전부 hooks 로 넘긴다.
──────────────────────────────────────────────────────────────*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./core.js"));
  else root.Studio = factory(root.WC);
})(typeof globalThis !== "undefined" ? globalThis : this, function (WC) {
  "use strict";

  if (!WC) throw new Error("core.js 가 먼저 로드되어야 합니다.");

  function h(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function btn(cls, text, act, data) {
    const b = h("button", cls, text);
    b.type = "button";
    if (act) b.dataset.act = act;
    Object.keys(data || {}).forEach(function (k) { b.dataset[k] = data[k]; });
    return b;
  }

  const Studio = {
    els: {},
    hooks: {},
    state: { sel: null, outlineOpen: true, drawerOpen: false },

    init(opts) {
      const o = opts || {};
      this.els = o.els || {};
      this.hooks = o.hooks || {};
      this.bind();
      return this;
    },

    session() { return this.hooks.session ? this.hooks.session() : null; },
    save() { if (this.hooks.save) this.hooks.save(); },
    toast(msg, kind, ms) { if (this.hooks.toast) this.hooks.toast(msg, kind, ms); },

    bind() {
      const pane = this.els.pane;
      if (!pane) return;
      pane.addEventListener("click", this.onClick.bind(this));
      pane.addEventListener("input", this.onInput.bind(this));
      pane.addEventListener("keydown", this.onKey.bind(this));
    },

    /* ═══════════ render ═══════════ */

    render() {
      const s = this.session();
      if (!s) return;
      this.renderMeta(s);
      this.renderOutline(s);
      this.renderSheet(s);
      this.renderDrawer(s);
      this.renderStats(s);
    },

    renderMeta(s) {
      const box = this.els.meta;
      if (!box) return;
      box.innerHTML = "";
      const meta = s.meta || {};
      const title = String(meta.title || "").trim() || WC.deriveTitle(s);
      const angle = String(meta.angle || "").trim() || String(s.topic || "").trim() || "핵심 주제/각도를 정해 주세요";

      const sum = btn("meta-sum", "", "meta-toggle");
      sum.setAttribute("aria-expanded", meta.open ? "true" : "false");
      sum.appendChild(h("span", "ms-kicker", "제목 · 핵심 주제/각도"));
      sum.appendChild(h("span", "ms-title", title || "제목 없음"));
      sum.appendChild(h("span", "ms-angle", angle));
      sum.appendChild(h("span", "ms-caret", meta.open ? "▴" : "▾"));
      box.appendChild(sum);

      if (!meta.open) {
        box.classList.remove("open");
        return;
      }
      box.classList.add("open");
      const body = h("div", "meta-body");
      const row = h("div", "mb-titles");
      (meta.titles || []).forEach(function (t) {
        const b = btn("title-cand" + (String(t) === String(meta.title) ? " on" : ""), t, "title-pick", { title: t });
        row.appendChild(b);
      });
      if (!(meta.titles || []).length) row.appendChild(h("span", "muted small", "제목 후보가 아직 없습니다."));
      row.appendChild(btn("btn tiny ghost", "✦ 제목 후보 재추천", "titles-again"));
      body.appendChild(row);

      const line = h("label", "mb-angle");
      line.appendChild(h("span", "", "핵심 주제/각도"));
      const input = h("input", "meta-angle-input");
      input.type = "text";
      input.value = String(meta.angle || "");
      input.placeholder = "예) 도구보다 선택이 남는다";
      input.autocomplete = "off";
      input.dataset.act = "angle-input";
      line.appendChild(input);
      body.appendChild(line);
      box.appendChild(body);
    },

    renderOutline(s) {
      const bar = this.els.outline;
      if (!bar) return;
      bar.innerHTML = "";
      bar.classList.toggle("hidden", !this.state.outlineOpen);
      if (this.els.btnOutline) this.els.btnOutline.classList.toggle("on", !!this.state.outlineOpen);
      if (!this.state.outlineOpen) return;

      const list = h("div", "oi-list");
      (s.sections || []).forEach(function (sec, i) {
        const row = h("div", "outline-item" + (String(sec.text || "").trim() ? " filled" : ""));
        row.dataset.sec = sec.id;
        const jump = h("button", "oi-head");
        jump.type = "button";
        jump.dataset.act = "outline-jump";
        jump.dataset.sec = sec.id;
        jump.appendChild(h("span", "oi-no", String(i + 1)));
        jump.appendChild(h("span", "oi-title", sec.heading));
        jump.appendChild(h("span", "oi-state", String(sec.text || "").trim() ? "초안" : "뼈대"));
        row.appendChild(jump);

        const ops = h("div", "oi-ops");
        ops.appendChild(btn("oi-btn", "↑", "sec-up", { sec: sec.id }));
        ops.appendChild(btn("oi-btn", "↓", "sec-down", { sec: sec.id }));
        ops.appendChild(btn("oi-btn", "＋", "sec-add", { sec: sec.id }));
        ops.appendChild(btn("oi-btn danger", "✕", "sec-del", { sec: sec.id }));
        row.appendChild(ops);
        list.appendChild(row);
      });
      bar.appendChild(list);
    },

    renderSheet(s) {
      const sheet = this.els.sheet;
      if (!sheet) return;
      const keepScroll = sheet.scrollTop;
      sheet.innerHTML = "";
      this.state.sel = this.state.sel && (s.sections || []).some(function (x) { return x.id === Studio.state.sel.secId; })
        ? this.state.sel : null;

      if (!(s.sections || []).length) {
        const empty = h("div", "live-empty");
        empty.appendChild(h("b", "", String(WC.articleText(s) || "").trim() ? "옮겨 온 글을 불러왔습니다." : "한 줄을 던지면 목차와 뼈대가 여기에 섭니다."));
        if (String(WC.articleText(s) || "").trim()) {
          empty.appendChild(h("p", "", "섹션으로 나누려면 상단 [📑 목차]에서 섹션을 추가하고 본문을 옮겨 담으세요."));
        }
        sheet.appendChild(empty);
        sheet.scrollTop = 0;
      } else {
        s.sections.forEach(function (sec, i) {
          sheet.appendChild(Studio.sectionNode(s, sec, i));
        });
        sheet.scrollTop = keepScroll;
      }
      this.renderFloat(s);
    },

    sectionNode(s, sec, i) {
      const diff = WC.findDiff(s.diffs, sec.id);
      const wrap = h("section", "sec" + (diff ? " has-diff" : "") + (s.cursor && s.cursor.secId === sec.id ? " cursor-here" : ""));
      wrap.id = "sec-" + sec.id;
      wrap.dataset.sec = sec.id;

      const head = h("header", "sec-head");
      head.appendChild(h("span", "sec-no", String(i + 1)));
      const title = h("h3", "sec-title", sec.heading);
      title.dataset.act = "outline-jump";
      title.dataset.sec = sec.id;
      head.appendChild(title);
      head.appendChild(h("span", "sec-state" + (String(sec.text || "").trim() ? " on" : ""), String(sec.text || "").trim() ? "초안" : "뼈대"));
      const ops = h("div", "sec-ops");
      ops.appendChild(btn("btn tiny" + (String(sec.text || "").trim() ? " ghost" : ""), "AI로 채우기", "sec-fill", { sec: sec.id }));
      if (String(sec.text || "").trim()) ops.appendChild(btn("btn tiny ghost", "다시 쓰기", "sec-rewrite", { sec: sec.id }));
      head.appendChild(ops);
      wrap.appendChild(head);

      if (sec.brief && !String(sec.text || "").trim()) wrap.appendChild(h("p", "sec-brief", "할 일 — " + sec.brief));

      const body = h("div", "sec-body");
      const text = String(sec.text || "").trim();
      if (!text) {
        const skel = h("div", "sec-skel");
        skel.appendChild(h("span", "", sec.brief || "이 섹션은 아직 비어 있습니다."));
        skel.appendChild(btn("btn tiny primary", "AI로 채우기", "sec-fill", { sec: sec.id }));
        body.appendChild(skel);
      } else {
        const chg = {};
        if (diff) WC.changedParagraphs(diff.before, diff.after).forEach(function (x) { chg[x] = true; });
        WC.paragraphsOf(text).forEach(function (p, pi) {
          body.appendChild(Studio.paraNode(s, sec, p, pi, chg[pi]));
          if (s.cursor && s.cursor.secId === sec.id && Number(s.cursor.para) === pi) {
            const pin = h("div", "cursor-pin", "여기에 삽입");
            pin.dataset.sec = sec.id;
            pin.dataset.para = String(pi);
            body.appendChild(pin);
          }
        });
      }
      wrap.appendChild(body);

      if (diff) {
        const bar = h("div", "diff-bar");
        bar.dataset.diff = diff.id;
        bar.appendChild(h("span", "db-badge", "방금 바뀐 문단"));
        bar.appendChild(h("span", "db-stats", WC.diffStats(diff.before, diff.after).label));
        bar.appendChild(btn("btn tiny primary", "유지", "keep", { diff: diff.id }));
        bar.appendChild(btn("btn tiny ghost", "되돌리기", "revert", { diff: diff.id }));
        wrap.appendChild(bar);
      }
      return wrap;
    },

    paraNode(s, sec, p, pi, changed) {
      const para = h("p", "para" + (changed ? " chg" : ""));
      para.dataset.sec = sec.id;
      para.dataset.para = String(pi);
      WC.splitSentences(p).forEach(function (sent, si) {
        if (si) para.appendChild(document.createTextNode(" "));
        const sp = h("span", "sent", sent);
        sp.dataset.act = "sel";
        sp.dataset.sec = sec.id;
        sp.dataset.para = String(pi);
        sp.dataset.i = String(si);
        if (this.state.sel && this.state.sel.secId === sec.id && this.state.sel.para === pi) sp.classList.add("sel");
        para.appendChild(sp);
      }.bind(this));
      para.appendChild(btn("ins-point", "＋", "pin", { sec: sec.id, para: String(pi) }));
      return para;
    },

    renderFloat(s) {
      const pane = this.els.pane;
      if (!pane) return;
      const old = pane.querySelector(".float-edit");
      if (old) old.remove();
      const sel = this.state.sel;
      if (!sel) return;
      const sec = (s.sections || []).filter(function (x) { return x.id === sel.secId; })[0];
      if (!sec) { this.state.sel = null; return; }
      const paragraph = WC.paraAt(sec.text, sel.para);
      if (!paragraph) { this.state.sel = null; return; }

      const box = h("div", "float-edit");
      box.appendChild(h("div", "fe-kicker", "고른 문단 · 지시하면 이 문단만 고칩니다"));
      box.appendChild(h("div", "fe-q", "“" + WC.clip(paragraph, 64) + "”"));
      const chips = h("div", "fe-chips");
      WC.DIRECTIVE_CHIPS.forEach(function (c) {
        chips.appendChild(btn("float-chip", c, "dchip", { chip: c, sec: sel.secId, para: String(sel.para) }));
      });
      box.appendChild(chips);
      const row = h("div", "fe-row");
      const input = h("input", "fe-input");
      input.type = "text";
      input.placeholder = "직접 지시 — 예: 이 문단을 두 문장으로";
      input.autocomplete = "off";
      input.dataset.act = "fe-input";
      row.appendChild(input);
      row.appendChild(btn("btn tiny primary", "보내기", "d-send", { sec: sel.secId, para: String(sel.para) }));
      row.appendChild(btn("btn tiny ghost", "닫기", "fe-close"));
      box.appendChild(row);
      pane.appendChild(box);
    },

    renderDrawer(s) {
      const d = this.els.drawer;
      if (!d) return;
      d.classList.toggle("open", !!this.state.drawerOpen);
      d.setAttribute("aria-hidden", this.state.drawerOpen ? "false" : "true");
      if (!this.state.drawerOpen) { d.innerHTML = ""; return; }
      d.innerHTML = "";
      const self = this;

      const head = h("div", "drawer-head");
      head.appendChild(h("b", "", "📚 참고 자료 서랍"));
      const mats = s.materials || [];
      const savedN = mats.filter(function (m) { return m && m.saved; }).length;
      head.appendChild(h("span", "drawer-count", mats.length + "건" + (savedN ? " · ★ 보관 " + savedN : "") + " · 체크한 자료만 원고에 들어갑니다"));
      head.appendChild(btn("btn tiny ghost drawer-x", "✕", "mat-close"));
      d.appendChild(head);

      const cur = s.cursor
        ? (function () {
            const sec = (s.sections || []).filter(function (x) { return x.id === s.cursor.secId; })[0];
            return "커서 — " + (sec ? sec.heading : "?") + " " + (Number(s.cursor.para) + 1) + "문단 끝";
          })()
        : "커서 없음 — 원고 문단 끝의 ＋를 눌러 자리를 잡으세요.";
      d.appendChild(h("div", "drawer-cursor" + (s.cursor ? " on" : ""), cur));

      /* v3.1 — 요청하면 조사해서 보관하기(🔎) + AI 자료 카드(✦). */
      const busy = this.state.aiBusy || "";
      const ai = h("div", "mat-ai" + (busy ? " busy" : ""));
      const row = h("div", "mat-ai-row");
      const input = h("input", "mat-ai-input");
      input.type = "text";
      input.placeholder = "조사할 것 — 예: 코드 리뷰 시간 통계";
      input.autocomplete = "off";
      input.enterKeyHint = "search";
      input.dataset.act = "ai-mat-input";
      input.disabled = !!busy;
      if (this.state.aiDraft) input.value = this.state.aiDraft;
      row.appendChild(input);
      const go = btn("btn tiny primary", busy === "research" ? "조사 중…" : "🔎 조사", "research-go");
      go.disabled = !!busy;
      go.title = "조사해서 출처 링크와 함께 보관함에 저장";
      row.appendChild(go);
      const mk = btn("btn tiny", busy === "cards" ? "만드는 중…" : "✦ 카드", "ai-mat-go");
      mk.disabled = !!busy;
      mk.title = "적은 요청으로 AI 자료 카드 만들기(출처 아님)";
      row.appendChild(mk);
      ai.appendChild(row);
      const chips = h("div", "mat-ai-chips");
      chips.appendChild(h("span", "mat-ai-label", "✦ AI 카드"));
      [["반론", "이 주장에 대한 가장 센 반론"], ["사례", "이 대목에 붙일 사례"], ["비유", "핵심을 보여 줄 비유"], ["확인할 숫자", "근거로 확인할 숫자"]]
        .forEach(function (c) {
          const b = btn("btn tiny mat-ai-chip", c[0], "ai-mat", { req: c[1] });
          b.disabled = !!busy;
          chips.appendChild(b);
        });
      ai.appendChild(chips);
      ai.appendChild(h("div", "mat-ai-note", "🔎 조사한 자료는 출처 링크와 함께 ★보관함에 남아 다음 글에도 이어집니다. ✦ 카드는 AI 생각이라 출처가 아니에요."));
      if (this.state.searchEntry) {
        /* Google 검색 그라운딩을 쓰면 Google 이 준 검색 제안을 그대로 보여 줘야 한다. 스크립트 없이 링크만 열리게 가둔다. */
        const frame = h("iframe", "mat-gsearch");
        frame.setAttribute("sandbox", "allow-popups allow-popups-to-escape-sandbox");
        frame.setAttribute("title", "Google 검색 제안");
        frame.srcdoc = this.state.searchEntry;
        ai.appendChild(frame);
      }
      d.appendChild(ai);

      const tags = WC.materialTags(mats);
      const tag = tags.indexOf(this.state.matTag) >= 0 ? this.state.matTag : "";
      if (tags.length) {
        const tr = h("div", "mat-tags");
        tr.appendChild(btn("btn tiny mat-tag" + (tag ? "" : " on"), "전체", "mat-tag", { tag: "" }));
        tags.forEach(function (t) { tr.appendChild(btn("btn tiny mat-tag" + (t === tag ? " on" : ""), "#" + t, "mat-tag", { tag: t })); });
        d.appendChild(tr);
      }

      const list = h("div", "mat-list");
      const shown = WC.filterByTag(mats, tag);
      if (!mats.length) {
        list.appendChild(h("div", "draft-empty", "위 칸에 조사할 것을 적고 🔎 조사를 누르면, 출처가 달린 자료가 여기 쌓입니다. 한 줄을 보내면 조사한 뉴스·HN·위키와 메모도 함께 들어옵니다."));
      }
      shown.forEach(function (m) {
        if (self.state.editMat === m.id) { list.appendChild(self.materialEditor(m)); return; }
        const card = h("label", "mat-card" + (m.checked ? " on" : ""));
        const cb = h("input", "mat-check");
        cb.type = "checkbox";
        cb.checked = !!m.checked;
        cb.dataset.act = "mat-check";
        cb.dataset.mat = m.id;
        card.appendChild(cb);
        const main = h("div", "mat-main");
        const top = h("div", "mat-top");
        top.appendChild(h("span", "mat-badge k-" + m.kind, WC.materialKindLabel(m.kind)));
        top.appendChild(h("span", "mat-source", m.source + (m.date ? " · " + m.date : "")));
        if (WC.needsCheck(m)) top.appendChild(h("span", "mat-unverified", "출처 없음 · 확인 필요"));
        main.appendChild(top);
        main.appendChild(h("div", "mat-title", m.title));
        if (m.snippet) main.appendChild(h("div", "mat-snip", WC.clip(m.snippet, 90)));
        if ((m.tags || []).length) main.appendChild(h("div", "mat-tagline", m.tags.map(function (t) { return "#" + t; }).join(" ")));
        card.appendChild(main);
        const side = h("div", "mat-side");
        const star = btn("mat-icon mat-star" + (m.saved ? " on" : ""), m.saved ? "★" : "☆", "mat-save", { mat: m.id });
        star.title = m.saved ? "보관함에서 빼기" : "보관함에 넣기(다음 글에도 이어짐)";
        side.appendChild(star);
        const edit = btn("mat-icon", "✎", "mat-edit", { mat: m.id });
        edit.title = "고치기·태그·지우기";
        side.appendChild(edit);
        if (m.url) {
          const link = h("a", "mat-link", "↗");
          link.href = m.url;
          link.target = "_blank";
          link.rel = "noopener";
          link.title = "원문 열기";
          side.appendChild(link);
        }
        card.appendChild(side);
        list.appendChild(card);
      });
      d.appendChild(list);

      const checked = WC.checkedMaterials(mats).length;
      const foot = h("div", "mat-foot");
      foot.appendChild(btn("btn tiny primary", "커서에 녹여 넣기" + (checked ? " · " + checked : ""), "insert-weave"));
      foot.appendChild(btn("btn tiny", "원문 인용", "insert-quote"));
      d.appendChild(foot);
    },

    /** 자료 한 건 고치기 — 제목·핵심·태그, 지우기. */
    materialEditor(m) {
      const box = h("div", "mat-card mat-editing");
      box.dataset.mat = m.id;
      const title = h("input", "mat-ed-title");
      title.type = "text";
      title.value = m.title || "";
      title.placeholder = "제목";
      title.dataset.field = "title";
      box.appendChild(title);
      const snip = h("textarea", "mat-ed-snip");
      snip.rows = 3;
      snip.value = m.snippet || "";
      snip.placeholder = "핵심 한두 줄";
      snip.dataset.field = "snippet";
      box.appendChild(snip);
      const tags = h("input", "mat-ed-tags");
      tags.type = "text";
      tags.value = (m.tags || []).join(", ");
      tags.placeholder = "태그 — 쉼표로 (예: 통계, 반론)";
      tags.dataset.field = "tags";
      box.appendChild(tags);
      if (m.url) box.appendChild(h("div", "mat-ed-url", "출처 " + m.url));
      const row = h("div", "mat-ed-row");
      row.appendChild(btn("btn tiny primary", "저장", "mat-edit-save", { mat: m.id }));
      row.appendChild(btn("btn tiny", "취소", "mat-edit-cancel", { mat: m.id }));
      row.appendChild(h("span", "spacer"));
      row.appendChild(btn("btn tiny danger", "지우기", "mat-del", { mat: m.id }));
      box.appendChild(row);
      return box;
    },
    renderStats(s) {
      if (this.els.stats) {
        const text = WC.articleText(s);
        this.els.stats.textContent = WC.fmtNum(WC.countCharsNoSpace(text)) + "자 · " + WC.splitSentences(text).length + "문장 · " + (s.sections || []).length + "섹션";
      }
      if (this.els.matCount) this.els.matCount.textContent = String((s.materials || []).length);
      if (this.els.btnOutline) this.els.btnOutline.classList.toggle("on", !!this.state.outlineOpen);
    },

    scrollTo(secId) {
      const sheet = this.els.sheet;
      const el = sheet && sheet.querySelector("#sec-" + secId);
      if (!sheet || !el) return;
      sheet.scrollTop = Math.max(0, el.offsetTop - 6);
      el.classList.add("jump");
      setTimeout(function () { el.classList.remove("jump"); }, 700);
    },

    /* ═══════════ events ═══════════ */

    onClick(e) {
      const node = e.target.closest("[data-act]");
      if (!node) return;
      const act = node.dataset.act;
      const s = this.session();
      if (!s) return;
      const secId = node.dataset.sec;

      if (act === "meta-toggle") { s.meta.open = !s.meta.open; this.save(); this.renderMeta(s); return; }
      if (act === "title-pick") {
        s.meta.title = String(node.dataset.title || "");
        this.save(); this.renderMeta(s);
        this.toast("제목을 바꿨습니다.", "ok", 1800);
        return;
      }
      if (act === "titles-again") { if (this.hooks.titles) this.hooks.titles(); return; }
      if (act === "outline-jump") { this.scrollTo(secId); return; }
      if (act === "sec-up" || act === "sec-down") {
        s.sections = WC.moveSection(s.sections, secId, act === "sec-up" ? "up" : "down");
        s.diffs = []; s.cursor = null;
        this.save(); this.render();
        this.toast("목차 순서를 바꿨습니다.", "", 1800);
        return;
      }
      if (act === "sec-add") {
        s.sections = WC.addSection(s.sections);
        s.diffs = []; s.cursor = null;
        this.save(); this.render();
        this.scrollTo(s.sections[s.sections.length - 1].id);
        this.toast("섹션을 추가했습니다.", "", 1800);
        return;
      }
      if (act === "sec-del") {
        if ((s.sections || []).length <= 1) { this.toast("섹션은 하나 이상 남겨야 합니다.", "err"); return; }
        s.sections = WC.removeSection(s.sections, secId);
        s.diffs = []; s.cursor = null;
        this.save(); this.render();
        this.toast("섹션을 삭제했습니다.", "", 1800);
        return;
      }
      if (act === "sec-fill" || act === "sec-rewrite") {
        if (this.hooks.fillSection) this.hooks.fillSection(secId, act === "sec-rewrite");
        return;
      }
      if (act === "pin") {
        s.cursor = { secId: secId, para: Number(node.dataset.para) || 0 };
        this.save(); this.render();
        this.toast("커서를 고정했습니다 — 서랍에서 자료를 골라 넣으세요.", "ok", 2400);
        return;
      }
      if (act === "sel") {
        this.state.sel = { secId: secId, para: Number(node.dataset.para) || 0 };
        this.renderSheet(s);
        const input = this.els.pane.querySelector(".float-edit .fe-input");
        if (input) input.focus();
        return;
      }
      if (act === "fe-close") { this.state.sel = null; this.renderSheet(s); return; }
      if (act === "dchip") {
        const chip = String(node.dataset.chip || "");
        this.state.sel = null;
        this.renderSheet(s);
        if (this.hooks.directive) this.hooks.directive(secId, Number(node.dataset.para) || 0, chip);
        return;
      }
      if (act === "d-send") {
        const input = this.els.pane.querySelector(".float-edit .fe-input");
        const text = input ? String(input.value || "").trim() : "";
        if (!text) { this.toast("지시를 한 줄 적어 주세요.", "err"); return; }
        this.state.sel = null;
        this.renderSheet(s);
        if (this.hooks.directive) this.hooks.directive(secId, Number(node.dataset.para) || 0, text);
        return;
      }
      if (act === "keep") {
        const id = node.dataset.diff;
        s.diffs = (s.diffs || []).filter(function (d) { return d.id !== id; });
        this.save(); this.render();
        this.toast("유지했습니다.", "ok", 1600);
        return;
      }
      if (act === "revert") {
        const id = node.dataset.diff;
        const diff = (s.diffs || []).filter(function (d) { return d.id === id; })[0];
        if (diff) {
          const sec = (s.sections || []).filter(function (x) { return x.id === diff.secId; })[0];
          if (sec) {
            sec.text = diff.before;
            sec.status = String(diff.before || "").trim() ? "filled" : "skeleton";
          }
          s.diffs = (s.diffs || []).filter(function (d) { return d.id !== id; });
        }
        this.save(); this.render();
        this.toast("되돌렸습니다.", "", 1800);
        return;
      }
      if (act === "mat-close") { this.state.drawerOpen = false; this.renderDrawer(s); return; }
      if (act === "mat-toggle") { this.state.drawerOpen = !this.state.drawerOpen; this.renderDrawer(s); return; }
      if (act === "mat-check") {
        const m = (s.materials || []).filter(function (x) { return x.id === node.dataset.mat; })[0];
        if (!m) return;
        m.checked = !!node.checked;
        /* 서랍 전체를 다시 그리지 않는다 — 체크하는 손 밑에서 목록이 바뀌지 않게. */
        const card = node.closest(".mat-card");
        if (card) card.classList.toggle("on", m.checked);
        const insert = this.els.drawer && this.els.drawer.querySelector("[data-act='insert-weave']");
        if (insert) {
          const n = WC.checkedMaterials(s.materials).length;
          insert.textContent = "커서에 녹여 넣기" + (n ? " · " + n : "");
        }
        this.save();
        return;
      }
      if (act === "insert-weave") { this.insertMaterials("weave"); return; }
      if (act === "insert-quote") { this.insertMaterials("quote"); return; }
      if (act === "research-go") {
        const box = this.els.drawer && this.els.drawer.querySelector("[data-act='ai-mat-input']");
        this.researchMaterials(box ? box.value : "");
        return;
      }
      if (act === "mat-tag") { this.state.matTag = node.dataset.tag || ""; this.renderDrawer(s); return; }
      if (act === "mat-save") {
        e.preventDefault();
        const m = this.findMat(s, node.dataset.mat);
        if (!m) return;
        m.saved = !m.saved;
        this.setLibrary(m.saved ? WC.saveToLibrary(this.library(), m) : WC.removeFromLibrary(this.library(), m));
        this.save();
        this.renderDrawer(s);
        this.toast(m.saved ? "보관함에 넣었어요. 다음 글에도 이어집니다." : "보관함에서 뺐어요.", "", 2000);
        return;
      }
      if (act === "mat-edit") { e.preventDefault(); this.state.editMat = node.dataset.mat; this.renderDrawer(s); return; }
      if (act === "mat-edit-cancel") { this.state.editMat = null; this.renderDrawer(s); return; }
      if (act === "mat-edit-save") {
        const box = node.closest(".mat-editing");
        const val = function (f) { const x = box && box.querySelector("[data-field='" + f + "']"); return x ? x.value : null; };
        const id = node.dataset.mat;
        s.materials = WC.updateMaterial(s.materials, id, { title: val("title"), snippet: val("snippet"), tags: val("tags") });
        const m = this.findMat(s, id);
        if (m && m.saved) this.setLibrary(WC.saveToLibrary(this.library(), m));
        this.state.editMat = null;
        this.save();
        this.renderDrawer(s);
        return;
      }
      if (act === "mat-del") {
        const m = this.findMat(s, node.dataset.mat);
        if (!m) return;
        s.materials = (s.materials || []).filter(function (x) { return x !== m; });
        if (m.saved) this.setLibrary(WC.removeFromLibrary(this.library(), m));
        this.state.editMat = null;
        this.save();
        this.renderDrawer(s);
        this.renderStats(s);
        this.toast("자료를 지웠어요" + (m.saved ? "(보관함에서도)." : "."), "", 2000);
        return;
      }
      if (act === "ai-mat" || act === "ai-mat-go") {
        let req = "";
        if (act === "ai-mat") req = node.dataset.req || "";
        else {
          const box = this.els.drawer && this.els.drawer.querySelector("[data-act='ai-mat-input']");
          req = box ? String(box.value || "").trim() : "";
        }
        this.makeAiMaterials(req);
        return;
      }
    },

    /** 서랍에서 AI 자료 만들기 — 호출은 hooks.makeMaterials 로 넘기고, 결과는 서랍 맨 위에 얹는다. */
    async makeAiMaterials(request) {
      const s = this.session();
      if (!s || this.state.aiBusy) return;
      if (!this.hooks.makeMaterials) { this.toast("AI 자료 만들기를 쓸 수 없습니다.", "err"); return; }
      this.state.aiBusy = "cards";
      this.renderDrawer(s);
      try {
        const items = await this.hooks.makeMaterials(request || "");
        const cur = this.session();
        if (cur && items && items.length) {
          cur.materials = WC.mergeAiMaterials(cur.materials, items);
          this.save();
          this.toast("AI 자료 " + items.length + "장을 서랍 맨 위에 넣었어요.", "", 2400);
        }
      } catch (e) {
        this.toast((e && e.message) || "AI 자료를 만들지 못했습니다.", "err", 4200);
      } finally {
        this.state.aiBusy = "";
        const cur = this.session();
        if (cur) { this.state.drawerOpen = true; this.renderDrawer(cur); this.renderStats(cur); }
      }
    },

    /** 서랍의 [🔎 조사] — 요청을 조사해 출처 링크가 달린 자료를 서랍 맨 위와 보관함에 넣는다. */
    async researchMaterials(request) {
      const s = this.session();
      if (!s || this.state.aiBusy) return;
      const req = String(request || "").trim();
      if (!req) { this.toast("무엇을 조사할지 적어 주세요.", "err", 2400); return; }
      if (!this.hooks.research) { this.toast("조사 기능을 쓸 수 없습니다.", "err"); return; }
      this.state.aiBusy = "research";
      this.state.aiDraft = req;
      this.renderDrawer(s);
      try {
        const out = (await this.hooks.research(req)) || {};
        const items = out.items || [];
        const cur = this.session();
        if (cur && items.length) {
          cur.materials = WC.addMaterials(cur.materials, items);
          let lib = this.library();
          items.slice().reverse().forEach(function (m) { if (m.saved) lib = WC.saveToLibrary(lib, m); });
          this.setLibrary(lib);
          this.state.searchEntry = out.entryPoint || "";
          this.state.aiDraft = "";
          this.state.matTag = "";
          this.save();
          const how = out.via === "google" ? "Google 검색으로 " : "";
          const unverified = items.filter(function (m) { return WC.needsCheck(m); }).length;
          this.toast(how + "자료 " + items.length + "건을 찾아 ★보관함에 넣었어요." +
            (unverified ? " 링크 없는 " + unverified + "건은 확인이 필요해요." : "") + (out.note ? " " + out.note : ""), "", 4200);
        }
      } catch (e) {
        this.toast((e && e.message) || "조사하지 못했습니다.", "err", 4200);
      } finally {
        this.state.aiBusy = "";
        const cur = this.session();
        if (cur) { this.state.drawerOpen = true; this.renderDrawer(cur); this.renderStats(cur); }
      }
    },

    library() { return this.hooks.getLibrary ? (this.hooks.getLibrary() || []) : []; },
    setLibrary(list) { if (this.hooks.setLibrary) this.hooks.setLibrary(list); },

    findMat(s, id) { return (s.materials || []).filter(function (x) { return x && x.id === id; })[0] || null; },

    onInput(e) {
      const node = e.target;
      const act = node.dataset && node.dataset.act;
      if (!act) return;
      const s = this.session();
      if (!s) return;
      if (act === "ai-mat-input") { this.state.aiDraft = String(node.value || ""); return; }
      if (act === "angle-input") {
        s.meta.angle = String(node.value || "");
        this.save();
        return;
      }
    },

    onKey(e) {
      if (e.key !== "Enter") return;
      const node = e.target;
      if (!node || !node.dataset) return;
      if (node.dataset.act === "ai-mat-input") {
        if (e.isComposing) return;
        e.preventDefault();
        this.researchMaterials(String(node.value || "").trim());
        return;
      }
      if (node.dataset.act !== "fe-input") return;
      e.preventDefault();
      const box = this.els.pane.querySelector(".float-edit [data-act='d-send']");
      if (box) box.click();
    },

    /* ═══════════ 자료 삽입 ═══════════ */

    insertMaterials(mode) {
      const s = this.session();
      if (!s) return;
      if (!s.cursor) { this.toast("원고에서 삽입할 지점(문단 끝 ＋)을 먼저 눌러 주세요.", "err", 3000); return; }
      const mats = WC.checkedMaterials(s.materials);
      if (!mats.length) { this.toast("서랍에서 자료를 하나 이상 체크하세요.", "err", 2600); return; }
      const sec = (s.sections || []).filter(function (x) { return x.id === s.cursor.secId; })[0];
      if (!sec) { this.toast("커서가 놓인 섹션을 찾지 못했습니다.", "err"); return; }
      const m = mats[0];
      const before = String(sec.text || "");
      const block = mode === "quote" ? WC.citationBlock(m) : WC.weaveSentence(m, sec.heading);
      if (!block) { this.toast("이 자료에는 넣을 내용이 없습니다.", "err"); return; }
      sec.text = mode === "quote"
        ? WC.insertAfterParagraph(before, s.cursor.para, block)
        : WC.appendToParagraph(before, s.cursor.para, block);
      sec.status = "revised";
      s.diffs = (s.diffs || []).filter(function (d) { return d.secId !== sec.id; })
        .concat([WC.makeDiff(sec.id, before, sec.text, "material")]);
      this.state.drawerOpen = false;
      this.save();
      this.render();
      if (this.hooks.afterInsert) this.hooks.afterInsert(mode, sec, m);
    },

    addSection() {
      const s = this.session();
      if (!s) return;
      s.sections = WC.addSection(s.sections);
      this.state.outlineOpen = true;
      this.save(); this.render();
    }
  };

  return Studio;
});
