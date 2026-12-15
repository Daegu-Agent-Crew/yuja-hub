package com.daeguru.yujahub

import android.view.View
import com.google.android.material.bottomsheet.BottomSheetDialog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/**
 * v1.0 3번 기능 — 화면 정보 시트의 「📎 이 글 들고 글쓰기」(v1.1에서 이름을 바꿈).
 *
 * 글을 읽는 화면(리더)에서만 보이고, 글쓰기 슬롯 자신에서는 보이지 않는다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class PageInfoHandoffTest {

    private fun launch(): MainActivity =
        Robolectric.buildActivity(MainActivity::class.java).setup().get()

    private fun selectTab(activity: MainActivity, index: Int) {
        // v1.1 — 하단 탭 대신 0 = ⌂ 홈, 1 = 홈 카드(SF 데일리), 2 = ⋮ 「✍️ 글쓰기」.
        when (index) {
            0 -> ShellNav.openHome(activity)
            1 -> ShellNav.openReader(activity)
            else -> ShellNav.openWriter(activity)
        }
    }

    private fun sheet(activity: MainActivity): BottomSheetDialog {
        activity.showPageInfo()
        val dialog = ShadowDialog.getLatestDialog() as BottomSheetDialog
        assertNotNull(dialog)
        return dialog
    }

    @Test
    fun readerPageShowsHandoffAction() {
        val activity = launch()
        selectTab(activity, 1)
        val dialog = sheet(activity)
        val button = dialog.findViewById<View>(R.id.btn_handoff)
        assertEquals(View.VISIBLE, button?.visibility)
        assertTrue((button as android.widget.TextView).text.toString().contains("이 글 들고 글쓰기"))
    }

    @Test
    fun writerSlotHidesTheHandoffAction() {
        val activity = launch()
        selectTab(activity, 2)
        val dialog = sheet(activity)
        assertEquals(View.GONE, dialog.findViewById<View>(R.id.btn_handoff)?.visibility)
    }

    @Test
    fun homeLauncherHasNoWebPageToHandOff() {
        val activity = launch()
        selectTab(activity, 0)
        val dialog = sheet(activity)
        assertEquals(View.GONE, dialog.findViewById<View>(R.id.btn_handoff)?.visibility)
        // 앱 목록 화면에는 복사할 주소가 없다고 알려 준다.
        val address = dialog.findViewById<View>(R.id.card_info_address)
        assertEquals(View.GONE, address?.visibility)
    }

    @Test
    fun pageInfoStillCarriesTheFullAddressAndRepo() {
        val activity = launch()
        selectTab(activity, 1)
        val dialog = sheet(activity)
        val info = activity.currentScreenInfo()
        assertEquals("sf-daily", info.repo)
        assertTrue(info.address!!.startsWith("https://daegu-agent-crew.github.io/sf-daily/"))
        assertEquals(View.VISIBLE, dialog.findViewById<View>(R.id.btn_copy_address)?.visibility)
    }

    @Test
    fun handoffMenuItemShowsOnlyOnReaderScreens() {
        val activity = launch()
        val menu = ShellNav.toolbar(activity).menu
        selectTab(activity, 0)
        assertEquals("홈에서는 숨김", false, menu.findItem(R.id.action_handoff).isVisible)
        assertEquals("「✍️ 글쓰기」는 어디서나", true, menu.findItem(R.id.action_writer).isVisible)

        selectTab(activity, 1)
        assertEquals("리더에서는 보임", true, menu.findItem(R.id.action_handoff).isVisible)
        assertEquals(true, menu.findItem(R.id.action_writer).isVisible)

        selectTab(activity, 2)
        assertEquals("글쓰기에서는 숨김", false, menu.findItem(R.id.action_handoff).isVisible)
        assertEquals("글쓰기 화면에서는 「✍️ 글쓰기」도 숨김", false, menu.findItem(R.id.action_writer).isVisible)
    }
}
