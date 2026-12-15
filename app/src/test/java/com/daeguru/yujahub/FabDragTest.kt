package com.daeguru.yujahub

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 드래그 위치 계산([FabDrag]) 단위 테스트 — 안드로이드 기기 없이 도는 순수 로직 검증.
 *
 * 화면 좌표 대신 "옮길 수 있는 거리 구간"만 쓴다. 실제 터치·저장·복원은
 * Robolectric 하네스(FabDraggerTest)가 맡는다.
 */
class FabDragTest {

    private val slop = 8

    // ------------------------------------------------------------- 탭 / 드래그 구분

    @Test
    fun stillTap_withinSlop() {
        assertFalse("slop보다 작게 움직이면 탭", FabDrag.exceedsSlop(3f, 4f, slop))
        assertFalse("정확히 slop 이하는 탭", FabDrag.exceedsSlop(slop.toFloat(), 0f, slop))
        assertFalse("손가락이 미세하게 떨린 경우도 탭", FabDrag.exceedsSlop(0f, 0f, slop))
    }

    @Test
    fun becomesDrag_pastSlop() {
        assertTrue("slop을 넘으면 드래그", FabDrag.exceedsSlop(slop + 1f, 0f, slop))
        assertTrue("위아래로 넘어도 드래그", FabDrag.exceedsSlop(0f, -(slop + 0.5f), slop))
        // 대각선: 각 축은 slop 이하지만 실제 거리는 slop을 넘는다(6²+6²=72 > 64).
        assertTrue("대각선 이동도 거리로 판정", FabDrag.exceedsSlop(6f, 6f, slop))
        // 각 축이 slop 바로 아래면 대각선이어도 아직 탭(5²+5²=50 ≤ 64).
        assertFalse(FabDrag.exceedsSlop(5f, 5f, slop))
    }

    // ------------------------------------------------------------- 경계 clamp

    @Test
    fun clamp_keepsInsideParent() {
        // 기본 위치가 오른쪽 아래 끝: 왼쪽으로 -300, 오른쪽으로 0까지.
        assertEquals(0f, FabDrag.clamp(120f, -300f, 0f), 0.001f)
        assertEquals(-300f, FabDrag.clamp(-640f, -300f, 0f), 0.001f)
        assertEquals(-120f, FabDrag.clamp(-120f, -300f, 0f), 0.001f)
        // 위아래도 같다.
        assertEquals(-40f, FabDrag.clamp(-40f, -800f, 0f), 0.001f)
        assertEquals(0f, FabDrag.clamp(9f, -800f, 0f), 0.001f)
    }

    @Test
    fun clamp_handlesZeroAndReversedRange() {
        // 옮길 자리가 없으면 제자리.
        assertEquals(0f, FabDrag.clamp(50f, 0f, 0f), 0.001f)
        assertEquals(0f, FabDrag.clamp(-50f, 0f, 0f), 0.001f)
        // 구간이 뒤집혀 들어와도 안쪽으로 가둔다.
        assertEquals(-100f, FabDrag.clamp(-400f, 0f, -100f), 0.001f)
    }

    // ------------------------------------------------------------- 비율 저장 / 복원

    @Test
    fun fraction_roundTrip() {
        val cases = listOf(-300f to 0f, -260f to 0f, 0f to 40f, -100f to 120f)
        for ((min, max) in cases) {
            listOf(min, (min + max) / 2f, max, min / 2f, max / 2f).forEach { offset ->
                val f = FabDrag.fractionOf(offset, min, max)
                assertTrue("비율은 0~1: $f", f in 0f..1f)
                assertEquals("비율 왕복: $offset", offset, FabDrag.offsetOf(f, min, max), 0.01f)
            }
        }
    }

    @Test
    fun defaultPlace_isRightBottom() {
        // 오른쪽 아래에 놓인 버튼은 오프셋 0 (= 구간의 끝) → 비율 1.
        assertEquals(1f, FabDrag.fractionOf(0f, -300f, 0f), 0.001f)
        // 그 비율로 다시 놓으면 오프셋 0, 즉 제자리(기본 위치).
        assertEquals(0f, FabDrag.offsetOf(1f, -300f, 0f), 0.001f)
        // 반대로 왼쪽 끝까지 끌었으면 비율 0 → 왼쪽 끝 오프셋.
        assertEquals(0f, FabDrag.fractionOf(-300f, -300f, 0f), 0.001f)
        assertEquals(-300f, FabDrag.offsetOf(0f, -300f, 0f), 0.001f)
    }

    @Test
    fun fraction_survivesParentResize() {
        // 300px 구간의 가운데(비율 0.5)에 두었던 버튼은, 화면이 커져 구간이 500px이 되어도 가운데.
        val f = FabDrag.fractionOf(-150f, -300f, 0f)
        assertEquals(0.5f, f, 0.001f)
        assertEquals(-250f, FabDrag.offsetOf(f, -500f, 0f), 0.001f)
    }

    @Test
    fun degenerateRange_isStable() {
        // 부모가 버튼보다 작아 옮길 자리가 없는 극단의 경우에도 NaN·예외 없이 0을 돌려준다.
        assertEquals(0f, FabDrag.fractionOf(-10f, 0f, 0f), 0.001f)
        assertEquals(0f, FabDrag.offsetOf(0.7f, 0f, 0f), 0.001f)
    }
}
