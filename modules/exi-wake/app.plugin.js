// Expo config plugin for the local exi-wake module: lets MainActivity appear over the lock screen and
// turn the screen on when "Hey Exi" fires (the module clears the flags again on any normal open).
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins')

module.exports = function withExiWake(config) {
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults)
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults)
    main.$['android:showWhenLocked'] = 'true'
    main.$['android:turnScreenOn'] = 'true'
    void app
    return c
  })
}
