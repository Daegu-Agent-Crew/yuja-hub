package com.daeguru.yujahub

import android.view.View
import androidx.test.core.app.ApplicationProvider
import com.google.android.material.appbar.MaterialToolbar
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * v1.0 2번 기능 — 홈 화면이 레지스트리로 그려지고, 카드를 누르면 그 앱의 슬롯으로 열린다.
 *
 * 앱을 처음 열면 앱에 들어 있는 기본 목록(assets)으로 곧바로 그려지고,
 * `registry.json`을 받아 오면 같은 자리를 새 목록으로 다시 그린다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class HomeLauncherTest {

    private fun launch(): MainActivity =
        Robolectric.buildActivity(MainActivity::class.java).setup().get()

    private fun launcher(activity: MainActivity): HubLauncherView =
        activity.findViewById(R.id.hub_launcher)

    @Test
    fun shellHasThreeSlotsWithHomeFirst() {
        val activity = launch()
        assertTrue("앱은 홈(앱 목록)에서 시작", activity.currentTab().isHome)
        assertEquals("홈", ShellTabs.defaults()[0].shortTitle)
        assertEquals("리더", ShellTabs.defaults()[1].shortTitle)
        assertEquals("글쓰기", ShellTabs.defaults()[2].shortTitle)
        assertTrue(ShellTabs.defaults()[2].isWriter)
    }

    @Test
    fun homeRendersRegistryCardsIncludingReaderGroupAndGames() {
        val activity = launch()
        val hub = launcher(activity)
        assertNotNull("홈은 카드 목록", hub)
        // 앱은 시작할 때 GitHub Pages의 registry.json을 받으러 간다. 인터넷이 되는 CI에서는 main에
        // 올라간 예전 목록이 그려질 수 있으니, 이 브랜치의 기본 목록을 직접 그려 놓고 확인한다.
        val bundled = RegistryLoader(activity, activity.getSharedPreferences("t", 0), fetcher = TextFetcher { null }).bundled()
        hub.bind(RegistryResult(bundled, RegistrySource.BUNDLED))
        // 레지스트리(기본 목록)의 앱과 그룹 하위 화면이 모두 카드/행으로 그려진다.
        listOf("reader", "writer", "youtube", "games", "sf", "three_body", "news", "paper", "requests",
            "references", "skyblade-3d", "lanebound-3d", "polymarket", "paper_comics", "previz")
            .forEach { id -> assertNotNull("카드 $id", hub.viewFor(id)) }
        assertTrue("그린 카드가 15장 이상", hub.renderedCount >= 15)
    }

    @Test
    fun registrySourceIsShownOnHome() {
        val activity = launch()
        val registry = RegistryLoader(activity, activity.getSharedPreferences("t", 0), fetcher = TextFetcher { null }).bundled()
        val result = RegistryResult(registry, RegistrySource.BUNDLED)
        launcher(activity).bind(result)
        assertEquals(9, result.registry.apps.size)
        assertTrue(launcher(activity).renderedCount > 0)
    }

    @Test
    fun writerCardOpensTheWriterSlot() {
        val activity = launch()
        launcher(activity).viewFor("writer")!!.performClick()

        assertTrue("글쓰기 슬롯으로 이동", activity.currentTab().isWriter)
        val web = activity.currentWebView()!!
        assertEquals(ShellTabs.DEFAULT_WRITER_URL, shadowOf(web).lastLoadedUrl)
        assertEquals("AI와 글쓰기", activity.findViewById<MaterialToolbar>(R.id.toolbar).title)
    }

    @Test
    fun readerChildOpensInTheReaderSlot() {
        val activity = launch()
        launcher(activity).viewFor("paper")!!.performClick()

        assertEquals("리더 슬롯으로 이동", MiniApp.SLOT_READER, activity.currentTab().slot)
        val web = activity.currentWebView()!!
        assertTrue(
            shadowOf(web).lastLoadedUrl!!.startsWith(
                "https://daegu-agent-crew.github.io/creative-loop-engineering2/"
            )
        )
        assertEquals("creative-loop-engineering2", activity.currentRepo())
        assertEquals("paper", activity.openedMiniApp()?.id)
    }

    @Test
    fun gameCardStartsImmersiveMode() {
        val activity = launch()
        launcher(activity).viewFor("lanebound-3d")!!.performClick()

        assertEquals(View.GONE, activity.findViewById<View>(R.id.app_bar).visibility)
        assertEquals(View.VISIBLE, activity.findViewById<View>(R.id.btn_exit_immersive).visibility)
        assertTrue(
            shadowOf(activity.currentWebView()!!).lastLoadedUrl!!.endsWith("/lanebound-3d/")
        )
    }

    @Test
    fun homeCardsResolveEachRepoFromItsUrl() {
        val activity = launch()
        val hub = launcher(activity)
        val expected = mapOf(
            "youtube" to "agent_builder_public",
            "polymarket" to "polymarket-lab",
            "games" to "game-studio-infra"
        )
        expected.forEach { (id, repo) ->
            hub.viewFor(id)!!.performClick()
            assertEquals("카드 $id", repo, activity.currentRepo())
        }
    }

    @Test
    fun bundledRegistryIsReadableEvenWithoutNetwork() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val json = context.assets.open(RegistryLoader.BUNDLED_ASSET).bufferedReader().use { it.readText() }
        val registry = RegistryParser.parse(json)!!
        assertTrue(registry.apps.isNotEmpty())
        assertEquals(registry.apps.size, registry.apps.distinctBy { it.id }.size)
    }

    // ---------------------------------------------------------------- v1.1 하단 탭 없는 이동

    @Test
    fun bottomTabBarIsGoneAndToolbarCarriesHomeFirstScreenRefresh() {
        val activity = launch()
        val menu = ShellNav.toolbar(activity).menu
        listOf(R.id.action_hub, R.id.action_home, R.id.action_refresh, R.id.action_writer, R.id.action_handoff)
            .forEach { id -> assertNotNull(menu.findItem(id)) }
        assertEquals("⋮ 맨 위는 「✍️ 글쓰기」", R.id.action_writer, firstOverflowItem(menu))
        assertEquals("주소 줄은 기본 숨김", View.GONE, activity.findViewById<View>(R.id.top_address_bar).visibility)
    }

    private fun firstOverflowItem(menu: android.view.Menu): Int {
        for (i in 0 until menu.size()) {
            val item = menu.getItem(i)
            if (item.itemId != R.id.action_hub && item.itemId != R.id.action_home &&
                item.itemId != R.id.action_refresh
            ) {
                return item.itemId
            }
        }
        return 0
    }

    @Test
    fun addressBarComesBackWhenTurnedOnInSettings() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        DisplayPrefs.setShowAddressBar(context, true)
        try {
            val activity = launch()
            assertEquals(View.VISIBLE, activity.findViewById<View>(R.id.top_address_bar).visibility)
        } finally {
            DisplayPrefs.setShowAddressBar(context, false)
        }
    }

    @Test
    fun writerMenuKeepsTheDraftAndHomeKeepsTheReaderPosition() {
        val activity = launch()
        launcher(activity).viewFor("paper")!!.performClick()
        val reader = activity.currentWebView()!!
        val deck = "https://daegu-agent-crew.github.io/creative-loop-engineering2/research/auto-trading-paper-daily/2026-12-15/"
        reader.loadUrl(deck)

        // ⋮ 「✍️ 글쓰기」 — 새로 불러오지 않고 글쓰기 화면만 보여 준다.
        ShellNav.openWriter(activity)
        assertTrue(activity.currentTab().isWriter)
        assertEquals(ShellTabs.DEFAULT_WRITER_URL, shadowOf(activity.currentWebView()!!).lastLoadedUrl)

        // ⌂ 홈 → 같은 논문 카드를 다시 누르면 보던 덱 그대로다.
        ShellNav.openHome(activity)
        assertTrue(activity.currentTab().isHome)
        launcher(activity).viewFor("paper")!!.performClick()
        assertEquals("보던 자리 유지", deck, shadowOf(reader).lastLoadedUrl)
    }

    @Test
    fun backInsidePaperDeckGoesStraightToTheDeckList() {
        val activity = launch()
        launcher(activity).viewFor("paper")!!.performClick()
        val reader = activity.currentWebView()!!
        val list = "https://daegu-agent-crew.github.io/creative-loop-engineering2/research/auto-trading-paper-daily/"
        reader.loadUrl(list + "2026-12-15/")

        activity.onBackPressedDispatcher.onBackPressed()
        assertEquals("덱 안에서 ← 한 번이면 목록", list, shadowOf(reader).lastLoadedUrl)
    }

    @Test
    fun firstScreenButtonReturnsToTheOpenedAppNotSfDaily() {
        val activity = launch()
        launcher(activity).viewFor("news")!!.performClick()
        val reader = activity.currentWebView()!!
        reader.loadUrl("https://daegu-agent-crew.github.io/ai-agent-news/2026/12/15/")

        ShellNav.press(activity, R.id.action_home)
        assertEquals(
            "「이 화면 처음」은 연 앱(AI 뉴스)의 첫 화면",
            "https://daegu-agent-crew.github.io/ai-agent-news/",
            shadowOf(reader).lastLoadedUrl
        )
    }
}
