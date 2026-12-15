package com.daeguru.yujahub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * v1.0 1번 기능 — 통합 금고.
 *
 * 저장·삭제·조회 규칙을 저장 방식과 분리해 확인한다. 실제 기기에서는
 * [EncryptedSecretStore](EncryptedSharedPreferences)가 쓰이고, 열 수 없는 환경에서는
 * [PrefsSecretStore]로 내려가되 [KeyVault.encrypted]가 false가 된다.
 */
class KeyVaultTest {

    private fun vault(vararg pairs: Pair<String, String>) =
        KeyVault(MemorySecretStore(mapOf(*pairs)), encrypted = true)

    @Test
    fun emptyVaultHasNoKeys() {
        val v = vault()
        assertFalse(v.hasKeys())
        assertFalse(v.hasGeminiKey())
        assertFalse(v.hasGithubPat())
        assertNull(v.geminiKey())
        assertNull(v.githubPat())
    }

    @Test
    fun saveStoresBothKeysTrimmed() {
        val v = vault()
        v.save("  AIza-test  ", "\nghp_test\n")
        assertEquals("AIza-test", v.geminiKey())
        assertEquals("ghp_test", v.githubPat())
        assertTrue(v.hasKeys())
    }

    @Test
    fun blankValuesRemoveTheKey() {
        val v = vault(KeyVault.KEY_GEMINI to "AIza-test", KeyVault.KEY_GITHUB_PAT to "ghp_test")
        v.save("", "ghp_test")
        assertNull("빈 칸은 지우기", v.geminiKey())
        assertEquals("ghp_test", v.githubPat())
        v.save(null, null)
        assertFalse(v.hasKeys())
    }

    @Test
    fun clearRemovesEverything() {
        val v = vault(KeyVault.KEY_GEMINI to "a", KeyVault.KEY_GITHUB_PAT to "b")
        v.clear()
        assertFalse(v.hasKeys())
    }

    @Test
    fun whitespaceOnlyStoredValueCountsAsMissing() {
        val v = vault(KeyVault.KEY_GEMINI to "   ")
        assertNull(v.geminiKey())
        assertTrue(v.hasKeys().not())
    }

    @Test
    fun storageModeIsReported() {
        assertTrue(KeyVault(MemorySecretStore(), encrypted = true).encrypted)
        assertFalse(KeyVault(MemorySecretStore(), encrypted = false).encrypted)
    }
}
