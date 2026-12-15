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
        val bar = activity.findViewById<BottomTabBar>(R.id.bottom_tabs)
        assertEquals("홈 · 리더 · 글쓰기", 3, bar.childCount)
        assertEquals(0, bar.selectedIndex)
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
        // 레지스트리(기본 목록)의 앱과 그룹 하위 화면이 모두 카드/행으로 그려진다.
        listOf("reader", "writer", "youtube", "games", "sf", "three_body", "news", "paper", "requests",
            "references", "skyblade-3d", "lanebound-3d", "polymarket")
            .forEach { id -> assertNotNull("카드 $id", hub.viewFor(id)) }
        assertTrue("그린 카드가 15장 이상", hub.renderedCount >= 15)
    }

    @Test
    fun registrySourceIsShownOnHome() {
        val activity = launch()
        val registry = RegistryLoader(activity, activity.getSharedPreferences("t", 0), fetcher = TextFetcher { null }).bundled()
        val result = RegistryResult(registry, RegistrySource.BUNDLED)
        launcher(activity).bind(result)
        assertEquals(7, result.registry.apps.size)
        assertTrue(launcher(activity).renderedCount > 0)
    }

    @Test
    fun writerCardOpensTheWriterSlot() {
        val activity = launch()
        launcher(activity).viewFor("writer")!!.performClick()

        val bar = activity.findViewById<BottomTabBar>(R.id.bottom_tabs)
        assertEquals("글쓰기 탭으로 이동", 2, bar.selectedIndex)
        val web = activity.currentWebView()!!
        assertEquals(ShellTabs.DEFAULT_WRITER_URL, shadowOf(web).lastLoadedUrl)
        assertEquals("AI와 글쓰기", activity.findViewById<MaterialToolbar>(R.id.toolbar).title)
    }

    @Test
    fun readerChildOpensInTheReaderSlot() {
        val activity = launch()
        launcher(activity).viewFor("paper")!!.performClick()

        val bar = activity.findViewById<BottomTabBar>(R.id.bottom_tabs)
        assertEquals("리더 탭으로 이동", 1, bar.selectedIndex)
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
        assertEquals(View.GONE, activity.findViewById<View>(R.id.bottom_tabs).visibility)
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
}
