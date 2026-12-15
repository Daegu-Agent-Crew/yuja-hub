package com.daeguru.yujahub

import android.content.Context

/**
 * 화면 표시 설정 (v1.1).
 *
 * 메인 화면과 설정 화면이 같은 값을 읽도록 한곳에 모았다. 키 금고와는 따로, 앱의 일반
 * 설정 파일(`yuja_hub`)에 저장한다.
 */
object DisplayPrefs {
    const val PREFS_NAME = "yuja_hub"
    const val KEY_SHOW_ADDRESS_BAR = "show_address_bar"

    /** 상단 주소 줄을 보일지 — 기본은 숨김(읽고 쓰는 칸을 넓히려고). */
    fun showAddressBar(context: Context): Boolean =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_SHOW_ADDRESS_BAR, false)

    fun setShowAddressBar(context: Context, show: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_SHOW_ADDRESS_BAR, show)
            .apply()
    }
}
