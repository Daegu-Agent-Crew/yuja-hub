/*──────────────────────────────────────────────────────────────
  github.js — GitHub Issues REST 클라이언트 (PAT 사용)
──────────────────────────────────────────────────────────────*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GitHubIssues = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const API = "https://api.github.com";
  const TIMEOUT_MS = 30000;

  function err(message, extra) {
    const e = new Error(message);
    if (extra) Object.assign(e, extra);
    return e;
  }

  function parseRepo(input) {
    const s = String(input || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    const m = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
    return m ? { owner: m[1], repo: m[2], full: m[1] + "/" + m[2] } : null;
  }

  function explain(status, bodyText, what) {
    let detail = "", code = "";
    try {
      const j = JSON.parse(bodyText);
      detail = (j && j.message) || "";
      code = (j && j.errors && j.errors[0] && j.errors[0].code) || "";
    } catch (e) { detail = String(bodyText || "").slice(0, 160); }

    if (status === 401) return "GitHub 토큰이 유효하지 않습니다. 설정에서 PAT를 다시 확인하세요.";
    if (status === 403 && /rate limit/i.test(detail)) return "GitHub API 호출 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.";
    if (status === 403) return "권한이 없습니다(HTTP 403). PAT에 Issues 쓰기 권한이 있는지 확인하세요. " + detail;
    if (status === 404) return (what || "저장소") + "를 찾을 수 없습니다(HTTP 404). 저장소 이름과 토큰 권한을 확인하세요.";
    if (status === 410) return "Issues 기능이 꺼져 있는 저장소입니다.";
    if (status === 422) return "요청이 거부되었습니다(HTTP 422). " + (detail || "") + (code ? " [" + code + "]" : "");
    if (status >= 500) return "GitHub 서버 오류(HTTP " + status + "). 잠시 뒤 다시 시도하세요.";
    return "GitHub 오류(HTTP " + status + "). " + detail;
  }

  async function api(path, options, what) {
    const o = options || {};
    if (!o.token) throw err("GitHub 토큰이 없습니다. 설정(⚙️)에서 PAT를 넣어 주세요.", { code: "no_token" });
    const ctrl = new AbortController();
    const t = setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);
    let res;
    try {
      res = await fetch(API + path, {
        method: o.method || "GET",
        headers: Object.assign(
          {
            Accept: "application/vnd.github+json",
            Authorization: "Bearer " + o.token,
            "X-GitHub-Api-Version": "2022-11-28"
          },
          o.body ? { "Content-Type": "application/json" } : {}
        ),
        body: o.body ? JSON.stringify(o.body) : undefined,
        signal: ctrl.signal
      });
    } catch (e) {
      clearTimeout(t);
      if (e && e.name === "AbortError") throw err("GitHub 응답이 없습니다(30초 초과).", { code: "timeout" });
      throw err("네트워크 오류로 GitHub에 연결하지 못했습니다.", { code: "network" });
    }
    clearTimeout(t);
    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
    if (!res.ok) throw err(explain(res.status, text, what), { status: res.status, data: data });
    return data;
  }

  function shapeIssue(i) {
    if (!i) return null;
    return {
      number: i.number,
      title: i.title || "",
      body: i.body || "",
      state: i.state || "open",
      url: i.html_url || "",
      labels: (i.labels || []).map(function (l) { return typeof l === "string" ? l : l.name; }).filter(Boolean),
      updatedAt: i.updated_at || "",
      createdAt: i.created_at || ""
    };
  }

  /** 토큰/저장소 확인 + 로그인 사용자 */
  async function test(opts) {
    const o = opts || {};
    const parsed = parseRepo(o.repo);
    if (!parsed) throw err("저장소 형식이 올바르지 않습니다. owner/repo 로 입력하세요.");
    const repo = await api("/repos/" + parsed.full, { token: o.token }, "저장소 '" + parsed.full + "' ");
    let user = null;
    try { user = await api("/user", { token: o.token }); } catch (e) { user = null; }
    return {
      login: user && user.login,
      repo: repo.full_name,
      private: !!repo.private,
      hasIssues: repo.has_issues !== false,
      permissions: repo.permissions || null
    };
  }

  async function ensureLabels(opts) {
    const o = opts || {};
    const parsed = parseRepo(o.repo);
    if (!parsed) throw err("저장소 형식이 올바르지 않습니다.");
    const made = [];
    for (const name of (o.labels || []).filter(Boolean)) {
      try {
        await api("/repos/" + parsed.full + "/labels", {
          token: o.token, method: "POST", body: { name: name, color: "c9a227", description: "AI와 글쓰기" }
        });
        made.push(name);
      } catch (e) {
        if (e.status !== 422) throw e; // 422 = 이미 있음
      }
    }
    return made;
  }

  async function createIssue(opts) {
    const o = opts || {};
    const parsed = parseRepo(o.repo);
    if (!parsed) throw err("저장소 형식이 올바르지 않습니다. owner/repo 로 입력하세요.");
    const path = "/repos/" + parsed.full + "/issues";
    const body = { title: o.title, body: o.body };
    if (o.labels && o.labels.length) body.labels = o.labels;

    try {
      const data = await api(path, { token: o.token, method: "POST", body: body }, "저장소");
      return { issue: shapeIssue(data), warning: "" };
    } catch (e) {
      // 라벨이 저장소에 없거나 라벨 권한이 없으면(422) → 라벨 생성 시도 후 재시도 → 안 되면 라벨 없이 생성
      if (e.status === 422) {
        try { await ensureLabels({ token: o.token, repo: o.repo, labels: o.labels }); } catch (e0) { /* 권한 없음 등은 무시하고 재시도 */ }
        try {
          const data = await api(path, { token: o.token, method: "POST", body: body }, "저장소");
          return { issue: shapeIssue(data), warning: "" };
        } catch (e2) {
          if (e2.status === 422) {
            const data = await api(path, { token: o.token, method: "POST", body: { title: o.title, body: o.body } }, "저장소");
            return { issue: shapeIssue(data), warning: "라벨을 붙이지 못해 라벨 없이 저장했습니다." };
          }
          throw e2;
        }
      }
      throw e;
    }
  }

  async function updateIssue(opts) {
    const o = opts || {};
    const parsed = parseRepo(o.repo);
    if (!parsed) throw err("저장소 형식이 올바르지 않습니다.");
    const body = { title: o.title, body: o.body };
    if (o.labels && o.labels.length) body.labels = o.labels;
    const data = await api("/repos/" + parsed.full + "/issues/" + o.number, {
      token: o.token, method: "PATCH", body: body
    }, "이슈 #" + o.number + " ");
    return { issue: shapeIssue(data), warning: "" };
  }

  async function getIssue(opts) {
    const o = opts || {};
    const parsed = parseRepo(o.repo);
    if (!parsed) throw err("저장소 형식이 올바르지 않습니다.");
    const data = await api("/repos/" + parsed.full + "/issues/" + o.number, { token: o.token }, "이슈 #" + o.number + " ");
    return shapeIssue(data);
  }

  async function listIssues(opts) {
    const o = opts || {};
    const parsed = parseRepo(o.repo);
    if (!parsed) throw err("저장소 형식이 올바르지 않습니다. owner/repo 로 입력하세요.");
    const q = ["state=" + (o.state || "all"), "per_page=" + (o.perPage || 50), "sort=updated", "direction=desc"];
    if (o.label) q.push("labels=" + encodeURIComponent(o.label));
    const data = await api("/repos/" + parsed.full + "/issues?" + q.join("&"), { token: o.token }, "저장소");
    const list = (Array.isArray(data) ? data : [])
      .filter(function (i) { return !i.pull_request; })
      .map(shapeIssue);
    return list;
  }

  /* ── 최근 작업 기록 → 1단계 기억 트리거 ──
     사용자가 '이번 주에 무슨 일이 있었나' 기억을 짜내지 않도록,
     최근 커밋과 내가 쓴 이슈·PR 제목을 단서로 가져온다. */

  function shortDate(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return (d.getMonth() + 1) + "-" + String(d.getDate()).padStart(2, "0");
  }

  function shapeCommit(c, repoFull) {
    if (!c) return null;
    const msg = String((c.commit && c.commit.message) || "").split("\n")[0].trim();
    if (!msg) return null;
    const date = (c.commit && c.commit.author && c.commit.author.date) || "";
    return {
      kind: "git",
      id: "c" + String(c.sha || "").slice(0, 7),
      text: msg.slice(0, 140),
      meta: [repoFull, shortDate(date), "커밋 " + String(c.sha || "").slice(0, 7)].filter(Boolean).join(" · "),
      url: c.html_url || "",
      checked: true
    };
  }

  function shapeWorkItem(it) {
    if (!it) return null;
    const title = String(it.title || "").trim();
    if (!title) return null;
    const isPr = !!(it.pull_request || /pull_request/.test(String(it.html_url || "")));
    const state = it.state === "closed" ? (isPr && it.pull_request && it.pull_request.merged_at ? "머지" : "닫힘") : "열림";
    return {
      kind: "git",
      id: (isPr ? "pr" : "i") + it.number,
      text: title.slice(0, 140),
      meta: ["#" + it.number, isPr ? "PR" : "이슈", state, shortDate(it.updated_at)].filter(Boolean).join(" · "),
      url: it.html_url || "",
      checked: true
    };
  }

  /**
   * 최근 작업(커밋 + 내가 쓴 이슈/PR)을 모아 기억 트리거로 돌려준다.
   * 실패한 출처는 조용히 건너뛰고, 성공한 것만 최대 8건으로 정리한다.
   */
  async function recentWork(opts) {
    const o = opts || {};
    const parsed = parseRepo(o.repo);
    if (!parsed) throw err("저장소 형식이 올바르지 않습니다. owner/repo 로 입력하세요.");
    if (!o.token) throw err("GitHub 토큰이 없습니다. 설정(⚙️)에서 PAT를 넣으면 최근 작업을 가져옵니다.", { code: "no_token" });

    const out = [];
    const errors = [];
    let login = "";
    try {
      const user = await api("/user", { token: o.token });
      login = (user && user.login) || "";
    } catch (e) { errors.push(e.message); }

    const tasks = [];
    tasks.push(api("/repos/" + parsed.full + "/commits?per_page=6", { token: o.token }, "저장소")
      .then(function (list) {
        (Array.isArray(list) ? list : []).forEach(function (c) {
          const x = shapeCommit(c, parsed.full);
          if (x) out.push(x);
        });
      }).catch(function (e) { errors.push(e.message); }));

    if (login) {
      const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const q = encodeURIComponent("author:" + login + " updated:>=" + since);
      tasks.push(api("/search/issues?q=" + q + "&sort=updated&order=desc&per_page=6", { token: o.token }, "검색")
        .then(function (data) {
          ((data && data.items) || []).forEach(function (it) {
            const x = shapeWorkItem(it);
            if (x) out.push(x);
          });
        }).catch(function (e) { errors.push(e.message); }));
    }

    await Promise.all(tasks);
    /* 커밋·이슈를 번갈아 한 번씩 — 한 종류가 목록을 독차지하지 않게. */
    const commits = out.filter(function (x) { return /^c/.test(x.id); });
    const works = out.filter(function (x) { return !/^c/.test(x.id); });
    const mixed = [];
    for (let i = 0; i < Math.max(commits.length, works.length); i++) {
      if (works[i]) mixed.push(works[i]);
      if (commits[i]) mixed.push(commits[i]);
    }
    return {
      at: new Date().toISOString(),
      login: login,
      repo: parsed.full,
      items: mixed.slice(0, 8),
      errors: errors.slice(0, 3)
    };
  }

  return {
    API: API,
    parseRepo: parseRepo,
    test: test,
    createIssue: createIssue,
    updateIssue: updateIssue,
    getIssue: getIssue,
    listIssues: listIssues,
    ensureLabels: ensureLabels,
    recentWork: recentWork,
    shapeCommit: shapeCommit,
    shapeWorkItem: shapeWorkItem
  };
});
