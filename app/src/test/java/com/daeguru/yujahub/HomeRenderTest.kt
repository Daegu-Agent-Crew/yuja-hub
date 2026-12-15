package com.daeguru.yujahub

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.io.FileOutputStream

/**
 * 렌더 확인용 — 홈(런처)·설정(키 금고) 화면을 실제 그래픽스로 그려 PNG로 남긴다.
 *
 * 남길 폴더는 환경 변수 `YUJA_SHOTS`로 바꿀 수 있고, 없으면 `build/screenshots`에 쓴다.
 * WebView 내용은 하네스에서 그릴 수 없으므로 그 부분만 비워 둔다(앱 크롬·카드가 확인 대상).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [33], qualifiers = "w390dp-h844dp-xhdpi")
class HomeRenderTest {

    private fun outDir(): File {
        val dir = File(System.getenv("YUJA_SHOTS") ?: "build/screenshots")
        dir.mkdirs()
        return dir
    }

    private fun render(activity: Activity, id: Int, name: String) {
        val view: View = activity.findViewById(id)
        view.measure(
            View.MeasureSpec.makeMeasureSpec(1080, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
        )
        val height = maxOf(view.measuredHeight, 1)
        view.layout(0, 0, 1080, height)
        val bitmap = Bitmap.createBitmap(1080, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        view.draw(canvas)
        FileOutputStream(File(outDir(), name)).use { out ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
    }

    @Test
    fun homeLauncherRendersRegistryCards() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        // 홈 탭 = 첫 화면. 레지스트리 기본 목록으로 카드가 그려져 있어야 한다.
        render(activity, R.id.hub_launcher, "yuja-hub-home.png")
    }

    @Test
    fun settingsScreenRendersVaultFields() {
        val activity = Robolectric.buildActivity(SettingsActivity::class.java).setup().get()
        render(activity, android.R.id.content, "yuja-hub-settings.png")
    }
}
