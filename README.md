# 🧩 유자 허브 (yuja-hub)

대구루 리더 · AI 글쓰기 · 게임 · 앞으로 만들 앱을 **하나의 껍데기**에서 여는 통합 안드로이드 셸.
APK는 하나만 깔고, 새 앱은 **`docs/registry.json` 한 줄**로 추가한다.

- 패키지: `com.daeguru.yujahub` · 앱 이름: **유자 허브** · 최소 Android 8.0(API 26)
- 현재 버전: **v1.1.0** (`versionCode 3`) — 하단 탭 줄을 없애고 상단 툴바·⋮ 메뉴로 이동, 리더 쪽 사라진 기능 복원
- 릴리스: <https://github.com/Daegu-Agent-Crew/yuja-hub/releases/latest>
- 앱 목록(레지스트리): <https://daegu-agent-crew.github.io/yuja-hub/registry.json>
- 랜딩 페이지: <https://daegu-agent-crew.github.io/yuja-hub/>

## 무엇이 들어 있나

### 1. 통합 키 금고 — 한 번 넣고 모든 앱이 쓴다

| 어디 | 무엇 |
| --- | --- |
| 앱 설정 화면 | Gemini API 키 · GitHub PAT를 넣는 네이티브 화면 (`SettingsActivity`) |
| 저장 방식 | `EncryptedSharedPreferences` (Android Keystore, AES-256) |
| 웹 화면 접근 | `window.YujaVault` — `hasKeys()`, `getGeminiKey()`, `getGithubPat()`, `openSettings()` |
| 출처 게이트 | `daegu-agent-crew.github.io`, `sfex11.github.io`, `file://`, `localhost`(127.0.0.1·10.0.2.2) 에서만 값이 나간다 (`TrustedOrigins`) |

- Keystore를 쓸 수 없는 기기·에뮬레이터에서는 기기 전용 비공개 저장소로 내려가고, 설정 화면이 그 사실을 알려 준다.
- 키 전문은 화면에 다시 보여 주지 않는다(끝 4자리만) — 화면 캡처로 새지 않게.
- 앱은 금고를 **하나만** 연다(`KeyVault.get`) — 화면마다 새로 열면 저장값이 늦게 보이기 때문.

```js
// 앱 안의 웹 화면에서
if (window.YujaVault.hasKeys()) {
  const key = window.YujaVault.getGeminiKey();
}
window.YujaVault.openSettings();   // 네이티브 설정 화면 열기
```

### 2. 동적 미니앱 레지스트리 — APK 없이 앱 추가

홈 탭 카드는 `docs/registry.json`(GitHub Pages)에서 받아 그린다. 받기 순서:

1. `https://daegu-agent-crew.github.io/yuja-hub/registry.json` (방금 받은 것 → 저장)
2. 지난번 사본(`SharedPreferences` 캐시)
3. 앱에 넣어 둔 기본 목록 `app/src/main/assets/registry_fallback.json`

```json
{
  "apps": [
    { "id": "writer", "emoji": "✍️", "title": "AI와 글쓰기", "subtitle": "…",
      "url": "https://daegu-agent-crew.github.io/yuja-hub/writer/",
      "repo": "yuja-hub", "slot": "writer", "kind": "writer", "featured": true },
    { "id": "reader", "emoji": "📖", "title": "리더", "url": "https://…/sf-daily/",
      "kind": "group", "children": [ { "id": "sf", "title": "SF 데일리", "url": "https://…" } ] }
  ]
}
```

- `slot`: `reader`(리더 WebView) 또는 `writer`(글쓰기 WebView)
- `kind`: `app`(카드) · `game`(몰입 모드 행) · `writer`(글쓰기 카드) · `group`(하위 화면 묶음)
- `detailPathPrefix`(선택): 이 경로 아래는 상세 화면 — ← 한 번이면 그 앱의 첫 화면(목록)으로 나간다(예: 논문 덱).
- 항목 하나가 깨져도 그 항목만 건너뛰고 나머지는 그대로 뜬다(`RegistryParser`).

**새 앱을 추가하려면** `docs/registry.json`에 한 칸을 넣고 `main`에 푸시하면 끝.
앱을 다시 빌드·배포할 필요가 없고, 앱을 열 때 새 목록을 받아 간다.
홈(앱 목록)에서 툴바 **새로고침**을 누르면 즉시 다시 받는다. 레지스트리 주소는 설정 화면에서 열 수 있다.

### 3. 리더 → 글쓰기 원터치 — 「📎 이 글 들고 글쓰기」

리더에서 글을 보다가 ⋮ 메뉴(리더 화면에서만 보임)나 화면 정보 시트에서 **「📎 이 글 들고 글쓰기」**를 누르면,
지금 화면의 `{title, url, text}`를 캐내 글쓰기 슬롯으로 넘긴다.

넘기는 경로를 네 개 준비해 두었다 — 어느 앱이든 하나만 읽으면 된다.

| 경로 | 형태 |
| --- | --- |
| 주소 파라미터 | `…/writer/?yuja_handoff=1&yuja_title=…&yuja_url=…` |
| JS 브리지 | `window.YujaHandoff.has()` · `getPayload()` · `getTitle()` · `getText()` · `consume()` |
| 저장소 | `localStorage['yuja:handoff']` |
| 이벤트/주입 | `window.__YUJA_HANDOFF__`, `document`의 `yuja-handoff` 이벤트, 한 줄 주제 칸 자동 채움 |

본문은 `article` → `main` → `[role=main]` → `body` 순서로 고르고, 공백을 정리해 12,000자까지 담는다.

### 4. 화면 이동 (v1.1)

하단 홈·리더·글쓰기 탭 줄(68dp)을 없애고 읽고 쓰는 칸을 넓혔다.

| 어디 | 무엇 |
| --- | --- |
| 상단 툴바 | **←** · 제목 · **⌂ 홈**(앱 목록) · **⤒ 이 화면 처음**(지금 연 앱의 첫 화면) · **새로고침** |
| ⋮ 메뉴 맨 위 | **「✍️ 글쓰기」** — 어느 화면에서나, 쓰던 글 그대로(새로 불러오지 않음) |
| ⋮ 두 번째 | **「📎 이 글 들고 글쓰기」** — 리더 화면에서만 |
| 리더 | 홈 카드로 연다. 이미 열려 있는 앱의 카드를 다시 누르면 보던 자리로 돌아간다 |
| ← / 뒤로가기 | 앱 안에서 뒤로 → 앱 첫 화면 → 홈(앱 목록) → 앱 닫기. 논문 덱 안에서는 곧장 목록 |

- 상단 주소 줄은 기본 숨김 — 설정 화면 「상단 주소 줄 보기」로 켠다. 주소는 제목을 눌러도 볼 수 있다.
- 키보드가 올라오면 피드백 버튼을 숨긴다.

### 5. 대구루 리더(v1.6)에서 물려받은 셸 기능

- 탭마다 WebView를 미리 만들어 읽던 위치 유지, 해시·SPA 이동까지 따라가는 **상단 주소 줄**(v1.1부터 기본 숨김)
- 상단 제목·주소를 누르면 **화면 정보 시트** (전체 제목·전체 주소·저장소·주소 복사·외부 브라우저)
- **끌어 옮기는 피드백 버튼** (`FabDrag`/`FabDragger`, 위치 기억)
- URL로 저장소를 알아내는 **GitHub 이슈·공개 게시판 피드백** (`RepoResolver`)
- 게임 URL은 상·하단 바를 숨긴 **몰입 모드** (`GameMode`)

## 빌드

```bash
# JDK 17 · Android SDK 34 · Gradle 8.7
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew testDebugUnitTest assembleDebug
```

- 서명: `~/.android/debug.keystore`(없으면 새로 만들어 **같은 키를 계속 쓴다**)
- 산출물: `app/build/outputs/apk/debug/app-debug.apk`

GitHub Actions:

- `.github/workflows/android-ci.yml` — PR마다 단위 테스트와 디버그 APK 빌드.
- `.github/workflows/build-apk.yml` — `main`에 푸시될 때 테스트·빌드 후 `latest-debug` 릴리스에 APK를 올린다(수동 실행도 됨).
- 러너는 매번 새 디버그 키를 만든다. 휴대폰에 깔린 앱 위로 업데이트 설치가 되게 하려면 쓰던
  `debug.keystore`를 base64로 바꿔 저장소 시크릿 `DEBUG_KEYSTORE_BASE64`에 넣는다(`base64 -w0 ~/.android/debug.keystore`).

## 테스트

| 파일 | 확인하는 것 |
| --- | --- |
| `TrustedOriginsTest` | 금고·핸드오프 브리지가 열리는 출처 / 막히는 출처 |
| `KeyVaultTest` | 저장·삭제·공백 처리·저장 방식 보고 |
| `VaultBridgeTest` | `window.YujaVault` 값 노출, 출처가 바뀌면 차단, 설정 열기(UI 스레드) |
| `RegistryTest` | 기본 레지스트리 해석, 리더/글쓰기 슬롯, 게임 판정, 깨진 항목 건너뛰기 |
| `RegistryLoaderTest` | 받기 → 사본 → 기본 목록 되돌림 순서 |
| `HandoffTest` | payload JSON·evaluateJavascript 결과 벗기기·주소 파라미터·주입 스크립트 |
| `HandoffBridgeTest` | `window.YujaHandoff` 게이트, `consume()` 후 비움 |
| `HomeLauncherTest` | 홈 카드 렌더, 카드 → 슬롯 이동, 게임 → 몰입 모드, 툴바·⋮ 이동, 보던 자리 유지, 논문 덱 ← |
| `PageInfoHandoffTest` | 「📎 이 글 들고 글쓰기」·「✍️ 글쓰기」 노출 규칙(시트·⋮ 메뉴) |
| `AppUrlsTest` | 이미 열린 앱인지·상세 화면인지 주소 판정 |
| `SettingsScreenTest` | 설정 화면 저장·끝 4자리 표시·모두 삭제 |
| `ImmersiveModeTest` · `RepoResolverTest` · `GameModeTest` · `FabDragTest` · `ScreenInfoTest` | 리더에서 물려받은 셸 기능 회귀 |

## 구조

```
app/src/main/java/com/daeguru/yujahub/
  MainActivity.kt      셸 본체 — 탭·주소 줄·화면 정보·피드백·몰입·핸드오프
  SettingsActivity.kt  키 금고 설정(네이티브)
  Tabs.kt              슬롯 3칸(홈·리더·글쓰기)과 기본 주소
  Registry.kt          레지스트리 모델·파서·로더(받기/사본/기본)
  HubLauncherView.kt   홈 카드 런처(레지스트리로 그림)
  AppUrls.kt           이미 열린 앱인지·상세 화면인지 주소 판정(v1.1)
  DisplayPrefs.kt      화면 설정(상단 주소 줄 보기)(v1.1)
  KeyVault.kt          금고(EncryptedSharedPreferences + 대체 저장소)
  VaultBridge.kt       window.YujaVault
  Handoff.kt           핸드오프 값·저장소·브리지·추출 JS
  TrustedOrigins.kt    출처 게이트
  FabDrag/FabDragger   끌어 옮기는 피드백 버튼
  RepoResolver/GameMode/ScreenInfo/GitHubIssues
docs/registry.json     앱 목록(여기가 앱의 홈 화면 재료)
docs/index.html        랜딩 페이지
docs/writer/           글쓰기 슬롯 — 「AI와 글쓰기 심플」 v3.4.1 화면 + 유자 허브 연결
  src/ai-progress.js   AI 작업 진행 창(일 이름 · Gemini 요청 · 503/대체 모델 · 답 받음 · 초)
  src/yuja-bridge.js   키 금고 → 설정, 리더에서 넘긴 글 → 참고 자료·★보관함
tools/writer-smoke/    글쓰기 슬롯 브라우저 점검(CI: writer-web.yml)
```

## 다음 후보

- 글쓰기 슬롯의 안드로이드 전용 기능(음성 입력, 앱 웹 검색, 원문 자동 읽기, 파일 저장·공유, 화면 캡처) 브리지
- 앱마다 WebView를 따로 두어 여러 앱의 읽던 위치를 모두 지키기
- 스크롤하면 툴바 접기
- 레지스트리에 `loginRequired`·`badge` 색 등 표시 규칙 추가
- 핸드오프 이력(최근 5건) 보관과 골라 쓰기
