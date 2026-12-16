/*──────────────────────────────────────────────────────────────
  agent.js — v3.0 에이전트 루프 (도구 위임)

  1턴  gatherContext  → GitHub 최근 작업 + 최신 검색 + 문체 원칙 + 프로필 (병렬)
       makePlan       → 대립각 테제 3안 + 경험 질문 1~3개
       makeOutline    → 포맷에 맞는 목차(섹션 3~5) + 각도
  2턴  fillSection    → 섹션 하나 Zero-Rewrite 조립
       reviseParagraph→ 핀으로 묶인 문단 하나만 지시대로 수정
  3턴  trimArticle    → 섹션별 8~12% 덜어내기
       learn          → 채택/거절 기록 → 문체 원칙

  모든 함수는 deps 를 받는다(테스트에서 가짜 Gemini·GitHub·Research 주입).
  실패한 도구는 던지지 않고 error 로 남긴다 — 한 출처가 죽어도 글이 막히지 않는다.
──────────────────────────────────────────────────────────────*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./core.js"));
  else root.Agent = factory(root.WC);
})(typeof globalThis !== "undefined" ? globalThis : this, function (WC) {
  "use strict";

  if (!WC) throw new Error("core.js 가 먼저 로드되어야 합니다.");

  const GIT_TTL_MS = 10 * 60 * 1000;

  function iso() { return new Date().toISOString(); }

  function errMsg(e) {
    return String((e && e.message) || e || "알 수 없는 오류").slice(0, 200);
  }

  function styleList(vault, settings) {
    const fromVault = (vault && vault.style && vault.style.principles) || [];
    const fromSettings = (settings && settings.styleProfile) || [];
    return WC.uniq(fromVault.concat(fromSettings)).slice(0, 12);
  }

  /**
   * deps: {settings, vault, line, topic, github, research, native, reuseGit, demo}
   * → {demo, at, git:{items,error,...}, news:{items,error,...}, style:{principles}, profile}
   */
  async function gatherContext(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const vault = WC.normalizeVault(d.vault);
    const line = String(d.line || d.topic || "").trim();
    const demo = d.demo != null ? !!d.demo : WC.isDemo(settings);

    const ctx = {
      demo: demo,
      at: iso(),
      git: { at: null, login: "", repo: "", items: [], error: "" },
      news: { at: null, items: [], error: "" },
      style: { at: vault.style.at, principles: styleList(vault, settings) },
      profile: vault.profile || { role: "", projects: "", audience: "" }
    };

    if (demo) {
      const demoCtx = WC.demo.context(line);
      ctx.git = demoCtx.git;
      ctx.news = demoCtx.news;
      return ctx;
    }

    const jobs = [];

    const repoOk = settings.ghPat && d.github && d.github.recentWork;
    const cachedGit = vault.git && vault.git.items && vault.git.items.length &&
      vault.git.at && (Date.now() - new Date(vault.git.at).getTime() < GIT_TTL_MS);
    if (repoOk && d.reuseGit !== false && cachedGit) {
      ctx.git = {
        at: vault.git.at, login: vault.git.login, repo: vault.git.repo,
        items: vault.git.items, error: "", cached: true, connected: true
      };
    } else if (repoOk) {
      jobs.push(
        Promise.resolve()
          .then(function () {
            return d.github.recentWork({ token: settings.ghPat, repo: settings.repo });
          })
          .then(function (res) {
            ctx.git = {
              at: iso(),
              login: (res && res.login) || "",
              repo: (res && res.repo) || settings.repo,
              items: (res && res.items) || [],
              error: "",
              connected: true
            };
          })
          .catch(function (e) {
            ctx.git = { at: iso(), login: "", repo: settings.repo || "", items: [], error: errMsg(e), connected: true };
          })
      );
    } else {
      ctx.git.connected = false;
    }

    if (d.research && typeof d.research.collect === "function") {
      jobs.push(
        Promise.resolve()
          .then(function () {
            return d.research.collect({ raw: line, timeoutMs: d.timeoutMs || 4500, news: !!d.native });
          })
          .then(function (res) {
            const items = (res && res.items) || [];
            ctx.news = {
              at: (res && res.at) || iso(),
              items: items.map(function (it, i) {
                return {
                  id: it.id || "r" + (i + 1),
                  title: it.title || "",
                  snippet: it.snippet || "",
                  source: it.source || "웹",
                  date: it.date || "",
                  url: it.url || ""
                };
              }).filter(function (it) { return it.title; }),
              error: ""
            };
          })
          .catch(function (e) {
            ctx.news = { at: iso(), items: [], error: errMsg(e) };
          })
      );
    }

    if (jobs.length) await Promise.all(jobs);
    return ctx;
  }

  function systemWithSoul(settings, system) {
    return WC.soulBlock(settings) + "\n\n" + system;
  }

  async function askGemini(deps, opts) {
    const d = deps || {};
    const settings = d.settings || {};
    if (!d.gemini || typeof d.gemini.generate !== "function") {
      throw new Error("Gemini 클라이언트가 없습니다.");
    }
    const model = WC.resolveModel(settings);
    const res = await d.gemini.generate({
      apiKey: settings.geminiKey,
      model: model,
      fallbacks: WC.modelFallbacks(model),
      system: opts.system,
      user: opts.user,
      temperature: opts.temperature,
      json: true
    });
    return String((res && res.text) || "");
  }

  /** 1턴: 테제 3안 + 경험 질문. */
  async function makePlan(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const line = String(d.line || "").trim();
    const topic = String(d.topic || line).trim();
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;

    if (demo) {
      const plan = WC.normalizePlan(WC.demo.plan(topic, line), topic);
      plan.selected = "";
      return plan;
    }

    const text = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_PLAN),
      user: WC.buildPlanPrompt({ line: line, topic: topic, vault: ctx }),
      temperature: 0.9
    });
    const plan = WC.parsePlan(text, topic);
    if (plan.theses.length < 2) throw new Error("대립하는 테제를 2개 이상 만들지 못했습니다. 다시 시도해 주세요.");
    if (!plan.questions.length) throw new Error("경험 질문을 만들지 못했습니다. 한 줄을 조금 더 구체적으로 써 주세요.");
    plan.selected = "";
    return plan;
  }

  /** 2턴: Zero-Rewrite 초안 + 편집자 검수. */
  async function compose(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const plan = d.plan || {};
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;
    const topic = String(d.topic || plan.topic || "").trim();

    if (demo) {
      const draft = WC.normalizeDraft(WC.demo.draft({ plan: plan, topic: topic, vault: ctx }), topic);
      const editor = WC.normalizeEditor(WC.demo.editor(draft.text, { plan: plan }), draft.text);
      return { draft: draft, editor: editor };
    }

    const draftText = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_DRAFT),
      user: WC.buildDraftPrompt({ plan: plan, topic: topic, vault: ctx }),
      temperature: 0.45
    });
    const draft = WC.parseDraft(draftText, topic);

    let editor;
    try {
      const editorText = await askGemini(d, {
        system: systemWithSoul(settings, WC.SYSTEM_EDITOR),
        user: WC.buildEditorPrompt({ text: draft.text, vault: ctx }),
        temperature: 0.5
      });
      editor = WC.parseEditor(editorText, draft.text);
    } catch (e) {
      editor = {
        at: iso(), xray: [], alternatives: [], trimmed: null,
        detectNote: "",
        error: "편집자 검수를 건너뛰었습니다 — " + errMsg(e)
      };
    }
    return { draft: draft, editor: editor };
  }

  /** 3턴: 채택/거절 분석 → 문체 원칙. */
  async function learn(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const demo = d.demo != null ? !!d.demo : !String(settings.geminiKey || "").trim();
    if (demo) return WC.normalizeStyle(WC.demo.style({ draft: d.draft, plan: d.plan }));
    const text = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_STYLE),
      user: WC.buildStylePrompt({ draft: d.draft, plan: d.plan }),
      temperature: 0.6
    });
    return WC.parseStyle(text);
  }

  /** v3.0 — 목차(섹션 뼈대) 만들기. */
  async function makeOutline(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;
    const format = WC.formatOf(d.format);
    const topic = String(d.topic || "").trim();

    if (demo) {
      const out = WC.demo.outline(format.key, topic, d.plan);
      return Object.assign({}, out, { sections: WC.normalizeSections(out.sections) });
    }

    const text = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_OUTLINE),
      user: WC.buildOutlinePrompt({ topic: topic, format: format.key, plan: d.plan, vault: ctx }),
      temperature: 0.85
    });
    const out = WC.parseOutline(text, format.key);
    if (out.sections.length < 2) throw new Error("목차를 만들지 못했습니다. 한 줄을 조금 더 구체적으로 써 주세요.");
    return out;
  }

  /** v3.0 — 섹션 하나 쓰기. 실패해도 데모 문장으로 막지 않고 예외를 올린다(호출부가 안내). */
  async function fillSection(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;
    const sec = d.section || {};
    const sections = d.sections || [sec];
    const index = Number(d.index || 0);

    if (demo) {
      return WC.normalizeFill(WC.demo.section({
        section: sec, index: index, total: sections.length, plan: d.plan, topic: d.topic,
        materials: d.materials, vault: ctx
      }));
    }

    const text = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_SECTION),
      user: WC.buildSectionPrompt({
        topic: d.topic, format: d.format, section: sec, sections: sections,
        prevHeading: (sections[index - 1] || {}).heading, nextHeading: (sections[index + 1] || {}).heading,
        plan: d.plan, materials: d.materials, vault: ctx
      }),
      temperature: 0.55
    });
    return WC.parseFill(text);
  }

  /** v3.0 — 핀으로 묶인 문단만 고치기. */
  async function reviseParagraph(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;
    const paragraph = String(d.paragraph || "").trim();
    const directive = String(d.directive || "").trim();
    if (!paragraph) throw new Error("핀으로 묶인 문단이 없습니다.");

    if (demo) {
      return WC.normalizeDirective(WC.demo.directive({
        paragraph: paragraph, directive: directive, materials: d.materials,
        sectionHeading: d.sectionHeading
      }), paragraph);
    }

    const text = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_DIRECTIVE),
      user: WC.buildDirectivePrompt({
        paragraph: paragraph, directive: directive, materials: d.materials,
        sectionHeading: d.sectionHeading, neighbor: d.neighbor
      }),
      temperature: 0.6
    });
    return WC.parseDirective(text, paragraph);
  }

  /** v3.0 — 제목 후보 3개 + 각도. 실패해도 초안은 진행되므로 호출부가 흡수한다. */
  async function suggestTitles(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;
    const thesis = (d.plan && (d.plan.selectedThesis || (d.plan.theses || [])[0])) || null;

    if (demo) {
      return WC.demo.titles(d.topic, d.text || "", thesis);
    }

    const text = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_TITLE),
      user: WC.buildTitlePrompt({ topic: d.topic, format: d.format, sections: d.sections, text: d.text }),
      temperature: 0.8
    });
    return WC.parseTitles(text, []);
  }

  /**
   * issue #6 — 핀 없이 들어온 지시는 원고 전체에 적용한다.
   * 원문을 자르지 않고 모든 섹션 본문을 그대로 보낸다(900자 발췌 같은 축약 없음).
   */
  async function reviseArticle(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;
    const directive = String(d.directive || "").trim();
    const sections = (d.sections || []).filter(function (s) { return String(s.text || "").trim(); });
    if (!sections.length) throw new Error("고칠 원고 본문이 없습니다.");
    if (!directive) throw new Error("무엇을 고칠지 한 줄 적어 주세요.");

    if (demo) {
      return WC.normalizeArticle(WC.demo.articleDirective({
        sections: sections, directive: directive, materials: d.materials, title: d.title
      }), sections);
    }

    const text = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_ARTICLE),
      user: WC.buildArticlePrompt({
        title: d.title, sections: sections, directive: directive,
        materials: d.materials, vault: ctx
      }),
      temperature: 0.45
    });
    return WC.parseArticle(text, sections);
  }

  /** v3.0 — 섹션별 8~12% 덜어내기. */
  async function trimArticle(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;
    const sections = (d.sections || []).slice();

    if (demo) {
      const out = WC.demo.trim(sections);
      return { sections: out.sections, stats: out.stats };
    }

    const next = [];
    for (let i = 0; i < sections.length; i++) {
      const sec = sections[i];
      if (!String(sec.text || "").trim()) { next.push(Object.assign({}, sec)); continue; }
      try {
        const text = await askGemini(d, {
          system: systemWithSoul(settings, WC.SYSTEM_TRIM),
          user: WC.buildTrimPrompt({ heading: sec.heading, text: sec.text }),
          temperature: 0.3
        });
        const obj = WC.parseJsonLoose(text) || {};
        const trimmed = String((obj && obj.text) || "").trim();
        const before = WC.countChars(sec.text);
        const after = WC.countChars(trimmed);
        if (trimmed && after < before && after / Math.max(1, before) > 0.82) {
          next.push(Object.assign({}, sec, { text: trimmed, status: "revised", cuts: WC.textList(obj.cuts) }));
          continue;
        }
      } catch (e) { /* 이 섹션은 규칙 기반으로 */ }
      const fallback = WC.trimSectionText(sec.text);
      next.push(Object.assign({}, sec, { text: fallback.text, status: "revised", cuts: fallback.cuts }));
    }
    const beforeAll = sections.map(function (x) { return String(x.text || "").trim(); }).join("\n\n");
    const afterAll = next.map(function (x) { return String(x.text || "").trim(); }).join("\n\n");
    return { sections: next, stats: WC.computeStats(beforeAll, afterAll) };
  }

  /** v3.1 — 자료 서랍: 지금 쓰는 대목에 맞춘 자료 카드(반론·사례·비유·질문·확인할 숫자). 지어낸 사실은 만들지 않는다. */
  async function makeMaterials(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const ctx = d.ctx || { demo: true };
    const demo = d.demo != null ? !!d.demo : !!ctx.demo;
    const input = {
      topic: d.topic, angle: d.angle, section: d.section, paragraph: d.paragraph,
      materials: d.materials || [], request: d.request
    };
    if (demo) return WC.parseAiMaterials(WC.demo.aiMaterials(input));
    const text = await askGemini(d, {
      system: systemWithSoul(settings, WC.SYSTEM_MATERIALS),
      user: WC.buildMaterialsPrompt(input),
      temperature: 0.7
    });
    const items = WC.parseAiMaterials(text);
    if (!items.length) throw new Error("AI가 자료 카드를 만들지 못했어요. 요청을 조금 바꿔 다시 해 보세요.");
    return items;
  }

  /**
   * v3.1 — 자료 서랍의 [🔎 조사]. 요청을 조사해 출처 링크가 달린 자료로 돌려준다(보관함에 저장할 것).
   * 1) 설정에서 Google 검색을 켰으면 Gemini + Google 검색 그라운딩. 출처에 묶인 문장만 자료로.
   * 2) 아니면(또는 막히면) 앱의 무료 검색(구글 뉴스·HN·위키) → Gemini 가 요청에 맞는 것만 골라 한 줄 정리.
   * → {items, via:"google"|"search"|"demo", entryPoint, queries, note}
   */
  async function researchMaterials(deps) {
    const d = deps || {};
    const settings = d.settings || {};
    const demo = d.demo != null ? !!d.demo : WC.isDemo(settings);
    const request = String(d.request || "").trim();
    if (!request) throw new Error("무엇을 조사할지 적어 주세요.");
    const input = { request: request, topic: d.topic, section: d.section };

    if (demo) {
      return { items: WC.searchResultsToMaterials(WC.demo.research(request), request), via: "demo", entryPoint: "", queries: [], note: "" };
    }

    let note = "";
    if (settings.searchGrounding && d.gemini) {
      try {
        const model = WC.resolveModel(settings);
        const res = await d.gemini.generate({
          apiKey: settings.geminiKey, model: model, fallbacks: WC.modelFallbacks(model),
          system: WC.SYSTEM_RESEARCH, user: WC.buildResearchPrompt(input),
          temperature: 0.2, json: false, tools: [{ google_search: {} }]
        });
        const g = WC.parseGrounded(res && res.raw, request);
        if (g.items.length) return { items: g.items, via: "google", entryPoint: g.entryPoint, queries: g.queries, note: "" };
        note = "Google 검색에서 출처가 붙은 결과가 없어 무료 검색으로 찾았어요.";
      } catch (e) {
        note = "Google 검색 조사가 막혀서(" + errMsg(e).slice(0, 60) + ") 무료 검색으로 찾았어요.";
      }
    }

    if (!d.research || typeof d.research.collect !== "function") throw new Error("검색 기능을 쓸 수 없습니다.");
    const res = await d.research.collect({ raw: request, timeoutMs: d.timeoutMs || 6000, news: !!d.native });
    const results = ((res && res.items) || []).filter(function (it) { return it && it.title; });
    if (!results.length) throw new Error("‘" + request + "’로 찾은 자료가 없어요. 낱말을 바꿔 다시 해 보세요.");

    let picks = [];
    if (d.gemini) {
      try {
        const text = await askGemini(d, {
          system: WC.SYSTEM_RESEARCH_PICK,
          user: WC.buildResearchPickPrompt(input, results),
          temperature: 0.2
        });
        picks = WC.parseResearchPick(text, Math.min(results.length, 12));
      } catch (e) { /* 정리가 안 되면 검색 결과 그대로 */ }
    }
    return { items: WC.searchResultsToMaterials(results, request, picks), via: "search", entryPoint: "", queries: [], note: note };
  }

  return {
    researchMaterials: researchMaterials,
    makeMaterials: makeMaterials,
    gatherContext: gatherContext,
    makePlan: makePlan,
    compose: compose,
    learn: learn,
    makeOutline: makeOutline,
    fillSection: fillSection,
    reviseParagraph: reviseParagraph,
    reviseArticle: reviseArticle,
    suggestTitles: suggestTitles,
    trimArticle: trimArticle,
    GIT_TTL_MS: GIT_TTL_MS
  };
});
