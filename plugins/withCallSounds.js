// Copies the caller-side ringback tone into android/app/src/main/res/raw so react-native-incall-manager
// can play it with ringback: '_BUNDLE_' (its '_DEFAULT_' plays the user's own ringtone to the caller).
const { withDangerousMod } = require('expo/config-plugins')
const fs = require('fs')
const path = require('path')

module.exports = function withCallSounds(config) {
  return withDangerousMod(config, ['android', (c) => {
    const src = path.join(c.modRequest.projectRoot, 'assets', 'sounds', 'incallmanager_ringback.wav')
    const rawDir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'raw')
    if (fs.existsSync(src)) {
      fs.mkdirSync(rawDir, { recursive: true })
      fs.copyFileSync(src, path.join(rawDir, 'incallmanager_ringback.wav'))
    } else {
      // Fail the build: shipping without this file makes callers hear their own ringtone again.
      throw new Error('[withCallSounds] assets/sounds/incallmanager_ringback.wav is missing — run scripts/gen-call-sounds.py')
    }
    return c
  }])
}
