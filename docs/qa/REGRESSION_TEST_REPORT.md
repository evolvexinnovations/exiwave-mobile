# Regression test report

QA pass of 9 November 2026. After the last fix, every suite below was run again on the final code. Nothing on this page is from an earlier run.

## Final runs on the final code

| Suite | Command / script | Result |
|---|---|---|
| Backend unit tests | `mvn -Pit verify -DskipTests=false` (surefire) | **666 / 666 passed**. 4 new: ScheduleRule edge cases, BusinessMessagingCommandTest ×3 |
| Backend integration tests (real Postgres 16 + Redis 7) | same run (failsafe) | **121 / 121 passed** |
| New ConcurrencyIT | `-Dit.test=ConcurrencyIT` | **1 / 1 passed** on the fixed code; **fails** on the old code (HTTP 500), so it guards QA-01 to QA-03 |
| Group-related ITs after the QA-03 fix | GroupSettingsIT, GroupLinksAndPrivacyIT, GroupVoiceChatIT, Round67IT, Round8IT, HistorySyncIT, PrivacyMessagingIT | **33 / 33 passed** |
| Web unit tests (vitest), after the react-router upgrade | `npx vitest run` | **351 / 351 passed** (37 files) |
| Web type check | `tsc --noEmit` | clean |
| Mobile logic tests | `npm test` (exiwave-mobile) | **all suites passed** (≥463 checks), exit 0 |
| Mobile type check | `tsc` | clean, except the known exi-wake / exi-calls native typings |
| Mutation testing (PIT 1.17.4, STRONGER) | Messaging core + new code | see below |

## Browser end-to-end (local stack, Playwright Chromium)

| Script | Steps | Result |
|---|---|---|
| e2e-register (register, checklist, channels, builder copy/paste/undo, export/import, admin industries) | 9 | 9 PASS |
| e2e-create (new-workflow wizard paths) | 9 | 9 PASS |
| e2e-guided (one question per screen, simulate, broken-workflow fix) | 6 | 6 PASS |
| e2e-generate (describe → draft → builder → simulate) | 4 | 4 PASS |
| e2e-journey (go-live steps, next-step bar, order-system wizard) | 5 | 5 PASS |
| e2e-pricing (bands, Razorpay order, paid → publish, difference, admin price change) | 6 | 6 PASS |
| e2e-trust (work email, GSTIN, documents, fraud checks, reviewer, tick, subscription, Razorpay order, free month) | 11 | 11 PASS |
| e2e-nodomain (verification without a company domain) | 3 | 3 PASS |
| e2e-shopconv (catalog, shop, ask about this, conversations, polite ending) | 6 | 6 PASS |
| e2e-photo (photo upload and display) | 2 | 2 PASS |
| e2e-onecons (one console for owners and admins) | 3 | 3 PASS |
| e2e-sections (all 16 sections + real-time check) | 17 | 17 PASS |
| e2e-viewer (viewer role sees no edit actions, API refuses with 403; 16 pages fit a phone) | 25 | 25 PASS |
| e2e-bigcanvas (292-step workflow) | 1 | PASS (all 292 nodes drawn, opens in 886 ms, no page errors) |
| a11y-scan (console, 22 pages × 3 widths, axe WCAG 2.1 A/AA) | 66 | **0 violations**, 0 overflow, 0 console errors, 0 API 5xx |
| a11y-web (messenger, 8 panels × 3 widths) | 24 | **0 violations**, 0 overflow |
| e2e-wweb (messenger web: 1:1 chat, edit, delete, star, react, forward, polls, disappearing, block, shortcuts…) | 28 | 28 PASS |
| e2e-sync (phone ⇄ web settings sync and calls) | 15 | 10 PASS, **5 BLOCKED**: web ⇄ web call steps need a LiveKit server that isn't available here |

**Browser total:** 235 of 240 steps passed. The 5 that didn't are the BLOCKED web call steps; there are no product failures.

## Load and concurrency (re-run after the fixes)

| Scenario | Result |
|---|---|
| 100 senders × 5 messages at once | 500/500 OK |
| 150 people signing in at once | 150/150 OK |
| 100 owners creating groups at once | 100/100 OK |
| Business Messaging API, 200 messages, 20 in flight | 200/200 SENT; idempotent replay 1 row; 5 parallel calls with one key → 1 message; 21st message per customer per day → 429 |

## Mutation testing (PIT, unit tests only)

| Class | Mutants | Killed | Survived | No coverage | Test strength |
|---|---|---|---|---|---|
| privacy.PolicyEvaluator | 217 | 211 | 6 | 0 | 97 % |
| messaging.MessageDelivery | 46 | 41 | 3 | 2 | 93 % |
| connect.workflow.ScheduleRule | 56 | 53 | 3 | 0 | 94 % (was 87 %; 4 tests added this pass) |
| common.crypto.Hashing | 18 | 17 | 0 | 1 | 100 % |
| common.security.JwtService | 3 | 3 | 0 | 0 | 100 % |
| connect.conversation.OwnerChats | 153 | 7 | 0 | 146 | 100 % of covered code |
| connect.messaging.BusinessMessaging | 145 | 8 | 0 | 137 | 100 % of covered code |

The remaining ScheduleRule survivors are equivalent mutants: the loop bound `i <= 8` versus `< 8`, and the blank-string check, which an empty split already handles. OwnerChats and BusinessMessaging are mostly database-backed. Their "no coverage" mutants are covered by the ITs (ShopAndAskIT, BusinessMessagingIT), but PIT only runs unit tests. The earlier full Connect report (docs/MUTATION_TESTING.md, 4 Nov) still applies to the other classes.

## Test-code changes made during regression

Seven browser scripts were updated for intended product changes; BUGS_IDENTIFIED_AND_FIXED.md has the table. Three more needed unique business names, because business names are now unique across ExiWave (e2e-pricing, e2e-sections, e2e-nodomain). No assertion was weakened to make a test pass. The trust script now asserts the stricter pricing-v2 rule: after the subscription, only the workflow's own month blocks publishing.
