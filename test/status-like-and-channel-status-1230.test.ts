import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): "Someone liked your status" then the named one; a channel status opened again stayed on a spinner.
const a = readFileSync(new URL('../src/features/chat/attachments.ts', import.meta.url), 'utf8')
const m = a.slice(a.indexOf('export function useTransferMedia('), a.indexOf('export function useTransferFile('))
assert.ok(m.includes('const uri = local ?? (fetched && fetched.id === transferId ? fetched.uri : null)'), 'media kept per transfer')
assert.ok(m.includes('useMemo(() => localUri ?? (transferId ? localUriIfExists(transferId, fileName) : null), [localUri, transferId, fileName])'), 'the on-phone copy of the CURRENT status is used')
assert.ok(!m.includes('useState<string | null>(initial)'), 'no longer frozen to the first status')
const like = readFileSync(new URL('../src/features/status/likeNoticeModel.ts', import.meta.url), 'utf8')
assert.ok(like.includes('return `slike:${statusId}:${likerId}`'), 'same id as the server push tag "slike:<status>:<liker>"')
console.log('ok status like + channel status media (4 checks)')
