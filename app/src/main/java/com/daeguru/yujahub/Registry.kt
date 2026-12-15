package com.daeguru.yujahub

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.net.HttpURLConnection
import java.net.URL

/**
 * 허브에 뜨는 앱(미니앱) 한 칸.
 *
 * 앱을 다시 빌드하지 않고 GitHub Pages의 `registry.json` 한 줄로 새 앱을 추가하기 위한 데이터다.
 * - [slot] 어느 슬롯에서 열지 — `reader`(리더 WebView) 또는 `writer`(글쓰기 WebView).
 * - [kind] 어떻게 그릴지 — `app`(카드) · `game`(몰입 모드 행) · `writer`(글쓰기 카드) · `group`(하위 목록).
 * - [repo] 피드백 이슈를 남길 저장소(URL 자동 감지가 실패했을 때의 기본값).
 * - [children] 그룹 카드의 하위 화면(예: 리더 → SF·삼체·AI뉴스·논문·요구사항).
 */
data class MiniApp(
    val id: String,
    val emoji: String,
    val title: String,
    val subtitle: String,
    val url: String,
    val repo: String,
    val slot: String = SLOT_READER,
    val kind: String = KIND_APP,
    val badge: String? = null,
    val featured: Boolean = false,
    val children: List<MiniApp> = emptyList(),
    /**
     * 이 경로 아래는 「상세 화면」(예: 논문 덱 한 편) — ← 한 번이면 이 앱의 첫 화면(목록)으로 나간다.
     * 대구루 리더 v1.6의 `ReaderTab.detailPathPrefix`를 레지스트리 필드로 되살린 것. 없으면 null.
     */
    val detailPathPrefix: String? = null
) {
    val isGroup: Boolean get() = kind == KIND_GROUP || children.isNotEmpty()
    val isWriter: Boolean get() = slot == SLOT_WRITER || kind == KIND_WRITER
    val isGame: Boolean get() = kind == KIND_GAME

    companion object {
        const val SLOT_READER = "reader"
        const val SLOT_WRITER = "writer"

        const val KIND_APP = "app"
        const val KIND_GAME = "game"
        const val KIND_WRITER = "writer"
        const val KIND_GROUP = "group"
    }
}

/** 레지스트리 한 벌 — `docs/registry.json`의 뿌리. */
data class Registry(
    val version: Int,
    val updatedAt: String?,
    val apps: List<MiniApp>
) {
    /** 글쓰기 슬롯 앱(첫 번째). 레지스트리에 없으면 null. */
    val writerApp: MiniApp? get() = apps.firstOrNull { it.isWriter }

    /**
     * 리더 슬롯의 첫 화면 — 리더 그룹이 있으면 그 그룹의 대표 주소, 없으면 첫 리더 앱.
     *
     * 그룹(「리더」)을 먼저 보는 이유: 슬롯 첫 화면은 사람이 가장 먼저 여는 화면이라,
     * 목록에 먼저 적힌 부가 앱(유튜브 대시보드 등)이 아니라 리더 자체가 열려야 한다.
     */
    val readerHome: MiniApp?
        get() = apps.firstOrNull { it.slot == MiniApp.SLOT_READER && it.isGroup && it.url.isNotBlank() }
            ?: apps.firstOrNull { it.slot == MiniApp.SLOT_READER && !it.isGroup && it.url.isNotBlank() }

    /** 런처에 그릴 게임들 — 그룹의 하위 항목까지 펼친다. */
    val games: List<MiniApp>
        get() = flatten().filter { it.isGame && it.url.isNotBlank() }

    /** 그룹의 하위 항목까지 모두 편 목록. */
    fun flatten(): List<MiniApp> = apps.flatMap { app -> listOf(app) + app.children }

    /** id로 앱 찾기(하위 항목 포함). */
    fun find(id: String): MiniApp? = flatten().firstOrNull { it.id == id }

    companion object {
        val EMPTY = Registry(version = 1, updatedAt = null, apps = emptyList())
    }
}

/**
 * 레지스트리 JSON 해석 — 관대하게 읽는다.
 *
 * 저장소에 올라오는 `registry.json`이 사람 손으로 고쳐지므로, 한 항목이 망가져도 나머지는 살린다.
 * 필수는 `id`·`title`·`url`뿐이고(그룹은 url 없이 children만), 모르는 키는 무시한다.
 */
object RegistryParser {

    fun parse(json: String?): Registry? {
        val raw = json?.trim().orEmpty()
        if (raw.isEmpty()) return null
        val root = try {
            JSONObject(raw)
        } catch (e: Exception) {
            return null
        }
        val array = root.optJSONArray("apps") ?: return null
        val apps = parseApps(array)
        if (apps.isEmpty()) return null
        return Registry(
            version = root.optInt("version", 1),
            updatedAt = root.optString("updatedAt", "").takeIf { it.isNotBlank() },
            apps = apps
        )
    }

    private fun parseApps(array: JSONArray): List<MiniApp> {
        val out = ArrayList<MiniApp>()
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            parseApp(item)?.let { out.add(it) }
        }
        return out
    }

    private fun parseApp(item: JSONObject): MiniApp? {
        val id = item.optString("id", "").trim()
        val title = item.optString("title", "").trim()
        if (id.isEmpty()) return null
        val url = item.optString("url", "").trim()
        val children = item.optJSONArray("children")?.let { parseApps(it) }.orEmpty()
        if (url.isEmpty() && children.isEmpty()) return null
        val kind = when {
            item.optString("kind", "").trim().isNotEmpty() -> item.optString("kind").trim()
            children.isNotEmpty() -> MiniApp.KIND_GROUP
            else -> MiniApp.KIND_APP
        }
        val slot = item.optString("slot", "").trim().ifEmpty {
            if (kind == MiniApp.KIND_WRITER) MiniApp.SLOT_WRITER else MiniApp.SLOT_READER
        }
        return MiniApp(
            id = id,
            emoji = item.optString("emoji", "").trim().ifEmpty { "📱" },
            title = title.ifEmpty { id },
            subtitle = item.optString("subtitle", "").trim(),
            url = url,
            repo = item.optString("repo", "").trim().ifEmpty { RepoResolver.detect(url) ?: "yuja-hub" },
            slot = if (slot == MiniApp.SLOT_WRITER) MiniApp.SLOT_WRITER else MiniApp.SLOT_READER,
            kind = when (kind) {
                MiniApp.KIND_GAME, MiniApp.KIND_WRITER, MiniApp.KIND_GROUP -> kind
                else -> MiniApp.KIND_APP
            },
            badge = item.optString("badge", "").trim().takeIf { it.isNotEmpty() },
            featured = item.optBoolean("featured", false),
            children = children,
            detailPathPrefix = item.optString("detailPathPrefix", "").trim().takeIf { it.isNotEmpty() }
        )
    }
}

/** 레지스트리를 어디서 읽었는지 — 화면에 그대로 적어 준다. */
enum class RegistrySource {
    /** GitHub Pages에서 방금 받음. */
    NETWORK,

    /** 지난번에 받아 둔 사본. */
    CACHE,

    /** 앱 assets에 들어 있는 기본 목록(네트워크·사본 모두 없을 때). */
    BUNDLED
}

data class RegistryResult(val registry: Registry, val source: RegistrySource)

/** 네트워크에서 글을 받아 오는 최소 도구 — 테스트에서 가짜로 바꿔 끼운다. */
fun interface TextFetcher {
    /** 못 받으면 null. */
    fun fetch(url: String): String?
}

/**
 * 레지스트리 로더 (v1.0 2번 기능).
 *
 * 순서: **받기 → 저장 → 실패하면 저장된 사본 → 그것도 없으면 앱에 넣어 둔 기본 목록**.
 * 이렇게 하면 인터넷이 없거나 Pages가 잠시 죽어도 홈 화면이 비지 않는다.
 */
class RegistryLoader(
    private val context: Context,
    private val prefs: SharedPreferences,
    private val fetcher: TextFetcher = HttpTextFetcher(),
    private val url: String = DEFAULT_URL
) {

    /** 불러오기 — 네트워크를 쓰므로 UI 스레드가 아닌 곳에서 부른다. */
    fun load(): RegistryResult {
        val fetched = try {
            fetcher.fetch(url)
        } catch (e: Exception) {
            null
        }
        val fromNetwork = RegistryParser.parse(fetched)
        if (fromNetwork != null) {
            prefs.edit().putString(KEY_CACHE, fetched).apply()
            return RegistryResult(fromNetwork, RegistrySource.NETWORK)
        }
        val cached = RegistryParser.parse(prefs.getString(KEY_CACHE, null))
        if (cached != null) return RegistryResult(cached, RegistrySource.CACHE)
        return RegistryResult(bundled(), RegistrySource.BUNDLED)
    }

    /** 앱에 들어 있는 기본 목록 — 네트워크·사본이 모두 없을 때의 마지막 그물. */
    fun bundled(): Registry {
        val text = try {
            context.assets.open(BUNDLED_ASSET).bufferedReader().use(BufferedReader::readText)
        } catch (e: Exception) {
            ""
        }
        return RegistryParser.parse(text) ?: Registry.EMPTY
    }

    /** 저장된 사본(테스트·디버그 확인용). */
    fun cached(): Registry? = RegistryParser.parse(prefs.getString(KEY_CACHE, null))

    companion object {
        const val DEFAULT_URL = "https://daegu-agent-crew.github.io/yuja-hub/registry.json"
        const val BUNDLED_ASSET = "registry_fallback.json"
        const val PREFS = "yuja_hub_registry"
        const val KEY_CACHE = "registry_json"
    }
}

/** HttpURLConnection으로 UTF-8 글을 받는다(외부 라이브러리 없이). */
class HttpTextFetcher(
    private val connectTimeoutMs: Int = 8000,
    private val readTimeoutMs: Int = 10000
) : TextFetcher {

    override fun fetch(url: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Cache-Control", "no-cache")
                setRequestProperty("User-Agent", "YujaHub-Android")
            }
            val code = conn.responseCode
            if (code !in 200..299) return null
            conn.inputStream.bufferedReader(Charsets.UTF_8).use(BufferedReader::readText)
        } catch (e: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }
}
