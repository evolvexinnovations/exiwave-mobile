import './setup'
import assert from 'node:assert'
import {
  connectivityStatus, offlineShown, noticeForm, mayProbe, networkFailureKind, isServerUnavailable, restored,
  SOCKET_DOWN_MS, OFFLINE_GRACE_MS, CARD_AUTO_COLLAPSE_MS, PROBE_MIN_GAP_MS
} from '../src/core/network/connectivityModel'
import {
  useConnectivity, feedNetworkState, feedSocketState, reportNoAnswer, reportServerAnswered, isOfflineNow, hasNoNetwork,
  onConnectivityRestored, onConnectivityChange, explainOfflineOnce, setInternetProbe, checkInternet, __resetConnectivityForTests
} from '../src/core/network/connectivity'
import { toApiError, isNetworkFailure, ApiError, errorMessage } from '../src/shared/errors'
import { netStrings } from '../src/core/i18n/extra/net1130'

let n = 0
const ok = (name: string) => { n++; console.log('  ✓ ' + name) }
const none = { ok: null, fail: null }
const up = { started: true, connected: true, downSince: null }
const down = (since: number) => ({ started: true, connected: false, downSince: since })

async function main() {
  // ── A. Detection: the pure rules ────────────────────────────────────────────────────────────────
  assert.strictEqual(connectivityStatus({ isConnected: false, isInternetReachable: false }, null, none, 0), 'noNetwork')
  assert.strictEqual(connectivityStatus({ isConnected: false }, up, none, 0), 'noNetwork', 'Android says no network: believed even if the socket has not noticed yet')
  ok('Wi-Fi off + data off / airplane mode → no network (NET-01..03)')

  assert.strictEqual(connectivityStatus({ isConnected: true, isInternetReachable: false }, up, none, 0), 'online', 'socket up beats the internet check')
  assert.strictEqual(connectivityStatus({ isConnected: true, isInternetReachable: false }, null, { ok: null, fail: 5 }, 9), 'noInternet', 'signed out: our server did not answer')
  assert.strictEqual(connectivityStatus({ isConnected: true, isInternetReachable: false }, null, { ok: 7, fail: 5 }, 9), 'online', 'server answered after the failure')
  assert.strictEqual(connectivityStatus({ isConnected: true, isInternetReachable: false }, null, none, 9), 'online', 'the check alone is not trusted (5G / Private DNS)')
  assert.strictEqual(connectivityStatus({ isConnected: true, isInternetReachable: false }, down(1000), none, 1000 + SOCKET_DOWN_MS - 1), 'online')
  assert.strictEqual(connectivityStatus({ isConnected: true, isInternetReachable: false }, down(1000), none, 1000 + SOCKET_DOWN_MS), 'noInternet')
  ok('network vs internet: "connected but no internet" needs our server to agree')

  assert.strictEqual(connectivityStatus({ isConnected: true, isInternetReachable: true }, down(0), { ok: null, fail: 5 }, 99_999), 'online', 'server down ≠ no internet')
  assert.strictEqual(connectivityStatus(null, null, { ok: null, fail: 5 }, 9), 'online', 'unknown at start counts as online (no flash)')
  assert.strictEqual(connectivityStatus({}, null, none, 9), 'online')
  ok('server unavailable and unknown states never show "No internet"')

  // ── Blips, card, strip ──────────────────────────────────────────────────────────────────────────
  assert.strictEqual(offlineShown(false, true, 100, false, 100), true, 'launch offline: at once')
  assert.strictEqual(offlineShown(false, true, 100, true, 100 + OFFLINE_GRACE_MS - 1), false, 'a blip while running: not yet')
  assert.strictEqual(offlineShown(false, true, 100, true, 100 + OFFLINE_GRACE_MS), true)
  assert.strictEqual(offlineShown(true, true, 100, true, 101), true, 'stays once shown')
  assert.strictEqual(offlineShown(true, false, null, true, 101), false, 'back online: hidden at once')
  assert.strictEqual(offlineShown(false, true, null, true, 1e9), false)
  ok('temporary interruptions shorter than the grace period show nothing (NET-09)')

  assert.strictEqual(noticeForm(true, false, false, 0, 1), 'card')
  assert.strictEqual(noticeForm(true, false, true, 0, 1), 'strip', 'dismissed → small strip stays')
  assert.strictEqual(noticeForm(true, false, false, 0, CARD_AUTO_COLLAPSE_MS - 1), 'card')
  assert.strictEqual(noticeForm(true, false, false, 0, CARD_AUTO_COLLAPSE_MS), 'strip', 'collapses on its own, never blocks')
  assert.strictEqual(noticeForm(true, false, false, null, 5), 'card')
  assert.strictEqual(noticeForm(false, true, true, 0, 1), 'back')
  assert.strictEqual(noticeForm(false, false, false, 0, 1), 'none')
  ok('notice forms: card → strip (✕ or auto), "Back online", nothing')

  assert.strictEqual(mayProbe(true, null, 0, true), false, 'never two at once')
  assert.strictEqual(mayProbe(false, null, 0), true)
  assert.strictEqual(mayProbe(false, 0, PROBE_MIN_GAP_MS - 1), false, 'no repeated checks')
  assert.strictEqual(mayProbe(false, 0, PROBE_MIN_GAP_MS), true)
  assert.strictEqual(mayProbe(false, 0, 1, true), true, 'Retry forces')
  ok('internet checks are rate-limited; Retry forces one')

  // ── E. Error kinds ─────────────────────────────────────────────────────────────────────────────
  assert.strictEqual(networkFailureKind(true, 'ECONNABORTED', 'timeout of 30000ms exceeded'), 'offline', 'offline wins')
  assert.strictEqual(networkFailureKind(false, 'ECONNABORTED', 'x'), 'timeout')
  assert.strictEqual(networkFailureKind(false, 'ETIMEDOUT', ''), 'timeout')
  assert.strictEqual(networkFailureKind(false, undefined, 'timeout of 15000ms exceeded'), 'timeout')
  assert.strictEqual(networkFailureKind(false, 'ERR_NETWORK', 'Network Error'), 'unreachable', 'DNS / refused / reset')
  assert.strictEqual(networkFailureKind(false, null, null), 'unreachable')
  for (const s of [502, 503, 504]) assert.strictEqual(isServerUnavailable(s), true)
  for (const s of [500, 501, 400, 404, null, undefined]) assert.strictEqual(isServerUnavailable(s as number), false)
  assert.strictEqual(restored('noNetwork', 'online'), true)
  assert.strictEqual(restored('noInternet', 'online'), true)
  assert.strictEqual(restored('online', 'online'), false)
  assert.strictEqual(restored('noNetwork', 'noInternet'), false)
  ok('timeout / DNS / unavailable / 5xx are told apart')

  // ── The live manager (store) ──────────────────────────────────────────────────────────────────────
  __resetConnectivityForTests()
  const changes: string[] = []
  let restoredCount = 0
  onConnectivityChange((s) => changes.push(s))
  onConnectivityRestored(() => { restoredCount++ })
  feedNetworkState({ isConnected: false, isInternetReachable: false })
  assert.strictEqual(useConnectivity.getState().status, 'noNetwork')
  assert.strictEqual(useConnectivity.getState().offlineShown, true, 'launch offline → notice at once (TC-09)')
  assert.ok(isOfflineNow() && hasNoNetwork())
  assert.strictEqual(explainOfflineOnce(), true)
  assert.strictEqual(explainOfflineOnce(), false, 'explained once per offline spell')
  feedNetworkState({ isConnected: true, isInternetReachable: true })
  assert.strictEqual(useConnectivity.getState().status, 'online')
  assert.strictEqual(useConnectivity.getState().offlineShown, false)
  assert.ok(useConnectivity.getState().backUntil > Date.now(), '"Back online" shows')
  assert.strictEqual(restoredCount, 1, 'restoration announced once (NET-05)')
  assert.strictEqual(explainOfflineOnce(), true, 'reset after reconnect')
  assert.deepStrictEqual(changes, ['noNetwork', 'online'])
  feedNetworkState({ isConnected: true, isInternetReachable: true })
  assert.strictEqual(restoredCount, 1, 'no duplicate restore for the same state')
  ok('manager: launch offline → notice; reconnect → back online, once')

  // Running, then a blip: nothing shows within the grace period, then it does.
  const backBefore = useConnectivity.getState().backUntil
  feedNetworkState({ isConnected: false, isInternetReachable: false })
  assert.strictEqual(useConnectivity.getState().status, 'noNetwork')
  assert.strictEqual(useConnectivity.getState().offlineShown, false, 'blip: not yet')
  feedNetworkState({ isConnected: true, isInternetReachable: true })
  assert.strictEqual(useConnectivity.getState().offlineShown, false)
  assert.strictEqual(useConnectivity.getState().backUntil, backBefore, 'a hidden blip never says "Back online" again')
  feedNetworkState({ isConnected: false, isInternetReachable: false })
  await new Promise((r) => setTimeout(r, OFFLINE_GRACE_MS + 100))
  assert.strictEqual(useConnectivity.getState().offlineShown, true, 'disconnect while running → indicator (NET-04)')
  useConnectivity.getState().dismiss()
  assert.strictEqual(useConnectivity.getState().dismissed, true)
  feedNetworkState({ isConnected: true, isInternetReachable: true })
  assert.strictEqual(useConnectivity.getState().dismissed, false, 'dismiss resets once back online')
  ok('manager: blips hidden, real disconnects shown, ✕ only until reconnect')

  // Flapping many times stays consistent (NET-09).
  for (let i = 0; i < 50; i++) feedNetworkState({ isConnected: i % 2 === 0 ? false : true, isInternetReachable: i % 2 === 1 })
  assert.strictEqual(useConnectivity.getState().status, 'online')
  assert.strictEqual(useConnectivity.getState().offlineShown, false)
  ok('manager: 50 rapid disconnect/reconnects end in a consistent state')

  // Connected but no internet: our server decides (the Retry check).
  __resetConnectivityForTests()
  let answer: boolean | null = false
  let probes = 0
  setInternetProbe(async () => { probes++; return { net: { isConnected: true, isInternetReachable: false }, answered: answer } })
  feedNetworkState({ isConnected: true, isInternetReachable: true })
  feedNetworkState({ isConnected: true, isInternetReachable: false })
  await new Promise((r) => setTimeout(r, 10))
  assert.strictEqual(probes, 1, 'one automatic check when Android reports "no internet"')
  assert.strictEqual(useConnectivity.getState().status, 'noInternet')
  assert.strictEqual(await checkInternet(false), 'noInternet')
  assert.strictEqual(probes, 1, 'not repeated within the gap')
  answer = true
  assert.strictEqual(await checkInternet(true), 'online', 'Retry: server answers → online')
  assert.strictEqual(probes, 2)
  reportNoAnswer()
  assert.strictEqual(useConnectivity.getState().status, 'noInternet', 'a request with no answer')
  reportServerAnswered()
  assert.strictEqual(useConnectivity.getState().status, 'online', 'any answer from our server')
  feedSocketState(up)
  reportNoAnswer()
  assert.strictEqual(useConnectivity.getState().status, 'online', 'socket connected beats a failed request')
  ok('manager: Wi-Fi without internet detected via our server; Retry re-checks')

  // ── E. Friendly messages, never internals ─────────────────────────────────────────────────────────
  __resetConnectivityForTests()
  const axiosNet = { message: 'Network Error', code: 'ERR_NETWORK', request: {}, config: { url: 'https://api.exiwave.org/api/v1/secret' } }
  const axiosTimeout = { message: 'timeout of 30000ms exceeded', code: 'ECONNABORTED', request: {} }
  const en = netStrings.en
  assert.strictEqual(toApiError(axiosNet).message, en['net.err.unreachable'])
  assert.strictEqual(toApiError(axiosTimeout).message, en['net.err.timeout'])
  feedNetworkState({ isConnected: false, isInternetReachable: false })
  assert.strictEqual(toApiError(axiosNet).message, en['net.err.offline'], 'offline → "No internet connection"')
  assert.strictEqual(toApiError(axiosTimeout).message, en['net.err.offline'])
  assert.ok(isNetworkFailure(toApiError(axiosNet)))
  for (const status of [502, 503, 504]) {
    const e = toApiError({ response: { status, data: { success: false, message: 'upstream connect error at 10.0.3.4:8080', reference: 'r1' } } }) as ApiError
    assert.strictEqual(e.kind, 'SERVER')
    assert.strictEqual(e.message, en['net.err.server'])
    assert.ok(!errorMessage(e).includes('10.0.3.4'), 'no internal address')
  }
  const e500 = toApiError({ response: { status: 500, data: { success: false, message: 'NullPointerException at com.exiwave…' } } })
  assert.ok(!e500.message.includes('NullPointer'), 'no stack text')
  assert.ok(!isNetworkFailure(e500), 'a server answer is not a network failure')
  for (const m of [toApiError(axiosNet).message, toApiError(axiosTimeout).message]) assert.ok(!/api\.exiwave|secret|ERR_|ECONN/.test(m))
  assert.strictEqual(isNetworkFailure(new Error('x')), false)
  ok('API errors: offline / timeout / unreachable / 5xx in plain words; no endpoints or exceptions')

  // Every string exists in all four languages and none is empty.
  for (const lang of ['en', 'te', 'ta', 'hi'] as const) {
    for (const k of Object.keys(en) as (keyof typeof en)[]) assert.ok(netStrings[lang][k]?.trim(), `${lang} ${k}`)
  }
  assert.strictEqual(en['net.title'], 'No Internet Connection')
  assert.strictEqual(en['net.body'], 'Please check your internet connection and try again.')
  ok('notice wording as asked, in en / te / ta / hi')

  __resetConnectivityForTests()
  console.log(`offline (TC-09): ${n} checks passed`)
}

main().catch((e) => { console.error(e); process.exit(1) })
