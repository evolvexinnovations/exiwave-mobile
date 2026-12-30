import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p: string) => readFileSync(p, 'utf8')

// 30 Dec (owner): Settings → Transfer chats. The new phone must sign in before it can scan the old phone's QR, and that
// sign-in signs the old phone out — which used to close the QR before it could be scanned.
const session = read('src/core/auth/session.ts')
// a forced sign-out (refresh refused) is held while something registered says so; a suspension never is
assert.ok(session.includes('export function registerSignOutHold('), 'hold registry')
assert.ok(session.includes("code !== 'ACCOUNT_SUSPENDED' && code !== 'ACCOUNT_TERMINATED' && [...signOutHolds()].some("), 'held only for a plain sign-out')
assert.ok(session.includes('heldSignOut = notice') && session.includes('if (heldSignOut !== undefined) return \'invalid\''), 'held: no more refresh attempts')
assert.ok(session.includes('export async function releaseHeldSignOut()'), 'release')
// a sign-out the person chooses (logout → endLocalSession) is never held, and it clears a held one
assert.ok(/async function endLocalSession\([^)]*\) \{\n  heldSignOut = undefined/.test(session), 'endLocalSession clears the hold')
console.log('ok session hold')

const xfer = read('src/features/transfer/chatTransfer.ts')
assert.ok(xfer.includes('session.registerSignOutHold(() => {'), 'transfer registers a hold')
assert.ok(xfer.includes("st.role === 'send' && (st.phase === 'preparing' || st.phase === 'waiting' || st.phase === 'sending' || st.phase === 'done')"), 'only while this phone sends')
assert.ok(xfer.includes("if (st.movedAway && st.phase === 'idle')") && xfer.includes('release()'), 'released when the transfer is closed')
assert.ok(xfer.includes('HOLD_MAX_MS = 35 * 60_000') && xfer.includes('setTimeout(release, HOLD_MAX_MS)'), 'released after 35 min at the latest')
console.log('ok transfer hold')

const screen = read('src/app/settings/transfer.tsx')
assert.ok(screen.includes("par('par.tr.movedAway')") && screen.includes("par('par.tr.doneSignOut')"), 'old phone explains')
const strings = read('src/core/i18n/extra/parity.ts')
assert.equal((strings.match(/'par\.tr\.movedAway':/g) ?? []).length, 4, 'movedAway in 4 languages')
assert.equal((strings.match(/'par\.tr\.doneSignOut':/g) ?? []).length, 4, 'doneSignOut in 4 languages')
console.log('transfer-hold-1230 ok')
