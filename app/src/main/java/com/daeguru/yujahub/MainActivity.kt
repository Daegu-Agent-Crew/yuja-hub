package com.daeguru.yujahub

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.content.res.AppCompatResources
import androidx.core.graphics.drawable.DrawableCompat
import androidx.core.view.WindowCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.button.MaterialButton
import com.google.android.material.color.MaterialColors
import com.google.android.material.floatingactionbutton.FloatingActionButton
import com.google.android.material.snackbar.Snackbar
import java.util.concurrent.Executors

/**
 * 유자 허브 — **네이티브 껍데기 1개 + 웹 미니앱 슬롯** (v1.0).
 *
 * 통합 앱 셸의 세 기둥:
 *  1. **통합 키 금고** — Gemini 키·GitHub PAT를 [KeyVault](EncryptedSharedPreferences)에 한 번만 넣고,
 *     앱 안의 웹 화면이 `window.YujaVault`로 읽어 간다([VaultBridge]). 믿는 출처에서만 열린다.
 *  2. **동적 미니앱 레지스트리** — 홈 탭 카드는 `docs/registry.json`(GitHub Pages)에서 받아 그린다
 *     ([RegistryLoader] → [HubLauncherView]). 인터넷이 없으면 저장된 사본, 그것도 없으면 앱에 넣은
 *     기본 목록을 쓴다. 새 앱은 JSON 한 줄이면 생기고, APK를 다시 빌드할 필요가 없다.
 *  3. **리더 → 글쓰기 원터치** — 「✍️ 이 글로 글쓰기」를 누르면 지금 화면의 `{title, url, text}`를
 *     캐내([HandoffExtractor]) 글쓰기 슬롯으로 넘긴다([HandoffBridge], `localStorage`, 주소 파라미터,
 *     주입 스크립트 네 경로).
 *
 * 대구루 리더(v1.6)에서 검증된 셸 기능을 그대로 물려받았다:
 *  - 탭마다 WebView를 미리 만들어 읽던 위치를 지키고, 해시·SPA 이동까지 상단 주소 줄이 따라간다.
 *  - 상단 제목·주소를 누르면 전체 제목·전체 주소·연결 저장소를 보여 주고 주소를 복사한다.
 *  - 피드백 버튼([FabDragger])은 끌어 옮길 수 있고 위치를 기억한다.
 *  - 게임 URL([GameMode])은 상·하단 바를 숨긴 몰입 모드로 열린다.
 *  - URL로 저장소를 알아내 GitHub 이슈·공개 게시판으로 피드백을 보낸다([RepoResolver]).
 */
class MainActivity : AppCompatActivity() {

    private lateinit var appBar: View
    private lateinit var container: FrameLayout
    private lateinit var toolbar: MaterialToolbar
    private lateinit var topAddressBar: View
    private lateinit var topAddress: TextView
    private lateinit var topCopy: View
    private lateinit var fab: FloatingActionButton
    private lateinit var exitButton: MaterialButton
    private lateinit var fabDragger: FabDragger

    private val tabs: List<ReaderTab> = ShellTabs.defaults()
    private val pages = ArrayList<Page>()
    private var current = 0
    private val io = Executors.newSingleThreadExecutor()

    /** 통합 금고 — 화면을 만들 때 한 번 연다. */
    private val vault: KeyVault by lazy { KeyVault.get(this) }

    /** 마지막으로 넘긴 리더 글. 글쓰기 페이지가 로드되면 이 값을 밀어 넣는다. */
    private val handoffStore: HandoffStore by lazy { HandoffStore.create(this) }

    /** 방금 넘긴 payload — 글쓰기 페이지 로드가 끝나면 주입한다. */
    private var pendingHandoff: HandoffPayload? = null

    /** 어느 주소에 payload를 이미 넣었는지(같은 로드에 두 번 넣지 않게). */
    private var handoffDeliveredFor: String? = null

    /** 레지스트리에서 받아 온 결과(홈 카드·슬롯 주소의 근거). */
    private var registryResult: RegistryResult? = null

    /** 리더·글쓰기 슬롯의 첫 화면 주소 — 레지스트리가 오면 그 값으로 바뀐다. */
    private var readerHomeUrl: String = ShellTabs.DEFAULT_READER_URL
    private var writerHomeUrl: String = ShellTabs.DEFAULT_WRITER_URL

    /** 홈(탭 첫 화면)으로 이동한 직후, 로드가 끝나면 히스토리를 비운다. */
    private var pendingHistoryClear: WebView? = null

    /** HTML5 전체 화면(게임·영상) 중인 뷰. */
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    private var immersive = false

    /** 화면 키보드가 올라와 있는지(피드백 버튼 숨김용) — v1.1. */
    private var keyboardVisible = false
    private var immersiveOptOutId: String? = null
    private var immersiveGameId: String? = null

    /**
     * 슬롯(리더·글쓰기)마다 지금 열어 둔 카드 — v1.1.
     *
     * 하단 탭이 없어져 리더↔글쓰기를 홈 카드로 오가므로, 슬롯마다 어떤 앱이 열려 있는지
     * 기억해 두었다가 같은 카드를 다시 누르면 새로 불러오지 않고 보던 자리로 돌아간다.
     */
    private val slotApps = HashMap<Int, MiniApp>()

    /** 지금 화면 슬롯에 열린 카드(홈이면 null). */
    private val openedApp: MiniApp? get() = slotApps[current]

    private val pageTitles = HashMap<WebView, String>()

    /**
     * WebView별 현재 주소 캐시 (v1.0.1).
     *
     * 금고·핸드오프 브리지는 `JavaBridge` 스레드에서 불리는데, 그 스레드에서는
     * `WebView.getUrl()`이 예외를 던져 출처 판정이 늘 실패했다. 주소는 UI 스레드에서만
     * 읽고([WebUrlTracker]) 브리지에는 캐시된 값을 준다.
     */
    private val urlTracker = WebUrlTracker()

    private val prefs by lazy { getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }

    /** 금고(설정 화면)에서 돌아왔을 때 — 키가 바뀌었으면 글쓰기 화면을 새로고침한다. */
    private val settingsLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            Snackbar.make(container, "금고가 바뀌었습니다 · 글쓰기 화면을 새로고침합니다", Snackbar.LENGTH_SHORT).show()
            writerPage()?.web?.reload()
        }
    }

    private val backCallback = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            if (customView != null) {
                hideCustomView()
                return
            }
            if (immersive) {
                exitImmersive()
                return
            }
            val page = pages.getOrNull(current) ?: return
            if (page.hub != null) {
                // 홈은 카드 목록이 곧 첫 화면 — 뒤로가기는 앱을 닫는다.
                finishFromBack()
                return
            }
            if (isInsideDetail(webUrl(page.web), current)) {
                goHome()
                return
            }
            if (goBackWithWatchdog()) return
            if (!isAtHome(webUrl(page.web), homeUrlAt(current))) {
                goHome()
                return
            }
            // v1.1 — 하단 탭이 없으니 앱 첫 화면에서 한 번 더 뒤로 가면 앱을 닫지 않고 홈(앱 목록)으로.
            goHub()
        }
    }

    private val versionName: String by lazy {
        try {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, 0).versionName ?: FALLBACK_VERSION
        } catch (e: Exception) {
            FALLBACK_VERSION
        }
    }

    private class Page(
        val tab: ReaderTab,
        val refresh: SwipeRefreshLayout,
        val stage: FrameLayout,
        var web: WebView,
        /** 홈 탭일 때 앱 목록(아니면 null). */
        val hub: HubLauncherView? = null
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        appBar = findViewById(R.id.app_bar)
        container = findViewById(R.id.web_container)
        toolbar = findViewById(R.id.toolbar)
        topAddressBar = findViewById(R.id.top_address_bar)
        topAddress = findViewById(R.id.text_top_address)
        topCopy = findViewById(R.id.btn_top_copy)
        fab = findViewById(R.id.fab_feedback)
        exitButton = findViewById(R.id.btn_exit_immersive)

        tabs.forEach { tab -> pages.add(createPage(tab)) }

        // v1.1 — 하단 탭 줄을 없앴다. 홈은 툴바 ⌂, 글쓰기는 ⋮ 맨 위 「✍️ 글쓰기」, 리더는 홈 카드로 간다.
        applyAddressBarSetting()
        watchKeyboard()

        toolbar.setOnClickListener { showPageInfo() }
        topAddressBar.setOnClickListener { showPageInfo() }
        topCopy.setOnClickListener { copyCurrentAddress() }
        tintToolbarIcons()

        toolbar.navigationIcon = tintedIcon(R.drawable.ic_arrow_back)
        toolbar.navigationContentDescription = getString(R.string.action_back_home)
        toolbar.setNavigationOnClickListener { navigateBackOrHome() }

        toolbar.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                R.id.action_hub -> {
                    goHub()
                    true
                }
                R.id.action_home -> {
                    goHome()
                    true
                }
                R.id.action_refresh -> {
                    val page = pages[current]
                    if (page.web.visibility == View.VISIBLE) {
                        page.web.reload()
                    } else if (page.hub != null) {
                        // 홈(앱 목록)에서 새로고침 = 레지스트리 새로 받기(예전 홈 맨 아래 칩).
                        reloadRegistry()
                    }
                    true
                }
                R.id.action_writer -> {
                    goWriter()
                    true
                }
                R.id.action_page_info -> {
                    showPageInfo()
                    true
                }
                R.id.action_handoff -> {
                    startHandoff()
                    true
                }
                R.id.action_settings -> {
                    openVaultSettings()
                    true
                }
                else -> false
            }
        }

        fab.setOnClickListener { showFeedbackSheet() }
        fab.contentDescription = feedbackDescription(tabs[current].title)
        fabDragger = FabDragger(fab, prefs, ViewConfiguration.get(this).scaledTouchSlop)
        fabDragger.install()

        exitButton.setOnClickListener { exitImmersive() }

        onBackPressedDispatcher.addCallback(this, backCallback)

        selectTab(0)

        // 홈 카드·슬롯 주소는 레지스트리에서 온다 — 화면을 먼저 띄우고, 받아 오면 다시 그린다.
        loadRegistry()
    }

    override fun onDestroy() {
        hideCustomView()
        pageTitles.clear()
        io.shutdownNow()
        pages.forEach { it.web.destroy() }
        pages.clear()
        super.onDestroy()
    }

    override fun onPause() {
        pages.getOrNull(current)?.web?.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        pages.getOrNull(current)?.web?.onResume()
        // 설정 화면에서 「상단 주소 줄 보기」를 바꾸고 돌아왔을 수 있다.
        applyAddressBarSetting()
    }

    /** v1.1 — 상단 주소 줄은 기본 숨김, 설정에서 켠 경우에만 보인다. */
    private fun applyAddressBarSetting() {
        if (!::topAddressBar.isInitialized) return
        topAddressBar.visibility = if (DisplayPrefs.showAddressBar(this)) View.VISIBLE else View.GONE
    }

    /**
     * v1.1 — 키보드가 올라오면 피드백 버튼을 숨겨 입력 칸을 가리지 않게 한다.
     * (adjustResize라 화면이 줄어들면 버튼이 입력 칸 바로 위에 떠 있게 된다.)
     */
    private fun watchKeyboard() {
        // 루트가 fitsSystemWindows라 인셋이 자식까지 내려오지 않을 수 있다 — 레이아웃이 바뀔 때마다
        // 창의 현재 인셋을 직접 읽는다.
        container.viewTreeObserver.addOnGlobalLayoutListener {
            val insets = ViewCompat.getRootWindowInsets(container) ?: return@addOnGlobalLayoutListener
            val imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
            if (keyboardVisible != imeVisible) {
                keyboardVisible = imeVisible
                syncFabVisibility()
            }
        }
    }

    /** 피드백 버튼은 몰입 모드도 키보드도 아닐 때만 보인다. */
    private fun syncFabVisibility() {
        fab.visibility = if (immersive || keyboardVisible) View.GONE else View.VISIBLE
    }

    // ---------------------------------------------------------------- 레지스트리

    /**
     * `docs/registry.json`을 받아 홈 화면과 슬롯 주소를 갱신한다.
     *
     * 네트워크는 UI 스레드에서 하면 안 되므로 [io]에서 받고, 결과만 UI 스레드로 돌려 그린다.
     * 받기·사본·기본 목록 순서는 [RegistryLoader]가 정한다.
     */
    private fun loadRegistry() {
        io.execute {
            val result = try {
                RegistryLoader(this, getSharedPreferences(RegistryLoader.PREFS, Context.MODE_PRIVATE)).load()
            } catch (e: Exception) {
                RegistryResult(Registry.EMPTY, RegistrySource.BUNDLED)
            }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                applyRegistry(result)
            }
        }
    }

    /** 받아 온 레지스트리를 화면에 반영한다. */
    private fun applyRegistry(result: RegistryResult) {
        registryResult = result
        if (result.registry.apps.isEmpty()) return
        readerHomeUrl = result.registry.readerHome?.url?.takeIf { it.isNotBlank() } ?: readerHomeUrl
        writerHomeUrl = result.registry.writerApp?.url?.takeIf { it.isNotBlank() } ?: writerHomeUrl
        pages.firstOrNull { it.hub != null }?.hub?.bind(result)
        refreshHeader()
        updateNavState()
    }

    /** 「레지스트리 새로 받기」 — 받아서 카드 수를 알려 준다. */
    private fun reloadRegistry() {
        Snackbar.make(container, "레지스트리를 다시 받는 중…", Snackbar.LENGTH_SHORT).show()
        io.execute {
            val result = try {
                RegistryLoader(this, getSharedPreferences(RegistryLoader.PREFS, Context.MODE_PRIVATE)).load()
            } catch (e: Exception) {
                null
            }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (result == null || result.registry.apps.isEmpty()) {
                    Snackbar.make(container, R.string.hub_registry_reload_failed, Snackbar.LENGTH_LONG).show()
                    return@runOnUiThread
                }
                applyRegistry(result)
                val count = result.registry.flatten().size
                Snackbar.make(
                    container,
                    getString(R.string.hub_registry_reloaded, count),
                    Snackbar.LENGTH_SHORT
                ).show()
            }
        }
    }

    // ---------------------------------------------------------------- 탭 / 슬롯

    private fun createPage(tab: ReaderTab): Page {
        val refresh = SwipeRefreshLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setColorSchemeColors(getColorCompat(R.color.brand_primary))
        }
        val stage = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }
        val hub = if (tab.isHome) {
            HubLauncherView(this).apply {
                id = R.id.hub_launcher
                isEnabled = true
            }
        } else {
            null
        }
        hub?.let { stage.addView(it, matchParent()) }

        val startUrl = tab.url.takeIf { it.isNotBlank() }
        val web = buildWebView(tab, startUrl)
        if (hub != null) web.visibility = View.GONE
        stage.addView(web, matchParent())

        refresh.addView(stage, matchParent())
        container.addView(refresh)

        val page = Page(tab, refresh, stage, web, hub)
        refresh.setOnRefreshListener { page.web.reload() }
        refresh.setOnChildScrollUpCallback { _, _ ->
            page.web.scrollY > 0 || page.web.canScrollVertically(-1)
        }
        // 홈(카드 목록)·게임 화면에서는 당겨서 새로고침을 끈다.
        refresh.isEnabled = hub == null && !GameMode.isGame(tab.url)

        hub?.listener = object : HubLauncherView.Listener {
            override fun onAppSelected(app: MiniApp) {
                openApp(app)
            }

            override fun onRegistryReload() {
                reloadRegistry()
            }

            override fun onRegistryOpen() {
                openExternal(Uri.parse(RegistryLoader.DEFAULT_URL))
            }
        }
        return page
    }

    private fun matchParent() = FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.MATCH_PARENT,
        FrameLayout.LayoutParams.MATCH_PARENT
    )

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION")
    private fun buildWebView(tab: ReaderTab, startUrl: String?): WebView {
        val isGame = GameMode.isGame(startUrl ?: tab.url)
        val web = WebView(this)
        web.layoutParams = matchParent()
        web.setBackgroundColor(pageBackground(isGame))
        web.isVerticalScrollBarEnabled = !isGame
        web.isHorizontalScrollBarEnabled = false
        web.overScrollMode = if (isGame) View.OVER_SCROLL_NEVER else View.OVER_SCROLL_IF_CONTENT_SCROLLS
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setSupportZoom(!isGame)
            builtInZoomControls = !isGame
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = false
            cacheMode = WebSettings.LOAD_DEFAULT
            setSupportMultipleWindows(false)
            allowFileAccess = false
            allowContentAccess = false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                forceDark = if (isNightMode() && !isGame) WebSettings.FORCE_DARK_ON else WebSettings.FORCE_DARK_OFF
            }
        }

        // v1.0 — 통합 금고 브리지. 값은 호출 순간의 URL이 믿는 출처일 때만 나간다.
        web.addJavascriptInterface(
            VaultBridge(
                vault = vault,
                currentUrl = { webUrlOf(web) },
                openSettingsScreen = { openVaultSettings() }
            ),
            VaultBridge.NAME
        )
        // v1.0 — 글쓰기 슬롯에만 핸드오프 브리지를 붙인다(리더 페이지는 받을 일이 없다).
        if (tab.isWriter) {
            web.addJavascriptInterface(
                HandoffBridge(handoffStore) { webUrlOf(web) },
                HandoffBridge.NAME
            )
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                showCustomView(view, callback)
            }

            override fun onHideCustomView() {
                hideCustomView()
            }

            override fun onReceivedTitle(view: WebView, title: String?) {
                super.onReceivedTitle(view, title)
                if (title.isNullOrBlank()) pageTitles.remove(view) else pageTitles[view] = title
                refreshHeader(view)
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                val host = uri.host?.lowercase()
                val inApp = host != null && (
                    host == "daegu-agent-crew.github.io" ||
                        host == "sfex11.github.io" ||
                        host == "github.com" ||
                        host.endsWith(".github.com") ||
                        host == "githubusercontent.com" ||
                        host.endsWith(".githubusercontent.com")
                    )
                return if (inApp) {
                    false
                } else {
                    openExternal(uri)
                    true
                }
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                // v1.0.1 — 새 문서가 열리는 순간 주소 캐시를 먼저 맞춘다(브리지가 읽는 값).
                urlTracker.track(view, url)
                refreshHeader(view)
                refreshNavState(view)
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                // v1.0.1 — 해시·SPA 이동도 방문 기록 콜백으로만 알 수 있다.
                urlTracker.track(view, url)
                refreshHeader(view)
                refreshNavState(view)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                urlTracker.track(view, url)
                val page = pages.firstOrNull { it.web === view }
                if (page != null) page.refresh.isRefreshing = false
                if (pendingHistoryClear === view) {
                    pendingHistoryClear = null
                    view.clearHistory()
                }
                refreshHeader(view)
                refreshNavState(view)
                // v1.0 — 글쓰기 슬롯이 열렸으면 넘겨 둔 리더 글을 밀어 넣는다.
                if (page != null && page.tab.isWriter) deliverPendingHandoff(page, url)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (request.isForMainFrame) {
                    if (pendingHistoryClear === view) pendingHistoryClear = null
                    val page = pages.firstOrNull { it.web === view }
                    if (page != null) page.refresh.isRefreshing = false
                    Snackbar.make(container, "페이지를 불러오지 못했습니다. 네트워크를 확인해 주세요.", Snackbar.LENGTH_LONG)
                        .setAction("다시 시도") { view.reload() }
                        .show()
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                val page = pages.firstOrNull { it.web === view } ?: return true
                rebuildPage(page)
                Snackbar.make(container, "화면이 다시 시작되었습니다.", Snackbar.LENGTH_LONG)
                    .setAction("새로고침") { page.web.reload() }
                    .show()
                return true
            }
        }
        if (startUrl != null) {
            urlTracker.track(web, startUrl)
            web.loadUrl(startUrl)
        }
        // 페이지 안을 누른 직후 잠깐 주소를 지켜본다(일부 SPA는 방문 기록 콜백 없이 해시만 바꾼다).
        web.setOnTouchListener { view, event ->
            if (event.actionMasked == MotionEvent.ACTION_UP) watchUrlAfterTouch(view as WebView)
            false
        }
        return web
    }

    /** 탭(터치) 뒤 잠깐 동안 url 변화를 지켜보며 상단 제목·주소를 맞춘다. */
    private fun watchUrlAfterTouch(web: WebView) {
        var seen = webUrl(web)
        var steps = 0
        fun check() {
            if (pages.getOrNull(current)?.web !== web) return
            val now = webUrl(web)
            if (now != seen) {
                seen = now
                refreshHeader(web)
            }
            steps++
            if (steps < TOUCH_URL_WATCH_STEPS) web.postDelayed({ check() }, TOUCH_URL_WATCH_MS)
        }
        web.postDelayed({ check() }, TOUCH_URL_WATCH_MS)
    }

    /** 렌더 프로세스가 죽은 탭의 WebView를 새로 만든다. */
    private fun rebuildPage(page: Page) {
        val old = page.web
        val lastUrl = webUrl(old)
        val wasVisible = old.visibility == View.VISIBLE
        try {
            page.stage.removeView(old)
            old.stopLoading()
            old.destroy()
        } catch (e: Exception) {
            // 이미 정리된 경우는 무시한다.
        }
        val fresh = buildWebView(page.tab, if (wasVisible) lastUrl else null)
        urlTracker.forget(old)
        if (page.hub != null) fresh.visibility = if (wasVisible) View.VISIBLE else View.GONE
        page.stage.addView(fresh, matchParent())
        page.web = fresh
        updateNavState()
    }

    private fun selectTab(index: Int) {
        if (index !in tabs.indices) return
        current = index
        pages.forEachIndexed { i, page ->
            page.refresh.visibility = if (i == index) View.VISIBLE else View.GONE
        }
        fab.contentDescription = feedbackDescription(tabs[index].title)
        refreshHeader()
        immersiveOptOutId = null
        syncImmersive()
        updateNavState()
    }

    /**
     * 이 슬롯의 첫 화면 주소 — 홈은 앱 목록이라 주소가 없다.
     *
     * v1.1 — 홈 카드로 연 앱이 있으면 그 앱의 첫 화면이다(예: 논문 덱 카드로 열었으면 논문 목록).
     * 예전에는 리더 슬롯이면 무엇을 열었든 SF 데일리로 돌아갔다.
     */
    private fun homeUrlAt(index: Int): String {
        val tab = tabs.getOrNull(index) ?: return ""
        if (tab.isHome) return ""
        slotApps[index]?.url?.takeIf { it.isNotBlank() }?.let { return it }
        return if (tab.isWriter) writerHomeUrl else readerHomeUrl
    }

    private fun hubIndex(): Int = tabs.indexOfFirst { it.isHome }

    private fun writerIndex(): Int = tabs.indexOfFirst { it.isWriter }

    private fun readerIndex(): Int = tabs.indexOfFirst { it.slot == MiniApp.SLOT_READER }

    private fun writerPage(): Page? = pages.getOrNull(writerIndex())

    // ---------------------------------------------------------------- 앱 열기

    /**
     * 레지스트리 카드를 눌렀을 때 — 그 앱이 사는 슬롯으로 옮겨 가 그 주소를 연다.
     *
     * 글쓰기 앱이면 글쓰기 슬롯, 나머지는 리더 슬롯. 카드 하나가 히스토리의 시작점이 되게
     * 히스토리를 비워, ← 가 곧장 홈으로 돌아가게 한다.
     */
    private fun openApp(app: MiniApp) {
        val index = if (app.isWriter) writerIndex() else readerIndex()
        if (index < 0) return
        val page = pages[index]
        // v1.1 — 그 슬롯에 이미 열려 있는 앱이면 새로 불러오지 않고 보던 자리로 돌아간다.
        if (app.url.isNotBlank() && isAlreadyOpen(index, app, webUrl(page.web))) {
            slotApps[index] = app
            selectTab(index)
            Snackbar.make(container, getString(R.string.hub_resumed, app.title), Snackbar.LENGTH_SHORT).show()
            return
        }
        slotApps[index] = app
        selectTab(index)
        if (app.url.isBlank()) return
        pendingHistoryClear = page.web
        page.web.loadUrl(app.url)
        refreshHeader()
        Snackbar.make(container, getString(R.string.hub_opened, app.title), Snackbar.LENGTH_SHORT).show()
        applyImmersiveForUrl(app.url)
        updateNavState()
    }

    /**
     * 그 슬롯에 이 앱이 이미 열려 있는지 — 같은 카드로 열었거나(아직 다른 카드를 열지 않음),
     * 슬롯이 처음부터 이 앱 안의 화면을 보여 주고 있으면 true.
     */
    private fun isAlreadyOpen(index: Int, app: MiniApp, url: String?): Boolean {
        if (url.isNullOrBlank() || url == ABOUT_BLANK) return false
        val opened = slotApps[index]
        if (opened != null) return opened.id == app.id
        return AppUrls.isInside(url, app.url)
    }

    /** v1.1 — 툴바 ⌂ 「홈」: 앱 목록으로 간다. 리더·글쓰기 화면은 그대로 두어 돌아오면 보던 자리다. */
    private fun goHub() {
        if (immersive) setImmersiveChrome(false)
        val index = hubIndex()
        if (index < 0) return
        selectTab(index)
    }

    /** v1.1 — ⋮ 「✍️ 글쓰기」: 쓰던 글 그대로 글쓰기 화면으로(새로 불러오지 않는다). */
    internal fun goWriter() {
        val index = writerIndex()
        if (index < 0) {
            Snackbar.make(container, R.string.handoff_no_writer, Snackbar.LENGTH_LONG).show()
            return
        }
        selectTab(index)
    }

    // ---------------------------------------------------------------- 리더 → 글쓰기 (v1.0)

    /**
     * 「✍️ 이 글로 글쓰기」 — 지금 화면의 제목·주소·본문을 캐내 글쓰기 슬롯으로 넘긴다.
     *
     * 본문 추출은 페이지 안에서 JS로 하고([HandoffExtractor]), 결과 JSON을 받아 [HandoffStore]에
     * 저장한 뒤 글쓰기 탭으로 옮겨 간다. 넘기는 경로는 네 가지다: 주소 파라미터, `window.YujaHandoff`
     * 브리지, `localStorage`, 로드 후 주입 스크립트. 어느 앱이든 하나만 읽으면 된다.
     */
    internal fun startHandoff() {
        val page = pages.getOrNull(current) ?: return
        if (page.web.visibility != View.VISIBLE) {
            Snackbar.make(container, "글이 보이는 화면에서 눌러 주세요.", Snackbar.LENGTH_SHORT).show()
            return
        }
        val writerAt = writerIndex()
        if (writerAt < 0) {
            Snackbar.make(container, R.string.handoff_no_writer, Snackbar.LENGTH_LONG).show()
            return
        }
        if (page.tab.isWriter) {
            Snackbar.make(container, "지금 글쓰기 화면입니다.", Snackbar.LENGTH_SHORT).show()
            return
        }
        Snackbar.make(container, R.string.handoff_collecting, Snackbar.LENGTH_SHORT).show()
        page.web.evaluateJavascript(HandoffExtractor.JS) { raw ->
            val extracted = HandoffPayload.fromEvaluateResult(raw)
            val fallbackTitle = documentTitle(page.web).orEmpty().ifBlank { openedApp?.title.orEmpty() }
            val payload = HandoffPayload(
                title = extracted?.title?.takeIf { it.isNotBlank() } ?: fallbackTitle,
                url = extracted?.url?.takeIf { it.isNotBlank() } ?: webUrl(page.web).orEmpty(),
                text = HandoffPayload.normalize(extracted?.text),
                capturedAt = System.currentTimeMillis()
            )
            if (HandoffPayload.isBlank(payload.title, payload.url, payload.text)) {
                Snackbar.make(container, R.string.handoff_failed, Snackbar.LENGTH_LONG).show()
                return@evaluateJavascript
            }
            handoffStore.save(payload)
            handoffDeliveredFor = null
            openWriterWith(payload)
        }
    }

    /** 글쓰기 슬롯으로 옮겨 가 payload가 실린 주소를 연다. */
    private fun openWriterWith(payload: HandoffPayload) {
        val index = writerIndex()
        if (index < 0) return
        pendingHandoff = payload
        selectTab(index)
        val page = pages[index]
        // 주소 파라미터로도 같은 값을 넘긴다 — 페이지가 fetch 없이 읽을 수 있는 가장 단순한 경로.
        page.web.loadUrl(HandoffUrls.withPayload(writerHomeUrl, payload))
        val name = payload.title.ifBlank { payload.url }
        Snackbar.make(container, getString(R.string.handoff_sent, name), Snackbar.LENGTH_SHORT).show()
    }

    /** 글쓰기 페이지 로드가 끝났을 때 — 브리지에 값이 있고, 나머지 경로로도 한 번 밀어 넣는다. */
    private fun deliverPendingHandoff(page: Page, url: String?) {
        val payload = pendingHandoff ?: handoffStore.get() ?: return
        val key = url ?: return
        if (handoffDeliveredFor == key) return
        handoffDeliveredFor = key
        page.web.evaluateJavascript(HandoffExtractor.deliverScript(payload)) { }
        if (pendingHandoff != null) {
            pendingHandoff = null
            Snackbar.make(container, R.string.handoff_hint, Snackbar.LENGTH_LONG).show()
        }
    }

    // ---------------------------------------------------------------- 뒤로 / 홈

    private fun navigateBackOrHome() {
        if (immersive) {
            exitImmersive()
            return
        }
        val page = pages.getOrNull(current) ?: return
        if (page.hub != null) return
        // v1.1 — 논문 덱 같은 상세 화면 안이면 슬라이드를 하나씩 되짚지 않고 곧장 목록으로.
        if (isInsideDetail(webUrl(page.web), current)) {
            goHome()
            return
        }
        if (goBackWithWatchdog()) return
        // 히스토리 끝 — 앱 첫 화면이 아니면 첫 화면으로, 이미 첫 화면이면 홈(앱 목록)으로.
        if (!isAtHome(webUrl(page.web), homeUrlAt(current))) goHome() else goHub()
    }

    /** 지금 화면이 열린 앱의 `detailPathPrefix` 아래 상세 화면인지(대구루 리더 v1.6에서 되살림). */
    private fun isInsideDetail(url: String?, index: Int): Boolean {
        if (url.isNullOrBlank()) return false
        val prefix = slotApps[index]?.detailPathPrefix ?: return false
        if (isAtHome(url, homeUrlAt(index))) return false
        return AppUrls.isUnderPath(url, prefix)
    }

    /** 히스토리가 있으면 뒤로 간다. 실제로 이동을 시도했으면 true. */
    private fun goBackWithWatchdog(): Boolean {
        val page = pages.getOrNull(current) ?: return false
        val web = page.web
        val before = webUrl(web)
        if (before.isNullOrBlank() || before == ABOUT_BLANK || !canGoBack(web)) return false
        try {
            web.goBack()
        } catch (e: Exception) {
            return false
        }
        updateNavState()
        web.postDelayed({
            if (pages.getOrNull(current)?.web !== web) return@postDelayed
            val now = webUrl(web)
            when {
                now.isNullOrBlank() || now == ABOUT_BLANK -> goHome()
                now == before && webProgress(web) >= 100 -> {
                    Snackbar.make(container, R.string.back_fallback, Snackbar.LENGTH_SHORT).show()
                    goHome()
                }
            }
        }, BACK_WATCHDOG_MS)
        return true
    }

    private fun webProgress(web: WebView): Int = try {
        web.progress
    } catch (e: Exception) {
        0
    }

    /** 지금 탭의 첫 화면(홈)으로 돌아간다. 홈 탭은 카드 목록이 곧 첫 화면이다. */
    private fun goHome() {
        val page = pages.getOrNull(current) ?: return
        if (page.hub != null) {
            // 홈(앱 목록)의 「이 화면 처음」은 목록 맨 위로.
            page.hub.smoothScrollTo(0, 0)
            refreshHeader()
            setImmersiveChrome(false)
            updateNavState()
            return
        }
        val web = page.web
        val home = homeUrlAt(current)
        if (home.isBlank()) return

        if (isAtHome(webUrl(web), home)) {
            web.reload()
            web.postDelayed({
                if (pages.getOrNull(current)?.web === web && isAtHome(webUrl(web), home)) {
                    pendingHistoryClear = null
                    web.clearHistory()
                    updateNavState()
                }
            }, HISTORY_CLEAR_MS)
            return
        }

        Snackbar.make(
            container,
            getString(R.string.home_hint, openedApp?.title ?: page.tab.title),
            Snackbar.LENGTH_SHORT
        ).show()
        pendingHistoryClear = web
        web.loadUrl(home)
        web.postDelayed({
            if (pages.getOrNull(current)?.web !== web) return@postDelayed
            if (isAtHome(webUrl(web), home)) {
                pendingHistoryClear = null
                web.clearHistory()
                updateNavState()
            }
        }, HISTORY_CLEAR_MS)
        updateNavState()
    }

    /** 지금 보고 있는 화면이 그 탭의 첫 화면인지(해시 라우팅 포함). */
    private fun isAtHome(url: String?, home: String): Boolean {
        if (url.isNullOrBlank() || home.isBlank()) return false
        if (url == home) return true
        val a = Uri.parse(url)
        val b = Uri.parse(home)
        fun path(p: String?) = (p ?: "/").trimEnd('/')
        fun fragment(f: String?) = (f ?: "").trimEnd('/')
        return a.scheme == b.scheme &&
            a.host.equals(b.host, ignoreCase = true) &&
            path(a.path) == path(b.path) &&
            fragment(a.fragment) == fragment(b.fragment)
    }

    private fun canGoBack(web: WebView): Boolean = try {
        web.canGoBack()
    } catch (e: Exception) {
        false
    }

    /**
     * 이 WebView의 현재 주소. UI 스레드면 WebView에 물어 최신 값을 캐시하고, 다른 스레드면
     * 캐시만 읽는다 — `JavaBridge` 스레드에서 WebView 메서드를 부르지 않게 한다.
     */
    private fun webUrl(web: WebView?): String? = urlTracker.current(web)

    /** 브리지가 "지금 이 WebView가 어느 출처인지" 물을 때 쓰는 값 — 백그라운드 스레드에서도 안전하다. */
    internal fun webUrlOf(web: WebView?): String? = urlTracker.current(web)

    private fun refreshNavState(web: WebView) {
        if (pages.getOrNull(current)?.web !== web) return
        refreshHeader(web)
        syncImmersive()
        updateNavState()
    }

    // ---------------------------------------------------------------- 상단 제목·주소

    private fun refreshHeader(web: WebView? = null) {
        if (web != null && pages.getOrNull(current)?.web !== web) return
        if (pages.isEmpty()) return

        val info = currentScreenInfo()
        toolbar.title = info.title

        val address = info.address
        if (address.isNullOrBlank()) {
            topAddress.text = getString(R.string.top_address_none)
            topAddress.alpha = 0.75f
            topCopy.visibility = View.GONE
        } else {
            topAddress.text = address
            topAddress.alpha = 1f
            topCopy.visibility = View.VISIBLE
        }
        topAddressBar.contentDescription =
            getString(R.string.top_address_open) + " · " + topAddress.text
    }

    internal fun copyCurrentAddress() {
        val address = currentScreenInfo().address
        if (address.isNullOrBlank()) {
            Snackbar.make(container, R.string.top_address_none, Snackbar.LENGTH_SHORT).show()
            return
        }
        if (copyAddressToClipboard(address)) {
            Snackbar.make(container, R.string.page_info_copied_toast, Snackbar.LENGTH_SHORT).show()
        } else {
            Snackbar.make(container, R.string.page_info_copy_failed, Snackbar.LENGTH_LONG).show()
        }
    }

    private fun documentTitle(web: WebView?): String? {
        if (web == null) return null
        val fromCallback = pageTitles[web]?.trim().orEmpty()
        if (fromCallback.isNotEmpty()) return fromCallback.takeIf { !looksLikeUrl(it) }
        val fromView = try {
            web.title?.trim().orEmpty()
        } catch (e: Exception) {
            ""
        }
        return fromView.takeIf { it.isNotEmpty() && !looksLikeUrl(it) }
    }

    private fun looksLikeUrl(value: String): Boolean =
        value.startsWith("http://") || value.startsWith("https://") || value.startsWith("about:")

    private fun updateNavState() {
        val page = pages.getOrNull(current) ?: return
        val web = page.web
        updateMenuItems(page)
        if (page.hub != null) {
            // v1.1 — 홈(앱 목록)이 맨 처음 화면이라 ← 는 숨긴다(뒤로가기 키는 앱을 닫는다).
            toolbar.navigationIcon = null
            return
        }
        if (toolbar.navigationIcon == null) toolbar.navigationIcon = tintedIcon(R.drawable.ic_arrow_back)
        toolbar.navigationContentDescription = when {
            isInsideDetail(webUrl(web), current) -> getString(R.string.action_back_list)
            canGoBack(web) -> getString(R.string.action_back)
            else -> getString(R.string.action_back_home)
        }
    }

    /**
     * v1.1 — ⋮ 메뉴 항목 표시. 「✍️ 글쓰기」는 글쓰기 화면이 아닐 때 어디서나,
     * 「📎 이 글 들고 글쓰기」는 리더 화면(글이 보이는 웹 화면)에서만 보인다.
     */
    private fun updateMenuItems(page: Page) {
        val menu = toolbar.menu ?: return
        val onWriter = page.tab.isWriter
        val readerVisible = !page.tab.isHome && !onWriter && page.web.visibility == View.VISIBLE
        menu.findItem(R.id.action_writer)?.isVisible = !onWriter
        menu.findItem(R.id.action_handoff)?.isVisible = readerVisible
    }

    // ---------------------------------------------------------------- 몰입(풀스크린) 모드

    private fun syncImmersive() {
        val page = pages.getOrNull(current) ?: return
        if (page.web.visibility != View.VISIBLE) {
            setImmersiveChrome(false)
            return
        }
        applyImmersiveForUrl(webUrl(page.web))
    }

    internal fun applyImmersiveForUrl(url: String?) {
        val gameId = GameMode.gameId(url)
        if (gameId == null) {
            immersiveOptOutId = null
            immersiveGameId = null
        }
        val enter = gameId != null && gameId != immersiveOptOutId
        if (enter) immersiveGameId = gameId
        setImmersiveChrome(enter)
    }

    private fun exitImmersive() {
        immersiveOptOutId = immersiveGameId
        setImmersiveChrome(false)
        Snackbar.make(container, R.string.immersive_exited, Snackbar.LENGTH_SHORT).show()
    }

    private fun setImmersiveChrome(on: Boolean) {
        if (immersive == on) return
        immersive = on
        appBar.visibility = if (on) View.GONE else View.VISIBLE
        syncFabVisibility()
        exitButton.visibility = if (on) View.VISIBLE else View.GONE
        pages.getOrNull(current)?.web?.let { web -> applyGameWebSettings(web, on) }
        hideStatusBar(on)
        if (on) {
            Snackbar.make(container, R.string.immersive_hint, Snackbar.LENGTH_SHORT).show()
        }
    }

    @Suppress("DEPRECATION")
    private fun applyGameWebSettings(web: WebView, game: Boolean) {
        web.settings.apply {
            setSupportZoom(!game)
            builtInZoomControls = !game
            displayZoomControls = false
        }
        web.setBackgroundColor(pageBackground(game))
    }

    private fun pageBackground(game: Boolean): Int = when {
        game -> Color.parseColor("#101018")
        isNightMode() -> Color.parseColor("#121212")
        else -> Color.WHITE
    }

    private fun hideStatusBar(hide: Boolean) {
        try {
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (hide) {
                controller.hide(WindowInsetsCompat.Type.statusBars())
            } else {
                controller.show(WindowInsetsCompat.Type.statusBars())
            }
        } catch (e: Exception) {
            // 상태 바 제어는 기기·테마에 따라 실패할 수 있다 — 앱 화면은 그대로 둔다.
        }
    }

    // ---------------------------------------------------------------- 전체 화면

    private fun showCustomView(view: View, callback: WebChromeClient.CustomViewCallback) {
        if (customView != null) {
            callback.onCustomViewHidden()
            return
        }
        customView = view
        customViewCallback = callback
        (window.decorView as ViewGroup).addView(
            view,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
    }

    private fun hideCustomView() {
        val view = customView ?: return
        try {
            (window.decorView as ViewGroup).removeView(view)
        } catch (e: Exception) {
            // 이미 붙어 있지 않으면 무시한다.
        }
        customView = null
        try {
            customViewCallback?.onCustomViewHidden()
        } catch (e: Exception) {
            // 이미 닫힌 전체 화면이면 무시한다.
        }
        customViewCallback = null
    }

    // ---------------------------------------------------------------- 아이콘 색

    private fun tintToolbarIcons() {
        listOf(R.id.action_hub, R.id.action_home, R.id.action_refresh, R.id.action_page_info, R.id.action_settings)
            .forEach { id ->
                val item = toolbar.menu.findItem(id) ?: return@forEach
                val icon = item.icon?.mutate() ?: return@forEach
                DrawableCompat.setTintList(icon, iconTint())
                item.icon = icon
            }
    }

    private fun tintedIcon(resId: Int): Drawable? {
        val icon = AppCompatResources.getDrawable(this, resId)?.mutate() ?: return null
        DrawableCompat.setTintList(icon, iconTint())
        return icon
    }

    private fun iconTint(): ColorStateList = ColorStateList.valueOf(
        MaterialColors.getColor(toolbar, com.google.android.material.R.attr.colorOnSurface)
    )

    // ---------------------------------------------------------------- 화면 정보

    internal fun currentScreenInfo(): ScreenInfo {
        val page = pages.getOrNull(current)
        val tab = page?.tab ?: tabs[current]
        val webVisible = page != null && page.web.visibility == View.VISIBLE
        val card = openedApp?.takeIf { webVisible }
        return ScreenInfoResolver.resolve(
            ScreenSource(
                tabTitle = tab.title,
                tabUrl = tab.url,
                tabRepo = tab.repo,
                isHub = tab.isHome,
                webUrl = if (webVisible) webUrl(page!!.web) else null,
                webTitle = if (webVisible) documentTitle(page!!.web) else null,
                hubCardTitle = card?.title,
                hubCardUrl = card?.url
            )
        )
    }

    internal fun showPageInfo() {
        if (pages.isEmpty()) return
        refreshHeader()
        showPageInfoSheet(currentScreenInfo())
    }

    private fun showPageInfoSheet(info: ScreenInfo) {
        val dialog = BottomSheetDialog(this)
        val view = layoutInflater.inflate(R.layout.sheet_page_info, null)
        dialog.setContentView(view)

        val title = view.findViewById<TextView>(R.id.text_info_title)
        val sub = view.findViewById<TextView>(R.id.text_info_page_title)
        val meta = view.findViewById<TextView>(R.id.text_info_meta)
        val label = view.findViewById<TextView>(R.id.label_info_address)
        val addressCard = view.findViewById<View>(R.id.card_info_address)
        val address = view.findViewById<TextView>(R.id.text_info_address)
        val note = view.findViewById<TextView>(R.id.text_info_note)
        val copy = view.findViewById<MaterialButton>(R.id.btn_copy_address)
        val open = view.findViewById<MaterialButton>(R.id.btn_open_address)
        val copied = view.findViewById<TextView>(R.id.text_info_copied)

        val handoff = view.findViewById<MaterialButton>(R.id.btn_handoff)
        val handoffNote = view.findViewById<TextView>(R.id.text_handoff_note)

        title.text = info.title
        if (info.cardTitle != null) {
            sub.text = getString(R.string.page_info_card, info.cardTitle)
            sub.visibility = View.VISIBLE
        } else {
            sub.visibility = View.GONE
        }

        val source = if (info.repoFromUrl) {
            getString(R.string.page_info_repo_detected)
        } else {
            getString(R.string.page_info_repo_tab)
        }
        meta.text = getString(
            R.string.page_info_where,
            getString(R.string.page_info_tab, info.tabTitle),
            info.repo,
            source
        )

        val url = info.address
        if (url.isNullOrBlank()) {
            label.visibility = View.GONE
            addressCard.visibility = View.GONE
            open.visibility = View.GONE
            copy.isEnabled = false
            copy.alpha = 0.5f
        } else {
            address.text = url
            label.visibility = View.VISIBLE
            addressCard.visibility = View.VISIBLE
            open.visibility = View.VISIBLE
            copy.isEnabled = true
            copy.alpha = 1f
        }
        val noteText = info.addressNote
        note.text = noteText.orEmpty()
        note.visibility = if (noteText.isNullOrBlank()) View.GONE else View.VISIBLE
        copied.visibility = View.GONE

        // v1.0 — 리더(웹 화면)에서만 「이 글로 글쓰기」를 보여 준다. 글쓰기 슬롯에서는 의미가 없다.
        val canHandoff = tabs[current].isWriter.not() && pages[current].web.visibility == View.VISIBLE
        handoff.visibility = if (canHandoff) View.VISIBLE else View.GONE
        handoffNote.visibility = if (canHandoff) View.VISIBLE else View.GONE
        handoff.setOnClickListener {
            dialog.dismiss()
            startHandoff()
        }

        copy.setOnClickListener {
            val target = info.address ?: return@setOnClickListener
            if (copyAddressToClipboard(target)) {
                copied.visibility = View.VISIBLE
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                    Toast.makeText(this, R.string.page_info_copied_toast, Toast.LENGTH_SHORT).show()
                }
            } else {
                copied.visibility = View.GONE
                Snackbar.make(container, R.string.page_info_copy_failed, Snackbar.LENGTH_LONG).show()
            }
        }
        open.setOnClickListener {
            info.address?.let { openExternal(Uri.parse(it)) }
        }
        dialog.show()
    }

    internal fun copyAddressToClipboard(url: String): Boolean {
        val manager = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
        return try {
            manager.setPrimaryClip(
                ClipData.newPlainText(getString(R.string.page_info_clip_label), url)
            )
            true
        } catch (e: Exception) {
            false
        }
    }

    // ---------------------------------------------------------------- 피드백 시트

    internal fun currentRepo(): String {
        val page = pages.getOrNull(current) ?: return ""
        val url = webUrl(page.web)?.takeIf { it.isNotBlank() && it != ABOUT_BLANK }
            ?: openedApp?.url
            ?: page.tab.url
        return RepoResolver.detect(url) ?: page.tab.repo
    }

    internal fun currentWebView(): WebView? = pages.getOrNull(current)?.web

    /** 지금 보이는 슬롯(홈·리더·글쓰기) — 테스트에서 어느 화면인지 확인할 때 쓴다. */
    internal fun currentTab(): ReaderTab = tabs[current]

    internal fun openedMiniApp(): MiniApp? = openedApp

    /** 금고에 넣어 둔 GitHub PAT — 이슈를 앱에서 바로 만들 때 쓴다. */
    internal fun githubPat(): String? = vault.githubPat()

    internal fun geminiKey(): String? = vault.geminiKey()

    internal fun openVaultSettings() {
        try {
            settingsLauncher.launch(Intent(this, SettingsActivity::class.java))
        } catch (e: Exception) {
            Snackbar.make(container, "설정 화면을 열 수 없습니다", Snackbar.LENGTH_LONG).show()
        }
    }

    internal fun showFeedbackSheet() {
        if (pages.isEmpty()) return
        val page = pages[current]
        val tab = page.tab

        val dialog = BottomSheetDialog(this)
        val view = layoutInflater.inflate(R.layout.sheet_feedback, null)
        dialog.setContentView(view)

        val contextView = view.findViewById<TextView>(R.id.text_context)
        val input = view.findViewById<EditText>(R.id.input_feedback)
        val btnIssue = view.findViewById<MaterialButton>(R.id.btn_issue)
        val btnBoard = view.findViewById<MaterialButton>(R.id.btn_board)

        val pageUrl = webUrl(page.web) ?: tab.url.ifBlank { tab.subtitle }
        val pageTitle = documentTitle(page.web).orEmpty()
        val where = openedApp?.title ?: tab.title
        val detected = RepoResolver.detect(pageUrl)
        val repo = detected ?: tab.repo
        val source = if (detected != null) {
            getString(R.string.sheet_repo_auto)
        } else {
            getString(R.string.sheet_repo_tab)
        }
        contextView.text = buildString {
            append("$where · $repo ($source)")
            if (pageTitle.isNotEmpty()) append("\n$pageTitle")
            append("\n$pageUrl")
        }

        btnBoard.setOnClickListener {
            dialog.dismiss()
            page.web.loadUrl(GitHubIssues.PUBLIC_BOARD_URL)
            Snackbar.make(container, "공개 게시판을 열었습니다. 익명으로도 남길 수 있습니다.", Snackbar.LENGTH_SHORT).show()
        }

        btnIssue.setOnClickListener {
            val text = input.text?.toString()?.trim().orEmpty()
            if (text.isEmpty()) {
                input.error = getString(R.string.error_need_text)
                return@setOnClickListener
            }
            submitFeedback(dialog, tab, repo, text, pageTitle, pageUrl)
        }

        dialog.show()
    }

    private fun submitFeedback(
        dialog: BottomSheetDialog,
        tab: ReaderTab,
        repo: String,
        text: String,
        pageTitle: String,
        pageUrl: String
    ) {
        val title = buildIssueTitle(text)
        val body = buildIssueBody(tab, repo, text, pageTitle, pageUrl)
        val token = vault.githubPat().orEmpty()

        if (token.isEmpty()) {
            dialog.dismiss()
            openExternal(Uri.parse(GitHubIssues.newIssueUrl(repo, title, body)))
            Snackbar.make(container, "금고에 PAT가 없어 GitHub 이슈 작성 화면을 브라우저로 열었습니다.", Snackbar.LENGTH_LONG)
                .setAction("키 금고") { openVaultSettings() }
                .show()
            return
        }

        dialog.dismiss()
        val pending = Snackbar.make(container, "이슈를 등록하는 중…", Snackbar.LENGTH_INDEFINITE)
        pending.show()

        io.execute {
            val result = GitHubIssues.createIssue(token, repo, title, body)
            runOnUiThread {
                pending.dismiss()
                if (result.number != null) {
                    val message = "#${result.number} 이슈가 등록되었습니다 · $repo"
                    val snackbar = Snackbar.make(container, message, Snackbar.LENGTH_LONG)
                    if (result.htmlUrl != null) {
                        snackbar.setAction("열기") { openExternal(Uri.parse(result.htmlUrl)) }
                    }
                    snackbar.show()
                } else {
                    val reason = result.error ?: "알 수 없는 오류"
                    Snackbar.make(container, "이슈 등록 실패: $reason", Snackbar.LENGTH_INDEFINITE)
                        .setAction("브라우저로 등록") {
                            openExternal(Uri.parse(GitHubIssues.newIssueUrl(repo, title, body)))
                        }
                        .show()
                }
            }
        }
    }

    private fun buildIssueTitle(text: String): String {
        val firstLine = text.lineSequence().firstOrNull()?.trim().orEmpty()
        val short = if (firstLine.length > 60) firstLine.take(60) + "…" else firstLine
        return "[유자 허브] $short"
    }

    private fun buildIssueBody(
        tab: ReaderTab,
        repo: String,
        text: String,
        pageTitle: String,
        pageUrl: String
    ): String = buildString {
        appendLine(text)
        appendLine()
        appendLine("---")
        appendLine("- 탭: ${tab.title}")
        appendLine("- 이슈 저장소: `$repo` (현재 URL에서 자동 감지)")
        appendLine("- 화면: $pageTitle")
        appendLine("- URL: $pageUrl")
        append("- 앱: 유자 허브 v$versionName (Android)")
    }

    // ---------------------------------------------------------------- 도우미

    private fun finishFromBack() {
        backCallback.isEnabled = false
        onBackPressedDispatcher.onBackPressed()
    }

    private fun feedbackDescription(tabTitle: String): String =
        getString(R.string.feedback) + " · " + tabTitle + " · " + getString(R.string.feedback_drag_hint)

    private fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            return
        } catch (e: ActivityNotFoundException) {
            // 아래에서 intent:// 형식을 한 번 더 시도한다.
        } catch (e: Exception) {
            // 아래에서 intent:// 형식을 한 번 더 시도한다.
        }
        try {
            val intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME)
            startActivity(intent)
        } catch (e: Exception) {
            Snackbar.make(container, "링크를 열 수 없습니다: $uri", Snackbar.LENGTH_LONG).show()
        }
    }

    private fun isNightMode(): Boolean =
        (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES

    private fun getColorCompat(id: Int): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) getColor(id)
        else resources.getColor(id, theme)

    companion object {
        private const val PREFS_NAME = "yuja_hub"
        private const val FALLBACK_VERSION = "1.0"
        private const val ABOUT_BLANK = "about:blank"

        private const val BACK_WATCHDOG_MS = 1400L
        private const val HISTORY_CLEAR_MS = 700L
        private const val TOUCH_URL_WATCH_MS = 250L
        private const val TOUCH_URL_WATCH_STEPS = 8
    }
}

/**
 * 핸드오프를 주소 파라미터로도 실어 보내는 규칙 (v1.0 3번 기능).
 *
 * 이미 쿼리가 있는 주소(`…?x=1`)에는 `&`로, 없으면 `?`로 붙인다. 값은 UTF-8로 인코딩한다.
 * 글쓰기 페이지가 `window.YujaHandoff`를 못 쓰는 상황(브리지 없는 브라우저 미리보기)에서도
 * 제목·주소만큼은 읽을 수 있게 하는 보조 경로다.
 */
object HandoffUrls {

    fun withPayload(base: String, payload: HandoffPayload): String {
        val clean = base.trim()
        if (clean.isEmpty()) return clean
        val sep = if (clean.contains("?")) "&" else "?"
        return buildString {
            append(clean)
            append(sep)
            append("yuja_handoff=1")
            append("&yuja_title=").append(encode(payload.title))
            append("&yuja_url=").append(encode(payload.url))
        }
    }

    fun encode(value: String): String =
        java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")
}
