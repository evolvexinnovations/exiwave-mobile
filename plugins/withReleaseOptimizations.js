// 15 Dec (owner: "reduce the APK from ~130 MB to 25–30 MB, ZERO feature reduction"). Measured on 1.1.6 (129.4 MB):
//   native libs 86.6 MB (two ABIs, stored uncompressed) · dex 24.0 MB (no R8) · JS bundle 10.9 MB · resources 7 MB.
// What this changes - packaging and dead-code removal only, no library is removed:
//   1. One APK per CPU type (arm64-v8a, armeabi-v7a) instead of both in one file. The Play Store bundle (AAB) is
//      unchanged: Play already sends each phone only its own CPU's code.
//   2. Native libraries stored compressed in the APK (smaller download; Android unpacks them once at install).
//   3. R8 code shrinking + resource shrinking, with keep rules for every native module that is called by name
//      (React Native, Expo modules, our own modules, LiveKit/WebRTC, Vosk/JNA, Firebase, ...).
//   4. Optional real release signing from environment variables (see RELEASE SIGNING below).
// Switch any part off for a build with an environment variable: EXIWAVE_R8=0, EXIWAVE_ABI_SPLITS=0,
// EXIWAVE_COMPRESS_LIBS=0. With all three off the build is exactly the previous one.
const { withGradleProperties, withAppBuildGradle, withDangerousMod } = require('expo/config-plugins')
const fs = require('fs')
const path = require('path')

const off = (name) => process.env[name] === '0' || process.env[name] === 'false'

/** Keep rules: classes reached by name from C++/JNI, reflection or the JS bridge must survive R8. */
const KEEP_RULES = `
# ---- exiwave: release optimizations (15 Dec). Everything below keeps code that R8 can't see being used. ----
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod,Exceptions,SourceFile,LineNumberTable
-keep class kotlin.Metadata { *; }
# React Native core, Hermes, JSI / fbjni (C++ calls these by name)
-keep,allowobfuscation @interface com.facebook.proguard.annotations.DoNotStrip
-keep,allowobfuscation @interface com.facebook.common.internal.DoNotStrip
-keep,allowobfuscation @interface com.facebook.jni.annotations.DoNotStrip
-keep @com.facebook.proguard.annotations.DoNotStrip class *
-keep @com.facebook.common.internal.DoNotStrip class *
-keep @com.facebook.jni.annotations.DoNotStrip class *
-keepclassmembers class * { @com.facebook.proguard.annotations.DoNotStrip *; @com.facebook.common.internal.DoNotStrip *; @com.facebook.jni.annotations.DoNotStrip *; }
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }
-keep class com.facebook.jni.** { *; }
-keep class com.facebook.soloader.** { *; }
-keep class com.facebook.yoga.** { *; }
-keep class com.facebook.fbreact.** { *; }
-keep class com.facebook.imagepipeline.** { *; }
-keep class com.facebook.animated.** { *; }
-keep class com.facebook.fresco.** { *; }
-keep class com.facebook.drawee.** { *; }
-keep class com.facebook.common.** { *; }
# Expo modules (found by name through the generated ExpoModulesPackageList) + this app's own modules
-keep class expo.modules.** { *; }
-keep class com.evolvex.exiwave.** { *; }
# Third-party React Native modules
-keep class com.swmansion.** { *; }
-keep class com.horcrux.svg.** { *; }
-keep class com.th3rdwave.safeareacontext.** { *; }
-keep class com.reactnativecommunity.** { *; }
-keep class com.reactcommunity.** { *; }
-keep class com.zxcpoiu.incallmanager.** { *; }
-keep class com.reactnativepasskey.** { *; }
-keep class io.invertase.firebase.** { *; }
# Calls: LiveKit + its WebRTC build (JNI calls back into Java by name)
-keep class com.livekit.** { *; }
-keep class livekit.org.webrtc.** { *; }
# WebRTC's JNI glue (jni_zero): called from native code; JniZeroJni is generated only for the native side
-keep class livekit.org.jni_zero.** { *; }
-keep class org.jni_zero.** { *; }
-keep class org.webrtc.** { *; }
-keep class com.oney.** { *; }
# Hey Exi: Vosk speech recognition talks to its C library through JNA (reflection on interfaces/structures)
-keep class org.vosk.** { *; }
-keep class com.sun.jna.** { *; }
-keepclassmembers class * extends com.sun.jna.** { public *; }
-keep class * implements com.sun.jna.** { *; }
# Barcode / QR (ML Kit + CameraX) and Google sign-in / credentials (passkeys)
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.libraries.barhopper.** { *; }
-keep class com.google.photos.vision.barcode.** { *; }
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
# Classes only referenced from libraries that don't ship on Android (R8 would otherwise stop the build)
-dontwarn java.awt.**
-dontwarn javax.annotation.**
-dontwarn javax.lang.model.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn org.slf4j.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn com.sun.jna.**
-dontwarn livekit.org.jni_zero.**
-dontwarn org.jni_zero.**
-dontwarn org.jetbrains.annotations.**
-dontwarn kotlinx.serialization.**
-dontwarn com.facebook.react.**
-dontwarn expo.modules.**
`

const RESOURCE_KEEP = `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools"
    tools:keep="@drawable/*,@raw/*,@mipmap/*,@font/*,@xml/*" />
`

const SPLITS_MARK = '// exiwave: one APK per CPU type'
const SPLITS = `
${SPLITS_MARK}
android {
    splits {
        abi {
            enable true
            reset()
            include "arm64-v8a", "armeabi-v7a"
            universalApk false
        }
    }
}
`

const SIGNING_MARK = '// exiwave: release signing'
// RELEASE SIGNING: set EXIWAVE_UPLOAD_STORE_FILE, EXIWAVE_UPLOAD_STORE_PASSWORD, EXIWAVE_UPLOAD_KEY_ALIAS and
// EXIWAVE_UPLOAD_KEY_PASSWORD (in the shell that runs build-apk.bat - never in a file in the repo). Without them the
// build keeps using Android's public debug key, exactly as before.
const SIGNING = `
${SIGNING_MARK}
android {
    signingConfigs {
        exiwaveRelease {
            def f = System.getenv("EXIWAVE_UPLOAD_STORE_FILE")
            if (f) {
                storeFile file(f)
                storePassword System.getenv("EXIWAVE_UPLOAD_STORE_PASSWORD")
                keyAlias System.getenv("EXIWAVE_UPLOAD_KEY_ALIAS")
                keyPassword System.getenv("EXIWAVE_UPLOAD_KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            if (System.getenv("EXIWAVE_UPLOAD_STORE_FILE")) signingConfig signingConfigs.exiwaveRelease
        }
    }
}
`

/** gradle.properties changes (pure, for tests). */
function optimizedProps(props, env = process.env) {
  const want = {
    'android.enableMinifyInReleaseBuilds': env.EXIWAVE_R8 === '0' || env.EXIWAVE_R8 === 'false' ? 'false' : 'true',
    'android.enableShrinkResourcesInReleaseBuilds': env.EXIWAVE_R8 === '0' || env.EXIWAVE_R8 === 'false' ? 'false' : 'true',
    'expo.useLegacyPackaging': env.EXIWAVE_COMPRESS_LIBS === '0' || env.EXIWAVE_COMPRESS_LIBS === 'false' ? 'false' : 'true'
  }
  const out = props.filter((p) => !(p.type === 'property' && p.key in want))
  for (const [key, value] of Object.entries(want)) out.push({ type: 'property', key, value })
  return out
}

/** app/build.gradle additions (pure, for tests). */
function optimizedGradle(gradle, env = process.env) {
  let g = gradle
  if (!(env.EXIWAVE_ABI_SPLITS === '0' || env.EXIWAVE_ABI_SPLITS === 'false') && !g.includes(SPLITS_MARK)) g = g.replace(/\s*$/, '\n') + SPLITS
  if (!g.includes(SIGNING_MARK)) g = g.replace(/\s*$/, '\n') + SIGNING
  return g
}

/** proguard-rules.pro additions (pure, for tests). */
function optimizedProguard(rules) {
  return rules.includes('exiwave: release optimizations') ? rules : rules.replace(/\s*$/, '\n') + KEEP_RULES
}

module.exports = function withReleaseOptimizations(config) {
  config = withGradleProperties(config, (c) => { c.modResults = optimizedProps(c.modResults); return c })
  config = withAppBuildGradle(config, (c) => { if (c.modResults.language === 'groovy') c.modResults.contents = optimizedGradle(c.modResults.contents); return c })
  config = withDangerousMod(config, ['android', async (c) => {
    const f = path.join(c.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro')
    const cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''
    fs.writeFileSync(f, optimizedProguard(cur))
    // Resource shrinking must never drop pictures / sounds the JS bundle asks for by name at run time
    // (require('./x.png') images, notification and call sounds, fonts): keep every drawable, raw, mipmap and font.
    const keepDir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'raw')
    fs.mkdirSync(keepDir, { recursive: true })
    fs.writeFileSync(path.join(keepDir, 'exiwave_keep.xml'), RESOURCE_KEEP)
    return c
  }])
  return config
}
module.exports.optimizedProps = optimizedProps
module.exports.optimizedGradle = optimizedGradle
module.exports.optimizedProguard = optimizedProguard
module.exports.KEEP_RULES = KEEP_RULES
module.exports.RESOURCE_KEEP = RESOURCE_KEEP
