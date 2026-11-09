# Bugs identified and fixed

QA pass of 9 November 2026. Every bug below was reproduced, fixed in the working tree and retested. None of it is deployed.

**Severity**
- **Critical**: fails for many users or loses data.
- **High**: breaks a main flow, or a security/authorization gap.
- **Medium**: a wrong answer or a stuck flow with a workaround.
- **Low**: cosmetic or wording.

## Summary

| ID | Severity | Area | Title | Status |
|---|---|---|---|---|
| QA-01 | Critical | Backend / messaging | Messages fail with HTTP 500 when about 10+ people send at the same moment | FIXED |
| QA-02 | Critical | Backend / auth, audit | Sign-ins (and any audited action) fail with HTTP 500 under concurrent load | FIXED |
| QA-03 | High | Backend / groups | Creating or changing groups fails under concurrent load (p95 30 s) | FIXED |
| QA-04 | High | Business Messaging API | API sends starve the pool; two parallel calls with one Idempotency-Key could both send | FIXED |
| QA-05 | High | Connect / authorization | HTTP 500 (not 4xx) when a user submits verification for another organization | FIXED |
| QA-06 | High | Connect / authorization | Price bands (`GET /admin/pricing`) readable by any signed-in user | FIXED |
| QA-07 | High | Accessibility | 30+ drop-downs without an accessible name (WCAG 4.1.2, axe "critical") | FIXED |
| QA-08 | Medium | Accessibility | Text below WCAG AA contrast: amber badges, locked steps, muted metrics, code in muted text, active builder tab | FIXED |
| QA-09 | Medium | Accessibility | Wide tables not reachable by keyboard on phones (scrollable region not focusable) | FIXED |
| QA-10 | Medium | Workflow builder | A validation rule that checks nothing was accepted and silently did nothing | FIXED |
| QA-11 | Medium | Workflow builder | Builder unusable on phones: price and validation panels covered the canvas | FIXED |
| QA-12 | Low | Workflow drafts | "Add published items…" set-up note shown even when the catalog already has them | FIXED |
| QA-13 | Low | Console | Next-step bar said "Step 2 of 9" while showing step 1 | FIXED |
| QA-14 | Low | Console | Prices shown as raw numbers in Conversations, Catalog and the chat simulator; simulator showed no product photos | FIXED |
| QA-15 | Low | Console | Sign-in gave no hint when the number was too short | FIXED |
| QA-16 | Medium | Backend / apps | At about 1,000 simultaneous requests, overload answered a generic HTTP 500, so the apps showed an error instead of retrying | FIXED: 503 + Retry-After; the web and phone apps retry once |
| GAP-03 | Change | Communities | Every member could see the full member list | IMPLEMENTED: only the owner and moderators see everyone |
| GAP-01 | Gap | Console | No screen for the Business Messaging API (endpoint, example, webhook URL / secret / test) | IMPLEMENTED |
| GAP-02 | Gap | Mobile | No menu item to allow or stop a business's updates (only typing the words worked) | IMPLEMENTED |

## Details

### QA-01: Messages fail with HTTP 500 when 10+ people send at once (Critical)

**Reproduce:** `perf-direct.cjs 30 5`. Thirty users each send five E2E messages at the same moment to a local stack with the production pool size (`EXIWAVE_DB_POOL_MAX=10`).
- **Result before the fix:** 97 of 150 sends failed with HTTP 500. p50 was 5.1 s.
- **Log:** `HikariPool-1 - Connection is not available, request timed out after 5000ms (total=10, active=10, idle=0, waiting=…)`.

**Root cause:**
- Each send publishes a `PushRequested` event.
- `NotificationService.onPushRequested` is an `AFTER_COMMIT` listener with `@Transactional(REQUIRES_NEW)`.
- During `AFTER_COMMIT`, Spring still holds the request's connection, so the listener needs a second connection at the same time.
- Once every connection is held by a request waiting for its second one, nobody can proceed. This is a pool deadlock, broken only by the 5 s timeout.

**Fix:** `NotificationService.onPushRequested` now runs on the existing bounded `backgroundExecutor` (`@Async`). Push is already asynchronous through the outbox, so users see no change in behaviour. The listener now takes exactly one connection, on the pool thread.

**Retest:**
- 30 × 5 → 150/150 OK, p50 275 ms.
- 100 × 5 → 500/500 OK, p50 437–641 ms, ~110–145 messages/s.
- New `ConcurrencyIT` passes. On the old code the same IT fails with HTTP 500.

### QA-02: Concurrent sign-ins fail with HTTP 500 (Critical)

**Reproduce:** `perf-login.cjs 60`. Sixty people request and verify an OTP at the same moment.
- **Result before the fix:** 48/60 verifies failed with HTTP 500. p95 was 10.2 s.

**Root cause:**
- `AuditService.record/recordOrg/success/denied` used `@Transactional(REQUIRES_NEW)`.
- Every audited action inside a transaction (sign-in, device changes, Connect admin actions…) therefore needed two connections at once.
- This is the same deadlock as QA-01, and it affects every audited endpoint.

**Fix:**
- New `AuditWriter` writes audit rows in autocommit on a tiny pool of its own (2 connections, minimum idle 0), built from the same datasource settings.
- A separate pool can't be part of the circular wait, because an insert takes about 1 ms and returns the connection.
- Autocommit keeps the old guarantee that a rolled-back action still leaves its audit trail.
- Values are still trimmed to the column sizes.

**Retest:**
- 60 at once → 60/60 OK. 150 at once → 150/150 OK (p95 2.3 s, CPU-bound in a 4-core container).
- 1,655 audit rows written during the load runs.
- Full IT suite green, including the audit assertions in ConnectIT, BusinessCatalogIT and PricingIT.

**Ops note:** each backend task can now open up to 2 more DB connections (only while writing audit rows). Check this against the RDS `max_connections` headroom when you scale tasks out.

### QA-03: Group creation fails under concurrent load (High)

**Reproduce:** `perf-groups.cjs 40`. Forty owners create a group with three contacts at the same moment.
- **Result before the fix:** 30/40 failed with HTTP 500. p95 was 30.4 s.

**Root cause:** `GroupEventRelay.on` and `GroupVoiceChatService.onGroupEvent` were `AFTER_COMMIT` + `REQUIRES_NEW` listeners, which is the same two-connection pattern.

**Fix:**
- Both listeners are now plain `@EventListener @Transactional`, so they join the group change's own transaction.
- The group-event envelopes now commit atomically with the change. Before, the change could commit and its event could be lost.
- Spring 6.1 refuses `@Transactional` (REQUIRED) on a `@TransactionalEventListener`. That was found and handled in this pass: the first attempt failed context start-up in 7 ITs.

**Retest:**
- 40 at once → 40/40 OK (p95 2.3 s). 100 at once → 100/100 OK.
- GroupSettingsIT, GroupLinksAndPrivacyIT, GroupVoiceChatIT, Round67IT, Round8IT, HistorySyncIT, PrivacyMessagingIT: 33/33 pass.

### QA-04: Business Messaging API under load, and the idempotency race (High)

**Reproduce:** `perf-messaging.cjs`. 20 opted-in customers × 10 messages, 20 in flight.
- **Result before the fix:** 109/200 failed with HTTP 500. p50 was 5.1 s.

**Root cause:**
- `send()` was one long transaction that ended with a `REQUIRES_NEW` audit write (the same deadlock).
- The Idempotency-Key was only checked before sending, so two simultaneous calls with the same key could both send.

**Fix:**
- No outer transaction. Only the encrypted send itself (product card + text, all or nothing) runs in a short `TransactionTemplate`.
- The Idempotency-Key is claimed first, with `insert … status 'PENDING' … on conflict do nothing`.
- A parallel duplicate gets `PENDING` with the same message id. If the send fails, the claim is released so a retry can go through.

**Retest:**
- 200/200 SENT, p50 253 ms, 60 messages/s.
- Five parallel calls with one key → one message id, one row (answers: 1 × SENT, 4 × PENDING).
- The 21st message to one customer in a day → 429.
- An unknown number → NOT_ALLOWED.
- BusinessMessagingIT and ShopAndAskIT pass.

### QA-05: HTTP 500 on verification submit for another organization (High)

**Found by:** the new `AuthorizationMatrixIT`. It calls every org-scoped endpoint as a member of a different org and expects a 4xx.

**Root cause:** `ConnectAccess` checks are `@Transactional(readOnly = true)`. When they threw the refusal, they marked the caller's transaction rollback-only. The refusal itself was right, but the commit then failed with `UnexpectedRollbackException` and the user saw a 500.

**Fix:** added `noRollbackFor = ApiException.class` on the four access checks.

**Retest:** AuthorizationMatrixIT passes. It covers every endpoint the app exposes, enumerated from the handler mappings.

### QA-06: Admin price bands readable by any user (High)

**Found by:** AuthorizationMatrixIT. An ordinary app user got 200 from `GET /api/v1/admin/pricing`.

**Fix:** `PricingService.adminPricing(me)` now calls `access.requireSuperAdmin(me)`.

**Retest:** AuthorizationMatrixIT and PricingIT pass.

**Live:** production still runs the old code, so this is open on production until you deploy.

### QA-07 to QA-09: Accessibility (WCAG 2.1 A/AA)

**Found by:** `a11y-scan.cjs`, axe-core 4.10.2. It scans 22 console pages at phone (390 px), tablet (800 px) and desktop (1366 px) widths.

**Before:**
- critical `select-name` on 36 page/width combinations;
- serious `color-contrast` on 15;
- serious `scrollable-region-focusable` on 5.

**Fixes:**
- `Select` gets `aria-label` (from a new `label` prop or its placeholder).
- Raw selects in Builder, People, Services and Inspector got labels.
- Table wrappers are focusable regions with a focus ring.
- Darker amber badge and active builder tab colours.
- Locked journey steps no longer use opacity (which faded the text below AA).
- Muted metrics use `--c-muted`.
- `code` inside muted text is darker.

**Retest:** 0 violations on all 66 page/width combinations. No horizontal overflow. No console errors. No 5xx.

**Messenger web app:** 8 panels × 3 widths, 0 violations (it was already clean).

### QA-10 to QA-15

- **QA-10:** `WorkflowValidator` now requires each VALIDATE rule to name a field and set at least one of required, pattern or maximum length. Otherwise the error says what to tick. Test: `WorkflowRecipesIT.validateRuleThatChecksNothing_isExplained_andCatalogNoteOnlyWhenEmpty`.
- **QA-11:** below 900 px, the price and validation panels are static and the actions wrap. Added "⛶ Show all steps" (fit view). Checked by the a11y and overflow scan at 390 px.
- **QA-12:** `WorkflowGenerator.withoutSatisfied` drops catalog notes when published items exist. Test: the same IT.
- **QA-13:** `JourneyBar` shows the next step's own position ("Step 1 of 9"), with "n of 9 done" as a tooltip. Tests: e2e-journey, e2e-guided.
- **QA-14:** `money(price, currency)` is used everywhere, and the simulator shows product photos. Tests: e2e-shopconv, e2e-photo.
- **QA-15:** the sign-in field explains the full-number format. Test: e2e-register.

### QA-16: Overload answered 500 instead of "busy, try again" (Medium)

**Reproduce:** `perf-login.cjs 1000` (1,000 people sign in in the same second, on a 2-vCPU test machine with pool 10).
- **Result:** 99 % succeeded. The other 1 % waited more than 5 s for a DB connection and got HTTP 500, "Something went wrong".
- This is capacity, not a deadlock: the pool kept serving the whole time.

**Fix:**
- `GlobalExceptionHandler` maps "no DB connection within the timeout" (`SQLTransientConnectionException` anywhere in the cause chain) to **503 + `Retry-After: 2`** with "ExiWave is very busy right now". It logs at warn level, not error.
- The web (`lib/api.ts`) and phone (`core/http/client.ts`) API clients retry once after the time the server gives (at most 5 s).

**Retest:** 1,000 simultaneous sign-ins with the app's retry → **1,000 / 1,000** (p95 7.6 s). Without the retry, 995 / 1,000; the other 5 now get a clear 503.

### GAP-03: Community member list only for owner and moderators

This is the owner's decision (9 Nov).
- `CircleService.listMembers`: an ordinary member gets the owner, the moderators and themselves.
- `GroupService.listMembers`: the same rule for a community's announcement group (only admins post there, so members' apps never need everyone's keys).
- `syncCommunityMember`: "joined" and "role changed" events in the announcement group go to its admins and the person concerned only.
- The member count stays visible. The web and the phone app say "Only the owner and moderators can see everyone in this community" (4 languages).
- **Test:** `CommunityMemberPrivacyIT`. Owner and moderator see 4 members; each ordinary member sees 3 (the owner, the moderator and themselves); an outsider gets 404; ordinary groups are unchanged. Round67IT, Round8IT, GroupSettingsIT, GroupLinksAndPrivacyIT, CommunityVerificationIT and ConcurrencyIT were re-run and pass.

## Test-suite defects fixed (not product bugs)

These tests failed because the product had changed on purpose. Each was updated to the current behaviour and rerun.

| Test | Was | Now |
|---|---|---|
| e2e-trust | expected ₹399 / ₹3,990 and "publish works" after a free plan month | ₹499 / ₹5,988. After the subscription, only the workflow's own month is left (pricing v2) |
| e2e-generate | "Generate with Exi" button on the Workflows page | New workflow → technical → "Describe it — Exi drafts it" |
| e2e-register | "2 of 9 done", fixed business name | "0 of 9 done" (no phone given yet), unique names (names are now globally unique) |
| e2e-guided | `getByText('Step 1 of')` was ambiguous after QA-13 | Scoped to the dialog |
| e2e-wweb / e2e-sync | Second sign-in within 30 s hit the OTP cooldown | Waits the time the server asks for |
| e2e-sync "clear chat" | Message future-dated by 1 s, so it survived the clear | Dated now; the product behaviour was correct |
| a11y-scan | Blocked by the console's own CSP (good) | `bypassCSP` in the scanner only |
