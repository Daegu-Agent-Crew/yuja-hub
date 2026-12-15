package com.daeguru.yujahub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * v1.0 3번 기능 — 리더에서 글쓰기로 넘기는 값.
 *
 * `{title, url, text}`를 어떻게 담고(JSON), 페이지에서 온 evaluateJavascript 결과를 어떻게 벗겨 내고,
 * 글쓰기 페이지에 어떤 스크립트·주소로 전달하는지를 확인한다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class HandoffTest {

    private val payload = HandoffPayload(
        title = "삼체 데일리 · 12월 15일",
        url = "https://daegu-agent-crew.github.io/agent_builder_public/three-body-daily/",
        text = "   첫   문단입니다.\n\n둘째 문단.  ",
        capturedAt = 1_700_000_000_000L
    )

    @Test
    fun jsonRoundTripKeepsAllThreeFields() {
        val back = HandoffPayload.fromJson(payload.toJsonString())!!
        assertEquals(payload.title, back.title)
        assertEquals(payload.url, back.url)
        assertEquals(payload.text, back.text)
        assertEquals(payload.capturedAt, back.capturedAt)
    }

    @Test
    fun evaluateResultIsUnwrappedOnce() {
        // WebView.evaluateJavascript는 결과를 JSON 문자열로 한 번 더 감싸서 준다.
        val wrapped = org.json.JSONObject.quote(payload.toJsonString())
        val fromWrapped = HandoffPayload.fromEvaluateResult(wrapped)!!
        assertEquals(payload.title, fromWrapped.title)
        // 감싸지 않은 값을 줘도 그대로 읽는다.
        val fromRaw = HandoffPayload.fromEvaluateResult(payload.toJsonString())!!
        assertEquals(payload.url, fromRaw.url)
    }

    @Test
    fun emptyEvaluateResultsAreNull() {
        assertNull(HandoffPayload.fromEvaluateResult(null))
        assertNull(HandoffPayload.fromEvaluateResult(""))
        assertNull(HandoffPayload.fromEvaluateResult("null"))
        assertNull(HandoffPayload.fromEvaluateResult("undefined"))
        assertNull(HandoffPayload.fromEvaluateResult("{}"))
        assertNull(HandoffPayload.fromJson("not json"))
    }

    @Test
    fun blankPayloadIsDetected() {
        assertTrue(HandoffPayload.isBlank("", "", ""))
        assertTrue(HandoffPayload.isBlank(null, "  ", null))
        assertFalse(HandoffPayload.isBlank("제목", "", ""))
        assertFalse(HandoffPayload.isBlank("", "https://x", ""))
    }

    @Test
    fun normalizeCollapsesWhitespaceAndCapsLength() {
        assertEquals("가 나 다", HandoffPayload.normalize("  가\n\n나\t다  "))
        assertEquals(5, HandoffPayload.normalize("0123456789", maxChars = 5).length)
    }

    @Test
    fun referenceAndTopicLineAreShortAndReadable() {
        val topic = payload.topicLine()
        assertTrue("한 줄", !topic.contains("\n"))
        assertTrue(topic.contains("삼체 데일리"))
        val reference = payload.reference()
        assertTrue(reference.contains(payload.url))
        assertTrue(reference.startsWith("참고: "))
        // 긴 본문은 잘라 낸다(글쓰기 한 줄 칸을 막지 않게).
        val long = HandoffPayload("t", "u", "가".repeat(5000))
        assertTrue(long.reference(maxChars = 100).length < 200)
    }

    @Test
    fun urlsCarryThePayloadAsQueryParameters() {
        val url = HandoffUrls.withPayload(ShellTabs.DEFAULT_WRITER_URL, payload)
        assertTrue(url.startsWith(ShellTabs.DEFAULT_WRITER_URL))
        assertTrue(url.contains("yuja_handoff=1"))
        assertTrue(url.contains("yuja_title="))
        assertTrue(url.contains("yuja_url="))
        // 주소에 공백이 그대로 남으면 WebView가 잘못 읽는다.
        assertFalse(url.substringAfter("?").contains(" "))
    }

    @Test
    fun urlsAppendWithAmpersandWhenQueryAlreadyExists() {
        val url = HandoffUrls.withPayload("https://x.test/writer/?a=1", payload)
        assertTrue(url.startsWith("https://x.test/writer/?a=1&yuja_handoff=1"))
    }

    @Test
    fun deliverScriptEscapesValuesAndUsesTheSharedStorageKey() {
        val risky = HandoffPayload(
            title = "따옴표 \" 그리고 \\ 역슬래시",
            url = "https://x.test/?a=\"b\"",
            text = "줄바꿈\n포함"
        )
        val script = HandoffExtractor.deliverScript(risky)
        assertTrue(script.contains(HandoffStore.LOCAL_KEY))
        assertTrue(script.contains("yuja-handoff"))
        assertTrue(script.contains("__YUJA_HANDOFF__"))
        // JSON은 스크립트 안에서 그대로 유효해야 한다(이스케이프가 깨지면 페이지에서 오류).
        val jsonPart = script.substringAfter("var data = ").substringBefore(";\n")
        assertNotNull(HandoffPayload.fromJson(jsonPart))
        assertEquals(risky.title, HandoffPayload.fromJson(jsonPart)!!.title)
    }

    @Test
    fun jsStringEscapesQuotesAndNewlines() {
        assertEquals("\"a\\\"b\"", HandoffExtractor.jsString("a\"b"))
        assertEquals("\"a\\nb\"", HandoffExtractor.jsString("a\nb"))
    }

    @Test
    fun extractorScriptAsksForTitleUrlAndBody() {
        val js = HandoffExtractor.JS
        assertTrue(js.contains("document.title"))
        assertTrue(js.contains("location.href"))
        assertTrue(js.contains("article"))
        assertTrue(js.contains("JSON.stringify"))
    }

    @Test
    fun storeKeepsTheLastPayloadInMemory() {
        val store = HandoffStore.inMemory()
        assertNull(store.get())
        store.save(payload)
        assertEquals(payload.title, store.get()?.title)
        store.clear()
        assertNull(store.get())
    }
}
