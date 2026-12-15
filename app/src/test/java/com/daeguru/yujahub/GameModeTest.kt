package com.daeguru.yujahub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** v1.5 2번 기능 — 게임 화면 판정(몰입 모드 진입 조건). */
class GameModeTest {

    private fun url(id: String) = "https://daegu-agent-crew.github.io/game-studio-infra/$id/"

    @Test
    fun knownGamesAreGames() {
        GameMode.KNOWN_GAMES.forEach { id ->
            assertTrue(id, GameMode.isGame(url(id)))
            assertEquals(id, GameMode.gameId(url(id)))
        }
        // 파일까지 붙은 주소(게임 안에서 이동한 경우)도 같은 게임이다.
        assertEquals("lanebound-3d", GameMode.gameId(url("lanebound-3d") + "index.html"))
    }

    @Test
    fun referencesAndDocsAreNotGames() {
        assertFalse(GameMode.isGame(url("references")))
        assertFalse(GameMode.isGame(url("references/comme-game-lab/01-why-games-fail/")))
        assertFalse(GameMode.isGame(url("docs")))
        assertFalse(GameMode.isGame(url("assets")))
        assertFalse(GameMode.isGame("https://daegu-agent-crew.github.io/game-studio-infra/"))
    }

    @Test
    fun otherSitesAreNotGames() {
        assertFalse(GameMode.isGame("https://daegu-agent-crew.github.io/agent_builder_public/daeguru/"))
        assertFalse(GameMode.isGame("https://daegu-agent-crew.github.io/sf-daily/"))
        assertFalse(GameMode.isGame("https://example.com/game-studio-infra/skyblade-3d/"))
        assertFalse(GameMode.isGame(null))
        assertFalse(GameMode.isGame(""))
        assertNull(GameMode.gameId("about:blank"))
    }

    @Test
    fun futureGameFoldersWithSuffixAreCovered() {
        // 새 3D·2D 게임 폴더는 규칙만 맞으면 앱 수정 없이 몰입 모드가 된다.
        assertTrue(GameMode.isGame(url("arena-3d")))
        assertTrue(GameMode.isGame(url("dungeon-2d")))
        // 3D/2D로 끝나지 않는 새 폴더는 알려진 목록에 넣어야 한다.
        assertFalse(GameMode.isGame(url("new-arena")))
    }
}
