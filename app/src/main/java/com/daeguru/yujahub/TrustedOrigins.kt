package com.daeguru.yujahub

/**
 * 금고·핸드오프 브리지를 **어느 화면에 열어 줄지** 정하는 규칙 (v1.0).
 *
 * 앱 안의 WebView는 크루의 GitHub Pages만 열지만, 페이지 안에서 다른 사이트로 넘어가는 링크가
 * 있을 수 있다. 그때 금고의 키가 엉뚱한 사이트의 `window.YujaVault.getGeminiKey()`로 새어 나가면
 * 안 되므로, 브리지는 **호출되는 순간의 URL**을 보고 믿을 수 있는 출처일 때만 값을 돌려준다.
 *
 * 믿는 출처(브리프 고정값):
 *  - `daegu-agent-crew.github.io` — 크루의 모든 GitHub Pages
 *  - `sfex11.github.io` — 사용자 개인 Pages
 *  - `file://` — 앱에 넣어 둔 로컬 문서
 *  - `localhost` (127.0.0.1, 10.0.2.2 포함) — 개발용 로컬 서버
 *
 * Android 클래스에 기대지 않는 순수 Kotlin이라 단위 테스트로 바로 검증한다.
 */
object TrustedOrigins {

    val HOSTS: List<String> = listOf(
        "daegu-agent-crew.github.io",
        "sfex11.github.io"
    )

    private val LOCAL_HOSTS = setOf("localhost", "127.0.0.1", "::1", "10.0.2.2")

    /** 이 URL의 화면에 키·핸드오프를 넘겨도 되는지. */
    fun isTrusted(url: String?): Boolean {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty()) return false
        if (raw.startsWith("about:", ignoreCase = true)) return false
        if (raw.startsWith("file://", ignoreCase = true)) return true

        val uri = try {
            java.net.URI(raw)
        } catch (e: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "http" && scheme != "https") return false
        val host = uri.host?.lowercase() ?: return false
        if (host in LOCAL_HOSTS) return true
        return HOSTS.any { host == it }
    }

    /** 화면에 보여 줄 출처 이름(없으면 null). */
    fun describe(url: String?): String? {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty()) return null
        if (raw.startsWith("file://", ignoreCase = true)) return "file://"
        val host = try {
            java.net.URI(raw).host?.lowercase()
        } catch (e: Exception) {
            null
        } ?: return null
        return host
    }
}
