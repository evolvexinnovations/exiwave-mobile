import './setup'
import assert from 'node:assert'
import { likeNoticeBody, likeNoticeId, isGenericLikeBanner } from '../src/features/status/likeNoticeModel'
import { isSilentWakeUp, bannerAlreadyShown, STATUS_LIKE_NAME } from '../src/core/realtime/catchUpModel'
import { rStatusStrings } from '../src/core/i18n/extra/r1116Status'
import { rMiscStrings } from '../src/core/i18n/extra/r1116Misc'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const withShareTarget = require('../plugins/withShareTarget.js')

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }

// ---- row 33: "Neetha liked your status"
assert.strictEqual(likeNoticeBody('{name} liked your status', 'Neetha', 'Someone'), 'Neetha liked your status')
assert.strictEqual(likeNoticeBody('{name} liked your status', '+91 98480 12345', 'Someone'), '+91 98480 12345 liked your status')
assert.strictEqual(likeNoticeBody('{name} liked your status', '  ', 'Someone'), 'Someone liked your status')
assert.strictEqual(likeNoticeBody('{name} ने आपका स्टेटस पसंद किया', 'Neetha', 'किसी ने'), 'Neetha ने आपका स्टेटस पसंद किया')
ok('the like banner names the person, or a neutral word when nothing is known')
assert.strictEqual(likeNoticeId('s1', 'u1'), likeNoticeId('s1', 'u1'))
assert.notStrictEqual(likeNoticeId('s1', 'u1'), likeNoticeId('s1', 'u2'))
ok('one banner per status and liker (frame, push and companion replace each other)')
assert.strictEqual(isGenericLikeBanner({ type: 'status.like', likerId: 'u1', statusId: 's1' }, 'u1', 's1'), true)
assert.strictEqual(isGenericLikeBanner({ type: 'status.like', likerId: 'u1', statusId: 's1', local: '1' }, 'u1', 's1'), false)
assert.strictEqual(isGenericLikeBanner({ type: 'status.like', likerId: 'u2', statusId: 's1' }, 'u1', 's1'), false)
assert.strictEqual(isGenericLikeBanner({ type: 'status.like', likerId: 'u1', statusId: 's2' }, 'u1', 's1'), false)
assert.strictEqual(isGenericLikeBanner({ type: 'message.new', likerId: 'u1' }, 'u1', null), false)
assert.strictEqual(isGenericLikeBanner(null, 'u1', null), false)
ok('only the server\'s generic banner for the same like is taken down, never our named one')
assert.strictEqual(STATUS_LIKE_NAME, 'status.like.name')
assert.strictEqual(isSilentWakeUp(STATUS_LIKE_NAME), true)
assert.strictEqual(bannerAlreadyShown(STATUS_LIKE_NAME, undefined), false)
assert.strictEqual(isSilentWakeUp('status.like'), false)
ok('the silent companion never shows a banner of its own')
for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
  const s = rStatusStrings[lang]
  assert.ok(s['rstatus.likeNotif.body'].includes('{name}'), lang)
  assert.ok(s['rstatus.likeNotif.title'] && s['rstatus.likeNotif.someone'], lang)
  assert.ok(rMiscStrings[lang]['rmisc.share.connectTitle'] && rMiscStrings[lang]['rmisc.share.connectHint'], lang)
}
ok('new strings exist in English, Telugu, Tamil and Hindi')

// ---- row 58: "ExiConnect" entry in the share sheet
{
  const manifest = {
    manifest: {
      application: [{
        $: { 'android:name': '.MainApplication' },
        activity: [{ $: { 'android:name': '.MainActivity' }, 'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }], category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }] }] }]
      }]
    }
  }
  // Run the plugin's manifest mod directly, twice (prebuild may run again).
  const run = (m: unknown) => {
    const cfg = withShareTarget({ name: 'x', slug: 'x' })
    const mod = cfg.mods.android.manifest
    return mod({ ...cfg, modResults: m, modRequest: { platform: 'android', introspect: false, nextMod: async (c: unknown) => c } })
  }
  void (async () => {
    let r = await run(manifest)
    r = await run(r.modResults)
    const app = r.modResults.manifest.application[0]
    const aliases = app['activity-alias']
    assert.strictEqual(aliases.length, 1)
    assert.strictEqual(aliases[0].$['android:name'], '.ShareConnect')
    assert.strictEqual(aliases[0].$['android:targetActivity'], '.MainActivity')
    assert.strictEqual(aliases[0].$['android:label'], 'ExiConnect')
    assert.strictEqual(aliases[0].$['android:exported'], 'true')
    assert.strictEqual(aliases[0]['intent-filter'].length, 2)
    assert.ok(!aliases[0]['intent-filter'].some((f: { category?: { $: Record<string, string> }[] }) => (f.category ?? []).some((c) => c.$['android:name'].includes('LAUNCHER'))))
    const main = app.activity[0]
    assert.strictEqual(main['intent-filter'].length, 3)
    ok('share sheet lists ExiWave and ExiConnect (alias added once, never in the launcher)')
    console.log(`r1116b: ${n} checks passed`)
  })().catch((e) => { console.error(e); process.exit(1) })
}
