package com.daeguru.yujahub

/**
 * 플로팅 피드백 버튼을 끌어 옮길 때 쓰는 위치 계산.
 *
 * 안드로이드 프레임워크에 기대지 않는 순수 함수만 모아 두어 단위 테스트(`FabDragTest`)로 검증한다.
 * 오프셋은 모두 "제자리(레이아웃이 놓아 준 기본 위치)에서 옮긴 거리"를 픽셀로 나타낸다.
 * 왼쪽·위가 음수, 오른쪽·아래가 양수다.
 */
object FabDrag {

    /**
     * 손가락이 [slop](`ViewConfiguration.scaledTouchSlop`)을 넘게 움직였는지.
     *
     * 넘었으면 탭이 아니라 드래그다 — 이 판정 덕분에 버튼을 끌고 나서 손을 떼도
     * 피드백 시트가 엉뚱하게 열리지 않는다.
     */
    fun exceedsSlop(dx: Float, dy: Float, slop: Int): Boolean {
        val limit = slop.toFloat()
        return dx * dx + dy * dy > limit * limit
    }

    /** 오프셋을 옮길 수 있는 구간([minOffset] ~ [maxOffset]) 안으로 가둔다. 구간이 뒤집혀 와도 안전하다. */
    fun clamp(offset: Float, minOffset: Float, maxOffset: Float): Float {
        val lo = minOf(minOffset, maxOffset)
        val hi = maxOf(minOffset, maxOffset)
        return offset.coerceIn(lo, hi)
    }

    /**
     * 오프셋을 이동 가능 구간의 비율(0 = [minOffset], 1 = [maxOffset])로 바꾼다.
     *
     * 비율로 저장하면 화면을 돌리거나 크기가 달라져도 "화면의 어느 쪽에 두었는지"가 그대로 유지된다.
     * 구간이 없으면(옮길 자리가 없으면) 0.
     */
    fun fractionOf(offset: Float, minOffset: Float, maxOffset: Float): Float {
        val span = maxOffset - minOffset
        if (span <= 0f) return 0f
        return ((offset - minOffset) / span).coerceIn(0f, 1f)
    }

    /** 비율을 다시 오프셋으로. 구간이 없으면 0(제자리). */
    fun offsetOf(fraction: Float, minOffset: Float, maxOffset: Float): Float {
        val span = maxOffset - minOffset
        if (span <= 0f) return 0f
        val lo = minOf(minOffset, maxOffset)
        return lo + fraction.coerceIn(0f, 1f) * span
    }
}
