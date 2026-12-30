/**
 * Small, idempotent source patches to native dependencies, applied on every `npm install` (postinstall),
 * so a fresh install / the APK build folder always gets them. Each patch is checked by a marker; when a
 * library update changes the code we patch, this prints a warning instead of breaking the install.
 *
 * Screen sharing (QA TC-126 30 Nov → TC-342 1 Dec):
 *
 * 1. Android 14+ lets the person share ONE APP or the ENTIRE SCREEN. TC-126 restricted the dialog to the
 *    entire screen (createConfigForDefaultDisplay) because a shared app showed BLACK to the other person.
 *    TC-342 asks for single-app sharing to work, so the dialog offers both again (Android's own picker) —
 *    and patch 2 handles what made single-app capture look broken. A TC-126-patched file is put back.
 *
 * 2. Root cause of the black single-app share (TC-342): Android records ONLY the chosen app, and only
 *    while that app is on the sharer's screen. Whenever it isn't (the sharer is back on ExiWave's call
 *    screen, or on any other app) the recording is black. libwebrtc's ScreenCapturerAndroid ignores
 *    Android 14's MediaProjection callbacks that report exactly this, so nobody was told:
 *      - onCapturedContentVisibilityChanged(visible): now kept in ScreenCaptureController.contentVisible;
 *        the app reads it (ExiCalls.screenCaptureVisible()) to tell the sharer "open the app you're sharing"
 *        and the viewer "paused" — instead of an unexplained black screen.
 *      - onCapturedContentResize(w, h): the captured app's real size (a resized / split-screen / rotated
 *        app). The capture is resized to it, so the app fills the frame instead of being a small picture
 *        inside a screen-sized black frame; rotation follows it (the old orientation listener, which
 *        always reset to the whole display size, stands down once Android reports the content size).
 *    Apps that protect their windows (FLAG_SECURE: banking, DRM video) stay black — respected, not bypassed.
 */
const fs = require('fs')
const path = require('path')

const GUM = 'node_modules/@livekit/react-native-webrtc/android/src/main/java/com/oney/WebRTCModule/GetUserMediaImpl.java'
const SCC = 'node_modules/@livekit/react-native-webrtc/android/src/main/java/com/oney/WebRTCModule/ScreenCaptureController.java'
const MPS = 'node_modules/@livekit/react-native-webrtc/android/src/main/java/com/oney/WebRTCModule/MediaProjectionService.java'

const ORIGINAL_INTENT = 'mediaProjectionManager.createScreenCaptureIntent(), PERMISSION_REQUEST_CODE);'
const TC126_INTENT =
  '/* EXIWAVE-PATCH whole-screen (TC-126) */ (android.os.Build.VERSION.SDK_INT >= 34\n' +
  '                                    ? mediaProjectionManager.createScreenCaptureIntent(android.media.projection.MediaProjectionConfig.createConfigForDefaultDisplay())\n' +
  '                                    : mediaProjectionManager.createScreenCaptureIntent()), PERMISSION_REQUEST_CODE);'

const patches = [
  {
    name: 'webrtc: Android offers one app or the entire screen (TC-342)',
    file: GUM,
    marker: 'EXIWAVE-PATCH app-or-screen',
    find: ORIGINAL_INTENT,
    // An install patched by TC-126 is turned back into Android's normal choice.
    alsoFind: [TC126_INTENT],
    replace: '/* EXIWAVE-PATCH app-or-screen (TC-342) */ mediaProjectionManager.createScreenCaptureIntent(), PERMISSION_REQUEST_CODE);'
  },
  {
    name: 'webrtc: single-app capture follows the app (visibility + size, TC-342)',
    file: SCC,
    marker: 'EXIWAVE-PATCH app-capture-callbacks',
    find:
      '        VideoCapturer videoCapturer =\n' +
      '                new ScreenCapturerAndroid(mediaProjectionPermissionResultData, new MediaProjection.Callback() {\n',
    replace:
      '        // EXIWAVE-PATCH app-capture-callbacks (TC-342): Android 14+ reports whether the shared app is on screen and its size.\n' +
      '        contentVisible = null;\n' +
      '        contentSized = false;\n' +
      '        VideoCapturer videoCapturer =\n' +
      '                new ScreenCapturerAndroid(mediaProjectionPermissionResultData, new MediaProjection.Callback() {\n' +
      '                    @Override\n' +
      '                    public void onCapturedContentVisibilityChanged(boolean isVisible) {\n' +
      '                        contentVisible = isVisible;\n' +
      '                    }\n' +
      '\n' +
      '                    @Override\n' +
      '                    public void onCapturedContentResize(int width, int height) {\n' +
      '                        if (width <= 0 || height <= 0) return;\n' +
      '                        contentSized = true;\n' +
      '                        if (width == ScreenCaptureController.this.actualWidth && height == ScreenCaptureController.this.actualHeight) return;\n' +
      '                        ScreenCaptureController.this.actualWidth = width;\n' +
      '                        ScreenCaptureController.this.actualHeight = height;\n' +
      '                        ThreadUtils.runOnExecutor(() -> {\n' +
      '                            try {\n' +
      '                                VideoCapturer c = ScreenCaptureController.this.videoCapturer;\n' +
      '                                if (c != null) c.changeCaptureFormat(width, height, DEFAULT_FPS);\n' +
      '                            } catch (Exception ex) {\n' +
      '                                Log.w(TAG, "resize to the shared app failed", ex);\n' +
      '                            }\n' +
      '                        });\n' +
      '                    }\n' +
      '\n'
  },
  {
    name: 'webrtc: capture state fields + orientation listener stands down (TC-342)',
    file: SCC,
    marker: 'EXIWAVE-PATCH app-capture-fields',
    find:
      '    private final Context context;\n',
    replace:
      '    private final Context context;\n' +
      '\n' +
      '    // EXIWAVE-PATCH app-capture-fields (TC-342): null = Android hasn\'t said (before 14 / not yet); false = the\n' +
      '    // shared app is not on the sharer\'s screen, so the other person sees nothing (black) until it is.\n' +
      '    public static volatile Boolean contentVisible = null;\n' +
      '    /** Android reports the captured content\'s size (14+): it drives the capture size, not the orientation listener. */\n' +
      '    public static volatile boolean contentSized = false;\n'
  },
  {
    // 11 Dec (owner crash report, "crashing when i click on timer rules", also while chatting): Android +
    // the new renderer (Fabric) crashes with "addViewAt: failed to insert view ... The specified child already
    // has a parent" (ReactClippingViewManager) when a list detaches off-screen rows (removeClippedSubviews) and
    // content changes quickly. FlatList turns that on by default on Android; turn the default off app-wide.
    // A list can still opt in explicitly (none of ours do).
    name: 'react-native: FlatList removeClippedSubviews off by default (Fabric addViewAt crash)',
    file: 'node_modules/react-native/Libraries/Lists/FlatList.js',
    marker: 'EXIWAVE-PATCH no-clipped-subviews',
    find:
      '    return removeClippedSubviews ?? true;\n' +
      '  } else {\n' +
      "    return removeClippedSubviews ?? Platform.OS === 'android';\n",
    replace:
      '    return removeClippedSubviews ?? false; // EXIWAVE-PATCH no-clipped-subviews\n' +
      '  } else {\n' +
      '    return removeClippedSubviews ?? false;\n'
  },
  {
    name: 'webrtc: orientation listener defers to Android\'s content size (TC-342)',
    file: SCC,
    marker: 'EXIWAVE-PATCH app-capture-orientation',
    find:
      '            public void onOrientationChanged(int orientation) {\n',
    replace:
      '            public void onOrientationChanged(int orientation) {\n' +
      '                if (contentSized) return; // EXIWAVE-PATCH app-capture-orientation (TC-342)\n'
  },
  // 30 Dec (owner: "single window screen share is not working"): with "share one app", Android opens that app right
  // after the person picks it, so ExiWave is in the background by the time the library started the screen-capture
  // foreground service (on a worker thread) - Android refuses that from the background, and without the service the
  // capture can't start ("Screen sharing couldn't start"). Sharing the entire screen kept ExiWave in front, so it
  // worked. Now the service is started at once, on the main thread, while ExiWave is still in front, and the capture
  // waits (up to 3 s) until the service is really in the foreground.
  {
    name: 'webrtc: start the screen-capture service at once (single-app share)',
    file: GUM,
    marker: 'EXIWAVE-PATCH fgs-now',
    find:
      '                    ThreadUtils.runOnExecutor(() -> {\n' +
      '                        MediaProjectionService.launch(activity);\n' +
      '                        createScreenStream();\n' +
      '                    });\n',
    replace:
      '                    // EXIWAVE-PATCH fgs-now (30 Dec): start the foreground service now, while ExiWave is still in front.\n' +
      '                    MediaProjectionService.launch(activity);\n' +
      '                    ThreadUtils.runOnExecutor(() -> {\n' +
      '                        MediaProjectionService.awaitForeground(3000);\n' +
      '                        createScreenStream();\n' +
      '                    });\n'
  },
  {
    name: 'webrtc: the screen-capture service says when it is in the foreground',
    file: MPS,
    marker: 'EXIWAVE-PATCH fgs-flag',
    find: '    public static void launch(Context context) {\n',
    replace:
      '    // EXIWAVE-PATCH fgs-flag (30 Dec): set once startForeground() ran; the capture waits for it.\n' +
      '    static volatile boolean inForeground = false;\n' +
      '\n' +
      '    static void awaitForeground(long maxMs) {\n' +
      '        if (!WebRTCModuleOptions.getInstance().enableMediaProjectionService) return;\n' +
      '        long end = System.currentTimeMillis() + maxMs;\n' +
      '        while (!inForeground && System.currentTimeMillis() < end) {\n' +
      '            try { Thread.sleep(50); } catch (InterruptedException e) { return; }\n' +
      '        }\n' +
      '    }\n' +
      '\n' +
      '    public static void launch(Context context) {\n'
  },
  {
    name: 'webrtc: mark the screen-capture service as in the foreground',
    file: MPS,
    marker: 'EXIWAVE-PATCH fgs-set',
    find:
      '            startForeground(NOTIFICATION_ID, notification);\n' +
      '        }\n' +
      '\n' +
      '        return START_NOT_STICKY;\n',
    replace:
      '            startForeground(NOTIFICATION_ID, notification);\n' +
      '        }\n' +
      '        inForeground = true; // EXIWAVE-PATCH fgs-set\n' +
      '\n' +
      '        return START_NOT_STICKY;\n'
  },
  {
    name: 'webrtc: the flag clears when the service stops',
    file: MPS,
    marker: 'EXIWAVE-PATCH fgs-clear',
    find:
      '        Intent intent = new Intent(context, MediaProjectionService.class);\n' +
      '        context.stopService(intent);\n',
    replace:
      '        inForeground = false; // EXIWAVE-PATCH fgs-clear\n' +
      '        Intent intent = new Intent(context, MediaProjectionService.class);\n' +
      '        context.stopService(intent);\n'
  }
]

function apply(root, p) {
  const file = path.join(root, p.file)
  if (!fs.existsSync(file)) { console.warn(`[patch-native-deps] skipped (not installed): ${p.name}`); return 'missing' }
  const src = fs.readFileSync(file, 'utf8')
  if (src.includes(p.marker)) return 'already'
  const from = [p.find, ...(p.alsoFind || [])].find((f) => src.includes(f))
  if (!from) { console.warn(`[patch-native-deps] WARNING: could not apply "${p.name}" — the library changed; check ${p.file}`); return 'changed' }
  fs.writeFileSync(file, src.replace(from, p.replace))
  console.log(`[patch-native-deps] applied: ${p.name}`)
  return 'applied'
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..')
  for (const p of patches) { try { apply(root, p) } catch (e) { console.warn(`[patch-native-deps] WARNING: ${p.name}: ${e && e.message}`) } }
}
module.exports = { patches, apply, ORIGINAL_INTENT, TC126_INTENT }
