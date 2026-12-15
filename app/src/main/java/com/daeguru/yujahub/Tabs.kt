package com.daeguru.yujahub

/**
 * 하단 탭 하나. 유자 허브는 **홈(레지스트리 런처) · 리더 · 글쓰기** 세 칸을 쓴다.
 *
 * - [slot] 이 탭이 맡는 웹 슬롯 — `reader`/`writer`(홈은 빈 문자열).
 * - [url] 슬롯의 지금 주소. 레지스트리를 받아 오면 그 값으로 바뀔 수 있다.
 */
data class ReaderTab(
    val id: String,
    val shortTitle: String,
    val title: String,
    val subtitle: String,
    val url: String,
    val repo: String,
    val iconRes: Int,
    val slot: String = ""
) {
    val isHome: Boolean get() = id == ShellTabs.ID_HOME
    val isWriter: Boolean get() = slot == MiniApp.SLOT_WRITER
}

/**
 * 셸의 기본 탭 세 칸과 기본 주소.
 *
 * 주소는 레지스트리(`docs/registry.json`)를 받아 오면 그쪽 값이 우선이고, 여기 값은
 * 네트워크·사본·기본 목록이 모두 없을 때 쓰는 마지막 기본값이다.
 */
object ShellTabs {

    const val ID_HOME = "home"
    const val ID_READER = "reader"
    const val ID_WRITER = "writer"

    const val DEFAULT_READER_URL = "https://daegu-agent-crew.github.io/sf-daily/"
    const val DEFAULT_WRITER_URL = "https://daegu-agent-crew.github.io/yuja-hub/writer/"

    fun defaults(): List<ReaderTab> = listOf(
        ReaderTab(
            id = ID_HOME,
            shortTitle = "홈",
            title = "홈",
            subtitle = "앱 목록 · 레지스트리",
            url = "",
            repo = "yuja-hub",
            iconRes = R.drawable.ic_tab_hub
        ),
        ReaderTab(
            id = ID_READER,
            shortTitle = "리더",
            title = "리더",
            subtitle = "Daegu-Agent-Crew / SF 데일리",
            url = DEFAULT_READER_URL,
            repo = "sf-daily",
            iconRes = R.drawable.ic_tab_sf,
            slot = MiniApp.SLOT_READER
        ),
        ReaderTab(
            id = ID_WRITER,
            shortTitle = "글쓰기",
            title = "AI와 글쓰기",
            subtitle = "유자 허브 / 글쓰기 슬롯",
            url = DEFAULT_WRITER_URL,
            repo = "yuja-hub",
            iconRes = R.drawable.ic_tab_writer,
            slot = MiniApp.SLOT_WRITER
        )
    )
}
