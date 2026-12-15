package com.daeguru.yujahub

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * v1.0 2번 기능 — 레지스트리 로더의 **되돌림 순서**.
 *
 * 받기 성공 → 그 목록을 쓰고 사본을 남긴다.
 * 받기 실패 → 사본을 쓴다.
 * 사본도 없음 → 앱에 들어 있는 기본 목록으로 버틴다(홈 화면이 비지 않는다).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class RegistryLoaderTest {

    private val context = ApplicationProvider.getApplicationContext<Context>()
    private var counter = 0

    private fun loader(fetcher: TextFetcher): RegistryLoader {
        counter++
        val prefs = context.getSharedPreferences("registry_test_$counter", Context.MODE_PRIVATE)
        return RegistryLoader(context, prefs, fetcher, "https://example.test/registry.json")
    }

    private val goodJson = """
        {"version": 7, "updatedAt": "2026-12-15", "apps": [
          {"id": "writer", "title": "AI와 글쓰기", "url": "https://daegu-agent-crew.github.io/yuja-hub/writer/",
           "slot": "writer", "kind": "writer"}
        ]}
    """.trimIndent()

    @Test
    fun networkResultIsUsedAndCached() {
        val prefs = context.getSharedPreferences("registry_test_cache", Context.MODE_PRIVATE)
        val online = RegistryLoader(context, prefs, { goodJson }, "https://example.test/r.json")
        val result = online.load()
        assertEquals(RegistrySource.NETWORK, result.source)
        assertEquals(7, result.registry.version)
        assertEquals("writer", result.registry.writerApp?.id)

        // 다음 실행에서 네트워크가 죽어도 같은 사본으로 뜬다.
        val offline = RegistryLoader(context, prefs, { null }, "https://example.test/r.json")
        val cached = offline.load()
        assertEquals(RegistrySource.CACHE, cached.source)
        assertEquals(7, cached.registry.version)
    }

    @Test
    fun withoutNetworkOrCacheTheBundledListIsUsed() {
        val result = loader { null }.load()
        assertEquals(RegistrySource.BUNDLED, result.source)
        assertTrue("기본 목록이 비면 안 된다", result.registry.apps.isNotEmpty())
        assertNotNull(result.registry.find("reader"))
        assertNotNull(result.registry.writerApp)
    }

    @Test
    fun throwingFetcherFallsBackInsteadOfCrashing() {
        val result = loader { throw java.io.IOException("boom") }.load()
        assertEquals(RegistrySource.BUNDLED, result.source)
    }

    @Test
    fun brokenJsonIsIgnoredAndCachedCopyKept() {
        val prefs = context.getSharedPreferences("registry_test_broken", Context.MODE_PRIVATE)
        RegistryLoader(context, prefs, { goodJson }, "u").load()
        val broken = RegistryLoader(context, prefs, { "<html>404</html>" }, "u").load()
        assertEquals(RegistrySource.CACHE, broken.source)
        assertEquals(7, broken.registry.version)
    }

    @Test
    fun cachedIsNullBeforeAnythingWasFetched() {
        assertNull(loader { null }.cached())
    }

    @Test
    fun defaultUrlPointsAtTheHubPagesRegistry() {
        assertEquals(
            "https://daegu-agent-crew.github.io/yuja-hub/registry.json",
            RegistryLoader.DEFAULT_URL
        )
        assertTrue(TrustedOrigins.isTrusted(RegistryLoader.DEFAULT_URL))
    }
}
