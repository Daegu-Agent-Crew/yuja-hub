package com.daeguru.yujahub

import android.view.View
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** v1.5 2번 기능 — 게임 화면의 풀스크린(몰입) 모드와 복귀. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class ImmersiveModeTest {

    private val skyblade = "https://daegu-agent-crew.github.io/game-studio-infra/skyblade-3d/"
    private val lanebound = "https://daegu-agent-crew.github.io/game-studio-infra/lanebound-3d/"
    private val references = "https://daegu-agent-crew.github.io/game-studio-infra/references/"

    private fun launch(): MainActivity =
        Robolectric.buildActivity(MainActivity::class.java).setup().get()

    private fun visibility(activity: MainActivity, id: Int): Int =
        activity.findViewById<View>(id).visibility

    private fun assertImmersive(activity: MainActivity, on: Boolean) {
        val chrome = if (on) View.GONE else View.VISIBLE
        assertEquals("상단 바", chrome, visibility(activity, R.id.app_bar))
        assertEquals("하단 탭", chrome, visibility(activity, R.id.bottom_tabs))
        assertEquals("피드백 버튼", chrome, visibility(activity, R.id.fab_feedback))
        assertEquals(
            "복귀 버튼",
            if (on) View.VISIBLE else View.GONE,
            visibility(activity, R.id.btn_exit_immersive)
        )
    }

    @Test
    fun gameUrlHidesChrome() {
        val activity = launch()
        assertImmersive(activity, false)
        activity.applyImmersiveForUrl(skyblade)
        assertImmersive(activity, true)
        // 게임 안에서 다른 경로로 이동해도 같은 게임이면 계속 몰입
        activity.applyImmersiveForUrl(skyblade + "index.html")
        assertImmersive(activity, true)
    }

    @Test
    fun exitButtonRestoresChromeAndSameGameStaysOut() {
        val activity = launch()
        activity.applyImmersiveForUrl(lanebound)
        assertImmersive(activity, true)

        activity.findViewById<View>(R.id.btn_exit_immersive).performClick()
        assertImmersive(activity, false)

        // 같은 게임 화면에서 페이지 이벤트가 와도 다시 켜지지 않는다.
        activity.applyImmersiveForUrl(lanebound + "?#play")
        assertImmersive(activity, false)

        // 다른 게임으로 가면 다시 켜진다.
        activity.applyImmersiveForUrl(skyblade)
        assertImmersive(activity, true)
    }

    @Test
    fun backKeyLeavesImmersiveFirst() {
        val activity = launch()
        activity.applyImmersiveForUrl(skyblade)
        assertImmersive(activity, true)

        activity.onBackPressedDispatcher.onBackPressed()
        assertImmersive(activity, false)
        assertFalse("뒤로가기 한 번은 앱을 닫지 않는다", activity.isFinishing)
    }

    @Test
    fun switchingTabLeavesImmersive() {
        val activity = launch()
        activity.applyImmersiveForUrl(lanebound)
        assertImmersive(activity, true)

        val bar = activity.findViewById<BottomTabBar>(R.id.bottom_tabs)
        bar.getChildAt(1).performClick()
        assertImmersive(activity, false)
        assertEquals(1, bar.selectedIndex)
    }

    @Test
    fun nonGamePagesNeverGoImmersive() {
        val activity = launch()
        activity.applyImmersiveForUrl(references)
        assertImmersive(activity, false)
        activity.applyImmersiveForUrl("https://daegu-agent-crew.github.io/agent_builder_public/daeguru/")
        assertImmersive(activity, false)
        assertFalse("참고자료는 게임이 아니다", GameMode.isGame(references))
    }
}
