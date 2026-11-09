# Feature coverage matrix

QA pass of 9 November 2026. Each status below comes from a test that was **actually run** in this pass. Nothing is marked PASS from reading code.

**Statuses**
- **PASS**: the test ran and passed.
- **FIXED**: a defect was found, fixed and retested (see BUGS_IDENTIFIED_AND_FIXED.md).
- **BLOCKED**: the test can't run in this environment (the reason is given).
- **NOT IMPLEMENTED**: the product doesn't have the feature, or doesn't have it on that surface.
- **NOT VERIFIED**: no test in this pass covers it.

**Where the tests ran**
- **Local stack**: the backend jar from the working tree, PostgreSQL 16 + Redis 7, the console build (`vite build --mode console`) and the messenger web app (`vite`, port 5173), driven by Playwright Chromium.
- **Live**: www.exiwave.org / api.exiwave.org, read-only checks, signed in as the owner, using the TEST org "TEST QA Claude e2lk".
- **Columns**: IT = Spring Boot integration tests against real Postgres/Redis (MockMvc). UT = unit tests. E2E = browser tests. Mobile = `npm test` in exiwave-mobile (logic tests only, no device).

## 1. Authentication and account

| Feature | Evidence | Status |
|---|---|---|
| Phone OTP request / verify, new account | AuthFlowIT; every E2E signs in by OTP | PASS |
| OTP resend cooldown (30 s per number) | Hit by the E2E harness: "Please wait 29 seconds" | PASS (security control works) |
| Wrong / expired OTP refused | AuthFlowIT; manual curl: "The code is incorrect or has expired." | PASS |
| Two-step verification PIN | TwoStepVerificationIT | PASS |
| Token refresh after expiry | Live: expired access token → 401 → page reload refreshed the session → 200 | PASS |
| Log out = server-side device revoke | e2e-wweb (session), SettingsPanel; OwnDevicesKeysIT | PASS |
| Linked devices / web pairing by QR | Pairing screen renders; HistorySyncIT, TransferAllDevicesIT | PASS (API); QR scan with a real phone NOT VERIFIED |
| Change number | Round67IT / Round8IT | PASS |
| 60 / 150 people signing in at the same moment | perf-login.cjs | FIXED (was 80 % HTTP 500, now 100 % OK) |
| Console sign-in hint for a short number | SignIn.tsx + e2e-register | FIXED |

## 2. One-to-one messaging (messenger web + API)

| Feature | Evidence | Status |
|---|---|---|
| Send / receive E2E-encrypted text, multi-device fan-out | e2e-wweb "send text; Ravi receives it"; MessageDeliveryTest | PASS |
| Real-time delivery, unread badges, unread divider | e2e-wweb | PASS |
| Ordering, timestamps, history after reload | e2e-wweb, e2e-sync "settings survive a reload", ReadAfterSaveIT | PASS |
| Typing indicator, presence (online / last seen) | e2e-wweb | PASS |
| Edit, delete for me, delete for everyone | e2e-wweb | PASS |
| Forward (≤5 chats), star, react, polls, disappearing messages | e2e-wweb | PASS |
| Block / unblock, privacy rules | e2e-wweb, PrivacyMessagingIT, PolicyEvaluator* tests | PASS |
| Pin / mute / archive / favourites / mark unread, synced phone ⇄ web | e2e-wweb, e2e-sync, ChatSettingsSyncIT | PASS |
| Clear chat on the phone → web history cleared | e2e-sync | PASS (an earlier failure came from the test sending a future-dated message) |
| Emoji picker, keyboard shortcuts, scroll-to-bottom | e2e-wweb | PASS |
| 100 senders × 5 messages at once | perf-direct.cjs | FIXED (30 senders were 65 % HTTP 500; now 500/500 OK) |
| Images, video, documents, voice notes (upload / encrypt / download) | CatalogImagesIT (business photos); voice-note button shown (e2e-wweb) | Message attachments NOT VERIFIED end-to-end in a browser |

## 3. Groups

| Feature | Evidence | Status |
|---|---|---|
| Create, name, image, add / remove members, leave, roles | GroupSettingsIT, GroupLinksAndPrivacyIT, Round67IT | PASS |
| Admin-only settings enforced by the server (403 for members) | GroupSettingsIT | PASS |
| Invite links, join requests | GroupLinksAndPrivacyIT | PASS |
| Group voice chat state | GroupVoiceChatIT, GroupVoiceChatServiceTest | PASS |
| 40 owners creating groups at the same moment | perf-groups.cjs | FIXED (was 75 % HTTP 500, p95 30 s) — see the regression report |

## 4. Communities

| Feature | Evidence | Status |
|---|---|---|
| Create, invite, accept / decline, roles, remove, announcements mirror membership | Round67IT, CommunityVerificationIT | PASS |
| Only admins post announcements | Round67IT `communityAnnouncements_mirrorMembership_onlyAdminsPost` | PASS |
| Non-members can't list members | CommunityMemberPrivacyIT (404) | PASS |
| Only the owner and moderators see every member; ordinary members see the owner, the moderators and themselves (community and its announcement group); membership changes in the announcement group are announced to admins only | CommunityMemberPrivacyIT (owner's decision, 9 Nov) | IMPLEMENTED, PASS |
| Sector verification (work email, documents, reviewer) | CommunityVerificationIT, WorkEmailVerificationIT | PASS |

## 5. Calls

| Feature | Evidence | Status |
|---|---|---|
| Phone calls, web rings, phone answers → web stops ringing | e2e-sync | PASS |
| Caller hangs up while ringing → ringing stops | e2e-sync | PASS |
| Call signalling, alerting, captions settings (server) | CallAlertingCaptionsIT, CallAndAssistantIT | PASS |
| Web ⇄ web 1:1 voice / video | Needs a LiveKit server. Without one the web shows "Calls with one person aren't available on ExiWave Web yet". Running a LiveKit binary in the test container was not permitted. | BLOCKED (local); NOT IMPLEMENTED for P2P on web |
| Call history list on web | Depends on the blocked web call | BLOCKED |
| Audio / video quality, echo, latency, network loss | Needs real devices and networks | NOT VERIFIED |
| Live captions during a real call | Needs a real call | NOT VERIFIED |

## 6. Notifications

| Feature | Evidence | Status |
|---|---|---|
| Push outbox, preferences, online-device skip, dedupe | ExpoPushProviderTest, BusinessChatIT (handoff push), SecurityAlertsIT | PASS |
| Muted chat → grey badge, tab title ignores muted | e2e-wweb | PASS |
| Push enqueue no longer blocks the request (async) | perf-direct + full IT suite | FIXED |
| Real FCM / APNs delivery to a phone | Needs a device | NOT VERIFIED |

## 7. ExiWave Connect console (business platform)

| Feature | Evidence | Status |
|---|---|---|
| Register a business, industry → sub-industry | e2e-register | PASS |
| Go-live checklist and "Next step" bar | e2e-register, e2e-journey | FIXED (step number) |
| New-workflow wizard (Hi menu, keyword, reminder, examples) | e2e-guided, e2e-create, WorkflowRecipesIT | PASS |
| "Describe it — Exi drafts it" | e2e-generate, WorkflowGeneratorIT | PASS |
| Builder: copy/paste, undo/redo, export/import JSON, 292-step canvas | e2e-register, e2e-bigcanvas | PASS |
| Validation explains a rule that checks nothing | WorkflowRecipesIT | FIXED |
| Simulate chat ("Hi" → menu, photos, prices) | e2e-guided, e2e-generate, e2e-shopconv | PASS |
| Verification: work email, GSTIN, documents, fraud checks, reviewer approval | e2e-trust, BusinessTrustIT | PASS |
| Subscription ₹499 / ₹5,988, Razorpay order created by the server (stub) | e2e-trust, e2e-pricing, PricingIT | PASS |
| Per-workflow price bands, pay difference, admin price change | e2e-pricing | PASS |
| Admin pricing readable only by super admins | AuthorizationMatrixIT | FIXED |
| Catalog with photos, money formatting | e2e-photo, e2e-shopconv, CatalogImagesIT | PASS / FIXED (₹ format) |
| Order systems (Shopify, WooCommerce, Shiprocket, custom) | e2e-journey, OrderSystems*IT | PASS |
| Conversations inbox, "Finished helping?" polite ending | e2e-shopconv, ShopAndAskIT | PASS |
| Shop + "Ask about this" (customer side, server) | ShopAndAskIT | PASS |
| Business Messaging API (send to opted-in customers, buttons, product card, webhook) | BusinessMessagingIT, perf-messaging.cjs | FIXED (pool starvation, idempotency race) |
| Messaging API screen (Systems & APIs) | a11y scan renders it, tsc + vitest | PASS (new) |
| All 16 console sections load with no errors | e2e-sections | PASS |
| Tenant isolation: every org endpoint × other org | AuthorizationMatrixIT, ConnectTenantIsolationIT | PASS / FIXED (verification submit 500) |
| Accessibility WCAG 2.1 A/AA, 22 pages × phone / tablet / desktop | a11y-scan.cjs (axe-core 4.10.2) | FIXED (0 violations now) |
| No horizontal overflow on phones | a11y-scan.cjs | PASS |

## 8. Mobile app (exiwave-mobile)

| Feature | Evidence | Status |
|---|---|---|
| Logic suites (envelopes, shop/ask, i18n parity, calls, transcripts…) | `npm test`: every suite passes | PASS |
| Type check | `tsc` (only the known exi-wake / exi-calls native typings) | PASS |
| "Updates from this business" (Allow / Stop updates) chat menu | Added; tsc + tests | PASS (new); on-device NOT VERIFIED |
| Anything on a real phone (camera, push, calls, store build) | No device in this environment | NOT VERIFIED |

## 9. Live production checks (read-only)

| Check | Result | Status |
|---|---|---|
| Console signs in, session refresh | 200 after refresh | PASS |
| New backend features (`/workflows/recipe`, `/businesses/{h}/shop`, `/message-webhook`) | 405 / 404 / 404 | BLOCKED: the latest backend isn't deployed |
| Legal pages (Privacy, Terms, Refunds) | Missing | NOT IMPLEMENTED (needs company details) |
| Android download link | Missing | NOT IMPLEMENTED |
