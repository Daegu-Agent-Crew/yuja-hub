package com.daeguru.yujahub

/**
 * 게임 화면인지 판단한다(v1.5 2번 기능 — 풀스크린 몰입 모드).
 *
 * 게임 스튜디오 인프라의 게임은 모두 `daegu-agent-crew.github.io/game-studio-infra/<게임>/` 아래에 있다.
 * 그중 참고자료·문서 폴더는 게임이 아니므로 빼고, 알려진 게임 6종과 이름이 `-3d`/`-2d`로 끝나는
 * 폴더(앞으로 추가될 3D·2D 게임)를 게임으로 본다.
 *
 * Android 클래스에 기대지 않는 순수 Kotlin이라 단위 테스트로 바로 검증한다.
 */
object GameMode {

    private const val PAGES_HOST = "daegu-agent-crew.github.io"
    private const val STUDIO_PREFIX = "/game-studio-infra/"

    /** 지금 플레이 가능한 게임 폴더. */
    val KNOWN_GAMES: List<String> = listOf(
        "skyblade-3d",
        "lanebound-3d",
        "lanebound-2d",
        "circuit-knockout",
        "garden-squad",
        "template-game"
    )

    /** 게임이 아닌 하위 폴더(참고자료·문서·에셋). */
    private val NOT_A_GAME = setOf(
        "references", "docs", "assets", "templates", "css", "js", "images",
        "build", "forge", "src", "node_modules"
    )

    /** 게임 폴더 id(예: `lanebound-3d`). 게임 화면이 아니면 null. */
    fun gameId(url: String?): String? {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty()) return null
        val uri = try {
            java.net.URI(raw)
        } catch (e: Exception) {
            return null
        }
        val host = uri.host?.lowercase() ?: return null
        if (host != PAGES_HOST) return null
        val path = uri.path.orEmpty()
        if (!path.startsWith(STUDIO_PREFIX)) return null
        val id = path.removePrefix(STUDIO_PREFIX).substringBefore('/').lowercase()
        if (id.isEmpty() || id in NOT_A_GAME) return null
        if (id in KNOWN_GAMES) return id
        // 새 게임도 규칙만 맞으면 자동으로 몰입 모드: 3D·2D 게임 폴더 이름
        if (id.endsWith("-3d") || id.endsWith("-2d")) return id
        return null
    }

    /** 지금 화면이 게임이면 true — 상단 바·하단 탭을 숨기고 풀스크린으로 보여 준다. */
    fun isGame(url: String?): Boolean = gameId(url) != null
}
