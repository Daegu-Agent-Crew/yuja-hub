package com.daeguru.yujahub

/**
 * 상단 제목을 눌렀을 때 보여 주는 **현재 화면 상세**(v1.6 1·2번 기능)의 입력.
 *
 * Android 클래스에 기대지 않는 순수 데이터라, 화면 없이 단위 테스트로 주소·저장소 판단을 확인한다.
 */
data class ScreenSource(
    /** 지금 탭의 이름(예: "논문 데크", "허브"). */
    val tabTitle: String,
    /** 탭 첫 화면 주소(허브 탭은 빈 문자열). */
    val tabUrl: String,
    /** 탭의 기본 저장소(URL에서 저장소를 못 알아냈을 때 쓴다). */
    val tabRepo: String,
    /** 허브 탭인지(첫 화면이 카드 목록). */
    val isHub: Boolean = false,
    /** 지금 WebView가 열고 있는 주소(아직 없으면 null·about:blank). */
    val webUrl: String? = null,
    /** 지금 웹 문서의 제목(없으면 null). */
    val webTitle: String? = null,
    /** 허브에서 연 카드의 제목(카드 목록이면 null). */
    val hubCardTitle: String? = null,
    /** 허브에서 연 카드의 주소(카드 목록이면 null). */
    val hubCardUrl: String? = null
)

/**
 * 상세 시트에 그대로 그리는 값들.
 *
 * - [title] **전체 제목** — 지금 문서의 제목, 없으면 카드 제목, 그것도 없으면 탭 이름.
 *   앱바에서 한 줄로 잘린 제목을 여기서는 여러 줄로 다 보여 준다.
 * - [cardTitle] 허브에서 연 카드의 제목(전체 제목과 다를 때만).
 * - [address] **복사할 전체 주소**. http/https 주소만 담는다(쿼리·프래그먼트까지 그대로).
 *   허브 카드 목록처럼 앱 안의 화면이면 null이고, 그 이유를 [addressNote]가 설명한다.
 * - [repo] 연결 저장소, [repoFromUrl]이 참이면 URL에서 감지한 것.
 */
data class ScreenInfo(
    val tabTitle: String,
    val title: String,
    val cardTitle: String?,
    val address: String?,
    val addressNote: String?,
    val repo: String,
    val repoFromUrl: Boolean
) {
    val hasAddress: Boolean get() = !address.isNullOrBlank()
}

/**
 * 화면 상세 값 계산(v1.6).
 *
 * v1.5까지는 상단 앱바가 제목·주소를 한 줄로 잘라 보여 줄 뿐이라, 지금 보고 있는 화면의 **전체 주소**를
 * 확인하거나 복사할 방법이 없었다. 여기서는 그 값을 다음 순서로 정한다.
 *
 * 1. WebView가 실제로 연 http/https 주소 — 있으면 그것이 정답이다(`?query`·`#fragment`까지 그대로).
 * 2. 허브 카드 화면인데 아직 로드 전 — 고른 카드의 주소를 보여 준다.
 * 3. 허브 카드 목록(앱 안의 화면) — 복사할 주소가 없다고 알려 준다.
 * 4. 일반 탭이 아직 로드 전 — 그 탭의 첫 화면 주소를 보여 준다.
 *
 * 저장소는 그 주소에서 [RepoResolver]로 알아내고, 못 알아내면 탭 기본값으로 되돌린다.
 */
object ScreenInfoResolver {

    fun resolve(source: ScreenSource): ScreenInfo {
        val web = source.webUrl?.trim().orEmpty()
        val cardUrl = source.hubCardUrl?.trim().orEmpty()
        val homeUrl = source.tabUrl.trim()

        val address: String?
        val note: String?
        when {
            isHttpUrl(web) -> {
                address = web
                note = null
            }
            source.isHub && cardUrl.isNotEmpty() -> {
                address = cardUrl
                note = "카드를 아직 열지 않아 카드 주소를 보여 줍니다."
            }
            source.isHub -> {
                address = null
                note = "허브 카드 목록은 앱 안의 화면이라 복사할 주소가 없습니다. 카드를 열면 그 주소를 여기서 복사할 수 있습니다."
            }
            homeUrl.isNotEmpty() -> {
                address = homeUrl
                note = "탭 첫 화면 주소입니다(아직 불러오지 않음)."
            }
            else -> {
                address = null
                note = "복사할 주소가 없습니다."
            }
        }

        val detected = RepoResolver.detect(address)
        val cardTitle = source.hubCardTitle?.trim().orEmpty()
        val webTitle = source.webTitle?.trim().orEmpty()
        // 전체 제목 — 지금 문서 제목이 가장 정확하고, 없으면 카드, 그것도 없으면 탭 이름.
        val title = when {
            webTitle.isNotEmpty() && webTitle != address -> webTitle
            cardTitle.isNotEmpty() -> cardTitle
            else -> source.tabTitle
        }
        val subtitle = cardTitle.takeIf { it.isNotEmpty() && it != title }

        return ScreenInfo(
            tabTitle = source.tabTitle,
            title = title,
            cardTitle = subtitle,
            address = address,
            addressNote = note,
            repo = detected ?: source.tabRepo,
            repoFromUrl = detected != null
        )
    }

    /** 복사할 수 있는 주소인지 — http/https이면서 호스트가 있는 주소만. */
    fun isHttpUrl(url: String?): Boolean {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty()) return false
        val uri = try {
            java.net.URI(raw)
        } catch (e: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "http" && scheme != "https") return false
        return !uri.host.isNullOrBlank()
    }
}
