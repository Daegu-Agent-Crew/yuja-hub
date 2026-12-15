package com.daeguru.yujahub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * v1.6 2번 기능 — 화면 상세 값 계산.
 *
 * 전체 주소가 쿼리·프래그먼트까지 그대로 남는지, 허브 카드 목록·로드 전 화면처럼
 * 페이지 주소가 아직 없는 상태를 어떻게 다루는지를 화면 없이 확인한다.
 */
class ScreenInfoTest {

    private val requestsUrl =
        "https://daegu-agent-crew.github.io/creative-loop-engineering2/#/requests"

    private fun reader(webUrl: String? = null, webTitle: String? = null) = ScreenSource(
        tabTitle = "요구사항 관리",
        tabUrl = requestsUrl,
        tabRepo = "creative-loop-engineering2",
        webUrl = webUrl,
        webTitle = webTitle
    )

    private fun hub(
        webUrl: String? = null,
        webTitle: String? = null,
        cardTitle: String? = null,
        cardUrl: String? = null
    ) = ScreenSource(
        tabTitle = "허브",
        tabUrl = "",
        tabRepo = "yuja-daeguru-app",
        isHub = true,
        webUrl = webUrl,
        webTitle = webTitle,
        hubCardTitle = cardTitle,
        hubCardUrl = cardUrl
    )

    @Test
    fun keepsFullAddressIncludingQueryAndFragment() {
        val url = "https://daegu-agent-crew.github.io/creative-loop-engineering2/#/requests?stage=2&sort=new"
        val info = ScreenInfoResolver.resolve(reader(webUrl = url))
        assertEquals(url, info.address)
        assertTrue(info.hasAddress)
        assertNull("페이지 주소가 있으면 안내 문구는 없다", info.addressNote)
        assertEquals("creative-loop-engineering2", info.repo)
        assertTrue(info.repoFromUrl)
    }

    @Test
    fun hashRoutingAddressIsPreservedWithoutDocumentReload() {
        val info = ScreenInfoResolver.resolve(reader(webUrl = requestsUrl))
        assertEquals(requestsUrl, info.address)
        assertTrue(info.address!!.endsWith("#/requests"))
    }

    @Test
    fun aboutBlankIsNotAnAddress() {
        val info = ScreenInfoResolver.resolve(reader(webUrl = "about:blank"))
        assertEquals("탭 첫 화면 주소로 되돌아간다", requestsUrl, info.address)
        assertTrue(info.addressNote!!.contains("아직 불러오지 않음"))
    }

    @Test
    fun hubCardHomeHasNothingToCopy() {
        val info = ScreenInfoResolver.resolve(hub())
        assertNull(info.address)
        assertFalse(info.hasAddress)
        assertTrue(info.addressNote!!.contains("허브 카드 목록"))
        assertEquals("yuja-daeguru-app", info.repo)
        assertFalse(info.repoFromUrl)
        assertEquals("허브", info.title)
    }

    @Test
    fun hubCardChosenButNotLoadedUsesCardUrl() {
        val url = "https://daegu-agent-crew.github.io/polymarket-lab/"
        val info = ScreenInfoResolver.resolve(
            hub(cardTitle = "폴리마켓 랩 대시보드", cardUrl = url)
        )
        assertEquals(url, info.address)
        assertTrue(info.addressNote!!.contains("카드를 아직 열지 않아"))
        assertEquals("폴리마켓 랩 대시보드", info.title)
        assertEquals("polymarket-lab", info.repo)
    }

    @Test
    fun loadedCardUsesLiveUrlAndDocumentTitle() {
        val url = "https://daegu-agent-crew.github.io/polymarket-lab/#/markets/42"
        val info = ScreenInfoResolver.resolve(
            hub(
                webUrl = url,
                webTitle = "마켓 42 · 폴리마켓 랩",
                cardTitle = "폴리마켓 랩 대시보드",
                cardUrl = "https://daegu-agent-crew.github.io/polymarket-lab/"
            )
        )
        assertEquals(url, info.address)
        assertEquals("지금 문서 제목이 전체 제목이 된다", "마켓 42 · 폴리마켓 랩", info.title)
        assertEquals("카드 이름은 따로 남는다", "폴리마켓 랩 대시보드", info.cardTitle)
        assertEquals("polymarket-lab", info.repo)
    }

    @Test
    fun externalHostFallsBackToTabRepo() {
        val info = ScreenInfoResolver.resolve(
            reader(webUrl = "https://www.youtube.com/watch?v=abc123")
        )
        assertEquals("https://www.youtube.com/watch?v=abc123", info.address)
        assertEquals("creative-loop-engineering2", info.repo)
        assertFalse(info.repoFromUrl)
    }

    @Test
    fun githubIssuePageResolvesRepo() {
        val info = ScreenInfoResolver.resolve(
            ScreenSource(
                tabTitle = "요구사항 관리",
                tabUrl = requestsUrl,
                tabRepo = "creative-loop-engineering2",
                webUrl = "https://github.com/Daegu-Agent-Crew/agent_builder_public/issues/29"
            )
        )
        assertEquals("agent_builder_public", info.repo)
        assertTrue(info.repoFromUrl)
    }

    @Test
    fun onlyHttpUrlsAreCopyable() {
        assertTrue(ScreenInfoResolver.isHttpUrl("https://a.example/x"))
        assertTrue(ScreenInfoResolver.isHttpUrl(" http://a.example/x "))
        assertFalse(ScreenInfoResolver.isHttpUrl(null))
        assertFalse(ScreenInfoResolver.isHttpUrl(""))
        assertFalse(ScreenInfoResolver.isHttpUrl("about:blank"))
        assertFalse(ScreenInfoResolver.isHttpUrl("javascript:alert(1)"))
        assertFalse(ScreenInfoResolver.isHttpUrl("not a url"))
    }
}
