package com.daeguru.yujahub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * v1.0 1번 기능 — `window.YujaVault` 브리지.
 *
 * 페이지는 `YujaVault.hasKeys()` / `getGeminiKey()` / `getGithubPat()` / `openSettings()`를 부른다.
 * 브리지는 **부르는 순간의 URL**이 믿는 출처가 아니면 아무 값도 주지 않고, 설정 화면 열기도 거부한다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class VaultBridgeTest {

    private val vault = KeyVault(
        MemorySecretStore(
            mapOf(
                KeyVault.KEY_GEMINI to "AIza-vault-key",
                KeyVault.KEY_GITHUB_PAT to "ghp_vault_pat"
            )
        ),
        encrypted = true
    )

    private fun bridge(url: String?, onOpenSettings: () -> Unit = {}) =
        VaultBridge(
            vault = vault,
            currentUrl = { url },
            openSettingsScreen = onOpenSettings,
            // JS 브리지는 백그라운드 스레드에서 부르므로 UI 스레드로 넘겨 실행한다.
            // 테스트에서는 그 넘김을 바로 실행해 확인한다.
            post = { runnable -> runnable.run() }
        )

    @Test
    fun trustedPageGetsTheKeys() {
        val b = bridge("https://daegu-agent-crew.github.io/yuja-hub/writer/")
        assertTrue(b.isTrusted())
        assertTrue(b.hasKeys())
        assertTrue(b.hasGeminiKey())
        assertTrue(b.hasGithubPat())
        assertEquals("AIza-vault-key", b.getGeminiKey())
        assertEquals("ghp_vault_pat", b.getGithubPat())
        assertEquals(1, b.version())
    }

    @Test
    fun localPreviewCountsAsTrusted() {
        val b = bridge("http://localhost:8080/writer/")
        assertEquals("AIza-vault-key", b.getGeminiKey())
    }

    @Test
    fun untrustedPageGetsNothing() {
        val b = bridge("https://evil.example.com/")
        assertFalse(b.isTrusted())
        assertFalse(b.hasKeys())
        assertFalse(b.hasGeminiKey())
        assertEquals("", b.getGeminiKey())
        assertEquals("", b.getGithubPat())
    }

    @Test
    fun pageThatNavigatedAwayLosesAccess() {
        var url = "https://daegu-agent-crew.github.io/a/"
        val b = VaultBridge(vault, { url }, {})
        assertEquals("AIza-vault-key", b.getGeminiKey())
        url = "https://someone-else.github.io/b/"
        assertEquals("", b.getGeminiKey())
        assertFalse(b.hasKeys())
    }

    @Test
    fun openSettingsIsRefusedForUntrustedPages() {
        var opened = false
        bridge("https://evil.example.com/") { opened = true }.openSettings()
        assertFalse(opened)
    }

    @Test
    fun openSettingsFromTrustedPageOpensTheVaultScreen() {
        var opened = false
        bridge("https://daegu-agent-crew.github.io/yuja-hub/") { opened = true }.openSettings()
        assertTrue(opened)
    }

    @Test
    fun openSettingsIsHandedToTheUiThread() {
        // 브리지는 UI 스레드가 아니므로, 실제 앱에서는 Handler로 넘긴다. 넘김이 있는지만 확인한다.
        var posted = 0
        val bridge = VaultBridge(vault, { "https://sfex11.github.io/" }, {}, { runnable -> posted++; runnable.run() })
        bridge.openSettings()
        assertEquals(1, posted)
    }

    @Test
    fun emptyVaultReportsNoKeysButStaysTrusted() {
        val empty = VaultBridge(KeyVault(MemorySecretStore(), true), { "https://sfex11.github.io/" }, {})
        assertTrue(empty.isTrusted())
        assertFalse(empty.hasKeys())
        assertEquals("", empty.getGeminiKey())
    }
}
