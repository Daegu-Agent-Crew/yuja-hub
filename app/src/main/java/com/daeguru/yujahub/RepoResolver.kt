package com.daeguru.yujahub

/**
 * 지금 보고 있는 URL에서 피드백 이슈를 남길 저장소를 알아낸다(v1.5 3번 기능).
 *
 * v1.4까지는 지금 열려 있는 **탭**의 저장소로만 이슈를 보낼 수 있었다. 허브(v1.5)에서는 한 탭 안에서
 * 여러 저장소의 화면을 오가므로, 탭이 아니라 **URL의 호스트와 첫 경로**로 저장소를 판단한다.
 *
 * - `https://daegu-agent-crew.github.io/<repo>/...` → `<repo>` (GitHub Pages는 저장소 이름이 첫 경로다)
 * - `https://github.com/Daegu-Agent-Crew/<repo>/...` → `<repo>`
 * - 그 밖의 호스트(유튜브·외부 사이트) → null (부르는 쪽이 탭 기본값으로 되돌린다)
 *
 * Android 클래스에 기대지 않는 순수 Kotlin이라 단위 테스트로 바로 검증한다.
 */
object RepoResolver {

    const val OWNER = "Daegu-Agent-Crew"

    private const val PAGES_HOST = "daegu-agent-crew.github.io"
    private const val GITHUB_HOST = "github.com"
    private const val GITHUB_WWW_HOST = "www.github.com"

    /** 첫 경로가 저장소 이름이 아니라 사이트 자체의 파일·폴더인 경우. */
    private val NOT_A_REPO = setOf(
        "assets", "index.html", "404.html", "favicon.ico", "robots.txt", "sitemap.xml"
    )

    /** URL에서 저장소 이름을 찾는다. 못 찾으면 null. */
    fun detect(url: String?): String? {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty()) return null
        val uri = try {
            java.net.URI(raw)
        } catch (e: Exception) {
            return null
        }
        val host = uri.host?.lowercase() ?: return null
        val path = uri.path.orEmpty()
        return when (host) {
            PAGES_HOST -> pagesRepo(path)
            GITHUB_HOST, GITHUB_WWW_HOST -> githubRepo(path)
            else -> null
        }
    }

    /** `/<repo>/...` 의 첫 칸. */
    private fun pagesRepo(path: String): String? {
        val segment = path.trim('/').substringBefore('/')
        return validRepo(segment)?.takeIf { it.lowercase() !in NOT_A_REPO }
    }

    /** `/Daegu-Agent-Crew/<repo>/...` 의 두 번째 칸. */
    private fun githubRepo(path: String): String? {
        val parts = path.trim('/').split('/')
        if (parts.size < 2) return null
        if (!parts[0].equals(OWNER, ignoreCase = true)) return null
        return validRepo(parts[1])
    }

    /** 저장소 이름으로 볼 수 있는 문자열인지(공백·특수문자 제외). */
    private fun validRepo(value: String?): String? {
        val v = value?.trim().orEmpty()
        if (v.isEmpty()) return null
        if (!v.matches(Regex("[A-Za-z0-9._-]+"))) return null
        if (v == "." || v == "..") return null
        return v
    }
}
