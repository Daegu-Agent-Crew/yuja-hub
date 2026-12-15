package com.daeguru.yujahub

import android.annotation.SuppressLint
import android.content.SharedPreferences
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup

/**
 * 플로팅 피드백 버튼을 손가락으로 끌어 옮기게 해 주는 도우미.
 *
 * 화면을 가리는 일이 많다는 피드백(v1.4)에 따라, 버튼을 끌어 원하는 자리로 옮길 수 있게 했다.
 *
 * - **탭과 드래그 구분** — `ViewConfiguration.scaledTouchSlop` 넘게 움직이면 드래그로 보고,
 *   손을 뗄 때 클릭(피드백 시트)을 열지 않는다. slop 안에서 손을 떼면 그대로 탭이다.
 * - **부모 안으로 제한** — 버튼은 레이아웃이 놓아 준 기본 위치에서 `translation`으로만 움직이므로,
 *   부모(상단 바 아래 ~ 하단 탭 바 위)의 안쪽 여백을 넘어가거나 화면 밖으로 사라지지 않는다.
 * - **위치 기억** — 이동 거리를 "옮길 수 있는 거리 대비 비율"로 [SharedPreferences]에 저장해,
 *   탭을 오가거나 화면을 돌리거나 앱을 다시 켜도 두었던 자리를 지킨다.
 *   저장된 값이 없을 때만 레이아웃 기본값(오른쪽 아래)에 그대로 둔다.
 */
class FabDragger(
    private val fab: View,
    private val prefs: SharedPreferences,
    private val slop: Int = ViewConfiguration.get(fab.context).scaledTouchSlop
) {

    private var downRawX = 0f
    private var downRawY = 0f
    private var startTx = 0f
    private var startTy = 0f
    private var minX = 0f
    private var maxX = 0f
    private var minY = 0f
    private var maxY = 0f

    /** 지금 손가락으로 끌고 있는 중인지. */
    var isDragging: Boolean = false
        private set

    /** [fab]에 터치 처리와 위치 복원을 붙인다. */
    // handleTouch가 탭으로 판정한 경우 fab.performClick()을 불러 주므로 접근성 동작은 그대로 산다.
    @SuppressLint("ClickableViewAccessibility")
    fun install() {
        fab.setOnTouchListener { _, event -> handleTouch(event) }
        fab.addOnLayoutChangeListener { _, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom ->
            val moved = left != oldLeft || top != oldTop || right != oldRight || bottom != oldBottom
            if (moved && !isDragging) restorePosition()
        }
        if (fab.isLaidOut) restorePosition()
    }

    /**
     * 저장해 둔 비율대로 버튼을 놓는다. 아직 부모가 배치되지 않았으면(폭·높이 0) 아무것도 하지 않는다.
     * 화면 회전·크기 변경·앱 재시작 뒤에 불린다.
     */
    fun restorePosition() {
        if (!measureBounds()) return
        val fx = prefs.getFloat(KEY_X, UNSET)
        val fy = prefs.getFloat(KEY_Y, UNSET)
        if (!fx.isNaN()) fab.translationX = FabDrag.offsetOf(fx, minX, maxX)
        if (!fy.isNaN()) fab.translationY = FabDrag.offsetOf(fy, minY, maxY)
    }

    /** 지금 위치를 저장한다(손을 뗄 때 부른다). */
    fun savePosition() {
        if (!measureBounds()) return
        prefs.edit()
            .putFloat(KEY_X, FabDrag.fractionOf(fab.translationX, minX, maxX))
            .putFloat(KEY_Y, FabDrag.fractionOf(fab.translationY, minY, maxY))
            .apply()
    }

    private fun handleTouch(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                measureBounds()
                downRawX = event.rawX
                downRawY = event.rawY
                startTx = fab.translationX
                startTy = fab.translationY
                isDragging = false
                fab.isPressed = true
                return true
            }

            MotionEvent.ACTION_MOVE -> {
                val dx = event.rawX - downRawX
                val dy = event.rawY - downRawY
                if (!isDragging && FabDrag.exceedsSlop(dx, dy, slop)) {
                    isDragging = true
                    startDragLook()
                }
                if (isDragging) moveTo(startTx + dx, startTy + dy)
                return true
            }

            MotionEvent.ACTION_UP -> {
                fab.isPressed = false
                val dx = event.rawX - downRawX
                val dy = event.rawY - downRawY
                // MOVE 이벤트를 놓쳤더라도, 손을 뗄 때 slop을 넘게 움직였으면 드래그다(시트를 열지 않는다).
                if (isDragging || FabDrag.exceedsSlop(dx, dy, slop)) {
                    moveTo(startTx + dx, startTy + dy)
                    isDragging = false
                    savePosition()
                    endDragLook()
                } else {
                    fab.performClick()
                }
                return true
            }

            MotionEvent.ACTION_CANCEL -> {
                fab.isPressed = false
                if (isDragging) {
                    isDragging = false
                    savePosition()
                    endDragLook()
                }
                return true
            }
        }
        return false
    }

    /** 부모 안에서 이 버튼이 움직일 수 있는 오프셋 구간을 계산한다. 배치 전이면 false. */
    private fun measureBounds(): Boolean {
        val parent = fab.parent as? View ?: return false
        if (parent.width <= 0 || parent.height <= 0 || fab.width <= 0 || fab.height <= 0) return false
        val lp = fab.layoutParams as? ViewGroup.MarginLayoutParams
        val marginLeft = lp?.leftMargin ?: 0
        val marginRight = lp?.rightMargin ?: 0
        val marginTop = lp?.topMargin ?: 0
        val marginBottom = lp?.bottomMargin ?: 0
        val leftSpace = fab.left - parent.paddingLeft - marginLeft
        val rightSpace = parent.width - parent.paddingRight - marginRight - fab.width - fab.left
        val topSpace = fab.top - parent.paddingTop - marginTop
        val bottomSpace = parent.height - parent.paddingBottom - marginBottom - fab.height - fab.top
        minX = -leftSpace.coerceAtLeast(0).toFloat()
        maxX = rightSpace.coerceAtLeast(0).toFloat()
        minY = -topSpace.coerceAtLeast(0).toFloat()
        maxY = bottomSpace.coerceAtLeast(0).toFloat()
        return true
    }

    private fun moveTo(tx: Float, ty: Float) {
        fab.translationX = FabDrag.clamp(tx, minX, maxX)
        fab.translationY = FabDrag.clamp(ty, minY, maxY)
    }

    /** 끌기 시작할 때 살짝 커지고 투명해져 "지금 옮기는 중"임을 보여 준다. */
    private fun startDragLook() {
        fab.animate().cancel()
        fab.animate()
            .scaleX(DRAG_SCALE).scaleY(DRAG_SCALE).alpha(DRAG_ALPHA)
            .setDuration(DRAG_LOOK_MS)
            .start()
    }

    private fun endDragLook() {
        fab.animate().cancel()
        fab.animate()
            .scaleX(1f).scaleY(1f).alpha(1f)
            .setDuration(DROP_LOOK_MS)
            .start()
    }

    companion object {
        /** 저장 키 — 옮길 수 있는 거리 대비 비율(0 = 왼쪽·위 끝, 1 = 오른쪽·아래 끝). */
        const val KEY_X = "fab_position_x"
        const val KEY_Y = "fab_position_y"

        private val UNSET = Float.NaN

        private const val DRAG_SCALE = 1.08f
        private const val DRAG_ALPHA = 0.85f
        private const val DRAG_LOOK_MS = 90L
        private const val DROP_LOOK_MS = 140L
    }
}
