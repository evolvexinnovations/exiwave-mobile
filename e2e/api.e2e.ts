/**
 * ExiWave end-to-end check against a running backend, driving the same endpoints, request bodies and
 * client-side logic (E2E crypto, missed-call rules, backup crypto, recovery-key parsing) the app uses.
 *
 *   EXIWAVE_E2E_API=http://localhost:8080/api/v1 npx tsx e2e/api.e2e.ts
 *
 * Needs the dev OTP code (exiwave.auth.otp.dev-code, default "123456"). Uses dummy numbers only.
 */
import '../test/setup'
import nacl from 'tweetnacl'
import { encodeBase64, decodeBase64, decodeUTF8, encodeUTF8 } from 'tweetnacl-util'
import { randomBytes } from 'node:crypto'
import * as E from '../src/core/crypto/e2ee'
import { isMissedCall } from '../src/features/calls/callHistory'
import { keyToRecoveryString, recoveryStringToKey } from '../src/features/backup/recoveryKey'
import { audienceFor } from '../src/features/status/audience'

nacl.setPRNG((out, n) => { out.set(randomBytes(n)) })

const API = (process.env.EXIWAVE_E2E_API || 'http://localhost:18080/api/v1').replace(/\/+$/, '')
const OTP = process.env.EXIWAVE_E2E_OTP || '123456'
const RUN = Date.now().toString().slice(-6)

type Res = { status: number; body: any; raw: Response }
type User = { name: string; phone: string; token: string; userId: string; deviceId: string; refresh: string; id: E.IdentityKeys; spk: E.SignedPrekey; otks: E.OneTimePrekey[] }

const results: { area: string; name: string; ok: boolean; detail?: string }[] = []
let area = 'setup'
function check(name: string, ok: boolean, detail?: unknown) {
  results.push({ area, name, ok, detail: ok ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail)?.slice(0, 400) })
  console.log(`${ok ? '  ✓' : '  ✗'} [${area}] ${name}${ok ? '' : '  → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)?.slice(0, 300))}`)
}
async function step(name: string, fn: () => Promise<void>) {
  area = name
  console.log(`\n▶ ${name}`)
  try { await fn() } catch (e) { check('no unexpected error', false, e instanceof Error ? e.stack?.split('\n').slice(0, 3).join(' | ') : String(e)) }
}

async function call(method: string, path: string, u?: User | null, body?: unknown, raw?: { bytes: Uint8Array; type?: string }): Promise<Res> {
  const headers: Record<string, string> = { 'X-Client': 'e2e' }
  if (u) headers.Authorization = `Bearer ${u.token}`
  let payload: BodyInit | undefined
  if (raw) { headers['Content-Type'] = raw.type ?? 'application/octet-stream'; payload = Buffer.from(raw.bytes) }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  const r = await fetch(API + path, { method, headers, body: payload })
  const ct = r.headers.get('content-type') ?? ''
  const b = ct.includes('json') ? await r.json().catch(() => null) : new Uint8Array(await r.arrayBuffer())
  return { status: r.status, body: b, raw: r }
}
/** Exactly what the app's unwrap() does — including "{success,message} with no data = null". */
function unwrap(b: any) {
  if (b && typeof b === 'object' && !(b instanceof Uint8Array)) {
    if ('data' in b) return b.data
    if ('success' in b && 'message' in b) return null
  }
  return b
}
const data = (r: Res) => unwrap(r.body)

async function signUp(name: string, n: number): Promise<User> {
  const phone = `+9190${RUN}${String(n).padStart(2, '0')}`.slice(0, 13)
  await call('POST', '/auth/otp/request', null, { phoneNumber: phone })
  const v = await call('POST', '/auth/otp/verify', null, { phoneNumber: phone, code: OTP, device: { name: `E2E ${name}`, platform: 'ANDROID', appVersion: '1.0.0' } })
  if (v.status !== 200) throw new Error(`sign-up ${name} failed ${v.status} ${JSON.stringify(v.body)}`)
  const d = data(v)
  const id = E.generateIdentity(); const spk = E.generateSignedPrekey(id); const otks = E.generateOneTimePrekeys(5)
  const u: User = { name, phone, token: d.token, userId: d.userId, deviceId: d.deviceId, refresh: d.refreshToken, id, spk, otks }
  await call('PATCH', '/users/me', u, { displayName: `E2E ${name} ${RUN}` })
  const pk = await call('PUT', '/devices/me/keys', u, { identityKey: E.serializeIdentityKey(id), signedPrekey: E.serializeSignedPrekey(spk), oneTimePrekeys: otks.map(E.serializeOneTimePrekey) })
  if (pk.status !== 200) throw new Error(`publish keys ${name}: ${pk.status} ${JSON.stringify(pk.body)}`)
  return u
}
const receiver = (u: User): E.ReceiverKeys => ({ ikBoxSecret: u.id.box.secretKey, spkSecret: u.spk.keyPair.secretKey, otkSecretById: (id) => u.otks.find((o) => o.id === id)?.keyPair.secretKey ?? null })
async function sealForUsers(from: User, userIds: string[], text: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const uid of userIds) {
    const k = data(await call('GET', `/messages/keys/${uid}`, from))
    for (const d of k?.devices ?? []) if (d.identityKey && d.signedPrekey) out[d.deviceId] = E.sealFor(from.id, E.parseBundle(d), text)
  }
  return out
}
const b64 = (s: string) => encodeBase64(decodeUTF8(s))
const MARKER = b64('e2ee')
const uuid = () => crypto.randomUUID()

async function main() {
  console.log(`ExiWave E2E against ${API} (run ${RUN})`)
  let A!: User, Bu!: User, C!: User

  await step('auth & profile', async () => {
    A = await signUp('A', 1); Bu = await signUp('B', 2); C = await signUp('C', 3)
    check('three users signed up with OTP and published E2E keys', true)
    const me = data(await call('GET', '/users/me', A))
    check('profile name saved', me?.displayName === `E2E A ${RUN}`, me)
    const r = await call('POST', '/auth/refresh', null)
    check('refresh without a token is refused', r.status >= 400, r.status)
    const rf = await fetch(API + '/auth/refresh', { method: 'POST', headers: { 'X-Refresh-Token': A.refresh } })
    const rb = unwrap(await rf.json().catch(() => null))
    check('refresh token rotates', rf.status === 200 && !!rb?.token, rf.status)
    if (rb?.token) { A.token = rb.token; A.refresh = rb.refreshToken }
    const s = data(await call('GET', '/auth/sessions', A))
    check('sessions list', Array.isArray(s?.sessions) && s.sessions.length >= 1, s)
  })

  await step('contacts', async () => {
    for (const [x, y] of [[A, Bu], [Bu, A], [A, C], [C, A], [Bu, C], [C, Bu]] as const) {
      const r = await call('POST', '/contacts', x, { userId: y.userId })
      check(`${x.name} adds ${y.name}`, r.status === 200, r.body)
    }
    const list = data(await call('GET', '/contacts?page=0&size=50', A))
    check('A sees 2 contacts', list?.items?.length === 2, list)
    const prof = data(await call('GET', `/contacts/profile/${Bu.userId}`, A))
    check('public profile of B', prof?.displayName?.startsWith('E2E B'), prof)
  })

  await step('direct messages (end-to-end encrypted)', async () => {
    const text = JSON.stringify({ text: `hello B ${RUN} 🔒` })
    const dc = await sealForUsers(A, [Bu.userId, A.userId], text)
    check('ciphertext sealed for B\'s device', Object.keys(dc).includes(Bu.deviceId), Object.keys(dc))
    const s = await call('POST', '/messages/direct', A, { recipientUserId: Bu.userId, clientMessageId: uuid(), contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc })
    check('send direct', s.status === 200, s.body)
    const sync = data(await call('GET', '/messages/sync?limit=100', Bu))
    const env = sync?.envelopes?.find((e: any) => e.senderId === A.userId && e.conversationType === 'DIRECT')
    check('B receives the envelope', !!env, sync)
    if (env) {
      const mine = env.ciphertext
      const opened = E.openFrom(receiver(Bu), mine)
      check('B decrypts it (server only relays ciphertext)', opened === text, { opened, ct: String(mine).slice(0, 40) })
      check('server never sees plaintext', !JSON.stringify(sync).includes(`hello B ${RUN}`))
      const ack = await call('POST', '/messages/ack', Bu, { acks: [{ envelopeId: env.envelopeId, state: 'READ' }] })
      check('B acks READ', ack.status === 200, ack.body)
    }
    const dup = await call('POST', '/messages/direct', A, { recipientUserId: Bu.userId, clientMessageId: 'same-' + RUN, contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc })
    const dup2 = await call('POST', '/messages/direct', A, { recipientUserId: Bu.userId, clientMessageId: 'same-' + RUN, contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc })
    check('resend with the same clientMessageId is deduplicated', data(dup)?.envelopeId === data(dup2)?.envelopeId && data(dup2)?.duplicate === true, [data(dup), data(dup2)])
    // Ack semantics the app relies on (fixed): it acks PERSISTED once a message is saved on the phone.
    // DELIVERED alone keeps an envelope pending on the server, so the app must never stop there.
    const dc3 = await sealForUsers(A, [Bu.userId], JSON.stringify({ text: 'ack probe' }))
    const s3 = data(await call('POST', '/messages/direct', A, { recipientUserId: Bu.userId, clientMessageId: uuid(), contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc3 }))
    const first = data(await call('GET', '/messages/sync?limit=100', Bu))
    const e3 = first?.envelopes?.find((e: any) => e.envelopeId === s3?.envelopeId)
    const pAck = await call('POST', '/messages/ack', Bu, { acks: [{ envelopeId: e3.envelopeId, state: 'PERSISTED' }] })
    check('app acks PERSISTED after saving', pAck.status === 200, pAck.body)
    const after = data(await call('GET', '/messages/sync?limit=100', Bu))
    check('after PERSISTED the message is not re-sent on the next sync', !after?.envelopes?.some((e: any) => e.envelopeId === s3?.envelopeId))
    const rLater = await call('POST', '/messages/ack', Bu, { acks: [{ envelopeId: e3.envelopeId, state: 'READ' }] })
    check('READ still accepted after PERSISTED (opening the chat later)', rLater.status === 200, rLater.body)
    // Receipts are fanned out right after the ack commits: give them a moment.
    let senderSync: any = null
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 300))
      senderSync = data(await call('GET', '/messages/sync?limit=100', A))
      const n = (senderSync?.envelopes ?? []).filter((e: any) => e.contentType === 'receipt').length
      if (n >= 2) break
    }
    const rc = (senderSync?.envelopes ?? []).filter((e: any) => e.contentType === 'receipt').map((e: any) => { try { return JSON.parse(Buffer.from(e.ciphertext, 'base64').toString('utf8')) } catch { return null } }).filter((r: any) => r?.envelopeId === s3?.envelopeId)
    check('sender gets delivered + read receipts', rc.some((r: any) => r.state === 'PERSISTED' || r.state === 'DELIVERED') && rc.some((r: any) => r.state === 'READ'), rc)
    await call('POST', '/messages/ack', A, { acks: (senderSync?.envelopes ?? []).map((e: any) => ({ envelopeId: e.envelopeId, state: 'PERSISTED' })) })
    // More than one page pending: acking each page before fetching the next drains the queue.
    const N = 130
    // One sealed payload reused (each seal fetches keys; the server rate-limits key fetches).
    const dcN = await sealForUsers(A, [Bu.userId], JSON.stringify({ text: 'bulk' }))
    for (let i = 0; i < N; i++) {
      await call('POST', '/messages/direct', A, { recipientUserId: Bu.userId, clientMessageId: uuid(), contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dcN })
    }
    let got = 0; let pages = 0; let more = true
    while (more && pages < 10) {
      const pg = data(await call('GET', '/messages/sync?limit=100', Bu))
      pages++
      const envs = pg?.envelopes ?? []
      got += envs.filter((e: any) => e.contentType === 'text').length
      if (envs.length) await call('POST', '/messages/ack', Bu, { acks: envs.map((e: any) => ({ envelopeId: e.envelopeId, state: 'PERSISTED' })) })
      more = !!pg?.hasMore && envs.length > 0
    }
    check(`${N} pending messages drain in 2 pages when each page is acked`, got >= N && pages <= 3, { got, pages })
    const empty = data(await call('GET', '/messages/sync?limit=100', Bu))
    check('queue empty afterwards', (empty?.envelopes ?? []).length === 0, (empty?.envelopes ?? []).length)
    const pres = await call('GET', `/presence/${Bu.userId}`, A)
    check('presence readable for a contact', pres.status === 200, pres.body)
  })

  let groupId = ''
  await step('groups', async () => {
    const g = await call('POST', '/groups', A, { name: `E2E Group ${RUN}`, inviteUserIds: [Bu.userId, C.userId] })
    check('create group with members', g.status === 200 && !!data(g)?.id, g.body)
    groupId = data(g)?.id
    const mine = data(await call('GET', '/groups?page=0&size=100', A))
    check('new group is listed right away for the creator', mine?.items?.some((x: any) => x.id === groupId), mine)
    const bList = data(await call('GET', '/groups?page=0&size=100', Bu))
    const bIn = bList?.items?.some((x: any) => x.id === groupId)
    if (!bIn) {
      // Invite flow (privacy may require acceptance)
      const inv = await call('GET', '/groups/invites', Bu)
      check('B was added or invited', inv.status === 200, inv.body)
    } else check('B is a member immediately', true)
    const cur = await call('GET', `/groups/${groupId}/call`, A)
    check('no group call on a new group (API)', cur.status === 200 && data(cur) == null, cur.body)
    check('…and the app reads it as "no call" (unwrap → null)', unwrap(cur.body) === null)
    const members = data(await call('GET', `/groups/${groupId}/members`, A))
    check('group members listed', Array.isArray(members) ? members.length >= 1 : (members?.items?.length ?? 0) >= 1, members)
    const settings = await call('GET', `/groups/${groupId}/settings`, A)
    check('group settings readable', settings.status === 200, settings.body)
    const ids = (Array.isArray(members) ? members : members?.items ?? []).map((m: any) => m.userId)
    const text = JSON.stringify({ text: `group hi ${RUN}` })
    const dc = await sealForUsers(A, ids, text)
    const s = await call('POST', '/messages/group', A, { groupId, clientMessageId: uuid(), contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc })
    check('send group message', s.status === 200, s.body)
    if (bIn) {
      const sync = data(await call('GET', '/messages/sync?limit=100', Bu))
      const env = sync?.envelopes?.find((e: any) => e.groupId === groupId && e.contentType === 'text')
      check('member B receives and decrypts the group message', !!env && E.openFrom(receiver(Bu), env.ciphertext) === text, env)
    }
    const rename = await call('PATCH', `/groups/${groupId}`, A, { name: `E2E Group ${RUN} ✓` })
    check('admin renames group', rename.status === 200, rename.body)
    const notAdmin = await call('PATCH', `/groups/${groupId}`, C, { name: 'hijack' })
    check('a non-admin can\'t rename', notAdmin.status === 403 || notAdmin.status === 404, notAdmin.status)
  })

  await step('calls & missed calls', async () => {
    const c1 = data(await call('POST', '/calls', A, { calleeId: Bu.userId, media: 'AUDIO' }))
    check('A calls B', !!c1?.id, c1)
    const cur = data(await call('GET', '/calls/current', Bu))
    check('B sees the ringing call', cur?.id === c1?.id, cur)
    await call('POST', `/calls/${c1.id}/ringing`, Bu)
    const dec = await call('POST', `/calls/${c1.id}/decline`, Bu)
    check('B declines', dec.status === 200, dec.body)
    const c2 = data(await call('POST', '/calls', A, { calleeId: Bu.userId, media: 'VIDEO' }))
    const cancel = await call('POST', `/calls/${c2.id}/end`, A)
    check('A cancels a ringing video call', cancel.status === 200 && data(cancel)?.endReason === 'CANCELLED', cancel.body)
    const c3 = data(await call('POST', '/calls', A, { calleeId: Bu.userId, media: 'AUDIO' }))
    await call('POST', `/calls/${c3.id}/accept`, Bu)
    await call('POST', `/calls/${c3.id}/connected`, Bu)
    const lk = await call('GET', `/calls/${c3.id}/livekit`, Bu)
    check('in-call media token issued', lk.status === 200 && !!data(lk)?.token, lk.status)
    const end = await call('POST', `/calls/${c3.id}/end`, Bu)
    check('answered call ends COMPLETED', data(end)?.endReason === 'COMPLETED', end.body)
    const hist = data(await call('GET', '/calls/history?page=0&size=50', Bu))
    const items = hist?.items ?? []
    const missed = items.filter((c: any) => isMissedCall(c))
    check('B\'s history has both unanswered calls as missed', missed.length === 2, items.map((c: any) => [c.endReason, c.outgoing, c.media]))
    check('the answered call is not missed', !items.some((c: any) => c.id === c3.id && isMissedCall(c)))
    check('missed video call keeps its media type (for "Missed video call")', missed.some((c: any) => c.media === 'VIDEO'))
    const aHist = data(await call('GET', '/calls/history?page=0&size=50', A))
    check('caller never sees its own calls as missed', !(aHist?.items ?? []).some((c: any) => isMissedCall(c)), aHist?.items)
    const ice = await call('GET', '/calls/ice-servers', A)
    check('ICE config', ice.status === 200, ice.status)
  })

  await step('status, privacy & viewers', async () => {
    const enc = (t: string) => b64(JSON.stringify({ kind: 'text', text: t, bg: '#4F6BFF', sentAt: new Date().toISOString() }))
    const only = audienceFor({ mode: 'SELECTED', except: [], only: [Bu.userId] })
    const s1 = data(await call('POST', '/status', A, { contentType: 'text', ciphertext: enc('only B'), ...only }))
    check('A posts a status for B only', !!s1?.id, s1)
    const bFeed = data(await call('GET', '/status/feed?limit=100', Bu))
    const cFeed = data(await call('GET', '/status/feed?limit=100', C))
    check('B sees it', bFeed?.some((x: any) => x.id === s1.id), bFeed)
    check('C does not', !cFeed?.some((x: any) => x.id === s1.id), cFeed)
    const cView = await call('GET', `/status/${s1.id}`, C)
    check('C can\'t open it directly either', cView.status === 404, cView.status)
    const except = audienceFor({ mode: 'CONTACTS_EXCEPT', except: [C.userId], only: [] })
    const s2 = data(await call('POST', '/status', A, { contentType: 'text', ciphertext: enc('not C'), ...except }))
    check('"My contacts except C" hides from C', !data(await call('GET', '/status/feed?limit=100', C))?.some((x: any) => x.id === s2.id))
    const v = await call('GET', `/status/${s1.id}`, Bu)
    check('B views the status', v.status === 200, v.status)
    const mine = data(await call('GET', '/status/mine', A))
    const own = mine?.find((x: any) => x.id === s1.id)
    check('A sees who viewed: B', own?.viewers?.includes(Bu.userId) && own?.viewCount === 1, own)
    const noAud = await call('POST', '/status', A, { contentType: 'text', ciphertext: enc('nobody'), audience: 'SELECTED', audienceUserIds: [] })
    check('"Only share with" nobody is refused or shows to nobody', noAud.status === 400 || !data(await call('GET', '/status/feed?limit=100', Bu))?.some((x: any) => x.id === data(noAud)?.id), noAud.status)
    const del = await call('DELETE', `/status/${s2.id}`, A)
    check('delete status', del.status === 200, del.status)
  })

  await step('communities & verification rules', async () => {
    const c = await call('POST', '/circles', A, { name: `E2E Jobs ${RUN}`, kind: 'INTEREST', sector: 'JOBS' })
    const circle = data(c)
    check('create community with a sector', c.status === 200 && circle?.sector === 'JOBS', c.body)
    if (!circle?.id) return
    const again = data(await call('GET', `/circles/${circle.id}`, A))
    check('sector is kept (no "select sector" prompt)', again?.sector === 'JOBS', again)
    check('a new community has no tick', again?.verification?.active === false, again?.verification)
    const inv = await call('POST', `/circles/${circle.id}/invites`, A, { userIds: [Bu.userId] })
    check('invite B', inv.status === 200, inv.body)
    const v = data(await call('GET', `/circles/${circle.id}/verification`, A))
    check('owner can request verification', v?.canManage === true && v?.canRequest === true, v)
    const bv = data(await call('GET', `/circles/${circle.id}/verification`, Bu))
    check('member can\'t manage verification', bv?.canManage === false, bv)
    const gmail = await call('POST', `/circles/${circle.id}/verification/email`, A, { email: `hr${RUN}@gmail.com`, orgName: 'Acme' })
    check('Gmail is refused as a work email', gmail.status === 400 && /official work email/i.test(JSON.stringify(gmail.body)), gmail.body)
    const work = await call('POST', `/circles/${circle.id}/verification/email`, A, { email: `hr${RUN}@acme-e2e-example.com`, orgName: 'Acme' })
    check('official email: a code is sent', work.status === 200 && /\*\*\*@acme-e2e-example\.com$/.test(data(work)?.sentTo ?? ''), work.body)
    const wrong = await call('POST', `/circles/${circle.id}/verification/email/confirm`, A, { code: '000000' })
    check('a wrong code is refused', wrong.status === 400, wrong.status)
    const req = data(await call('POST', `/circles/${circle.id}/verification/requests`, A, {
      requestedLevel: 'ORGANIZATION_IDENTITY', orgName: 'Acme', orgType: 'Company', relationship: 'HR lead', contactEmail: `hr${RUN}@acme-e2e-example.com`, declaration: true }))
    check('start a request', !!req?.id, req)
    const pdf = new TextEncoder().encode('%PDF-1.4\n% e2e\n%%EOF')
    const up = await call('PUT', `/verification/requests/${req.id}/evidence?fileName=registration&type=application/pdf`, A, undefined, { bytes: pdf })
    check('upload a document', up.status === 200, up.body)
    const fake = await call('PUT', `/verification/requests/${req.id}/evidence?fileName=x&type=application/pdf`, A, undefined, { bytes: new TextEncoder().encode('not a pdf') })
    check('a fake PDF is rejected', fake.status === 415, fake.status)
    const sub = await call('POST', `/verification/requests/${req.id}/submit`, A)
    check('submitting without a proven work email is refused', sub.status === 400 && /work email/i.test(JSON.stringify(sub.body)), sub.body)
    const self = await call('POST', `/admin/verification/requests/${req.id}/approve`, A, { level: 'ORGANIZATION_IDENTITY', reason: 'me' })
    check('the owner can\'t approve themselves', self.status === 403, self.status)
    const search = data(await call('GET', '/circles/search?sector=JOBS&verified=unverified', A))
    check('search by sector + unverified finds it', search?.items?.some((x: any) => x.id === circle.id), search)
  })

  await step('device linking (web)', async () => {
    const st = data(await call('POST', '/link/start', null, {}))
    check('web asks for a link code', !!st?.linkId && !!st?.claimToken, st)
    const [, linkId, nonce] = String(st.qrPayload).split(':')
    const ap = await call('POST', '/link/approve', A, { linkId, nonce })
    check('phone approves the QR', ap.status === 200, ap.body)
    const cl = data(await call('POST', '/link/claim', null, { linkId: st.linkId, claimToken: st.claimToken }))
    check('web collects its session', cl?.status === 'APPROVED' && !!cl?.session?.token, cl)
    const devs = data(await call('GET', '/devices', A))
    check('Linked devices shows the web device', devs?.some((d: any) => d.platform === 'WEB' && !d.current), devs?.map((d: any) => [d.platform, d.current]))
    if (cl?.session?.token) {
      // The web device publishes its own keys, then B messages A: both A's phone and web must be able to read it.
      const web: User = { ...A, token: cl.session.token, deviceId: cl.session.deviceId, id: E.generateIdentity(), otks: E.generateOneTimePrekeys(3) } as User
      web.spk = E.generateSignedPrekey(web.id)
      const pk = await call('PUT', '/devices/me/keys', web, { identityKey: E.serializeIdentityKey(web.id), signedPrekey: E.serializeSignedPrekey(web.spk), oneTimePrekeys: web.otks.map(E.serializeOneTimePrekey) })
      check('web device publishes its keys', pk.status === 200, pk.body)
      const text = JSON.stringify({ text: `to both of A's devices ${RUN}` })
      const dc = await sealForUsers(Bu, [A.userId], text)
      check('B encrypts to both of A\'s devices', Object.keys(dc).includes(A.deviceId) && Object.keys(dc).includes(web.deviceId), Object.keys(dc))
      await call('POST', '/messages/direct', Bu, { recipientUserId: A.userId, clientMessageId: uuid(), contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc })
      const ws = data(await call('GET', '/messages/sync?limit=100', web))
      const we = ws?.envelopes?.find((e: any) => e.senderId === Bu.userId)
      check('the web device receives and decrypts it', !!we && E.openFrom(receiver(web), we.ciphertext) === text, ws)
      const own = data(await call('GET', `/messages/keys/${A.userId}`, A))
      check('A\'s phone can see its web device keys (to copy sent messages to it)', own?.devices?.some((d: any) => d.deviceId === web.deviceId), own?.devices?.map((d: any) => d.deviceId))
      check('…but never its own (calling) device', !own?.devices?.some((d: any) => d.deviceId === A.deviceId))
      const mineText = JSON.stringify({ text: `sent from phone ${RUN}` })
      const dc2 = await sealForUsers(A, [Bu.userId, A.userId], mineText)
      await call('POST', '/messages/direct', A, { recipientUserId: Bu.userId, clientMessageId: uuid(), contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc2 })
      const ws2 = data(await call('GET', '/messages/sync?limit=100', web))
      const copy = ws2?.envelopes?.find((e: any) => e.senderId === A.userId)
      check('a message sent from the phone also shows on the linked web device', !!copy && E.openFrom(receiver(web), copy.ciphertext) === mineText, ws2?.envelopes?.length)
    }
  })

  await step('chat backup & recovery key', async () => {
    // Same format the app writes: MAGIC ‖ header JSON ‖ \n ‖ secretbox(payload)
    const key = nacl.randomBytes(32)
    const recovery = keyToRecoveryString(key)
    const nonce = nacl.randomBytes(24)
    const payload = decodeUTF8(JSON.stringify({ v: 1, createdAt: new Date().toISOString(), userId: A.userId, messages: [{ id: 'm1', body: { text: 'backed up' } }], media: [] }))
    const sealed = new Uint8Array([...nonce, ...nacl.secretbox(payload, nonce, key)])
    const header = { v: 1, createdAt: new Date().toISOString(), salt: 'x', iterations: 1, wrappedKey: 'x', messageCount: 1, mediaCount: 0 }
    const bytes = new Uint8Array([...decodeUTF8('EXIWB1\n'), ...decodeUTF8(JSON.stringify(header) + '\n'), ...sealed])
    const info0 = data(await call('GET', '/backups/me/info', A))
    check('no backup yet', info0?.exists === false, info0)
    const put = await call('PUT', '/backups/me', A, undefined, { bytes })
    check('upload encrypted backup', put.status === 200, put.body)
    const info1 = data(await call('GET', '/backups/me/info', A))
    check('backup info shows it', info1?.exists === true && info1.sizeBytes === bytes.length, info1)
    const dl = await call('GET', '/backups/me', A)
    const got = dl.body as Uint8Array
    check('download is byte-identical', got instanceof Uint8Array && got.length === bytes.length && got.every((b, i) => b === bytes[i]), got?.length)
    const shared = `ExiWave backup recovery key:\n${recovery}`
    const k2 = recoveryStringToKey(shared.replace(/ /g, '  ').replace(/(.{7})/g, '$1 '))
    const body = got.slice(got.indexOf(10, 7) + 1)
    const opened = k2 ? nacl.secretbox.open(body.slice(24), body.slice(0, 24), k2) : null
    check('the shared recovery key (odd spacing) unlocks the downloaded backup', !!opened && encodeUTF8(opened!).includes('backed up'))
    const other = data(await call('GET', '/backups/me/info', Bu))
    check('another user can\'t see it', other?.exists === false, other)
    const del = await call('DELETE', '/backups/me', A)
    check('delete backup', del.status === 200, del.status)
  })

  await step('wave (nearby file)', async () => {
    const s = await call('POST', '/wave', A, { fileName: 'photo.jpg', size: 12345 })
    check('sender gets a 6-digit code', s.status === 200 && /^\d{6}$/.test(data(s)?.code ?? ''), s.body)
    if (s.status !== 200) return
    const j = await call('POST', '/wave/join', Bu, { code: data(s).code })
    check('receiver joins with the code', j.status === 200 && data(j)?.fileName === 'photo.jpg', j.body)
    const bad = await call('POST', '/wave/join', C, { code: '000000' })
    check('a wrong code is refused', bad.status >= 400, bad.status)
    const end = await call('DELETE', `/wave/${data(s).code}`, A)
    check('sender ends it', end.status === 200, end.status)
  })

  await step('Exi assistant (no AI provider: built-in rules)', async () => {
    for (const [q, act] of [['play songs in YouTube', 'youtube.handoff'], ['can you play songs in spotify', 'spotify.handoff'], ['remind me at 6 pm to call the plumber', 'reminder.create'], ['add milk to my shopping list', 'shopping.add']] as const) {
      const r = data(await call('POST', '/assistant/ask', A, { text: q, timezone: 'Asia/Kolkata', language: 'en', history: [] }))
      check(`"${q}" → ${act}`, r?.action === act && r?.status !== 'FAILED', r && { action: r.action, status: r.status, message: r.message })
    }
    const caps = await call('GET', '/assistant/capabilities', A)
    check('capabilities', caps.status === 200, caps.status)
  })

  await step('lists & reminders', async () => {
    const l = data(await call('POST', '/lists', A, { name: `Groceries ${RUN}` }))
    check('create list', !!l?.id, l)
    const it = await call('POST', `/lists/${l.id}/items`, A, { text: 'Rice', quantity: '5 kg' })
    check('add item', it.status === 200, it.body)
    const rem = await call('POST', '/reminders', A, { label: 'Call Ravi', dueAt: new Date(Date.now() + 3600_000).toISOString(), timezone: 'Asia/Kolkata', kind: 'ALARM', recurrence: 'NONE' })
    check('create alarm', rem.status === 200, rem.body)
  })

  await step('attachments (video/photo relay)', async () => {
    const bytes = new Uint8Array(300_000).map((_, i) => (i * 7) & 0xff)  // stands in for an encrypted video
    const t = data(await call('POST', '/transfers', A, { recipientUserId: Bu.userId, fileName: 'clip.mp4', contentType: 'video/mp4', size: bytes.length }))
    check('create a video transfer', !!t?.id, t)
    if (!t?.id) return
    const up = await call('PUT', `/transfers/${t.id}/content`, A, undefined, { bytes })
    check('upload the bytes', up.status === 200, up.body)
    const dl = await call('GET', `/transfers/${t.id}/content`, Bu)
    const got = dl.body as Uint8Array
    check('recipient downloads the same bytes', got instanceof Uint8Array && got.length === bytes.length && got[1234] === bytes[1234], dl.status)
    const done = await call('POST', `/transfers/${t.id}/complete`, Bu)
    check('recipient marks it done (relay copy deleted)', done.status === 200, done.body)
    const nope = await call('GET', `/transfers/${t.id}/content`, C)
    check('someone else can\'t download it', nope.status === 403 || nope.status === 404, nope.status)
    const big = await call('POST', '/transfers', A, { recipientUserId: Bu.userId, fileName: 'big.mp4', contentType: 'video/mp4', size: 26 * 1024 * 1024 })
    check('files over 25 MB are refused up front', big.status >= 400, big.status)
    const apk = await call('POST', '/transfers', A, { recipientUserId: Bu.userId, fileName: 'x.apk', contentType: 'application/vnd.android.package-archive', size: 100 })
    check('APKs are refused', apk.status >= 400, apk.status)
  })

  await step('games', async () => {
    const ch = await call('POST', '/games/challenges', A, { opponentId: Bu.userId, game: 'TICTACTOE', bestOf: 1 })
    check('challenge a contact', ch.status === 200, ch.body)
    if (ch.status !== 200) return
    const acc = await call('POST', `/games/challenges/${data(ch).id}/accept`, Bu)
    check('opponent accepts', acc.status === 200, acc.body)
  })

  await step('group call', async () => {
    const g = await call('POST', `/groups/${groupId}/call`, A, { media: 'AUDIO' })
    check('start a group call', g.status === 200 && !!data(g)?.livekit?.token, g.body)
    const cur = data(await call('GET', `/groups/${groupId}/call`, Bu))
    check('members now see "call in progress"', cur?.state === 'ACTIVE', cur)
    if (data(g)?.call?.id) {
      const j = await call('POST', `/group-calls/${data(g).call.id}/join`, Bu)
      check('member joins', j.status === 200, j.status)
      await call('POST', `/group-calls/${data(g).call.id}/end`, A)
      const after = await call('GET', `/groups/${groupId}/call`, Bu)
      check('after it ends, no call is shown', unwrap(after.body) == null || unwrap(after.body)?.state === 'ENDED', after.body)
    }
  })

  await step('privacy & blocking', async () => {
    const blk = await call('PUT', `/contacts/blocks/${C.userId}`, Bu)
    check('B blocks C', blk.status === 200, blk.status)
    const dc = await sealForUsers(C, [Bu.userId], JSON.stringify({ text: 'hi' }))
    const s = await call('POST', '/messages/direct', C, { recipientUserId: Bu.userId, clientMessageId: uuid(), contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc })
    const synced = data(await call('GET', '/messages/sync?limit=100', Bu))
    check('blocked sender\'s message never reaches B', s.status >= 400 || !synced?.envelopes?.some((e: any) => e.senderId === C.userId && e.sentAt > new Date(Date.now() - 60_000).toISOString()), s.status)
    const call1 = await call('POST', '/calls', C, { calleeId: Bu.userId, media: 'AUDIO' })
    check('blocked user can\'t call', call1.status >= 400 || data(call1)?.state === 'ENDED', call1.body)
    await call('DELETE', `/contacts/blocks/${C.userId}`, Bu)
  })

  await step('WhatsApp parity: pins, mentions, links, forwards & view once travel encrypted', async () => {
    const drain = async (u: User) => { const d = data(await call('GET', '/messages/sync?limit=200', u)); const ids = (d?.envelopes ?? []).map((e: any) => ({ envelopeId: e.envelopeId, state: 'PERSISTED' })); if (ids.length) await call('POST', '/messages/ack', u, { acks: ids }); return d?.envelopes ?? [] }
    await drain(Bu)
    const cid = uuid()
    const body = { text: `See https://exiwave.org *now* @E2E B`, sentAt: new Date().toISOString(), to: Bu.userId, mentions: [Bu.userId], mentionLabels: ['E2E B'], link: { url: 'https://exiwave.org', title: 'ExiWave', site: 'exiwave.org' }, forwarded: true, forwardScore: 5 }
    await call('POST', '/messages/direct', A, { recipientUserId: Bu.userId, clientMessageId: cid, contentType: 'text', ciphertext: MARKER, deviceCiphertexts: await sealForUsers(A, [Bu.userId], JSON.stringify(body)) })
    const pinBody = { target: cid, remove: false, sentAt: new Date().toISOString(), to: Bu.userId }
    const pin = await call('POST', '/messages/direct', A, { recipientUserId: Bu.userId, clientMessageId: uuid(), contentType: 'pin', ciphertext: MARKER, deviceCiphertexts: await sealForUsers(A, [Bu.userId], JSON.stringify(pinBody)) })
    check('server relays the new "pin" control type', pin.status === 200, pin.body)
    const envs = await drain(Bu)
    const msg = envs.find((e: any) => e.contentType === 'text' && e.senderId === A.userId)
    const pinEnv = envs.find((e: any) => e.contentType === 'pin' && e.senderId === A.userId)
    const opened = msg ? JSON.parse(E.openFrom(receiver(Bu), msg.ciphertext) ?? '{}') : {}
    check('mention, link preview and "forwarded many times" arrive intact', opened.mentions?.[0] === Bu.userId && opened.link?.title === 'ExiWave' && opened.forwardScore === 5, opened)
    const pinOpened = pinEnv ? JSON.parse(E.openFrom(receiver(Bu), pinEnv.ciphertext) ?? '{}') : {}
    check('the pin names the pinned message (only phones can read it)', pinOpened.target === cid, pinOpened)
    check('server never sees the link or the text', !JSON.stringify(envs).includes('exiwave.org') && !JSON.stringify(envs).includes('*now*'))
  })

  await step('WhatsApp parity: group invite links & join requests', async () => {
    const g = data(await call('POST', '/groups', A, { name: `Link group ${RUN}` }))
    const link = data(await call('GET', `/groups/${g.id}/invite-link`, A))
    check('owner gets an invite link', typeof link?.token === 'string' && link.url.endsWith(link.token), link)
    const pv = data(await call('GET', `/groups/join/${link.token}`, C))
    check('anyone with the link sees name and size, not members', pv?.name === `Link group ${RUN}` && pv.memberCount === 1 && pv.members === undefined, pv)
    const j = data(await call('POST', `/groups/join/${link.token}`, C))
    check('joining by link adds you', j?.status === 'JOINED', j)
    await call('PATCH', `/groups/${g.id}/settings`, A, { joinApproval: true })
    const r = data(await call('POST', `/groups/join/${link.token}`, Bu))
    check('with "approve new members" it becomes a request', r?.status === 'REQUESTED', r)
    const q = data(await call('GET', `/groups/${g.id}/join-requests`, A))
    check('admin sees the request', Array.isArray(q) && q.some((x: any) => x.userId === Bu.userId), q)
    await call('POST', `/groups/${g.id}/join-requests/${Bu.userId}/approve`, A)
    const members = data(await call('GET', `/groups/${g.id}/members`, A))
    check('approved member is in', members?.some((m: any) => m.userId === Bu.userId), members)
    const reset = data(await call('POST', `/groups/${g.id}/invite-link/reset`, A))
    const old = await call('GET', `/groups/join/${link.token}`, C)
    check('reset kills the old link', reset?.token !== link.token && old.status === 404, old.status)
  })

  await step('WhatsApp parity: privacy (groups, About) & two-step PIN', async () => {
    await call('PATCH', '/users/me', C, { groupAddVisibility: 'NOBODY', about: `busy ${RUN}`, aboutVisibility: 'NOBODY' })
    const g = data(await call('POST', '/groups', A, { name: `Private add ${RUN}` }))
    const inv = data(await call('POST', `/groups/${g.id}/invites`, A, { userIds: [C.userId] }))
    check('"Nobody can add me": a private invite instead of a direct add', inv?.sent === 0 && inv?.invited === 1, inv)
    const mine = data(await call('GET', '/groups/invites', C))
    check('the invite waits in C\'s group invites', mine?.items?.some((i: any) => i.groupId === g.id), mine)
    const prof = data(await call('GET', `/contacts/profile/${C.userId}`, A))
    check('About hidden by About privacy', !prof?.about, prof)
    const set = await call('PUT', '/auth/two-step', C, { pin: '482915' })
    check('two-step PIN turned on', set.status === 200, set.body)
    // Respect the resend cooldown like the app does ("Please wait N seconds…").
    for (let i = 0; i < 3; i++) {
      const rq = await call('POST', '/auth/otp/request', null, { phoneNumber: C.phone })
      if (rq.status === 200) break
      const wait = Number(/wait (\d+) seconds/.exec(JSON.stringify(rq.body))?.[1] ?? 5)
      await new Promise((r) => setTimeout(r, (wait + 1) * 1000))
    }
    const v = data(await call('POST', '/auth/otp/verify', null, { phoneNumber: C.phone, code: OTP, device: { name: 'E2E new phone', platform: 'ANDROID', appVersion: '1.0.0' } }))
    check('a new phone gets a PIN challenge, not a session', !v?.token && !!v?.twoStep?.challengeId, v)
    const bad = await call('POST', '/auth/two-step/verify', null, { challengeId: v?.twoStep?.challengeId, pin: '000000' })
    check('wrong PIN refused', bad.status === 400, bad.status)
    const ok = data(await call('POST', '/auth/two-step/verify', null, { challengeId: v?.twoStep?.challengeId, pin: '482915' }))
    check('right PIN signs in', !!ok?.token && ok.userId === C.userId, ok)
  })

  await step('WhatsApp parity: channels, usernames & call links', async () => {
    const ch = data(await call('POST', '/channels', A, { name: `E2E News ${RUN}`, description: 'Daily updates' }))
    check('A creates a channel and owns it', ch?.myRole === 'OWNER', ch)
    const dir = data(await call('GET', `/channels/directory?q=${RUN}`, Bu))
    check('B finds it in the directory', dir?.items?.some((c: any) => c.id === ch?.id), dir)
    const f = data(await call('POST', `/channels/${ch?.id}/follow`, Bu))
    check('B follows', f?.following === true && f?.followers === 2, f)
    const denied = await call('POST', `/channels/${ch?.id}/posts`, Bu, { text: 'not mine' })
    check('followers cannot post', denied.status === 403, denied.status)
    const post = data(await call('POST', `/channels/${ch?.id}/posts`, A, { text: '*Big* news today', linkUrl: 'https://example.com/a' }))
    const r = data(await call('PUT', `/channels/${ch?.id}/posts/${post?.id}/reaction`, Bu, { emoji: '❤️' }))
    check('B reacts to the update', r?.reactions?.['❤️'] === 1 && r?.myReaction === '❤️', r)
    const feed = data(await call('GET', `/channels/${ch?.id}/posts`, Bu))
    check('B reads the feed', feed?.[0]?.text === '*Big* news today', feed)
    const rep = await call('POST', '/reports', Bu, { channelId: ch?.id, category: 'SPAM' })
    check('a channel can be reported', rep.status === 200, rep.status)

    const uname = `e2e_a_${RUN}`
    const set = data(await call('PUT', '/users/me/username', A, { username: `@${uname.toUpperCase()}` }))
    check('A sets a username (normalised)', set?.username === uname, set)
    const found = data(await call('GET', `/users/by-username/${uname}`, Bu))
    check('B finds A by username, without the phone number', found?.id === A.userId && !JSON.stringify(found).includes(A.phone.slice(1)), found)
    const taken = await call('PUT', '/users/me/username', Bu, { username: uname })
    check('usernames are unique', taken.status === 409, taken.status)

    const link = data(await call('POST', '/call-links', A, { media: 'video', title: 'Team sync', scheduledAt: new Date(Date.now() + 86_400_000).toISOString() }))
    check('A creates a scheduled video call link', !!link?.token && !!link?.scheduledAt, link)
    const pv = data(await call('GET', `/call-links/${link?.token}`, Bu))
    check('B previews it', pv?.title === 'Team sync' && pv?.creatorId === A.userId && pv?.mine === false, pv)
    const j = await call('POST', `/call-links/${link?.token}/join`, Bu)
    check('B joins the room (conference token issued)', j.status === 200 && !!data(j)?.access?.token && data(j)?.access?.room === `clink-${link?.id}`, j.body)
    const del = await call('DELETE', `/call-links/id/${link?.id}`, A)
    const gone = await call('GET', `/call-links/${link?.token}`, Bu)
    check('a deleted link stops working', del.status === 200 && gone.status === 404, gone.status)
  })

  await step('WhatsApp parity: translate, GIFs, languages, announcements, passkeys, chat transfer', async () => {
    const tr = await call('POST', '/assistant/translate', A, { text: 'Hello', targetLang: 'te' })
    check('translate answers plainly when not set up (no provider names)', tr.status === 409 && /isn't available/.test(JSON.stringify(tr.body)) && !/openai|anthropic|claude|gpt/i.test(JSON.stringify(tr.body)), tr.body)
    const gif = data(await call('GET', '/gifs/trending?limit=6', A))
    check('GIF search says when it is not set up', gif?.available === false && Array.isArray(gif?.items), gif)
    const lp = data(await call('PATCH', '/users/me', A, { languages: ['EN', 'te', 'te'] }))
    check('profile languages saved (cleaned)', JSON.stringify(lp?.languages) === '["en","te"]', lp)
    const prof = data(await call('GET', `/contacts/profile/${A.userId}`, Bu))
    check('others see the language tags', JSON.stringify(prof?.languages) === '["en","te"]', prof)
    const c = data(await call('POST', '/circles', A, { name: `E2E Ann ${RUN}`, kind: 'INTEREST' }))
    const ann = data(await call('POST', `/circles/${c?.id}/announcements`, A))
    check('community has an announcement group', !!ann?.groupId, ann)
    await call('POST', `/circles/${c?.id}/invites`, A, { userIds: [Bu.userId] })
    await call('POST', `/circles/${c?.id}/accept`, Bu)
    const gm = data(await call('GET', `/groups/${ann?.groupId}/members`, A))
    check('new community member joins the announcements', Array.isArray(gm) && gm.some((m: any) => m.userId === Bu.userId), gm)
    const pk = data(await call('POST', '/auth/passkeys/register/options', A))
    check('passkey registration options issued', !!pk?.challengeId && !!pk?.publicKey?.challenge && pk?.publicKey?.rp?.id, pk)
    const pkl = data(await call('GET', '/auth/passkeys', A))
    check('no passkeys yet', Array.isArray(pkl) && pkl.length === 0, pkl)
    const w = await call('POST', '/wave', A, { fileName: 'chats.bin', size: 1234, transfer: true })
    const code = data(w)?.code
    const other = await call('POST', '/wave/join', Bu, { code })
    const same = await call('POST', '/wave/join', A, { code })
    check('chat transfer: only the same account can pull it', w.status === 200 && other.status === 404 && same.status === 200 && data(same)?.livekit?.identity === `${A.userId}:new`, { w: w.status, other: other.status, same: same.body })
  })

  await step('WhatsApp parity: summaries, group voice chats & message yourself', async () => {
    const msgs = [{ from: 'Ravi', text: 'Shall we meet at 6?', at: new Date().toISOString() }, { from: 'Asha', text: 'Yes, 6 works', at: new Date().toISOString() }]
    const sm = await call('POST', '/assistant/summarize', A, { messages: msgs, lang: 'te' })
    check('summaries answer plainly when not set up (409, no provider names)', sm.status === 409 && sm.body?.message === "Summaries aren't available right now." && !/openai|anthropic|claude|gpt/i.test(JSON.stringify(sm.body)), sm.body)
    const tooMany = await call('POST', '/assistant/summarize', A, { messages: Array.from({ length: 201 }, (_, i) => ({ from: 'A', text: `m${i}` })) })
    const tooLong = await call('POST', '/assistant/summarize', A, { messages: [{ from: 'A', text: 'x'.repeat(10_000) }, { from: 'B', text: 'y'.repeat(10_001) }] })
    const empty = await call('POST', '/assistant/summarize', A, { messages: [] })
    check('summary limits are checked (≤200 messages, ≤20k chars, not empty)', tooMany.status === 400 && tooLong.status === 400 && empty.status === 400, [tooMany.status, tooLong.status, empty.status])

    // group voice chats (A, B and C are in the group; D is not)
    const D = await signUp('D', 4)
    const none = data(await call('GET', `/groups/${groupId}/voice-chat`, Bu))
    check('no voice chat running yet', none?.active === false && Array.isArray(none?.participants) && none.participants.length === 0, none)
    const st = data(await call('POST', `/groups/${groupId}/voice-chat`, A))
    check('A starts a voice chat (room vchat-<group>, LiveKit url)', st?.room === `vchat-${groupId}` && !!st?.token && !!st?.url && !!st?.startedAt && JSON.stringify(st?.participants) === JSON.stringify([A.userId]), st)
    const claims = st?.token ? JSON.parse(Buffer.from(String(st.token).split('.')[1], 'base64url').toString('utf8')) : null
    check('the voice chat token may publish the microphone only', JSON.stringify(claims?.video?.canPublishSources) === '["microphone"]' && claims?.video?.room === `vchat-${groupId}` && claims?.sub === A.userId, claims?.video)
    const seen = data(await call('GET', `/groups/${groupId}/voice-chat`, Bu))
    check('members see it running', seen?.active === true && seen?.startedAt === st?.startedAt && seen?.participants?.includes(A.userId), seen)
    const jb = data(await call('POST', `/groups/${groupId}/voice-chat`, Bu))
    check('B drops in (same room, both listed)', jb?.room === st?.room && jb?.participants?.length === 2 && jb.participants.includes(Bu.userId), jb)
    const dPost = await call('POST', `/groups/${groupId}/voice-chat`, D)
    const dGet = await call('GET', `/groups/${groupId}/voice-chat`, D)
    const dDel = await call('DELETE', `/groups/${groupId}/voice-chat/me`, D)
    check('non-members can\'t start, see or leave it (403)', dPost.status === 403 && dGet.status === 403 && dDel.status === 403, [dPost.status, dGet.status, dDel.status])
    const unknown = await call('POST', `/groups/${uuid()}/voice-chat`, A)
    check('unknown group is refused', unknown.status === 403, unknown.status)
    const lb = data(await call('DELETE', `/groups/${groupId}/voice-chat/me`, Bu))
    check('B leaves; A is still in', lb?.active === true && JSON.stringify(lb?.participants) === JSON.stringify([A.userId]), lb)
    const la = data(await call('DELETE', `/groups/${groupId}/voice-chat/me`, A))
    const after = data(await call('GET', `/groups/${groupId}/voice-chat`, Bu))
    check('the last one out ends it', la?.active === false && after?.active === false, { la, after })

    // message yourself: D links a web device and sends a note to self from the phone
    const ls = data(await call('POST', '/link/start', null, {}))
    const [, linkId, nonce] = String(ls?.qrPayload).split(':')
    await call('POST', '/link/approve', D, { linkId, nonce })
    const cl = data(await call('POST', '/link/claim', null, { linkId: ls?.linkId, claimToken: ls?.claimToken }))
    check('D links a web device', !!cl?.session?.token, cl)
    if (cl?.session?.token) {
      const web: User = { ...D, token: cl.session.token, deviceId: cl.session.deviceId, id: E.generateIdentity(), otks: E.generateOneTimePrekeys(3) } as User
      web.spk = E.generateSignedPrekey(web.id)
      await call('PUT', '/devices/me/keys', web, { identityKey: E.serializeIdentityKey(web.id), signedPrekey: E.serializeSignedPrekey(web.spk), oneTimePrekeys: web.otks.map(E.serializeOneTimePrekey) })
      await call('PATCH', '/privacy/policy', D, { messageBase: 'NOBODY' })
      const note = JSON.stringify({ text: `note to self ${RUN}` })
      const dc = await sealForUsers(D, [D.userId], note)
      check('D encrypts the note to its other device only', Object.keys(dc).length === 1 && Object.keys(dc)[0] === web.deviceId, Object.keys(dc))
      const cid = uuid()
      const s = await call('POST', '/messages/direct', D, { recipientUserId: D.userId, clientMessageId: cid, contentType: 'text', ciphertext: MARKER, deviceCiphertexts: dc })
      check('sending to yourself is accepted, even with "nobody can message me"', s.status === 200 && data(s)?.queuedDevices === 1, s.body)
      const ws = data(await call('GET', '/messages/sync?limit=100', web))
      const got = ws?.envelopes?.find((e: any) => e.clientMessageId === cid)
      check('the note arrives on D\'s web device and decrypts', !!got && got.senderId === D.userId && E.openFrom(receiver(web), got.ciphertext) === note, ws?.envelopes?.length)
      const ps = data(await call('GET', '/messages/sync?limit=100', D))
      check('…but never comes back to the sending phone', !ps?.envelopes?.some((e: any) => e.clientMessageId === cid), ps?.envelopes?.length)
      const toD = await call('POST', '/messages/direct', A, { recipientUserId: D.userId, clientMessageId: uuid(), contentType: 'text', ciphertext: MARKER })
      check('others still need permission to message D', toD.status === 403, toD.status)
    }
  })

  // ---- report
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) { console.log('\nFAILED:'); for (const f of failed) console.log(` - [${f.area}] ${f.name}: ${f.detail}`) }
  const fs = await import('node:fs')
  fs.writeFileSync(process.env.EXIWAVE_E2E_OUT || 'e2e-results.json', JSON.stringify({ api: API, run: RUN, results }, null, 2))
  process.exit(failed.length ? 1 : 0)
}
void main()
