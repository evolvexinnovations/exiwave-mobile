// Turns on animated WebP + GIF decoding on Android (Fresco). Expo's template ships expo.webp.animated=false,
// so GIPHY stickers (WebP) and the animated Noto emoji failed to display. Adds ~3 MB to the APK.
const { withGradleProperties } = require('expo/config-plugins')

function setProp(props, key, value) {
  const existing = props.find((p) => p.type === 'property' && p.key === key)
  if (existing) existing.value = value
  else props.push({ type: 'property', key, value })
}

module.exports = function withAnimatedImages(config) {
  return withGradleProperties(config, (c) => {
    setProp(c.modResults, 'expo.gif.enabled', 'true')
    setProp(c.modResults, 'expo.webp.enabled', 'true')
    setProp(c.modResults, 'expo.webp.animated', 'true')
    return c
  })
}
