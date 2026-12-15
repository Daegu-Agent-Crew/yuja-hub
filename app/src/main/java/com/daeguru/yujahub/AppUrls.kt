package com.daeguru.yujahub

import java.net.URI

/**
 * 앱 주소 비교 (v1.1).
 *
 * 하단 탭이 없어지면서 리더↔글쓰기를 홈 카드로 오가게 되어, "이 슬롯이 이미 그 앱을 보여 주고
 * 있는지"와 "지금 화면이 상세 화면(예: 논문 덱 한 편)인지"를 주소로 판단해야 한다.
 * `android.net.Uri` 대신 `java.net.URI`를 써서 JVM 단위 테스트에서도 그대로 돈다.
 */
object AppUrls {

    /**
     * [url]이 [appUrl]로 여는 앱 안의 화면인지.
     *
     * 같은 scheme·host이고, 경로가 앱 경로 아래여야 한다. 앱 주소에 해시 라우트가 있으면
     * (예: `#/requests`) 해시도 그 라우트로 시작해야 한다 — 같은 사이트의 다른 화면과 구분하려고.
     */
    fun isInside(url: String?, appUrl: String?): Boolean {
        val a = parse(url) ?: return false
        val b = parse(appUrl) ?: return false
        if (!a.scheme.equals(b.scheme, ignoreCase = true)) return false
        if (!a.host.equals(b.host, ignoreCase = true)) return false
        val appPath = dirOf(b.path)
        val path = a.path.orEmpty().ifEmpty { "/" }
        if (!(path + "/").startsWith(appPath) && path != appPath.trimEnd('/')) return false
        val appFragment = b.fragment.orEmpty().trimEnd('/')
        if (appFragment.isEmpty()) return true
        return a.fragment.orEmpty().startsWith(appFragment)
    }

    /**
     * [url]의 경로가 [pathPrefix] 아래(그 자체는 아님)인지 — 대구루 리더 v1.6의 `isInsideDetail` 규칙.
     */
    fun isUnderPath(url: String?, pathPrefix: String?): Boolean {
        if (pathPrefix.isNullOrBlank()) return false
        val path = parse(url)?.path ?: return false
        val base = pathPrefix.trim()
        val normalized = if (base.endsWith("/")) base else "$base/"
        return path.startsWith(normalized) && path != base && path != normalized
    }

    /** 경로를 "디렉터리/" 꼴로 — `/a/b/` → `/a/b/`, `/a/b/index.html` → `/a/b/`, 빈 값 → `/`. */
    private fun dirOf(path: String?): String {
        val p = path.orEmpty().ifEmpty { "/" }
        if (p.endsWith("/")) return p
        val last = p.substringAfterLast('/')
        return if (last.contains('.')) p.substringBeforeLast('/') + "/" else "$p/"
    }

    private fun parse(value: String?): URI? {
        if (value.isNullOrBlank()) return null
        return try {
            URI(value.trim()).takeIf { it.scheme != null && it.host != null }
        } catch (e: Exception) {
            null
        }
    }
}
