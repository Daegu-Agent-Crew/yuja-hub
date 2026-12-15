package com.daeguru.yujahub

import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.AttributeSet
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.content.res.AppCompatResources
import androidx.core.graphics.ColorUtils
import androidx.core.widget.TextViewCompat
import com.google.android.material.color.MaterialColors

/**
 * 6개 목적지를 담는 하단 탭 바.
 *
 * `BottomNavigationView`는 메뉴 항목이 5개를 넘으면 `IllegalArgumentException`을 던지기 때문에
 * (menu 크기 상한이 5), Material 하단 내비게이션과 같은 모양(아이콘 + 짧은 라벨 + 선택 표시 알약)을
 * 직접 그린 가로 LinearLayout으로 대체했다. 항목은 [TABS]에서 데이터로 만들어진다.
 *
 * - 6개가 화면 폭을 1/6씩 나눠 가지며, 라벨은 8~10sp 자동 축소라서 잘리지 않는다.
 * - 선택 항목만 브랜드 색 + 반투명 알약, 나머지는 보조 색. 야간 모드에서는 선택 색을 밝혀
 *   어두운 배경에서도 읽히게 하고, 알약 색은 그 선택 색에 알파를 주어 만든다
 *   (테마의 container 색을 직접 쓰지 않으므로 라이트·야간 모두에서 같은 규칙이 성립한다).
 * - 이미 선택된 탭을 다시 누르면 [Listener.onTabReselected]로 알려 준다(그 탭의 첫 화면으로 복귀).
 */
class BottomTabBar @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : LinearLayout(context, attrs) {

    interface Listener {
        fun onTabSelected(index: Int)
        fun onTabReselected(index: Int)
    }

    private class Item(
        val view: View,
        val pill: View,
        val icon: ImageView,
        val label: TextView
    )

    private val items = ArrayList<Item>()

    var listener: Listener? = null

    var selectedIndex: Int = 0
        private set

    private val colorPrimary = MaterialColors.getColor(this, com.google.android.material.R.attr.colorPrimary)
    private val colorOnSurfaceVariant =
        MaterialColors.getColor(this, com.google.android.material.R.attr.colorOnSurfaceVariant)
    private val colorSurface = MaterialColors.getColor(this, com.google.android.material.R.attr.colorSurface)

    /** 선택 색 — 야간 모드에서는 어두운 배경 위에서도 읽히도록 브랜드 색을 조금 밝힌다. */
    private val selectedColor: Int =
        if (isNightMode()) ColorUtils.blendARGB(colorPrimary, Color.WHITE, 0.38f) else colorPrimary

    init {
        orientation = HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setBackgroundColor(colorSurface)
        elevation = dp(3f).toFloat()
        setPadding(0, dp(2f), 0, dp(2f))
    }

    /** 탭 목록으로 바를 다시 만든다. 이미 있던 항목은 지운다. */
    fun setTabs(tabs: List<ReaderTab>) {
        removeAllViews()
        items.clear()
        tabs.forEachIndexed { index, tab ->
            val item = buildItem(index, tab)
            items.add(item)
            addView(item.view, LayoutParams(0, dp(64f), 1f))
        }
        selectedIndex = 0
        applySelection()
    }

    /** 콜백 없이 선택 표시만 옮긴다. */
    fun select(index: Int) {
        if (index !in items.indices) return
        selectedIndex = index
        applySelection()
    }

    private fun buildItem(index: Int, tab: ReaderTab): Item {
        val item = LinearLayout(context).apply {
            orientation = VERTICAL
            gravity = Gravity.CENTER
            isClickable = true
            isFocusable = true
            minimumHeight = dp(48f)
            contentDescription = tab.title
            background = selectableItemBackground()
            setOnClickListener {
                if (index == selectedIndex) listener?.onTabReselected(index)
                else listener?.onTabSelected(index)
            }
        }

        val pillView = View(context).apply {
            background = pillDrawable()
            alpha = 0f
        }
        val pillWrap = FrameLayout(context).apply {
            layoutParams = LayoutParams(dp(50f), dp(30f))
            addView(
                pillView,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
                )
            )
        }

        val iconView = ImageView(context).apply {
            layoutParams = FrameLayout.LayoutParams(dp(24f), dp(24f), Gravity.CENTER)
            setImageResource(tab.iconRes)
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        pillWrap.addView(iconView)

        val label = TextView(context).apply {
            layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
            text = tab.shortTitle
            gravity = Gravity.CENTER
            maxLines = 1
            isSingleLine = true
            ellipsize = TextUtils.TruncateAt.END
            includeFontPadding = false
            setPadding(dp(1f), dp(2f), dp(1f), 0)
            typeface = Typeface.create("sans-serif", Typeface.NORMAL)
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        TextViewCompat.setAutoSizeTextTypeUniformWithConfiguration(
            label, 8, 10, 1, TypedValue.COMPLEX_UNIT_SP
        )

        item.addView(pillWrap)
        item.addView(label)

        return Item(item, pillView, iconView, label)
    }

    private fun applySelection() {
        val active = selectedColor
        val idle = colorOnSurfaceVariant
        items.forEachIndexed { index, item ->
            val on = index == selectedIndex
            item.view.isSelected = on
            item.icon.imageTintList = ColorStateList.valueOf(if (on) active else idle)
            item.label.setTextColor(if (on) active else idle)
            // 알파는 애니메이터에 맡기지 않고 바로 반영한다(선택 표시가 라벨 색과 어긋나지 않게).
            item.pill.alpha = if (on) 1f else 0f
        }
    }

    /** 선택 표시용 반투명 알약 — 라이트·야간 모두에서 브랜드 색이 은은하게 비친다. */
    private fun pillDrawable(): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(15f).toFloat()
        setColor(ColorUtils.setAlphaComponent(selectedColor, PILL_ALPHA))
    }

    private fun isNightMode(): Boolean =
        (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES

    /** 탭을 눌렀을 때의 잔물결 배경(테마의 selectableItemBackground)을 제대로 해석해 온다. */
    private fun selectableItemBackground(): android.graphics.drawable.Drawable? {
        val value = TypedValue()
        val resolved = context.theme.resolveAttribute(android.R.attr.selectableItemBackground, value, true)
        if (!resolved) return null
        return AppCompatResources.getDrawable(context, value.resourceId)
    }

    private fun dp(value: Float): Int =
        (value * resources.displayMetrics.density + 0.5f).toInt()

    private companion object {
        /** 알약 불투명도(약 14%). */
        const val PILL_ALPHA = 36
    }
}
