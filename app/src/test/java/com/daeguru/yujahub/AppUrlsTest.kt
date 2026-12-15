package com.daeguru.yujahub

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** v1.1 — 홈 카드를 다시 눌렀을 때 새로 불러올지, ← 가 상세 화면에서 목록으로 갈지 정하는 주소 판정. */
class AppUrlsTest {

    private val sf = "https://daegu-agent-crew.github.io/sf-daily/"
    private val paper = "https://daegu-agent-crew.github.io/creative-loop-engineering2/research/auto-trading-paper-daily/"
    private val requests = "https://daegu-agent-crew.github.io/creative-loop-engineering2/#/requests"

    @Test
    fun pagesInsideAnAppCountAsThatApp() {
        assertTrue(AppUrls.isInside(sf, sf))
        assertTrue(AppUrls.isInside(sf + "2026/12/15/", sf))
        assertTrue(AppUrls.isInside("https://daegu-agent-crew.github.io/sf-daily", sf))
        assertTrue(AppUrls.isInside(paper + "2026-12-15/", paper))
    }

    @Test
    fun otherAppsOnTheSameHostDoNot() {
        assertFalse(AppUrls.isInside(sf, paper))
        assertFalse(AppUrls.isInside("https://daegu-agent-crew.github.io/sf-daily-old/", sf))
        assertFalse(AppUrls.isInside(paper, requests))
        assertTrue(AppUrls.isInside(requests + "/12", requests))
        assertFalse(AppUrls.isInside("https://example.com/sf-daily/", sf))
        assertFalse(AppUrls.isInside(null, sf))
        assertFalse(AppUrls.isInside("about:blank", sf))
    }

    @Test
    fun detailPagesSitUnderThePrefixButNotAtIt() {
        val prefix = "/creative-loop-engineering2/research/auto-trading-paper-daily/"
        assertTrue(AppUrls.isUnderPath(paper + "2026-12-15/", prefix))
        assertTrue(AppUrls.isUnderPath(paper + "2026-12-15/#slide-4", prefix))
        assertFalse("목록 자체는 상세가 아님", AppUrls.isUnderPath(paper, prefix))
        assertFalse(AppUrls.isUnderPath(sf, prefix))
        assertFalse(AppUrls.isUnderPath(paper, null))
    }
}
