package com.daeguru.yujahub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** v1.5 3번 기능 — URL로 피드백 저장소를 알아내는 규칙. */
class RepoResolverTest {

    @Test
    fun pagesUrlFirstSegmentIsRepo() {
        assertEquals(
            "game-studio-infra",
            RepoResolver.detect("https://daegu-agent-crew.github.io/game-studio-infra/")
        )
        assertEquals(
            "game-studio-infra",
            RepoResolver.detect("https://daegu-agent-crew.github.io/game-studio-infra/references/")
        )
        assertEquals(
            "polymarket-lab",
            RepoResolver.detect("https://daegu-agent-crew.github.io/polymarket-lab/")
        )
        assertEquals(
            "agent_builder_public",
            RepoResolver.detect("https://daegu-agent-crew.github.io/agent_builder_public/daeguru/")
        )
        assertEquals(
            "creative-loop-engineering2",
            RepoResolver.detect(
                "https://daegu-agent-crew.github.io/creative-loop-engineering2/#/requests/185"
            )
        )
        assertEquals(
            "sf-daily",
            RepoResolver.detect("https://daegu-agent-crew.github.io/sf-daily")
        )
        assertEquals(
            "public-board",
            RepoResolver.detect("https://daegu-agent-crew.github.io/public-board/?tab=all")
        )
    }

    @Test
    fun githubUrlSecondSegmentIsRepo() {
        assertEquals(
            "yuja-daeguru-app",
            RepoResolver.detect("https://github.com/Daegu-Agent-Crew/yuja-daeguru-app/issues/29")
        )
        assertEquals(
            "game-studio-infra",
            RepoResolver.detect("https://github.com/daegu-agent-crew/game-studio-infra/pull/12")
        )
        assertNull("다른 소유자", RepoResolver.detect("https://github.com/torvalds/linux"))
    }

    @Test
    fun unknownHostsHaveNoRepo() {
        assertNull(RepoResolver.detect(null))
        assertNull(RepoResolver.detect(""))
        assertNull(RepoResolver.detect("   "))
        assertNull(RepoResolver.detect("about:blank"))
        assertNull(RepoResolver.detect("https://www.youtube.com/@콤므"))
        assertNull(RepoResolver.detect("https://example.com/game-studio-infra/"))
    }

    @Test
    fun siteRootAndAssetPathsAreNotRepos() {
        assertNull(RepoResolver.detect("https://daegu-agent-crew.github.io/"))
        assertNull(RepoResolver.detect("https://daegu-agent-crew.github.io/assets/style.css"))
        assertNull(RepoResolver.detect("https://daegu-agent-crew.github.io/404.html"))
    }
}
