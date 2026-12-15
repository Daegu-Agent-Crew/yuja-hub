package com.daeguru.yujahub

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.AttributeSet
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.graphics.ColorUtils
import com.google.android.material.card.MaterialCardView
import com.google.android.material.color.MaterialColors

/**
 * 홈 탭의 앱 런처 (v1.0 2번 기능).
 *
 * 카드·게임·그룹은 **코드에 박아 두지 않고 레지스트리**([Registry])에서 만든다. 그래서
 * `docs/registry.json`에 한 줄을 더하고 푸시하면, APK를 다시 깔지 않아도 앱을 열 때 새 카드가 생긴다.
 *
 * - [Listener.onAppSelected] 카드를 눌렀다 — [MainActivity]가 그 앱의 슬롯(리더/글쓰기)으로 연다.
 * - [Listener.onRegistryReload] 「레지스트리 새로 받기」 — 저장된 사본을 지우고 다시 받는다.
 * - [Listener.onRegistryOpen] 레지스트리 JSON을 브라우저로 연다(무엇이 올라가 있는지 눈으로 확인).
 *
 * 화면에 들어가는 뷰를 코드로 그리므로 레이아웃 XML 없이 라이트·야간 테마 색을 그대로 쓴다.
 */
class HubLauncherView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : ScrollView(context, attrs) {

    interface Listener {
        fun onAppSelected(app: MiniApp)
        fun onRegistryReload()
        fun onRegistryOpen()
    }

    var listener: Listener? = null

    private val column = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(6), dp(16), dp(28))
    }

    /** 그려 둔 카드들 — 테스트에서 id로 들여다본다. */
    private val views = LinkedHashMap<String, View>()

    /** 그린 순서(테스트·디버그 확인용). */
    private val order = ArrayList<String>()

    private val primary = MaterialColors.getColor(this, com.google.android.material.R.attr.colorPrimary)
    private val onSurface = MaterialColors.getColor(this, com.google.android.material.R.attr.colorOnSurface)
    private val onSurfaceVariant =
        MaterialColors.getColor(this, com.google.android.material.R.attr.colorOnSurfaceVariant)
    private val surface = MaterialColors.getColor(this, com.google.android.material.R.attr.colorSurface)
    private val surfaceVariant =
        MaterialColors.getColor(this, com.google.android.material.R.attr.colorSurfaceVariant)

    init {
        isFillViewport = true
        setBackgroundColor(surface)
        addView(column, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        bind(RegistryResult(bundledPreview(), RegistrySource.BUNDLED))
    }

    /** 레지스트리를 받아 오기 전에 보여 줄 목록 — 앱에 들어 있는 기본값. */
    private fun bundledPreview(): Registry {
        val text = try {
            context.assets.open(RegistryLoader.BUNDLED_ASSET).bufferedReader().use { it.readText() }
        } catch (e: Exception) {
            ""
        }
        return RegistryParser.parse(text) ?: Registry.EMPTY
    }

    /** 레지스트리 한 벌로 홈 화면을 다시 그린다. */
    fun bind(result: RegistryResult) {
        column.removeAllViews()
        views.clear()
        order.clear()

        val registry = result.registry
        column.addView(
            text(
                context.getString(R.string.hub_intro),
                12f, onSurfaceVariant, Typeface.NORMAL
            ).apply { setLineSpacing(dp(3).toFloat(), 1f) }
        )
        column.addView(sourceLine(result))

        val apps = registry.apps
        val groups = apps.filter { it.isGroup }
        val featured = apps.filter { it.featured && !it.isGroup }
        val writerApps = apps.filter { it.isWriter && !it.featured }
        val plain = apps.filter { !it.featured && !it.isGroup && !it.isWriter }

        if (featured.isNotEmpty()) {
            column.addView(sectionTitle(context.getString(R.string.hub_section_featured)))
            featured.forEach { column.addView(cardView(it, featured = true)) }
        }

        groups.forEach { group ->
            // 그룹은 「제목 + 하위 화면」이다. 제목 줄 자체도 카드로 그려 그 그룹의 대표 주소를 연다.
            column.addView(cardView(group, featured = false))
            val games = group.children.filter { it.isGame }
            val others = group.children.filter { !it.isGame }
            others.forEach { child -> column.addView(rowView(child, group)) }
            if (games.isNotEmpty()) {
                column.addView(
                    text(
                        context.getString(R.string.hub_games_note),
                        11f, onSurfaceVariant, Typeface.NORMAL
                    ).apply { setPadding(0, dp(4), 0, dp(6)) }
                )
                games.forEach { child -> column.addView(gameRow(child, group)) }
            }
        }

        if (writerApps.isNotEmpty()) {
            column.addView(sectionTitle(context.getString(R.string.hub_section_writing)))
            writerApps.forEach { column.addView(cardView(it, featured = false)) }
        }

        if (plain.isNotEmpty()) {
            column.addView(sectionTitle(context.getString(R.string.hub_section_sites)))
            plain.forEach { column.addView(cardView(it, featured = false)) }
        }

        column.addView(sectionTitle(context.getString(R.string.hub_section_tabs)))
        column.addView(registryActions())
    }

    /** 어디서 받은 목록인지 — 네트워크/사본/기본값을 한 줄로 보여 준다. */
    private fun sourceLine(result: RegistryResult): TextView {
        val updated = result.registry.updatedAt?.take(10).orEmpty()
        val line = when (result.source) {
            RegistrySource.NETWORK -> context.getString(R.string.hub_registry_network, updated)
            RegistrySource.CACHE -> context.getString(R.string.hub_registry_cache, updated)
            RegistrySource.BUNDLED -> context.getString(R.string.hub_registry_bundled)
        }
        return text(line, 11f, onSurfaceVariant, Typeface.NORMAL).apply {
            setPadding(0, dp(8), 0, 0)
        }
    }

    // ---------------------------------------------------------------- 카드

    private fun cardView(app: MiniApp, featured: Boolean): View {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), dp(13), dp(14), dp(13))
        }
        row.addView(emojiBadge(app.emoji, featured))

        val texts = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), 0, 0, 0)
        }
        texts.addView(text(app.title, 15.5f, onSurface, Typeface.BOLD))
        if (app.subtitle.isNotBlank()) {
            texts.addView(
                text(app.subtitle, 11.5f, onSurfaceVariant, Typeface.NORMAL).apply {
                    maxLines = 2
                    setPadding(0, dp(2), 0, 0)
                }
            )
        }
        if (!app.badge.isNullOrBlank()) texts.addView(badge(app.badge))
        row.addView(texts, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

        row.addView(arrow("▶", if (featured) primary else onSurfaceVariant))

        val view = MaterialCardView(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(10) }
            radius = dp(18).toFloat()
            strokeWidth = dp(if (featured) 2 else 1)
            strokeColor = if (featured) primary else ColorUtils.setAlphaComponent(onSurfaceVariant, 60)
            setCardBackgroundColor(
                if (featured) ColorUtils.blendARGB(surface, primary, 0.10f) else surface
            )
            isClickable = true
            isFocusable = true
            contentDescription = app.title + (if (app.subtitle.isNotBlank()) " · ${app.subtitle}" else "")
            addView(row)
            setOnClickListener { listener?.onAppSelected(app) }
        }
        remember(app.id, view)
        return view
    }

    /** 그룹 안의 일반 화면 한 줄(예: 리더 → SF 데일리). */
    private fun rowView(app: MiniApp, group: MiniApp): View = gameRow(app, group, tight = true)

    private fun gameRow(app: MiniApp, group: MiniApp, tight: Boolean = false): View {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        row.addView(emojiBadge(app.emoji, false))
        val texts = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), 0, 0, 0)
        }
        texts.addView(text(app.title, 14f, onSurface, Typeface.BOLD))
        val sub = app.subtitle.ifBlank { group.title }
        if (sub.isNotBlank()) {
            texts.addView(
                text(sub, 11f, onSurfaceVariant, Typeface.NORMAL).apply {
                    maxLines = 1
                    setPadding(0, dp(1), 0, 0)
                }
            )
        }
        row.addView(texts, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(arrow("▶", primary))

        val view = MaterialCardView(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(if (tight) 6 else 8) }
            radius = dp(14).toFloat()
            strokeWidth = dp(1)
            strokeColor = ColorUtils.setAlphaComponent(onSurfaceVariant, 45)
            setCardBackgroundColor(surface)
            isClickable = true
            isFocusable = true
            contentDescription = app.title + (if (app.isGame) " · 게임 · 몰입 모드로 열기" else "")
            addView(row)
            setOnClickListener { listener?.onAppSelected(app) }
        }
        remember(app.id, view)
        return view
    }

    /** 레지스트리 동작 두 개(다시 받기 · 주소 열기). */
    private fun registryActions(): View {
        val strip = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
        strip.addView(
            chip(context.getString(R.string.hub_registry_reload)) { listener?.onRegistryReload() },
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { rightMargin = dp(8) }
        )
        strip.addView(
            chip(context.getString(R.string.hub_registry_open)) { listener?.onRegistryOpen() }
        )
        return HorizontalScrollView(context).apply {
            isHorizontalScrollBarEnabled = false
            addView(strip)
        }
    }

    private fun chip(label: String, onClick: () -> Unit): TextView = TextView(context).apply {
        text = label
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        setTextColor(onSurface)
        gravity = Gravity.CENTER
        setPadding(dp(13), dp(8), dp(13), dp(8))
        background = GradientDrawable().apply {
            cornerRadius = dp(16).toFloat()
            setColor(surfaceVariant)
        }
        isClickable = true
        isFocusable = true
        contentDescription = label
        setOnClickListener { onClick() }
    }

    // ---------------------------------------------------------------- 작은 조각

    private fun remember(id: String, view: View) {
        views[id] = view
        order.add(id)
    }

    private fun sectionTitle(text: String): TextView = textView(text, 13f, primary, Typeface.BOLD).apply {
        setPadding(0, dp(14), 0, dp(8))
    }

    private fun emojiBadge(emoji: String, featured: Boolean): TextView = TextView(context).apply {
        text = emoji
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
        gravity = Gravity.CENTER
        layoutParams = LinearLayout.LayoutParams(dp(42), dp(42))
        background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(
                if (featured) ColorUtils.setAlphaComponent(primary, 32)
                else ColorUtils.setAlphaComponent(surfaceVariant, 255)
            )
        }
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    private fun badge(label: String): TextView = TextView(context).apply {
        text = label
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 9.5f)
        setTextColor(primary)
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setPadding(dp(7), dp(2), dp(7), dp(2))
        background = GradientDrawable().apply {
            cornerRadius = dp(8).toFloat()
            setColor(ColorUtils.setAlphaComponent(primary, 28))
        }
        val lp = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        )
        lp.topMargin = dp(5)
        layoutParams = lp
    }

    private fun arrow(symbol: String, color: Int): TextView = TextView(context).apply {
        text = symbol
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
        setTextColor(color)
        setPadding(dp(8), 0, 0, 0)
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    private fun text(value: String, size: Float, color: Int, style: Int): TextView =
        textView(value, size, color, style)

    private fun textView(value: String, size: Float, color: Int, style: Int): TextView =
        TextView(context).apply {
            text = value
            setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
            setTextColor(color)
            typeface = Typeface.create("sans-serif", style)
            includeFontPadding = false
        }

    private fun dp(value: Float): Int =
        (value * resources.displayMetrics.density + 0.5f).toInt()

    private fun dp(value: Int): Int = dp(value.toFloat())

    // ---------------------------------------------------------------- 테스트용 접근

    internal fun viewFor(id: String): View? = views[id]

    internal val renderedIds: List<String> get() = order.toList()

    internal val renderedCount: Int get() = views.size
}
