package com.daeguru.yujahub

import android.content.Context
import android.content.SharedPreferences
import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * 리더에서 보던 글을 글쓰기 앱으로 넘기는 값 (v1.0 3번 기능 — 원터치 "이 글로 글쓰기").
 *
 * - [title] 그 화면의 제목
 * - [url] 그 화면의 주소(쿼리·프래그먼트까지)
 * - [text] 본문에서 모은 글(공백을 정리해 [MAX_TEXT]자까지)
 */
data class HandoffPayload(
    val title: String,
    val url: String,
    val text: String,
    val capturedAt: Long = 0L
) {

    /** 글쓰기 앱에 참고자료로 넣을 요약 — 제목 줄 + 주소 + 앞부분. */
    fun reference(maxChars: Int = REFERENCE_CHARS): String {
        val head = title.trim().ifEmpty { url.trim() }
        val body = text.trim().let { if (it.length > maxChars) it.take(maxChars).trimEnd() + "…" else it }
        return buildString {
            append("참고: ").append(head)
            if (url.isNotBlank()) append(" (").append(url.trim()).append(")")
            if (body.isNotEmpty()) {
                append("\n\n").append(body)
            }
        }
    }

    /** 글쓰기 앱의 "한 줄 주제" 칸에 넣을 한 줄. */
    fun topicLine(maxChars: Int = TOPIC_CHARS): String {
        val head = title.trim().ifEmpty { url.trim() }
        val clipped = if (head.length > maxChars) head.take(maxChars).trimEnd() + "…" else head
        return "이 글 참고해서 쓰기 — $clipped"
    }

    fun toJson(): JSONObject = JSONObject()
        .put("title", title)
        .put("url", url)
        .put("text", text)
        .put("capturedAt", capturedAt)

    fun toJsonString(): String = toJson().toString()

    companion object {
        const val MAX_TEXT = 12_000
        const val REFERENCE_CHARS = 1_200
        const val TOPIC_CHARS = 70

        /** 빈 값으로 만든 payload인지 — 이 경우 핸드오프를 보내지 않는다. */
        fun isBlank(title: String?, url: String?, text: String?): Boolean =
            title.isNullOrBlank() && url.isNullOrBlank() && text.isNullOrBlank()

        fun fromJson(json: String?): HandoffPayload? {
            val raw = json?.trim().orEmpty()
            if (raw.isEmpty()) return null
            return try {
                val o = JSONObject(raw)
                val payload = HandoffPayload(
                    title = o.optString("title").orEmpty(),
                    url = o.optString("url").orEmpty(),
                    text = o.optString("text").orEmpty(),
                    capturedAt = o.optLong("capturedAt", 0L)
                )
                if (isBlank(payload.title, payload.url, payload.text)) null else payload
            } catch (e: Exception) {
                null
            }
        }

        /**
         * `WebView.evaluateJavascript`가 돌려준 값을 payload로 바꾼다.
         *
         * evaluateJavascript의 결과는 **JSON 문자열로 한 번 더 감싸져** 온다(`"{\"title\":…}"`).
         * 그래서 문자열 리터럴이면 한 겹을 벗겨 낸 뒤 파싱한다. `null`·`undefined`·빈 값은 null.
         */
        fun fromEvaluateResult(result: String?): HandoffPayload? {
            val raw = result?.trim().orEmpty()
            if (raw.isEmpty() || raw == "null" || raw == "undefined") return null
            val unwrapped = if (raw.startsWith("\"") && raw.endsWith("\"") && raw.length > 1) {
                try {
                    JSONObject("{\"v\":$raw}").optString("v")
                } catch (e: Exception) {
                    raw
                }
            } else {
                raw
            }
            return fromJson(unwrapped)
        }

        /** 공백을 한 칸으로 정리하고 길이를 자른다(제목·본문 공통). */
        fun normalize(text: String?, maxChars: Int = MAX_TEXT): String {
            val cleaned = text.orEmpty().replace(Regex("\\s+"), " ").trim()
            return if (cleaned.length > maxChars) cleaned.take(maxChars) else cleaned
        }
    }
}

/**
 * 마지막으로 넘긴 핸드오프를 들고 있는 곳.
 *
 * 글쓰기 WebView가 아직 로드되기 전에 값을 넣어 두고, 페이지가 로드된 뒤 브리지·`localStorage`·
 * 주입 스크립트 세 경로로 같은 값을 받게 한다. 앱을 껐다 켜도 마지막 값이 남도록
 * [SharedPreferences]에도 저장한다.
 */
class HandoffStore(private val prefs: SharedPreferences?) {

    @Volatile
    private var current: HandoffPayload? = prefs?.getString(KEY_PAYLOAD, null)?.let(HandoffPayload::fromJson)

    fun get(): HandoffPayload? = current

    fun save(payload: HandoffPayload) {
        current = payload
        prefs?.edit()?.putString(KEY_PAYLOAD, payload.toJsonString())?.apply()
    }

    fun clear() {
        current = null
        prefs?.edit()?.remove(KEY_PAYLOAD)?.apply()
    }

    companion object {
        const val PREFS = "yuja_hub_handoff"
        const val KEY_PAYLOAD = "last_payload"
        /** 글쓰기 페이지가 읽어 가는 `localStorage` 키. */
        const val LOCAL_KEY = "yuja:handoff"

        fun create(context: Context): HandoffStore =
            HandoffStore(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE))

        /** 저장소 없이(테스트·메모리 전용). */
        fun inMemory(): HandoffStore = HandoffStore(null)
    }
}

/**
 * 글쓰기 페이지에 노출하는 `window.YujaHandoff` 브리지.
 *
 * 앱은 글쓰기 화면을 열기 전에 [HandoffStore]에 값을 넣고, 페이지는 준비되는 대로
 *   `window.YujaHandoff.has()` → `window.YujaHandoff.getPayload()` (JSON 문자열)
 * 로 읽어 간다. 금고와 같은 출처 게이트([TrustedOrigins])를 지난다.
 */
class HandoffBridge(
    private val store: HandoffStore,
    private val currentUrl: () -> String?
) {

    private fun trusted(): Boolean = TrustedOrigins.isTrusted(currentUrl())

    @JavascriptInterface
    fun has(): Boolean = trusted() && store.get() != null

    /** 보낸 글 전문(JSON 문자열). 없거나 믿을 수 없는 출처면 빈 문자열. */
    @JavascriptInterface
    fun getPayload(): String = if (trusted()) store.get()?.toJsonString().orEmpty() else ""

    @JavascriptInterface
    fun getTitle(): String = if (trusted()) store.get()?.title.orEmpty() else ""

    @JavascriptInterface
    fun getUrl(): String = if (trusted()) store.get()?.url.orEmpty() else ""

    @JavascriptInterface
    fun getText(): String = if (trusted()) store.get()?.text.orEmpty() else ""

    /** 한 번 읽고 비운다 — 같은 글이 다음 화면에 다시 붙지 않게. */
    @JavascriptInterface
    fun consume(): String {
        if (!trusted()) return ""
        val payload = store.get() ?: return ""
        store.clear()
        return payload.toJsonString()
    }

    companion object {
        /** WebView에 붙일 때 쓰는 이름 — 글쓰기 페이지에서 `window.YujaHandoff`. */
        const val NAME = "YujaHandoff"
    }
}

/**
 * 페이지에서 `{title, url, text}`를 캐내는 JS (v1.0 3번 기능).
 *
 * 본문은 `article` → `main` → `[role=main]` → `body` 순서로 고른다. 크루 사이트는 대부분
 * `article`이나 `main`에 본문을 넣으므로, 메뉴·탭 글자가 본문에 섞이지 않는다.
 * 결과는 JSON 문자열 하나 — [HandoffPayload.fromEvaluateResult]가 그대로 받는다.
 */
object HandoffExtractor {

    const val JS: String = """
        (function () {
          try {
            function pick(sel) {
              var el = document.querySelector(sel);
              return el ? (el.innerText || el.textContent || '') : '';
            }
            var main = pick('article') || pick('main') || pick('[role=main]') || '';
            var body = document.body ? (document.body.innerText || document.body.textContent || '') : '';
            var text = (main && main.trim().length >= 80) ? main : body;
            text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, ${HandoffPayload.MAX_TEXT});
            return JSON.stringify({
              title: String(document.title || '').replace(/\s+/g, ' ').trim().slice(0, 300),
              url: String(location.href || ''),
              text: text,
              capturedAt: Date.now()
            });
          } catch (e) {
            return JSON.stringify({ title: '', url: String(location.href || ''), text: '', error: String(e) });
          }
        })()
    """

    /**
     * 글쓰기 페이지가 로드된 뒤 넣는 스크립트 — `localStorage`와 이벤트로도 같은 값을 받게 하고,
     * 한 줄 주제 칸이 비어 있으면 참고자료 한 줄을 채워 둔다.
     */
    fun deliverScript(payload: HandoffPayload, localKey: String = HandoffStore.LOCAL_KEY): String {
        val json = payload.toJsonString()
        val topic = payload.topicLine()
        return """
            (function () {
              try {
                var data = $json;
                try { localStorage.setItem('$localKey', JSON.stringify(data)); } catch (e) {}
                try { window.__YUJA_HANDOFF__ = data; } catch (e) {}
                try {
                  document.dispatchEvent(new CustomEvent('yuja-handoff', { detail: data }));
                } catch (e) {}
                try {
                  var el = document.querySelector('#home-line, textarea, input[type=text]');
                  if (el && !el.value) {
                    el.value = ${jsString(topic)};
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                } catch (e) {}
                return 'ok';
              } catch (e) { return 'err:' + String(e); }
            })()
        """
    }

    /** JS 문자열 리터럴로 안전하게 감싼다. */
    fun jsString(value: String): String =
        "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\r", "") + "\""
}
