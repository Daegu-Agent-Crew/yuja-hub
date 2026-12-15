package com.daeguru.yujahub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * v1.0 3번 기능 — `window.YujaHandoff` 브리지.
 *
 * 글쓰기 페이지는 `has()` / `getPayload()` / `consume()`으로 넘겨받은 글을 읽는다.
 * 금고와 같은 출처 게이트를 지나고, `consume()`은 한 번 읽으면 비운다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class HandoffBridgeTest {

    private val payload = HandoffPayload("제목", "https://daegu-agent-crew.github.io/a/", "본문")

    private fun bridge(store: HandoffStore, url: String?) = HandoffBridge(store) { url }

    @Test
    fun trustedWriterPageReadsThePayload() {
        val store = HandoffStore.inMemory().apply { save(payload) }
        val b = bridge(store, "https://daegu-agent-crew.github.io/yuja-hub/writer/")
        assertTrue(b.has())
        assertEquals("제목", b.getTitle())
        assertEquals(payload.url, b.getUrl())
        assertEquals("본문", b.getText())
        val json = b.getPayload()
        assertEquals("제목", HandoffPayload.fromJson(json)?.title)
    }

    @Test
    fun untrustedPageGetsNothing() {
        val store = HandoffStore.inMemory().apply { save(payload) }
        val b = bridge(store, "https://evil.example.com/")
        assertFalse(b.has())
        assertEquals("", b.getPayload())
        assertEquals("", b.getTitle())
        assertFalse("믿지 않는 출처에는 비우지도 않는다", store.get() == null)
    }

    @Test
    fun emptyStoreReportsNothing() {
        val b = bridge(HandoffStore.inMemory(), "file:///android_asset/writer/index.html")
        assertFalse(b.has())
        assertEquals("", b.getPayload())
    }

    @Test
    fun consumeReadsOnceThenClears() {
        val store = HandoffStore.inMemory().apply { save(payload) }
        val b = bridge(store, "https://daegu-agent-crew.github.io/yuja-hub/writer/")
        val first = b.consume()
        assertEquals("제목", HandoffPayload.fromJson(first)?.title)
        assertTrue("읽고 나면 비운다", store.get() == null)
        assertEquals("", b.consume())
    }

    @Test
    fun untrustedConsumeDoesNotClearTheStore() {
        val store = HandoffStore.inMemory().apply { save(payload) }
        val b = bridge(store, "https://someone-else.github.io/")
        assertEquals("", b.consume())
        assertNull(null)
        assertEquals("제목", store.get()?.title)
    }
}
