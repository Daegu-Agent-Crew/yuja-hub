package com.daeguru.yujahub

import com.google.android.material.appbar.MaterialToolbar

/**
 * v1.1 — 하단 탭 줄이 없어진 뒤 테스트에서 화면을 옮기는 방법.
 *
 * 사람이 하는 그대로 툴바 메뉴(⌂ 홈 · ⋮ 「✍️ 글쓰기」)와 홈 카드를 누른다.
 */
object ShellNav {

    fun toolbar(activity: MainActivity): MaterialToolbar = activity.findViewById(R.id.toolbar)

    /** 툴바·⋮ 메뉴 항목을 누른다(보이지 않는 항목도 동작은 확인할 수 있게 id로 부른다). */
    fun press(activity: MainActivity, itemId: Int): Boolean =
        toolbar(activity).menu.performIdentifierAction(itemId, 0)

    fun openHome(activity: MainActivity) {
        press(activity, R.id.action_hub)
    }

    fun openWriter(activity: MainActivity) {
        press(activity, R.id.action_writer)
    }

    /** 리더 화면은 홈 카드로만 연다 — 기본은 SF 데일리 카드. */
    fun openReader(activity: MainActivity, cardId: String = "sf") {
        openHome(activity)
        activity.findViewById<HubLauncherView>(R.id.hub_launcher).viewFor(cardId)!!.performClick()
    }
}
