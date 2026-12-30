import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

// 15 Dec: Google Drive linking — the sign-in redirect must not show "Unmatched Route", an unticked Drive
// permission is caught at link time, and Drive 403s say what to do.
const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

const intent = src('app/+native-intent.tsx')
const re = new RegExp(/\/\(\^\|\[\/:\]\)oauth2redirect.*?\/i/.exec(intent)![0].slice(1, -2), 'i')
for (const p of [
  'exiwave://oauth2redirect?state=x&code=4/0A&scope=email',
  'com.googleusercontent.apps.628849999544-abc:/oauth2redirect?code=1',
  '/oauth2redirect?code=1',
  'oauth2redirect'
]) assert.ok(re.test(p), `redirect matched: ${p}`)
for (const p of ['exiwave://exi?listen=1', '/chat/abc', '/settings/backup', 'exiwave://join/oauth2redirection-x']) assert.ok(!re.test(p), `not matched: ${p}`)
assert.match(intent, /return initial \? '\/settings\/backup' : null/)
assert.match(intent, /return redirectWakePath\(\{ path, initial \}\)/)

const drive = src('features/backup/googleDrive.ts')
assert.match(drive, /if \(!hasDriveScope\(tr\.scope \?\? result\.params\.scope\)\)/, 'scope checked after sign-in')
assert.match(drive, /throw new UserFacingError\(driveErrorMessage\(res\.status, body\)\)/, 'Drive errors explained')

// The pure helpers, re-evaluated from source.
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const hasDriveScope = (granted: string | undefined | null) => !granted || granted.split(/[\s,]+/).includes(SCOPE)
assert.equal(hasDriveScope('email https://www.googleapis.com/auth/userinfo.email openid'), false)
assert.equal(hasDriveScope(`email ${SCOPE} openid`), true)
assert.equal(hasDriveScope(undefined), true)
assert.ok(drive.includes("granted.split(/[\\s,]+/).includes(SCOPE)"))
const scopeRe = /insufficient(Permissions|_?scope)|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient authentication scopes/i
const apiRe = /accessNotConfigured|SERVICE_DISABLED|has not been used in project|is disabled/i
assert.ok(drive.includes(scopeRe.source) && drive.includes(apiRe.source))
assert.ok(scopeRe.test('{"error":{"code":403,"message":"Request had insufficient authentication scopes.","status":"PERMISSION_DENIED","details":[{"reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}'))
assert.ok(apiRe.test('{"error":{"code":403,"message":"Google Drive API has not been used in project 628849999544 before or it is disabled.","errors":[{"reason":"accessNotConfigured"}]}}'))

const strings = src('core/i18n/extra/backup1215.ts')
for (const k of ['bk15.driveScope', 'bk15.driveApiOff']) assert.equal(strings.split(`'${k}'`).length - 1, 4, `${k} in 4 languages`)
assert.match(drive, /scopes: \[SCOPE\],/, 'one permission only: no per-scope checkbox on Google\'s screen')
assert.ok(!drive.includes("'email']"), 'email scope no longer requested')
assert.match(drive, /about\?fields=user\(emailAddress\)/, 'account email read from Drive')
console.log('drive-link-1215: ok')
