import assert from 'node:assert/strict'
import { consoleLink } from '../src/core/push/links'

// "Customer waiting" pushes open the team's chat in the console — and nothing else.
assert.equal(consoleLink('https://www.exiwave.org/console/#/connect/o1/conversations/c1'), 'https://www.exiwave.org/console/#/connect/o1/conversations/c1')
assert.equal(consoleLink('https://exiwave.org/console/'), 'https://exiwave.org/console/')
assert.equal(consoleLink('http://www.exiwave.org/console/'), null)
assert.equal(consoleLink('https://www.exiwave.org.evil.in/console/'), null)
assert.equal(consoleLink('https://www.exiwave.org/other'), null)
assert.equal(consoleLink('https://u:p@www.exiwave.org/console/'), null)
assert.equal(consoleLink('javascript:alert(1)'), null)
assert.equal(consoleLink(undefined), null)
console.log('handoff push: 8 checks passed')
