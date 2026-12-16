/*
 * yuja-bridge.js — 유자 허브 앱 안에서 「AI와 글쓰기 심플」을 돌릴 때만 하는 일.
 *
 * app.js 보다 먼저 실행된다(브라우저 저장소를 app.js 가 읽기 전에 손본다).
 *   1) 키 금고: 유자 허브 설정(⚙️)에 넣은 Gemini 키·GitHub PAT를 이 화면의 설정에 채운다.
 *      금고가 기준이다 — 앱에서 키를 바꾸면 다음에 이 화면을 열 때 따라 바뀐다.
 *   2) 핸드오프: 리더에서 「📎 이 글 들고 글쓰기」로 넘긴 글을 참고 자료(이번 글 + ★보관함)에 넣는다.
 *   3) 설정 화면의 키 칸 위에 「유자 허브 설정에서 관리」 안내와 버튼을 단다.
 *
 * 웹 브라우저(유자 허브 밖)에서는 window.YujaVault 가 없으므로 아무것도 하지 않는다.
 */
(function () {
  "use strict";

  var WC = window.WC;
  if (!WC) return;
  var KEY = WC.LS_KEY;

  function vault() {
    var v = window.YujaVault;
    try { return v && typeof v.isTrusted === "function" && v.isTrusted() ? v : null; } catch (e) { return null; }
  }

  function readStore() {
    try {
      var raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return null; }
  }

  function writeStore(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
  }

  var data = readStore();
  if (!data) return; // 저장소를 못 쓰는 환경 — app.js 가 알아서 안내한다.
  var changed = false;

  /* ── 1) 키 금고 ── */
  var v = vault();
  if (v) {
    var gemini = "", pat = "";
    try { gemini = String(v.getGeminiKey() || "").trim(); } catch (e) {}
    try { pat = String(v.getGithubPat() || "").trim(); } catch (e) {}
    var s = data.settings && typeof data.settings === "object" ? data.settings : WC.defaultSettings();
    if (gemini && s.geminiKey !== gemini) { s.geminiKey = gemini; changed = true; }
    if (pat && s.ghPat !== pat) { s.ghPat = pat; changed = true; }
    if (changed) data.settings = s;
  }

  /* ── 2) 리더에서 넘어온 글 ── */
  var handed = null;
  try {
    var H = window.YujaHandoff;
    if (H && typeof H.has === "function" && H.has()) {
      var raw = typeof H.consume === "function" ? H.consume() : H.getPayload();
      handed = raw ? JSON.parse(raw) : null;
    }
  } catch (e) { handed = null; }

  /* 브리지가 없을 때(브라우저 미리보기)는 주소 파라미터의 제목·주소만이라도 받는다. */
  try {
    var params = new URLSearchParams(location.search);
    if (params.get("yuja_handoff")) {
      if (!handed && (params.get("yuja_title") || params.get("yuja_url"))) {
        handed = { title: params.get("yuja_title") || "", url: params.get("yuja_url") || "", text: "" };
      }
      // 새로고침 때 같은 글이 다시 들어오지 않게 주소에서 지운다.
      ["yuja_handoff", "yuja_title", "yuja_url"].forEach(function (k) { params.delete(k); });
      var rest = params.toString();
      history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
    }
  } catch (e) {}

  if (handed && (handed.title || handed.url || handed.text)) {
    var text = String(handed.text || "").replace(/\s+/g, " ").trim();
    var item = {
      id: "yuja" + Date.now().toString(36),
      kind: "web",
      source: "유자 허브 리더",
      title: String(handed.title || handed.url || "리더에서 넘긴 글").slice(0, 160),
      snippet: Array.from(text).slice(0, 300).join(""),
      url: /^https?:\/\//i.test(String(handed.url || "")) ? String(handed.url) : "",
      date: new Date().toISOString().slice(0, 10),
      tags: ["리더"],
      saved: true,
      checked: true
    };
    var vaultData = WC.normalizeVault(data.vault);
    vaultData.library = WC.saveToLibrary(vaultData.library, item);
    data.vault = vaultData;
    if (data.session && typeof data.session === "object") {
      data.session.materials = WC.addMaterials(data.session.materials || [], [item]);
    }
    changed = true;
    window.__YUJA_HANDED__ = item.title;
  }

  if (changed) writeStore(data);

  /* ── 3) 화면이 뜬 뒤: 안내 ── */
  function afterLoad() {
    if (window.__YUJA_HANDED__) {
      notice("리더에서 넘긴 「" + window.__YUJA_HANDED__ + "」을(를) 참고 자료와 ★보관함에 넣었어요.");
    }
    var keyInput = document.getElementById("set-gemini");
    if (!keyInput || !window.YujaVault) return;
    var section = keyInput.closest("section") || keyInput.parentNode;
    if (!section || section.querySelector(".yuja-vault-note")) return;
    var box = document.createElement("div");
    box.className = "yuja-vault-note hint";
    box.textContent = "유자 허브에서는 Gemini 키와 GitHub PAT를 앱 설정(키 금고)에서 관리해요. 이 화면을 열 때마다 금고의 키로 채워집니다. ";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn tiny";
    btn.textContent = "유자 허브 설정 열기";
    btn.addEventListener("click", function () {
      try { window.YujaVault.openSettings(); } catch (e) {}
    });
    box.appendChild(btn);
    section.insertBefore(box, section.firstChild ? section.firstChild.nextSibling : null);
  }

  function notice(msg) {
    var d = document.createElement("div");
    d.className = "yuja-notice";
    d.setAttribute("role", "status");
    d.textContent = msg;
    document.body.appendChild(d);
    setTimeout(function () { d.classList.add("out"); }, 4200);
    setTimeout(function () { d.remove(); }, 4600);
  }

  if (document.readyState === "complete") setTimeout(afterLoad, 0);
  else window.addEventListener("load", afterLoad);
})();
