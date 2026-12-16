/*
 * ai-progress.js — AI가 지금 무엇을 하는지 단계별로 보여 주는 진행 창.
 *
 * 「생성 중…」 점 세 개만으로는 일이 진행되는지 알 수 없다. 그래서 AI 작업마다
 *   - 어떤 일(목차 세우기·섹션 채우기·퇴고 …)을 하는지,
 *   - 그 안에서 지금 어느 단계(맥락 읽기·자료 검색·Gemini 요청·응답 받기)인지,
 *   - 각 단계가 몇 초째인지, 모델이 막혀 다른 모델로 넘어갔는지
 * 를 입력줄 바로 위의 작은 창에 실시간으로 적는다.
 *
 * 앱 코드는 건드리지 않는다. 불러온 뒤에 세 곳을 감싼다.
 *   1) Agent·Research·Gemini·GitHubIssues 의 함수 → 「일」 단위 단계
 *   2) fetch → Gemini·GitHub·웹 자료 요청 단위 단계(모델 이름, HTTP 상태, 받은 글자 수)
 * app.js 보다 먼저 실행되어야 첫 작업부터 잡힌다.
 */
(function () {
  "use strict";

  /* ── 「일」 이름표 ── */
  var LABELS = {
    Agent: {
      gatherContext: "내 맥락 모으기(지난 글·문체·메모)",
      makePlan: "글 계획 세우기",
      makeOutline: "목차 세우기",
      suggestTitles: "제목 후보 만들기",
      compose: "원고 쓰기",
      fillSection: "섹션 채우기",
      reviseParagraph: "문단 고치기",
      reviseArticle: "전체 퇴고하기",
      trimArticle: "분량 줄이기",
      learn: "내 문체 배우기",
      makeMaterials: "자료 카드 만들기",
      researchMaterials: "자료 조사하기"
    },
    Research: { collect: "웹에서 자료 모으기(뉴스·HN·위키)" },
    Gemini: { testConnection: "Gemini 연결 테스트" },
    GitHubIssues: {
      test: "GitHub 연결 테스트",
      recentWork: "GitHub에서 최근 작업 읽기",
      listIssues: "GitHub에서 지난 글 불러오기",
      getIssue: "GitHub에서 글 불러오기",
      createIssue: "GitHub에 글 저장하기",
      updateIssue: "GitHub에 고친 글 저장하기"
    }
  };

  var MAX_ROWS = 7;
  var HIDE_AFTER_MS = 3500;
  /* 앱은 「맥락 모으기 → 목차 → 제목」처럼 일을 잇달아 부른다. 일 사이의 아주 짧은 빈틈에서
     창을 끝내 버리면 단계가 매번 새로 시작되므로, 잠깐 기다렸다가 끝을 선언한다. */
  var SETTLE_MS = 600;

  /* ── 상태 ── */
  var run = null;      // 지금 보이는 한 번의 작업 묶음
  var depth = 0;       // 감싼 「일」이 몇 겹 돌고 있는지
  var seq = 0;
  var ticker = null;
  var hideTimer = null;
  var settleTimer = null;

  function now() { return Date.now(); }
  function secs(ms) { return Math.max(0, Math.round(ms / 1000)); }

  function startRun(label) {
    clearTimeout(hideTimer);
    clearTimeout(settleTimer);
    run = { label: label, start: now(), steps: [], open: 0, error: "", finished: false };
    ensurePanel();
    if (!ticker) ticker = setInterval(paint, 1000);
  }

  function addStep(label, detail) {
    clearTimeout(settleTimer);
    if (!run || run.finished) startRun(label);
    var step = { id: ++seq, label: label, detail: detail || "", state: "run", start: now(), end: 0 };
    run.steps.push(step);
    run.open++;
    paint();
    return step;
  }

  function endStep(step, state, detail) {
    if (!step || step.end) return;
    step.end = now();
    step.state = state || "ok";
    if (detail != null) step.detail = detail;
    if (run && run.steps.indexOf(step) >= 0) run.open = Math.max(0, run.open - 1);
    if (state === "err" && run && !run.error) run.error = detail || step.label;
    paint();
    maybeFinish();
  }

  function maybeFinish() {
    if (!run || run.open > 0 || depth > 0) return;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(finish, SETTLE_MS);
  }

  function finish() {
    if (!run || run.open > 0 || depth > 0 || run.finished) return;
    run.finished = true;
    run.end = now();
    paint();
    clearInterval(ticker); ticker = null;
    if (!run.error) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () { setVisible(false); }, HIDE_AFTER_MS);
    }
  }

  /* ── 창 ── */
  var panel = null, head = null, list = null, hint = null;

  function ensurePanel() {
    if (!panel) {
      panel = document.createElement("section");
      panel.id = "ai-progress";
      panel.className = "ai-progress";
      panel.setAttribute("role", "status");
      panel.setAttribute("aria-live", "polite");
      panel.setAttribute("aria-label", "AI 작업 진행");

      var top = document.createElement("div");
      top.className = "aip-top";
      head = document.createElement("div");
      head.className = "aip-head";
      var close = document.createElement("button");
      close.type = "button";
      close.className = "aip-close";
      close.setAttribute("aria-label", "진행 창 닫기");
      close.textContent = "✕";
      close.addEventListener("click", function () { setVisible(false); });
      top.appendChild(head);
      top.appendChild(close);

      list = document.createElement("ol");
      list.className = "aip-steps";
      hint = document.createElement("div");
      hint.className = "aip-hint";

      panel.appendChild(top);
      panel.appendChild(list);
      panel.appendChild(hint);
      document.body.appendChild(panel);
      window.addEventListener("resize", place);
    }
    setVisible(true);
  }

  function setVisible(on) {
    if (!panel) return;
    panel.classList.toggle("show", !!on);
    if (on) place();
  }

  /* 입력줄이 보이면 그 바로 위에, 아니면 화면 아래에 띄운다. */
  function place() {
    if (!panel) return;
    var bottom = 12;
    var composer = document.querySelector(".composer");
    if (composer && composer.offsetParent !== null) {
      var r = composer.getBoundingClientRect();
      if (r.height > 0 && r.top > 0) bottom = Math.max(12, window.innerHeight - r.top + 8);
    }
    panel.style.bottom = bottom + "px";
  }

  var ICON = { run: "⏳", ok: "✓", warn: "⚠️", err: "✕" };

  function paint() {
    if (!panel || !run) return;
    var t = now();
    var running = run.steps.filter(function (s) { return s.state === "run"; });
    var current = running.length ? running[running.length - 1] : null;
    var total = secs((run.end || t) - run.start);

    if (run.finished) {
      head.textContent = run.error
        ? "멈췄어요 · " + total + "초 — " + run.error
        : "끝났어요 · " + total + "초 · " + run.steps.length + "단계";
    } else {
      head.textContent = "AI 작업 중 · " + total + "초 — " + (current ? current.label : run.label);
    }
    panel.classList.toggle("done", run.finished && !run.error);
    panel.classList.toggle("failed", !!run.error);

    list.innerHTML = "";
    var shown = run.steps.slice(-MAX_ROWS);
    if (run.steps.length > shown.length) {
      var more = document.createElement("li");
      more.className = "aip-more";
      more.textContent = "… 앞의 " + (run.steps.length - shown.length) + "단계";
      list.appendChild(more);
    }
    shown.forEach(function (s) {
      var li = document.createElement("li");
      li.className = "aip-step " + s.state;
      var icon = document.createElement("span");
      icon.className = "aip-icon";
      icon.textContent = ICON[s.state] || "·";
      var body = document.createElement("span");
      body.className = "aip-label";
      body.textContent = s.label + (s.detail ? " — " + s.detail : "");
      var time = document.createElement("span");
      time.className = "aip-time";
      time.textContent = secs((s.end || t) - s.start) + "초";
      li.appendChild(icon);
      li.appendChild(body);
      li.appendChild(time);
      list.appendChild(li);
    });

    /* 오래 기다릴 때 무슨 일인지 한 줄 덧붙인다. */
    var waiting = running.filter(function (s) { return s.gemini; });
    var w = waiting.length ? secs(t - waiting[waiting.length - 1].start) : 0;
    if (!run.finished && w >= 60) {
      hint.textContent = "응답이 늦어요. 120초가 지나면 다른 모델로 넘어가요.";
    } else if (!run.finished && w >= 15) {
      hint.textContent = "Gemini가 아직 쓰는 중이에요. 긴 원고는 30초 넘게 걸리기도 해요.";
    } else {
      hint.textContent = "";
    }
    hint.hidden = !hint.textContent;
  }

  /* ── 1) 「일」 감싸기 ── */
  function isDemoCall(args) {
    var d = args && args[0];
    if (!d || typeof d !== "object") return false;
    if (d.demo === true) return true;
    if (d.demo == null && d.ctx && d.ctx.demo === true) return true;
    if (d.demo == null && !d.ctx && d.settings && window.WC && typeof window.WC.isDemo === "function") {
      try { return window.WC.isDemo(d.settings); } catch (e) {}
    }
    return false;
  }

  function detailFor(name, args) {
    var d = (args && args[0]) || {};
    if (name === "fillSection" && d.section && d.section.heading) {
      var total = (d.sections && d.sections.length) || 0;
      return "「" + d.section.heading + "」" + (total ? " (" + (Number(d.index || 0) + 1) + "/" + total + ")" : "");
    }
    if (name === "researchMaterials" || name === "makeMaterials") {
      var q = d.query || d.topic || d.line || "";
      return q ? "「" + String(q).slice(0, 30) + "」" : "";
    }
    return "";
  }

  function wrapObject(globalName) {
    var obj = window[globalName];
    var labels = LABELS[globalName];
    if (!obj || !labels) return;
    Object.keys(labels).forEach(function (name) {
      var fn = obj[name];
      if (typeof fn !== "function" || fn.__aip) return;
      var wrapped = function () {
        var args = arguments;
        var demo = isDemoCall(args);
        var label = labels[name];
        if (!run || run.finished) startRun(label);
        var step = addStep(label, [detailFor(name, args), demo ? "데모(AI 호출 없음)" : ""].filter(Boolean).join(" · "));
        depth++;
        var result;
        try {
          result = fn.apply(this, args);
        } catch (e) {
          depth--;
          endStep(step, "err", (e && e.message) || "실패");
          throw e;
        }
        if (result && typeof result.then === "function") {
          return result.then(function (v) {
            depth--;
            endStep(step, "ok");
            return v;
          }, function (e) {
            depth--;
            endStep(step, "err", (e && e.message) || "실패");
            throw e;
          });
        }
        depth--;
        endStep(step, "ok");
        return result;
      };
      wrapped.__aip = true;
      obj[name] = wrapped;
    });
  }

  ["Agent", "Research", "Gemini", "GitHubIssues"].forEach(wrapObject);

  /* ── 2) 네트워크 요청 감싸기 ── */
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  var lastGeminiFailed = false;

  function describe(url, init) {
    var u;
    try { u = new URL(String(url), location.href); } catch (e) { return null; }
    var method = String((init && init.method) || "GET").toUpperCase();
    if (u.hostname === "generativelanguage.googleapis.com") {
      var m = /\/models\/([^/:]+)(?::(\w+))?/.exec(u.pathname);
      var model = m ? decodeURIComponent(m[1]) : "Gemini";
      var action = m && m[2];
      if (!action) return { gemini: false, label: "모델 정보 확인", detail: model };
      var withSearch = false;
      try { withSearch = /"tools"\s*:/.test(String((init && init.body) || "")); } catch (e) {}
      var label = (lastGeminiFailed ? "다른 모델로 다시 요청" : "Gemini에 요청 보냄") + " · " + model;
      return { gemini: true, label: label, detail: withSearch ? "Google 검색 포함 · 답을 기다리는 중" : "답을 기다리는 중" };
    }
    if (u.hostname === "api.github.com") {
      return { gemini: false, label: method === "GET" ? "GitHub에서 읽는 중" : "GitHub에 쓰는 중", detail: u.pathname.split("/").slice(-1)[0] || "" };
    }
    if (u.origin === location.origin) return null;  // 같은 사이트의 파일은 표시하지 않는다.
    return { gemini: false, label: "웹 자료 읽는 중", detail: u.hostname };
  }

  if (realFetch) {
    window.fetch = function (url, init) {
      var info = null;
      try { info = describe(url && url.url ? url.url : url, init); } catch (e) { info = null; }
      // AI 작업 밖의 GitHub·웹 요청(저장, 피드백 등)은 창을 띄우지 않는다. Gemini 요청은 늘 보인다.
      if (!info || (!info.gemini && (!run || run.finished))) return realFetch(url, init);
      if (info.gemini && (!run || run.finished)) startRun("AI 응답 만들기");
      var step = addStep(info.label, info.detail);
      step.gemini = info.gemini;
      return realFetch(url, init).then(function (res) {
        if (!res.ok) {
          var why = res.status === 429 ? "한도 초과" : res.status === 404 ? "모델 없음" : res.status >= 500 ? "서버 혼잡" : "거절됨";
          if (info.gemini) lastGeminiFailed = true;
          endStep(step, "warn", "HTTP " + res.status + " · " + why);
          return res;
        }
        if (info.gemini) {
          lastGeminiFailed = false;
          step.detail = "답 받음 · 읽는 중";
          paint();
          res.clone().text().then(function (body) {
            var chars = 0, tokens = 0;
            try {
              var j = JSON.parse(body);
              var c = j.candidates && j.candidates[0];
              var parts = (c && c.content && c.content.parts) || [];
              chars = parts.map(function (p) { return p.text || ""; }).join("").length;
              tokens = (j.usageMetadata && j.usageMetadata.candidatesTokenCount) || 0;
            } catch (e) {}
            endStep(step, "ok", chars ? "답 받음 · " + chars.toLocaleString() + "자" + (tokens ? " (" + tokens.toLocaleString() + "토큰)" : "") : "답 받음");
          }, function () { endStep(step, "ok", "답 받음"); });
        } else {
          endStep(step, "ok", step.detail);
        }
        return res;
      }, function (e) {
        var timeout = e && e.name === "AbortError";
        if (info.gemini) lastGeminiFailed = true;
        // 요청 하나가 실패해도 앱이 다른 모델·다른 출처로 넘어가므로 경고로만 적는다.
        // 일 전체가 실패하면 그 「일」 단계가 실패로 표시된다.
        endStep(step, "warn", timeout ? "응답이 120초를 넘겨 끊음" : "연결 실패");
        throw e;
      });
    };
  }

  /* 테스트·디버깅용 — 화면 밖에서 진행 상태를 읽을 수 있게. */
  window.AIProgress = {
    current: function () { return run; },
    panel: function () { return panel; }
  };
})();
