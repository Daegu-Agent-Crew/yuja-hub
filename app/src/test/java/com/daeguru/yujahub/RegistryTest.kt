package com.daeguru.yujahub

import androidx.test.core.app.ApplicationProvider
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
 * v1.0 2번 기능 — 동적 미니앱 레지스트리.
 *
 *  · 앱에 들어 있는 기본 목록(assets/registry_fallback.json)이 그대로 해석되는지
 *  · 리더·글쓰기 슬롯과 게임 목록이 그 목록에서 나오는지
 *  · 깨진 JSON·빈 항목을 만나도 살릴 수 있는 것만 살리는지
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class RegistryTest {

    private val context = ApplicationProvider.getApplicationContext<android.content.Context>()

    private fun bundledJson(): String =
        context.assets.open(RegistryLoader.BUNDLED_ASSET).bufferedReader().use { it.readText() }

    private fun bundled(): Registry = RegistryParser.parse(bundledJson())!!

    @Test
    fun bundledRegistryHasTheFourRequestedApps() {
        val registry = bundled()
        assertNotNull("리더", registry.find("reader"))
        assertNotNull("유튜브 선문답", registry.find("youtube"))
        assertNotNull("AI와 글쓰기", registry.find("writer"))
        assertNotNull("게임 허브", registry.find("games"))
    }

    @Test
    fun readerGroupCarriesTheFiveReaderScreens() {
        val reader = bundled().find("reader")!!
        assertTrue(reader.isGroup)
        assertEquals(
            listOf("sf", "three_body", "news", "paper", "requests"),
            reader.children.map { it.id }
        )
        assertTrue(reader.children.all { it.url.startsWith("https://") })
    }

    @Test
    fun writerIsTheWriterSlot() {
        val writer = bundled().writerApp!!
        assertEquals("writer", writer.id)
        assertTrue(writer.isWriter)
        assertEquals(MiniApp.SLOT_WRITER, writer.slot)
        assertTrue(writer.url.endsWith("/yuja-hub/writer/"))
    }

    @Test
    fun readerHomeIsAPlayableReaderScreen() {
        val home = bundled().readerHome!!
        assertEquals("reader", home.id)
        assertTrue(home.url.startsWith("https://daegu-agent-crew.github.io/"))
    }

    @Test
    fun gamesAreDetectedByTheSameRuleAsImmersiveMode() {
        val games = bundled().games
        assertEquals("플레이 가능한 게임 6종", 6, games.size)
        games.forEach { game ->
            assertEquals("게임 ${game.id}", game.id, GameMode.gameId(game.url))
        }
        val references = bundled().find("references")!!
        assertFalse("참고자료는 게임이 아니다", GameMode.isGame(references.url))
    }

    @Test
    fun everyRegisteredUrlIsATrustedOrigin() {
        // 앱 안에서 여는 화면은 모두 금고 브리지가 열리는 출처여야 한다.
        bundled().flatten().forEach { app ->
            if (app.url.isNotBlank()) {
                assertTrue("${app.id} → ${app.url}", TrustedOrigins.isTrusted(app.url))
            }
        }
    }

    @Test
    fun brokenEntriesAreSkippedButTheRestSurvives() {
        val json = """
            {"version": 2, "updatedAt": "2026-12-15T10:00:00+09:00", "apps": [
              {"id": "ok", "title": "좋은 항목", "url": "https://daegu-agent-crew.github.io/x/", "repo": "x"},
              {"title": "id 없음", "url": "https://daegu-agent-crew.github.io/y/"},
              {"id": "no_url", "title": "주소 없음"},
              {"id": "graph", "title": "묶음", "children": [
                 {"id": "child", "title": "하위", "url": "https://daegu-agent-crew.github.io/z/"}
              ]}
            ]}
        """.trimIndent()
        val registry = RegistryParser.parse(json)!!
        assertEquals(2, registry.apps.size)
        assertEquals("ok", registry.apps[0].id)
        assertEquals("graph", registry.apps[1].id)
        assertTrue("children이 있으면 그룹", registry.apps[1].isGroup)
        assertEquals("하위", registry.apps[1].children[0].title)
        assertEquals(2, registry.version)
        assertEquals("2026-12-15T10:00:00+09:00", registry.updatedAt)
    }

    @Test
    fun missingOrInvalidJsonIsNull() {
        assertNull(RegistryParser.parse(null))
        assertNull(RegistryParser.parse(""))
        assertNull(RegistryParser.parse("not json"))
        assertNull(RegistryParser.parse("{}"))
        assertNull(RegistryParser.parse("""{"apps": []}"""))
    }

    @Test
    fun repoFallsBackToTheUrlWhenMissing() {
        val json = """{"apps":[{"id":"a","title":"A","url":"https://daegu-agent-crew.github.io/polymarket-lab/"}]}"""
        val app = RegistryParser.parse(json)!!.apps[0]
        assertEquals("polymarket-lab", app.repo)
        assertEquals(MiniApp.SLOT_READER, app.slot)
        assertEquals(MiniApp.KIND_APP, app.kind)
    }

    @Test
    fun paperDeckKeepsItsDetailPrefixAndMissingCardsAreBack() {
        val registry = bundled()
        assertEquals(
            "/creative-loop-engineering2/research/auto-trading-paper-daily/",
            registry.find("paper")!!.detailPathPrefix
        )
        assertNull(registry.find("sf")!!.detailPathPrefix)
        // 대구루 리더 v1.6 허브에 있던 두 카드(v1.1에서 되살림).
        assertTrue(registry.find("paper_comics")!!.url.endsWith("/agent_builder_public/paper-comics/"))
        assertTrue(registry.find("previz")!!.url.endsWith("/creative-loop-engineering2/previz/"))
    }
}
