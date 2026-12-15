package com.daeguru.yujahub

import android.widget.TextView
import androidx.test.core.app.ApplicationProvider
import com.google.android.material.button.MaterialButton
import com.google.android.material.textfield.TextInputEditText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/**
 * v1.0 1번 기능 — 네이티브 설정(키 금고) 화면.
 *
 * 한 번 넣은 키는 끝 4자리로만 보여 주고(전문은 다시 보여 주지 않는다), 저장 결과는
 * 같은 금고([KeyVault])에서 다시 읽힌다. 「모두 삭제」는 확인을 받은 뒤에 비운다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class SettingsScreenTest {

    @Before
    fun resetVault() {
        // 같은 JVM에서 도는 다른 테스트가 남긴 키를 지우고, 앱이 함께 쓰는 금고도 새로 연다.
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        KeyVault.create(context).clear()
        KeyVault.resetShared()
    }

    private fun launch(): SettingsActivity =
        Robolectric.buildActivity(SettingsActivity::class.java).setup().get()

    @Test
    fun emptyVaultSaysSoAndShowsStorageMode() {
        val activity = launch()
        val status = activity.findViewById<TextView>(R.id.text_vault_status)
        assertTrue(status.text.toString().contains("아직 저장된 키가 없습니다"))
        val mode = activity.findViewById<TextView>(R.id.text_storage_mode)
        assertTrue(mode.text.toString().startsWith("저장 방식:"))
    }

    @Test
    fun savingKeysStoresThemAndShowsOnlyLastFour() {
        val activity = launch()
        activity.findViewById<TextInputEditText>(R.id.input_gemini).setText("AIzaTESTKEY9999")
        activity.findViewById<TextInputEditText>(R.id.input_pat).setText("ghp_patkey7777")
        activity.findViewById<MaterialButton>(R.id.btn_save_keys).performClick()

        val status = activity.findViewById<TextView>(R.id.text_vault_status).text.toString()
        assertTrue("끝 4자리만", status.contains("9999"))
        assertTrue(status.contains("7777"))
        assertTrue("키 전문은 화면에 남기지 않는다", !status.contains("AIzaTESTKEY"))

        // 같은 금고에서 그대로 읽힌다 — 앱 안의 웹 화면이 쓰는 값과 같다.
        val vault = KeyVault.get(activity)
        assertEquals("AIzaTESTKEY9999", vault.geminiKey())
        assertEquals("ghp_patkey7777", vault.githubPat())

        // 저장하면 입력칸은 비운다(어깨너머로 보이지 않게).
        assertEquals("", activity.findViewById<TextInputEditText>(R.id.input_gemini).text?.toString())
    }

    @Test
    fun emptyBothFieldsDoesNothing() {
        val activity = launch()
        activity.findViewById<MaterialButton>(R.id.btn_save_keys).performClick()
        assertNull(KeyVault.get(activity).geminiKey())
    }

    @Test
    fun clearAsksFirstThenEmptiesTheVault() {
        val activity = launch()
        val vault = KeyVault.get(activity)
        vault.save("AIzaX", "ghpY")

        activity.findViewById<MaterialButton>(R.id.btn_clear_keys).performClick()
        val dialog = ShadowDialog.getLatestDialog() as androidx.appcompat.app.AlertDialog
        assertTrue("확인을 먼저 받는다", dialog.isShowing)
        dialog.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).performClick()
        // AlertDialog의 버튼 클릭은 핸들러 메시지로 리스너를 부른다 — 메시지를 돌려 준다.
        shadowOf(android.os.Looper.getMainLooper()).idle()

        assertNull(KeyVault.get(activity).geminiKey())
        assertNull(KeyVault.get(activity).githubPat())
    }
}
