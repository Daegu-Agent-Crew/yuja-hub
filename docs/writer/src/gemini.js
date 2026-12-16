/*──────────────────────────────────────────────────────────────
  gemini.js — Gemini API 클라이언트 (브라우저 fetch)
──────────────────────────────────────────────────────────────*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Gemini = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BASE = "https://generativelanguage.googleapis.com/v1beta";
  const TIMEOUT_MS = 120000;
  const DEFAULT_MODEL = "gemini-4-hydrogen";

  function err(message, extra) {
    const e = new Error(message);
    if (extra) Object.assign(e, extra);
    return e;
  }

  function explain(status, bodyText) {
    let detail = "";
    try {
      const j = JSON.parse(bodyText);
      detail = (j.error && (j.error.message || j.error.status)) || "";
    } catch (e) { detail = String(bodyText || "").slice(0, 180); }

    if (status === 400 && /API key not valid/i.test(detail)) return "API 키가 유효하지 않습니다. 설정에서 다시 확인하세요.";
    if (status === 400) return "요청이 거부되었습니다: " + (detail || "형식을 확인하세요");
    if (status === 401 || status === 403) return "키 권한 문제입니다(HTTP " + status + "). " + detail;
    if (status === 404) return "모델을 찾을 수 없습니다. 설정의 모델 이름을 확인하세요. " + detail;
    if (status === 429) return "무료 한도/할당량을 초과했습니다. 잠시 뒤 다시 시도하세요. " + detail;
    if (status >= 500) return "Gemini 서버 오류(HTTP " + status + "). 잠시 뒤 다시 시도하세요.";
    return "Gemini 오류(HTTP " + status + "). " + detail;
  }

  async function request(url, options) {
    const ctrl = new AbortController();
    const t = setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);
    let res;
    try {
      res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
    } catch (e) {
      clearTimeout(t);
      if (e && e.name === "AbortError") throw err("응답이 너무 늦습니다(120초). 네트워크를 확인하고 다시 시도하세요.", { code: "timeout" });
      throw err("네트워크 오류로 Gemini에 연결하지 못했습니다. 인터넷 연결을 확인하세요.", { code: "network" });
    }
    clearTimeout(t);
    const text = await res.text();
    if (!res.ok) throw err(explain(res.status, text), { status: res.status });
    try {
      return JSON.parse(text);
    } catch (e) {
      throw err("Gemini 응답을 해석하지 못했습니다.");
    }
  }

  function textOf(data) {
    const cand = data && data.candidates && data.candidates[0];
    if (!cand) {
      if (data && data.promptFeedback && data.promptFeedback.blockReason) {
        throw err("안전 정책으로 응답이 차단되었습니다(" + data.promptFeedback.blockReason + "). 표현을 조금 바꿔 보세요.");
      }
      throw err("Gemini가 빈 응답을 돌려줬습니다. 다시 시도해 주세요.");
    }
    const parts = (cand.content && cand.content.parts) || [];
    const joined = parts.map(function (p) { return p.text || ""; }).join("").trim();
    if (!joined) {
      if (cand.finishReason && cand.finishReason !== "STOP") {
        throw err("응답이 중간에 끊겼습니다(" + cand.finishReason + "). 다시 시도해 주세요.");
      }
      throw err("Gemini가 빈 응답을 돌려줬습니다. 다시 시도해 주세요.");
    }
    return joined;
  }

  /* Gemini 4 계열은 생각(thinking) 토큰이 maxOutputTokens 안에 들어가고 기본 생각 수준이 high 라 느리다.
     글쓰기 보조는 빠른 응답이 중요하므로 low 로 두고, 출력 상한을 넉넉히 잡는다.
     temperature·topP 는 Gemini 4 가 무시하므로(범위 안 값) 보내도 해가 없다. */
  function isGemini4(model) { return /^gemini-4-/i.test(String(model || "")); }

  function buildBody(o, model) {
    const body = {
      contents: [{ role: "user", parts: [{ text: o.user || "" }] }],
      generationConfig: {
        temperature: typeof o.temperature === "number" ? o.temperature : 0.85,
        topP: 0.95,
        maxOutputTokens: o.maxTokens || 4096
      }
    };
    if (isGemini4(model)) {
      body.generationConfig.maxOutputTokens = Math.max(body.generationConfig.maxOutputTokens, 16384);
      body.generationConfig.thinkingConfig = { thinkingLevel: o.thinkingLevel || "low" };
    }
    if (o.system) body.systemInstruction = { parts: [{ text: o.system }] };
    /* Google 검색 그라운딩 등 도구. 도구를 쓸 때는 JSON 응답 형식을 요구하지 않는다. */
    if (Array.isArray(o.tools) && o.tools.length) body.tools = o.tools;
    if (o.json !== false) body.generationConfig.responseMimeType = "application/json";
    return body;
  }

  /* 모델 쪽 사정(없는 모델·한도·권한·요청 형식·서버 혼잡)이면 다음 모델로 넘어간다. 키가 틀린 건 넘어가도 소용없다.
     5xx(503 등)는 그 모델이 지금 혼잡하다는 뜻이고, 응답 지연(120초 초과)도 다른 모델로 피해 볼 만하다. */
  function shouldFallback(e) {
    if (!e) return false;
    if (e.code === "timeout") return true;
    const st = e.status;
    if (!st) return false;
    if (st === 400 && /API 키가 유효하지/.test(String(e.message || ""))) return false;
    return st === 400 || st === 403 || st === 404 || st === 429 || st >= 500;
  }

  /** 앱의 💬 피드백이 Gemini 오류(503 등)를 모아 이슈에 접어 넣는다. 웹·Node 에서는 조용히 넘어간다. */
  function noteError(e, model) {
    try {
      const F = (typeof window !== "undefined" && window.Feedback) || null;
      if (F && F.recordError) {
        F.recordError("gemini", (e && e.message) || "Gemini 오류", { status: e && e.status, model: model || "" });
      }
    } catch (_) {}
  }

  /** 실제 모델 호출. system/user 는 문자열, json=true 면 JSON MIME 요청.
      fallbacks: 고른 모델이 막히면 차례로 다시 부를 모델 목록(한 번씩). */
  async function generate(opts) {
    const o = opts || {};
    if (!o.apiKey) throw err("Gemini API 키가 없습니다. 설정(⚙️)에서 키를 넣어 주세요.", { code: "no_key" });
    const first = o.model || DEFAULT_MODEL;
    const chain = [first].concat((o.fallbacks || []).filter(function (m) { return m && m !== first; }));
    let firstErr = null;
    for (let i = 0; i < chain.length; i++) {
      const model = chain[i];
      try {
        const data = await request(BASE + "/models/" + encodeURIComponent(model) + ":generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": o.apiKey },
          body: JSON.stringify(buildBody(o, model))
        });
        return { text: textOf(data), raw: data, model: model, requested: first, fellBack: model !== first, firstError: firstErr ? firstErr.message : "" };
      } catch (e) {
        if (!firstErr) firstErr = e;
        if (i === chain.length - 1 || !shouldFallback(e)) {
          if (e !== firstErr && firstErr) {
            noteError(firstErr, model);
            throw err(firstErr.message + " (대체 모델 " + chain.slice(1, i + 1).join(", ") + "도 실패: " + (e.message || "") + ")", { status: firstErr.status });
          }
          noteError(e, model);
          throw e;
        }
      }
    }
    throw firstErr || err("Gemini 호출에 실패했습니다.");
  }

  /**
   * 설정의 연결 테스트.
   * GET /models/{model} 만으로는 끝난 모델도 200 이 나온다(2026-12 실측).
   * 그래서 실제 generateContent 를 아주 작게 한 번 호출해 404/429 를 여기서 잡는다.
   */
  async function testConnection(opts) {
    const o = opts || {};
    if (!o.apiKey) throw err("API 키를 먼저 입력하세요.", { code: "no_key" });
    const model = o.model || DEFAULT_MODEL;
    const data = await request(BASE + "/models/" + encodeURIComponent(model), {
      method: "GET",
      headers: { "x-goog-api-key": o.apiKey }
    });

    const ping = await request(BASE + "/models/" + encodeURIComponent(model) + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": o.apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: "ok" }] }],
        generationConfig: isGemini4(model)
          ? { maxOutputTokens: 64, thinkingConfig: { thinkingLevel: "low" } }
          : { temperature: 0, maxOutputTokens: 4 }
      })
    }).catch(function (e) {
      const status = e && e.status;
      if (status === 404) {
        throw err("모델 ‘" + model + "’은(는) 실제 호출이 막혀 있습니다(HTTP 404). 다른 모델을 고르세요. " + (e.message || ""), { status: 404, code: "model_unavailable" });
      }
      if (status === 429) {
        throw err("모델 ‘" + model + "’의 무료 한도를 초과했습니다(HTTP 429). 잠시 뒤 다시 시도하거나 다른 모델을 고르세요. " + (e.message || ""), { status: 429, code: "quota" });
      }
      throw e;
    });

    /* 200 이면 연결된 것이다. thinking 모델은 토큰 4개로 텍스트가 비어 있을 수 있다. */
    const pingText = (function () {
      try { return textOf(ping); } catch (e) { return ""; }
    })();

    return {
      model: (data && (data.name || model)).replace(/^models\//, ""),
      displayName: (data && data.displayName) || "",
      inputLimit: data && data.inputTokenLimit,
      generateOk: true,
      sample: String(pingText || "").slice(0, 20)
    };
  }

  /** 키에 열려 있는 모델 목록(문제 진단용) */
  async function listModels(opts) {
    const o = opts || {};
    if (!o.apiKey) throw err("API 키를 먼저 입력하세요.", { code: "no_key" });
    const data = await request(BASE + "/models?pageSize=50", { method: "GET", headers: { "x-goog-api-key": o.apiKey } });
    return ((data && data.models) || []).map(function (m) {
      return { name: String(m.name || "").replace(/^models\//, ""), displayName: m.displayName || "" };
    });
  }

  return { generate: generate, testConnection: testConnection, listModels: listModels, buildBody: buildBody, BASE: BASE, DEFAULT_MODEL: DEFAULT_MODEL };
});
