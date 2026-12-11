plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "tv.iceback.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "tv.iceback.app"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        val webUrl = (project.findProperty("webAppUrl") as String?)
            ?: System.getenv("ICEBACK_WEB_URL")
            ?: "https://iceback-tv.onrender.com"
        buildConfigField("String", "WEB_APP_URL", "\"$webUrl\"")
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
