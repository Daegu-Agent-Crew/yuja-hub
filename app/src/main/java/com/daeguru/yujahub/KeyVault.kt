package com.daeguru.yujahub

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * 키·토큰을 담는 아주 작은 저장소 인터페이스.
 *
 * 실제 저장 방식([EncryptedSecretStore])과 테스트용 가짜 저장소([MemorySecretStore])를 바꿔 끼우기 위해
 * 한 겹 추상화했다.
 */
interface SecretStore {
    fun get(key: String): String?
    fun put(key: String, value: String?)
    fun contains(key: String): Boolean
}

/** 테스트·대체용 — 프로세스 메모리에만 담는다. */
class MemorySecretStore(initial: Map<String, String> = emptyMap()) : SecretStore {
    private val values = LinkedHashMap<String, String>(initial)

    override fun get(key: String): String? = values[key]

    override fun put(key: String, value: String?) {
        if (value.isNullOrEmpty()) values.remove(key) else values[key] = value
    }

    override fun contains(key: String): Boolean = values.containsKey(key)
}

/** 평문 SharedPreferences에 담는다 — 암호화 저장소를 이 기기에서 열 수 없을 때의 대체 경로. */
class PrefsSecretStore(private val prefs: SharedPreferences) : SecretStore {
    override fun get(key: String): String? = prefs.getString(key, null)
    override fun put(key: String, value: String?) {
        prefs.edit().apply {
            if (value.isNullOrEmpty()) remove(key) else putString(key, value)
        }.apply()
    }

    override fun contains(key: String): Boolean = prefs.contains(key)
}

/**
 * Android Keystore로 암호화한 저장소 (EncryptedSharedPreferences).
 *
 * 앱 전용 파일에 AES-256으로 저장하므로, 폰을 루팅하거나 백업을 뜨지 않는 한 키를 읽을 수 없다.
 * Keystore를 쓸 수 없는 기기·환경(일부 에뮬레이터)에서는 [open]이 null을 돌려주고, 부르는 쪽이
 * [PrefsSecretStore]로 내려간다.
 */
class EncryptedSecretStore private constructor(private val prefs: SharedPreferences) : SecretStore {

    override fun get(key: String): String? = prefs.getString(key, null)

    override fun put(key: String, value: String?) {
        prefs.edit().apply {
            if (value.isNullOrEmpty()) remove(key) else putString(key, value)
        }.apply()
    }

    override fun contains(key: String): Boolean = prefs.contains(key)

    companion object {
        /** 암호화 저장소 파일 이름 — 키 금고 전용. */
        const val FILE = "yuja_hub_vault"

        fun open(context: Context): EncryptedSecretStore? = try {
            val masterKey = MasterKey.Builder(context, MasterKey.DEFAULT_MASTER_KEY_ALIAS)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val prefs = EncryptedSharedPreferences.create(
                context,
                FILE,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            EncryptedSecretStore(prefs)
        } catch (t: Throwable) {
            // Keystore를 쓸 수 없는 환경 — null이면 부르는 쪽이 대체 저장소를 쓴다.
            null
        }
    }
}

/**
 * 통합 금고 (v1.0 1번 기능).
 *
 * Gemini 키와 GitHub PAT를 **앱에 한 번만** 넣어 두고, 앱 안의 모든 화면이 같은 값을 쓴다.
 * APK를 다시 깔거나 다른 앱(리더·글쓰기)을 오가도 키를 다시 입력할 필요가 없다.
 *
 * 값은 [EncryptedSecretStore]에만 두고, 서버·GitHub 저장소·로그에는 남기지 않는다.
 */
class KeyVault(
    private val store: SecretStore,
    /** 이 기기에서 암호화 저장소를 실제로 썼는지(아니면 대체 저장소). */
    val encrypted: Boolean
) {

    fun geminiKey(): String? = store.get(KEY_GEMINI)?.takeIf { it.isNotBlank() }

    fun githubPat(): String? = store.get(KEY_GITHUB_PAT)?.takeIf { it.isNotBlank() }

    fun hasGeminiKey(): Boolean = geminiKey() != null

    fun hasGithubPat(): Boolean = githubPat() != null

    fun hasKeys(): Boolean = hasGeminiKey() || hasGithubPat()

    /**
     * 두 값을 한 번에 저장한다. null·빈 문자열은 "그대로 두기"가 아니라 **지우기**다
     * (설정 화면에서 한 칸만 비우고 저장하면 그 키가 없어진다 — 화면이 그렇게 안내한다).
     */
    fun save(geminiKey: String?, githubPat: String?) {
        store.put(KEY_GEMINI, geminiKey?.trim())
        store.put(KEY_GITHUB_PAT, githubPat?.trim())
    }

    fun clear() {
        store.put(KEY_GEMINI, null)
        store.put(KEY_GITHUB_PAT, null)
    }

    companion object {
        const val KEY_GEMINI = "gemini_api_key"
        const val KEY_GITHUB_PAT = "github_pat"

        /** 평문 대체 저장소 파일 이름. */
        const val FALLBACK_PREFS = "yuja_hub_vault_fallback"

        /** 프로세스 안에서 하나만 쓰는 금고 — 설정 화면에서 저장한 값이 다른 화면에 바로 보이게. */
        @Volatile
        private var sharedInstance: KeyVault? = null

        /**
         * 앱 전체가 함께 쓰는 금고. [EncryptedSharedPreferences] 인스턴스는 값을 메모리에 캐시하므로,
         * 화면마다 새로 열면 설정에서 저장한 값이 다른 화면에 늦게 보인다. 그래서 하나만 연다.
         */
        fun get(context: Context): KeyVault = sharedInstance ?: synchronized(this) {
            sharedInstance ?: create(context.applicationContext).also { sharedInstance = it }
        }

        /** 테스트가 금고 상태를 초기화할 때 쓴다. */
        internal fun resetShared() {
            synchronized(this) { sharedInstance = null }
        }

        /**
         * 이 기기의 금고를 새로 연다. 암호화 저장소를 열 수 없으면 기기 전용 평문 저장소로 내려가고,
         * [KeyVault.encrypted]가 false가 되어 설정 화면이 그 사실을 알려 준다.
         */
        fun create(context: Context): KeyVault {
            val encrypted = EncryptedSecretStore.open(context)
            if (encrypted != null) return KeyVault(encrypted, true)
            val prefs = context.getSharedPreferences(FALLBACK_PREFS, Context.MODE_PRIVATE)
            return KeyVault(PrefsSecretStore(prefs), false)
        }
    }
}
