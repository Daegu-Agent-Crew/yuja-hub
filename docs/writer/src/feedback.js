/*──────────────────────────────────────────────────────────────
  feedback.js — v3.2 피드백 지시 보내기

  쓰다가 막힌 자리에서 바로 에이전트에게 수정을 시킨다.
    1) 지금 화면 캡처       : 앱은 네이티브(PixelCopy)로, 웹은 안내 문구
    2) 캡처 위 빨간 동그라미 : HTML5 Canvas 오버레이([↩ 지우기])
    3) 화면 요소 짚기        : 탭한 요소의 tag·id·class·text·selector·rect·viewport
    4) 유형 칩 + 오류 로그    : window.error·unhandledrejection·Gemini 5xx 링 버퍼(15건)
       → GitHub 이슈(캡처는 feedback-assets 브랜치에 올려 본문에 붙인다)

  DOM 코드와 순수 로직을 함께 둔다(브라우저에서는 window.Feedback, Node 테스트는 module.exports).
──────────────────────────────────────────────────────────────*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Feedback = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION_FALLBACK = "3.3.1";
  const API = "https://api.github.com";
  const MAX_ERRORS = 15;
  const ASSET_BRANCH = "feedback-assets";
  const ASSET_DIR = "feedback-assets";
  const DEFAULT_REPO = "Daegu-Agent-Crew/ai-writing-app";
  const FAB_KEY = "ai-writing-app:fb-pos";
  const TITLE_MAX = 90;
  const TEXT_MAX = 4000;
  const CAPTURE_PLACEHOLDER = "{{CAPTURE}}";

  const TYPES = [
    { key: "bug", emoji: "🐛", label: "오류", title: "오류" },
    { key: "layout", emoji: "🎨", label: "화면·배치", title: "화면·배치" },
    { key: "feature", emoji: "✨", label: "기능", title: "기능" },
    { key: "copy", emoji: "📝", label: "문구", title: "문구" }
  ];
  const DEFAULT_TYPE = "layout";

  const STAGE_LABELS = {
    starter: "시작(홈)",
    outline: "① 목차",
    plan: "② 초안 선택",
    draft: "② 본문",
    review: "③ 퇴고",
    done: "완료"
  };

  function typeOf(key) {
    const want = String(key || "").trim();
    return TYPES.filter(function (t) { return t.key === want; })[0] || TYPES.filter(function (t) { return t.key === DEFAULT_TYPE; })[0];
  }

  function typeChips() {
    return TYPES.map(function (t) { return t.emoji + " " + t.label; });
  }

  function normWs(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }

  function clip(s, n) {
    const chars = Array.from(normWs(s));
    return chars.length > n ? chars.slice(0, n).join("") : chars.join("");
  }

  function parseRepo(input) {
    const s = String(input || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const m = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
    return m ? { owner: m[1], repo: m[2], full: m[1] + "/" + m[2] } : null;
  }

  /* ══════════ 1. 요소 짚기(메타데이터) ══════════ */

  function selectorOf(el, doc) {
    if (!el || el.nodeType !== 1) return "";
    const parts = [];
    let node = el;
    let guard = 0;
    while (node && node.nodeType === 1 && guard++ < 8) {
      if (node === doc.body) { parts.unshift("body"); break; }
      if (node === doc.documentElement) { parts.unshift("html"); break; }
      let part = String(node.tagName || "").toLowerCase();
      if (!part) break;
      if (node.id) {
        part += "#" + String(node.id).trim().replace(/\s+/g, "_");
        parts.unshift(part);
        break;
      }
      const cls = typeof node.className === "string" ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
      if (cls.length) part += "." + cls.join(".");
      const parent = node.parentElement;
      if (parent) {
        const same = Array.prototype.filter.call(parent.children, function (c) { return c.tagName === node.tagName; });
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(node) + 1) + ")";
      }
      parts.unshift(part);
      node = parent;
    }
    return parts.join(" > ");
  }

  function elementText(el) {
    if (!el) return "";
    const raw = el.getAttribute && (el.getAttribute("aria-label") || el.getAttribute("title"));
    const text = raw || el.innerText || el.textContent || "";
    return clip(text, 60);
  }

  /** 탭한 요소 하나를 이슈에 실을 만큼만 뽑는다. */
  function pickElement(el, win) {
    if (!el || el.nodeType !== 1) return null;
    const w = win || (typeof window !== "undefined" ? window : null);
    const doc = (w && w.document) || el.ownerDocument;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
    return {
      tag: String(el.tagName || "").toLowerCase(),
      id: String(el.id || ""),
      className: typeof el.className === "string" ? clip(el.className, 90) : "",
      text: elementText(el),
      selector: selectorOf(el, doc),
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      viewport: {
        w: (w && w.innerWidth) || (doc && doc.documentElement && doc.documentElement.clientWidth) || 0,
        h: (w && w.innerHeight) || (doc && doc.documentElement && doc.documentElement.clientHeight) || 0
      }
    };
  }

  function describeElement(m) {
    if (!m) return "";
    const bits = [];
    bits.push("`" + (m.tag || "?") + "`");
    if (m.id) bits.push("`#" + m.id + "`");
    if (m.className) bits.push("`." + String(m.className).split(/\s+/).slice(0, 2).join(".") + "`");
    if (m.text) bits.push("“" + m.text + "”");
    if (m.rect) {
      const vp = m.viewport ? " (뷰포트 " + m.viewport.w + "×" + m.viewport.h + ")" : "";
      bits.push(m.rect.x + "," + m.rect.y + " · " + m.rect.w + "×" + m.rect.h + vp);
    }
    return bits.join(" · ");
  }

  /* ══════════ 2. 오류 링 버퍼 ══════════ */

  function createErrorLog(max) {
    const limit = Math.max(1, Number(max) || MAX_ERRORS);
    const list = [];
    function record(kind, message, extra) {
      const item = {
        at: new Date().toISOString(),
        kind: String(kind || "error"),
        message: clip(message, 400) || "(빈 메시지)"
      };
      if (extra && extra.status) item.status = Number(extra.status) || 0;
      if (extra && extra.model) item.model = String(extra.model);
      if (extra && extra.source) item.source = clip(extra.source, 160);
      list.unshift(item);
      if (list.length > limit) list.length = limit;
      return item;
    }
    return {
      limit: limit,
      record: record,
      all: function () { return list.slice(); },
      count: function () { return list.length; },
      clear: function () { list.length = 0; },
      /** window.error / unhandledrejection 를 모은다. */
      install: function (win) {
        const w = win || (typeof window !== "undefined" ? window : null);
        if (!w || w.__aiwFeedbackErrors) return false;
        w.__aiwFeedbackErrors = true;
        w.addEventListener("error", function (e) {
          const where = e && e.target && e.target !== w && e.target.tagName
            ? String(e.target.tagName).toLowerCase() + " " + (e.target.src || e.target.href || "")
            : "";
          record("window-error", (e && (e.message || (e.error && e.error.message))) || "스크립트 오류", { source: where });
        }, true);
        w.addEventListener("unhandledrejection", function (e) {
          const r = e && e.reason;
          record("unhandled", (r && (r.message || r)) || "처리되지 않은 거부", { status: r && r.status });
        });
        const G = w.Gemini;
        if (G && typeof G.generate === "function" && !G.__feedbackWrapped) {
          const original = G.generate;
          const wrapped = async function (opts) {
            try {
              return await original.apply(G, arguments);
            } catch (err) {
              record("gemini", (err && err.message) || "Gemini 오류", {
                status: err && err.status,
                model: (opts && opts.model) || ""
              });
              throw err;
            }
          };
          wrapped.__feedbackWrapped = true;
          G.generate = wrapped;
        }
        return true;
      }
    };
  }

  const errors = createErrorLog(MAX_ERRORS);

  function recordError(kind, message, extra) {
    return errors.record(kind, message, extra);
  }

  function timeOnly(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") + ":" + String(d.getSeconds()).padStart(2, "0");
  }

  function errorLines(list) {
    return (list || []).map(function (e) {
      const bits = ["[" + timeOnly(e.at) + "]", e.kind];
      if (e.status) bits.push("HTTP " + e.status);
      bits.push("— " + e.message);
      if (e.model) bits.push("(" + e.model + ")");
      if (e.source) bits.push("@" + e.source);
      return "- " + bits.join(" ");
    });
  }

  function contextBlock(ctx) {
    const c = ctx || {};
    const vp = c.viewport || {};
    const lines = [];
    lines.push("- 앱 버전: v" + (c.version || VERSION_FALLBACK) + (c.versionCode ? " (versionCode " + c.versionCode + ")" : ""));
    lines.push("- 화면: " + (vp.w || "?") + "×" + (vp.h || "?") + (c.dpr ? " · dpr " + c.dpr : ""));
    lines.push("- 현재 단계: " + (STAGE_LABELS[c.stage] || c.stage || "?") + (c.mode ? " · " + c.mode : ""));
    if (c.format) lines.push("- 글 포맷: " + c.format);
    lines.push("- 선택 모델: " + (c.model || "?"));
    if (c.platform) lines.push("- 플랫폼: " + c.platform);
    lines.push("- 보낸 시각: " + (c.at || new Date().toISOString()));
    if (c.ua) lines.push("- 사용자 에이전트: " + clip(c.ua, 180));
    if (c.note) lines.push("- 비고: " + clip(c.note, 200));
    return lines.join("\n");
  }

  /* ══════════ 3. 이슈 제목·본문 ══════════ */

  function buildIssueTitle(typeKey, text) {
    const t = typeOf(typeKey);
    const first = (normWs(text).split(/(?<=[.!?。])\s/)[0] || normWs(text)).replace(/[.!?。]+$/, "");
    const body = clip(first, 60) || "화면에서 보낸 피드백";
    return clip(t.emoji + " " + t.title + " — " + body, TITLE_MAX) || t.emoji + " " + t.title;
  }

  function buildIssueBody(input) {
    const o = input || {};
    const t = typeOf(o.type);
    const ctx = o.context || {};
    const list = o.errors || errors.all();
    const parts = [];

    parts.push("## " + t.emoji + " " + t.title);
    parts.push("");
    if (normWs(o.text)) {
      parts.push(normWs(o.text).slice(0, TEXT_MAX));
      parts.push("");
    }
    if (o.element) {
      parts.push("**짚은 요소**");
      parts.push("");
      parts.push("- " + describeElement(o.element));
      if (o.element.selector) parts.push("- 선택자: `" + String(o.element.selector).replace(/`/g, "'") + "`");
      parts.push("");
    }
    if (o.captureNote) {
      parts.push("> " + clip(o.captureNote, 220));
      parts.push("");
    }
    parts.push(o.imageUrl ? "![화면 캡처](" + o.imageUrl + ")" : "");
    if (o.imageUrl) parts.push("");

    const summary = "🧾 자동 첨부 — v" + (ctx.version || VERSION_FALLBACK) +
      " · " + ((ctx.viewport && ctx.viewport.w) || "?") + "×" + ((ctx.viewport && ctx.viewport.h) || "?") +
      " · " + (STAGE_LABELS[ctx.stage] || ctx.stage || "?") +
      (ctx.model ? " · " + ctx.model : "");
    parts.push("<details><summary>" + summary + "</summary>");
    parts.push("");
    parts.push(contextBlock(ctx));
    if (Object.keys(ctx.extra || {}).length) {
      Object.keys(ctx.extra).forEach(function (k) {
        parts.push("- " + k + ": " + clip(ctx.extra[k], 120));
      });
    }
    parts.push("");
    if (list.length) {
      parts.push("**최근 오류 " + list.length + "건**");
      parts.push("");
      parts.push("```");
      parts.push(errorLines(list).join("\n"));
      parts.push("```");
    } else {
      parts.push("**최근 오류** 없음");
    }
    parts.push("");
    parts.push("</details>");
    parts.push("");
    parts.push("_앱의 💬 피드백에서 보냈습니다._");

    return parts.filter(function (p) { return p !== null; }).join("\n").replace(/\n{4,}/g, "\n\n\n");
  }

  function webIssueUrl(repo, title, body) {
    const parsed = parseRepo(repo) || parseRepo(DEFAULT_REPO);
    const q = ["title=" + encodeURIComponent(clip(title, 200)), "body=" + encodeURIComponent(String(body || "").slice(0, 6000))];
    return "https://github.com/" + parsed.full + "/issues/new?" + q.join("&");
  }

  /* ══════════ 4. 이미지 업로드 + 이슈 등록 ══════════ */

  function pad2(n) { return String(n).padStart(2, "0"); }

  function imagePath(now, id) {
    const d = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();
    const stamp = d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    const clock = pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
    const tail = String(id || Math.random().toString(36).slice(2, 8)).replace(/[^a-z0-9]/gi, "").slice(0, 8) || "shot";
    return ASSET_DIR + "/" + stamp + "/" + clock + "-" + tail + ".png";
  }

  function dataUrlToBase64(dataUrl) {
    const s = String(dataUrl || "");
    const i = s.indexOf(",");
    if (!/^data:image\//i.test(s) || i < 0) return "";
    return s.slice(i + 1);
  }

  function rawUrl(repo, branch, path) {
    const parsed = parseRepo(repo) || parseRepo(DEFAULT_REPO);
    return "https://raw.githubusercontent.com/" + parsed.full + "/" + encodeURIComponent(branch) +
      "/" + String(path).split("/").map(encodeURIComponent).join("/");
  }

  function apiErr(status, bodyText, what) {
    let detail = "";
    try { detail = (JSON.parse(bodyText) || {}).message || ""; } catch (e) { detail = String(bodyText || "").slice(0, 140); }
    if (status === 401) return "GitHub 토큰이 유효하지 않습니다(401).";
    if (status === 403) return "권한이 없습니다(403). PAT에 Contents·Issues 쓰기 권한이 있는지 확인하세요. " + detail;
    if (status === 404) return (what || "저장소") + "를 찾을 수 없습니다(404).";
    if (status === 422) return "요청이 거부되었습니다(422). " + detail;
    if (status >= 500) return "GitHub 서버 오류(" + status + ").";
    return "GitHub 오류(" + status + "). " + detail;
  }

  async function call(path, opts) {
    const o = opts || {};
    const f = o.fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!f) throw new Error("네트워크를 쓸 수 없습니다.");
    const res = await f(API + path, {
      method: o.method || "GET",
      headers: Object.assign({
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + o.token,
        "X-GitHub-Api-Version": "2022-11-28"
      }, o.body ? { "Content-Type": "application/json" } : {}),
      body: o.body ? JSON.stringify(o.body) : undefined
    });
    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
    if (!res.ok) {
      const e = new Error(apiErr(res.status, text, o.what));
      e.status = res.status;
      e.data = data;
      throw e;
    }
    return data;
  }

  /** feedback-assets 브랜치를 쓰고, 없으면 main 에서 딴다. 실패하면 sub 에 알린다. */
  async function ensureBranch(o) {
    const parsed = parseRepo(o.repo);
    if (!parsed) return { ok: false, reason: "저장소 형식이 올바르지 않습니다." };
    const branch = o.branch || ASSET_BRANCH;
    const base = o.base || "main";
    /* matching-refs 는 없으면 200 + 빈 배열이라, 있음/없음을 404 없이 확인한다(콘솔도 조용하다). */
    try {
      const refs = await call("/repos/" + parsed.full + "/git/matching-refs/heads/" + encodeURIComponent(branch), { token: o.token, fetchImpl: o.fetchImpl });
      const has = Array.isArray(refs) && refs.some(function (r) { return String((r && r.ref) || "").indexOf("refs/heads/" + branch) === 0; });
      if (has) return { ok: true, branch: branch, created: false };
    } catch (e) {
      if (e.status !== 404) return { ok: false, reason: e.message };
    }
    try {
      const head = await call("/repos/" + parsed.full + "/git/ref/heads/" + encodeURIComponent(base), { token: o.token, fetchImpl: o.fetchImpl });
      const sha = head && head.object && head.object.sha;
      if (!sha) return { ok: false, reason: base + " 브랜치 커밋을 읽지 못했습니다." };
      await call("/repos/" + parsed.full + "/git/refs", {
        token: o.token, method: "POST", fetchImpl: o.fetchImpl,
        body: { ref: "refs/heads/" + branch, sha: sha }
      });
      return { ok: true, branch: branch, created: true };
    } catch (e) {
      return { ok: false, reason: e.message };
    }
  }

  /**
   * 캡처 PNG(data URL)를 Contents API 로 올린다.
   * 브랜치를 못 만들면 main 에 올리고 그 사실을 warning 으로 돌려준다(이슈 본문은 그대로).
   */
  async function uploadImage(o) {
    const parsed = parseRepo(o.repo);
    if (!parsed) return { ok: false, warning: "저장소 형식이 올바르지 않아 캡처를 올리지 못했습니다." };
    const content = dataUrlToBase64(o.dataUrl);
    if (!content) return { ok: false, warning: "캡처 이미지가 비어 있어 올리지 못했습니다." };
    const branchInfo = await ensureBranch({ token: o.token, repo: o.repo, branch: o.branch, base: o.base, fetchImpl: o.fetchImpl });
    const target = branchInfo.ok ? branchInfo.branch : (o.base || "main");
    const warnings = [];
    if (!branchInfo.ok) warnings.push((o.branch || ASSET_BRANCH) + " 브랜치를 만들지 못해 " + target + " 에 올렸습니다");
    const path = o.path || imagePath(o.now, o.id);
    try {
      await call("/repos/" + parsed.full + "/contents/" + path.split("/").map(encodeURIComponent).join("/"), {
        token: o.token, method: "PUT", fetchImpl: o.fetchImpl,
        body: { message: "feedback: 화면 캡처 " + path.split("/").pop(), content: content, branch: target }
      });
      return {
        ok: true, path: path, branch: target,
        url: rawUrl(o.repo, target, path),
        warning: warnings.join(" · ")
      };
    } catch (e) {
      return { ok: false, warning: "캡처를 올리지 못했습니다(" + e.message + "). 이슈는 글로만 저장됩니다.", status: e.status };
    }
  }

  function ghCreateIssue(o) {
    const G = (typeof globalThis !== "undefined" && globalThis.GitHubIssues) ||
      (typeof window !== "undefined" ? window.GitHubIssues : null);
    if (!G || typeof G.createIssue !== "function") throw new Error("GitHub 모듈을 불러오지 못했습니다.");
    return G.createIssue(o);
  }

  /**
   * 캡처 업로드 → 이슈 본문 {{CAPTURE}} 치환 → 이슈 생성.
   * createIssue 를 주면 그 함수를 쓴다(테스트용).
   */
  async function submitFeedback(o) {
    const opts = o || {};
    const warnings = [];
    let image = null;
    if (opts.image) {
      image = await uploadImage({
        token: opts.token, repo: opts.repo, dataUrl: opts.image,
        branch: opts.branch, base: opts.base, fetchImpl: opts.fetchImpl, now: opts.now, id: opts.id
      });
      if (image && image.warning) warnings.push(image.warning);
      if (!image || !image.ok) { image = null; }
    }
    const imageMd = image ? "![화면 캡처](" + image.url + ")" : "";
    const body = String(opts.body || "").split(CAPTURE_PLACEHOLDER).join(imageMd);
    const create = opts.createIssue || ghCreateIssue;
    const res = await create({
      token: opts.token, repo: opts.repo, title: opts.title || "피드백", body: body,
      labels: opts.labels || []
    });
    if (res && res.warning) warnings.push(res.warning);
    return {
      issue: (res && res.issue) || null,
      image: image,
      body: body,
      warnings: warnings.filter(Boolean)
    };
  }

  /* ══════════ 5. 화면(모달) ══════════ */

  function detectPlatform(win) {
    const A = win && win.AndroidApp;
    if (A && typeof A.captureScreen === "function") return "Android 앱 (WebView)";
    return "웹 브라우저";
  }

  function captureNow(win) {
    const w = win || window;
    const A = w.AndroidApp;
    if (!A || typeof A.captureScreen !== "function") {
      return Promise.resolve({ dataUrl: "", note: "웹에서는 화면을 직접 담지 못합니다 — 요소 짚기와 화면 정보만 첨부합니다." });
    }
    return new Promise(function (resolve) {
      let expected = "";
      let done = false;
      function cleanup() {
        done = true;
        clearTimeout(timer);
        try { if (w.__androidCapture === onCapture) w.__androidCapture = null; } catch (e) {}
      }
      function onCapture(rid, dataUrl, note) {
        if (done) return;
        if (expected && rid !== expected) return;
        cleanup();
        resolve({
          dataUrl: typeof dataUrl === "string" && /^data:image\//i.test(dataUrl) ? dataUrl : "",
          note: note || ""
        });
      }
      const timer = setTimeout(function () {
        if (done) return;
        cleanup();
        resolve({ dataUrl: "", note: "화면 캡처가 응답하지 않았습니다 — 요소 정보만 첨부합니다." });
      }, 4000);
      w.__androidCapture = onCapture;
      try {
        /* 앱은 "pending:<id>" 를 바로 돌려주고, 캡처가 끝나면 그 id 로 부른다. */
        const res = A.captureScreen();
        if (typeof res === "string" && /^data:image\//i.test(res)) {
          cleanup();
          resolve({ dataUrl: res, note: "" });
        } else if (typeof res === "string" && res.indexOf("pending:") === 0) {
          expected = res.slice("pending:".length);
        }
      } catch (e) {
        cleanup();
        resolve({ dataUrl: "", note: "화면 캡처를 시작하지 못했습니다 — 요소 정보만 첨부합니다." });
      }
    });
  }

  /* ── v3.3.1 떠 있는 💬 위치: 순수 계산(테스트용) ── */
  const FAB_SIZE = 44;
  const FAB_MARGIN = 4;
  const FAB_DRAG = 6;

  /** 화면 안으로 넣는다. box = { w, h, size } */
  function clampFab(x, y, box) {
    const b = box || {};
    const size = Number(b.size) || FAB_SIZE;
    const w = Number(b.w) || size + FAB_MARGIN * 2;
    const h = Number(b.h) || size + FAB_MARGIN * 2;
    const maxX = Math.max(FAB_MARGIN, w - size - FAB_MARGIN);
    const maxY = Math.max(FAB_MARGIN, h - size - FAB_MARGIN);
    const num = function (v, fallback) { return isFinite(Number(v)) ? Number(v) : fallback; };
    return {
      x: Math.min(Math.max(num(x, maxX), FAB_MARGIN), maxX),
      y: Math.min(Math.max(num(y, maxY), FAB_MARGIN), maxY)
    };
  }

  /** localStorage 에 남긴 값 → { x, y } | null */
  function parseFabPos(raw) {
    try {
      const v = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!v || typeof v.x !== "number" || typeof v.y !== "number") return null;
      if (!isFinite(v.x) || !isFinite(v.y)) return null;
      return { x: v.x, y: v.y };
    } catch (e) { return null; }
  }

  function createUI(opts) {
    const o = opts || {};
    const win = o.window || window;
    const doc = win.document;
    const $ = function (id) { return doc.getElementById(id); };
    const settings = o.settings || function () { return {}; };
    const context = o.context || function () { return {}; };
    const toast = o.toast || function () {};

    const n = {
      modal: $("feedback-modal"), types: $("fb-types"), stage: $("fb-stage"),
      shot: $("fb-shot"), canvas: $("fb-canvas"), empty: $("fb-stage-empty"),
      shotNote: $("fb-shot-note"), element: $("fb-element"), text: $("fb-text"),
      send: $("fb-send"), copy: $("fb-copy"), web: $("fb-web"), status: $("fb-status"),
      clear: $("fb-clear"), pick: $("fb-pick"), titleVersion: $("fb-version"),
      banner: $("fb-pick-banner"), pickCancel: $("fb-pick-cancel")
    };
    if (!n.modal) return null;

    const state = {
      open: false, type: DEFAULT_TYPE, element: null, capture: { dataUrl: "", note: "" },
      strokes: [], drawing: null, picking: false, sending: false, lastBody: "", lastIssue: null
    };

    /* ── 유형 칩 ── */
    function renderTypes() {
      if (!n.types) return;
      n.types.innerHTML = "";
      TYPES.forEach(function (t) {
        const b = doc.createElement("button");
        b.type = "button";
        b.className = "fb-type" + (t.key === state.type ? " on" : "");
        b.dataset.type = t.key;
        b.setAttribute("aria-pressed", t.key === state.type ? "true" : "false");
        b.textContent = t.emoji + " " + t.label;
        b.addEventListener("click", function () {
          state.type = t.key;
          renderTypes();
          enableSend();
        });
        n.types.appendChild(b);
      });
    }

    /* ── 캡처 + 어노테이션 ── */
    function applyCapture() {
      const cap = state.capture || {};
      if (cap.dataUrl) {
        if (n.empty) n.empty.classList.add("hidden");
        if (n.shot) {
          n.shot.classList.remove("hidden");
          n.shot.src = cap.dataUrl;
        }
        if (n.canvas) n.canvas.classList.remove("hidden");
        if (n.shotNote) n.shotNote.textContent = cap.note || "";
        if (n.clear) n.clear.disabled = false;
      } else {
        if (n.shot) { n.shot.classList.add("hidden"); n.shot.removeAttribute("src"); }
        if (n.canvas) n.canvas.classList.add("hidden");
        if (n.empty) {
          n.empty.classList.remove("hidden");
          n.empty.textContent = cap.note || "화면 캡처가 없습니다 — 요소 짚기와 화면 정보만 첨부합니다.";
        }
        if (n.shotNote) n.shotNote.textContent = "";
        if (n.clear) n.clear.disabled = true;
      }
    }

    function paint() {
      const c = n.canvas;
      if (!c || c.classList.contains("hidden")) return;
      const w = c.clientWidth || 0;
      const h = c.clientHeight || 0;
      if (!w || !h) return;
      const dpr = Math.min(win.devicePixelRatio || 1, 2);
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = "#e23b2e";
      ctx.fillStyle = "#e23b2e";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      state.strokes.forEach(function (stroke) {
        if (!stroke || !stroke.length) return;
        if (stroke.length === 1) {
          ctx.beginPath();
          ctx.arc(stroke[0].x * w, stroke[0].y * h, 2.4, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.beginPath();
        stroke.forEach(function (p, i) {
          const x = p.x * w;
          const y = p.y * h;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      });
    }

    function syncCanvas() {
      const img = n.shot;
      const c = n.canvas;
      if (!img || !c || img.classList.contains("hidden")) return;
      const box = img.getBoundingClientRect();
      if (!box.width || !box.height) return;
      c.style.width = Math.round(box.width) + "px";
      c.style.height = Math.round(box.height) + "px";
      paint();
    }

    function pointOf(e) {
      const box = n.canvas.getBoundingClientRect();
      const x = (e.clientX - box.left) / Math.max(1, box.width);
      const y = (e.clientY - box.top) / Math.max(1, box.height);
      return { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
    }

    function bindCanvas() {
      const c = n.canvas;
      if (!c) return;
      c.addEventListener("pointerdown", function (e) {
        if (c.classList.contains("hidden") || state.picking) return;
        e.preventDefault();
        try { c.setPointerCapture(e.pointerId); } catch (err) {}
        state.drawing = [pointOf(e)];
        state.strokes.push(state.drawing);
        paint();
      });
      c.addEventListener("pointermove", function (e) {
        if (!state.drawing) return;
        e.preventDefault();
        state.drawing.push(pointOf(e));
        paint();
      });
      function end() { state.drawing = null; }
      c.addEventListener("pointerup", end);
      c.addEventListener("pointercancel", end);
      c.addEventListener("pointerleave", function () { if (state.drawing) state.drawing = null; });
    }

    function mergedPng() {
      const img = n.shot;
      if (!img || !state.capture.dataUrl) return Promise.resolve("");
      const nw = img.naturalWidth || 0;
      const nh = img.naturalHeight || 0;
      if (!nw || !nh) return Promise.resolve("");
      const scale = Math.min(1, 900 / nw);
      const cv = doc.createElement("canvas");
      cv.width = Math.max(1, Math.round(nw * scale));
      cv.height = Math.max(1, Math.round(nh * scale));
      const ctx = cv.getContext("2d");
      if (!ctx) return Promise.resolve("");
      try {
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
      } catch (e) {
        return Promise.resolve("");
      }
      ctx.strokeStyle = "#e23b2e";
      ctx.fillStyle = "#e23b2e";
      ctx.lineWidth = Math.max(2, 3 * scale);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      state.strokes.forEach(function (stroke) {
        if (!stroke || !stroke.length) return;
        if (stroke.length === 1) {
          ctx.beginPath();
          ctx.arc(stroke[0].x * cv.width, stroke[0].y * cv.height, 2.4 * scale, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.beginPath();
        stroke.forEach(function (p, i) {
          const x = p.x * cv.width;
          const y = p.y * cv.height;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      });
      try { return Promise.resolve(cv.toDataURL("image/png")); } catch (e) { return Promise.resolve(""); }
    }

    /* ── 요소 짚기 ── */
    function renderElement() {
      if (!n.element) return;
      if (!state.element) {
        n.element.classList.add("hidden");
        n.element.innerHTML = "";
        return;
      }
      n.element.classList.remove("hidden");
      n.element.innerHTML = "";
      const chip = doc.createElement("span");
      chip.className = "fb-el-chip";
      chip.textContent = "🎯 " + (state.element.tag || "?") +
        (state.element.id ? "#" + state.element.id : "") +
        (state.element.text ? " · “" + state.element.text + "”" : "");
      const meta = doc.createElement("span");
      meta.className = "muted small";
      meta.textContent = (state.element.rect ? state.element.rect.w + "×" + state.element.rect.h : "") +
        (state.element.selector ? " · " + state.element.selector : "");
      const x = doc.createElement("button");
      x.type = "button";
      x.className = "fb-el-x";
      x.setAttribute("aria-label", "짚은 요소 지우기");
      x.textContent = "✕";
      x.addEventListener("click", function () {
        state.element = null;
        renderElement();
        enableSend();
      });
      n.element.appendChild(chip);
      n.element.appendChild(meta);
      n.element.appendChild(x);
    }

    function onPickClick(e) {
      const target = e.target;
      if (n.banner && target && target.closest && target.closest("#fb-pick-banner")) return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
      const info = pickElement(target, win);
      stopPicking();
      if (info) {
        state.element = info;
        renderElement();
        enableSend();
        toast("요소를 짚었습니다 — " + describeElement(info), "ok", 3200);
      }
      showModal();
    }

    function onPickKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        stopPicking();
        showModal();
      }
    }

    function startPicking() {
      if (state.picking) return;
      state.picking = true;
      hideModal();
      doc.body.classList.add("fb-picking");
      if (n.banner) n.banner.classList.remove("hidden");
      doc.addEventListener("click", onPickClick, true);
      doc.addEventListener("keydown", onPickKey, true);
    }

    function stopPicking() {
      if (!state.picking) return;
      state.picking = false;
      doc.removeEventListener("click", onPickClick, true);
      doc.removeEventListener("keydown", onPickKey, true);
      doc.body.classList.remove("fb-picking");
      if (n.banner) n.banner.classList.add("hidden");
    }

    /* ── 열기·닫기 ── */
    function hideModal() {
      n.modal.classList.add("hidden");
    }

    function showModal() {
      n.modal.classList.remove("hidden");
      doc.body.style.overflow = "hidden";
      win.requestAnimationFrame ? win.requestAnimationFrame(syncCanvas) : setTimeout(syncCanvas, 16);
    }

    function reset() {
      state.type = DEFAULT_TYPE;
      state.element = null;
      state.capture = { dataUrl: "", note: "" };
      state.strokes = [];
      state.drawing = null;
      state.lastBody = "";
      state.lastIssue = null;
      state.sending = false;
      if (n.text) n.text.value = "";
      if (n.status) { n.status.textContent = ""; n.status.className = "fb-status small"; }
      if (n.send) { n.send.disabled = false; n.send.textContent = "📤 GitHub 이슈로 보내기"; }
      if (n.titleVersion) n.titleVersion.textContent = "v" + ((context() || {}).version || VERSION_FALLBACK);
      renderTypes();
      renderElement();
    }

    async function open() {
      if (state.open && !n.modal.classList.contains("hidden")) { close(); return; }
      state.open = true;
      reset();
      hideModal();
      const openBtn = $("btn-feedback");
      if (openBtn) openBtn.classList.add("busy");
      const cap = await captureNow(win);
      if (openBtn) openBtn.classList.remove("busy");
      state.capture = cap;
      applyCapture();
      showModal();
      if (n.text) setTimeout(function () { try { n.text.focus(); } catch (e) {} }, 60);
    }

    function close() {
      stopPicking();
      state.open = false;
      hideModal();
      if (!doc.querySelector(".modal:not(.hidden)")) doc.body.style.overflow = "";
    }

    /* ── 보내기 ── */
    function enableSend() {
      if (!n.send || state.sending) return;
      n.send.disabled = false;
      n.send.textContent = "📤 GitHub 이슈로 보내기";
    }

    function lockSend(number) {
      if (!n.send) return;
      n.send.disabled = true;
      n.send.textContent = "✅ 이슈 #" + number + " 보냈습니다";
    }

    function setStatus(text, kind) {
      if (!n.status) return;
      n.status.className = "fb-status small" + (kind ? " " + kind : "");
      n.status.textContent = text || "";
    }

    function issueLink(issue) {
      if (!n.status) return;
      n.status.className = "fb-status small ok";
      n.status.innerHTML = "";
      const span = doc.createElement("span");
      span.textContent = "이슈 #" + issue.number + " 를 만들었습니다 — ";
      const a = doc.createElement("a");
      a.href = issue.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = issue.url;
      n.status.appendChild(span);
      n.status.appendChild(a);
    }

    function fullContext() {
      const c = Object.assign({}, context() || {});
      c.version = c.version || VERSION_FALLBACK;
      c.viewport = c.viewport || { w: win.innerWidth, h: win.innerHeight };
      c.dpr = c.dpr || win.devicePixelRatio || 1;
      c.ua = c.ua || (win.navigator && win.navigator.userAgent) || "";
      c.platform = c.platform || detectPlatform(win);
      c.at = c.at || new Date().toISOString();
      if (state.capture && state.capture.note) c.note = state.capture.note;
      return c;
    }

    function bodyNow(imageUrl) {
      const text = n.text ? n.text.value.trim().slice(0, TEXT_MAX) : "";
      return buildIssueBody({
        type: state.type,
        text: text,
        element: state.element,
        context: fullContext(),
        captureNote: (state.capture && state.capture.note) || "",
        imageUrl: imageUrl || "",
        errors: errors.all()
      });
    }

    async function send() {
      if (state.sending) return;
      const text = n.text ? n.text.value.trim() : "";
      if (!text && !state.element) {
        setStatus("고칠 점을 한 줄 적거나 🎯 화면 요소 짚기로 위치를 알려 주세요.", "warn");
        if (n.text) n.text.focus();
        return;
      }
      const s = settings() || {};
      const token = String(s.ghPat || "").trim();
      const repo = String(s.repo || "").trim() || DEFAULT_REPO;
      const title = buildIssueTitle(state.type, text || (state.element && state.element.text) || "");
      if (!token) {
        state.lastBody = bodyNow();
        setStatus("PAT가 없어 이슈를 만들지 못합니다. [📋 본문 복사]로 복사하거나 [🌐 GitHub 웹으로 열기]를 누르세요.", "warn");
        return;
      }
      state.sending = true;
      if (n.send) { n.send.disabled = true; n.send.textContent = "보내는 중…"; }
      setStatus("캡처를 정리하는 중…");
      try {
        const png = await mergedPng();
        if (png) setStatus("이슈를 만드는 중…");
        const res = await submitFeedback({
          token: token, repo: repo, title: title,
          body: bodyNow(png ? CAPTURE_PLACEHOLDER : ""),
          image: png,
          labels: ["feedback"],
          fetchImpl: win.fetch ? win.fetch.bind(win) : undefined
        });
        state.lastBody = res.body;
        if (res.issue) {
          state.lastIssue = res.issue;
          issueLink(res.issue);
          const warn = res.warnings.join(" · ");
          if (warn) setStatus(warn + " (이슈는 만들어졌습니다)", "warn");
          const a = n.status && n.status.querySelector("a");
          if (a) {
            a.addEventListener("click", function (e) {
              if (win.AndroidApp && typeof win.AndroidApp.openUrl === "function") {
                e.preventDefault();
                win.AndroidApp.openUrl(a.href);
              }
            });
          }
          lockSend(res.issue.number);
          toast("이슈 #" + res.issue.number + " 로 보냈습니다.", "ok", 3600);
        } else {
          setStatus("이슈를 만들지 못했습니다.");
        }
      } catch (e) {
        setStatus((e && e.message) || "이슈를 만들지 못했습니다.", "bad");
      } finally {
        state.sending = false;
        if (!state.lastIssue) enableSend();
      }
    }

    function copyBody() {
      const body = bodyNow("");
      const text = String(body).split(CAPTURE_PLACEHOLDER).join("");
      state.lastBody = text;
      const A = win.AndroidApp;
      if (A && typeof A.copyText === "function") {
        try {
          A.copyText(text);
          setStatus("이슈 본문을 복사했습니다 — GitHub 새 이슈에 붙여넣으세요.", "ok");
          return;
        } catch (e) {}
      }
      const done = function (okFlag) {
        setStatus(okFlag ? "이슈 본문을 복사했습니다 — GitHub 새 이슈에 붙여넣으세요." : "복사하지 못했습니다.", okFlag ? "ok" : "bad");
      };
      if (win.navigator && win.navigator.clipboard && win.navigator.clipboard.writeText) {
        win.navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
        return;
      }
      done(fallbackCopy(text));
    }

    function fallbackCopy(text) {
      try {
        const ta = doc.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        doc.body.appendChild(ta);
        ta.select();
        const okFlag = doc.execCommand && doc.execCommand("copy");
        ta.remove();
        return !!okFlag;
      } catch (e) { return false; }
    }

    function openWeb() {
      const s = settings() || {};
      const repo = String(s.repo || "").trim() || DEFAULT_REPO;
      const text = n.text ? n.text.value.trim() : "";
      const title = buildIssueTitle(state.type, text || (state.element && state.element.text) || "");
      const body = bodyNow("");
      const url = webIssueUrl(repo, title, body);
      const a = doc.createElement("a");
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener";
      a.style.position = "fixed";
      a.style.left = "-9999px";
      doc.body.appendChild(a);
      a.click();
      setTimeout(function () { a.remove(); }, 0);
      setStatus("GitHub 새 이슈 화면을 열었습니다 — 본문이 미리 채워집니다.", "ok");
    }

    /* ── 떠 있는 💬 (v3.3.1): 끌어서 옮기고, 6px 넘게 움직이지 않고 누르면 연다 ── */
    function bindFab(btn) {
      if (!btn) return;
      let saved = null;
      try { saved = parseFabPos(win.localStorage.getItem(FAB_KEY)); } catch (e) { saved = null; }

      function viewport() {
        const r = btn.getBoundingClientRect();
        return {
          w: win.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0,
          h: win.innerHeight || (doc.documentElement && doc.documentElement.clientHeight) || 0,
          size: Math.round(r.width) || FAB_SIZE
        };
      }

      let pos = null;
      function place(x, y) {
        pos = clampFab(x, y, viewport());
        btn.style.left = pos.x + "px";
        btn.style.top = pos.y + "px";
        btn.style.right = "auto";
        btn.style.bottom = "auto";
        return pos;
      }
      function savePos() {
        try { win.localStorage.setItem(FAB_KEY, JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) })); } catch (e) {}
      }

      /* 저장한 자리가 있으면 그 자리로, 없으면 CSS 의 오른쪽 아래 그대로. */
      if (saved) place(saved.x, saved.y);

      let drag = null;
      let swallowClick = false;

      btn.addEventListener("pointerdown", function (e) {
        if (e.button !== undefined && e.button !== 0) return;
        const r = btn.getBoundingClientRect();
        drag = {
          id: e.pointerId, sx: e.clientX, sy: e.clientY,
          ox: e.clientX - r.left, oy: e.clientY - r.top, moved: false
        };
        try { btn.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });

      btn.addEventListener("pointermove", function (e) {
        if (!drag || drag.id !== e.pointerId) return;
        const dx = e.clientX - drag.sx;
        const dy = e.clientY - drag.sy;
        if (!drag.moved && Math.sqrt(dx * dx + dy * dy) < FAB_DRAG) return;
        drag.moved = true;
        btn.classList.add("dragging");
        place(e.clientX - drag.ox, e.clientY - drag.oy);
        e.preventDefault();
      });

      function finish(e) {
        if (!drag || (e && drag.id !== e.pointerId)) return;
        const moved = drag.moved;
        drag = null;
        btn.classList.remove("dragging");
        try { if (e && btn.releasePointerCapture) btn.releasePointerCapture(e.pointerId); } catch (err) {}
        /* 누른 뒤 따라오는 click 은 한 번만 먹인다(열기 → click → 토글 닫힘 방지). */
        swallowClick = true;
        setTimeout(function () { swallowClick = false; }, 350);
        if (moved) savePos();
        else open();
      }

      btn.addEventListener("pointerup", finish);
      btn.addEventListener("pointercancel", function () {
        if (!drag) return;
        drag = null;
        btn.classList.remove("dragging");
        if (pos) savePos();
      });
      btn.addEventListener("click", function (e) {
        if (swallowClick) { e.preventDefault(); e.stopPropagation(); return; }
        open();
      });

      /* 화면 회전·창 크기 변경: 저장한 자리가 화면 밖이면 안으로 당긴다. */
      win.addEventListener("resize", function () {
        if (!pos) return;
        place(pos.x, pos.y);
      });
    }

    /* ── 배선 ── */
    function bind() {
      bindFab($("btn-feedback"));
      const x = n.modal.querySelector("[data-fb-close]");
      if (x) x.addEventListener("click", close);
      n.modal.addEventListener("click", function (e) { if (e.target === n.modal) close(); });
      doc.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && !n.modal.classList.contains("hidden") && !state.picking) close();
      });
      if (n.clear) n.clear.addEventListener("click", function () {
        state.strokes = [];
        state.drawing = null;
        paint();
        setStatus("그린 표시를 지웠습니다.", "");
      });
      if (n.pick) n.pick.addEventListener("click", startPicking);
      if (n.pickCancel) n.pickCancel.addEventListener("click", function () {
        stopPicking();
        showModal();
      });
      if (n.send) n.send.addEventListener("click", send);
      if (n.text) n.text.addEventListener("input", enableSend);
      if (n.copy) n.copy.addEventListener("click", copyBody);
      if (n.web) n.web.addEventListener("click", openWeb);
      if (n.shot) {
        n.shot.addEventListener("load", syncCanvas);
      }
      win.addEventListener("resize", function () { if (!n.modal.classList.contains("hidden")) syncCanvas(); });
      bindCanvas();
    }

    bind();

    return {
      open: open,
      close: close,
      state: state,
      captureNow: function () { return captureNow(win); },
      mergedPng: mergedPng,
      _paint: paint
    };
  }

  return {
    VERSION_FALLBACK: VERSION_FALLBACK,
    API: API,
    MAX_ERRORS: MAX_ERRORS,
    ASSET_BRANCH: ASSET_BRANCH,
    ASSET_DIR: ASSET_DIR,
    FAB_KEY: FAB_KEY,
    FAB_DRAG: FAB_DRAG,
    clampFab: clampFab,
    parseFabPos: parseFabPos,
    DEFAULT_REPO: DEFAULT_REPO,
    CAPTURE_PLACEHOLDER: CAPTURE_PLACEHOLDER,
    TYPES: TYPES,
    DEFAULT_TYPE: DEFAULT_TYPE,
    STAGE_LABELS: STAGE_LABELS,
    typeOf: typeOf,
    typeChips: typeChips,
    clip: clip,
    parseRepo: parseRepo,
    selectorOf: selectorOf,
    pickElement: pickElement,
    describeElement: describeElement,
    createErrorLog: createErrorLog,
    errors: errors,
    recordError: recordError,
    contextBlock: contextBlock,
    buildIssueTitle: buildIssueTitle,
    buildIssueBody: buildIssueBody,
    webIssueUrl: webIssueUrl,
    imagePath: imagePath,
    dataUrlToBase64: dataUrlToBase64,
    rawUrl: rawUrl,
    ensureBranch: ensureBranch,
    uploadImage: uploadImage,
    submitFeedback: submitFeedback,
    captureNow: captureNow,
    detectPlatform: detectPlatform,
    createUI: createUI
  };
});
