package com.daeguru.yujahub

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * v1.0 1번 기능 — 금고·핸드오프 브리지의 출처 게이트.
 *
 * 키와 글은 **믿는 출처에만** 간다: 크루 Pages, 사용자 개인 Pages, file://, localhost.
 * 그 밖의 사이트·다른 github.io(남의 Pages)·잘못된 주소는 전부 막힌다.
 */
class TrustedOriginsTest {

    @Test
    fun crewPagesAreTrusted() {
        assertTrue(TrustedOrigins.isTrusted("https://daegu-agent-crew.github.io/yuja-hub/writer/"))
        assertTrue(TrustedOrigins.isTrusted("https://daegu-agent-crew.github.io/sf-daily/?a=1#b"))
        assertTrue(TrustedOrigins.isTrusted("http://daegu-agent-crew.github.io/"))
    }

    @Test
    fun personalPagesAreTrusted() {
        assertTrue(TrustedOrigins.isTrusted("https://sfex11.github.io/game/"))
    }

    @Test
    fun localAndFileSourcesAreTrusted() {
        assertTrue(TrustedOrigins.isTrusted("file:///android_asset/writer/index.html"))
        assertTrue(TrustedOrigins.isTrusted("http://localhost:8080/preview"))
        assertTrue(TrustedOrigins.isTrusted("http://127.0.0.1:3000/"))
        assertTrue(TrustedOrigins.isTrusted("http://10.0.2.2:5173/"))
    }

    @Test
    fun foreignSitesAndOtherPagesAreBlocked() {
        assertFalse(TrustedOrigins.isTrusted("https://evil.example.com/"))
        // 같은 github.io라도 남의 Pages는 막는다 — 키가 새면 안 되는 곳이다.
        assertFalse(TrustedOrigins.isTrusted("https://someone-else.github.io/app/"))
        assertFalse(TrustedOrigins.isTrusted("https://github.com/Daegu-Agent-Crew/yuja-hub"))
        assertFalse(TrustedOrigins.isTrusted("https://daegu-agent-crew.github.io.evil.com/"))
    }

    @Test
    fun emptyAndOddValuesAreBlocked() {
        assertFalse(TrustedOrigins.isTrusted(null))
        assertFalse(TrustedOrigins.isTrusted(""))
        assertFalse(TrustedOrigins.isTrusted("   "))
        assertFalse(TrustedOrigins.isTrusted("about:blank"))
        assertFalse(TrustedOrigins.isTrusted("javascript:alert(1)"))
        assertFalse(TrustedOrigins.isTrusted("data:text/html,<h1>x</h1>"))
        assertFalse(TrustedOrigins.isTrusted("not a url"))
    }

    @Test
    fun describeGivesTheHostForDisplay() {
        assertTrue(TrustedOrigins.describe("https://daegu-agent-crew.github.io/x/") == "daegu-agent-crew.github.io")
        assertTrue(TrustedOrigins.describe("file:///sdcard/x.html") == "file://")
    }
}
