import './setup'
import assert from 'node:assert'
// eslint-disable-next-line @typescript-eslint/no-require-imports
const p = require('../plugins/withReleaseOptimizations.js')

// 15 Dec: APK size project - packaging + dead-code removal only (no library removed). Each part can be switched off.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const kv = (props: { key: string; value: string }[]) => Object.fromEntries(props.map((x) => [x.key, x.value]))

const base = [{ type: 'property', key: 'expo.useLegacyPackaging', value: 'false' }, { type: 'property', key: 'hermesEnabled', value: 'true' }]
assert.deepStrictEqual(kv(p.optimizedProps(base, {})), { hermesEnabled: 'true', 'android.enableMinifyInReleaseBuilds': 'true', 'android.enableShrinkResourcesInReleaseBuilds': 'true', 'expo.useLegacyPackaging': 'true' })
assert.deepStrictEqual(kv(p.optimizedProps(base, { EXIWAVE_R8: '0', EXIWAVE_COMPRESS_LIBS: '0' })), { hermesEnabled: 'true', 'android.enableMinifyInReleaseBuilds': 'false', 'android.enableShrinkResourcesInReleaseBuilds': 'false', 'expo.useLegacyPackaging': 'false' })
ok('R8 + resource shrinking + compressed native libs on; each can be switched off')

const g = p.optimizedGradle('android {}\n', {})
assert.ok(g.includes('include "arm64-v8a", "armeabi-v7a"') && g.includes('universalApk false'))
assert.ok(!p.optimizedGradle('android {}\n', { EXIWAVE_ABI_SPLITS: '0' }).includes('splits'))
assert.strictEqual(p.optimizedGradle(g, {}), g, 'idempotent')
assert.ok(g.includes('if (System.getenv("EXIWAVE_UPLOAD_STORE_FILE")) signingConfig signingConfigs.exiwaveRelease'), 'release key only when provided')
ok('one APK per CPU type; optional release signing from environment variables (no passwords in files)')

const rules: string = p.optimizedProguard('# base\n')
for (const k of ['com.facebook.react.**', 'expo.modules.**', 'com.evolvex.exiwave.**', 'livekit.org.webrtc.**', 'com.oney.**', 'org.vosk.**', 'com.sun.jna.**', 'io.invertase.firebase.**', 'com.zxcpoiu.incallmanager.**', 'com.reactnativepasskey.**', 'com.google.mlkit.**', 'com.swmansion.**'])
  assert.ok(rules.includes(`-keep class ${k} { *; }`), k)
assert.strictEqual(p.optimizedProguard(rules), rules)
assert.ok(p.RESOURCE_KEEP.includes('tools:keep="@drawable/*,@raw/*,@mipmap/*,@font/*,@xml/*"'))
ok('keep rules for every native module (React Native, Expo, ours, LiveKit/WebRTC, Vosk/JNA, Firebase, calls, passkeys, ML Kit); images / sounds / fonts never shrunk away')
console.log(`size-1215: ${n} checks passed`)
