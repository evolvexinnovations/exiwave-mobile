# Release readiness report

QA pass of 9 November 2026.

## Recommendation

**Release the backend fixes from this pass as soon as possible, after these must-do items.** The concurrency fixes (QA-01 to QA-04) remove a real outage risk that exists in production today.

**Release with known limitations:** web-to-web 1:1 calls, legal pages, the Android download link, and mobile dependency upgrades are open. None of them blocks this release, but the legal pages should exist before you take paying customers.

### Must do before or with the deploy

1. **Commit, then deploy the backend through GitHub Actions** ("Deploy backend", branch `prod/www-and-connect`).
   - Flyway adds **V54**. It is additive: new columns plus two new tables, nothing dropped.
   - Production currently answers 405/404 for features that are already in the console (`/workflows/recipe`, `/businesses/{handle}/shop`, `/message-webhook`).
2. **Deploy the web** with `.\scripts\deploy-site.ps1`, after `npm install` (react-router 6.30.6).
3. **Check RDS connection headroom.** Each backend task can now open up to 12 connections (pool 10 + audit 2), so tasks × 12 must stay below `max_connections`.
4. **After the deploy, smoke-test on production:**
   - sign in;
   - New workflow → "Answer customers who say Hi";
   - the Shop page of your business;
   - Systems & APIs shows the "Send messages from your own system" card.

## Quality gate

| Gate | Target | Actual | Status |
|---|---|---|---|
| Backend unit tests | 100 % pass | 666 / 666 | PASS |
| Backend integration tests | 100 % pass | 122 / 122 | PASS |
| Web unit tests + type check | 100 % pass, clean | 351 / 351, clean | PASS |
| Mobile logic tests + type check | 100 % pass | all pass | PASS |
| Browser E2E | no product failures | 235 PASS, 5 BLOCKED (LiveKit), 0 FAIL | PASS (with BLOCKED noted) |
| Authorization matrix (all endpoints) | no 2xx/5xx for outsiders | met after QA-05 / QA-06 | PASS |
| Concurrency (≥ 3× pool size) | 0 errors | 0 errors at 100–150 simultaneous users | PASS |
| Accessibility WCAG 2.1 AA | 0 axe violations | 0 / 90 page-width combinations | PASS |
| Critical / high defects open | 0 | 0 in the fixed code | PASS |
| Web dependency audit (prod) | 0 high / critical | 0 high, 2 moderate (need router v7) | PASS |
| Mobile dependency audit (prod) | 0 high / critical | 13 high (Expo / Firebase transitive) | FAIL, accepted for now (needs an SDK upgrade) |
| Deployed to production | latest code | not deployed | BLOCKED (your step) |
| Calls on real devices / audio quality | verified | not possible here | NOT VERIFIED |

## Known limitations and open items

| Item | Type | Who | Note |
|---|---|---|---|
| Web 1:1 voice / video calls | NOT IMPLEMENTED without LiveKit | Product / ops | With `EXIWAVE_LIVEKIT_*` set, the web uses LiveKit; without it, web shows "use the phone". Group calls and call links work |
| Call quality, captions in live calls, push on phones | NOT VERIFIED | You, on two phones | Test with the next APK |
| Privacy Policy, Terms, Refund pages | Missing | You | Needed for Razorpay and app stores; I need the legal company name, address and contact e-mail |
| Android download link on the website | Missing | You | The Play Store link, or an APK URL |
| Mobile dependency upgrades (13 high) | Security debt | Dev | Expo SDK / Firebase upgrade plus a native rebuild |
| Community member list | DONE (your decision) | — | Only the owner and moderators see every member |
| Group events now in the same transaction as the change | Behaviour change | — | Safer (no lost events). If a group event fails, the change now fails too, where before only the event was lost |
| Push enqueue is asynchronous | Behaviour change | — | A crash in the milliseconds between commit and enqueue can drop one push. The message itself is safe and syncs on open |
| TEST QA org on production | Clean-up | You | "TEST QA Claude e2lk" has test products, workflows and an API key. Delete it or revoke the key when you're done |

## What changed in this pass (to commit)

**Backend:**
- New: `AuditWriter`, `BusinessMessaging`, `BusinessMessagingController`, V54, `ConcurrencyIT`, `AuthorizationMatrixIT`, `BusinessMessagingIT`, `BusinessMessagingCommandTest`.
- Changed: `AuditService`, `NotificationService`, `GroupEventRelay`, `GroupVoiceChatService`, `ConnectAccess`, `PricingController`, `PricingService`, `WorkflowGenerator`, `WorkflowValidator`, `BusinessReplyWindow`, `BusinessChatRuntime`, and tests.
- Reports: `docs/qa/*`.

**Web:**
- New: Messaging API card.
- Changed: accessibility fixes across the console, money formatting, the Journey step number, the sign-in hint, the builder's phone layout, react-router 6.30.6.

**Mobile:** "Updates from this business" (Allow / Stop updates) in the business chat menu, in 4 languages.
