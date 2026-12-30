import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 30 Dec (owner): a reaction in a channel didn't show for others.
const s = readFileSync(new URL('../src/app/channel/[id].tsx', import.meta.url), 'utf8')
const feed = s.slice(s.indexOf("queryKey: ['channel', id, 'posts']"), s.indexOf("queryKey: ['channel', id, 'posts']") + 700)
assert.ok(feed.includes("refetchOnMount: 'always'"), 'fresh posts when the channel opens')
assert.ok(feed.includes('refetchInterval: 15_000'), 'an open channel picks up others\' reactions')
console.log('ok channel posts refresh (2 checks)')
