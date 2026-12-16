/*──────────────────────────────────────────────────────────────
  research.js — 0단계 '주제·각도'와 1단계 '날카로운 질문' 앞에서 도는 외부 자료 조사

  주력 소스는 구글 뉴스 RSS(한국어·영어) + Hacker News Algolia 다. 위키백과는
  정의만 나오므로 폴백으로만 쓴다. 앱(WebView)은 AndroidApp.searchWeb 브리지로
  네이티브 HTTP 를 쓰고, 일반 브라우저는 CORS 가 열린 HN·위키백과로 돈다.

  브라우저에서는 window.Research, Node 테스트에서는 module.exports 로 쓴다.
  네트워크는 주입할 수 있다(fetchImpl) — 테스트가 실제 인터넷에 기대지 않게.
──────────────────────────────────────────────────────────────*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Research = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /** 브라우저 전역(안드로이드 브리지가 붙는 곳). Node 에서는 빈 객체. */
  const native = (typeof globalThis !== "undefined" && globalThis) ? globalThis : {};

  const DEFAULT_TIMEOUT = 4500;   // 전체 조사 상한(요구사항)
  const SOURCE_TIMEOUT = 2600;    // 개별 출처 상한
  const MAX_ITEMS = 8;
  const MAX_SNIPPET = 260;

  const SOURCE_LABEL = {
    "news-ko": "구글 뉴스·한국어",
    "news-en": "구글 뉴스·영어",
    hn: "Hacker News",
    "wiki-ko": "위키백과·한국어",
    "wiki-en": "위키백과·영어",
    ddg: "DuckDuckGo"
  };
  const SOURCE_PRIORITY = { "news-ko": 0, "news-en": 1, hn: 2, "wiki-ko": 3, "wiki-en": 4, ddg: 5 };

  /* ─────────── 한국어 주제 → 영어 검색어 ───────────
     구글 뉴스 영어판이 잡히도록 핵심 낱말을 영어로 옮긴다. 사전에 없는
     한국어는 버리고, 원문에 있던 영단어는 그대로 살린다. */

  const EN_MAP = {
    ai: "AI", "인공지능": "AI", "에이아이": "AI", "챗봇": "chatbot", "생성형": "generative",
    "게임": "game", "게임개발": "game development", "개발": "development", "개발자": "developer",
    "엔진": "game engine", "유니티": "Unity", "언리얼": "Unreal", "메타버스": "metaverse",
    "글쓰기": "writing", "작문": "writing", "작가": "writer", "출판": "publishing",
    "리뷰": "review", "코드": "code", "코드리뷰": "code review", "프로그래밍": "programming",
    "소프트웨어": "software", "앱": "app", "웹": "web", "서비스": "service", "플랫폼": "platform",
    "부업": "side hustle", "수익": "income", "자동화": "automation", "창업": "startup", "스타트업": "startup",
    "마케팅": "marketing", "콘텐츠": "content", "유튜브": "YouTube", "크리에이터": "creator",
    "디자인": "design", "교육": "education", "학생": "student", "학교": "school", "직장": "workplace",
    "일자리": "jobs", "노동": "labor", "고용": "employment", "청년": "youth", "육아": "parenting",
    "부동산": "real estate", "주식": "stock", "투자": "investment", "금리": "interest rate",
    "암호화폐": "crypto", "비트코인": "bitcoin", "블록체인": "blockchain", "핀테크": "fintech",
    "로봇": "robot", "반도체": "semiconductor", "배터리": "battery", "전기차": "electric vehicle",
    "의료": "healthcare", "헬스": "health", "병원": "hospital", "여행": "travel", "요리": "cooking",
    "환경": "climate", "기후": "climate", "에너지": "energy", "우주": "space", "번역": "translation",
    "보안": "security", "데이터": "data", "클라우드": "cloud", "오픈소스": "open source",
    "생산성": "productivity", "노후": "retirement", "연금": "pension", "세금": "tax", "복지": "welfare"
  };

  /** 한 줄 주제에서 군더더기('에 대해 글 쓰고 싶어' 등)를 덜어 낸 말 — 검색어로 쓴다. */
  function cleanTopic(raw) {
    let s = String(raw || "").replace(/\s+/g, " ").trim();
    s = s.replace(/[?!.]+\s*$/, "");
    s = s.replace(/\s*(에\s*대해|에\s*대한|에\s*관해)\s*(글\s*(을|를)?\s*)?(쓰고\s*싶어(요)?|쓰고\s*싶다|써\s*보고\s*싶어(요)?|정리하고\s*싶어(요)?|분석해\s*줘|알려\s*줘)?\s*$/, "").trim();
    s = s.replace(/\s*(글\s*(을|를)?\s*)?(쓰고\s*싶어(요)?|쓰고\s*싶다|써\s*보고\s*싶어(요)?)\s*$/, "").trim();
    return s;
  }

  /** 주제처럼 짧은 입력인가(문장이 아니라 검색어 꼴). */
  function isTopicLike(raw) {
    const s = String(raw || "").trim();
    return s.length > 0 && s.length <= 40 && !/[.!?]/.test(s.slice(0, -1));
  }

  /** 한국어 주제어·발화에서 영어 검색어를 만든다. 못 만들면 "". */
  function englishQuery(raw, keywords) {
    const kws = (keywords && keywords.length) ? keywords : extractKeywords(raw, 3);
    const topic = cleanTopic(raw);
    const words = (topic && isTopicLike(topic) ? tokenize(topic) : []).concat(kws, tokenize(raw));
    const out = [];
    words.forEach(function (w) {
      if (!w) return;
      const mapped = EN_MAP[w];
      if (mapped) {
        if (out.indexOf(mapped) < 0) out.push(mapped);
        return;
      }
      if (/^[a-z][a-z0-9-]{2,}$/.test(w) && !STOP.test(w) && out.indexOf(w) < 0) out.push(w);
    });
    return out.slice(0, 4).join(" ");
  }

  /* ─────────── 키워드 추출 ─────────── */

  const STOP = /^(그리고|하지만|그런데|그래서|그러면|그러나|또한|정말|너무|매우|아주|상당히|다들|나는|내가|이게|그게|저게|것이|수가|때문에|그냥|요즘|역시|아마|물론|사실|약간|조금|많이|좀|더|덜|잘|못|왜|어떻게|무엇|뭐|이런|그런|저런|이거|그거|저거|하다|있다|없다|같다|싶다|되다|이다|and|the|that|this|with|from|have|just|about|into|your|their|there|what|when|where|which|while|would|could|should|because|really|very)$/i;

  /* 조사·어미. 떼고 나서 2글자 이상 남을 때만 뗀다('사과'→'사' 같은 사고 방지). */
  const ENDING = /(에서는|에게는|으로는|까지는|부터는|이라고는|에서도|에게도|으로도|이라도|이라서|이어서|이지만|이라고|에서는|에게서|으로서|으로써|이랑은|이든지|이든가|에서|에게|으로|까지|부터|보다|처럼|만큼|이라|라는|라고|이랑|하고|한테|께서|은|는|이|가|을|를|의|에|도|만|과|와|로|랑|야|요)$/;

  /** 부사·형용사 꼴은 주제어로 쓰지 않는다. */
  const ADVERB = /(스럽게|스러운|롭게|롭다|하게|히게|히|게)$/;
  /** 서술어 꼴 — 주제어가 아니다. */
  const PREDICATE = /(한다|된다|있다|없다|같다|보다|싶다|이다|간다|온다|준다|졌다|났다|왔다|갔다|줬다|봤다|했다|하며|해서|니까|지만|는데|다고|다는|변한|된|른다|인다|워진|해진|한데|는데|지면|려면|면서|어서|아서|르고|리고|겠다|었다|았다|였다|들고|쉽다|은데|린다|긴다|난다|든다)$/;

  function tokenize(raw) {
    return String(raw == null ? "" : raw)
      .toLowerCase()
      .replace(/[^\uAC00-\uD7A3a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
  }

  function bareWord(word) {
    let w = word;
    if (/(적으로)$/.test(w)) w = w.slice(0, w.length - 3);   // 형식적으로 → 형식
    const origLen = w.length;
    for (let i = 0; i < 2; i++) {
      const m = w.match(ENDING);
      if (!m) break;
      const rest = w.length - m[0].length;
      /* 한 글자 어간은 '팀에서→팀'처럼 원래 단어가 3글자 이상일 때만 인정한다.
         ('사과→사' 같은 사고 방지) */
      if (rest >= 2 || (rest === 1 && origLen >= 3)) w = w.slice(0, rest);
      else break;
    }
    return w;
  }

  /** 발화에서 주제어 최대 n개. 빈도 → 길이 → 앞쪽 등장 순으로 고른다. */
  function extractKeywords(raw, n) {
    const limit = n || 3;
    const words = tokenize(raw);
    const freq = {};
    const first = {};
    words.forEach(function (w, i) {
      if (w.length < 2) return;
      if (STOP.test(w)) return;
      if (ADVERB.test(w)) return;
      if (PREDICATE.test(w)) return;
      const bare = bareWord(w);
      if (bare.length < 2 || STOP.test(bare) || ADVERB.test(bare) || PREDICATE.test(bare)) return;
      if (/^[0-9]+$/.test(bare)) return;
      freq[bare] = (freq[bare] || 0) + 1;
      if (first[bare] == null) first[bare] = i;
    });
    return Object.keys(freq)
      .sort(function (a, b) {
        return (freq[b] - freq[a]) ||
          ((b.length - a.length) * 0.5) ||
          (first[a] - first[b]);
      })
      .slice(0, limit);
  }

  /**
   * 조회 질의 2개. 첫 질의는 주제어 묶음, 둘째는 대표 주제어 하나(또는 영어 질의).
   * 묶음 질의가 너무 좁아 0건이 나와도 대표 주제어 질의가 자료를 건진다.
   */
  function buildQueries(raw, keywords) {
    const kw = keywords && keywords.length ? keywords : extractKeywords(raw, 3);
    const queries = [];
    function add(q, lang) {
      const s = String(q || "").trim();
      if (!s) return;
      if (queries.some(function (x) { return x.q === s; })) return;
      queries.push({ q: s, lang: lang });
    }
    if (kw.length) {
      /* 짧은 한 줄 주제는 문장에서 뽑은 낱말보다 주제 문구 자체가 검색에 낫다. */
      const topic = cleanTopic(raw);
      if (topic && isTopicLike(topic) && /[\uAC00-\uD7A3]/.test(topic)) add(topic, "ko");
      add(kw.slice(0, 2).join(" "), "ko");
      add(kw[0], "ko");
    }
    const enWords = tokenize(raw)
      .map(function (w) { return w.replace(/[^a-z0-9-]/g, ""); })
      .filter(function (w) { return /^[a-z][a-z0-9-]{2,}$/.test(w) && !STOP.test(w); });
    const en = [];
    enWords.forEach(function (w) { if (en.indexOf(w) < 0) en.push(w); });
    if (en.length) add(en.slice(0, 3).join(" "), "en");
    if (!queries.length) add(String(raw || "").replace(/\s+/g, " ").trim().slice(0, 40), "ko");
    return queries.slice(0, 3);
  }

  /* ─────────── 유틸 ─────────── */

  function clip(text, n) {
    const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  function stripTags(html) {
    return String(html == null ? "" : html)
      .replace(/<[^>]*>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function withTimeout(promise, ms, label) {
    return new Promise(function (resolve, reject) {
      let done = false;
      const timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error((label || "timeout") + " 시간 초과"));
      }, ms);
      promise.then(function (v) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(v);
      }, function (e) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(e);
      });
    });
  }

  async function getJson(url, fetchImpl, ms) {
    const run = (async function () {
      const res = await fetchImpl(url, { method: "GET", headers: { Accept: "application/json" } });
      if (!res || !res.ok) throw new Error("HTTP " + (res && res.status));
      return res.json();
    })();
    return withTimeout(run, ms || SOURCE_TIMEOUT, "fetch");
  }

  async function getText(url, fetchImpl, ms) {
    const run = (async function () {
      const res = await fetchImpl(url, { method: "GET", headers: { Accept: "application/rss+xml, application/xml, text/xml" } });
      if (!res || !res.ok) throw new Error("HTTP " + (res && res.status));
      if (typeof res.text === "function") return res.text();
      return String(res.body || "");
    })();
    return withTimeout(run, ms || SOURCE_TIMEOUT, "fetch");
  }

  /* ─────────── RSS (구글 뉴스 한국어·영어) ─────────── */

  const NAMED_ENTITIES = {
    ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’",
    mdash: "—", ndash: "–", hellip: "…", middot: "·", bull: "•",
    copy: "©", reg: "®", trade: "™", deg: "°", prime: "′", Prime: "″"
  };

  function decodeOnce(text) {
    return String(text == null ? "" : text)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&#x([0-9a-f]+);/gi, function (_, h) {
        const n = parseInt(h, 16);
        return isNaN(n) ? "" : String.fromCodePoint(n);
      })
      .replace(/&#(\d+);/g, function (_, d) {
        const n = parseInt(d, 10);
        return isNaN(n) ? "" : String.fromCodePoint(n);
      })
      .replace(/&([a-zA-Z]+);/g, function (m, name) {
        return NAMED_ENTITIES[name] != null ? NAMED_ENTITIES[name] : m;
      })
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
  }

  /** 구글 뉴스는 &amp;ldquo; 처럼 이중 이스케이프가 섞여 온다 — 두 번까지 푼다. */
  function decodeEntities(text) {
    return decodeOnce(decodeOnce(text));
  }

  function tagText(block, name) {
    const m = String(block).match(new RegExp("<" + name + "\\b[^>]*>([\\s\\S]*?)</" + name + ">", "i"));
    return m ? decodeEntities(m[1]).trim() : "";
  }

  function escapeRe(s) {
    return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  const RSS_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  /** "Mon, 07 Dec 2026 02:29:25 GMT" → "2026-12-07". 피드에 적힌 날짜를 그대로 쓴다(기기 시간대 변환 없음). */
  function rssDate(pub) {
    const s = String(pub || "");
    const m = s.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
    if (m) {
      const mon = RSS_MONTHS[m[2].toLowerCase()];
      if (mon) return m[3] + "-" + String(mon).padStart(2, "0") + "-" + String(m[1]).padStart(2, "0");
    }
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
    return "";
  }

  /**
   * 구글 뉴스 RSS XML → 재료 배열. <item>의 title·link·pubDate·source 만 쓴다.
   * 제목 끝의 " - 출처"는 source 와 같을 때만 떼어 낸다.
   */
  function parseRss(xml, lang) {
    const text = String(xml == null ? "" : xml);
    const out = [];
    const re = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    let m;
    while ((m = re.exec(text)) && out.length < 24) {
      const block = m[1];
      const source = tagText(block, "source");
      let title = tagText(block, "title").replace(/\s+/g, " ").trim();
      const link = tagText(block, "link").trim();
      const date = rssDate(tagText(block, "pubDate"));
      if (source) {
        title = title.replace(new RegExp("\\s+-\\s+" + escapeRe(source) + "\\s*$"), "").trim();
      }
      if (!title || !/^https?:\/\//i.test(link)) continue;
      out.push({
        title: title.slice(0, 160),
        snippet: date ? (lang === "en" ? "Published " + date : date + " 게시") : "",
        source: source || SOURCE_LABEL["news-" + (lang === "en" ? "en" : "ko")],
        sourceKey: "news-" + (lang === "en" ? "en" : "ko"),
        url: link,
        date: date
      });
    }
    return out;
  }

  function googleNewsUrl(query, lang) {
    const en = lang === "en";
    return "https://news.google.com/rss/search?q=" + encodeURIComponent(query) +
      (en ? "&hl=en-US&gl=US&ceid=US:en" : "&hl=ko&gl=KR&ceid=KR:ko");
  }

  async function googleNews(query, lang, fetchImpl, ms) {
    const body = await getText(googleNewsUrl(query, lang), fetchImpl, ms);
    return parseRss(body, lang);
  }

  /* ─────────── 출처별 수집 ─────────── */

  function wikiUrl(query, lang) {
    return "https://" + lang + ".wikipedia.org/w/api.php?origin=*&format=json&action=query" +
      "&generator=search&gsrsearch=" + encodeURIComponent(query) + "&gsrlimit=3" +
      "&prop=extracts|info|description&exintro=1&explaintext=1&inprop=url&utf8=1";
  }

  async function wiki(query, lang, fetchImpl, ms) {
    const data = await getJson(wikiUrl(query, lang), fetchImpl, ms);
    const pages = data && data.query && data.query.pages;
    if (!pages || typeof pages !== "object") return [];
    return Object.keys(pages)
      .map(function (k) { return pages[k]; })
      .filter(function (p) { return p && p.title; })
      .sort(function (a, b) { return (a.index || 99) - (b.index || 99); })
      .map(function (p) {
        const title = String(p.title).replace(/_/g, " ");
        return {
          title: title,
          snippet: clip(stripTags(p.extract || p.description || p.snippet || ""), MAX_SNIPPET),
          source: SOURCE_LABEL["wiki-" + lang],
          sourceKey: "wiki-" + lang,
          url: p.fullurl || ("https://" + lang + ".wikipedia.org/wiki/" + encodeURIComponent(title))
        };
      });
  }

  async function hackerNews(query, fetchImpl, ms) {
    const url = "https://hn.algolia.com/api/v1/search?query=" + encodeURIComponent(query) +
      "&tags=story&hitsPerPage=4";
    const data = await getJson(url, fetchImpl, ms);
    const hits = data && data.hits;
    if (!Array.isArray(hits)) return [];
    return hits
      .filter(function (h) { return h && (h.title || h.story_text); })
      .map(function (h) {
        const title = stripTags(h.title || clip(h.story_text, 60));
        const body = stripTags(h.story_text || "");
        const meta = [h.points != null ? h.points + " points" : "", h.num_comments ? h.num_comments + " comments" : ""]
          .filter(Boolean).join(" · ");
        return {
          title: title,
          snippet: clip(body || meta || "Hacker News 토론", MAX_SNIPPET),
          source: SOURCE_LABEL.hn,
          sourceKey: "hn",
          url: h.url || ("https://news.ycombinator.com/item?id=" + encodeURIComponent(String(h.objectID || "")))
        };
      });
  }

  /* ─────────── 안드로이드 네이티브 검색 브리지 ───────────
     MainActivity.searchWeb(query) 는 즉시 "pending:<id>" 를 돌려주고,
     백그라운드 스레드에서 위키·DDG·HN 을 조회해
     window.__androidSearchResult(id, json) 로 결과를 밀어 준다. */

  const pendingNative = {};
  const earlyNative = {};

  function parseNativePayload(payload) {
    let data = payload;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch (e) { return []; }
    }
    if (data && Array.isArray(data.items)) data = data.items;
    return Array.isArray(data) ? data : [];
  }

  function installNativeHandler() {
    if (!native || typeof native !== "object") return;
    if (native.__androidSearchResult && native.__androidSearchResult.__research) return;
    const handler = function (id, payload) {
      const key = String(id || "");
      const fn = pendingNative[key];
      if (fn) {
        delete pendingNative[key];
        fn(parseNativePayload(payload));
      } else {
        earlyNative[key] = payload;
      }
    };
    handler.__research = true;
    native.__androidSearchResult = handler;
  }

  function nativeSearch(query, ms, bridge) {
    installNativeHandler();
    return new Promise(function (resolve) {
      let done = false;
      const timer = setTimeout(function () { finish([]); }, ms);
      function finish(items) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(items);
      }
      try {
        const A = bridge || native.AndroidApp;
        if (!A || typeof A.searchWeb !== "function") { finish([]); return; }
        const ticket = String(A.searchWeb(query) || "");
        if (ticket.indexOf("pending:") !== 0) { finish([]); return; }
        const id = ticket.slice("pending:".length);
        if (earlyNative[id] !== undefined) {
          const payload = earlyNative[id];
          delete earlyNative[id];
          finish(parseNativePayload(payload));
          return;
        }
        pendingNative[id] = finish;
      } catch (e) {
        finish([]);
      }
    });
  }

  function hasNativeBridge(custom) {
    if (custom && typeof custom.searchWeb === "function") return true;
    return !!(native.AndroidApp && typeof native.AndroidApp.searchWeb === "function");
  }

  /* ─────────── 정규화·균형 선택 ─────────── */

  function normalizeItems(list, limit) {
    const seenUrl = {};
    const seenTitle = {};
    const out = [];
    (list || []).forEach(function (it) {
      if (!it) return;
      const title = clip(it.title, 140);
      const snippet = clip(it.snippet, MAX_SNIPPET);
      const url = String(it.url || "").trim();
      if (!title || !/^https?:\/\//i.test(url)) return;
      const key = url.split("#")[0].toLowerCase().replace(/\/$/, "");
      const tkey = title.toLowerCase();
      if (seenUrl[key] || seenTitle[tkey]) return;
      seenUrl[key] = true;
      seenTitle[tkey] = true;
      out.push({
        title: title,
        snippet: snippet,
        source: it.source || SOURCE_LABEL[it.sourceKey] || "웹",
        sourceKey: it.sourceKey || "web",
        url: url,
        date: String(it.date || "").trim().slice(0, 10),
        picked: it.picked !== false
      });
    });

    /* 출처를 번갈아 뽑아 한 곳이 목록을 독차지하지 않게 한다. */
    const buckets = {};
    const order = [];
    out.forEach(function (it, i) {
      it.__i = i;
      const k = it.sourceKey;
      if (!buckets[k]) { buckets[k] = []; order.push(k); }
      buckets[k].push(it);
    });
    order.sort(function (a, b) {
      return (SOURCE_PRIORITY[a] == null ? 9 : SOURCE_PRIORITY[a]) -
        (SOURCE_PRIORITY[b] == null ? 9 : SOURCE_PRIORITY[b]);
    });
    /* 출처가 3곳 이상이면 한 출처가 2~3건씩만 — 잡음이 목록을 채우지 않게. */
    const max = limit || MAX_ITEMS;
    const perSource = order.length >= 3 ? Math.max(2, Math.ceil(max / order.length)) : max;
    const picked = [];
    let round = 0;
    while (picked.length < max) {
      let added = false;
      for (let i = 0; i < order.length && picked.length < max; i++) {
        const b = buckets[order[i]];
        if (round < b.length && round < perSource) { picked.push(b[round]); added = true; }
      }
      if (!added) break;
      round++;
    }
    picked.sort(function (a, b) { return a.__i - b.__i; });
    return picked.map(function (it, i) {
      return {
        id: "r" + (i + 1), title: it.title, snippet: it.snippet, source: it.source,
        sourceKey: it.sourceKey, url: it.url, date: it.date || "", picked: it.picked
      };
    });
  }

  /* ─────────── 공개: 조사 실행 ─────────── */

  async function collect(opts) {
    const o = opts || {};
    const started = Date.now();
    const raw = String(o.raw == null ? "" : o.raw).trim();
    const keywords = (o.keywords && o.keywords.length) ? o.keywords.slice() : extractKeywords(raw, 3);
    const queries = (o.queries && o.queries.length) ? o.queries.slice() : buildQueries(raw, keywords);
    const timeoutMs = o.timeoutMs || DEFAULT_TIMEOUT;
    const sourceMs = o.sourceTimeout || SOURCE_TIMEOUT;
    const fetchImpl = o.fetchImpl !== undefined
      ? o.fetchImpl
      : (typeof fetch === "function" ? fetch : null);

    const result = {
      at: new Date().toISOString(),
      raw: raw.slice(0, 200),
      topic: keywords.join(" · ") || clip(raw, 40),
      keywords: keywords,
      queries: queries.map(function (q) { return q.q; }),
      english: "",
      items: [],
      errors: [],
      ms: 0,
      timedOut: false
    };

    if (!raw) return result;

    /* 주력: 구글 뉴스(한/영) + Hacker News. news:true 일 때만 — 일반 브라우저는
       구글이 CORS 를 열지 않아 위키백과·HN 폴백으로 돈다(앱은 네이티브 브리지). */
    const useNews = o.news === true;
    const enQuery = String(o.english || englishQuery(raw, keywords) || "").trim();
    result.english = enQuery;

    const collected = [];
    const errors = [];
    const tasks = [];

    function spawn(promise, label) {
      tasks.push(promise.then(function (list) {
        if (list && list.length) collected.push.apply(collected, list);
      }).catch(function (e) {
        errors.push(label + ": " + ((e && e.message) || e));
      }));
    }

    const bridge = o.native || (hasNativeBridge(null) ? native.AndroidApp : null);
    if (bridge && typeof bridge.searchWeb === "function") {
      queries.forEach(function (q) { spawn(nativeSearch(q.q, timeoutMs, bridge), "앱 검색"); });
    } else if (fetchImpl) {
      if (useNews) {
        const koQ = (queries.filter(function (q) { return q.lang !== "en"; })[0] || queries[0] || {}).q || "";
        if (koQ) {
          spawn(googleNews(koQ, "ko", fetchImpl, sourceMs), "구글 뉴스·한국어");
          spawn(hackerNews(koQ, fetchImpl, sourceMs), "Hacker News");
        }
        if (enQuery) spawn(googleNews(enQuery, "en", fetchImpl, sourceMs), "구글 뉴스·영어");
      } else {
        queries.forEach(function (q) {
          const asciiOnly = !/[\uAC00-\uD7A3]/.test(q.q) && /[a-z]{3,}/i.test(q.q);
          spawn(wiki(q.q, "ko", fetchImpl, sourceMs), "위키백과·한국어");
          /* 한국어 질의를 영어 위키에 던지면 엉뚱한 문서가 잡힌다 — 영어 질의일 때만. */
          if (asciiOnly) spawn(wiki(q.q, "en", fetchImpl, sourceMs), "위키백과·영어");
          spawn(hackerNews(q.q, fetchImpl, sourceMs), "Hacker News");
        });
      }
    }

    if (tasks.length) {
      let timer = null;
      const timeout = new Promise(function (resolve) {
        timer = setTimeout(function () { result.timedOut = true; resolve(); }, timeoutMs);
      });
      await Promise.race([Promise.all(tasks), timeout]);
      if (timer) clearTimeout(timer);
    }

    /* 주제어가 제목·요약에 실제로 나오는 자료를 앞에 둔다 — 같은 출처 안에서 순서가 된다. */
    const terms = keywords.concat(queries.map(function (q) { return q.q; }))
      .join(" ").toLowerCase().split(/\s+/).filter(function (t) { return t.length > 1; });
    function relevance(it) {
      const body = ((it && it.title) || "") + " " + ((it && it.snippet) || "");
      const low = body.toLowerCase();
      let n = 0;
      terms.forEach(function (t) { if (low.indexOf(t) >= 0) n += t.length >= 3 ? 2 : 1; });
      return n;
    }
    collected.sort(function (a, b) {
      const r = relevance(b) - relevance(a);
      if (r) return r;
      return String(b.date || "").localeCompare(String(a.date || ""));
    });

    result.items = normalizeItems(collected, o.limit || MAX_ITEMS);
    result.errors = errors.slice(0, 6);
    result.ms = Date.now() - started;
    /* 개별 출처가 전부 시간 초과로 끝난 경우도 '시간 안에 못 끝남'으로 본다. */
    if (!result.timedOut && !result.items.length &&
      result.errors.some(function (e) { return /시간 초과|timeout/i.test(e); })) {
      result.timedOut = true;
    }
    return result;
  }

  /* ─────────── 프롬프트 주입 ─────────── */

  function pickedItems(research) {
    const items = research && Array.isArray(research.items) ? research.items : [];
    return items.filter(function (it) { return it && it.picked !== false; });
  }

  /**
   * 조사 결과를 프롬프트 블록으로. 자료가 없으면 빈 문자열(프롬프트에 빈 머리표를 남기지 않는다).
   * 사실은 이 블록 안에 있는 것만 쓰라고 못 박는다.
   */
  function formatForPrompt(items, opts) {
    const list = Array.isArray(items) ? items : [];
    if (!list.length) return "";
    const max = (opts && opts.max) || MAX_ITEMS;
    const lines = [
      "## 조사된 참고 자료",
      "아래는 방금 외부에서 실제로 찾은 자료다. 사례·수치·인물·연도는 여기 있는 것만 쓰고, 없는 사실은 지어내지 마라.",
      "사용자가 체크한 자료(★)를 우선 재료로 쓴다."
    ];
    list.slice(0, max).forEach(function (it, i) {
      const mark = it.picked === false ? " " : "★";
      lines.push(
        "[" + (i + 1) + "]" + mark + " (" + (it.source || "웹") + (it.date ? " · " + it.date : "") + ") " + it.title +
        (it.snippet ? " — " + clip(it.snippet, 200) : "") +
        (it.url ? "\n    " + it.url : "")
      );
    });
    return lines.join("\n");
  }

  return {
    DEFAULT_TIMEOUT: DEFAULT_TIMEOUT,
    SOURCE_TIMEOUT: SOURCE_TIMEOUT,
    MAX_ITEMS: MAX_ITEMS,
    SOURCE_LABEL: SOURCE_LABEL,
    EN_MAP: EN_MAP,
    extractKeywords: extractKeywords,
    englishQuery: englishQuery,
    cleanTopic: cleanTopic,
    buildQueries: buildQueries,
    normalizeItems: normalizeItems,
    parseNativePayload: parseNativePayload,
    parseRss: parseRss,
    rssDate: rssDate,
    googleNewsUrl: googleNewsUrl,
    collect: collect,
    pickedItems: pickedItems,
    formatForPrompt: formatForPrompt,
    wikiUrl: wikiUrl,
    stripTags: stripTags,
    clip: clip
  };
});
