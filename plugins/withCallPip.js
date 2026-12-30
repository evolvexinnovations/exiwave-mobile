// Picture-in-picture for video calls: the main activity must declare PiP support and handle the size
// changes itself (otherwise Android restarts it when it shrinks into the PiP window).
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins')

module.exports = function withCallPip(config) {
  return withAndroidManifest(config, (c) => {
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults)
    main.$['android:supportsPictureInPicture'] = 'true'
    main.$['android:resizeableActivity'] = 'true'
    const need = ['keyboard', 'keyboardHidden', 'orientation', 'screenSize', 'smallestScreenSize', 'screenLayout', 'uiMode']
    const cur = (main.$['android:configChanges'] || '').split('|').filter(Boolean)
    main.$['android:configChanges'] = [...new Set([...cur, ...need])].join('|')
    return c
  })
}
