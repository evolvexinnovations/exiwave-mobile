// "Share to ExiWave": lists ExiWave in Android's share sheet for photos, videos, audio, documents and text.
// Also lists "ExiConnect" (tester row 58): an activity-alias of the same main activity, so the share sheet
// shows two entries like WhatsApp / WhatsApp Business; ShareIntent.kt reports which one was picked and the
// app opens the business picker for ExiConnect.
// Adds ACTION_SEND / ACTION_SEND_MULTIPLE intent filters to the main activity; the shared items are read by
// modules/exi-calls (ShareIntent.kt → takeSharedItems) and the app opens its "Share to…" picker.
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins')

const TYPES = ['image/*', 'video/*', 'audio/*', 'application/*', 'text/*']
const ACTIONS = ['android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE']

const CONNECT_ALIAS = '.ShareConnect'
const CONNECT_LABEL = 'ExiConnect'

function shareFilter(action, label = '@string/app_name') {
  return {
    $: { 'android:label': label },
    action: [{ $: { 'android:name': action } }],
    category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
    data: TYPES.map((mimeType) => ({ $: { 'android:mimeType': mimeType } }))
  }
}

const isShareFilter = (f) => (f.action || []).some((a) => ACTIONS.includes(a.$ && a.$['android:name']))

module.exports = function withShareTarget(config) {
  return withAndroidManifest(config, (c) => {
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults)
    // Re-running prebuild must not add the filters twice.
    const kept = (main['intent-filter'] || []).filter((f) => !isShareFilter(f))
    main['intent-filter'] = [...kept, ...ACTIONS.map((a) => shareFilter(a))]
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults)
    const aliases = (app['activity-alias'] || []).filter((a) => !(a.$ && a.$['android:name'] === CONNECT_ALIAS))
    aliases.push({
      $: {
        'android:name': CONNECT_ALIAS,
        'android:targetActivity': main.$['android:name'],
        'android:label': CONNECT_LABEL,
        'android:exported': 'true'
      },
      'intent-filter': ACTIONS.map((a) => shareFilter(a, CONNECT_LABEL))
    })
    app['activity-alias'] = aliases
    return c
  })
}
