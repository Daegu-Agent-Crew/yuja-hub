package com.daeguru.yujahub

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface

/**
 * 페이지에 노출하는 `window.YujaVault` 브리지 (v1.0 1번 기능).
 *
 * 앱 안의 웹 화면(글쓰기 앱 등)이 자기 설정 화면에 키를 다시 넣지 않아도 되도록, 금고의 값을
 * 읽어 갈 수 있게 한다. 다만 아무 화면에나 열어 주면 안 되므로 **호출되는 순간의 URL**을
 * [TrustedOrigins]로 검사해, 믿는 출처일 때만 값을 돌려준다.
 *
 * 페이지 쪽 사용 예:
 * ```js
 * if (window.YujaVault && window.YujaVault.hasKeys()) {
 *   const key = window.YujaVault.getGeminiKey();
 * }
 * window.YujaVault.openSettings();   // 네이티브 설정 화면 열기
 * ```
 */
class VaultBridge(
    private val vault: KeyVault,
    /** 지금 이 브리지가 붙은 WebView가 열고 있는 주소. */
    private val currentUrl: () -> String?,
    /** 설정 화면을 여는 동작(액티비티가 넘긴다) — 아래 [openSettings]와 이름이 겹치지 않게 둔다. */
    private val openSettingsScreen: () -> Unit,
    /** UI 스레드로 넘기는 방법 — 테스트에서는 바로 실행하도록 바꿔 끼운다. */
    private val post: (Runnable) -> Unit = { runnable -> Handler(Looper.getMainLooper()).post(runnable) }
) {

    /** 믿는 출처의 화면인지 — 페이지가 스스로 확인할 수 있게 노출한다. */
    @JavascriptInterface
    fun isTrusted(): Boolean = TrustedOrigins.isTrusted(currentUrl())

    @JavascriptInterface
    fun hasKeys(): Boolean = isTrusted() && vault.hasKeys()

    @JavascriptInterface
    fun hasGeminiKey(): Boolean = isTrusted() && vault.hasGeminiKey()

    @JavascriptInterface
    fun hasGithubPat(): Boolean = isTrusted() && vault.hasGithubPat()

    /** 금고의 Gemini 키. 믿는 출처가 아니면 빈 문자열. */
    @JavascriptInterface
    fun getGeminiKey(): String = if (isTrusted()) vault.geminiKey().orEmpty() else ""

    /** 금고의 GitHub PAT. 믿는 출처가 아니면 빈 문자열. */
    @JavascriptInterface
    fun getGithubPat(): String = if (isTrusted()) vault.githubPat().orEmpty() else ""

    /** 네이티브 설정(키 금고) 화면을 연다 — JS 브리지는 UI 스레드가 아니므로 옮겨서 띄운다. */
    @JavascriptInterface
    fun openSettings() {
        if (!isTrusted()) return
        post { openSettingsScreen() }
    }

    /** 브리지 규약 버전 — 나중에 페이지가 기능 유무를 확인할 때 쓴다. */
    @JavascriptInterface
    fun version(): Int = 1

    companion object {
        /** WebView에 붙일 때 쓰는 이름 — 페이지에서는 `window.YujaVault`. */
        const val NAME = "YujaVault"
    }
}
