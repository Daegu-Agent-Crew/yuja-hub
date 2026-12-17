#!/usr/bin/env node
/*
 * 글쓰기 슬롯(docs/writer) 브라우저 점검 — CI에서 Chromium으로 돈다.
 *
 *   1) 화면이 오류 없이 뜬다(콘솔 오류 0).
 *   2) 키 금고(YujaVault)의 키가 글쓰기 설정에 채워진다.
 *   3) 리더에서 넘긴 글(YujaHandoff)이 ★보관함에 들어가고 안내가 뜬다.
 *   4) AI 작업 때 진행 창이 단계(일 이름 · Gemini 요청 · HTTP 503 · 다른 모델로 다시 요청 · 답 받음)를 보여 준다.
 *      Gemini 는 실제로 부르지 않고 가짜 응답을 돌려준다.
 *
 * 실행: node tools/writer-smoke/writer-smoke.js   (playwright 와 chromium 필요)
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const DOCS = path.resolve(__dirname, "../../docs");
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log("  ✓ " + name); }
  else { failures.push(name); console.log("  ✗ " + name + (detail ? " — " + detail : "")); }
}

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (p.endsWith("/")) p += "index.html";
      const file = path.join(DOCS, p);
      if (!file.startsWith(DOCS) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

/* 앱이 넣어 주는 두 브리지를 흉내 낸다. */
function bridges(opts) {
  return `
    window.YujaVault = {
      isTrusted: () => true,
      hasKeys: () => ${JSON.stringify(!!opts.key)},
      getGeminiKey: () => ${JSON.stringify(opts.key || "")},
      getGithubPat: () => ${JSON.stringify(opts.pat || "")},
      openSettings: () => { window.__openedSettings = true; },
      version: () => 1
    };
    window.__handoff = ${JSON.stringify(opts.handoff || null)};
    window.YujaHandoff = {
      has: () => !!window.__handoff,
      getPayload: () => window.__handoff ? JSON.stringify(window.__handoff) : "",
      consume: () => { const p = window.__handoff; window.__handoff = null; return p ? JSON.stringify(p) : ""; }
    };`;
}

/* 키가 빠져 있으면 앱이 시작하자마자 설정 화면을 연다(원래 앱과 같은 동작). 점검을 이어 가려면 닫는다. */
async function closeSettingsIfOpen(page) {
  const open = await page.isVisible("#settings-modal:not(.hidden)").catch(() => false);
  if (open) await page.click('[data-close="settings"]');
  return open;
}

async function main() {
  const server = await serve();
  const base = "http://127.0.0.1:" + server.address().port + "/writer/";
  const browser = await chromium.launch();

  /* ── A. 데모(키 없음) + 핸드오프 ── */
  {
    console.log("A. 키 없이(데모) · 리더에서 넘긴 글");
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
    await page.addInitScript(bridges({
      handoff: { title: "리더에서 고른 글", url: "https://example.com/post", text: "본문 일부 ".repeat(100) }
    }));
    await page.goto(base);
    await page.waitForSelector("#home-line");

    const notice = await page.waitForSelector(".yuja-notice", { timeout: 3000 }).then((n) => n.textContent()).catch(() => "");
    check("핸드오프 안내가 뜬다", /리더에서 고른 글/.test(notice), notice);
    check("웹 앱의 💬 피드백 버튼이 없다(앱 버튼과 중복, 이슈 #8)", (await page.$("#btn-feedback")) === null);
    const settingsOpened = await closeSettingsIfOpen(page);
    check("키가 없으면 설정 화면이 열리고 금고 안내가 붙는다", !settingsOpened || await page.$(".yuja-vault-note") !== null);
    const lib = await page.evaluate(() => {
      const d = JSON.parse(localStorage.getItem(window.WC.LS_KEY) || "{}");
      return (d.vault && d.vault.library) || [];
    });
    check("넘긴 글이 ★보관함에 들어간다", lib.some((m) => m.title === "리더에서 고른 글" && m.url === "https://example.com/post"));
    check("자료 요약은 300자 안", lib.every((m) => (m.snippet || "").length <= 300));

    await page.fill("#home-line", "오늘 배운 것");
    await page.click("#home-go");
    await page.waitForSelector("#ai-progress.show", { timeout: 5000 });
    const text = await page.textContent("#ai-progress");
    check("진행 창에 일 이름이 보인다(맥락 모으기)", /내 맥락 모으기/.test(text), text);
    await page.waitForFunction(() => /목차 세우기/.test(document.querySelector("#ai-progress").textContent), null, { timeout: 5000 })
      .then(() => check("진행 창에 목차 세우기 단계", true))
      .catch(() => check("진행 창에 목차 세우기 단계", false));
    await page.waitForFunction(() => /끝났어요/.test(document.querySelector("#ai-progress").textContent), null, { timeout: 8000 })
      .then(() => check("끝나면 ‘끝났어요’와 걸린 시간", true))
      .catch(async () => check("끝나면 ‘끝났어요’와 걸린 시간", false, await page.textContent("#ai-progress")));
    const demoMark = await page.textContent("#ai-progress");
    check("데모는 ‘AI 호출 없음’으로 표시", /데모\(AI 호출 없음\)/.test(demoMark), demoMark);
    check("콘솔 오류 없음", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }

  /* ── B. 키 있음 · Gemini 503 → 다른 모델 ── */
  {
    console.log("B. 키 금고 키 · Gemini 단계 표시");
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|generativelanguage\.googleapis\.com)/, (route) => route.abort());
    let calls = 0;
    await ctx.route(/generativelanguage\.googleapis\.com/, async (route) => {
      calls++;
      if (calls === 1) {
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { message: "overloaded", status: "UNAVAILABLE" } }) });
        return;
      }
      await new Promise((r) => setTimeout(r, 1200));
      const outline = { angle: "배운 것 정리", sections: [{ heading: "처음", brief: "시작" }, { heading: "가운데", brief: "본론" }, { heading: "끝", brief: "정리" }], titles: ["오늘 배운 것"] };
      await route.fulfill({
        status: 200, contentType: "application/json",
        body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(outline) }] }, finishReason: "STOP" }], usageMetadata: { candidatesTokenCount: 42 } })
      });
    });
    await page.addInitScript(bridges({ key: "test-gemini-key", pat: "test-pat" }));
    await page.goto(base);
    await page.waitForSelector("#home-line");

    const settings = await page.evaluate(() => JSON.parse(localStorage.getItem(window.WC.LS_KEY) || "{}").settings || {});
    check("금고의 Gemini 키가 설정에 채워진다", settings.geminiKey === "test-gemini-key");
    check("금고의 GitHub PAT가 설정에 채워진다", settings.ghPat === "test-pat");

    check("두 키가 다 있으면 설정 화면이 열리지 않는다", !(await closeSettingsIfOpen(page)));
    await page.fill("#home-line", "오늘 배운 것");
    await page.click("#home-go");
    await page.waitForSelector("#ai-progress.show", { timeout: 5000 });
    await page.waitForFunction(() => /Gemini에 요청 보냄/.test(document.querySelector("#ai-progress").textContent), null, { timeout: 8000 })
      .then(() => check("‘Gemini에 요청 보냄 · 모델’ 단계", true))
      .catch(async () => check("‘Gemini에 요청 보냄 · 모델’ 단계", false, await page.textContent("#ai-progress")));
    await page.waitForFunction(() => /HTTP 503/.test(document.querySelector("#ai-progress").textContent), null, { timeout: 8000 })
      .then(() => check("503이면 ‘HTTP 503 · 서버 혼잡’으로 표시", true))
      .catch(async () => check("503이면 ‘HTTP 503 · 서버 혼잡’으로 표시", false, await page.textContent("#ai-progress")));
    await page.waitForFunction(() => /다른 모델로 다시 요청/.test(document.querySelector("#ai-progress").textContent), null, { timeout: 8000 })
      .then(() => check("대체 모델로 넘어가는 단계", true))
      .catch(async () => check("대체 모델로 넘어가는 단계", false, await page.textContent("#ai-progress")));
    await page.waitForFunction(() => /답 받음/.test(document.querySelector("#ai-progress").textContent), null, { timeout: 10000 })
      .then(() => check("‘답 받음 · 글자 수’ 표시", true))
      .catch(async () => check("‘답 받음 · 글자 수’ 표시", false, await page.textContent("#ai-progress")));
    const ticking = await page.evaluate(() => /\d+초/.test(document.querySelector("#ai-progress").textContent));
    check("단계마다 초가 보인다", ticking);
    check("페이지 오류 없음", errors.length === 0, errors.join(" | "));

    await page.screenshot({ path: path.resolve(__dirname, "writer-progress.png") }).catch(() => {});
    await ctx.close();
  }

  await browser.close();
  server.close();
  console.log("\n" + pass + "개 통과, " + failures.length + "개 실패");
  if (failures.length) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
