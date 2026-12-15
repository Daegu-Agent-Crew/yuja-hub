package com.daeguru.yujahub

import android.os.Looper
import android.webkit.WebView
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * v1.0.1 — `JavaBridge` 스레드에서도 금고·핸드오프 브리지가 출처를 맞게 판정하는지.
 *
 * 실제 기기에서 `@JavascriptInterface` 메서드는 UI 스레드가 아닌 `JavaBridge` 스레드에서 불린다.
 * 그 스레드에서 `WebView.getUrl()`을 부르면
 * `RuntimeException: A WebView method was called on thread 'JavaBridge'`가 나고, 예외를 감싸 null을
 * 돌려주면 [TrustedOrigins]가 늘 false를 내 금고의 키가 나가지 않았다. 단위 테스트(Robolectric)는
 * 스레드 제약을 강제하지 않아 v1.0의 코드도 통과했으므로, 여기서는 **백그라운드 스레드에서
 * WebView를 읽으려 하면 예외를 던지는** 가짜 읽기로 그 제약을 재현한다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class WebUrlTrackerTest {

    private val trustedUrl = "https://daegu-agent-crew.github.io/yuja-hub/writer/"
    private val untrustedUrl = "https://evil.example.com/"

    private val vault = KeyVault(
        MemorySecretStore(
            mapOf(
                KeyVault.KEY_GEMINI to "AIza-vault-key",
                KeyVault.KEY_GITHUB_PAT to "ghp_vault_pat"
            )
        ),
        encrypted = true
    )

    private fun webView(): WebView = WebView(ApplicationProvider.getApplicationContext())

    private fun onWorker(block: () -> Unit) {
        var failure: Throwable? = null
        val thread = Thread {
            try {
                block()
            } catch (e: Throwable) {
                failure = e
            }
        }
        thread.start()
        thread.join(5_000)
        failure?.let { throw it }
    }

    /** 실제 기기의 WebView처럼, UI 스레드가 아니면 메서드 호출을 거부하는 읽기. */
    private fun strictRead(): Pair<(WebView) -> String?, () -> Int> {
        var reads = 0
        val read: (WebView) -> String? = { web ->
            reads++
            if (Looper.myLooper() != Looper.getMainLooper()) {
                throw RuntimeException("A WebView method was called on thread 'JavaBridge'")
            }
            web.url
        }
        return read to { reads }
    }

    @Test
    fun backgroundThreadReadsTheCacheAndNeverTouchesTheWebView() {
        val (read, reads) = strictRead()
        val tracker = WebUrlTracker(readLive = read)
        val web = webView()
        tracker.track(web, trustedUrl)

        var url: String? = null
        var error: Throwable? = null
        onWorker {
            try {
                url = tracker.current(web)
            } catch (e: Throwable) {
                error = e
            }
        }
        assertNull("백그라운드 스레드에서 WebView를 건드리면 안 된다: $error", error)
        assertEquals(trustedUrl, url)
        assertEquals("백그라운드 스레드에서는 WebView를 읽지 않는다", 0, reads())
    }

    @Test
    fun mainThreadReadsTheLiveUrlAndCachesIt() {
        val web = webView()
        web.loadUrl(trustedUrl)
        val tracker = WebUrlTracker()
        assertEquals(trustedUrl, tracker.current(web))
        // 캐시에 남았으므로 워커 스레드도 같은 주소를 본다.
        var url: String? = null
        onWorker { url = tracker.current(web) }
        assertEquals(trustedUrl, url)
    }

    @Test
    fun unknownViewIsNotTrustedRatherThanGuessed() {
        val tracker = WebUrlTracker()
        assertNull(tracker.current(webView()))
        assertFalse(TrustedOrigins.isTrusted(tracker.current(webView())))
        assertNull(tracker.current(null))
    }

    @Test
    fun forgetDropsTheCachedAddress() {
        val web = webView()
        val tracker = WebUrlTracker()
        tracker.track(web, trustedUrl)
        tracker.forget(web)
        var url: String? = "sentinel"
        onWorker { url = tracker.current(web) }
        assertNull(url)
    }

    @Test
    fun vaultBridgeFromTheJavaBridgeThreadStillReturnsTheKeys() {
        // v1.0.1 회귀 — 실제 기기에서 hasKeys()가 false로 나오던 경로를 그대로 재현한다.
        val (read, reads) = strictRead()
        val tracker = WebUrlTracker(readLive = read)
        val web = webView()
        tracker.track(web, trustedUrl)
        val bridge = VaultBridge(vault, { tracker.current(web) }, {})

        var trusted = false
        var hasKeys = false
        var key = ""
        var error: Throwable? = null
        onWorker {
            try {
                trusted = bridge.isTrusted()
                hasKeys = bridge.hasKeys()
                key = bridge.getGeminiKey()
            } catch (e: Throwable) {
                error = e
            }
        }
        assertNull("브리지는 백그라운드 스레드에서 WebView를 건드리지 않는다: $error", error)
        assertTrue(trusted)
        assertTrue(hasKeys)
        assertEquals("AIza-vault-key", key)
        assertEquals(0, reads())
    }

    @Test
    fun handoffBridgeFromTheJavaBridgeThreadStillReturnsThePayload() {
        val (read, reads) = strictRead()
        val tracker = WebUrlTracker(readLive = read)
        val web = webView()
        tracker.track(web, trustedUrl)
        val store = HandoffStore.inMemory().apply {
            save(HandoffPayload("제목", trustedUrl, "본문"))
        }
        val bridge = HandoffBridge(store) { tracker.current(web) }

        var has = false
        var title = ""
        var error: Throwable? = null
        onWorker {
            try {
                has = bridge.has()
                title = bridge.getTitle()
            } catch (e: Throwable) {
                error = e
            }
        }
        assertNull("핸드오프 브리지도 백그라운드 스레드에서 WebView를 건드리지 않는다: $error", error)
        assertTrue(has)
        assertEquals("제목", title)
        assertEquals(0, reads())
    }

    @Test
    fun pageThatNavigatedAwayLosesTheKeysEvenFromTheWorkerThread() {
        val (read, _) = strictRead()
        val tracker = WebUrlTracker(readLive = read)
        val web = webView()
        tracker.track(web, trustedUrl)
        val bridge = VaultBridge(vault, { tracker.current(web) }, {})
        // 다른 사이트로 넘어가면 UI 스레드의 방문 기록 콜백이 캐시를 바꾼다.
        tracker.track(web, untrustedUrl)

        var key = "sentinel"
        onWorker { key = bridge.getGeminiKey() }
        assertEquals("", key)
    }

    @Test
    fun activityHandsTheTrustedAddressToTheBridgeFromAnyThread() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        // 글쓰기 슬롯(3번째 탭)은 실제 주소를 들고 시작한다.
        activity.findViewById<BottomTabBar>(R.id.bottom_tabs).getChildAt(2).performClick()
        val web = activity.currentWebView()
        assertTrue(web != null)

        var url: String? = null
        onWorker { url = activity.webUrlOf(web) }
        assertTrue("브리지에 주는 주소는 믿는 출처여야 한다: $url", TrustedOrigins.isTrusted(url))
        assertTrue(url!!.contains("/yuja-hub/writer"))
    }
}
