package com.daeguru.yujahub

import android.os.Looper
import android.webkit.WebView
import java.util.Collections
import java.util.WeakHashMap

/**
 * WebView별 현재 주소 캐시 (v1.0.1).
 *
 * `@JavascriptInterface` 메서드는 UI 스레드가 아니라 WebView가 만든 `JavaBridge` 스레드에서
 * 실행된다. 그 스레드에서 `WebView.getUrl()`을 부르면
 * `RuntimeException: A WebView method was called on thread 'JavaBridge'`가 나고, 그 예외를
 * 감싸 null을 돌려주면 [TrustedOrigins]가 모든 화면을 "믿지 않는 출처"로 보고 금고의 키를
 * 주지 않는다(실제 기기에서 `YujaVault.hasKeys()`가 false로 나오던 원인).
 *
 * 그래서 주소는 **UI 스레드에서만** WebView에 물어 보고, 그 값을 여기 캐시에 남겨 브리지가
 * 어느 스레드에서 물어도 같은 답을 받게 한다. 캐시는 `loadUrl`·`onPageStarted`·
 * `doUpdateVisitedHistory`·`onPageFinished` 시점에 UI 스레드가 갱신한다.
 */
class WebUrlTracker(
    /** 지금 이 스레드가 UI 스레드인지 — 테스트에서 바꿔 끼운다. */
    private val onMainThread: () -> Boolean = { Looper.myLooper() == Looper.getMainLooper() },
    /** UI 스레드에서 WebView가 실제로 열고 있는 주소 — 테스트에서 바꿔 끼운다. */
    private val readLive: (WebView) -> String? = { web ->
        try {
            web.url
        } catch (e: Exception) {
            null
        }
    }
) {

    /** 화면을 버리면 캐시도 함께 사라지도록 WebView는 약하게 잡는다. */
    private val urls: MutableMap<WebView, String> = Collections.synchronizedMap(WeakHashMap())

    /** UI 스레드의 콜백이 최신 주소를 남긴다. 빈 값은 무시해 마지막으로 알던 주소를 지키다. */
    fun track(web: WebView?, url: String?) {
        if (web == null || url.isNullOrBlank()) return
        urls[web] = url
    }

    /**
     * 이 WebView가 열고 있는 주소.
     *
     * UI 스레드면 WebView에 직접 물어 최신 값을 캐시에도 남기고, 다른 스레드(JavaBridge)면
     * 캐시만 읽는다 — 백그라운드 스레드에서 WebView 메서드를 부르지 않는다.
     * 캐시가 비어 있으면 null을 돌려준다(모르는 출처는 믿지 않는 쪽으로 떨어진다).
     */
    fun current(web: WebView?): String? {
        if (web == null) return null
        if (!onMainThread()) return urls[web]
        val live = readLive(web)?.takeIf { it.isNotBlank() }
        if (live != null) {
            urls[web] = live
            return live
        }
        return urls[web]
    }

    /** 렌더 프로세스가 죽어 WebView를 새로 만들 때 옛 항목을 지운다. */
    fun forget(web: WebView?) {
        if (web != null) urls.remove(web)
    }
}
