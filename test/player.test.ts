import assert from 'node:assert'
import { youtubeOutsideUrl, playerLoadFailed, spotifyAppUri, playerStartUrl } from '../src/features/exi/playerUrl'

assert.strictEqual(youtubeOutsideUrl('https://m.youtube.com/watch?v=abc123XYZ&autoplay=1'), 'https://www.youtube.com/watch?v=abc123XYZ')
assert.strictEqual(youtubeOutsideUrl('https://m.youtube.com/results?search_query=telugu%20songs'), 'https://www.youtube.com/results?search_query=telugu%20songs')
console.log('  ✓ "open in YouTube" opens the same video or search outside the app')
assert.ok(playerLoadFailed({ code: -2, description: 'net::ERR_ADDRESS_UNREACHABLE' }))
assert.ok(playerLoadFailed({ description: 'net::ERR_NAME_NOT_RESOLVED' }))
assert.ok(!playerLoadFailed(null)); assert.ok(!playerLoadFailed({}))
console.log('  ✓ an unreachable site shows the friendly "Couldn’t open" screen, not the raw error page')
assert.strictEqual(spotifyAppUri('hey jude', 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'), 'spotify:track:4uLU6hMCjMI75M1A2tKUQC')
assert.strictEqual(spotifyAppUri('hey jude'), 'spotify:search:hey%20jude')
assert.strictEqual(playerStartUrl('spotify', 'hey jude'), 'https://open.spotify.com/search/hey%20jude')
console.log('  ✓ Spotify opens the exact song (or the search) in the Spotify app, else the browser')
console.log('player: 3 checks passed')
