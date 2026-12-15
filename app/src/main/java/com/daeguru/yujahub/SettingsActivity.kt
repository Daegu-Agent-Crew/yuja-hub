package com.daeguru.yujahub

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.materialswitch.MaterialSwitch
import com.google.android.material.snackbar.Snackbar
import com.google.android.material.textfield.TextInputEditText

/**
 * 설정 · 키 금고 (v1.0 1번 기능의 네이티브 화면).
 *
 * Gemini 키와 GitHub PAT를 여기서 **한 번만** 넣는다. 값은 [KeyVault]를 통해
 * EncryptedSharedPreferences(Android Keystore, AES-256)에 저장되고, 앱 안의 모든 웹 화면은
 * `window.YujaVault`로 이 값을 읽어 간다(믿는 출처에서만).
 *
 * 화면에는 저장 여부를 끝 4자리로만 보여 준다 — 키 전문은 다시 보여 주지 않는다.
 * (앱 화면을 캡처해 공유해도 키가 찍히지 않게 하려는 의도다.)
 */
class SettingsActivity : AppCompatActivity() {

    private lateinit var vault: KeyVault
    private lateinit var status: TextView
    private lateinit var storageMode: TextView
    private lateinit var inputGemini: TextInputEditText
    private lateinit var inputPat: TextInputEditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)
        vault = KeyVault.get(this)

        findViewById<MaterialToolbar>(R.id.settings_toolbar).setNavigationOnClickListener { finish() }
        status = findViewById(R.id.text_vault_status)
        storageMode = findViewById(R.id.text_storage_mode)
        inputGemini = findViewById(R.id.input_gemini)
        inputPat = findViewById(R.id.input_pat)

        storageMode.text = getString(
            if (vault.encrypted) R.string.settings_storage_encrypted else R.string.settings_storage_plain
        )

        findViewById<TextView>(R.id.link_gemini).setOnClickListener {
            open("https://aistudio.google.com/app/apikey")
        }
        findViewById<TextView>(R.id.link_pat).setOnClickListener {
            open("https://github.com/settings/tokens")
        }

        findViewById<MaterialButton>(R.id.btn_save_keys).setOnClickListener { saveKeys() }
        findViewById<MaterialButton>(R.id.btn_clear_keys).setOnClickListener { confirmClear() }

        // v1.1 — 화면 설정. 바꾸면 바로 저장하고, 메인 화면은 돌아올 때(onResume) 다시 읽는다.
        // 키가 바뀐 것은 아니므로 결과(RESULT_OK)는 건드리지 않는다 — 글쓰기 화면을 새로고침하지 않게.
        findViewById<MaterialSwitch>(R.id.switch_address_bar).apply {
            isChecked = DisplayPrefs.showAddressBar(this@SettingsActivity)
            setOnCheckedChangeListener { _, checked ->
                DisplayPrefs.setShowAddressBar(this@SettingsActivity, checked)
            }
        }
        findViewById<TextView>(R.id.link_registry).setOnClickListener {
            open(RegistryLoader.DEFAULT_URL)
        }

        renderStatus()
    }

    /** 지금 저장된 키를 끝 4자리로만 보여 준다. */
    private fun renderStatus() {
        val gemini = vault.geminiKey()
        val pat = vault.githubPat()
        val lines = ArrayList<String>()
        if (gemini == null) lines.add(getString(R.string.settings_status_empty))
        if (gemini != null) {
            lines.add(getString(R.string.settings_status_gemini, gemini.takeLast(4)))
        }
        if (pat != null) {
            lines.add(getString(R.string.settings_status_pat, pat.takeLast(4)))
        }
        status.text = lines.joinToString("\n")
    }

    /**
     * 저장 — 칸을 비워 두면 그 키는 지워진다(입력하지 않은 칸은 지금 값을 그대로 둔다).
     * 두 칸 모두 비어 있고 저장된 값이 없으면 저장할 것이 없다고 알려 준다.
     */
    private fun saveKeys() {
        val geminiInput = inputGemini.text?.toString()?.trim().orEmpty()
        val patInput = inputPat.text?.toString()?.trim().orEmpty()
        if (geminiInput.isEmpty() && patInput.isEmpty()) {
            Snackbar.make(inputGemini, "넣을 키를 입력해 주세요.", Snackbar.LENGTH_SHORT).show()
            return
        }
        val gemini = if (geminiInput.isEmpty()) vault.geminiKey() else geminiInput
        val pat = if (patInput.isEmpty()) vault.githubPat() else patInput
        vault.save(gemini, pat)
        inputGemini.setText("")
        inputPat.setText("")
        renderStatus()
        Snackbar.make(inputGemini, R.string.settings_saved, Snackbar.LENGTH_SHORT).show()
        setResult(Activity.RESULT_OK, Intent().putExtra(EXTRA_KEYS_CHANGED, true))
    }

    private fun confirmClear() {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.settings_clear)
            .setMessage("Gemini 키와 GitHub PAT를 이 기기에서 지웁니다. 계속할까요?")
            .setPositiveButton(R.string.settings_clear) { _, _ ->
                vault.clear()
                renderStatus()
                Snackbar.make(inputGemini, R.string.settings_cleared, Snackbar.LENGTH_SHORT).show()
                setResult(Activity.RESULT_OK, Intent().putExtra(EXTRA_KEYS_CHANGED, true))
            }
            .setNegativeButton(R.string.settings_close, null)
            .show()
    }

    private fun open(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (e: Exception) {
            Snackbar.make(inputGemini, "링크를 열 수 없습니다: $url", Snackbar.LENGTH_LONG).show()
        }
    }

    companion object {
        const val EXTRA_KEYS_CHANGED = "keys_changed"

        /** 단위 테스트·다른 화면에서 금고를 같은 규칙으로 열기 위한 진입점. */
        fun vaultIn(activity: Activity): KeyVault = KeyVault.get(activity)
    }
}
