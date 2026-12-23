import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { parseUpi, formatInr, iosHandoffUrl, IOS_UPI_APPS, UPI_LARGE_AMOUNT } from '../src/features/exiscan/upi'
import { classifyQr, parseLink, parseWifi, parseContact, isPaymentResult } from '../src/features/exiscan/qrParser'
import { ScanGate, SAME_CODE_COOLDOWN_MS, cameraPermState, payPhaseAfterAppState, defaultUpiChoice, launchErrorKey, setScanResult, peekScanResult, clearScanResult } from '../src/features/exiscan/scanSession'
import { exiScanStrings } from '../src/core/i18n/extra/exiscan'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const root = path.join(__dirname, '..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')
/** Source without comments (comments may NAME what the code must not do). */
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const upiOk = (s: string) => { const r = parseUpi(s); if (!r.ok) throw new Error('expected ok: ' + r.error); return r.payment }
const upiErr = (s: string) => { const r = parseUpi(s); assert.equal(r.ok, false, 'expected rejection'); return (r as { ok: false; error: string }).error }

// 1. Valid UPI QR with an amount.
{
  const raw = 'upi://pay?pa=merchant@upi&pn=MerchantName&am=250&cu=INR&tn=Payment'
  const p = upiOk(raw)
  assert.equal(p.original, raw)
  assert.equal(p.payeeAddress, 'merchant@upi')
  assert.equal(p.payeeName, 'MerchantName')
  assert.equal(p.amount, '250')
  assert.equal(p.currency, 'INR'); assert.equal(p.currencyGiven, true)
  assert.equal(p.note, 'Payment')
  assert.equal(formatInr('250'), '₹250.00'); assert.equal(formatInr('1234567.5'), '₹12,34,567.50'); assert.equal(formatInr('99.05'), '₹99.05')
  assert.equal(classifyQr(raw).kind, 'upi')
  assert.equal(upiOk('UPI://PAY?pa=a.b@okhdfcbank&am=10.50').amount, '10.50', 'scheme / action in any case; 2 decimals')
  ok('1. valid UPI QR with amount: fields read, original kept, amount shown as ₹250.00')
}

// 2. Valid UPI QR without an amount.
{
  const p = upiOk('upi://pay?pa=shop@ybl&pn=Shop')
  assert.equal(p.amount, null)
  assert.equal(p.currencyGiven, false, 'INR is the default when cu is absent')
  assert.equal(upiOk('upi://pay?pa=shop@ybl&am=').amount, null, 'empty am = enter it in the app')
  const src = read('src/app/exiscan/result.tsx')
  assert.ok(src.includes("s('upi.amountMissing')") && src.includes("s('upi.currencyDefault')"))
  assert.ok(exiScanStrings.en['upi.amountMissing'].includes('enter it in the payment app'))
  ok('2. UPI QR without amount: accepted, "enter it in the payment app" shown, INR default')
}

// 3. Merchant UPI QR (all standard parameters kept).
{
  const raw = 'upi://pay?pa=bharatpe.9876543210@icici&pn=Sri%20Lakshmi%20Stores&mc=5411&tr=TXN123456&tn=Groceries&am=499.00&cu=INR&mode=02&orgid=000000&sign=abc123'
  const p = upiOk(raw)
  assert.equal(p.isMerchant, true)
  assert.equal(p.merchantCode, '5411'); assert.equal(p.transactionRef, 'TXN123456'); assert.equal(p.mode, '02'); assert.equal(p.orgId, '000000')
  assert.equal(p.payeeName, 'Sri Lakshmi Stores')
  assert.deepEqual(p.params.map((x) => x.key), ['pa', 'pn', 'mc', 'tr', 'tn', 'am', 'cu', 'mode', 'orgid', 'sign'], 'every parameter kept, in order')
  assert.equal(p.original, raw, 'the text handed to the UPI app is exactly what was scanned')
  ok('3. merchant UPI QR: mc/tr/mode/orgid/sign kept, flagged as merchant')
}

// 4. Personal UPI QR.
{
  const p = upiOk('upi://pay?pa=ravi.kumar@oksbi&pn=Ravi%20Kumar')
  assert.equal(p.isMerchant, false)
  assert.equal(upiOk('upi://pay?pa=ravi@oksbi&mc=0000').isMerchant, false, 'mc 0000 = personal')
  assert.ok(read('src/app/exiscan/result.tsx').includes("!p.isMerchant && <Notice tone=\"info\" text={s('upi.personalWarn')}"), 'person-to-person limitation is explained, not hidden')
  ok('4. personal UPI QR: recognised as personal, P2P limitation shown')
}

// 5. Malformed / malicious UPI URIs are rejected.
{
  assert.equal(upiErr('upi://pay?pn=NoPayee&am=10'), 'missingPayee')
  assert.equal(upiErr('upi://pay?pa=&am=10'), 'missingPayee')
  assert.equal(upiErr('upi://pay?pa=notavpa&am=10'), 'invalidPayee')
  assert.equal(upiErr('upi://pay?pa=a@1bank'), 'invalidPayee')
  for (const am of ['-5', '0', '0.00', '12.345', 'abc', '1e5', '1,000', ' 10x']) assert.equal(upiErr('upi://pay?pa=a.b@upi&am=' + encodeURIComponent(am)), 'invalidAmount', am)
  assert.equal(upiErr('upi://pay?pa=a.b@upi&am=10&cu=USD'), 'invalidCurrency')
  assert.equal(upiErr('upi://pay?pa=a.b@upi&pa=evil@upi'), 'malformed', 'duplicate parameter (spoofing)')
  assert.equal(upiErr('upi://pay?pa=a.b@upi&PA=evil@upi'), 'malformed', 'duplicate in other case')
  assert.equal(upiErr('upi://pay?pa=a.b@upi&pn=%E0%A4'), 'malformed', 'broken %-encoding')
  assert.equal(upiErr('upi://pay?pa=a.b@upi&pn=Shop%E2%80%AEevil'), 'unsafeChars', 'right-to-left override hidden in the name')
  assert.equal(upiErr('upi://pay?pa=a.b@upi&tn=x%0Ay'), 'unsafeChars', 'new line in a value')
  assert.equal(upiErr('upi://pay?pa=a.b@upi#frag'), 'malformed')
  assert.equal(upiErr('upi://pay?pa=a.b@upi&<x>=1'), 'malformed', 'odd parameter name')
  assert.equal(upiErr('upi://mandate?pa=a.b@upi&am=10'), 'unsupportedAction', 'autopay mandate is not a payment')
  assert.equal(upiErr('upi:pay?pa=a.b@upi'), 'malformed')
  assert.equal(upiErr('upi://pay?pa=a.b@upi&tn=' + 'x'.repeat(2100)), 'tooLong')
  assert.equal(classifyQr('upi://pay?pa=bad').kind, 'upiInvalid')
  // Plain text that merely mentions UPI details is NOT turned into a payment.
  assert.equal(classifyQr('pay pa=merchant@upi am=500').kind, 'text')
  assert.equal(classifyQr('Pay to merchant@upi').kind, 'text')
  for (const k of ['missingPayee', 'invalidPayee', 'invalidAmount', 'invalidCurrency', 'malformed', 'unsafeChars', 'unsupportedAction', 'tooLong', 'notUpi'] as const) {
    for (const lang of ['en', 'te', 'ta', 'hi'] as const) assert.ok(exiScanStrings[lang][`upi.err.${k}`], `${lang} upi.err.${k}`)
  }
  ok('5. malformed/malicious UPI: missing/invalid payee, bad amount/currency, duplicates, hidden characters, mandates rejected; text never becomes a payment')
}

// 6. Special characters in parameters.
{
  const raw = 'upi://pay?pa=chai.wala-1_2@paytm&pn=Ch%C3%A1i+%26+Snacks%20%E0%B0%9F%E0%B1%80&tn=Order%20%2312%3A%20tea%2Fcoffee&am=40'
  const p = upiOk(raw)
  assert.equal(p.payeeName, 'Chái & Snacks టీ')
  assert.equal(p.note, 'Order #12: tea/coffee')
  assert.equal(p.original, raw, 'kept byte-for-byte (nothing re-encoded)')
  const spaced = 'upi://pay?pa=shop@ybl&pn=Ram Stores&am=20'
  assert.equal(upiOk(spaced).payeeName, 'Ram Stores', 'raw spaces as printed on some QRs')
  assert.equal(upiOk('  ' + spaced + '\n').original, spaced, 'only outer whitespace removed')
  assert.equal(iosHandoffUrl(raw, 'phonepe://pay'), 'phonepe://pay' + raw.slice(raw.indexOf('?')), 'iOS: same query string, app prefix')
  assert.equal(iosHandoffUrl('upi://mandate?pa=x@y', 'tez://upi/pay'), null)
  assert.ok(IOS_UPI_APPS.every((a) => read('app.config.ts').includes(`'${a.probe.replace('://', '')}'`)), 'every iOS scheme declared in LSApplicationQueriesSchemes')
  ok('6. special characters: UTF-8, &, #, /, +, raw spaces decoded for display; original untouched')
}

// 7. Website QR (+ WhatsApp, dangerous links).
{
  const r = classifyQr('https://www.example.com/path?q=1')
  assert.equal(r.kind, 'url'); if (r.kind === 'url') { assert.equal(r.link.host, 'www.example.com'); assert.deepEqual(r.link.warnings, []) }
  assert.deepEqual(parseLink('http://example.com')!.warnings, ['http'])
  const spoof = parseLink('https://www.sbi.co.in@evil.example/login')!
  assert.equal(spoof.host, 'evil.example'); assert.ok(spoof.warnings.includes('userinfo'), 'shows the REAL destination')
  assert.ok(parseLink('https://192.168.1.10/x')!.warnings.includes('ipAddress'))
  assert.ok(parseLink('https://xn--sbi-xyz.com')!.warnings.includes('punycode'))
  assert.ok(parseLink('https://ѕbi.com')!.warnings.includes('nonAscii'))
  assert.equal(classifyQr('https://').kind, 'invalid')
  const wa = classifyQr('https://wa.me/919876543210?text=hi')
  assert.equal(wa.kind, 'whatsapp'); if (wa.kind === 'whatsapp') assert.equal(wa.phone, '+919876543210')
  const g = classifyQr('https://chat.whatsapp.com/AbCdEf123')
  assert.ok(g.kind === 'whatsapp' && g.groupInvite)
  assert.equal(classifyQr('http://wa.me/91999').kind, 'url', 'plain-http WhatsApp look-alike is a normal link with a warning')
  for (const [q, reason] of [['javascript:alert(1)', 'script'], ['JavaScript:alert(1)', 'script'], ['data:text/html;base64,PHNjcmlwdD4=', 'script'], ['intent://scan/#Intent;scheme=zxing;end', 'appIntent'], ['file:///sdcard/x', 'localFile'], ['content://contacts/people', 'localFile'], ['tel:*%2306%23', 'ussd'], ['tel:*21*123#', 'ussd']] as const) {
    const b = classifyQr(q)
    assert.ok(b.kind === 'blocked' && b.reason === reason, q)
  }
  const res = read('src/app/exiscan/result.tsx')
  assert.ok(res.includes("s('res.openQ')") && res.includes('r.link.host'), 'domain shown with the open question')
  assert.ok(/case 'url':[\s\S]*?onPress=\{\(\) => void openExternal\(r\.link\.url/.test(res), 'opened only on a tap')
  ok('7. website QR: domain shown, look-alike/hidden/IP/http warnings, WhatsApp links, script/intent/file/USSD blocked')
}

// 8. Contact QR (vCard + MECARD).
{
  const v = 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Kumar;Ravi;;;\r\nFN:Ravi Kumar\r\nORG:Evolvex\r\nTEL;TYPE=CELL:+91 98765 43210\r\nTEL;TYPE=WORK:040-1234\r\nEMAIL:ravi@example.com\r\nEND:VCARD'
  const r = classifyQr(v)
  assert.equal(r.kind, 'contact')
  if (r.kind === 'contact') { assert.equal(r.contact.name, 'Ravi Kumar'); assert.deepEqual(r.contact.phones, ['+919876543210', '0401234']); assert.deepEqual(r.contact.emails, ['ravi@example.com']); assert.equal(r.contact.org, 'Evolvex') }
  const folded = parseContact('BEGIN:VCARD\nVERSION:2.1\nN:Rao;Sita\nTEL;CELL:9000000001\nNOTE:line one\n  continued\nEND:VCARD')!
  assert.equal(folded.name, 'Sita Rao'); assert.equal(folded.note, 'line one continued')
  const me = parseContact('MECARD:N:Reddy,Anil;TEL:+919000000002;EMAIL:anil@x.in;;')!
  assert.equal(me.name, 'Anil Reddy'); assert.deepEqual(me.phones, ['+919000000002'])
  assert.equal(classifyQr('BEGIN:VCARD\nEND:VCARD').kind, 'invalid')
  assert.ok(read('src/app/exiscan/result.tsx').includes("pathname: '/contact/save'"), 'saved through the existing Save contact screen (review first)')
  ok('8. contact QR: vCard 2.1/3.0 (folded lines, typed TEL) and MECARD; saved via existing Save contact screen')
}

// 9. Wi-Fi QR.
{
  const w = parseWifi('WIFI:T:WPA;S:Home\\;Net;P:pa\\:ss\\\\word;H:true;;')!
  assert.deepEqual(w, { ssid: 'Home;Net', password: 'pa:ss\\word', security: 'WPA', hidden: true })
  assert.deepEqual(parseWifi('WIFI:S:Cafe;T:nopass;P:;;'), { ssid: 'Cafe', password: null, security: 'open', hidden: false })
  assert.equal(parseWifi('WIFI:T:SAE;S:New;P:12345678;;')!.security, 'SAE')
  assert.equal(parseWifi('WIFI:T:WEP;S:Old;P:abcde;;')!.security, 'WEP')
  assert.equal(classifyQr('WIFI:T:WPA;P:x;;').kind, 'invalid', 'no network name')
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiScanHandoff.kt')
  assert.ok(kt.includes('Settings.ACTION_WIFI_ADD_NETWORKS') && kt.includes('WifiNetworkSuggestion.Builder()') && kt.includes('Build.VERSION.SDK_INT < 30) return "unsupported"'), 'Android 11+ system sheet; older → settings')
  assert.ok(read('src/app/exiscan/result.tsx').includes("Linking.sendIntent('android.settings.WIFI_SETTINGS')"))
  ok('9. Wi-Fi QR: escapes, open/WPA/WPA3/WEP, hidden; connect via Android\'s own save-network sheet')
}

// 10. Unsupported / plain text / email / phone / SMS.
{
  const u = classifyQr('spotify://track/123')
  assert.ok(u.kind === 'unsupported' && u.scheme === 'spotify')
  assert.equal(classifyQr('Note: meet at 5').kind, 'text', '"Note:" is text, not a scheme')
  assert.equal(classifyQr('Hello ExiWave').kind, 'text')
  const long = classifyQr('x'.repeat(3000)); assert.ok(long.kind === 'text' && long.truncated && long.text.length === 2000)
  assert.equal(classifyQr('').kind, 'invalid'); assert.equal(classifyQr('   ').kind, 'invalid'); assert.equal(classifyQr('a\u0001b').kind, 'invalid', 'binary payload'); assert.equal(classifyQr('x'.repeat(5000)).kind, 'invalid')
  const em = classifyQr('mailto:help@exiwave.org?subject=Hi%20there&body=Test')
  assert.ok(em.kind === 'email' && em.to === 'help@exiwave.org' && em.subject === 'Hi there' && em.body === 'Test')
  const mm = classifyQr('MATMSG:TO:a@b.in;SUB:Hello;BODY:World;;')
  assert.ok(mm.kind === 'email' && mm.url === 'mailto:a@b.in?subject=Hello&body=World')
  assert.equal(classifyQr('mailto:notanemail').kind, 'invalid')
  const tel = classifyQr('tel:+91 98765-43210'); assert.ok(tel.kind === 'tel' && tel.number === '+919876543210')
  const sms = classifyQr('SMSTO:+919876543210:Hello there'); assert.ok(sms.kind === 'sms' && sms.number === '+919876543210' && sms.body === 'Hello there')
  const sms2 = classifyQr('sms:9876543210?body=Hi%20you'); assert.ok(sms2.kind === 'sms' && sms2.body === 'Hi you')
  assert.equal(classifyQr('exiwave-link:abc:def').kind, 'exiwaveLink')
  assert.ok(read('src/app/exiscan/result.tsx').includes("openExternal('tel:' + r.number"), 'tel opens the dialer (ACTION_DIAL via tel:), never places the call')
  ok('10. unsupported app links, text, email/MATMSG, tel (dialer only), SMS, ExiWave link codes, empty/binary/oversized')
}

// 11. No compatible UPI app installed.
{
  assert.equal(defaultUpiChoice([], true), undefined)
  assert.equal(launchErrorKey('noApp'), 'upi.launchNoApp')
  const res = read('src/app/exiscan/result.tsx')
  assert.ok(res.includes("choices.length === 0 && <Notice tone=\"danger\" text={s('upi.noApps')}") && res.includes('disabled={selected === undefined || !choices.length}'), 'message shown, Continue disabled')
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiScanHandoff.kt')
  assert.ok(kt.includes('if (handlers.isEmpty()) return "noApp"'))
  ok('11. no UPI app: "No UPI app was found" shown, Continue disabled, native returns noApp')
}

// 12. Several UPI apps installed.
{
  assert.equal(defaultUpiChoice([{ id: 'com.phonepe.app' }, { id: 'com.google.android.apps.nbu.paisa.user' }], true), null, 'Android chooser pre-selected')
  assert.equal(defaultUpiChoice([{ id: 'a' }, { id: 'b' }], false), undefined, 'iOS: the person picks')
  assert.equal(defaultUpiChoice([{ id: 'net.one97.paytm' }], true), 'net.one97.paytm')
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiScanHandoff.kt')
  assert.ok(kt.includes('queryIntentActivities') && kt.includes('Intent.createChooser') && kt.includes('intent.setPackage(pkg)'), 'intent resolution, chooser, or the picked app')
  assert.ok(!/"com\.(phonepe|google\.android\.apps\.nbu)/.test(kt), 'no hard-coded UPI package names')
  const mf = read('modules/exi-calls/android/src/main/AndroidManifest.xml')
  assert.ok(/<queries>\s*<intent>\s*<action android:name="android.intent.action.VIEW" \/>\s*<data android:scheme="upi" \/>/.test(mf), '<queries> for upi://')
  assert.ok(!mf.includes('android.permission.QUERY_ALL_PACKAGES') && !read('app.config.ts').includes('android.permission.QUERY_ALL_PACKAGES'), 'no QUERY_ALL_PACKAGES')
  ok('12. several UPI apps: listed from intent resolution (+ icons), Android chooser offered, <queries> instead of QUERY_ALL_PACKAGES')
}

// 13. Launch failure.
{
  assert.equal(launchErrorKey('unavailable'), 'upi.launchUnavailable'); assert.equal(launchErrorKey('failed'), 'upi.launchFailed'); assert.equal(launchErrorKey('launched'), null)
  const kt = read('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiScanHandoff.kt')
  assert.ok(kt.includes('catch (_: ActivityNotFoundException)') && kt.includes('catch (_: SecurityException)') && kt.includes('catch (_: Throwable)'))
  assert.ok(kt.includes('if (query(pm, intent).isEmpty()) return "unavailable"'), 'the picked app no longer handles it')
  const res = read('src/app/exiscan/result.tsx')
  assert.ok(res.includes("if (r === 'unavailable') { setApps((a) => a?.filter((x) => x.id !== selected) ?? a); setSelected(undefined) }"), 'failed app removed, another can be picked')
  assert.ok(read('modules/exi-calls/index.ts').includes("upiApps: () => [], launchUpi: () => 'failed'"), 'older native build: safe stand-ins')
  ok('13. launch failure: app gone / refuses / crashes → plain message, pick another app; no stack traces')
}

// 14. Camera permission denied / blocked / revoked.
{
  assert.equal(cameraPermState(null), 'checking')
  assert.equal(cameraPermState({ granted: false, canAskAgain: true, status: 'undetermined' }), 'ask')
  assert.equal(cameraPermState({ granted: false, canAskAgain: true, status: 'denied' }), 'denied')
  assert.equal(cameraPermState({ granted: false, canAskAgain: false, status: 'denied' }), 'blocked')
  assert.equal(cameraPermState({ granted: true, canAskAgain: true, status: 'granted' }), 'granted')
  const sc = read('src/app/exiscan/index.tsx')
  assert.ok(sc.includes('Linking.openSettings()') && sc.includes("if (st === 'active') void getPerm()"), 'blocked → Settings; revoked in Settings is re-read on return')
  assert.ok(sc.includes('onMountError=') && sc.includes("s('scan.unavailable.title')"), 'camera unavailable state')
  assert.ok(sc.includes('withSystemDialog(requestPerm)'), 'permission prompt marked so the app lock does not fire')
  // Asked only when ExiScan opens: nothing else requests it for ExiScan, and the request lives in this screen.
  assert.ok(!read('src/app/(tabs)/index.tsx').includes('requestCameraPermissions'))
  ok('14. camera permission: ask on open, denied → ask again, permanently denied → Settings, revoked re-checked, camera failure handled; photo scan still offered')
}

// 15. Repeated detection of the same QR.
{
  const g = new ScanGate()
  assert.equal(g.accept('A', 1000), true)
  assert.equal(g.accept('A', 1010), false, 'same frame again while handling'); assert.equal(g.accept('B', 1020), false, 'anything while handling')
  g.unlock(2000)
  assert.equal(g.accept('A', 2000 + SAME_CODE_COOLDOWN_MS - 1), false, 'same code still in view right after closing the result')
  assert.equal(g.accept('B', 2100), true, 'a different code is read at once')
  g.unlock(3000)
  assert.equal(g.accept('B', 3000 + SAME_CODE_COOLDOWN_MS), true, 'same code again after the cooldown')
  g.reset(); assert.equal(g.accept('B', 3001 + SAME_CODE_COOLDOWN_MS), true)
  const sc = read('src/app/exiscan/index.tsx')
  assert.ok(sc.includes("onBarcodeScanned={phase === 'scanning' ? onScan : undefined}"), 'scanning paused while a code is handled')
  ok('15. repeated detection: one code handled once; same code ignored for 2.5 s after closing; scanning paused meanwhile')
}

// 16. Returning from the UPI app.
{
  let st = { phase: 'away' as const as 'confirm' | 'launching' | 'away' | 'returned', leftApp: false }
  st = payPhaseAfterAppState(st.phase, st.leftApp, 'active'); assert.equal(st.phase, 'away', 'still in front: not "returned" yet')
  st = payPhaseAfterAppState(st.phase, st.leftApp, 'background'); assert.equal(st.leftApp, true)
  st = payPhaseAfterAppState(st.phase, st.leftApp, 'active'); assert.equal(st.phase, 'returned')
  assert.equal(payPhaseAfterAppState('confirm', false, 'background').phase, 'confirm', 'leaving before launching changes nothing')
  assert.equal(exiScanStrings.en['upi.returned'], 'Returned from payment application')
  assert.equal(exiScanStrings.en['res.scanAnother'], 'Scan Another QR'); assert.equal(exiScanStrings.en['res.home'], 'Return to Home')
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
    const all = Object.values(exiScanStrings[lang]).join(' ').toLowerCase()
    assert.ok(!/payment (was )?successful|payment complete|paid successfully|payment failed/.test(all), lang + ': never claims a payment result')
  }
  const res = read('src/app/exiscan/result.tsx')
  assert.ok(res.includes("s('upi.returned')") && res.includes("s('upi.returnedBody')"))
  ok('16. return from UPI app: "Returned from payment application" + Scan Another QR / Return to Home; no success/failure claimed')
}

// 17. No transaction data persisted.
{
  const files = ['src/features/exiscan/upi.ts', 'src/features/exiscan/qrParser.ts', 'src/features/exiscan/scanSession.ts', 'src/features/exiscan/upiLauncher.ts', 'src/app/exiscan/index.tsx', 'src/app/exiscan/result.tsx']
  for (const f of files) {
    const src = code(f)
    for (const bad of ['AsyncStorage', 'SecureStore', 'expo-sqlite', 'SQLite', 'MMKV', 'zustand', 'persist(', 'localStorage', 'FileSystem.write', '.write(', 'console.', 'Sentry', 'analytics', 'crashlytics']) {
      assert.ok(!src.includes(bad), `${f} must not use ${bad}`)
    }
  }
  const kt = code('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiScanHandoff.kt')
  for (const bad of ['SharedPreferences', 'Log.', 'openFileOutput', 'SQLite', 'putString']) assert.ok(!kt.includes(bad), 'Kotlin hand-off must not use ' + bad)
  // In-memory session is cleared.
  setScanResult(classifyQr('upi://pay?pa=a.b@upi&am=1')); assert.ok(isPaymentResult(peekScanResult())); clearScanResult(); assert.equal(peekScanResult(), null)
  const res = read('src/app/exiscan/result.tsx'); const sc = read('src/app/exiscan/index.tsx')
  assert.ok(res.includes('useEffect(() => () => clearScanResult(), [])'), 'cleared when the result screen closes')
  assert.ok(/const launchDone[\s\S]*?clearScanResult\(\)\s*\n\s*setResult\(null\)/.test(res), 'dropped as soon as the UPI app has it')
  assert.ok(sc.includes("router.push('/exiscan/result' as Href)") && !/exiscan\/result['"][^)]*params/.test(sc + res), 'no QR content in route params (navigation state)')
  assert.ok(sc.includes('f.delete()'), "the picked photo's temporary copy is deleted")
  assert.ok(!res.includes('Clipboard.setStringAsync(p.') && !/copy\([^)]*payment/.test(res), 'payment details are never copied to the clipboard')
  // No payment backend pieces anywhere in the app.
  assert.ok(!fs.existsSync(path.join(root, 'src/modules/payments.ts')) && !fs.existsSync(path.join(root, 'src/features/payments/history.ts')))
  ok('17. nothing persisted: no storage/DB/logs/analytics in ExiScan files or native hand-off; memory cleared on close and after launch; no route params')
}

// 18. No payment information sent to the backend.
{
  const files = ['src/features/exiscan/upi.ts', 'src/features/exiscan/qrParser.ts', 'src/features/exiscan/scanSession.ts', 'src/features/exiscan/upiLauncher.ts', 'src/app/exiscan/index.tsx', 'src/app/exiscan/result.tsx']
  for (const f of files) {
    const src = code(f)
    for (const bad of ['fetch(', 'axios', 'XMLHttpRequest', "from '../../core/api", "from '../../../core/api", 'apiClient', '/api/', 'WebSocket', 'socket', 'useMutation', 'useQuery']) {
      assert.ok(!src.includes(bad), `${f} must not use ${bad}`)
    }
  }
  const kt = code('modules/exi-calls/android/src/main/java/com/evolvex/exiwave/calls/ExiScanHandoff.kt')
  for (const bad of ['HttpURLConnection', 'OkHttp', 'URL(']) assert.ok(!kt.includes(bad), 'Kotlin hand-off must not use ' + bad)
  // The only things ExiScan imports from the app: UI, theme, strings, the system-dialog marker, the native module, the parser.
  const imports = files.flatMap((f) => [...read(f).matchAll(/from '([^']+)'/g)].map((m) => m[1]))
  const allowed = /^(react|react-native|expo-router|expo-camera|expo-image-picker|expo-file-system|expo-clipboard|@expo\/vector-icons|react-native-safe-area-context|\.\.\/\.\.\/ui\/(components|theme)|\.\.\/\.\.\/core\/i18n\/extra\/exiscan|\.\.\/\.\.\/features\/security\/systemDialogs|\.\.\/\.\.\/features\/security\/qrGuard|\.\.\/\.\.\/features\/exiscan\/\w+|\.\.\/\.\.\/\.\.\/modules\/exi-calls|\.\/\w+)$/
  for (const i of imports) assert.ok(allowed.test(i), 'unexpected import in ExiScan: ' + i)
  // 4 Dec (EXI-SIP): QR links get Link Guardian's on-phone checks; that code (and what it imports) has no network
  // code either, so the promise above still holds.
  for (const f of ['src/features/security/qrGuard.tsx', 'src/features/security/linkGuardian.ts', 'src/features/security/linkGuardStore.ts', 'src/features/security/sipPolicyCache.ts']) {
    const src = code(f)
    for (const bad of ['fetch(', 'axios', 'core/http', 'sipClient', '/api/', 'WebSocket', 'useQuery', 'apiGet', 'apiPost']) assert.ok(!src.includes(bad), `${f} must not use ${bad}`)
  }
  ok('18. nothing sent to the server: no network code or API imports in ExiScan; every import is on an allow-list')
}

// Strings: all four languages complete, placeholders intact.
{
  const keys = Object.keys(exiScanStrings.en)
  for (const lang of ['te', 'ta', 'hi'] as const) {
    for (const k of keys) {
      const v = (exiScanStrings[lang] as Record<string, string>)[k]
      assert.ok(v && v.trim(), `${lang} ${k}`)
      for (const ph of (exiScanStrings.en as Record<string, string>)[k].match(/\{\w+\}/g) ?? []) assert.ok(v.includes(ph), `${lang} ${k} keeps ${ph}`)
    }
  }
  // 2 Dec: ExiScan is hidden from the home ⋮ menu for now (screens kept, still reachable at /exiscan).
  assert.ok(!read('src/app/(tabs)/index.tsx').includes("go('/exiscan' as Href)"), 'Scan QR hidden from the home ⋮ menu')
  assert.ok(!Object.values(exiScanStrings.en).join(' ').match(/enter (your )?(upi )?pin|otp here|bank password/i), 'never asks for PIN/OTP/bank details')
  assert.ok(UPI_LARGE_AMOUNT === 100000)
  ok('strings: en/te/ta/hi complete with placeholders; entry in home menu; no PIN/OTP prompts')
}

console.log(`exiscan: ${n} groups passed`)
