plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.daeguru.yujahub"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.daeguru.yujahub"
        minSdk = 26
        targetSdk = 34
        versionCode = 3
        versionName = "1.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests {
            // Robolectric이 res/ 레이아웃·문자열·테마·assets를 실제로 읽어 화면을 띄우게 한다.
            isIncludeAndroidResources = true
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.11.0")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    // 통합 금고 — Gemini 키·GitHub PAT를 Keystore로 암호화해 보관한다.
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    // 단위 테스트 — 순수 로직(드래그 위치·URL 해석·레지스트리 파싱·금고 접근 게이트)은 JUnit으로,
    // 실제 화면(런처 카드·설정 화면·화면 정보 시트)은 Robolectric으로 검증한다.
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.11.1")
    testImplementation("androidx.test:core:1.5.0")
}

tasks.withType<Test>().configureEach {
    // Robolectric은 user.home 아래 .m2에서 android-all 런타임을 찾는다.
    // 일부 샌드박스에서 user.home이 비어("?") 있으면 그대로 HOME을 써 준다.
    // Robolectric은 화면 환경을 매번 새로 만든다 — 힙을 넉넉히 주고 클래스마다 JVM을 새로 띄운다.
    maxHeapSize = "1280m"
    val home = System.getenv("HOME") ?: System.getProperty("user.home")
    if (!home.isNullOrBlank() && home != "?") systemProperty("user.home", home)
    // 네이티브 그래픽스 모드는 임시 폴더에 라이브러리를 풀어 dlopen 한다.
    // /tmp가 noexec인 환경이 있어 빌드 폴더를 쓴다.
    val tmp = layout.buildDirectory.dir("robolectric-tmp").get().asFile.apply { mkdirs() }
    systemProperty("java.io.tmpdir", tmp.absolutePath)
    // 실패한 테스트는 예외 메시지를 그대로 찍어 원인을 바로 보이게 한다.
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
        showStackTraces = true
    }
}
