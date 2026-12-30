import type { ExpoConfig, ConfigContext } from 'expo/config'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { existsSync, readFileSync } = require('fs') as { existsSync: (p: string) => boolean; readFileSync: (p: string, enc: string) => string }

/**
 * Per-environment values come from EXPO_PUBLIC_* env vars (local .env, or EAS build profiles).
 *   EXPO_PUBLIC_API_BASE_URL   https://api.exiwave.com      (ALB/CloudFront → ECS). Android emulator
 *                              against a local backend: http://10.0.2.2:8080
 *   EXPO_PUBLIC_WS_URL         wss://api.exiwave.com/ws     (optional; derived from the API URL)
 *   EXPO_PUBLIC_WS_ORIGIN      an origin in EXIWAVE_ALLOWED_ORIGINS
 *   EAS_PROJECT_ID             your Expo project id          (required for push tokens)
 */
// Google Drive backup: Android OAuth client id (EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID). Google redirects
// back to the "reversed client id" as a URL scheme, so it must also be a registered app scheme.
const GOOGLE_ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? ''
const GOOGLE_SCHEME = GOOGLE_ANDROID_CLIENT_ID.endsWith('.apps.googleusercontent.com')
  ? `com.googleusercontent.apps.${GOOGLE_ANDROID_CLIENT_ID.replace('.apps.googleusercontent.com', '')}` : ''

/**
 * 11 Dec (owner: "version number should change with every new build"): MAJOR.MINOR are set here by hand
 * for a release round; the last part is the build number, counted up by build-apk.bat on every build
 * (EXIWAVE_BUILD_NUMBER, saved in build-number.txt after a successful build). Shown as
 * "ExiWave 1.1.7 · Updated <date>" in the app and in Android's App info.
 */
const RELEASE = '1.1'
function buildNumber(): number {
  const fromEnv = Number(process.env.EXIWAVE_BUILD_NUMBER)
  if (Number.isInteger(fromEnv) && fromEnv > 0) return fromEnv
  try { const n = Number(readFileSync('./build-number.txt', 'utf8').trim()); return Number.isInteger(n) && n >= 0 ? n : 0 } catch { return 0 }
}
const APP_VERSION = `${RELEASE}.${buildNumber()}`
const BUILD_TIME = new Date()
const pad = (n: number) => String(n).padStart(2, '0')
const VERSION_NAME = `${APP_VERSION} (${BUILD_TIME.getFullYear()}-${pad(BUILD_TIME.getMonth() + 1)}-${pad(BUILD_TIME.getDate())} ${pad(BUILD_TIME.getHours())}:${pad(BUILD_TIME.getMinutes())})`
/** Minutes since 1 Jan 2026: always higher for a newer build (well under Android's limit). */
const VERSION_CODE = Math.max(1, Math.floor((BUILD_TIME.getTime() - Date.UTC(2026, 0, 1)) / 60000))

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'ExiWave',
  slug: 'exiwave',
  owner: 'evolvexinnovationss-team',
  scheme: GOOGLE_SCHEME ? ['exiwave', GOOGLE_SCHEME] : 'exiwave',
  // Version name = APP_VERSION + build date/time; versionCode goes up with every build, so Android
  // installs it as an update and App info shows which build is on the phone.
  version: VERSION_NAME,
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  web: { favicon: './assets/favicon.png' },
  ios: {
    bundleIdentifier: 'com.evolvex.exiwave',
    supportsTablet: true,
    infoPlist: {
      NSCameraUsageDescription: 'ExiWave uses the camera for video calls, status updates, attaching a photo to @Exi and scanning QR codes (ExiScan). QR codes are read on your phone and nothing is uploaded.',
      // ExiScan: which UPI apps are installed (canOpenURL) for handing a scanned payment QR to the person's own app.
      LSApplicationQueriesSchemes: ['tez', 'phonepe', 'paytmmp', 'credpay', 'upi'],
      NSMicrophoneUsageDescription: 'ExiWave uses the microphone for voice and video calls.',
      NSPhotoLibraryUsageDescription: 'ExiWave lets you share photos in chats and status.',
      NSContactsUsageDescription: 'ExiWave finds which of your contacts are on ExiWave (only hashed numbers are sent) and saves contacts you add in ExiWave to your phone.',
      UIBackgroundModes: ['audio', 'voip', 'remote-notification']
    }
  },
  android: {
    package: 'com.evolvex.exiwave',
    versionCode: VERSION_CODE,
    // Firebase (FCM) config — required for push tokens on Android. Download it from the Firebase
    // console for package com.evolvex.exiwave and place it in the project root.
    ...(existsSync('./google-services.json') ? { googleServicesFile: './google-services.json' } : {}),
    softwareKeyboardLayoutMode: 'resize',
    adaptiveIcon: { foregroundImage: './assets/android-icon-foreground.png', monochromeImage: './assets/android-icon-monochrome.png', backgroundColor: '#6D4AFF' },
    permissions: [
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.BLUETOOTH_CONNECT',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.USE_FULL_SCREEN_INTENT',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_CONTACTS',
      'android.permission.WRITE_CONTACTS',
      // TC-351: "Hey Exi, call Neetha" places the phone call itself (asked the first time; without it the dialer opens).
      'android.permission.CALL_PHONE',
      // Exi alarms ring at the exact minute (Android 12+ asks the user once via the system page).
      'android.permission.SCHEDULE_EXACT_ALARM',
      'android.permission.USE_EXACT_ALARM'
    ]
  },
  plugins: [
    'expo-router',
    // Launch screen: the ExiWave logo on the Neon background (kept up until the app has loaded).
    // 5 Dec (owner): no bare logo before the opening screen. Android's own launch screen is plain black (a fully
    // transparent icon); the app's opening screen (logo, name, Made in India) is the first thing people see.
    ['expo-splash-screen', { image: './assets/splash-blank.png', imageWidth: 200, resizeMode: 'contain', backgroundColor: '#000000', dark: { image: './assets/splash-blank.png', backgroundColor: '#000000' } }],
    // ExiWave in Android's share sheet (photos, videos, audio, documents, text).
    './plugins/withShareTarget.js',
    '@react-native-firebase/app',
    '@react-native-firebase/auth',
    'expo-background-task',
    ['expo-media-library', { photosPermission: 'ExiWave saves photos and videos from your chats into your gallery.', savePhotosPermission: 'ExiWave saves photos and videos from your chats into your gallery.' }],
    ['expo-local-authentication', { faceIDPermission: 'Unlock locked chats with Face ID.' }],
    'expo-secure-store',
    'expo-sharing',
    'expo-image-picker',
    // Live location: keeps sharing with the app in the background only if the person picks "Allow all the time".
    ['expo-location', { locationWhenInUsePermission: 'ExiWave shares your location in a chat only when you choose to.', locationAlwaysAndWhenInUsePermission: 'To keep sharing live location while ExiWave is closed, allow location all the time.', isAndroidBackgroundLocationEnabled: true, isAndroidForegroundServiceEnabled: true }],
    ['expo-contacts', { contactsPermission: 'ExiWave finds which of your contacts are on ExiWave (only hashed numbers are sent) and saves contacts you add in ExiWave to your phone.' }],
    ['expo-notifications', { icon: './assets/notification-icon.png', color: '#7C5CFF', sounds: ['./assets/sounds/personal.wav', './assets/sounds/group.wav', './assets/sounds/community.wav', './assets/sounds/ringtone.wav'] }],
    ['@livekit/react-native-expo-plugin', { android: { audioType: 'communication' } }],
    // Animated WebP/GIF on Android: GIPHY stickers + animated emoji.
    './plugins/withAnimatedImages.js',
    // Caller-side ringback tone (res/raw/incallmanager_ringback). Without it, incall-manager falls back to the
    // phone's own RINGTONE for ringback — which is why callers heard their own ringtone.
    './plugins/withCallSounds.js',
    // Picture-in-picture for video calls.
    './plugins/withCallPip.js',
    // 3 Dec: photos permission on Android 14+ (a library limited READ_MEDIA_IMAGES to Android 13).
    './plugins/withPhotoPermission.js',
    // 4 Dec: native compile capped at 2 jobs (the release build ran out of memory).
    './plugins/withNativeBuildLimits.js',
    // 15 Dec: smaller APK with no feature removed - one APK per CPU type, compressed native libraries, R8 +
    // resource shrinking (keep rules for every native module). EXIWAVE_R8=0 / EXIWAVE_ABI_SPLITS=0 /
    // EXIWAVE_COMPRESS_LIBS=0 turn a part off. Optional release signing from EXIWAVE_UPLOAD_* variables.
    './plugins/withReleaseOptimizations.js'
  ],
  experiments: { typedRoutes: false },
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://10.0.2.2:8080',
    wsUrl: process.env.EXPO_PUBLIC_WS_URL,
    wsOrigin: process.env.EXPO_PUBLIC_WS_ORIGIN ?? 'http://localhost:5173',
    easProjectId: process.env.EAS_PROJECT_ID || '60939b1c-28c2-4d4d-8325-b96e2e64a5f8',
    eas: { projectId: process.env.EAS_PROJECT_ID || '60939b1c-28c2-4d4d-8325-b96e2e64a5f8' },
    // Link shared when inviting a non-ExiWave contact. Point this at your Play Store / download page
    // once published (EXPO_PUBLIC_INVITE_URL to override per build).
    inviteUrl: process.env.EXPO_PUBLIC_INVITE_URL ?? 'https://exiwave.org',
    // Shown in Settings so testers can tell which build is installed.
    buildTime: BUILD_TIME.toISOString(),
    googleAndroidClientId: GOOGLE_ANDROID_CLIENT_ID
  }
})
