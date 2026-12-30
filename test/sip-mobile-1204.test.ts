import './setup'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { assessLink, guardAction, registrableDomain, unconfuse, closeTo } from '../src/features/security/linkGuardian'
import { fileRisk } from '../src/features/security/fileRisk'
import { forwardConcerns } from '../src/features/security/forwardGuardModel'
import { kpis, dayBars, reasonOk, settingEditor, parseCountries, parseWhole, settingLabel, settingsToSave } from '../src/features/admin/sipAdminModel'
import { guardStrings, reasonText } from '../src/core/i18n/extra/guard1204'
import type { Dashboard } from '../src/modules/sipAdmin'

// EXI-SIP on the phone, 4 Dec (pm): Link Guardian, QR links, forwarding, unsafe files, phone privacy, Super Admin screens.
let n = 0
const ok = (s: string) => { n++; console.log('  ✓ ' + s) }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const risk = (u: string, listed?: { verdict: string }[]) => assessLink(u, listed)?.risk
const sig = (u: string) => assessLink(u)?.signals ?? []

// ── Link Guardian ───────────────────────────────────────────────────────────────────────────────────────
for (const u of ['https://www.sbi.co.in/web/personal', 'https://onlinesbi.sbi/login', 'https://docs.google.com/x', 'https://www.amazon.in/deal',
  'https://news.ycombinator.com', 'https://kodak.com', 'https://wa.me/919900000000', 'https://exiwave.org/help', 'https://paytm.com'])
  assert.strictEqual(risk(u), 'LOW', 'clean: ' + u)
assert.strictEqual(assessLink('https://www.sbi.co.in')?.reputation, 'OFFICIAL')
assert.strictEqual(assessLink('https://news.ycombinator.com')?.reputation, 'UNKNOWN')
assert.strictEqual(assessLink('https://example.com')?.recommendation, 'OPEN')
ok('real sites pass (banks, Google, Amazon, WhatsApp short links, kodak ≠ kotak)')

assert.deepStrictEqual(sig('https://paytrn.com/pay'), ['LOOKALIKE'])
assert.strictEqual(assessLink('https://paytrn.com')?.imitates, 'paytm.com')
assert.strictEqual(risk('https://g00gle.com'), 'HIGH')
assert.strictEqual(risk('https://amazom.in'), 'HIGH')
assert.strictEqual(risk('https://hdfcbanks.com'), 'HIGH', 'one letter off a 6+ letter brand')
assert.strictEqual(risk('https://kotek.com'), 'LOW', 'short brand names are not typo-matched (kotak)')
assert.ok(sig('http://sbi-kyc-update.in/x').includes('BRAND_MISUSE'))
assert.strictEqual(risk('http://sbi-kyc-update.in/x'), 'HIGH', 'a bank name in someone else’s address is HIGH on its own')
assert.strictEqual(risk('https://apple-pie-recipes.com'), 'MEDIUM', 'non-money brand alone: only MEDIUM')
assert.strictEqual(risk('https://apple-login-verify.xyz'), 'HIGH', '…but with bait words + risky ending: HIGH')
assert.deepStrictEqual(sig('https://login.sbi.co.in.secure-verify.top/a'), ['BRAND_MISUSE', 'BAIT_WORDS', 'RISKY_ENDING', 'MANY_SUBDOMAINS'])
ok('look-alikes and brand misuse')

assert.deepStrictEqual(sig('https://user@evil.com'), ['USERINFO']); assert.strictEqual(risk('https://user@evil.com'), 'HIGH')
assert.deepStrictEqual(sig('https://example.com/app.apk'), ['APP_DOWNLOAD']); assert.strictEqual(risk('https://example.com/files/Update.APK'), 'HIGH')
assert.deepStrictEqual(sig('https://bit.ly/3abc'), ['SHORTENER']); assert.strictEqual(risk('https://bit.ly/3abc'), 'MEDIUM')
assert.strictEqual(risk('https://shop.top'), 'MEDIUM')
assert.strictEqual(risk('https://xn--pytm-loa.com'), 'MEDIUM', 'punycode hyphens are not "many hyphens"')
assert.ok(sig('http://192.168.1.10/kyc').includes('IP_ADDRESS'))
// 11 Dec (phone security test): a bare IP over http is High, and its path's bait words count (it has no name to read);
// for a NAMED site, bait words in the path still don't count.
assert.strictEqual(risk('http://192.168.1.10/kyc'), 'HIGH')
assert.strictEqual(risk('https://shop.top/kyc'), 'MEDIUM', 'bait words in a named site\'s PATH do not count')
assert.strictEqual(risk('https://a.b.c.d.example.com'), 'MEDIUM')
assert.strictEqual(risk('https://a.b.c.example.com'), 'MEDIUM', 'three levels above the site: unusual')
assert.strictEqual(risk('https://a.b.example.com'), 'LOW', 'two levels: normal')
assert.strictEqual(risk('https://secure-login.com'), 'LOW', 'bait words alone on a normal address mean nothing')
assert.strictEqual(risk('https://xn--pytm-loa.top'), 'HIGH', 'two odd things (look-alike letters + throw-away ending) → HIGH')
assert.strictEqual(risk('https://free-gift-card-claim-now.com'), 'HIGH')
assert.strictEqual(risk('https://bit.ly.verify-wallet.top'), 'HIGH', 'two odd things together → HIGH')
assert.ok(sig('http://example.com').includes('NOT_HTTPS'))
assert.strictEqual(risk('http://example.com'), 'LOW', 'no https alone is only noted')
ok('hidden @, app downloads, short links, risky endings, IP, punycode, bait words')

assert.strictEqual(risk('https://example.com', [{ verdict: 'MALICIOUS' }]), 'CRITICAL')
assert.strictEqual(assessLink('https://example.com', [{ verdict: 'MALICIOUS' }])?.reputation, 'MALICIOUS')
assert.strictEqual(risk('https://example.com', [{ verdict: 'SUSPICIOUS' }]), 'HIGH')
assert.strictEqual(risk('https://example.com', [{ verdict: 'SAFE' }]), 'LOW')
assert.strictEqual(assessLink('www.example.com')?.url, 'https://www.example.com')
assert.strictEqual(assessLink('not a link'), null)
assert.strictEqual(assessLink('javascript:alert(1)'), null)
assert.strictEqual(assessLink('ftp://example.com'), null)
assert.strictEqual(guardAction(assessLink('https://example.com'), true), 'open')
assert.strictEqual(guardAction(assessLink('https://bit.ly/x'), true), 'warn')
assert.strictEqual(guardAction(assessLink('https://e.com', [{ verdict: 'MALICIOUS' }]), false), 'warn')
assert.strictEqual(guardAction(assessLink('https://e.com', [{ verdict: 'MALICIOUS' }]), true), 'block')
assert.strictEqual(guardAction(assessLink('https://paytrn.com'), true), 'warn', 'block only for listed-malicious, never for the phone’s own guess')
assert.strictEqual(guardAction(null, true), 'open')
ok('ExiWave’s list + the Super Admin’s block policy')

assert.strictEqual(registrableDomain('login.sbi.co.in.verify-kyc.top'), 'verify-kyc.top')
assert.strictEqual(registrableDomain('abc.co.in'), 'abc.co.in')
assert.strictEqual(registrableDomain('x.y.abc.co.uk'), 'abc.co.uk')
assert.strictEqual(registrableDomain('example.com'), 'example.com')
assert.strictEqual(unconfuse('paytrn'), 'paytm'); assert.strictEqual(unconfuse('g00g1e'), 'google')
assert.ok(closeTo('amazom', 'amazon')); assert.ok(!closeTo('amazing', 'amazon')); assert.ok(closeTo('abc', 'abc', 0)); assert.ok(!closeTo('abcd', 'ab'))
ok('domain helpers')

// ── unsafe received files ───────────────────────────────────────────────────────────────────────────────
assert.strictEqual(fileRisk('invoice.pdf'), null)
assert.strictEqual(fileRisk('notes.txt', 'text/plain'), null)
assert.strictEqual(fileRisk('video.mp4', 'video/mp4'), null)
assert.strictEqual(fileRisk(null), null)
assert.deepStrictEqual(fileRisk('WhatsApp Update.apk'), { kind: 'APP_FILE', ext: '.apk' })
assert.deepStrictEqual(fileRisk('setup.EXE'), { kind: 'APP_FILE', ext: '.exe' })
assert.deepStrictEqual(fileRisk('invoice.pdf.apk'), { kind: 'DISGUISED', ext: '.apk' })
assert.deepStrictEqual(fileRisk('photo.jpg', 'application/vnd.android.package-archive'), { kind: 'DISGUISED', ext: '.apk' })
assert.deepStrictEqual(fileRisk('app', 'application/vnd.android.package-archive'), { kind: 'APP_FILE', ext: '.apk' })
assert.strictEqual(fileRisk('report‮fdp.exe')?.kind, 'DISGUISED', 'right-to-left trick')
assert.deepStrictEqual(fileRisk('salary.xlsm'), { kind: 'MACROS', ext: '.xlsm' })
assert.ok(!/[‪-‮]/.test(read('src/features/security/fileRisk.ts')), 'no raw invisible characters in the source')
ok('unsafe files: app files, disguised names, macro documents')

// ── before forwarding ───────────────────────────────────────────────────────────────────────────────────
assert.deepStrictEqual(forwardConcerns({ circulation: [null, 'LOW'], links: [{ risk: 'LOW', domain: 'a.com' }], scamWording: false }), [])
assert.deepStrictEqual(forwardConcerns({ circulation: ['MEDIUM'], links: [], scamWording: false }), [{ kind: 'SPREAD' }])
assert.deepStrictEqual(forwardConcerns({ circulation: [], links: [{ risk: 'MEDIUM', domain: 'bit.ly' }, { risk: 'HIGH', domain: 'paytrn.com' }], scamWording: true }),
  [{ kind: 'LINK', host: 'paytrn.com' }, { kind: 'SCAM' }])
assert.deepStrictEqual(forwardConcerns({ circulation: ['CRITICAL', 'HIGH'], links: [{ risk: 'CRITICAL', domain: 'x.top' }, { risk: 'HIGH', domain: 'y.top' }], scamWording: true }),
  [{ kind: 'SPREAD' }, { kind: 'LINK', host: 'x.top' }, { kind: 'SCAM' }], 'one line per kind')
ok('"Check before you forward": spread, unsafe link, scam wording')

// ── Super Admin model ───────────────────────────────────────────────────────────────────────────────────
const dash: Dashboard = {
  since: '2026-11-27T00:00:00Z',
  totals: { detections: 40, highOrCritical: 9, openIncidents: 3, newIncidents: 2, openReports: 5, reportsInPeriod: 7, alertsSent: 4, forwards: 1200, riskyFingerprints: 2, blockedLinks: 6, signIns: 900 },
  byKind: [{ kind: 'SPAM', count: 10 }, { kind: 'SCAM', count: 4 }, { kind: 'PHISHING', count: 3 }, { kind: 'IMPERSONATION', count: 1 }, { kind: 'BULK_FORWARDING', count: 5 },
    { kind: 'SUSPICIOUS_URL', count: 2 }, { kind: 'LOGIN_ANOMALY', count: 6 }, { kind: 'ACCOUNT_TAKEOVER', count: 1 }],
  byRisk: [], byCountry: [], byDay: [{ day: '2026-12-01', count: 2 }, { day: '2026-12-02', count: 8 }, { day: '2026-12-03', count: 0 }],
  trust: { VERIFIED: 50, TRUSTED: 30, UNVERIFIED: 15, UNDER_REVIEW: 2, SUSPICIOUS: 2, RESTRICTED: 1 }, topFingerprints: [], mode: {},
}
const k = Object.fromEntries(kpis(dash).map((x) => [x.key, x.value]))
assert.deepStrictEqual(k, { users: 100, verified: 80, unverified: 15, suspicious: 5, spam: 10, fraud: 8, urls: 8, forwards: 1200, unusualForwarding: 7, logins: 7, incidents: 3, reports: 5 })
assert.deepStrictEqual(kpis(dash).map((x) => x.key), ['users', 'verified', 'unverified', 'suspicious', 'spam', 'fraud', 'urls', 'forwards', 'unusualForwarding', 'logins', 'incidents', 'reports'], 'the brief’s KPI order')
assert.strictEqual(kpis(dash).find((x) => x.key === 'incidents')?.tone, 'bad')
assert.strictEqual(kpis({ ...dash, totals: { ...dash.totals, openIncidents: 0 } }).find((x) => x.key === 'incidents')?.tone, 'good')
assert.strictEqual(kpis(dash).find((x) => x.key === 'spam')?.tone, 'warn')
assert.deepStrictEqual(dayBars(dash.byDay).map((b) => b.share), [0.25, 1, 0])
assert.deepStrictEqual(dayBars([{ day: 'd', count: 0 }]).map((b) => b.share), [0])
assert.ok(!reasonOk('too short')); assert.ok(reasonOk('Checking a user report from today')); assert.ok(!reasonOk('   \u0001\u0002      '))
assert.deepStrictEqual(settingEditor('forwarding', 'mode', 'ENFORCE'), { type: 'choice', options: ['OBSERVE', 'ENFORCE'] })
assert.deepStrictEqual(settingEditor('signup_countries', 'mode', 'ALL'), { type: 'choice', options: ['ALL', 'ALLOW', 'BLOCK'] })
assert.deepStrictEqual(settingEditor('notifications', 'alertAdminsAtLeast', 'HIGH'), { type: 'choice', options: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] })
assert.deepStrictEqual(settingEditor('x', 'n', 5), { type: 'number' })
assert.deepStrictEqual(settingEditor('x', 'b', true), { type: 'bool' })
assert.deepStrictEqual(settingEditor('x', 'countries', []), { type: 'countries' })
assert.deepStrictEqual(parseCountries('in, ae ,IN'), ['IN', 'AE']); assert.strictEqual(parseCountries('IND'), null); assert.deepStrictEqual(parseCountries(''), [])
assert.strictEqual(parseWhole('500'), 500); assert.strictEqual(parseWhole('1000001'), null); assert.strictEqual(parseWhole('-1'), null); assert.strictEqual(parseWhole('2.5'), null); assert.strictEqual(parseWhole(''), null)
assert.strictEqual(settingLabel('maxChatsPerForward'), 'Max chats per forward')
assert.deepStrictEqual(settingsToSave({ mode: 'ENFORCE', maxChatsPerForward: 5, highCirculation: 500 }, { maxChatsPerForward: 3 }),
  { mode: 'ENFORCE', maxChatsPerForward: 3, highCirculation: 500 }, 'complete settings, so other overrides are kept')
ok('admin: KPIs in the brief’s order, chart, reason rule, setting editors')

// ── wording: 4 languages, same placeholders, translated ─────────────────────────────────────────────────
const en = guardStrings.en as Record<string, string>
for (const l of ['te', 'ta', 'hi'] as const) {
  const tl = guardStrings[l] as Record<string, string>
  assert.deepStrictEqual(Object.keys(tl).sort(), Object.keys(en).sort(), `${l} keys`)
  for (const key of Object.keys(en)) {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',')
    assert.strictEqual(ph(tl[key]), ph(en[key]), `${l} ${key} placeholders`)
    assert.ok(tl[key].trim() && tl[key] !== en[key], `${l} ${key} translated`)
  }
}
assert.strictEqual(reasonText('en', { code: 'CIRCULATION_HIGH', text: 'Forwarded more than 500 times.' }), 'Forwarded more than 500 times.', 'English keeps the server’s numbers')
assert.strictEqual(reasonText('hi', { code: 'REPORTED_ONCE', text: 'x' }), guardStrings.hi['fr.REPORTED_ONCE'])
assert.strictEqual(reasonText('te', { code: 'SOMETHING_NEW', text: 'Server text' }), 'Server text', 'unknown codes fall back to the server text')
ok(`${Object.keys(en).length} strings in en/te/ta/hi`)

// ── wiring ──────────────────────────────────────────────────────────────────────────────────────────────
const notes = read('src/features/security/SipNotes.tsx')
assert.match(notes, /export async function openLinkChecked\(url: string\): Promise<void> \{\n {2}await guardAndOpen\(url\)/)
assert.match(notes, /const a = assessLink\(link, listed\.filter\(\(v\) => v\.link === link\)\)/)
assert.match(notes, /p\.unknownSenderWarning \? senderRisk\(userId\) : null/)
const guard = read('src/features/security/LinkGuard.tsx')
assert.match(guard, /if \(!\(opts\?\.qr \? policy\.qrCheck : policy\.urlCheck\)\) \{ await openPlain\(url\); return \}/)
assert.match(guard, /\{!blocked && \(/, 'no "Open anyway" when blocked')
assert.match(read('src/app/_layout.tsx'), /<LinkGuardHost \/>/)
const scan = read('src/app/exiscan/result.tsx')
assert.match(scan, /<QrLinkVerdict url=\{r\.link\.url\} \/>/)
assert.match(scan, /onPress=\{\(\) => void openQrLink\(r\.link\.url\)\}/)
const qr = read('src/features/security/qrGuard.tsx')
assert.match(qr, /const a = cachedPolicy\(\)\.qrCheck \? assessLink\(url\) : null/, 'QR switch; phone checks only (no list lookup)')
assert.ok(!qr.includes('sipClient') && !qr.includes('checkLinks'), 'QR path never asks the server')
assert.match(qr, /if \(!a \|\| a\.risk === 'LOW'\) \{ await openPlain\(url\); return \}\n {2}useGuard\.getState\(\)\.show\(\{ a, blocked: false, offline: false, qr: true \}\)/, 'anything odd → the warning first')
assert.match(qr, /if \(!a \|\| !cachedPolicy\(\)\.qrCheck\) return null/)
const chat = read('src/app/chat/[id].tsx')
const fwd = chat.slice(chat.indexOf('async function onForwardTargets'), chat.indexOf('// ---- WhatsApp parity'))
assert.ok(fwd.indexOf('confirmForward(') > 0 && fwd.indexOf('confirmForward(') < fwd.indexOf('forwardOne('), 'asked before anything is sent')
assert.match(fwd, /forwardRefusalText\(e\) \?\? errorMessage\(e, fx\('fxc\.forwardFailed'\)\)/)
assert.match(chat, /onReport=\{mine \? undefined : onReport\}/, 'no "report" on your own message')
assert.match(read('src/features/chat/forwardTrace.ts'), /if \(isForwardRefusal\(e\)\) throw new ForwardRefused\(e as ApiError\)/)
const viewer = read('src/features/files/openInViewer.ts')
const warnAt = viewer.indexOf('if (!(await confirmOpenFile(fileName, mime))) return')
assert.ok(warnAt > 0 && warnAt < viewer.indexOf('namedCopy(storedUri'), 'warned before the file is opened')
assert.match(read('src/features/security/fileGuard.ts'), /cachedPolicy\(\)\.unsafeFileWarning \? fileRisk\(fileName, mime\) : null/)
ok('links, QR, forwarding and files are checked at the right moment, under the Super Admin’s switches')

assert.match(read('src/features/privacy/privacyRows.tsx'), /route: '\/privacy\/visibility\?kind=phone'/)
assert.match(read('src/app/privacy/visibility.tsx'), /kind === 'phone' \? 'phoneVisibility'/)
assert.match(read('src/modules/parity.ts'), /phoneVisibility\?: Visibility/)
const settings = read('src/features/settings/SettingsSections.tsx')
assert.match(settings, /\{!!staff\.data && <><Sep \/><NavItem icon="speedometer-outline" label=\{g\('sc\.admin'\)\}/)
// 5 Dec: "More protection" removed; staff keep the admin link (only staff).
assert.match(read('src/app/settings/security-center.tsx'), /\{!!staff\.data && \(\s*<Card>\s*<Pressable onPress=\{\(\) => router\.push\('\/admin\/security' as never\)\}/)
for (const f of ['index', 'detections', 'incidents', 'incident', 'reports', 'trust', 'config', 'urls', 'audit'])
  assert.match(read(`src/app/admin/security/${f}.tsx`), /<StaffGate title=/, `${f} is staff-gated`)
assert.match(read('src/app/admin/security/audit.tsx'), /role === 'SUPER_ADMIN' \? <Log \/> : <NotSuper \/>/)
assert.match(read('src/app/admin/security/config.tsx'), /const editable = role === 'SUPER_ADMIN'/)
assert.match(read('src/app/admin/security/config.tsx'), /settingsToSave\(p\.settings, edits\)/)
assert.match(read('src/app/admin/security/reports.tsx'), /sipAdminApi\.evidence\(id, reason\)/)
assert.match(read('src/features/admin/AdminUi.tsx'), /disabled=\{!reasonOk\(reason\)\}/)
ok('phone-number privacy setting, staff-only screens and Super-Admin-only edits')

console.log(`sip-mobile-1204: ${n} checks passed`)
