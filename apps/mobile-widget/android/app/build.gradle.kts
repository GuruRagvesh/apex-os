plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.technoedge.apexos.workday"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.technoedge.apexos.workday"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        // The Apex OS address the app signs in to. Change it per build: -PapexUrl=https://...
        buildConfigField("String", "APEX_URL", "\"${project.findProperty("apexUrl") ?: "https://apex-os-frontend-staging.vercel.app"}\"")
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { jvmToolchain(17) }

dependencies {
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.webkit:webkit:1.14.0")
}
