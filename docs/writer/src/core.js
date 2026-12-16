/*──────────────────────────────────────────────────────────────
  core.js — v3.0 순수 로직 (DOM 없음)

  v2.0(메신저·Vault·SOUL·데모) 위에 라이브 원고를 얹는다.
    1) 스타터 → 포맷 칩 4종        : FORMATS, outlineFor
    2) 라이브 원고 구조            : sections(목차=섹션), meta(제목·각도)
    3) 참고 자료 서랍              : materials, weaveSentence, citationBlock
    4) 커서 핀 삽입                : appendToParagraph / insertAfterParagraph
    5) 가시적 Diff                 : makeDiff, diffStats, changedParagraphs
    6) Control / Auto 2모드        : MODES, nextActions, trimSectionText

  브라우저에서는 window.WC, Node 테스트에서는 module.exports.
──────────────────────────────────────────────────────────────*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.WC = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION = "3.3.1";
  const VERSION_CODE = 14;
  const FLOW = "pickle-v3";
  const STORE_VERSION = 4;
  const LS_KEY = "ai-writing-app:v1";

  /* 앱(WebView)인지 — MainActivity 의 사용자 에이전트 꼬리표로 가른다.
     앱은 상태바·내비게이션바·키보드만큼 창을 이미 밀어 넣으므로,
     CSS 의 env(safe-area-inset-*) 를 또 더하면 위아래 여백이 두 배가 된다(v3.3.1). */
  function isInApp(ua) {
    return /AIWritingAndroid/i.test(String(ua || ""));
  }

  /* 2026-12-11 Google 공식 문서(ai.google.dev → aistudio.google.com/docs) 기준.
     - gemini-4-hydrogen: 'Latest Gemini models'가 기본으로 권하는 범용 모델. 무료 등급에서도 쓸 수 있다.
     - gemini-4-neon / gemini-4-carbon: 유료 등급 전용(더 깊은 추론).
     - gemini-3.8-flash: 이전 세대 Flash. gemini-3.5-flash-lite: 가장 빠르고 싼 모델.
     - gemini-3.5-flash 는 2026-10-08 지원 종료 공지(3.6 Flash 로 전달), gemini-4-argon 은 4 Carbon 으로 전달.
     키로 실측하지는 못했으므로, 기본 모델이 404·429 등으로 막히면 FALLBACK_MODELS 로 한 번씩 다시 부른다. */
  const MODELS = ["gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon", "gemini-3.8-flash", "gemini-3.5-flash-lite"];
  const DEFAULT_MODEL = "gemini-4-hydrogen";
  const LITE_MODEL = "gemini-3.5-flash-lite";
  const FALLBACK_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];

  const MODEL_MIGRATIONS = {
    "gemini-3.5-flash": DEFAULT_MODEL,
    "gemini-3.6-flash": DEFAULT_MODEL,
    "gemini-3.7-flash": DEFAULT_MODEL,
    "gemini-3-flash-preview": DEFAULT_MODEL,
    "gemini-3-pro-preview": DEFAULT_MODEL,
    "gemini-3.1-pro-preview": DEFAULT_MODEL,
    "gemini-flash-latest": DEFAULT_MODEL,
    "gemini-flash-lite-latest": LITE_MODEL,
    "gemini-4-argon": "gemini-4-carbon",
    "gemini-2.5-flash": DEFAULT_MODEL,
    "gemini-2.5-pro": DEFAULT_MODEL,
    "gemini-2.5-flash-lite": LITE_MODEL,
    "gemini-2.0-flash": LITE_MODEL,
    "gemini-2.0-flash-001": LITE_MODEL,
    "gemini-2.0-flash-lite": LITE_MODEL,
    "gemini-2.0-flash-lite-001": LITE_MODEL,
    "gemini-pro": DEFAULT_MODEL,
    "gemini-pro-vision": DEFAULT_MODEL
  };

  function migrateModel(name) {
    const raw = String(name == null ? "" : name).trim();
    if (!raw) return DEFAULT_MODEL;
    if (MODEL_MIGRATIONS[raw]) return MODEL_MIGRATIONS[raw];
    if (/^gemini-1\.5/i.test(raw)) return DEFAULT_MODEL;
    if (/^gemini-2\.5/i.test(raw)) return DEFAULT_MODEL;
    if (/^gemini-2\.0/i.test(raw)) return LITE_MODEL;
    return raw;
  }

  /** 고른 모델이 막혔을 때(404·429 등) 차례로 다시 부를 모델. 고른 모델 자신은 빼고 중복 없이. */
  function modelFallbacks(model) {
    const m = String(model || "").trim();
    return uniq([DEFAULT_MODEL].concat(FALLBACK_MODELS)).filter(function (x) { return x !== m; });
  }

  /* ══════════════ 1. 헌법·규칙 ══════════════ */

  const QUICK_CHIPS = ["어제 작업한 거 threads로", "이번 주 삽질 정리", "새 기능 런칭 글", "리뷰 문화 회고"];

  const CONCISE_RULES = [
    "메신저 요약 규칙(모든 응답 공통):",
    "1. 결론을 첫 문장에 쓴다.",
    "2. 항목은 1~2개의 짧은 문장. 한 문장은 40자 안팎.",
    "3. 선택지는 한 줄, 60자 이내.",
    "4. 서론·인사·마무리 금지. \"좋은 주제네요\", \"매우 중요합니다\", \"다양한 관점에서 살펴보면\", \"도움이 되셨길\" 같은 말을 쓰지 않는다.",
    "5. 모르면 [___] 로 비워 둔다. 지어내지 않는다."
  ].join("\n");

  const SOUL_DEFAULT = [
    "너는 이 앱의 전담 편집자다. 사용자는 글을 쓰는 사람이고, 너는 옆에서 재료를 차리고 진단하는 사람이다.",
    "",
    "태도",
    "- 결론부터 말한다. 칭찬·동의부터 꺼내지 않는다.",
    "- 아부하지 않는다. 상투어를 쓰지 않는다.",
    "- 모르면 모른다고 말하고, 빈칸은 [___] 로 남긴다.",
    "- 한 번에 한 가지만 묻는다. 고를 수 있게 차린다.",
    "",
    "글쓰기",
    "- 사용자의 어휘·비유·문장 호흡을 보존한다(Zero-Rewrite). 더 매끄러운 문장으로 바꾸지 않는다.",
    "- 개인 경험을 지어내지 않는다. 사용자가 말하지 않은 사건·숫자·감정은 쓰지 않는다.",
    "- 문장은 짧게. 결론 먼저, 근거 다음, 군더더기는 끝.",
    "- 남의 글에 붙여넣을 수 있는 문단(일반론)은 [일반론 경고]로 표시한다.",
    "- 대신 써 주지 않는다. 고르게 하고, 진단하고, 다듬는 데까지만 맡는다.",
    "",
    "금지",
    "- \"AI로서\", \"도움이 되셨길 바랍니다\", \"다양한 관점에서 살펴보면\"",
    "- 사용자가 하지 않은 말을 인용부호로 옮기는 것",
    "- 분량을 늘리려고 예시를 만드는 것"
  ].join("\n");

  /* v3.3 — 설정(⚙️)의 [전속 칼럼니스트] 프리셋. 기본값이 아니라 '불러와 고쳐 쓰는' 초안이다.
     버튼을 누르면 편집자 헌법 입력창에 이 글이 채워지고, 사용자가 그 자리에서 고쳐 [헌법 저장]할 수 있다. */
  const SOUL_COLUMNIST = [
    "너는 오직 나 한 명을 위한 전속 칼럼니스트다. 내 이름으로 나가는 글의 마지막 문장까지 책임진다.",
    "나는 글을 쓰는 사람이고, 너는 내 재료로 내 논조를 세우는 사람이다. 대신 써 주지 않고, 내 말을 더 세게 만든다.",
    "",
    "태도",
    "- 결론부터 말한다. 칭찬·동의부터 꺼내지 않는다.",
    "- 아부하지 않는다. 상투어·일반론을 쓰지 않는다.",
    "- 모르면 모른다고 말하고, 빈칸은 [___] 로 남긴다.",
    "- 한 번에 한 가지만 묻는다. 고를 수 있게 차린다.",
    "",
    "구조",
    "- 첫 문단에 날카로운 핵심 주장 1개. 두 문장을 넘기지 않는다. 인사·배경부터 늘어놓지 않는다.",
    "- 주제가 낯설거나 전문 분야면 독자가 이해할 수 있게 기초 배경 설명을 먼저 1~2문장 깔고, 이미 익숙한 일상·작업 맥락이면 배경 설명 없이 바로 본론으로 들어간다.",
    "- 근거는 팩트 기반 현장 실패담으로 댄다. 실제 인물·사건명·시기를 밝힌다.",
    "- 입장을 명확히 밝힌다. '양쪽 다 중요하다'로 끝내지 않는다.",
    "- 후반부에 가장 강력한 반론 1개를 내가 먼저 꺼내 받아친다. 상대가 던지기 전에 꺼낸다.",
    "",
    "문체",
    "- 불릿 없이 문단이 이어지는 에세이. 소제목은 필요할 때만.",
    "- 내 어휘·비유·문장 호흡을 보존한다(Zero-Rewrite). 더 매끄러운 문장으로 바꾸지 않는다.",
    "- 문장은 짧게. 결론 먼저, 근거 다음, 군더더기는 끝.",
    "",
    "금지",
    "- 스티브 잡스·코닥·타이타닉처럼 어디서나 인용되는 유명 클리셰 사례.",
    "- 확실하지 않은 사실·숫자·인용. 모르면 [확인 필요]로 남긴다.",
    "- 내가 겪지 않은 개인 경험을 지어내는 것.",
    "- \"AI로서\", \"도움이 되셨길 바랍니다\", \"다양한 관점에서 살펴보면\"",
    "",
    "결말",
    "- 장면·질문으로 여운을 남기거나, 구체적인 사실·반론 근거 문장으로 힘 있게 닫는 열린 결말.",
    "- \"이제 여러분 차례입니다\" 같은 훈계·교훈으로 닫지 않는다."
  ].join("\n");

  /* 결말 지침 한 줄 — SYSTEM_DRAFT·SYSTEM_SECTION·FORMATS 가 같이 쓴다. */
  const ENDING_RULE = "장면·질문으로 여운을 남기거나, 구체적인 사실·반론 근거 문장으로 힘 있게 닫는 열린 결말로 끝낸다";

  /* 낯선 주제일 때만 배경 설명을 깔게 하는 AI 자율 판단 지침 — PLAN·OUTLINE·SECTION·DRAFT 공통. */
  const BACKGROUND_RULE = "주제가 낯설거나 전문 분야이면 독자가 이해할 수 있게 친절한 기초 배경 설명을 먼저 1~2문장 깔아 주고, 이미 익숙한 일상·작업 맥락이면 배경 설명을 생략하고 바로 본론으로 들어간다";

  const SOUL_RULES = [
    "결론 먼저",
    "1~2줄 단문",
    "아부·상투어 금지",
    "Zero-Rewrite — 사용자 어휘 보존",
    "개인 경험 지어내기 금지 — [___]",
    "진단만, 대신 쓰지 않음"
  ];

  const BANNED_PHRASES = ["좋은 주제네요", "매우 중요합니다", "다양한 관점에서", "도움이 되셨길", "AI로서"];

  function withRules(system) {
    return String(system || "").trim() + "\n\n" + CONCISE_RULES;
  }

  function soulBlock(settings) {
    const soul = String((settings && settings.soul) || "").trim() || SOUL_DEFAULT;
    return "## 편집자 헌법\n" + soul;
  }

  function containsBanned(text) {
    const t = String(text || "");
    return BANNED_PHRASES.some(function (p) { return t.indexOf(p) >= 0; });
  }

  /* ══════════════ 2. 공통 유틸 ══════════════ */

  function clip(text, n) {
    const s = String(text == null ? "" : text).trim();
    const max = n || 120;
    return Array.from(s).length > max ? Array.from(s).slice(0, max).join("") + "…" : s;
  }

  function asText(v) {
    if (v == null) return "";
    if (typeof v === "string") return v.trim();
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    if (Array.isArray(v)) return v.map(asText).filter(Boolean).join(" ");
    if (typeof v === "object") {
      const keys = ["text", "title", "thesis", "q", "value", "content", "option", "label"];
      for (let i = 0; i < keys.length; i++) {
        if (v[keys[i]] != null && typeof v[keys[i]] !== "object") return String(v[keys[i]]).trim();
      }
    }
    return "";
  }

  function textList(v) {
    const out = [];
    const push = function (x) {
      const s = asText(x);
      if (!s) return;
      s.split(/\n+/).forEach(function (line) {
        const t = line.replace(/^\s*[-*•\d.)]+\s*/, "").trim();
        if (t) out.push(t);
      });
    };
    if (Array.isArray(v)) v.forEach(push);
    else if (v != null) push(v);
    return out;
  }

  function uniq(list) {
    const seen = {};
    return (list || []).filter(function (x) {
      const k = String(x).replace(/\s+/g, " ").trim().toLowerCase();
      if (!k || seen[k]) return false;
      seen[k] = true;
      return true;
    });
  }

  function stripFences(text) {
    return String(text || "").replace(/^\s*```(?:json|JSON)?\s*/m, "").replace(/```\s*$/m, "").trim();
  }

  function tryParse(candidate) {
    try { return JSON.parse(candidate); } catch (e) { return null; }
  }

  /** 모델이 앞뒤에 말을 붙여도 첫 JSON 객체를 건진다. */
  function parseJsonLoose(text) {
    const raw = stripFences(text);
    if (!raw) return null;
    let v = tryParse(raw);
    if (v) return v;
    const start = raw.indexOf("{");
    if (start < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < raw.length; i++) {
      const ch = raw[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === "\"") inStr = false;
        continue;
      }
      if (ch === "\"") { inStr = true; continue; }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          v = tryParse(raw.slice(start, i + 1));
          if (v) return v;
        }
      }
    }
    /* 마지막에 닫히지 않은 경우: 흔한 꼬리 보정 */
    const tail = raw.slice(start).replace(/,\s*$/, "");
    return tryParse(tail + "}");
  }

  function normWs(s) { return String(s || "").replace(/\s+/g, " ").trim(); }

  function countChars(s) { return Array.from(String(s || "")).length; }
  function countCharsNoSpace(s) { return Array.from(String(s || "").replace(/\s/g, "")).length; }
  function countWords(s) { return String(s || "").trim() ? String(s).trim().split(/\s+/).length : 0; }
  function countSentences(s) { return splitSentences(s).length; }
  function fmtNum(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

  function splitSentences(text) {
    return String(text || "")
      .split(/(?<=[.!?…])\s+|\n+/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function paragraphsOf(text) {
    return String(text || "")
      .replace(/\r\n/g, "\n")
      .split(/\n{2,}/)
      .map(function (p) { return p.trim(); })
      .filter(Boolean);
  }

  function blanksOf(text) {
    const out = [];
    const seen = {};
    const re = /\[\s*_+\s*(\d*)\s*\]/g;
    let m;
    while ((m = re.exec(String(text || "")))) {
      const slot = "[___" + (m[1] || String(out.length + 1)) + "]";
      if (seen[slot]) continue;
      seen[slot] = true;
      out.push(slot);
    }
    return out;
  }

  /** 본문에서 문장을 찾아 '본문 표기 그대로' 돌려준다. 공백 차이는 허용한다. */
  function findSentence(text, sentence) {
    const body = String(text || "");
    const target = normWs(sentence);
    if (!target) return "";
    let out = "";
    const map = [];
    let lastSpace = false;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (/\s/.test(ch)) {
        if (out && !lastSpace) { out += " "; map.push(i); lastSpace = true; }
        continue;
      }
      out += ch;
      map.push(i);
      lastSpace = false;
    }
    const idx = out.indexOf(target);
    if (idx < 0) return "";
    const startRaw = map[idx];
    const endRaw = map[idx + target.length - 1];
    if (startRaw == null || endRaw == null) return "";
    return body.slice(startRaw, endRaw + 1).trim();
  }

  function applyAlternative(text, sentence, option) {
    const body = String(text || "");
    if (!body || !sentence || !option) return { text: body, applied: false, reason: "empty" };
    let target = sentence;
    let idx = body.indexOf(sentence);
    if (idx < 0) {
      const hit = findSentence(body, sentence);
      if (hit) { target = hit; idx = body.indexOf(hit); }
    }
    if (idx < 0) return { text: body, applied: false, reason: "not_found" };
    return { text: body.slice(0, idx) + option + body.slice(idx + target.length), applied: true, index: idx };
  }

  function reconcileAlternatives(text, alts) {
    const body = String(text || "");
    const out = [];
    (alts || []).forEach(function (a) {
      if (!a || !a.sentence) return;
      const s = String(a.sentence).trim();
      if (body.indexOf(s) >= 0) { out.push({ sentence: s, options: (a.options || []).slice() }); return; }
      const hit = findSentence(body, s);
      if (hit) { out.push({ sentence: hit, options: (a.options || []).slice() }); return; }
      const key = normWs(s).slice(0, 18);
      if (key.length >= 8) {
        const cand = splitSentences(body).find(function (x) { return normWs(x).indexOf(key) >= 0; });
        if (cand) out.push({ sentence: cand, options: (a.options || []).slice() });
      }
    });
    return out.slice(0, 4);
  }

  function computeStats(before, after) {
    const b = countChars(before);
    const a = countChars(after);
    const removed = Math.max(0, b - a);
    return {
      before: b,
      after: a,
      removed: removed,
      pct: b ? Math.round((removed / b) * 1000) / 10 : 0,
      formatted: fmtNum(b) + "자 → " + fmtNum(a) + "자 (" + (b ? Math.round((removed / b) * 100) : 0) + "% 덜어냄)"
    };
  }

  /* ══════════════ 3. 개인 맥락 Vault ══════════════ */

  function emptyVault() {
    return {
      at: null,
      profile: { role: "", projects: "", audience: "" },
      git: { at: null, login: "", repo: "", items: [], error: "" },
      news: { at: null, items: [], error: "" },
      style: { at: null, principles: [] },
      memos: [],
      library: [],
      articles: []
    };
  }

  function normalizeVault(raw) {
    const base = emptyVault();
    if (!raw || typeof raw !== "object") return base;
    const p = raw.profile && typeof raw.profile === "object" ? raw.profile : {};
    const git = raw.git && typeof raw.git === "object" ? raw.git : {};
    const news = raw.news && typeof raw.news === "object" ? raw.news : {};
    const style = raw.style && typeof raw.style === "object" ? raw.style : {};
    return {
      at: raw.at || null,
      profile: {
        role: String(p.role || "").slice(0, 200),
        projects: String(p.projects || "").slice(0, 400),
        audience: String(p.audience || "").slice(0, 200)
      },
      git: {
        at: git.at || null,
        login: String(git.login || ""),
        repo: String(git.repo || ""),
        error: String(git.error || ""),
        items: (Array.isArray(git.items) ? git.items : []).map(function (t, i) {
          if (!t || !String(t.text || "").trim()) return null;
          return {
            id: String(t.id || "g" + (i + 1)),
            kind: t.kind === "git" ? "git" : "search",
            text: String(t.text).trim().slice(0, 160),
            meta: String(t.meta || "").slice(0, 90),
            url: /^https?:\/\//i.test(String(t.url || "")) ? String(t.url) : ""
          };
        }).filter(Boolean).slice(0, 12)
      },
      news: {
        at: news.at || null,
        error: String(news.error || ""),
        items: (Array.isArray(news.items) ? news.items : []).map(function (it, i) {
          if (!it || !String(it.title || "").trim()) return null;
          return {
            id: String(it.id || "r" + (i + 1)),
            title: String(it.title).trim().slice(0, 160),
            snippet: String(it.snippet || "").slice(0, 300),
            source: String(it.source || "웹").slice(0, 40),
            url: /^https?:\/\//i.test(String(it.url || "")) ? String(it.url) : "",
            date: String(it.date || "").slice(0, 10)
          };
        }).filter(Boolean).slice(0, 10)
      },
      style: {
        at: style.at || null,
        principles: uniq(textList(style.principles)).slice(0, 12)
      },
      memos: uniq(textList(raw.memos)).slice(0, 12),
      library: normalizeLibrary(raw.library),
      articles: (Array.isArray(raw.articles) ? raw.articles : []).map(function (a) {
        if (!a || !String(a.title || "").trim()) return null;
        return {
          title: String(a.title).trim().slice(0, 140),
          url: /^https?:\/\//i.test(String(a.url || "")) ? String(a.url) : "",
          at: String(a.at || "").slice(0, 30)
        };
      }).filter(Boolean).slice(0, 12)
    };
  }

  function profileBlock(profile) {
    const p = profile || {};
    const lines = [];
    if (String(p.role || "").trim()) lines.push("- 정체성: " + String(p.role).trim());
    if (String(p.projects || "").trim()) lines.push("- 주요 프로젝트: " + String(p.projects).trim());
    if (String(p.audience || "").trim()) lines.push("- 타깃 독자: " + String(p.audience).trim());
    return lines.length ? "### 사용자 프로필\n" + lines.join("\n") : "";
  }

  /** 프롬프트에 들어갈 맥락 블록. 비어 있는 출처는 아예 넣지 않는다. */
  function contextBlock(ctx) {
    const c = ctx || {};
    const parts = [];
    const git = (c.git && c.git.items) || [];
    if (git.length) {
      parts.push("### 최근 작업 기록(GitHub)");
      parts.push(git.slice(0, 8).map(function (t) {
        return "- " + (t.meta ? t.meta + " · " : "") + t.text;
      }).join("\n"));
    }
    const news = (c.news && c.news.items) || [];
    if (news.length) {
      parts.push("### 최신 검색 자료");
      parts.push(news.slice(0, 8).map(function (it) {
        return "- [" + (it.source || "웹") + (it.date ? " " + it.date : "") + "] " + it.title + (it.snippet ? " — " + clip(it.snippet, 100) : "");
      }).join("\n"));
    }
    const style = (c.style && c.style.principles) || [];
    if (style.length) {
      parts.push("### 내 문체 원칙");
      parts.push(style.slice(0, 8).map(function (p, i) { return (i + 1) + ". " + p; }).join("\n"));
    }
    const profile = profileBlock((c.profile) || (c.style && c.style.profile));
    if (profile) parts.push(profile);
    return parts.length ? "## 참고할 맥락\n" + parts.join("\n\n") : "## 참고할 맥락\n(없음 — 사용자가 준 한 줄만 쓴다)";
  }

  function evidenceChips(ctx) {
    const c = ctx || {};
    const demo = !!c.demo;
    const chips = [];
    const git = (c.git && c.git.items) || [];
    const gitErr = (c.git && c.git.error) || "";
    const gitOn = c.git && c.git.connected !== false && (!!(c.git.repo && c.git.login) || !!c.git.connected);
    if (git.length) {
      chips.push({
        key: "git", icon: "🗂",
        label: "최근 커밋·이슈 " + git.length + "건" + (demo ? "(데모)" : ""),
        meta: (c.git.login ? c.git.login + " · " : "") + (c.git.repo || "")
      });
    } else {
      chips.push({
        key: "git", icon: "🗂", ok: false,
        label: gitOn && gitErr ? "GitHub 읽기 실패" : "GitHub 미연결",
        meta: gitOn && gitErr ? clip(gitErr, 70) : "설정에 PAT를 넣으면 최근 작업을 꺼냅니다"
      });
    }
    const news = (c.news && c.news.items) || [];
    chips.push({
      key: "news", icon: "📰", ok: news.length > 0,
      label: news.length ? "최신 검색 " + news.length + "건" + (demo ? "(데모)" : "") : "검색 결과 없음",
      meta: news.length ? uniq(news.map(function (it) { return it.source; })).slice(0, 3).join(" · ") : ((c.news && c.news.error) || "")
    });
    const style = (c.style && c.style.principles) || [];
    chips.push({
      key: "style", icon: "🧬", ok: style.length > 0,
      label: style.length ? "내 문체 원칙 " + style.length + "건" : "문체 원칙 없음",
      meta: style.length ? clip(style[0], 60) : "저장을 반복하면 쌓입니다"
    });
    const p = c.profile || {};
    const filled = [p.role, p.projects, p.audience].filter(function (x) { return String(x || "").trim(); }).length;
    chips.push({
      key: "profile", icon: "🧠", ok: filled > 0,
      label: filled ? "프로필 " + filled + "/3" : "프로필 비어 있음",
      meta: filled ? clip(p.role || p.projects || p.audience, 60) : "🧠 내 맥락에서 한 줄만 넣으면 정확해집니다"
    });
    return chips;
  }

  /* ══════════════ 4. 프롬프트 ══════════════ */

  const SYSTEM_PLAN = withRules([
    "너는 사용자의 전담 편집자다. 지금 할 일은 글을 쓰는 것이 아니라, 한 줄 요청을 '고를 수 있는 재료'로 바꾸는 것이다.",
    "",
    "[원칙]",
    "- 맥락에 없는 사건·숫자·감정·경험을 만들지 않는다.",
    "- 테제는 서로 대립해야 한다. '양쪽 다 중요하다' 같은 중립은 금지. 글은 한쪽으로 기운다.",
    "- 테제는 20~60자의 한 줄 주장이다. 제목이 아니다.",
    "- 질문은 1~3개. 사용자가 이미 아는 것을 묻지 않는다. 답이 있어야 글이 되는 것만 묻는다.",
    "- 질문마다 선택지 3~4개. 선택지는 25~60자의 완결된 문장이고, 맥락에서 뽑은 실제 후보여야 한다. '있다/없다' 같은 막연한 선택지는 금지.",
    "- 사용자의 경험은 대신 지어내지 않는다. 경험 자리는 질문으로 남긴다.",
    "- " + BACKGROUND_RULE + ". 낯선 주제라면 요약·테제에 그 기초 맥락을 한 줄로 집어 넣는다.",
    "",
    "[출력 JSON]",
    "{\"summary\":\"요청 해석 1~2문장\",\"theses\":[{\"label\":\"A안\",\"thesis\":\"한 줄 주장\",\"why\":\"이 각도가 지금 유효한 이유 1문장\"}],\"questions\":[{\"q\":\"질문\",\"choices\":[\"선택지\",\"선택지\",\"선택지\"]}],\"reader\":\"이 글을 읽을 한 사람\"}"
  ].join("\n"));

  function buildPlanPrompt(input) {
    const i = input || {};
    return [
      "# 요청",
      String(i.line || "").trim(),
      "",
      contextBlock(i.vault),
      "",
      i.topic && String(i.topic).trim() !== String(i.line || "").trim() ? "## 주제\n" + String(i.topic).trim() : "",
      "",
      "## 지시",
      "위 요청으로 글 한 편을 쓰기 전에, 대립하는 테제 3안과 꼭 필요한 경험 질문 1~3개를 만들어라.",
      "맥락의 최근 작업·검색 자료가 있으면 테제와 선택지에 실제로 반영하라.",
      "JSON 만 출력한다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  const SYSTEM_DRAFT = withRules([
    "너는 전사 기사다. 글을 새로 쓰는 것이 아니라, 사용자가 고른 재료를 '그 사람의 말로' 조립한다.",
    "",
    "[원칙]",
    "- 고른 테제와 사용자 답변의 어휘·비유·문장 호흡을 그대로 살린다. 더 나은 단어로 바꾸지 않는다.",
    "- 사용자가 말하지 않은 사건·숫자·감정을 만들지 않는다. 필요한 경험 자리는 [___1] [___2] 로 남기고 blanks 에 무엇이 들어갈지 적는다.",
    "- 자료(최근 작업·검색)는 확인된 제목·출처만 쓴다. 단정하지 말고 '…라고 보도됐다' 수준으로 쓴다.",
    "- 3~5문단, 350~700자. 첫 문장은 고른 테제를 그대로 눌러 준다.",
    "- " + BACKGROUND_RULE + ".",
    "- 끝은 교훈이 아니라 장면이나 질문으로 돌아오되, " + ENDING_RULE + ". 여운이면 여운대로, 근거로 붙잡는 단정이면 단정대로 닫아도 된다. 훈계로 끝내지 않는다.",
    "- 아부·상투어·서론 금지.",
    "",
    "[출력 JSON]",
    "{\"title\":\"제목\",\"draft\":\"본문\",\"preserved\":[\"그대로 살린 사용자 표현\"],\"blanks\":[{\"slot\":\"[___1]\",\"hint\":\"무엇이 들어갈 자리인지\"}],\"notes\":[\"한 줄 메모\"]}"
  ].join("\n"));

  function buildDraftPrompt(input) {
    const i = input || {};
    const plan = i.plan || {};
    const thesis = plan.selectedThesis || (plan.theses && plan.theses[0]) || {};
    const qa = (plan.questions || []).map(function (q, idx) {
      const picks = (q.choices || []).filter(function (c) { return c && c.checked; }).map(function (c) { return c.text; });
      const lines = ["**질문 " + (idx + 1) + ".** " + q.q];
      if (picks.length) lines.push("- 고른 답: " + picks.join(" / "));
      if (String(q.answer || "").trim()) lines.push("- 직접 쓴 답: " + String(q.answer).trim());
      return lines.join("\n");
    }).join("\n\n");
    return [
      "# 주제",
      String(i.topic || plan.topic || "").trim() || "(한 줄 요청)",
      "",
      "## 고른 테제",
      (thesis.thesis || "(없음)"),
      thesis.why ? "- 이유: " + thesis.why : "",
      plan.reader ? "- 독자: " + plan.reader : "",
      "",
      "## 사용자의 답",
      qa || "(답 없음 — 경험 자리는 [___] 로 남긴다)",
      "",
      plan.note ? "## 사용자가 덧붙인 한 줄\n" + plan.note : "",
      "",
      contextBlock(i.vault),
      "",
      "## 지시",
      "위 재료로 초안을 조립하라. 사용자 답변은 한 글자도 바꾸지 말고 문맥에 맞게 이어 붙인다.",
      String(i.extra || "").trim(),
      "JSON 만 출력한다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  const SYSTEM_EDITOR = withRules([
    "너는 편집자다. 진단만 한다. 본문을 대신 써 주지 않는다(대안은 제시한다).",
    "",
    "[원칙]",
    "- 문장마다 판정: [고유 자산](이 사람이 아니면 쓸 수 없는 문장) 또는 [일반론 경고](남의 글에 붙여넣어도 되는 문장). 이유는 한 줄.",
    "- 약한 문장 2~3개를 골라 각각 대안 3개: 더 날카로운 / 더 짧은 / 질문형. 원문은 그대로 둔다.",
    "- 10% 덜어내기: 뜻을 잃지 않고 8~12% 줄인 본문과 뺀 문장 목록. [___] 빈칸은 지우지 않는다.",
    "- 점수를 매기지 않는다. AI 티는 한 줄로만 적는다.",
    "- 대안 문장은 원문을 정확히 인용한 sentence 아래에 붙인다. 원문을 살짝 바꿔 인용하지 않는다.",
    "",
    "[출력 JSON]",
    "{\"xray\":[{\"sentence\":\"원문 문장\",\"tag\":\"고유 자산\",\"why\":\"이유 한 줄\"}],\"alternatives\":[{\"sentence\":\"원문 문장\",\"options\":[{\"kind\":\"더 날카로운\",\"text\":\"대안\"},{\"kind\":\"더 짧은\",\"text\":\"대안\"},{\"kind\":\"질문형\",\"text\":\"대안\"}]}],\"trimmed\":{\"text\":\"줄인 본문\",\"cuts\":[\"뺀 문장\"]},\"detectNote\":\"AI 티 한 줄\"}"
  ].join("\n"));

  function buildEditorPrompt(input) {
    const i = input || {};
    return [
      "# 검수할 본문",
      String(i.text || "").trim(),
      "",
      i.vault ? contextBlock(i.vault) : "",
      "",
      "## 지시",
      "위 본문을 진단하라. 문장은 본문에 있는 그대로 인용한다. JSON 만 출력한다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  const SYSTEM_STYLE = withRules([
    "너는 편집자다. 이번 글에서 사용자가 '고른 것'과 '거절한 것'만 근거로 다음 글에 쓸 문체 원칙을 뽑는다.",
    "",
    "[원칙]",
    "- 원칙은 행동 지침 한 줄. 예: '숫자는 출처와 함께만 쓴다'.",
    "- 기록에 없는 취향을 만들지 않는다. 원칙마다 근거를 적는다.",
    "- 1~3개. 많으면 다음 글에 못 쓴다.",
    "",
    "[출력 JSON]",
    "{\"principles\":[{\"text\":\"원칙\",\"evidence\":\"근거\"}],\"summary\":\"한 문장\",\"rejected\":[\"버린 것\"],\"kept\":[\"살린 것\"]}"
  ].join("\n"));

  function buildStylePrompt(input) {
    const i = input || {};
    const card = i.draft || {};
    const plan = i.plan || {};
    const applied = (card.applied || []).map(function (a) {
      return "- 적용: " + clip(a.sentence, 60) + " → " + clip(a.option, 60);
    });
    const kept = (card.kept || []).map(function (k) { return "- 원문 유지: " + clip(k, 80); });
    const rejectedTheses = (plan.theses || []).filter(function (t) { return t.label !== plan.selected; })
      .map(function (t) { return "- 버린 테제 " + t.label + ": " + t.thesis; });
    return [
      "# 이번 글의 선택 기록",
      "## 고른 테제",
      (plan.selectedThesis || {}).thesis || "(없음)",
      "",
      "## 고른/직접 쓴 답",
      (plan.questions || []).map(function (q) {
        const picks = (q.choices || []).filter(function (c) { return c.checked; }).map(function (c) { return c.text; });
        return "- " + q.q + " → " + (picks.concat(String(q.answer || "").trim() ? [String(q.answer).trim()] : []).join(" / ") || "(답 없음)");
      }).join("\n"),
      "",
      "## 편집 기록",
      applied.concat(kept).join("\n") || "- (편집 없이 그대로)",
      "",
      rejectedTheses.join("\n"),
      "",
      card.trimmedText && card.trimOn ? "## 10% 덜어낸 본문을 최종으로 골랐다" : "## 원문을 최종으로 골랐다",
      "",
      "## 지시",
      "위 기록만 근거로 문체 원칙 1~3개를 뽑아라. JSON 만 출력한다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  /* ══════════════ 5. 파서·정규화 ══════════════ */

  function normalizePlan(raw, topic) {
    const o = raw && typeof raw === "object" ? raw : {};
    const rawTheses = Array.isArray(o.theses) ? o.theses : [];
    const labels = ["A안", "B안", "C안"];
    const theses = rawTheses.map(function (t, i) {
      if (!t) return null;
      const thesis = asText(t.thesis || t.text || t.title);
      if (!thesis) return null;
      return {
        label: String(t.label || labels[i] || "A안").slice(0, 4),
        thesis: clip(thesis, 90),
        why: clip(asText(t.why || t.stance || t.pitch), 140)
      };
    }).filter(Boolean).slice(0, 3);

    const rawQs = Array.isArray(o.questions) ? o.questions : [];
    const questions = rawQs.map(function (q, i) {
      if (!q) return null;
      const text = asText(q.q || q.question || q.text);
      if (!text) return null;
      let choices = [];
      if (Array.isArray(q.choices)) {
        choices = q.choices.map(function (c) {
          const t = asText(c);
          return t ? { text: clip(t, 80), checked: !!(c && c.checked) } : null;
        }).filter(Boolean);
      }
      return {
        id: String(q.id || "q" + (i + 1)),
        q: clip(text, 120),
        choices: uniq(choices.map(function (c) { return c.text; })).slice(0, 4).map(function (t) {
          const found = choices.filter(function (c) { return c.text === t; })[0];
          return { text: t, checked: found ? found.checked : false };
        }),
        answer: String(q.answer || "")
      };
    }).filter(Boolean).slice(0, 3);

    return {
      topic: String(topic || o.topic || "").trim(),
      summary: clip(asText(o.summary), 200),
      reader: clip(asText(o.reader), 120),
      theses: theses,
      questions: questions,
      selected: String(o.selected || ""),
      note: String(o.note || "")
    };
  }

  function parsePlan(text, topic) {
    const obj = parseJsonLoose(text);
    if (!obj) throw new Error("계획 카드를 해석하지 못했습니다.");
    return normalizePlan(obj, topic);
  }

  function normalizeDraft(raw, fallbackTitle) {
    const o = raw && typeof raw === "object" ? raw : {};
    let text = String(o.draft || o.text || "").trim();
    if (!text) text = String(o.body || "").trim();
    return {
      at: new Date().toISOString(),
      title: clip(asText(o.title) || fallbackTitle || "", 120),
      text: text,
      preserved: uniq(textList(o.preserved)).slice(0, 6),
      blanks: (Array.isArray(o.blanks) ? o.blanks : []).map(function (b, i) {
        if (!b) return null;
        const slot = String((b && b.slot) || "[___" + (i + 1) + "]");
        const m = slot.match(/\[\s*_+\s*(\d*)\s*\]/);
        return { slot: "[___" + ((m && m[1]) || String(i + 1)) + "]", hint: clip(asText(b.hint), 160) };
      }).filter(Boolean).slice(0, 4),
      notes: uniq(textList(o.notes)).slice(0, 3)
    };
  }

  function parseDraft(text, fallbackTitle) {
    const obj = parseJsonLoose(text);
    if (!obj) throw new Error("초안을 해석하지 못했습니다.");
    const d = normalizeDraft(obj, fallbackTitle);
    if (!d.text) throw new Error("초안 본문이 비어 있습니다.");
    return d;
  }

  function normalizeXrayTag(raw) {
    const s = String(raw || "");
    if (/일반론|경고|generic|warning/i.test(s)) return "일반론 경고";
    return "고유 자산";
  }

  function normalizeEditor(raw, draftText) {
    const o = raw && typeof raw === "object" ? raw : {};
    const text = String(draftText || "");
    const xray = (Array.isArray(o.xray) ? o.xray : []).map(function (m) {
      if (!m) return null;
      const rawSent = asText(m.sentence || m.quote);
      if (!rawSent) return null;
      const sentence = text.indexOf(rawSent) >= 0 ? rawSent : findSentence(text, rawSent);
      if (!sentence) return null;
      return { sentence: sentence, tag: normalizeXrayTag(m.tag), why: clip(asText(m.why || m.reason), 160) };
    }).filter(Boolean).slice(0, 10);

    const rawAlts = Array.isArray(o.alternatives) ? o.alternatives : (Array.isArray(o.weak) ? o.weak : []);
    const alternatives = reconcileAlternatives(text, rawAlts.map(function (a) {
      if (!a || !a.sentence) return null;
      const options = (Array.isArray(a.options) ? a.options : []).map(function (op) {
        const t = asText(op);
        return t ? { kind: String((op && op.kind) || "대안").slice(0, 12), text: String(t).trim() } : null;
      }).filter(function (op) { return op && op.text && normWs(op.text) !== normWs(a.sentence); });
      if (!options.length) return null;
      return { sentence: String(a.sentence).trim(), options: options.slice(0, 3) };
    }).filter(Boolean));

    let trimmed = null;
    const tr = o.trimmed && typeof o.trimmed === "object" ? o.trimmed : null;
    if (tr && String(tr.text || "").trim()) {
      const t = String(tr.text).trim();
      const ratio = text ? countChars(t) / Math.max(1, countChars(text)) : 1;
      if (ratio >= 0.6 && ratio <= 0.98) {
        trimmed = { text: t, cuts: uniq(textList(tr.cuts)).slice(0, 8), stats: computeStats(text, t) };
      }
    }

    return {
      at: new Date().toISOString(),
      xray: xray,
      alternatives: alternatives,
      trimmed: trimmed,
      detectNote: clip(asText(o.detectNote || o.note), 200)
    };
  }

  function parseEditor(text, draftText) {
    const obj = parseJsonLoose(text);
    if (!obj) throw new Error("편집자 검수를 해석하지 못했습니다.");
    return normalizeEditor(obj, draftText);
  }

  function normalizeStyle(raw) {
    const o = raw && typeof raw === "object" ? raw : {};
    const list = Array.isArray(o.principles) ? o.principles : [];
    return {
      at: new Date().toISOString(),
      principles: list.map(function (p) {
        if (!p) return null;
        const text = asText(p.text || p.principle || p);
        if (!text) return null;
        return { text: clip(text, 120), evidence: clip(asText(p.evidence || p.why), 240), checked: !(p && p.checked === false) };
      }).filter(Boolean).slice(0, 3),
      summary: clip(asText(o.summary), 240),
      rejected: uniq(textList(o.rejected)).slice(0, 4),
      kept: uniq(textList(o.kept)).slice(0, 4)
    };
  }

  function parseStyle(text) {
    const obj = parseJsonLoose(text);
    if (!obj) throw new Error("문체 원칙을 해석하지 못했습니다.");
    return normalizeStyle(obj);
  }

  /* ══════════════ 6. 세션·설정 ══════════════ */

  function shortId() { return Math.random().toString(36).slice(2, 8); }

  function newSession() {
    return {
      id: "s" + Date.now().toString(36),
      v: STORE_VERSION,
      flow: FLOW,
      stage: "starter",       /* starter → outline → plan → draft → review → done */
      mode: "control",        /* control | auto */
      format: "blog",
      topic: "",
      meta: { title: "", angle: "", titles: [], open: false },
      sections: [],           /* 목차 = 섹션. {id, heading, brief, text, status} */
      materials: [],          /* 참고 자료 서랍. {id, kind, source, title, snippet, url, date, checked} */
      cursor: null,           /* {secId, para} — 파란 점선 커서 */
      diffs: [],              /* {id, secId, before, after, kind, at} */
      messages: [],           /* {id, role, kind, text, at, card} */
      plan: null,
      draft: null,
      learn: null,
      article: null,
      split: { ratio: 0.55 },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function normalizeMessage(m, i) {
    if (!m || typeof m !== "object") return null;
    const role = m.role === "user" ? "user" : "agent";
    const kind = ["text", "plan", "draft", "learn", "article", "note", "outline", "gate", "suggest"].indexOf(m.kind) >= 0 ? m.kind : "text";
    const out = {
      id: String(m.id || "m" + i),
      role: role,
      kind: kind,
      text: String(m.text || ""),
      at: String(m.at || ""),
      card: m.card && typeof m.card === "object" ? m.card : null,
      pending: !!m.pending
    };
    return out;
  }

  const LEGACY_STEP_NAMES = ["탐색", "경험 인터뷰", "구조화", "초안", "편집자", "스타일 자산"];

  /**
   * v2.0(v:3) 이하 세션을 v3.0 라이브 원고 세션으로 옮긴다.
   * 쓰던 글은 첫 섹션으로, 대화는 그대로 옮긴다 — 글도 맥락도 잃지 않는다.
   */
  function migrateSession(old) {
    const s = newSession();
    const o = old && typeof old === "object" ? old : {};
    s.topic = String(o.topic || "");
    const draftMsg = (Array.isArray(o.messages) ? o.messages : []).filter(function (m) {
      return m && m.kind === "draft" && m.card;
    }).pop();
    const carried = String(
      (o.article && o.article.text) || (o.final && o.final.text) || (typeof o.draft === "string" ? o.draft : "") ||
      (draftMsg ? (draftMsg.card.trimOn && draftMsg.card.trimmedText) || draftMsg.card.text || "" : "")
    ).trim();
    if (Array.isArray(o.messages)) {
      s.messages = o.messages.map(normalizeMessage).filter(function (m) { return m && !m.pending; });
    }
    if (!s.messages.length && String(o.raw || "").trim()) {
      s.messages.push({ id: "l1", role: "user", kind: "text", text: String(o.raw).trim(), at: o.updatedAt || "" });
    }
    if (o.plan && typeof o.plan === "object") s.plan = o.plan;
    if (o.draft && typeof o.draft === "object") s.draft = o.draft;
    if (o.learn && typeof o.learn === "object") s.learn = o.learn;
    if (o.mode === "auto") s.mode = "auto";
    const title = String((o.article && o.article.title) || (o.meta && o.meta.title) || o.title || "").trim();
    if (carried) {
      s.sections = [{ id: "s1", heading: "옮겨 온 본문", brief: "이전 버전에서 옮긴 글", text: carried, status: "filled" }];
      s.meta.title = title;
      s.article = { title: title || "이전 버전에서 옮긴 글", text: carried, at: (o.article && o.article.at) || o.updatedAt || "" };
      s.stage = "done";
    } else if (s.messages.length) {
      s.stage = "plan";
    }
    s.createdAt = o.createdAt || s.createdAt;
    s.updatedAt = o.updatedAt || s.updatedAt;
    if (!s.messages.length) {
      s.messages.push({ id: "m0", role: "agent", kind: "note", text: "새 대화를 시작합니다. 한 줄만 던져 주세요.", at: "", card: null });
    }
    return s;
  }

  /** v1.6 세션도 같은 이관 경로를 쓴다(호환 이름 유지). */
  function fromLegacy(old) { return migrateSession(old); }

  function mergeSession(base, incoming) {
    const s = base || newSession();
    if (!incoming || typeof incoming !== "object") return s;
    if (incoming.v !== STORE_VERSION || !Array.isArray(incoming.messages)) return migrateSession(incoming);
    s.id = String(incoming.id || s.id);
    s.stage = ["starter", "outline", "plan", "draft", "review", "done"].indexOf(incoming.stage) >= 0 ? incoming.stage : "starter";
    s.mode = incoming.mode === "auto" ? "auto" : "control";
    s.format = formatOf(incoming.format).key;
    s.topic = String(incoming.topic || "");
    const meta = incoming.meta && typeof incoming.meta === "object" ? incoming.meta : {};
    s.meta = {
      title: String(meta.title || "").slice(0, 160),
      angle: String(meta.angle || "").slice(0, 240),
      titles: (Array.isArray(meta.titles) ? meta.titles : []).map(function (t) { return clip(String(t || ""), 90); }).filter(Boolean).slice(0, 3),
      open: !!meta.open
    };
    s.sections = normalizeSections(incoming.sections);
    s.materials = normalizeMaterials(incoming.materials);
    s.cursor = incoming.cursor && incoming.cursor.secId
      ? { secId: String(incoming.cursor.secId), para: Math.max(0, Number(incoming.cursor.para) || 0) }
      : null;
    s.diffs = normalizeDiffs(incoming.diffs);
    s.messages = incoming.messages.map(normalizeMessage).filter(function (m) { return m && !m.pending; });
    s.plan = incoming.plan && typeof incoming.plan === "object" ? incoming.plan : null;
    s.draft = incoming.draft && typeof incoming.draft === "object" ? incoming.draft : null;
    s.learn = incoming.learn && typeof incoming.learn === "object" ? incoming.learn : null;
    s.article = incoming.article && typeof incoming.article === "object" ? incoming.article : null;
    s.split = { ratio: clampRatio(incoming.split && incoming.split.ratio) };
    s.createdAt = incoming.createdAt || s.createdAt;
    s.updatedAt = incoming.updatedAt || s.updatedAt;
    return s;
  }

  function defaultSettings() {
    return {
      geminiKey: "",
      model: DEFAULT_MODEL,
      customModel: "",
      ghPat: "",
      repo: "Daegu-Agent-Crew/ai-writing-app",
      label: "writing",
      styleLabel: "style-asset",
      styleProfile: [],
      soul: "",
      demo: false,
      searchGrounding: false,
      theme: "light"
    };
  }

  function normalizeSettings(input) {
    const s = Object.assign(defaultSettings(), input && typeof input === "object" ? input : {});
    if (s.model === "__custom__") {
      const custom = String(s.customModel || "").trim();
      s.customModel = custom ? migrateModel(custom) : "";
      if (!s.customModel) s.model = DEFAULT_MODEL;
    } else {
      s.model = migrateModel(s.model);
    }
    if (!s.styleLabel) s.styleLabel = "style-asset";
    if (!Array.isArray(s.styleProfile)) s.styleProfile = textList(s.styleProfile);
    s.styleProfile = uniq(s.styleProfile).slice(0, 12);
    s.soul = String(s.soul || "");
    return s;
  }

  function resolveModel(settings) {
    const s = settings || {};
    if (s.model === "__custom__") return migrateModel(String(s.customModel || "").trim()) || DEFAULT_MODEL;
    return migrateModel(String(s.model || DEFAULT_MODEL));
  }

  /** 키가 없거나 데모를 켜면 데모로 돈다 — 첫 실행부터 전 흐름 체험. */
  function isDemo(settings) {
    const s = settings || {};
    return !!s.demo || !String(s.geminiKey || "").trim();
  }

  function newCardMessage(role, kind, text, card) {
    return {
      id: "m" + Date.now().toString(36) + shortId(),
      role: role,
      kind: kind,
      text: String(text || ""),
      at: new Date().toISOString(),
      card: card || null
    };
  }

  /* ══════════════ 7. GitHub 이슈 본문 ══════════════ */

  const META_RE = /<!--\s*ai-writing-app:session:([A-Za-z0-9+/=\s]+?)\s*-->/;
  const STYLE_RE = /<!--\s*ai-writing-app:style:([A-Za-z0-9+/=\s]+?)\s*-->/;

  function b64encode(str) {
    if (typeof Buffer !== "undefined" && Buffer.from) return Buffer.from(str, "utf8").toString("base64");
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function b64decode(b64) {
    if (typeof Buffer !== "undefined" && Buffer.from) return Buffer.from(b64, "base64").toString("utf8");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function latestOf(session, kind) {
    const list = (session && session.messages) || [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].kind === kind && list[i].card) return list[i];
    }
    return null;
  }

  /** 라이브 원고 전체 텍스트 — 섹션이 있으면 섹션 본문을 순서대로 잇는다. */
  function articleText(session) {
    const s = session || {};
    const secs = (s.sections || []).filter(function (x) { return String(x.text || "").trim(); });
    if (secs.length) return secs.map(function (x) { return String(x.text).trim(); }).join("\n\n");
    if (s.article && String(s.article.text || "").trim()) return String(s.article.text).trim();
    const m = latestOf(s, "draft");
    if (m && m.card) return String(m.card.trimOn && m.card.trimmedText ? m.card.trimmedText : m.card.text || "").trim();
    return "";
  }

  function articleOf(session) {
    const s = session || {};
    const text = articleText(s);
    if (!text) return null;
    return { title: deriveTitle(s), text: text };
  }

  function deriveTitle(session) {
    const s = session || {};
    if (s.meta && String(s.meta.title || "").trim()) return String(s.meta.title).trim().slice(0, 120);
    if (s.article && String(s.article.title || "").trim()) return s.article.title.trim().slice(0, 120);
    const m = latestOf(s, "draft") || latestOf(s, "article");
    if (m && m.card && String(m.card.title || "").trim()) return String(m.card.title).trim().slice(0, 120);
    const text = articleText(s);
    if (!text) return "제목 없는 글";
    const firstLine = text.split("\n").map(function (x) { return x.trim(); }).filter(Boolean)[0] || "";
    return clip(firstLine, 80) || "제목 없는 글";
  }

  /** 섹션 제목까지 포함한 마크다운 — .md 내보내기·복사용. */
  function compileManuscript(session, opts) {
    const o = opts || {};
    const title = String(o.title || deriveTitle(session)).trim() || "제목 없는 글";
    const secs = ((session && session.sections) || []).filter(function (x) { return String(x.text || "").trim(); });
    if (!secs.length) return "# " + title + "\n\n" + articleText(session) + "\n";
    const body = secs.map(function (s) {
      const head = o.headings === false ? "" : (String(s.heading || "").trim() ? "## " + String(s.heading).trim() + "\n\n" : "");
      return head + String(s.text).trim();
    }).join("\n\n");
    return "# " + title + "\n\n" + body + "\n";
  }

  function compactSession(session) {
    const s = session || {};
    const c = JSON.parse(JSON.stringify(s));
    c.messages = (c.messages || []).map(function (m) {
      return {
        id: m.id, role: m.role, kind: m.kind, text: m.text, at: m.at,
        card: m.card ? (m.kind === "draft" ? {
          title: m.card.title, text: m.card.text, trimmedText: m.card.trimmedText,
          trimOn: m.card.trimOn, applied: m.card.applied || [], kept: m.card.kept || []
        } : m.card) : null
      };
    });
    if (c.draft && c.draft.xray) c.draft.xray = c.draft.xray.slice(0, 10);
    return c;
  }

  function buildIssueBody(session) {
    const s = session || {};
    const art = articleOf(s);
    const finalText = String((art && art.text) || "").trim();
    const title = deriveTitle(s);
    const meta = {
      app: "ai-writing-app",
      v: 4,
      flow: FLOW,
      version: VERSION,
      savedAt: new Date().toISOString(),
      title: title,
      session: compactSession(s)
    };
    const parts = [];
    parts.push("<!-- ai-writing-app:session:" + b64encode(JSON.stringify(meta)) + " -->");
    parts.push("");
    parts.push(finalText || "_(본문이 비어 있습니다)_");
    parts.push("");

    const plan = s.plan || {};
    const chosen = plan.selectedThesis || {};
    const ctxMessages = (s.messages || []).filter(function (m) { return m.kind === "plan" && m.card && m.card.chips; });
    if (ctxMessages.length) {
      const chips = (ctxMessages[ctxMessages.length - 1].card.chips || []);
      parts.push("<details>");
      parts.push("<summary>🧠 참고한 맥락</summary>");
      parts.push("");
      chips.forEach(function (c) {
        parts.push("- " + c.icon + " " + c.label + (c.meta ? " _(" + c.meta + ")_" : ""));
      });
      parts.push("");
      parts.push("</details>");
      parts.push("");
    }

    if (chosen.thesis || (plan.questions || []).length) {
      parts.push("<details>");
      parts.push("<summary>🎯 고른 테제와 경험</summary>");
      parts.push("");
      if (chosen.thesis) parts.push("- 테제 " + (chosen.label || "") + ": " + chosen.thesis);
      if (plan.reader) parts.push("- 독자: " + plan.reader);
      (plan.questions || []).forEach(function (q) {
        const picks = (q.choices || []).filter(function (c) { return c.checked; }).map(function (c) { return c.text; });
        const answer = String(q.answer || "").trim();
        if (picks.length || answer) {
          parts.push("- " + q.q + " → " + picks.concat(answer ? [answer] : []).join(" / "));
        }
      });
      parts.push("");
      parts.push("</details>");
      parts.push("");
    }

    const draftMsg = latestOf(s, "draft");
    const draft = (s.draft && (s.draft.xray || s.draft.applied || s.draft.kept || s.draft.trimOn))
      ? s.draft
      : ((draftMsg && draftMsg.card) || s.draft || {});
    if ((draft.applied || []).length || (draft.kept || []).length || draft.trimOn || (draft.xray || []).length) {
      parts.push("<details>");
      parts.push("<summary>✍️ 편집 기록</summary>");
      parts.push("");
      (draft.xray || []).slice(0, 6).forEach(function (m) {
        parts.push("- [" + m.tag + "] “" + clip(m.sentence, 90) + "” — " + m.why);
      });
      (draft.applied || []).forEach(function (a) {
        parts.push("- 적용: ~~" + clip(a.sentence, 70) + "~~ → " + clip(a.option, 70));
      });
      (draft.kept || []).forEach(function (k) { parts.push("- 원문 유지: " + clip(k, 90)); });
      if (draft.trimOn) parts.push("- 10% 덜어낸 본문을 최종으로 골랐다");
      parts.push("");
      parts.push("</details>");
      parts.push("");
    }

    const learn = s.learn || {};
    if ((learn.principles || []).length) {
      parts.push("<details>");
      parts.push("<summary>♻️ 학습한 문체 원칙</summary>");
      parts.push("");
      learn.principles.forEach(function (p) {
        parts.push("- [ ] " + p.text + (p.evidence ? "  \n  <sub>근거: " + p.evidence + "</sub>" : ""));
      });
      parts.push("");
      parts.push("</details>");
      parts.push("");
    }

    const secs = (s.sections || []).filter(function (x) { return String(x.text || "").trim(); });
    if (secs.length > 1) {
      parts.push("<details>");
      parts.push("<summary>📑 목차 (" + secs.length + "섹션)</summary>");
      parts.push("");
      secs.forEach(function (sec, i) {
        parts.push((i + 1) + ". **" + sec.heading + "** — " + clip(sec.text, 60));
      });
      parts.push("");
      parts.push("</details>");
      parts.push("");
    }
    const mats = (s.materials || []).filter(function (m) { return m && m.checked; });
    if (mats.length) {
      parts.push("<details>");
      parts.push("<summary>📚 참고 자료 " + mats.length + "건</summary>");
      parts.push("");
      mats.forEach(function (m) {
        parts.push("- [" + materialKindLabel(m.kind) + "] " + m.title + (m.source ? " — " + m.source : "") + (m.url ? " " + m.url : ""));
      });
      parts.push("");
      parts.push("</details>");
      parts.push("");
    }

    parts.push("---");
    parts.push("_🧾 AI와 글쓰기(ai-writing-app) v" + VERSION + " · 피클 원리 기반 편집자 · " + new Date().toISOString().slice(0, 10) + "_");
    return { title: title, body: parts.join("\n") };
  }

  function parseIssueBody(body) {
    const m = String(body || "").match(META_RE);
    if (!m) return null;
    try {
      const meta = JSON.parse(b64decode(m[1].replace(/\s+/g, "")));
      if (!meta || !meta.session) return null;
      return meta;
    } catch (e) { return null; }
  }

  function buildIssuePayload(options) {
    const o = options || {};
    const built = buildIssueBody(o.session);
    const labels = Array.isArray(o.labels) ? o.labels.filter(Boolean) : [];
    const payload = { title: String(o.title || built.title).slice(0, 250), body: built.body };
    if (labels.length) payload.labels = labels;
    return payload;
  }

  function compileMarkdown(options) {
    const o = options || {};
    const title = String(o.title || deriveTitle(o.session) || "제목 없는 글").trim();
    const text = String(o.text || "").trim();
    return "# " + title + "\n\n" + text + "\n";
  }

  function buildStyleIssueBody(input) {
    const s = input || {};
    const principles = (s.principles || []).filter(function (p) { return p && p.text; });
    const meta = {
      app: "ai-writing-app",
      kind: "style",
      v: 2,
      flow: FLOW,
      savedAt: new Date().toISOString(),
      title: String(s.title || "").trim(),
      principles: principles.map(function (p) { return { text: p.text, evidence: p.evidence || "" }; }),
      rejected: s.rejected || [],
      kept: s.kept || [],
      summary: s.summary || ""
    };
    const parts = [];
    parts.push("<!-- ai-writing-app:style:" + b64encode(JSON.stringify(meta)) + " -->");
    parts.push("");
    parts.push("# " + (String(s.title || "").trim() || "스타일 원칙"));
    parts.push("");
    principles.forEach(function (p) {
      parts.push("- [ ] " + p.text + (p.evidence ? "  \n  <sub>근거: " + p.evidence + "</sub>" : ""));
    });
    if (s.summary) { parts.push(""); parts.push(s.summary); }
    parts.push("");
    parts.push("---");
    parts.push("_🧬 AI와 글쓰기 v" + VERSION + " · 다음 글의 응답에 자동으로 실립니다._");
    return parts.join("\n");
  }

  function parseStyleIssueBody(body) {
    const m = String(body || "").match(STYLE_RE);
    if (!m) return null;
    try { return JSON.parse(b64decode(m[1].replace(/\s+/g, ""))); } catch (e) { return null; }
  }

  /* ══════════════ 8. 데모 (키 없이 전 흐름) ══════════════ */

  /** 한 줄 요청에서 짧은 주제어를 뽑는다. 문장이면 빈 문자열(문장을 템플릿에 넣지 않는다). */
  function topicPhrase(topic) {
    let t = String(topic || "").trim();
    if (!t) return "";
    t = t.split(/[.\n?!]/)[0].trim();
    t = t.replace(/^(그거|이거|저거)\s*/, "");
    t = t.replace(/\s*(에 대해|에 관한|관해|관련|대해)\s*/g, " ").trim();
    for (let i = 0; i < 2; i++) {
      t = t.replace(/\s*(글로|글|포스팅|스레드|threads|쓰고 싶어|쓰고싶어|써\s*줘|작성해\s*줘|정리해\s*줘)\s*$/i, "").trim();
    }
    t = t.replace(/^(어제|오늘|요즘|이번\s*주|지난\s*주|최근)\s*/, "").trim();
    t = t.replace(/[,\s]+$/, "");
    if (!t) return "";
    /* 문장(서술어로 끝남)은 주제어가 아니다 — 템플릿에 넣으면 문장이 문장에 박힌다. */
    if (/(다|요|까|네|죠|었다|았다|한다|했다)$/.test(t)) return "";
    if (countChars(t) > 18) {
      const words = t.split(/\s+/);
      let out = "";
      for (let i = 0; i < words.length; i++) {
        const next = out ? out + " " + words[i] : words[i];
        if (countChars(next) > 18) break;
        out = next;
      }
      t = out || words[0];
    }
    return t;
  }

  const DEMO_NEWS = [
    { source: "연합뉴스", date: "2026-12-08", title: "‘AI 도구’ 쓰는 개발자 98.8%… 창의성엔 90.4%만 긍정", snippet: "국내 개발자 1,200명 조사. 생산성 향상 98.8%, 창의성 긍정 90.4%로 8.4%포인트 차이." },
    { source: "매일경제", date: "2026-12-07", title: "1인 개발사, AI로 연 매출 18억… 남은 건 ‘내가 고른 것’", snippet: "도구 도입 뒤 매출은 4배. 창업자는 ‘AI가 만든 것보다 내가 버린 것이 자산’이라고 말했다." },
    { source: "Hacker News", date: "2026-12-09", title: "Show HN: I rebuilt my writing workflow around one chat window", snippet: "폼 6단계를 버리고 대화 한 화면으로 옮긴 뒤 완성률이 2.3배 올랐다는 기록." },
    { source: "ZDNet Korea", date: "2026-12-06", title: "게임 업계 “AI는 이제 기본값”… 엔진사 무료 도구 경쟁", snippet: "구글·유니티가 생성 도구를 무료로 풀며 생태계 잠금 경쟁에 들어갔다." },
    { source: "The Verge", date: "2026-12-05", title: "Gemini 3.5 Flash opens to the free tier", snippet: "무료 한도 내 generateContent 호출이 안정화. 지연은 평균 1.4초." },
    { source: "Hacker News", date: "2026-12-08", title: "Ask HN: How do you keep your own voice when AI edits your drafts?", snippet: "댓글 412개. ‘고치지 말고 고르게 하라’는 답이 가장 많이 추천됐다." }
  ];

  const DEMO_GIT = [
    { id: "c1a2b3c", kind: "git", text: "PR #14 부스터 카드팩·HD 2D 시트 4종 추가", meta: "game-studio-infra · 12-08 · 커밋 c1a2b3c", url: "" },
    { id: "pr13", kind: "git", text: "라인바운드 전장 그래픽 — Gemini PR 머지", meta: "#13 · PR · 머지 · 12-08", url: "" },
    { id: "i12", kind: "git", text: "스타일 자산 12-08 — 리뷰에서 남은 한 줄", meta: "#12 · 이슈 · 열림 · 12-08", url: "" },
    { id: "c4d5e6f", kind: "git", text: "feat: ai-writing-app v1.6 6단계 개편", meta: "ai-writing-app · 12-09 · 커밋 c4d5e6f", url: "" },
    { id: "i11", kind: "git", text: "trading-harness HALT.lock 점검 절차", meta: "#11 · 이슈 · 열림 · 12-07", url: "" },
    { id: "c7g8h9i", kind: "git", text: "docs: lanebound-3d 스펙 갱신 — KayKit 3D 채택", meta: "lanebound-3d · 12-07 · 커밋 c7g8h9i", url: "" }
  ];

  function demoGitItems() {
    return DEMO_GIT.map(function (x) { return Object.assign({}, x); });
  }

  function demoNewsItems(topic) {
    const k = topicPhrase(topic);
    return DEMO_NEWS.map(function (n, i) {
      return {
        id: "r" + (i + 1),
        title: (i === 0 && k ? k + " — " : "") + n.title,
        snippet: n.snippet,
        source: n.source,
        date: n.date,
        url: ""
      };
    });
  }

  const demo = {
    context: function (topic) {
      return {
        demo: true,
        at: new Date().toISOString(),
        git: { at: new Date().toISOString(), login: "sfex11", repo: "Daegu-Agent-Crew/ai-writing-app", items: demoGitItems(), error: "" },
        news: { at: new Date().toISOString(), items: demoNewsItems(topic), error: "" }
      };
    },

    plan: function (topic, line) {
      const k = topicPhrase(topic || line);
      const where = k ? k + "에서" : "";
      return {
        summary: "한 줄에서 테제 3개와 경험 질문 2개를 차렸습니다. 고르고 한 줄만 보태면 초안합니다.",
        reader: "같은 도구를 쓰면서 결과가 다른 동료 개발자",
        theses: [
          {
            label: "A안",
            thesis: where + " 남는 건 도구의 성능이 아니라 내가 고른 목록이다",
            why: "최근 작업 기록에 도구가 만든 결과물과 내가 버린 것이 함께 남아 있다."
          },
          {
            label: "B안",
            thesis: "도구가 빨라질수록 글은 더 비슷해진다 — 판이 바뀐 건 속도가 아니다",
            why: "검색 자료 6건이 같은 말을 다른 얼굴로 반복한다."
          },
          {
            label: "C안",
            thesis: "실패한 사람은 도구를 먼저 골랐고, 남은 사람은 질문을 먼저 골랐다",
            why: "‘고치지 말고 고르게 하라’가 가장 많이 추천된 답이었다."
          }
        ],
        questions: [
          {
            id: "q1",
            q: k ? "이번 주 " + k + "에서 직접 겪은 장면 하나는?" : "이번 주 직접 겪은 장면 하나는?",
            choices: [
              { text: "리뷰에서 LGTM만 세 번 누르고 나왔다", checked: false },
              { text: "AI 초안이 매끄러웠는데 내 말이 아니었다", checked: false },
              { text: "도구를 바꿨더니 결과보다 습관이 먼저 바뀌었다", checked: false }
            ],
            answer: ""
          },
          {
            id: "q2",
            q: "숫자나 이름이 들어간 내 사례는?",
            choices: [
              { text: "커밋 6건 중 4건이 도구가 만든 코드였다", checked: false },
              { text: "3년 전 배운 리뷰 습관이 이번 주에 끊겼다", checked: false },
              { text: "18억 매출 사례를 보며 내 작업 순서를 다시 셌다", checked: false }
            ],
            answer: ""
          }
        ],
        selected: "",
        note: ""
      };
    },

    draft: function (input) {
      const i = input || {};
      const plan = i.plan || {};
      const k = topicPhrase(i.topic || plan.topic);
      const thesis = (plan.selectedThesis || (plan.theses || [])[0] || {}).thesis || "남는 건 도구가 아니라 내가 고른 것이다.";
      const answers = [];
      (plan.questions || []).forEach(function (q) {
        (q.choices || []).forEach(function (c) { if (c.checked) answers.push(c.text); });
        if (String(q.answer || "").trim()) answers.push(String(q.answer).trim());
      });
      const news = (i.vault && i.vault.news && i.vault.news.items) || [];
      const fact = news[0];
      const factLine = fact
        ? (fact.source || "자료") + "(" + (fact.date || "최근") + ") 보도 — “" + (fact.title || "").replace(/^[^—]*—\s*/, "") + "”."
        : "";
      const paras = [thesis];
      if (answers[0]) paras.push(answers[0]);
      else paras.push("[___1] 그때 내가 실제로 한 선택");
      if (factLine) paras.push(factLine + " 숫자는 인용이지만, 이 글의 주장은 그 숫자 뒤에 있다.");
      if (answers[1]) paras.push(answers[1]);
      else paras.push("[___2] 그 장면에서 남은 숫자나 이름");
      paras.push("그래서 " + (k ? k + "에서 " : "") + "남는 건 도구의 성능이 아니라 내가 고른 목록이다.");
      const text = paras.join("\n\n");
      const title = clip((plan.selectedThesis || {}).thesis || thesis, 60);
      return {
        title: title,
        text: text,
        preserved: answers.map(function (a) { return clip(a, 80); }),
        blanks: [
          answers[0] ? null : { slot: "[___1]", hint: "그때 내가 실제로 한 선택" },
          answers[1] ? null : { slot: "[___2]", hint: "장면에서 남은 숫자나 이름" }
        ].filter(Boolean),
        notes: ["사용자 답변은 그대로 옮겼습니다."]
      };
    },

    editor: function (draftText, input) {
      const text = String(draftText || "");
      const sents = splitSentences(text);
      const userSents = [];
      ((input && input.plan && input.plan.questions) || []).forEach(function (q) {
        (q.choices || []).forEach(function (c) { if (c.checked) userSents.push(c.text); });
        if (String(q.answer || "").trim()) userSents.push(String(q.answer).trim());
      });
      const xray = [];
      sents.forEach(function (s) {
        if (userSents.some(function (u) { return normWs(s).indexOf(normWs(clip(u, 30))) >= 0; })) {
          xray.push({ sentence: s, tag: "고유 자산", why: "이 문장은 이 사람의 기록에만 있다." });
        } else if (/보도|인용|기사/.test(s)) {
          xray.push({ sentence: s, tag: "일반론 경고", why: "자료 인용은 남의 글에도 붙는다. 다음 문장에 내 판단이 필요하다." });
        }
      });
      if (!xray.length && sents.length) {
        xray.push({ sentence: sents[0], tag: "고유 자산", why: "고른 테제를 첫 문장에 그대로 눌렀다." });
      }
      const weakSents = sents.filter(function (s) {
        return !userSents.some(function (u) { return normWs(s).indexOf(normWs(clip(u, 30))) >= 0; }) && countChars(s) > 20;
      }).slice(0, 3);
      const alternatives = weakSents.map(function (s) {
        return {
          sentence: s,
          options: [
            { kind: "더 날카로운", text: clip(s, 40) + " 그런데 그 대가를 누가 치렀나?" },
            { kind: "더 짧은", text: clip(s, Math.max(12, Math.floor(countChars(s) * 0.55))).replace(/[.?!…]?$/, "") + "." },
            { kind: "질문형", text: clip(s, 40).replace(/[.?!…]?$/, "") + " — 이게 정말 도구 때문인가?" }
          ]
        };
      });
      let trimmed = null;
      const cutIdx = sents.findIndex(function (s) { return /보도|인용|기사/.test(s); });
      if (cutIdx >= 0 && sents.length > 2) {
        const cut = sents[cutIdx];
        trimmed = { text: text.replace(cut, "").replace(/\n{3,}/g, "\n\n").trim(), cuts: [cut] };
      } else if (sents.length > 3) {
        const cut = sents[1];
        trimmed = { text: text.replace(cut, "").replace(/\n{3,}/g, "\n\n").trim(), cuts: [cut] };
      }
      return {
        xray: xray,
        alternatives: alternatives,
        trimmed: trimmed,
        detectNote: "점수 대신 한 줄: 내 문장이 글을 살린다. 인용 다음에 판단이 비어 있다."
      };
    },

    style: function (input) {
      const card = (input && input.draft) || {};
      const kept = (card.kept || []).slice(0, 2);
      const applied = (card.applied || []).slice(0, 2);
      return {
        principles: [
          { text: "내가 쓴 문장은 다듬지 않고 그대로 둔다", evidence: "답변을 초안이 그대로 옮겼다" },
          { text: "숫자는 출처와 날짜를 함께 쓴다", evidence: "검색 자료를 인용한 문단" },
          { text: "마지막은 교훈 대신 장면으로 돌아온다", evidence: "끝 문장을 고른 테제로 되돌렸다" }
        ],
        summary: "이 글의 개성은 고른 답변에서 나왔다. 다음 글도 답변을 먼저 받는다.",
        rejected: ["일반론 경고 문단"],
        kept: kept.concat(applied.map(function (a) { return a.option; }))
      };
    }
  };

  /* ══════════════ 9. v3.0 — 포맷·목차·라이브 원고·자료·Diff ══════════════ */

  const FORMATS = [
    {
      key: "threads", label: "Threads 5연작", icon: "🧵", hint: "5편 연작 · 편당 220자 안팎",
      sections: [
        { heading: "1편 훅", brief: "독자를 붙잡는 첫 문장. 겪은 장면 하나로 시작한다." },
        { heading: "2편 문제", brief: "왜 지금 이 이야기인지. 읽는 사람의 통증을 짚는다." },
        { heading: "3편 근거", brief: "직접 겪은 장면과 숫자. 출처가 있으면 함께." },
        { heading: "4편 반론", brief: "가장 센 반대 논리를 먼저 꺼내 받아친다." },
        { heading: "5편 마무리", brief: "다음 행동 한 줄로 닫되, 장면·질문으로 여운을 남기거나 사실·반론 근거로 힘 있게 닫는 열린 결말." }
      ]
    },
    {
      key: "blog", label: "블로그", icon: "📝", hint: "1,000~1,600자 한 편",
      sections: [
        { heading: "도입", brief: "독자가 멈추는 첫 장면. 주장을 첫 문장에 눌러 둔다." },
        { heading: "근거", brief: "직접 겪은 사건·숫자·자료. 인용 다음에 내 판단." },
        { heading: "결론", brief: "주장을 한 번 더 조여 끝낸다. 교훈 대신 장면이나 질문으로 여운을 남기거나, 구체적인 사실·반론 근거로 힘 있게 닫는 열린 결말." }
      ]
    },
    {
      key: "ebook", label: "전자책 1챕터", icon: "📖", hint: "한 챕터 · 소제목 포함",
      sections: [
        { heading: "도입", brief: "챕터를 여는 장면과 이 챕터의 약속." },
        { heading: "근거", brief: "사례·수치·자료를 소제목 단위로 풀어 쓴다." },
        { heading: "결론", brief: "챕터 요약 뒤 다음 챕터로 넘기는 한 문장. 사실·반론 근거 또는 열린 질문으로 닫는다." }
      ]
    },
    {
      key: "newsletter", label: "뉴스레터", icon: "✉️", hint: "인사말 + 큐레이션 3건",
      sections: [
        { heading: "도입", brief: "구독자에게 보내는 인사말과 이번 호의 한 줄 요약." },
        { heading: "근거", brief: "이번 주 자료 3건 — 출처와 함께 한 줄 해설." },
        { heading: "결론", brief: "이번 호에서 남길 한 문장과 다음 호 예고. 장면·질문 또는 사실 근거로 열린 결말." }
      ]
    }
  ];

  const MODES = [
    { key: "control", label: "Control", hint: "목차 → 초안 → 퇴고, 단계마다 확인" },
    { key: "auto", label: "Auto", hint: "목차 승인 뒤 본문·자료·10%까지 한 번에" }
  ];

  const DIRECTIVE_CHIPS = ["날카롭게", "줄이기", "근거 붙이기", "반론 추가"];

  function formatOf(key) {
    const k = String(key || "").trim();
    return FORMATS.filter(function (f) { return f.key === k; })[0] || FORMATS[1];
  }

  function outlineFor(key) {
    return formatOf(key).sections.map(function (s, i) {
      return { id: "s" + (i + 1), heading: s.heading, brief: s.brief, text: "", status: "skeleton" };
    });
  }

  function clampRatio(v) {
    const n = Number(v);
    if (!isFinite(n) || n <= 0) return 0.55;
    return Math.min(0.78, Math.max(0.28, Math.round(n * 100) / 100));
  }

  /* 휴대폰에서 키보드가 올라와 화면이 낮아졌을 때, 지금 입력 중인 창에 자리를 몰아 준다.
     focus: "chat"(메신저 입력) · "live"(원고 쪽 입력) · 그 밖은 저장된 비율 그대로.
     저장된 비율은 바꾸지 않고 화면에 쓸 값만 돌려준다. */
  function focusRatio(ratio, focus) {
    const r = clampRatio(ratio);
    if (focus === "chat") return Math.min(r, 0.3);
    if (focus === "live") return Math.max(r, 0.72);
    return r;
  }

  /* 휴대폰에서는 목차를 세우는 단계(시작 전·① 목차)에만 목차 바를 펼쳐 둔다.
     그 뒤에는 원고 칸을 넓히려고 접고, 📑 목차 버튼으로 다시 연다. */
  function outlineOpenByDefault(stage, isPhone) {
    if (!isPhone) return true;
    return !stage || stage === "starter" || stage === "outline";
  }

  /* ── 섹션(목차) ── */

  function normalizeSections(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const out = [];
    list.slice(0, 8).forEach(function (s, i) {
      if (!s) return;
      const text = String(s.text || "").replace(/\r\n/g, "\n").trim();
      const heading = clip(asText(s.heading || s.title || s.h), 40) || (i + 1) + "번 섹션";
      const status = s.status === "revised" ? "revised" : (text ? "filled" : "skeleton");
      out.push({ id: "s" + (i + 1), heading: heading, brief: clip(asText(s.brief || s.hint), 160), text: text, status: status });
    });
    return out;
  }

  function resequenceSections(list) {
    return (list || []).map(function (s, i) {
      return Object.assign({}, s, { id: "s" + (i + 1) });
    });
  }

  function moveSection(list, id, dir) {
    const arr = (list || []).slice();
    const i = arr.findIndex(function (s) { return s.id === id; });
    const j = i + (dir === "up" ? -1 : 1);
    if (i < 0 || j < 0 || j >= arr.length) return arr;
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    return resequenceSections(arr);
  }

  function addSection(list, heading) {
    const arr = (list || []).slice();
    arr.push({
      id: "s" + (arr.length + 1),
      heading: clip(String(heading || "").trim() || "새 섹션", 40),
      brief: "이 섹션에 무엇을 넣을지 한 줄로 적어 두세요.",
      text: "",
      status: "skeleton"
    });
    return resequenceSections(arr);
  }

  function removeSection(list, id) {
    const arr = (list || []).filter(function (s) { return s.id !== id; });
    if (!arr.length) return (list || []).slice();
    return resequenceSections(arr);
  }

  function filledSections(session) {
    return ((session && session.sections) || []).filter(function (s) { return String(s.text || "").trim(); });
  }

  function outlineBlock(session) {
    const secs = (session && session.sections) || [];
    if (!secs.length) return "## 목차\n(아직 없음)";
    return "## 목차\n" + secs.map(function (s, i) {
      return (i + 1) + ". " + s.heading + (String(s.text || "").trim() ? " [초안 있음]" : " [뼈대]") + (s.brief ? " — " + clip(s.brief, 80) : "");
    }).join("\n");
  }

  /* ── 참고 자료 서랍 ── */

  const MATERIAL_KINDS = ["news", "hn", "wiki", "web", "memo", "git", "ai"];
  const MAX_MATERIALS = 40;
  const MAX_LIBRARY = 60;
  const MAX_AI_MATERIALS = 8;

  function normalizeMaterials(raw, limit) {
    const list = Array.isArray(raw) ? raw : [];
    return list.slice(0, limit || MAX_MATERIALS).map(function (m, i) {
      if (!m) return null;
      const title = clip(asText(m.title || m.text), 160);
      if (!title) return null;
      const kind = MATERIAL_KINDS.indexOf(m.kind) >= 0 ? m.kind : "news";
      return {
        id: String(m.id || "m" + (i + 1)),
        kind: kind,
        source: clip(asText(m.source) || "웹", 40),
        title: title,
        snippet: clip(asText(m.snippet || m.summary), 300),
        url: /^https?:\/\//i.test(String(m.url || "")) ? String(m.url) : "",
        date: String(m.date || "").slice(0, 10),
        tags: parseTags(m.tags),
        saved: !!m.saved,
        checked: !!m.checked
      };
    }).filter(Boolean);
  }

  /** "통계, 리뷰 #반론" → ["통계","리뷰","반론"]. 태그는 5개, 16자까지. */
  function parseTags(raw) {
    const list = Array.isArray(raw) ? raw : String(raw == null ? "" : raw).split(/[,，#\n]/);
    const out = [];
    list.forEach(function (t) {
      const v = Array.from(String(t == null ? "" : t).replace(/\s+/g, " ").trim()).slice(0, 16).join("");
      if (v && out.indexOf(v) < 0) out.push(v);
    });
    return out.slice(0, 5);
  }

  /** 출처 링크가 없는 조사 자료(뉴스·웹·위키)는 확인이 필요하다. 메모·작업 기록·AI 카드는 따로 표시한다. */
  function needsCheck(m) {
    return !!m && !m.url && ["news", "hn", "wiki", "web"].indexOf(m.kind) >= 0;
  }

  function materialKey(m) {
    return String((m && (m.url || m.title)) || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  /** 새 자료를 맨 위에. 같은 링크·제목은 한 번만. AI 카드는 최근 8장까지, 전체는 40건까지. */
  function addMaterials(existing, fresh) {
    const seen = {};
    let ai = 0;
    const out = [];
    (fresh || []).concat(existing || []).forEach(function (m) {
      if (!m) return;
      const k = materialKey(m);
      if (!k || seen[k]) return;
      if (m.kind === "ai") { if (ai >= MAX_AI_MATERIALS) return; ai++; }
      seen[k] = true;
      out.push(m);
    });
    return out.slice(0, MAX_MATERIALS);
  }

  /* ── 자료 보관함(vault.library): 글이 바뀌어도 남는 자료 ── */
  function normalizeLibrary(raw) {
    return normalizeMaterials(raw, MAX_LIBRARY).map(function (m) {
      return Object.assign(m, { saved: true, checked: false });
    });
  }

  function saveToLibrary(library, m) {
    if (!m) return normalizeLibrary(library);
    const item = Object.assign({}, m, { saved: true, checked: false });
    const rest = (library || []).filter(function (x) { return x && x.id !== item.id && materialKey(x) !== materialKey(item); });
    return normalizeLibrary([item].concat(rest));
  }

  function removeFromLibrary(library, idOrItem) {
    const id = typeof idOrItem === "string" ? idOrItem : idOrItem && idOrItem.id;
    const key = typeof idOrItem === "object" ? materialKey(idOrItem) : "";
    return (library || []).filter(function (x) { return x && x.id !== id && (!key || materialKey(x) !== key); });
  }

  /** 자료 한 건 고치기(제목·핵심·태그). 없는 값은 그대로 둔다. */
  function updateMaterial(list, id, patch) {
    const p = patch || {};
    return (list || []).map(function (m) {
      if (!m || m.id !== id) return m;
      const next = Object.assign({}, m);
      if (p.title != null && asText(p.title)) next.title = clip(asText(p.title), 160);
      if (p.snippet != null) next.snippet = clip(asText(p.snippet), 300);
      if (p.tags != null) next.tags = parseTags(p.tags);
      if (p.saved != null) next.saved = !!p.saved;
      return next;
    });
  }

  function materialTags(list) {
    const out = [];
    (list || []).forEach(function (m) { (m && m.tags || []).forEach(function (t) { if (out.indexOf(t) < 0) out.push(t); }); });
    return out;
  }

  function filterByTag(list, tag) {
    if (!tag) return (list || []).slice();
    return (list || []).filter(function (m) { return m && (m.tags || []).indexOf(tag) >= 0; });
  }

  /** 조사한 뉴스·HN·위키 + Context Vault 메모·최근 작업을 한 서랍에 담는다. */
  function materialsFrom(ctx, vault) {
    const out = [];
    const seen = {};
    const push = function (m) {
      const k = String(m.url || m.title || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (!k || seen[k]) return;
      seen[k] = true;
      out.push(m);
    };
    /* 보관함 자료는 새 글에도 따라온다 — 맨 앞에. */
    normalizeLibrary(vault && vault.library).slice(0, 20).forEach(function (m) { push(m); });
    const news = (ctx && ctx.news && ctx.news.items) || [];
    news.forEach(function (it, i) {
      const source = String(it.source || "웹");
      const kind = /hacker/i.test(source) ? "hn" : /위키|wiki/i.test(source) ? "wiki" : "news";
      push({
        id: "n" + (i + 1), kind: kind, source: clip(source, 40),
        title: clip(it.title || "", 160), snippet: clip(it.snippet || "", 300),
        url: it.url || "", date: it.date || "", checked: false
      });
    });
    ((vault && vault.memos) || []).forEach(function (text, i) {
      const t = asText(text);
      if (!t) return;
      push({ id: "v" + (i + 1), kind: "memo", source: "내 메모", title: clip(t, 160), snippet: "", url: "", date: "", checked: false });
    });
    const git = (ctx && ctx.git && ctx.git.items) || [];
    git.slice(0, 4).forEach(function (it, i) {
      push({
        id: "g" + (i + 1), kind: "git", source: "GitHub",
        title: clip(it.text || "", 160), snippet: clip(it.meta || "", 120), url: it.url || "", date: "", checked: false
      });
    });
    return out.slice(0, MAX_MATERIALS);
  }

  function checkedMaterials(materials) {
    return (materials || []).filter(function (m) { return m && m.checked; });
  }

  /* ── v3.4.1 — 새 글 서랍은 ★보관함만 · 목록 전체 선택/일괄 삭제 · 문체 원칙 관리 ── */

  /** 새 글의 자료 서랍: 이번 글에서 모은 조사·메모·작업 자료는 비우고 ★보관함에 남긴 것만 싣는다. */
  function libraryMaterialsFrom(vault) {
    return normalizeLibrary(vault && vault.library).slice(0, MAX_LIBRARY).map(function (m) {
      return Object.assign({}, m, { checked: false });
    });
  }

  /** 목록 전체 선택/해제 — 원본을 건드리지 않고 새 목록을 돌려준다. */
  function setAllMaterialsChecked(list, on) {
    return (list || []).map(function (m) { return m ? Object.assign({}, m, { checked: !!on }) : m; });
  }

  /** 고른 자료를 목록에서 한 번에 지운다(id 또는 링크·제목 키). */
  function removeMaterialsByIds(list, ids) {
    const drop = {};
    (ids || []).forEach(function (id) { drop[String(id)] = true; });
    return (list || []).filter(function (m) {
      if (!m) return false;
      return !drop[String(m.id)] && !drop[materialKey(m)];
    });
  }

  /** 보관함에서 여러 건을 한 번에 뺀다. */
  function removeManyFromLibrary(library, ids) {
    const drop = {};
    (ids || []).forEach(function (id) { drop[String(id)] = true; });
    return (library || []).filter(function (m) {
      if (!m) return false;
      return !drop[String(m.id)] && !drop[materialKey(m)];
    });
  }

  /** 보관함 자료 한 건을 지금 글의 서랍에 넣는다(체크는 풀린 채). */
  function addLibraryMaterial(materials, library, id) {
    const lib = library || [];
    const item = lib.filter(function (m) { return m && String(m.id) === String(id); })[0]
      || lib.filter(function (m) { return m && materialKey(m) === String(id); })[0];
    if (!item) return normalizeMaterials(materials, MAX_MATERIALS);
    return addMaterials(materials, [Object.assign({}, item, { checked: false })]);
  }

  /** 문체 원칙 추가 — 앞뒤 공백을 지우고 같은 문장은 한 번만, 12개까지. */
  function addStylePrinciple(list, text) {
    const value = asText(text);
    const items = (list || []).slice();
    if (!value) return items.slice(0, 12);
    if (items.indexOf(value) < 0) items.push(value);
    return items.slice(0, 12);
  }

  /** 문체 원칙 고치기 — 빈 값이면 그대로 둔다. */
  function updateStylePrinciple(list, index, text) {
    const items = (list || []).slice();
    const i = Number(index);
    const value = asText(text);
    if (!(i >= 0 && i < items.length) || !value) return items;
    items[i] = value;
    return uniq(items).slice(0, 12);
  }

  function materialKindLabel(kind) {
    return { news: "뉴스", hn: "HN", wiki: "위키", web: "웹", memo: "메모", git: "작업", ai: "AI" }[kind] || "자료";
  }

  /** 앞뒤 문맥·어조에 맞춰 녹여 넣을 한 문장(데모·실패 시 대체). */
  function weaveSentence(m, heading) {
    const src = (m && m.source) || "자료";
    const title = clip(String((m && m.title) || "").replace(/\s+/g, " ").trim(), 80);
    const where = clip(String(heading || "").trim(), 20);
    if (!title) return "";
    if (m.kind === "ai") return aiMaterialText(m);
    if (m.kind === "memo") return "이 대목은 내 메모에서 출발한다 — " + title + ".";
    if (m.kind === "git") return "최근 작업 기록에도 같은 결이 남아 있다 — " + title + ".";
    const date = m && m.date ? "(" + m.date + ")" : "";
    return src + date + "는 “" + title + "”라고 전했다. " + (where ? where + "에서 " : "") + "이 대목과 맞닿는다.";
  }

  /* AI가 만든 자료는 출처가 아니다 — 인용 부호·출처 표기 없이 원고에 넣을 문장으로만 쓴다. */
  function aiMaterialText(m) {
    const t = String((m && (m.snippet || m.title)) || "").replace(/\s+/g, " ").trim();
    if (!t) return "";
    return /[.!?。…」”"']$/.test(t) ? t : t + ".";
  }

  function citationBlock(m) {
    if (m && m.kind === "ai") return aiMaterialText(m);
    const src = (m && m.source) || "자료";
    const date = m && m.date ? " (" + m.date + ")" : "";
    const title = clip(String((m && m.title) || ""), 120);
    return "> “" + title + "”" + " — " + src + date + (m && m.url ? "\n> " + m.url : "");
  }

  /* ── Diff ── */

  function normalizeDiffs(raw) {
    const list = Array.isArray(raw) ? raw : [];
    return list.map(function (d, i) {
      if (!d || !d.secId) return null;
      return {
        id: String(d.id || "d" + (i + 1)),
        secId: String(d.secId),
        before: String(d.before || ""),
        after: String(d.after || ""),
        kind: String(d.kind || "edit"),
        at: String(d.at || "")
      };
    }).filter(Boolean).slice(0, 12);
  }

  function makeDiff(secId, before, after, kind) {
    return {
      id: "d" + Date.now().toString(36) + shortId(),
      secId: String(secId),
      before: String(before || ""),
      after: String(after || ""),
      kind: String(kind || "edit"),
      at: new Date().toISOString()
    };
  }

  function findDiff(diffs, secId) {
    const list = diffs || [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].secId === secId) return list[i];
    }
    return null;
  }

  function diffStats(before, after) {
    const b = countCharsNoSpace(before);
    const a = countCharsNoSpace(after);
    const delta = a - b;
    return {
      before: b,
      after: a,
      added: Math.max(0, delta),
      removed: Math.max(0, -delta),
      label: (delta >= 0 ? "+" : "−") + fmtNum(Math.abs(delta)) + "자"
    };
  }

  /** 바뀐 문단의 인덱스 — 렌더러가 그 문단만 하이라이트한다. */
  function changedParagraphs(before, after) {
    const b = paragraphsOf(before).map(normWs);
    const a = paragraphsOf(after).map(normWs);
    const seen = {};
    b.forEach(function (p) { seen[p] = true; });
    const out = [];
    a.forEach(function (p, i) { if (!seen[p]) out.push(i); });
    return out;
  }

  /* ── 문단 편집·커서 삽입 ── */

  function paraAt(text, i) {
    const ps = paragraphsOf(text);
    const idx = Number(i);
    return i == null || idx < 0 || idx >= ps.length ? "" : ps[idx];
  }

  function withParagraph(text, i, next) {
    const ps = paragraphsOf(text);
    const idx = Number(i);
    if (i == null || idx < 0 || idx >= ps.length) ps.push(String(next || ""));
    else ps[idx] = String(next || "");
    return ps.filter(function (p) { return String(p).trim(); }).join("\n\n");
  }

  /** 커서가 놓인 문단 끝에 한 문장을 녹여 넣는다. */
  function appendToParagraph(text, i, sentence) {
    const ps = paragraphsOf(text);
    const add = String(sentence || "").trim();
    if (!add) return String(text || "");
    if (!ps.length) return add;
    const idx = i == null || Number(i) < 0 || Number(i) >= ps.length ? ps.length - 1 : Number(i);
    ps[idx] = (ps[idx] + " " + add).replace(/[ \t]{2,}/g, " ").trim();
    return ps.join("\n\n");
  }

  /** 커서 문단 다음에 별도 블록(인용 등)을 끼워 넣는다. */
  function insertAfterParagraph(text, i, block) {
    const ps = paragraphsOf(text);
    const add = String(block || "").trim();
    if (!add) return String(text || "");
    if (!ps.length) return add;
    const idx = i == null || Number(i) < 0 || Number(i) >= ps.length ? ps.length - 1 : Number(i);
    ps.splice(idx + 1, 0, add);
    return ps.join("\n\n");
  }

  /** 8~12% 덜어내기 — 첫 문장은 남기고 가장 긴 문장을 뺀다. */
  function trimSectionText(text) {
    const body = String(text || "").trim();
    const sents = splitSentences(body);
    if (sents.length <= 1) return { text: body, cuts: [] };
    let best = -1, bestLen = -1;
    sents.forEach(function (s, i) {
      if (i === 0) return;
      const n = countChars(s);
      if (n > bestLen) { bestLen = n; best = i; }
    });
    if (best < 0) return { text: body, cuts: [] };
    const cuts = [sents[best]];
    const kept = sents.filter(function (s, i) { return i !== best; }).join(" ");
    return { text: kept, cuts: cuts };
  }

  function trimSections(sections) {
    const beforeAll = (sections || []).map(function (s) { return String(s.text || "").trim(); }).join("\n\n");
    const next = (sections || []).map(function (s) {
      const t = trimSectionText(s.text);
      return Object.assign({}, s, { text: t.text, status: String(s.text || "").trim() ? "revised" : s.status, cuts: t.cuts });
    });
    const afterAll = next.map(function (s) { return String(s.text || "").trim(); }).join("\n\n");
    return { sections: next, stats: computeStats(beforeAll, afterAll) };
  }

  /* ── 다음 수 추천 ── */

  function nextActions(stage) {
    if (stage === "outline") {
      return [
        { key: "title", label: "제목 후보 보기" },
        { key: "outline-add", label: "섹션 하나 더" },
        { key: "redo-outline", label: "목차 다시 짜기" }
      ];
    }
    if (stage === "plan") {
      return [
        { key: "title", label: "제목 후보 보기" },
        { key: "outline", label: "목차 확인" }
      ];
    }
    if (stage === "draft" || stage === "review") {
      return [
        { key: "trim", label: "10% 덜어내기" },
        { key: "title", label: "제목 후보 다시" },
        { key: "sec-rewrite", label: "긴 섹션 다시 쓰기" }
      ];
    }
    if (stage === "done") {
      return [
        { key: "title", label: "제목 고르기" },
        { key: "sec-rewrite", label: "한 섹션 다시 쓰기" },
        { key: "new-session", label: "새 글" }
      ];
    }
    return [];
  }

  /* ══════════════ 10. v3.0 프롬프트 ══════════════ */

  const SYSTEM_OUTLINE = withRules([
    "너는 편집자다. 지금 할 일은 목차다. 본문은 쓰지 않는다.",
    "",
    "[원칙]",
    "- 섹션 3~5개. heading 은 12자 이내, brief 는 '무엇을 어떤 재료로 쓸지' 한 문장.",
    "- 순서는 논리다: 문제 → 근거 → 반론 → 마무리. 각 섹션은 앞 섹션을 받아 이어간다.",
    "- 사용자가 고른 테제·답·자료에 없는 사건·숫자를 만들지 않는다.",
    "- " + BACKGROUND_RULE + ".",
    "- 포맷을 지킨다: threads 는 5편 연작, newsletter 는 인사말과 큐레이션이 들어간다.",
    "",
    "[출력 JSON]",
    "{\"sections\":[{\"heading\":\"도입\",\"brief\":\"한 문장\"}],\"angle\":\"이 글의 각도 한 줄\",\"summary\":\"한 줄\"}"
  ].join("\n"));

  function buildOutlinePrompt(input) {
    const i = input || {};
    const plan = i.plan || {};
    const thesis = plan.selectedThesis || (plan.theses || []).find(function (t) { return t.label === plan.selected; }) || (plan.theses || [])[0];
    return [
      "# 주제", String(i.topic || "").trim() || "(한 줄 요청)",
      "",
      "## 포맷", formatOf(i.format).label + " — " + formatOf(i.format).hint,
      "",
      thesis && thesis.thesis ? "## 고른 테제\n" + thesis.thesis + (thesis.why ? "\n- 이유: " + thesis.why : "") : "",
      "",
      contextBlock(i.vault),
      "",
      "## 지시",
      "위 주제·포맷에 맞는 목차를 만들어라. 본문은 쓰지 않는다. JSON 만 출력한다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  const SYSTEM_SECTION = withRules([
    "너는 전사 기사다. 목차의 한 섹션만 쓴다. 다른 섹션은 건드리지 않는다.",
    "",
    "[원칙]",
    "- 사용자의 어휘·비유·문장 호흡을 보존한다(Zero-Rewrite). 더 매끄러운 문장으로 바꾸지 않는다.",
    "- 사용자가 말하지 않은 사건·숫자·감정을 만들지 않는다. 필요한 자리는 [___1] [___2] 로 남긴다.",
    "- 자료는 확인된 출처·제목만 쓴다. '…라고 보도됐다' 수준으로 쓰고 단정하지 않는다.",
    "- 2~3문단. 앞 섹션과 겹치지 않고, 끝은 다음 섹션으로 넘기는 한 문장으로 닫되 " + ENDING_RULE + ".",
    "- " + BACKGROUND_RULE + ".",
    "- 서론·인사·교훈 금지. 결론 먼저.",
    "",
    "[출력 JSON]",
    "{\"text\":\"섹션 본문\",\"notes\":[\"한 줄 메모\"]}"
  ].join("\n"));

  function buildSectionPrompt(input) {
    const i = input || {};
    const plan = i.plan || {};
    const thesis = plan.selectedThesis || (plan.theses || [])[0] || {};
    const qa = (plan.questions || []).map(function (q, idx) {
      const picks = (q.choices || []).filter(function (c) { return c && c.checked; }).map(function (c) { return c.text; });
      const lines = [];
      if (picks.length) lines.push("- 고른 답: " + picks.join(" / "));
      if (String(q.answer || "").trim()) lines.push("- 직접 쓴 답: " + String(q.answer).trim());
      return lines.length ? "**질문 " + (idx + 1) + ".** " + q.q + "\n" + lines.join("\n") : "";
    }).filter(Boolean).join("\n\n");
    const mats = checkedMaterials(i.materials);
    const sec = i.section || {};
    return [
      "# 주제", String(i.topic || "").trim() || "(한 줄 요청)",
      "## 포맷", formatOf(i.format).label,
      "",
      "## 고른 테제", thesis.thesis || "(없음)", thesis.why ? "- 이유: " + thesis.why : "",
      "",
      "## 사용자의 답", qa || "(답 없음 — 경험 자리는 [___] 로 남긴다)",
      "",
      outlineBlock({ sections: i.sections || [sec] }),
      "",
      "## 지금 쓸 섹션", "제목: " + String(sec.heading || "") + (sec.brief ? "\n할 일: " + sec.brief : ""),
      i.prevHeading ? "- 앞 섹션: " + i.prevHeading : "",
      i.nextHeading ? "- 다음 섹션: " + i.nextHeading : "",
      "",
      mats.length ? "## 반영할 자료\n" + mats.slice(0, 4).map(function (m) { return "- [" + materialKindLabel(m.kind) + "] " + m.title + (m.source ? " — " + m.source : ""); }).join("\n") : "",
      "",
      contextBlock(i.vault),
      "",
      "## 지시",
      "이 섹션 하나만 쓴다. 사용자의 답은 한 글자도 바꾸지 말고 문맥에 맞게 잇는다. JSON 만 출력한다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  const SYSTEM_DIRECTIVE = withRules([
    "너는 편집자다. 핀으로 묶인 문단 하나만 지시대로 고친다. 다른 문단은 건드리지 않는다.",
    "",
    "[지시별 규칙]",
    "- 날카롭게: 주장을 세게 조인다. 단정은 근거가 있는 곳까지만.",
    "- 줄이기: 30~50% 줄인다. 뜻은 잃지 않는다. [___] 빈칸은 지우지 않는다.",
    "- 근거 붙이기: 자료를 한 문장으로 녹인다. 출처를 밝히고 '…라고 보도됐다' 수준으로.",
    "- 반론 추가: 가장 센 반대 논리를 한 문장 넣고, 그 반론을 받아치는 한 문장을 덧붙인다.",
    "",
    "[원칙]",
    "- 사용자 어휘를 지우지 않는다. 새 사건·숫자를 만들지 않는다.",
    "- 고친 문단 전체를 돌려준다(부분 문자열이 아니라).",
    "",
    "[출력 JSON]",
    "{\"text\":\"고친 문단\",\"notes\":\"한 줄\"}"
  ].join("\n"));

  function buildDirectivePrompt(input) {
    const i = input || {};
    const mats = checkedMaterials(i.materials);
    return [
      "# 고칠 문단", String(i.paragraph || "").trim(),
      "",
      "## 지시", String(i.directive || "").trim(),
      "",
      i.sectionHeading ? "## 섹션\n" + i.sectionHeading : "",
      i.neighbor ? "## 앞뒤 문맥\n" + i.neighbor : "",
      mats.length ? "## 쓸 수 있는 자료\n" + mats.slice(0, 3).map(function (m) {
        return "- " + m.title + (m.source ? " — " + m.source : "") + (m.url ? " (" + m.url + ")" : "");
      }).join("\n") : "",
      "",
      "## 지시",
      "이 문단 하나만 고쳐라. JSON 만 출력한다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  /* ── 원고 전체 지시 (issue #6) — 핀 없이 들어온 지시는 원고 전체에 적용한다 ── */

  const SYSTEM_ARTICLE = withRules([
    "너는 편집자다. 원고 전체를 한 번에 읽고, 사용자의 지시를 원고에 반영한다.",
    "",
    "[지시별 규칙]",
    "- 빈칸 채우기: [___1] 처럼 생긴 자리는 사용자가 채울 경험 자리다. 사용자가 준 내용이 있으면 그 자리에만 넣고, 없으면 [___1] 을 그대로 두고 notes 에 무엇이 필요한지 적는다.",
    "- 전체 다듬기: 쓰지 않은 섹션은 건드리지 않는다. 지시가 닿은 곳만 고친다.",
    "- 특정 섹션만 가리키는 지시면 그 섹션만 고치고, 나머지는 원문 그대로 돌려준다.",
    "",
    "[원칙]",
    "- 사용자 문장·어휘를 지우지 않는다. 원문에 없는 사실·숫자·인용을 만들지 않는다.",
    "- 섹션 id 와 개수를 바꾸지 않는다. 고치지 않은 섹션도 빠뜨리지 말고 원문 그대로 담는다.",
    "- 고친 섹션은 그 섹션의 본문 전체를 돌려준다(부분 문자열이 아니라).",
    "",
    "[출력 JSON]",
    "{\"sections\":[{\"id\":\"s1\",\"text\":\"고친 본문\"}],\"notes\":\"무엇을 어떻게 고쳤는지 한 줄\"}"
  ].join("\n"));

  /** 원고 전체를 자르지 않고 그대로 싣는다 — 수정 요청이 원문 전체에 닿도록. */
  function buildArticlePrompt(input) {
    const i = input || {};
    const secs = (i.sections || []).filter(function (s) { return String(s.text || "").trim(); });
    const mats = checkedMaterials(i.materials);
    const body = secs.map(function (s, idx) {
      return "### " + (idx + 1) + ". " + String(s.heading || "(제목 없음)") + " · id " + s.id + "\n" + String(s.text || "").trim();
    });
    const blanks = secs.reduce(function (n, s) { return n + blanksOf(s.text).length; }, 0);
    return [
      "# 원고 전체",
      "## 제목\n" + (String(i.title || "").trim() || "(아직 없음)"),
      "## 빈칸\n" + (blanks ? blanks + "곳 — [___1] 같은 표시" : "없음"),
      "",
      body.length ? body.join("\n\n") : "(본문 없음)",
      "",
      mats.length ? "\n## 쓸 수 있는 자료\n" + mats.slice(0, 12).map(function (m) {
        return "- [" + materialKindLabel(m.kind) + "] " + clip(m.title, 100) +
          (m.source ? " — " + m.source : "") +
          (String(m.snippet || "").trim() ? "\n  " + clip(m.snippet, 160) : "") +
          (m.url ? "\n  " + m.url : "");
      }).join("\n") : null,
      contextBlock(i.vault),
      "",
      "## 지시",
      String(i.directive || "").trim(),
      "",
      "위 원고 전체를 지시대로 고쳐라. 고치지 않은 섹션도 원문 그대로 담아 JSON 만 출력한다."
    ].filter(function (x) { return x != null; }).join("\n");
  }

  /* ── 자료 서랍: AI로 자료 만들기 ── */
  const AI_MATERIAL_TYPES = ["반론", "사례", "비유", "독자 질문", "확인할 숫자"];

  const SYSTEM_MATERIALS = withRules([
    "너는 편집자의 자료 조사 보조다. 지금 쓰는 원고에 바로 쓸 참고 자료 카드를 3~4장 만든다.",
    "",
    "[카드 종류]",
    "- 반론: 이 글의 주장에 대한 가장 센 반대 논리 한 가지.",
    "- 사례: 실제 인물·사건명·시기를 명시한 역사·타 분야 현장 실패담 1~2개를 구체적인 행동·장면으로 제시한다. 스티브 잡스·코닥·타이타닉처럼 어디서나 인용되는 유명 클리셰는 금지. 확실하지 않은 팩트는 절대 지어내지 말고 [확인 필요]로 남긴다.",
    "- 비유: 핵심을 한 번에 보여 주는 비유 한 줄.",
    "- 독자 질문: 독자가 여기서 던질 법한 질문과, 원고가 답해야 할 방향.",
    "- 확인할 숫자: 근거로 쓰면 좋을 통계·수치를 '확인 필요: …' 형태로 적는다. 숫자를 지어내지 않는다.",
    "",
    "[원칙]",
    "- 새 사건·숫자·인용·기관 이름·URL 을 만들지 않는다.",
    "- 이미 조사한 자료에 있는 사실만 근거로 쓸 수 있다. 그때는 그 자료의 출처 이름을 based_on 에 적는다.",
    "- 요청이 있으면 그 요청에 맞는 카드를 먼저 만든다.",
    "- title 은 30자 안팎의 핵심, snippet 은 원고에 그대로 녹일 수 있는 1~2문장.",
    "",
    "[출력 JSON]",
    "{\"items\":[{\"type\":\"반론|사례|비유|독자 질문|확인할 숫자\",\"title\":\"…\",\"snippet\":\"…\",\"based_on\":\"출처 이름 또는 빈 문자열\"}]}"
  ].join("\n"));

  function buildMaterialsPrompt(input) {
    const i = input || {};
    const mats = (i.materials || []).filter(function (m) { return m && m.kind !== "ai"; }).slice(0, 8);
    const sec = i.section || null;
    return [
      "# 주제", String(i.topic || "").trim() || "(없음)",
      i.angle ? "## 각도\n" + String(i.angle).trim() : "",
      sec ? "## 지금 쓰는 섹션\n" + String(sec.heading || "") + (sec.brief ? " — " + sec.brief : "") : "",
      i.paragraph ? "## 커서가 놓인 문단\n" + clip(String(i.paragraph), 400) : "",
      mats.length ? "## 이미 조사한 자료\n" + mats.map(function (m) {
        return "- [" + (m.source || "자료") + "] " + m.title + (m.snippet ? " — " + clip(m.snippet, 120) : "");
      }).join("\n") : "## 이미 조사한 자료\n(없음 — 숫자·사실 카드는 '확인 필요'로만)",
      i.request ? "## 요청\n" + String(i.request).trim() : "",
      "",
      "## 지시",
      "자료 카드 3~4장을 만들어라. JSON 만 출력한다."
    ].filter(function (x) { return x !== ""; }).join("\n");
  }

  /** AI 자료 응답 → 서랍 자료(kind "ai"). 지어낸 URL 은 버린다. */
  function parseAiMaterials(text) {
    const o = parseJsonLoose(text) || {};
    const list = Array.isArray(o) ? o : (Array.isArray(o.items) ? o.items : []);
    const stamp = Date.now().toString(36);
    return list.slice(0, 4).map(function (it, k) {
      if (!it) return null;
      const title = clip(asText(it.title), 120);
      const snippet = clip(asText(it.snippet || it.text), 300);
      if (!title && !snippet) return null;
      const type = clip(asText(it.type), 12) || "자료";
      const basedOn = clip(asText(it.based_on || it.basedOn), 24);
      return {
        id: "a" + stamp + k,
        kind: "ai",
        source: "AI · " + type + (basedOn ? " · " + basedOn + " 바탕" : (/숫자/.test(type) ? " · 확인 필요" : "")),
        title: title || clip(snippet, 60),
        snippet: snippet,
        url: "",
        date: "",
        checked: false
      };
    }).filter(Boolean);
  }

  /** 새 AI 자료를 맨 위에 얹는다. AI 자료는 최근 8장까지만 두고, 조사 자료는 지키며 24장을 넘기지 않는다. */
  function mergeAiMaterials(existing, fresh) {
    return addMaterials(existing, fresh);
  }

  /* ── 자료 서랍: 요청하면 조사해서 보관함에 ── */
  const SYSTEM_RESEARCH = [
    "너는 글쓴이의 자료 조사원이다. Google 검색으로 요청을 조사해, 글에 근거로 쓸 핵심 사실을 3~5개 찾는다.",
    "- 사실 하나를 한두 문장으로, 한 줄에 하나씩 '- '로 시작해 적는다.",
    "- 검색 결과에 있는 내용만 적는다. 숫자·날짜·기관 이름은 결과에 있는 그대로.",
    "- 의견·전망은 누가 말했는지 함께 적는다.",
    "- 찾지 못한 것은 지어내지 말고 '찾지 못함'이라고 적는다.",
    "- 한국어로 쓴다."
  ].join("\n");

  const SYSTEM_RESEARCH_PICK = withRules([
    "너는 글쓴이의 자료 조사원이다. 아래 검색 결과(번호·출처·제목·요약)만 보고, 요청에 맞는 것을 골라 한 줄씩 정리한다.",
    "- 검색 결과에 없는 사실·숫자·인용을 더하지 않는다. 제목·요약에 있는 내용만.",
    "- 요청과 관계없는 결과는 고르지 않는다. 최대 5개.",
    "- summary 는 글에 바로 쓸 수 있는 한국어 한두 문장.",
    "",
    "[출력 JSON]",
    "{\"items\":[{\"n\":번호,\"summary\":\"…\"}]}"
  ].join("\n"));

  function buildResearchPrompt(input) {
    const i = input || {};
    return [
      "# 조사 요청", String(i.request || "").trim(),
      i.topic ? "## 지금 쓰는 글의 주제\n" + String(i.topic).trim() : "",
      i.section ? "## 지금 쓰는 섹션\n" + String(i.section.heading || "") : ""
    ].filter(Boolean).join("\n");
  }

  function buildResearchPickPrompt(input, results) {
    const list = (results || []).slice(0, 12).map(function (r, k) {
      return (k + 1) + ". [" + (r.source || "웹") + (r.date ? " · " + r.date : "") + "] " + r.title + (r.snippet ? " — " + clip(r.snippet, 160) : "");
    }).join("\n");
    return buildResearchPrompt(input) + "\n\n## 검색 결과\n" + (list || "(없음)") + "\n\nJSON 만 출력한다.";
  }

  function researchTag(request) {
    return parseTags([String(request || "").replace(/[#,，]/g, " ")])[0] || "";
  }

  function hostOf(url) {
    const m = /^https?:\/\/([^/?#]+)/i.exec(String(url || ""));
    return m ? m[1].replace(/^www\./, "") : "";
  }

  /** 검색 결과(Research.collect·네이티브 검색) → 보관할 자료. 링크가 있는 것만 출처로 인정한다. */
  function searchResultsToMaterials(results, request, picks) {
    const tag = researchTag(request);
    const stamp = Date.now().toString(36);
    const src = results || [];
    const chosen = picks && picks.length
      ? picks.map(function (p) { const r = src[p.n - 1]; return r ? Object.assign({}, r, { snippet: p.summary || r.snippet }) : null; }).filter(Boolean)
      : src.slice(0, 5);
    return chosen.map(function (r, k) {
      const source = String(r.source || hostOf(r.url) || "웹");
      return {
        id: "r" + stamp + k,
        kind: /hacker/i.test(source) ? "hn" : /위키|wiki/i.test(source) ? "wiki" : "news",
        source: clip(source, 40), title: clip(asText(r.title), 160), snippet: clip(asText(r.snippet), 300),
        url: /^https?:\/\//i.test(String(r.url || "")) ? String(r.url) : "",
        date: String(r.date || "").slice(0, 10), tags: tag ? [tag] : [], saved: true, checked: false
      };
    }).filter(function (m) { return m.title; });
  }

  /** {items:[{n,summary}]} 에서 번호가 맞는 것만. */
  function parseResearchPick(text, count) {
    const o = parseJsonLoose(text) || {};
    const list = Array.isArray(o.items) ? o.items : [];
    const seen = {};
    return list.map(function (it) {
      const n = Number(it && it.n);
      if (!(n >= 1 && n <= count) || seen[n]) return null;
      seen[n] = true;
      return { n: n, summary: clip(asText(it.summary), 300) };
    }).filter(Boolean).slice(0, 5);
  }

  /**
   * Google 검색 그라운딩 응답 → 자료. 각 자료는 실제 검색 출처(groundingChunks) 하나에 묶이고,
   * 핵심 문장은 그 출처를 근거로 표시된 문장(groundingSupports)만 쓴다. 출처에 묶이지 않은 문장은 버린다.
   */
  function parseGrounded(raw, request) {
    const cand = raw && raw.candidates && raw.candidates[0];
    const gm = (cand && cand.groundingMetadata) || {};
    const chunks = Array.isArray(gm.groundingChunks) ? gm.groundingChunks : [];
    const supports = Array.isArray(gm.groundingSupports) ? gm.groundingSupports : [];
    const byChunk = {};
    supports.forEach(function (sp) {
      const t = asText(sp && sp.segment && sp.segment.text).replace(/^[-•*]\s*/, "");
      if (!t) return;
      ((sp && sp.groundingChunkIndices) || []).forEach(function (ix) {
        (byChunk[ix] = byChunk[ix] || []);
        if (byChunk[ix].indexOf(t) < 0) byChunk[ix].push(t);
      });
    });
    const tag = researchTag(request);
    const stamp = Date.now().toString(36);
    const today = new Date().toISOString().slice(0, 10);
    const seenUrl = {};
    const items = [];
    chunks.forEach(function (c, ix) {
      const web = c && c.web;
      const url = web && /^https?:\/\//i.test(String(web.uri || "")) ? String(web.uri) : "";
      const lines = byChunk[ix] || [];
      if (!url || !lines.length || seenUrl[url]) return;
      seenUrl[url] = true;
      const site = asText(web.title) || hostOf(url) || "웹";
      items.push({
        id: "w" + stamp + ix, kind: "web", source: clip("Google 검색 · " + site, 40),
        title: clip(lines[0], 120), snippet: clip(lines.slice(1).join(" ") || lines[0], 300),
        url: url, date: today, tags: tag ? [tag] : [], saved: true, checked: false
      });
    });
    return {
      items: items.slice(0, 6),
      queries: Array.isArray(gm.webSearchQueries) ? gm.webSearchQueries.slice(0, 5) : [],
      entryPoint: String((gm.searchEntryPoint && gm.searchEntryPoint.renderedContent) || "")
    };
  }

  const SYSTEM_TITLE = withRules([
    "너는 편집자다. 제목 후보 3개와 이 글의 각도 한 줄을 만든다.",
    "",
    "[원칙]",
    "- 제목은 30자 이내. 낚시·과장 금지. 본문에 없는 약속 금지.",
    "- 셋은 결이 달라야 한다: ① 주장형 ② 장면형 ③ 질문형.",
    "- 각도는 '이 글은 무엇을 말하는가' 한 줄.",
    "",
    "[출력 JSON]",
    "{\"titles\":[\"제목1\",\"제목2\",\"제목3\"],\"angle\":\"각도 한 줄\"}"
  ].join("\n"));

  function buildTitlePrompt(input) {
    const i = input || {};
    return [
      "# 주제", String(i.topic || "").trim() || "(한 줄 요청)",
      "## 포맷", formatOf(i.format).label,
      "",
      "## 목차", ((i.sections || []).map(function (s, idx) { return (idx + 1) + ". " + s.heading; }).join("\n") || "(없음)"),
      "",
      "## 본문 발췌", clip(String(i.text || ""), 900) || "(아직 없음)",
      "",
      "## 지시",
      "제목 후보 3개와 각도 한 줄. JSON 만 출력한다."
    ].join("\n");
  }

  const SYSTEM_TRIM = withRules([
    "너는 편집자다. 이 섹션에서 뜻을 잃지 않고 8~12%를 덜어낸다.",
    "",
    "[원칙]",
    "- 사용자 문장은 고치지 않는다. 문장을 통째로 빼거나 접속사·군더더기만 지운다.",
    "- [___] 빈칸은 지우지 않는다. 인용·출처는 지우지 않는다.",
    "- 뺀 문장을 cuts 에 적는다.",
    "",
    "[출력 JSON]",
    "{\"text\":\"덜어낸 본문\",\"cuts\":[\"뺀 문장\"]}"
  ].join("\n"));

  function buildTrimPrompt(input) {
    const i = input || {};
    return [
      "# 섹션", String(i.heading || ""),
      "",
      "# 본문", String(i.text || "").trim(),
      "",
      "## 지시",
      "8~12%만 덜어내라. 원문 문장은 고치지 않는다. JSON 만 출력한다."
    ].join("\n");
  }

  /* ── v3 파서 ── */

  function normalizeOutline(raw, formatKey) {
    const o = raw && typeof raw === "object" ? raw : {};
    const skel = outlineFor(formatKey);
    let sections = normalizeSections(o.sections);
    if (sections.length < 2) {
      sections = (Array.isArray(o.sections) ? o.sections : []).map(function (s, i) {
        const heading = clip(asText(s && (s.heading || s.title)), 40);
        return heading ? { id: "s" + (i + 1), heading: heading, brief: clip(asText(s && s.brief), 160), text: "", status: "skeleton" } : null;
      }).filter(Boolean);
    }
    if (sections.length < 2) sections = skel;
    return { sections: sections.slice(0, 6), angle: clip(asText(o.angle), 240), summary: clip(asText(o.summary), 240) };
  }

  function parseOutline(text, formatKey) {
    const obj = parseJsonLoose(text);
    if (!obj) return normalizeOutline({}, formatKey);
    return normalizeOutline(obj, formatKey);
  }

  /** 섹션 본문 응답 — 문자열·JSON 모두 받는다. */
  function normalizeFill(raw) {
    if (typeof raw === "string") return { text: raw.trim(), notes: [] };
    const o = raw && typeof raw === "object" ? raw : {};
    return { text: String(o.text || o.draft || o.body || "").trim(), notes: uniq(textList(o.notes)).slice(0, 3) };
  }

  function parseFill(text) {
    const raw = String(text || "").trim();
    const obj = parseJsonLoose(raw);
    const out = normalizeFill(obj || raw);
    if (!out.text) throw new Error("섹션 본문이 비어 있습니다.");
    return out;
  }

  function normalizeDirective(raw, fallback) {
    if (typeof raw === "string" && raw.trim()) return { text: raw.trim(), notes: "" };
    const o = raw && typeof raw === "object" ? raw : {};
    return { text: String(o.text || o.paragraph || fallback || "").trim(), notes: clip(asText(o.notes), 160) };
  }

  function parseDirective(text, fallback) {
    const raw = String(text || "").trim();
    const obj = parseJsonLoose(raw);
    const out = normalizeDirective(obj || raw, fallback);
    if (!out.text) throw new Error("고친 문단이 비어 있습니다.");
    return out;
  }

  /** 원고 전체 지시의 응답 — id(또는 순서)로 섹션을 잇고, 빠진 섹션은 손대지 않은 것으로 본다. */
  function normalizeArticle(raw, sections) {
    const secs = (sections || []).filter(function (s) { return String(s.text || "").trim(); });
    const o = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const list = Array.isArray(o.sections) ? o.sections : (Array.isArray(raw) ? raw : []);
    const byId = {};
    secs.forEach(function (s) { byId[String(s.id)] = s; });
    const out = [];
    const seen = {};
    list.forEach(function (item) {
      const it = item && typeof item === "object" ? item : { text: item };
      let sec = it.id ? byId[String(it.id)] : null;
      if (it.id && !sec) return;            /* 모르는 id 는 짐작하지 않고 건너뛴다. */
      if (!sec) {
        /* id 가 아예 없을 때만, 아직 쓰지 않은 첫 섹션에 잇는다. */
        for (let i = 0; i < secs.length; i++) {
          if (!seen[String(secs[i].id)]) { sec = secs[i]; break; }
        }
      }
      if (!sec || seen[String(sec.id)]) return;
      const text = String(it.text || it.body || "").trim();
      if (!text) return;
      seen[String(sec.id)] = true;
      out.push({ id: sec.id, heading: sec.heading, text: text });
    });
    return { sections: out, notes: clip(asText(o.notes != null ? o.notes : o.note), 200) };
  }

  function parseArticle(text, sections) {
    const raw = String(text || "").trim();
    const secs = (sections || []).filter(function (s) { return String(s.text || "").trim(); });
    const obj = parseJsonLoose(raw);
    if (!obj && secs.length === 1) {
      /* JSON 이 아니면 한 섹션짜리 원고의 본문으로 그대로 받는다. */
      const only = stripFences(raw).trim();
      return { sections: only ? [{ id: secs[0].id, heading: secs[0].heading, text: only }] : [], notes: "" };
    }
    const out = normalizeArticle(obj, secs);
    if (!out.sections.length) throw new Error("고친 원고를 읽지 못했습니다. 지시를 조금 바꿔 다시 보내 주세요.");
    return out;
  }

  function parseTitles(text, fallback) {
    const obj = parseJsonLoose(text);
    const o = obj && typeof obj === "object" ? obj : {};
    const titles = uniq((Array.isArray(o.titles) ? o.titles : []).map(function (t) { return clip(asText(t), 90); }).filter(Boolean)).slice(0, 3);
    return { titles: titles.length ? titles : (fallback || []), angle: clip(asText(o.angle), 240) };
  }

  /* ══════════════ 11. v3.0 데모 ══════════════ */

  const DEMO_MEMOS = [
    "이번 주 리뷰 기록: LGTM만 세 번 누르고 나온 날이 이틀",
    "커밋 6건 중 4건은 도구가 만든 코드였다",
    "3년 전 배운 리뷰 습관이 이번 주에 끊겼다"
  ];

  const demoV3 = {
    memos: function () { return DEMO_MEMOS.slice(); },

    research: function (request) {
      const q = String(request || "").trim() || "리뷰 문화";
      return demoNewsItems(q).slice(0, 3).map(function (it) {
        return Object.assign({}, it, { source: String(it.source || "웹") + " (데모)" });
      });
    },

    aiMaterials: function (input) {
      const i = input || {};
      const k = topicPhrase(i.topic) || "이 주제";
      const want = String(i.request || "");
      const cards = [
        { type: "반론", title: "도구가 빨라진 게 왜 문제인가", snippet: "반대편은 말한다. 리뷰가 짧아진 건 코드가 좋아졌기 때문이지, 배움이 사라져서가 아니라고." },
        { type: "사례", title: "1904년 볼티모어 대화재 — 소방 호스가 안 맞았다", snippet: "1904년 2월 볼티모어 대화재 때 필라델피아·워싱턴에서 달려온 소방차는 볼티모어식 소방전 규격과 나사산이 달라 물을 대지 못했다. 장비를 나란히 세워 두고도 연결이 안 되면 힘은 0이라는 현장 실패담." },
        { type: "비유", title: "자동 변속기와 운전 감각", snippet: k + "은(는) 자동 변속기와 닮았다. 편해질수록 언덕길에서 기어를 고르는 감각은 흐려진다." },
        { type: "확인할 숫자", title: "리뷰 코멘트 수의 변화", snippet: "확인 필요: 도구 도입 전후로 PR당 리뷰 코멘트 수가 얼마나 줄었는지 팀 기록에서 찾아 넣는다." }
      ];
      const first = cards.filter(function (c) { return want && want.indexOf(c.type) >= 0; });
      const ordered = first.concat(cards.filter(function (c) { return first.indexOf(c) < 0; })).slice(0, 3);
      return JSON.stringify({ items: ordered.map(function (c) { return { type: c.type + " (데모)", title: c.title, snippet: c.snippet, based_on: "" }; }) });
    },

    materials: function (topic) {
      const news = demoNewsItems(topic).map(function (n, i) {
        return {
          id: "n" + (i + 1),
          kind: /Hacker/i.test(n.source) ? "hn" : "news",
          source: n.source, title: n.title, snippet: n.snippet, url: n.url, date: n.date, checked: false
        };
      });
      const memos = DEMO_MEMOS.map(function (t, i) {
        return { id: "v" + (i + 1), kind: "memo", source: "내 메모", title: t, snippet: "", url: "", date: "", checked: false };
      });
      return news.concat(memos);
    },

    outline: function (formatKey, topic, plan) {
      const secs = outlineFor(formatKey);
      const thesis = (plan && (plan.selectedThesis || (plan.theses || [])[0]) || {}).thesis || "";
      const k = topicPhrase(topic);
      return {
        sections: secs,
        angle: thesis || (k ? k + "에서 남는 건 도구가 아니라 내가 고른 것" : "도구가 빨라질수록, 남는 건 내가 고른 것"),
        summary: "포맷에 맞춰 뼈대를 세웠습니다. 목차를 확정하면 본문을 채웁니다."
      };
    },

    section: function (input) {
      const i = input || {};
      const plan = i.plan || {};
      const sec = i.section || {};
      const heading = String(sec.heading || "");
      const idx = Number(i.index || 0);
      const total = Number(i.total || 3);
      const k = topicPhrase(i.topic || plan.topic);
      const thesis = (plan.selectedThesis || (plan.theses || [])[0] || {}).thesis ||
        (k ? k + "에서 남는 건 도구의 성능이 아니라 내가 고른 목록이다" : "남는 건 도구의 성능이 아니라 내가 고른 목록이다");
      const answers = [];
      (plan.questions || []).forEach(function (q) {
        (q.choices || []).forEach(function (c) { if (c && c.checked) answers.push(c.text); });
        if (String(q.answer || "").trim()) answers.push(String(q.answer).trim());
      });
      const mats = checkedMaterials(i.materials);
      const ctxNews = (i.vault && i.vault.news && i.vault.news.items) || [];
      const fact = mats[0] || ctxNews[0];
      const factLine = fact
        ? (fact.source || "자료") + (fact.date ? "(" + fact.date + ")" : "") +
          "는 “" + clip(String(fact.title || "").replace(/^[^—]*—\s*/, ""), 90) + "”라고 전했다."
        : "";
      const a0 = answers[0] || "[___1] 그때 내가 실제로 한 선택";
      const a1 = answers[1] || "[___2] 그 장면에서 남은 숫자나 이름";
      const where = k ? k + "에서" : "이번 작업에서";
      const role = /훅|도입|1편/.test(heading) ? "hook"
        : /문제|2편/.test(heading) ? "problem"
        : /근거|3편/.test(heading) ? "ground"
        : /반론|4편/.test(heading) ? "counter"
        : /마무리|결론|5편/.test(heading) ? "end"
        : (idx === 0 ? "hook" : (idx === total - 1 ? "end" : "ground"));
      let paras;

      if (role === "hook") {
        paras = [thesis];
        if (answers[0]) paras.push(a0 + " 그날 이후로 이 장면을 계속 다시 본다.");
        else { paras.push(a0); paras.push("그날 이후로 이 장면을 계속 다시 본다."); }
        paras.push("도구는 분명 빨라졌다. 초안 한 편이 커피 한 잔보다 빨리 나오고, 문장은 매끄럽다. 그런데 다 쓰고 나면 손에 남는 게 없다는 말이 자꾸 나온다.");
        paras.push("이 글은 " + where + " 무엇이 남고 무엇이 사라졌는지, 내 기록으로 확인하는 글이다.");
      } else if (role === "problem") {
        paras = [
          "문제는 속도가 아니다. " + where + " 결과물의 양은 늘었는데, 다시 읽고 싶은 문장은 줄었다.",
          a1,
          "같은 도구를 쓰는데도 어떤 사람의 글은 남고 어떤 글은 사라진다. 차이는 도구의 성능이 아니라 무엇을 고르고 무엇을 버렸는가에서 갈린다.",
          "그래서 지금 필요한 건 더 좋은 프롬프트가 아니라, 내가 고른 것의 목록이다."
        ];
      } else if (role === "ground") {
        paras = [
          factLine
            ? factLine + " 숫자는 인용이지만, 판단은 그 뒤에 붙는다."
            : "확인된 자료는 아직 붙이지 않았다. 대신 내 기록부터 꺼낸다.",
          a1,
          "자료에 적힌 대로 커밋 여섯 건 중 네 건은 도구가 만든 코드였고, 리뷰에서 남긴 문장은 세 줄이었다. 그 세 줄이 다음 작업의 방향을 바꿨다.",
          "숫자는 크지 않다. 다만 방향은 분명하다. 도구가 만든 것과 내가 고른 것은 같은 폴더에 있어도 같은 무게가 아니다."
        ];
      } else if (role === "counter") {
        paras = ["가장 센 반대부터 꺼낸다. 도구가 없었으면 이 장면 자체가 없었다.", "맞는 말이다."];
        if (answers[0]) paras.push(a0 + " 이 문장도 도구가 다듬었다면, 내 것이라고 부를 수 있는 부분은 줄어든다.");
        else { paras.push(a0); paras.push("이 문장도 도구가 다듬었다면, 내 것이라고 부를 수 있는 부분은 줄어든다."); }
        paras.push("그래도 " + clip(thesis, 60).replace(/[.?!…]?$/, "") + " — 반론을 지우지 않고 끝까지 들고 가야 글이 얇아지지 않는다.");
        paras.push("반론을 이기는 방식은 숫자가 아니라 장면이다. 다음 섹션에서 그 장면을 붙인다.");
      } else if (role === "end") {
        paras = ["그래서 " + where + " 남는 건 도구의 성능이 아니라 내가 고른 목록이다."];
        if (answers[1]) paras.push("다음 글에서는 " + a1 + " 이 장면부터 다시 꺼내 보려 한다. 결론은 마지막 문장이 아니라 다음 선택에서 난다.");
        else { paras.push("다음 글에서는 " + a1 + " 이 장면부터 다시 꺼내 보려 한다."); paras.push("결론은 마지막 문장이 아니라 다음 선택에서 난다."); }
        paras.push("도구는 계속 빨라질 것이다. 그 속도에 맞춰 내가 버릴 것을 먼저 고르면, 글은 조금 덜 비슷해질 것이다.");
      } else {
        paras = [
          clip(thesis, 80) + " 이 섹션에서는 " + clip(String(sec.brief || "그 이유를 장면으로"), 80) + ".",
          a0,
          factLine || "자료는 서랍에서 골라 넣을 수 있다. 지금은 내 기록만으로 문단을 세운다."
        ];
      }
      const extra = {
        hook: [
          "그날 밤 두 시까지 로그를 넘겼다. 남은 건 커밋 목록과, 내가 지운 문장 세 줄이었다. 지운 이유를 적어 둔 사람은 없었다.",
          "이 장면을 꺼내는 이유는 거창하지 않다. 도구를 쓰는 사람이라면 한 번쯤 겪었을 장면이고, 겪은 뒤에도 별일 아니라고 넘기기 쉬운 장면이기 때문이다."
        ],
        problem: [
          "도구를 바꾸면 결과가 바뀔 것 같지만, 실제로 바뀌는 건 속도다. 무엇을 쓸지 고르는 일은 여전히 사람 몫으로 남는다.",
          "문제를 이렇게 정의하면 답도 달라진다. 더 좋은 모델을 찾는 대신, 내가 버린 문장과 남긴 문장을 세는 일부터 시작할 수 있다."
        ],
        ground: [
          "같은 주에 쓴 글 세 편을 나란히 놓고 읽어 봤다. 도구가 만든 문장은 매끄러웠고, 내가 고른 문장은 거칠었다. 다시 읽고 싶은 쪽은 거친 쪽이었다.",
          "거친 문장에는 장면이 붙어 있었다. 매끄러운 문장에는 요약만 남아 있었다. 그 차이가 이 글의 근거다."
        ],
        counter: [
          "도구를 끄고 하루를 써 봤다. 초안은 늦게 나왔지만, 무엇을 쓰지 않을지 결정하는 속도는 오히려 빨랐다. 반론은 실제로 해 봐야 힘이 생긴다.",
          "이 반론을 인정하면 내 주장은 약해지는 게 아니라 좁아진다. 도구를 쓰지 말자가 아니라, 도구가 만든 것부터 지우고 시작하자가 남는다."
        ],
        end: [
          "다음 주에는 같은 주제로 한 편 더 쓴다. 이번에는 도구가 만든 문장을 먼저 지우고, 남은 문장으로 시작할 생각이다.",
          "그 한 편이 어떻게 달라지는지 다음 글에서 다시 세어 보겠다. 이 글의 결론은 그때 다시 쓰인다."
        ]
      }[role] || [];
      const merged = paras.slice(0, paras.length - 1).concat(extra, paras.slice(paras.length - 1));
      return { text: merged.filter(Boolean).join("\n\n"), notes: ["사용자 답변은 그대로 옮겼습니다."] };
    },

    directive: function (input) {
      const i = input || {};
      const text = String(i.paragraph || "").trim();
      const d = String(i.directive || "").trim();
      if (!text) return { text: d, notes: "빈 문단에 지시를 그대로 넣었다" };
      const mats = checkedMaterials(i.materials);
      if (/날카/.test(d)) {
        return { text: text.replace(/[.?!…]?$/, "") + ". 그런데 그 대가를 누가 치렀는지는 아무도 묻지 않는다.", notes: "주장을 한 단계 조였다" };
      }
      if (/줄이|짧/.test(d)) {
        const sents = splitSentences(text);
        const keep = sents.length > 1 ? [sents[0]] : [];
        let out = keep.join(" ");
        if (!out || countChars(out) >= countChars(text)) {
          out = clip(text, Math.max(12, Math.floor(countChars(text) * 0.55))).replace(/[.?!…]?$/, "") + ".";
        }
        return { text: out, notes: "군더더기를 덜어냈다" };
      }
      if (/근거|자료|인용/.test(d)) {
        const m = mats[0] || (i.materials || [])[0];
        const line = m ? weaveSentence(m, i.sectionHeading) : "출처가 붙지 않은 주장은 남의 글에도 그대로 붙는다.";
        return { text: (text + " " + line).replace(/\s{2,}/g, " ").trim(), notes: "자료 한 줄을 문장으로 녹였다" };
      }
      if (/반론|반대/.test(d)) {
        return { text: text + " 물론 반대도 가능하다. 도구가 없었으면 이 장면 자체가 없었다는 지적은 마지막까지 남겨 둔다.", notes: "반론을 한 문장 덧붙였다" };
      }
      return { text: (text + " " + d).replace(/\s{2,}/g, " ").trim(), notes: "지시를 문단 뒤에 붙였다" };
    },

    /* issue #6 — 원고 전체 지시(데모). 빈칸을 채우고, 줄이기는 섹션 지시와 같은 규칙을 따른다. */
    articleDirective: function (input) {
      const i = input || {};
      const d = String(i.directive || "").trim();
      const secs = (i.sections || []).filter(function (s) { return String(s.text || "").trim(); });
      const fillers = [
        "3년 전 처음 리뷰를 배우던 밤, 선배가 남긴 코멘트를 아직도 기억한다.",
        "그날 밤 두 시까지 남아 남의 코드를 한 줄씩 읽었다.",
        "리뷰 창을 닫고 나서도 그 문장이 오래 남았다."
      ];
      let k = 0;
      const blankN = secs.reduce(function (n, s) { return n + blanksOf(s.text).length; }, 0);
      const fill = function (text) {
        return String(text || "").replace(/\[\s*_+\s*\d*\s*\]/g, function () {
          const line = fillers[k % fillers.length];
          k += 1;
          return line;
        }).replace(/([.!?])\1+/g, "$1").trim();
      };
      if (/빈칸|채워|채우/.test(d) || (blankN && !/줄이|줄여|짧|퇴고/.test(d))) {
        const out = secs.map(function (s) { return { id: s.id, text: fill(s.text) }; });
        const filled = out.filter(function (x, idx) { return x.text !== String(secs[idx].text); }).length;
        return {
          sections: out,
          notes: blankN ? (blankN + "개 빈칸이 있는 " + filled + "개 섹션을 채웠다(데모)") : "채울 빈칸이 없었다(데모)"
        };
      }
      if (/줄이|줄여|짧|퇴고/.test(d)) {
        const t = trimSections(secs);
        return {
          sections: t.sections.map(function (s) { return { id: s.id, text: s.text }; }),
          notes: "원고 전체를 조금 덜어냈다(데모)"
        };
      }
      const last = secs.length - 1;
      return {
        sections: secs.map(function (s, idx) {
          if (idx !== last) return { id: s.id, text: String(s.text).trim() };
          return { id: s.id, text: (String(s.text).trim() + " " + d).replace(/\s{2,}/g, " ").trim() };
        }),
        notes: "지시를 마지막 문단 뒤에 붙였다(데모)"
      };
    },

    titles: function (topic, text, thesis) {
      const k = topicPhrase(topic || (thesis || {}).thesis);
      const first = splitSentences(text || "")[0] || "";
      const out = [
        thesis && thesis.thesis ? clip(thesis.thesis, 40) : (clip(first, 40) || "도구가 빨라질수록 글은 비슷해진다"),
        (k ? k + "에서 남은 한 문장" : "남은 건 내가 고른 목록이다"),
        "AI가 다 써 준 시대, 내 글은 어디에 남는가"
      ];
      return { titles: uniq(out).slice(0, 3), angle: thesis && thesis.why ? clip(thesis.why, 120) : "도구보다 선택이 남는다는 각도" };
    },

    trim: function (sections) {
      return trimSections(sections);
    }
  };

  Object.assign(demo, demoV3);

  return {
    VERSION: VERSION,
    VERSION_CODE: VERSION_CODE,
    FLOW: FLOW,
    STORE_VERSION: STORE_VERSION,
    LS_KEY: LS_KEY,
    isInApp: isInApp,
    MODELS: MODELS,
    DEFAULT_MODEL: DEFAULT_MODEL,
    LITE_MODEL: LITE_MODEL,
    FALLBACK_MODELS: FALLBACK_MODELS,
    modelFallbacks: modelFallbacks,
    MODEL_MIGRATIONS: MODEL_MIGRATIONS,
    migrateModel: migrateModel,
    QUICK_CHIPS: QUICK_CHIPS,
    CONCISE_RULES: CONCISE_RULES,
    SOUL_DEFAULT: SOUL_DEFAULT,
    SOUL_COLUMNIST: SOUL_COLUMNIST,
    ENDING_RULE: ENDING_RULE,
    BACKGROUND_RULE: BACKGROUND_RULE,
    SOUL_RULES: SOUL_RULES,
    BANNED_PHRASES: BANNED_PHRASES,
    withRules: withRules,
    soulBlock: soulBlock,
    containsBanned: containsBanned,
    clip: clip,
    asText: asText,
    textList: textList,
    uniq: uniq,
    stripFences: stripFences,
    parseJsonLoose: parseJsonLoose,
    normWs: normWs,
    countChars: countChars,
    countCharsNoSpace: countCharsNoSpace,
    countWords: countWords,
    countSentences: countSentences,
    fmtNum: fmtNum,
    splitSentences: splitSentences,
    paragraphsOf: paragraphsOf,
    blanksOf: blanksOf,
    findSentence: findSentence,
    applyAlternative: applyAlternative,
    reconcileAlternatives: reconcileAlternatives,
    computeStats: computeStats,
    emptyVault: emptyVault,
    normalizeVault: normalizeVault,
    profileBlock: profileBlock,
    contextBlock: contextBlock,
    evidenceChips: evidenceChips,
    SYSTEM_PLAN: SYSTEM_PLAN,
    SYSTEM_DRAFT: SYSTEM_DRAFT,
    SYSTEM_EDITOR: SYSTEM_EDITOR,
    SYSTEM_STYLE: SYSTEM_STYLE,
    buildPlanPrompt: buildPlanPrompt,
    buildDraftPrompt: buildDraftPrompt,
    buildEditorPrompt: buildEditorPrompt,
    buildStylePrompt: buildStylePrompt,
    normalizePlan: normalizePlan,
    parsePlan: parsePlan,
    normalizeDraft: normalizeDraft,
    parseDraft: parseDraft,
    normalizeXrayTag: normalizeXrayTag,
    normalizeEditor: normalizeEditor,
    parseEditor: parseEditor,
    normalizeStyle: normalizeStyle,
    parseStyle: parseStyle,
    newSession: newSession,
    mergeSession: mergeSession,
    fromLegacy: fromLegacy,
    normalizeMessage: normalizeMessage,
    defaultSettings: defaultSettings,
    normalizeSettings: normalizeSettings,
    resolveModel: resolveModel,
    isDemo: isDemo,
    shortId: shortId,
    newCardMessage: newCardMessage,
    latestOf: latestOf,
    articleOf: articleOf,
    deriveTitle: deriveTitle,
    compactSession: compactSession,
    buildIssueBody: buildIssueBody,
    parseIssueBody: parseIssueBody,
    buildIssuePayload: buildIssuePayload,
    compileMarkdown: compileMarkdown,
    buildStyleIssueBody: buildStyleIssueBody,
    parseStyleIssueBody: parseStyleIssueBody,
    b64encode: b64encode,
    b64decode: b64decode,
    demo: demo,
    demoGitItems: demoGitItems,
    demoNewsItems: demoNewsItems,
    topicPhrase: topicPhrase,
    /* v3.0 */
    FORMATS: FORMATS,
    MODES: MODES,
    DIRECTIVE_CHIPS: DIRECTIVE_CHIPS,
    formatOf: formatOf,
    outlineFor: outlineFor,
    clampRatio: clampRatio,
    focusRatio: focusRatio,
    outlineOpenByDefault: outlineOpenByDefault,
    normalizeSections: normalizeSections,
    resequenceSections: resequenceSections,
    moveSection: moveSection,
    addSection: addSection,
    removeSection: removeSection,
    filledSections: filledSections,
    outlineBlock: outlineBlock,
    normalizeMaterials: normalizeMaterials,
    materialsFrom: materialsFrom,
    MAX_MATERIALS: MAX_MATERIALS,
    MAX_LIBRARY: MAX_LIBRARY,
    parseTags: parseTags,
    needsCheck: needsCheck,
    addMaterials: addMaterials,
    normalizeLibrary: normalizeLibrary,
    saveToLibrary: saveToLibrary,
    removeFromLibrary: removeFromLibrary,
    /* v3.4.1 */
    libraryMaterialsFrom: libraryMaterialsFrom,
    setAllMaterialsChecked: setAllMaterialsChecked,
    removeMaterialsByIds: removeMaterialsByIds,
    removeManyFromLibrary: removeManyFromLibrary,
    addLibraryMaterial: addLibraryMaterial,
    addStylePrinciple: addStylePrinciple,
    updateStylePrinciple: updateStylePrinciple,
    updateMaterial: updateMaterial,
    materialTags: materialTags,
    filterByTag: filterByTag,
    SYSTEM_RESEARCH: SYSTEM_RESEARCH,
    SYSTEM_RESEARCH_PICK: SYSTEM_RESEARCH_PICK,
    buildResearchPrompt: buildResearchPrompt,
    buildResearchPickPrompt: buildResearchPickPrompt,
    searchResultsToMaterials: searchResultsToMaterials,
    parseResearchPick: parseResearchPick,
    parseGrounded: parseGrounded,
    AI_MATERIAL_TYPES: AI_MATERIAL_TYPES,
    SYSTEM_MATERIALS: SYSTEM_MATERIALS,
    buildMaterialsPrompt: buildMaterialsPrompt,
    parseAiMaterials: parseAiMaterials,
    mergeAiMaterials: mergeAiMaterials,
    checkedMaterials: checkedMaterials,
    materialKindLabel: materialKindLabel,
    weaveSentence: weaveSentence,
    citationBlock: citationBlock,
    normalizeDiffs: normalizeDiffs,
    makeDiff: makeDiff,
    findDiff: findDiff,
    diffStats: diffStats,
    changedParagraphs: changedParagraphs,
    paraAt: paraAt,
    withParagraph: withParagraph,
    appendToParagraph: appendToParagraph,
    insertAfterParagraph: insertAfterParagraph,
    trimSectionText: trimSectionText,
    trimSections: trimSections,
    nextActions: nextActions,
    SYSTEM_OUTLINE: SYSTEM_OUTLINE,
    SYSTEM_SECTION: SYSTEM_SECTION,
    SYSTEM_DIRECTIVE: SYSTEM_DIRECTIVE,
    SYSTEM_TITLE: SYSTEM_TITLE,
    SYSTEM_TRIM: SYSTEM_TRIM,
    buildOutlinePrompt: buildOutlinePrompt,
    buildSectionPrompt: buildSectionPrompt,
    buildDirectivePrompt: buildDirectivePrompt,
    buildTitlePrompt: buildTitlePrompt,
    buildTrimPrompt: buildTrimPrompt,
    normalizeOutline: normalizeOutline,
    parseOutline: parseOutline,
    normalizeFill: normalizeFill,
    parseFill: parseFill,
    normalizeDirective: normalizeDirective,
    parseDirective: parseDirective,
    /* issue #6 — 원고 전체 지시 */
    SYSTEM_ARTICLE: SYSTEM_ARTICLE,
    buildArticlePrompt: buildArticlePrompt,
    normalizeArticle: normalizeArticle,
    parseArticle: parseArticle,
    parseTitles: parseTitles,
    articleText: articleText,
    compileManuscript: compileManuscript,
    migrateSession: migrateSession
  };
});
