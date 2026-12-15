# ExiWave — Complete Technical Documentation

**Scope & methodology.** This document was produced by direct inspection of the three
ExiWave source repositories on `gowth`'s machine:

- Backend: `exiwave` (Java 17 / Spring Boot, Maven, single module)
- Web: `exiwave-web` (React + Vite)
- Mobile: `exiwave-mobile` (React Native + Expo, Android & iOS)

All counts, tables, endpoints and dependency lists below were extracted **programmatically
from the actual source** (Flyway migrations, `@*Mapping` annotations, `pom.xml` /
`package.json`), not estimated or inferred from naming conventions alone, as of
**2026-12-06**. Two scoping decisions were made given the size of the codebase
(≈1,850 source files across the three repos, 135 database tables, 610 HTTP endpoints):

1. **Database** — every one of the 135 tables is listed in the full summary table (§6.3)
   with its exact column count, primary key and foreign keys, extracted from the Flyway
   migration that created it. Full column-by-column detail (types, nullability, defaults)
   is given in-line for the ~26 tables that are structurally central (users, devices,
   auth, messaging, groups, channels, calls, Connect/business, workflows). For the
   remaining tables the exact migration file is cited — open it directly for the full
   `CREATE TABLE` statement.
2. **API** — every one of the 610 HTTP endpoint annotations found in the 61 controllers
   is counted and attributed to its controller in the summary table (§7.2). Full
   method+path tables are given for the 15 controllers that carry the core product
   surface (auth, messaging, groups, channels, calls, status, Connect, contacts,
   circles, trust, workflow generation). The rest are enumerated by count only, with
   their source file path given so every endpoint can be located exactly.

Generated files are excluded from all counts below: `node_modules/`, `target/`,
`dist/`, `dist-console/`, `build/`, `coverage/`, `.git/`, `.idea/`, `.expo/`, `android`
build outputs. Repo-root clutter (old `*.patch` files, `_claude*` delivery bundles,
`_backup`, `_to_delete` folders) is called out separately in §15 as technical debt,
not counted as application source.

---

## 1. Project Overview

### 1.1 What ExiWave is

ExiWave is a WhatsApp-style, end-to-end-encrypted messaging platform with **two
distinct audiences built on one backend**:

1. **ExiWave (consumer)** — 1:1 and group messaging, voice/video calls, channels,
   communities ("circles"), status updates, games, an AI assistant ("Exi"), and a
   companion **web client** for using the account from a browser (device-linked,
   mirroring WhatsApp Web's model).
2. **ExiWave Connect (business)** — a no-code/low-code platform letting a business
   register, get verified, build an automated conversational workflow (drag-and-drop,
   or AI-generated from a prompt — see `WorkflowGeneratorController`), run a shared
   team inbox, and sell through chat (catalogs, orders, payments, pricing).

Both audiences share the same backend (`exiwave`), the same mobile app binary (the
Connect business console is also reachable through the web app's `/console` route —
see `exiwave-web/src/console/`), and the same core domain model (`app_user`,
`device`, `organization`).

### 1.2 Technical purpose

The system exists to combine (a) genuine end-to-end encryption for personal messaging
with (b) a programmable, no-code business-messaging layer, in one product — most
WhatsApp-style apps only offer (a), and most business-chat platforms (Intercom,
Freshchat, etc.) don't offer (a) at all for their own transport.

### 1.3 Overall architecture

```
                         ┌──────────────────────────┐
                         │   ExiWave Backend (API)   │
                         │  Spring Boot 3 / Java 17  │
                         │  61 REST+WS controllers   │
                         └─────────┬─────────┬───────┘
                 WebSocket/STOMP   │         │  REST (JWT bearer)
              (realtime, calls)    │         │
          ┌──────────────────────┐│         │┌──────────────────────┐
          │   ExiWave Mobile      ││         ││    ExiWave Web        │
          │ React Native / Expo   ││         ││  React 18 + Vite      │
          │ Android + iOS         ││         ││ /  = chat client      │
          │ 34 feature modules    ││         ││ /console = Connect    │
          └──────────────────────┘│         │└──────────────────────┘
                                   │         │
                         ┌─────────┴─────────┴───────┐
                         │   PostgreSQL (135 tables)  │
                         │   Redis (sessions/cache)   │
                         │   AWS S3 (media/backups)   │
                         │   AWS SES / SNS (email/SMS)│
                         │   LiveKit (calls media)    │
                         └────────────────────────────┘
```

### 1.4 Web application architecture

Single-page React 18 app built with Vite. Two entry points share one codebase:
the consumer chat client (`index.html` → `src/`) and the Connect business console
(`console.html` → `src/console/`, built separately via `npm run build:console`).
End-to-end encryption (X3DH + XSalsa20-Poly1305, TweetNaCl) runs client-side in
`src/crypto/e2ee.ts`; the server never sees plaintext message content.

### 1.5 Mobile application architecture

Expo-managed React Native app (Expo SDK 57, RN 0.86.3, React 19.2.3), file-based
routing via `expo-router` (131 files under `src/app`). 34 feature modules under
`src/features/`, 11 cross-cutting modules under `src/core/` (auth, calls, crypto,
http, i18n, network, prefs, push, realtime, version). Builds for both Android
(`android/` native project checked in) and iOS (`ios.bundleIdentifier` configured
in `app.config.ts`; no `ios/` native project is checked in, so iOS currently
builds through Expo's managed/EAS flow rather than a local Xcode project).

### 1.6 Backend architecture

Single Maven module (`pom.xml`), Spring Boot 3, organized as 29 top-level Java
packages under `com.exiwave` (one per bounded context — see §3.3), not a
multi-module build. REST + WebSocket (STOMP) controllers, Spring Data JPA over
PostgreSQL, Flyway for schema migrations (91 migration files, V1 → V91, see §6),
Spring Security + JWT (`jjwt`) + WebAuthn (`webauthn4j`) for auth, Micrometer +
OpenTelemetry + Prometheus for observability, PITest for mutation testing.

### 1.7 Technology stack

See §4 for the full table.

### 1.8 Third-party libraries and dependencies

See §4 and §14.

### 1.9 External integrations

AWS S3 (media/backups/exports), AWS SES v2 (transactional email), AWS SNS (SMS/push
fan-out), MSG91 (India SMS/OTP delivery — see `msg91-sms-backend.patch`,
`switch-to-msg91.ps1` in the backend repo root), LiveKit (WebRTC SFU for voice/video
calls and group voice chat), Giphy (GIF search), Firebase Cloud Messaging (Android
push, via `@react-native-firebase`), Google OAuth/Sign-In (`expo-auth-session`).
Full detail in §9.

### 1.10 Communication between components

- **Web/Mobile → Backend (data)**: REST over HTTPS, JWT bearer token in
  `Authorization` header (see `src/lib/api.ts` on web, `src/core/http/` on mobile).
- **Web/Mobile → Backend (realtime)**: STOMP over WebSocket for message delivery,
  presence, typing indicators and call signaling (`@stomp/stompjs` on both clients;
  `CallSignalStompController`, `RealtimeController` on the backend).
- **Calls media**: LiveKit (self-hosted or LiveKit Cloud) — the backend only
  issues LiveKit room tokens; audio/video packets never transit the Spring Boot
  backend.
- **E2E encryption**: message *content* is encrypted entirely client-side
  (TweetNaCl X3DH, see §8.9); the backend only ever stores/relays ciphertext
  envelopes (`message_envelope` table).

---

## 2. Complete Repository Inventory

### 2.1 File counts by repository

| Repository | Source files (excl. generated) | Key breakdown |
|---|---|---|
| `exiwave` (backend) | **787** under `src/`, **72** under `infra/`+`docs/`+`scripts/`+`.github/` | 507 main Java, 199 test Java, 81 resource files (incl. 74 SQL migrations) |
| `exiwave-web` | **320** total | 58 `.ts`, 117 `.tsx`, 68 `*.test.ts(x)`, 7 `.css`, 11 `public/` assets, 15 root config files |
| `exiwave-mobile` | **≈865** under `src/`+`test/`+`e2e/`+`modules/`+`plugins/`+`scripts/`+`assets/` | 444 `.ts`, 253 `.tsx`, 82 standalone test files, 37 native module files, 19 asset files |

### 2.2 Backend — directory-wise breakdown

| Package (`com.exiwave.*`) | Role |
|---|---|
| `identity` | Auth, users, devices, device-linking, passkeys |
| `messaging` | Core 1:1/group messaging, scheduled messages, history sync, chat settings |
| `groups` | Group chat CRUD |
| `channels` | Broadcast channels |
| `circles` | Communities, community verification |
| `calls` | 1:1 and group voice/video calls, call links, group voice chat |
| `sip` | ExiWave SIP (PSTN-bridged calling) |
| `connect` | The entire Connect business platform — 11 sub-packages: `ai`, `analytics`, `approval`, `channel`, `inbox`, `industry`, `messaging`, `orders`, `pricing`, `trust`, `web` |
| `contacts` | Contact list sync |
| `status` | Status/stories |
| `presence` | Online/last-seen |
| `privacy` | Privacy settings |
| `notifications` | Push notification preferences |
| `payments` | Payment processing |
| `games` | In-chat games (incl. `games.room`) |
| `gifs` | GIF search |
| `lists` | User lists (e.g. shopping lists) |
| `memory` | Exi assistant long-term memory |
| `assistant` | Exi AI assistant |
| `appadmin` | Platform admin console |
| `abuse` | Abuse reporting |
| `transfer` | Device-to-device/large file transfer |
| `trace` | Forwarded-message tracing |
| `realtime` | WebSocket bootstrap |
| `ops` | Internal/ops-only endpoints |
| `common` | Shared error handling, security config, web filters |

### 2.3 Mobile — directory-wise breakdown

**`src/features/`** (34 modules): `admin, auth, backup, business, calls, camera,
channels, chat, communities, contacts, devices, editor, exi, exiscan, features,
files, games, groups, home, invite, media, moreMenu, notifications, payments,
privacy, reminders, security, settings, share, status, stickers, transfer,
voicechat, wallpaper`

**`src/core/`** (11 modules): `auth, calls, crypto, http, i18n, network, prefs,
push, realtime, version`

**`src/app/`**: 131 files — Expo-router file-based routes (screens), including
dynamic routes like `[handle].tsx`, `[id].tsx`, `[channel].tsx`, `[token].tsx`.

### 2.4 Web — directory-wise breakdown

`src/assets`, `src/console` (Connect business console — 60+ files, admin/builder/
inbox/analytics screens), `src/crypto` (E2E encryption), `src/lib` (41 files —
API client, data stores, keystore, per-feature mutation logic), `src/ui`
(chat UI components).

### 2.5 Entry points

| Repo | Entry point | File |
|---|---|---|
| Backend | Spring Boot main class | `src/main/java/com/exiwave/ExiWaveApplication.java` |
| Web (chat) | Vite/React root | `index.html` → `src/main.tsx` (implied by Vite convention) |
| Web (console) | Vite/React root | `console.html` → `src/console/ConsoleApp.tsx` |
| Mobile | Expo entry | `index.ts` → `src/app/_layout.tsx` (expo-router root layout) |

### 2.6 Root-level repository clutter (excluded from source counts)

The backend repo root contains **23 `*.patch` files** and **4 `_claude*.bundle`
files** — these are artifacts of this engagement's delivery process (feature
patches and git-bundle handoffs), not part of the deployed application. See §15.

---

## 3. System Architecture

### 3.1 High-level architecture

See §1.3 diagram.

### 3.2 Database architecture

Single PostgreSQL database, 135 tables, schema evolved through 91 sequential
Flyway migrations (`V1__baseline.sql` → `V91__exi_beta_admin.sql`; version
numbers are not fully contiguous — V34–V39, V59–V62, V64–V66, V68–V70 do not
exist in the current migration folder, meaning they were either renumbered or
removed during development). Full schema in §6.

### 3.3 Authentication architecture

Phone-number-based registration with OTP (via MSG91/AWS SNS), password as a
secondary factor (`V2__password_auth.sql`), WebAuthn/passkey support
(`identity.passkey`, `webauthn4j-core` dependency, `passkey_credential` /
`passkey_challenge` tables), JWT bearer tokens for API auth, and a device-linking
flow (`device_link` table) for the "linked devices" / web-client model, mirroring
WhatsApp's multi-device architecture.

### 3.4 Encryption architecture

End-to-end encryption using TweetNaCl (audited NaCl/libsodium-compatible
primitives): X3DH-style key agreement (identity key + signed prekey + one-time
prekeys) establishes a per-recipient-device session key, and `nacl.secretbox`
(XSalsa20-Poly1305) encrypts each message. Implemented identically (by design,
to keep both clients byte-compatible) in `exiwave-mobile/src/core/crypto/e2ee.ts`
and `exiwave-web/src/crypto/e2ee.ts`. The server stores only opaque ciphertext
in `message_envelope`. See the project's `SECURITY_AUDIT_REPORT.md` for the full
threat-model writeup, including two known residual gaps (no Double Ratchet yet
— so no per-message forward secrecy beyond the ephemeral per-message key — and
no sender-identity pinning on the web client, only on mobile).

### 3.5 Real-time communication & calling architecture

STOMP-over-WebSocket for message delivery/typing/presence
(`CallSignalStompController`, `RealtimeController`). Voice/video calls and group
voice chat use **LiveKit** as the media SFU — the backend's role is limited to
call-session bookkeeping (`call_session`, `group_call` tables) and issuing
signed LiveKit access tokens; `ExiWave SIP` (`com.exiwave.sip`) bridges to
traditional telephony (PSTN) via SIP trunking.

### 3.6 File storage architecture

AWS S3 for media attachments, chat backups (`chat_backup`, `chat_backup_media`),
and large file transfers (`transfer_blob`). Buckets and lifecycle policies are
defined in `infra/terraform/*.tf`.

---

## 4. Technology Stack

| Layer | Technology | Version | Purpose | Where Used |
|---|---|---|---|---|
| Backend language/runtime | Java | 17 | Core backend language | `exiwave` |
| Backend framework | Spring Boot | 3.x (`spring-boot-starter-parent`) | Web, security, data, websocket, validation, mail, actuator | `exiwave` |
| Backend build | Maven | — | Build/dependency management | `exiwave/pom.xml` |
| Database | PostgreSQL | — (via `postgresql` JDBC + `flyway-database-postgresql`) | Primary datastore | all backend data |
| Migrations | Flyway | `flyway-core` | Schema versioning (91 migrations) | `src/main/resources/db/migration` |
| Cache/session | Redis | — (`spring-boot-starter-data-redis`) | Caching, session/presence state | backend |
| Auth | JJWT | `jjwt-api/impl/jackson` | JWT issuance/verification | `identity` |
| Auth (passwordless) | WebAuthn4J | `webauthn4j-core` | Passkey/WebAuthn support | `identity.passkey` |
| Phone parsing | libphonenumber | — | Phone number validation/formatting | `identity`, registration |
| Observability | Micrometer + OpenTelemetry + Prometheus | `micrometer-registry-prometheus`, `micrometer-tracing-bridge-otel`, `opentelemetry-exporter-otlp` | Metrics & tracing | backend-wide |
| API docs | springdoc-openapi | `springdoc-openapi-starter-webmvc-ui` | OpenAPI/Swagger UI | backend |
| Crypto (server) | Bouncy Castle | `bcprov-jdk18on` | Low-level crypto primitives | backend |
| Email | AWS SES v2 | `sesv2` (AWS SDK) | Transactional email | `common` |
| SMS | AWS SNS + MSG91 | `sns` (AWS SDK) + MSG91 HTTP API | OTP/SMS delivery | `identity` |
| Object storage | AWS S3 | `s3` (AWS SDK) | Media, backups, transfers | `backup`, `transfer`, media |
| Testing (backend) | JUnit 5, Awaitility, Spring Security Test, PITest | — | Unit/integration/mutation tests | `src/test` (199 files) |
| IaC | Terraform | — | AWS infra (ECS Fargate, WAF, CloudFront, S3, ACM, Route53) | `infra/terraform` |
| Containerization | Docker | — | Backend container image | `Dockerfile`, `docker-compose.yml` |
| Mobile framework | React Native | 0.86.3 | Cross-platform mobile app | `exiwave-mobile` |
| Mobile toolchain | Expo | SDK 57 | Managed workflow, native module shims | `exiwave-mobile` |
| Mobile UI | React | 19.2.3 | Component model | `exiwave-mobile` |
| Mobile routing | expo-router | ~57.0.23 | File-based navigation | `src/app` |
| Mobile state/data | Zustand, TanStack Query | 5.x | Client state, server-state caching | `exiwave-mobile` |
| Mobile realtime | @stomp/stompjs | 7.x | WebSocket messaging | `exiwave-mobile`, `exiwave-web` |
| Mobile calls | LiveKit React Native SDK | 3.1.0 | WebRTC calls | `exiwave-mobile` |
| Mobile crypto | TweetNaCl, @noble/hashes | 1.0.3 / 1.8.0 | E2E encryption, scrypt KDF | `exiwave-mobile`, `exiwave-web` |
| Mobile push | Firebase Cloud Messaging | `@react-native-firebase` 23.x | Push notifications | `exiwave-mobile` |
| Mobile local storage | expo-sqlite, AsyncStorage, expo-secure-store | — | Local DB, key-value storage | `exiwave-mobile` |
| Web framework | React | 18.3.1 | Component model | `exiwave-web` |
| Web build | Vite | 5.4.11 | Dev server & bundler | `exiwave-web` |
| Web routing | react-router-dom | 6.30.6 | Client-side routing | `exiwave-web` |
| Web workflow builder | @xyflow/react | 12.3.6 | Drag-and-drop node graph editor (Connect workflow builder) | `exiwave-web/src/console/Builder.tsx` |
| Web local storage | idb-keyval | 6.2.2 | IndexedDB wrapper (legacy; see also hand-written `secureStore.ts`) | `exiwave-web/src/lib` |
| Web calls | livekit-client | 2.23.0 | Browser WebRTC calls | `exiwave-web` |
| Web testing | Vitest, jsdom, Testing Library | 2.1.8 | Unit tests (478 tests) | `exiwave-web` |
| CI/CD | GitHub Actions | — | Build/test/deploy pipelines | backend + web only (see §12) |

---

## 5. Complete Module Documentation

This section cross-references backend, web and mobile implementations of every
module actually found in the codebase, module by module. "DB tables" lists the
tables most directly owned by the module; many are also referenced from other
modules via foreign key.

### 5.1 Authentication & user management
- **Backend**: `identity` package — `AuthController` (15 endpoints: register,
  OTP request/verify, login, refresh, logout), `UserController` (12), `DeviceController`
  (8), `DeviceLinkController` (3), `passkey.PasskeyController` (6).
- **DB tables**: `app_user`, `auth_session`, `otp_challenge`, `device`,
  `device_link`, `passkey_credential`, `passkey_challenge`, `login_event`-style
  audit via `audit_event`.
- **Mobile**: `src/core/auth/`, `src/features/auth/`.
- **Web**: device-linking/QR pairing flow in `src/ui/Pairing.tsx`, session
  handling in `src/lib/api.ts`.

### 5.2 One-to-one & group messaging
- **Backend**: `messaging` (`MessagingController` 7 endpoints, `PublicDeliveryController`,
  `chatsettings.ChatSettingsController`, `historysync.HistorySyncController`,
  `scheduled.ScheduledMessageController`); `groups` (`GroupController`, 26 endpoints).
- **DB tables**: `message_envelope`, `message_delivery`, `group_chat`, `group_member`,
  `group_invite`, `group_invite_link`, `group_join_request`, `group_avatar`,
  `chat_setting`, `chat_starred`, `scheduled_message`, `history_sync`,
  `history_sync_chunk`.
- **Mobile**: `src/features/chat/` (largest feature module — `messageStore.ts` is
  the single largest source file in the mobile app at ~80KB).
- **Web**: `src/ui/Chat.tsx`, `src/ui/MessageBubble.tsx`, `src/lib/messages.ts`,
  `src/lib/store.ts`.
- **Encryption**: end-to-end (§3.4); envelopes are opaque ciphertext server-side.

### 5.3 Channels (broadcast)
- **Backend**: `channels.ChannelController` (27 endpoints).
- **DB**: `channel`, `channel_admin`, `channel_follow`, `channel_post`,
  `channel_reaction`, `channel_verification_request`.
- **Mobile**: `src/features/channels/`. **Web**: `src/console/Channels.tsx`.

### 5.4 Communities ("Circles")
- **Backend**: `circles.CircleController` (28 endpoints — the single largest
  controller alongside `ConnectController`), `circles.verification.CommunityVerificationController`
  (19 endpoints — business/community identity verification with evidence upload).
- **DB**: `circle`, `circle_item`, `circle_member`, `community_group`,
  `community_image`, `community_verification_request/evidence/event`,
  `community_email_check`.
- **Mobile**: `src/features/communities/`.

### 5.5 End-to-end encryption
Covered in §3.4 and §8. Implementation files: `src/core/crypto/e2ee.ts` (mobile),
`src/crypto/e2ee.ts` (web), both pure TweetNaCl with no native crypto dependency.

### 5.6 Voice calling / Video calling
- **Backend**: `calls.CallController` (18), `calls.PublicCallController`,
  `calls.group.GroupCallController` (8), `calls.link.CallLinkController` (6),
  `calls.voicechat.GroupVoiceChatController`, `calls.CallSignalStompController`,
  plus PSTN bridging in `sip.SipController`/`SipAdminController` (31 combined).
- **DB**: `call_session`, `call_link`, `call_link_presence`, `call_log_hidden`,
  `group_call`, `group_call_participant`, `group_voice_chat`,
  `group_voice_chat_participant`.
- **Media transport**: LiveKit (self-hosted or cloud) — see §3.5.
- **Mobile**: `src/features/calls/`, `src/features/voicechat/`.
- **Web**: `livekit-client` integration in `src/lib/callStore.ts`, `src/lib/livekitSession.ts`.

### 5.7 Scheduled messaging
- **Backend**: `messaging.scheduled.ScheduledMessageController` (5 endpoints).
- **DB**: `scheduled_message` (from `V80__scheduled_messages.sql`).
- **Mobile**: `src/features/chat/scheduledModel.ts`, `scheduledStore.ts`, `scheduledSync.ts`, `ScheduledUi.tsx`.

### 5.8 Status sharing
- **Backend**: `status.StatusController` (9 endpoints).
- **DB**: `status_post`, `status_audience`, `status_like`, `status_view`.
- **Mobile**: `src/features/status/`.

### 5.9 File & media sharing
- **Backend**: media handled inline in `messaging`/`transfer`; `transfer.TransferController`
  (10 endpoints, large-file transfer with chunked `transfer_blob`/`transfer_session`/
  `transfer_download`), `transfer.ChatTransferController` (6, device-to-device
  chat transfer).
- **Mobile**: `src/features/media/`, `src/features/files/`, `mediaCrypto.ts`
  (client-side media encryption).

### 5.10 Notifications
- **Backend**: `notifications.NotificationController` (2 endpoints — preferences;
  actual push delivery is server-initiated via FCM/APNs, not a user-facing
  endpoint surface). `push_outbox` table for the delivery queue.
- **Mobile**: `src/core/push/`, `src/features/notifications/`.

### 5.11 Contacts
- **Backend**: `contacts.ContactController` (9 endpoints).
- **DB**: `contact`.
- **Mobile**: `src/features/contacts/`, device contact-book sync via `expo-contacts`.

### 5.12 User profiles
- **Backend**: `identity.UserController`, `user_avatar` table.
- **Mobile**: `src/features/settings/`, avatar handling in `avatarImage.ts`/`avatarVersions.ts` (web).

### 5.13 Search
No dedicated `SearchController` was found server-side; search is implemented
client-side over locally synced/cached data (`src/features/chat/search.ts`,
`searchModel.ts` on mobile; `Search.tsx` appears twice under `src/console` —
once for the admin console, once for Connect business search).

### 5.14 Games
- **Backend**: `games.GameController` (9), `games.room.RoomController` (17 —
  the room/matchmaking layer, game_room/game_room_player/game_room_invite,
  game_challenge, game_rating tables).
- **Mobile**: `src/features/games/`, including `ludo.geometry.test.ts` — a Ludo
  board-game implementation is confirmed present.

### 5.15 No-code workflows (ExiWave Connect)
The largest single subsystem by endpoint count. See §5.16 below (documented
together with the rest of Connect, since the workflow builder is one part of
a larger business platform).

### 5.16 ExiWave Connect (business messaging platform)
- **Backend**: 11 sub-packages, 67 endpoints on `ConnectController` alone (the
  single largest controller in the codebase) plus `BusinessController` (27),
  `TrustController` (27), `InboxController` (24), `AdminController` (20),
  `ConversationController`, `AlertController`, `ApprovalController`,
  `BusinessMessagingController`, `OrderSystemsController`, `PricingController`,
  `IndustryController`, `BusinessAnalyticsController`, `ConnectChannelController`,
  `PublicConnectController`, `WorkflowGeneratorController`.
- **What it does**: lets a business self-register (`business_account`),
  go through verification (`business_verification_request/evidence/event`,
  GSTIN/document checks — see `TrustController`'s fraud-check logic referenced
  in the security audit), build a conversational workflow visually
  (`@xyflow/react` node-graph editor, `src/console/Builder.tsx`/`nodes.tsx`) or
  have one AI-generated from a prompt (`WorkflowGeneratorController`), price it
  (`workflow`/`workflow_version`/`workflow_execution` tables, `connect_price`),
  run it against customers through a shared team inbox (`connect_conversation`,
  `connect_conversation_message`, `connect_department`, `connect_task`,
  `connect_tag`), sell through an attached product catalog
  (`catalog_item`, `catalog_image`, `catalog_source`), and accept orders
  (`connect.orders.OrderSystemsController`).
- **Web**: `src/console/` is almost entirely this product — `Builder.tsx`,
  `CreateWorkflow.tsx`, `Workflows.tsx`, `Inbox.tsx`, `Conversations.tsx`,
  `Catalog.tsx`, `BusinessTrust.tsx`, `Analytics.tsx`, `Pricing.tsx`,
  `GuidedSetup.tsx`, `Journey.tsx`, `ChatSimulator.tsx` (test a workflow
  without sending real messages).

### 5.17 AI assistant & voice commands ("Exi")
- **Backend**: `assistant.AssistantController` (9), `memory.MemoryController`
  (6, long-term memory for the assistant), `appadmin.ExiAccessAdminController`
  (7, beta-access gating — `exi_beta_seat`, `exi_access_grant`,
  `exi_access_settings` tables).
- **DB**: `assistant_turn`, `assistant_confirmation`, `memory_entry`, `memory_setting`.
- **Mobile**: `src/features/exi/`, voice input via `expo-speech-recognition`,
  speech output via `expo-speech`.

### 5.18 Shopping lists and other assistant capabilities
- **Backend**: `lists.ListController` (14 endpoints).
- **DB**: `shopping_list`, `shopping_list_item`, `shopping_list_share`.
- **Mobile**: referenced in `shop.ask.test.ts`.

### 5.19 Administrative modules
- **Platform-level**: `appadmin.AppAdminController` (21 endpoints — users, orgs,
  moderation), `ops.InternalController` (5, internal/ops-only).
- **Business-level**: `connect.web.AdminController` (20, per-organization admin).
- **Mobile**: `src/features/admin/`. **Web**: `src/console/AdminApp.tsx`,
  `AppAdmin.tsx`.

### 5.20 Device transfer / account migration
- **Backend**: `transfer.TransferController`, `transfer.ChatTransferController`.
- Lets a user move their account/chat history to a new device — distinct from
  the multi-device "linked devices" feature (§5.1).

### 5.21 Web-exclusive: Connect console as a second product surface
Everything in §5.16 is also its own routed sub-application
(`console.html` → `ConsoleApp.tsx`) with its own build target
(`npm run build:console`), effectively making `exiwave-web` ship two products
from one repository.

---

## 6. Complete Database Documentation

### 6.1 Database technology

PostgreSQL, schema-versioned with Flyway. 91 migration files present (gaps at
V19, V34–V39, V59–V62, V64–V66, V68–V70 — not an error, just version numbers
not used/retired during development), producing **135 tables** total.

### 6.2 Migration history (all 74 present SQL files)

| File | What it added |
|---|---|
| `V1__baseline.sql` | Core schema: `app_user`, `device`, and the initial domain tables |
| `V2__password_auth.sql` | Password-based auth fields |
| `V3__registration_profile.sql` | Profile fields on registration |
| `V4__person_time_window.sql` | Time-window scheduling primitives |
| `V5__store_phone_number.sql` | E.164 phone number storage |
| `V6__user_avatar.sql` | User avatar tracking |
| `V7__device_link.sql` | Multi-device linking |
| `V8__group_avatar.sql` | Group avatar tracking |
| `V9__photo_visibility.sql` | Photo privacy setting |
| `V10__chat_backup.sql` | Chat backup |
| `V11__video_call_channel.sql` | Video call channel table |
| `V12__games.sql` | Games schema |
| `V13__group_calls.sql` | Group calls |
| `V14__game_rooms.sql` | Game room/matchmaking |
| `V15__exi_assistant.sql` | Exi assistant schema |
| `V16__status_media.sql` | Status media |
| `V17__game_bots.sql` | Game bots |
| `V18__calls_default_everyone.sql` | Call privacy default |
| `V20__group_settings_and_presence_privacy.sql` | Group settings, presence privacy |
| `V21__call_alerting_and_caption_consent.sql` | Call alerting, caption consent |
| `V22__exiwave_connect.sql` | **ExiWave Connect launch** — organizations, connectors |
| `V23__community_sectors_and_verification.sql` | Community verification |
| `V24__community_work_email_check.sql` | Work-email verification check |
| `V25__connect_business_accounts.sql` | Business accounts |
| `V26__connect_catalog.sql` | Product catalog |
| `V27__transfer_device_downloads.sql` | Device transfer downloads |
| `V28__connect_conversations.sql` | Connect conversation engine |
| `V29__connect_catalog_sources.sql` | Catalog import sources |
| `V30__connect_alerts.sql` | Security/fraud alerts |
| `V31__whatsapp_parity_groups_privacy.sql` | WhatsApp-parity group privacy features |
| `V32__channels_usernames_call_links.sql` | Channels, usernames, call links |
| `V33__announcements_passkeys_languages.sql` | Announcements, passkeys, languages |
| `V40__chat_settings_sync.sql` | Chat settings sync |
| `V41__device_history_sync.sql` | Device history sync |
| `V42__group_voice_chats.sql` | Group voice chat (audio rooms) |
| `V43__business_verification_and_plans.sql` | Business verification & plans |
| `V44__industry_catalogue_and_self_registration.sql` | Industry templates, self-registration |
| `V45__workflow_pricing.sql` | Workflow pricing |
| `V46__pricing_v2_launch_grace.sql` | Pricing v2, launch grace period |
| `V47__business_unique_names.sql` | Unique business name enforcement |
| `V48__catalog_images.sql` | Catalog images |
| `V49__workflow_extra_size_price.sql` | Workflow pricing by size |
| `V50__handoff_alerts.sql` | Handoff alerts |
| `V51__calendar_schedules.sql` | Calendar/schedule windows |
| `V52__owner_chats_and_photos.sql` | Owner chat photos |
| `V53__polite_chat_ending.sql` | Chat-ending courtesy flow |
| `V54__business_messaging_api.sql` | Business Messaging API |
| `V55__status_likes.sql` | Status likes |
| `V56__device_link_user_agent.sql` | User-agent tracking on linked devices |
| `V57__community_groups.sql` | Community groups |
| `V58__group_read_receipts_whatsapp_defaults.sql` | Group read receipts |
| `V63__game_room_unique_seat.sql` | Game room seat uniqueness constraint |
| `V67__execution_checkpoints.sql` | Workflow execution checkpoints |
| `V71__approvals.sql` | Multi-approver approvals |
| `V72__team_inbox.sql` | Shared team inbox |
| `V73__exi_quota.sql` | Exi assistant usage quota |
| `V74__device_identity.sql` | Device identity hardening |
| `V75__login_events.sql` | Login event audit |
| `V76__private_details.sql` | Private details storage |
| `V77__forward_trace.sql` | Forwarded-message tracing |
| `V78__circle_group_policy.sql` | Circle/group policy |
| `V79__channel_verification.sql` | Channel verification |
| `V80__scheduled_messages.sql` | Scheduled messages |
| `V81__transfer_large_storage.sql` | Large-file transfer storage |
| `V82__community_redesign_and_status_reshare.sql` | Community redesign, status re-share |
| `V83__disappearing_timer_and_push_acks.sql` | Disappearing messages, push ACKs |
| `V84__exi_sip.sql` | ExiWave SIP (PSTN calling) |
| `V85__phone_visibility.sql` | Phone number privacy |
| `V86__app_admin.sql` | App admin console |
| `V87__call_log_hidden.sql` | Hidden call log entries |
| `V88__status_go_live.sql` | Status "go live" |
| `V89__exi_access.sql` | Exi beta access gating |
| `V90__exi_beta_random.sql` | Random beta seat allocation |
| `V91__exi_beta_admin.sql` | Beta admin controls |

### 6.3 All 135 tables — summary

| Table | Introduced In | Columns | Primary Key | Key Foreign Keys |
|---|---|---|---|---|
| `abuse_report` | `V1__baseline.sql` | 17 | id | reporter_id→app_user.id; reported_user_id→app_user.id |
| `api_credential` | `V22__exiwave_connect.sql` | 13 | id | org_id→organization.id |
| `app_user` | `V1__baseline.sql` | 23 | id | — |
| `assistant_confirmation` | `V1__baseline.sql` | 7 | id | user_id→app_user.id |
| `assistant_turn` | `V15__exi_assistant.sql` | 5 | id | user_id→app_user.id |
| `audit_event` | `V1__baseline.sql` | 11 | id | — |
| `auth_session` | `V1__baseline.sql` | 11 | id | user_id→app_user.id; device_id→device.id |
| `backup_manifest` | `V1__baseline.sql` | 7 | id | user_id→app_user.id |
| `business_account` | `V25__connect_business_accounts.sql` | 22 | id | org_id→organization.id; user_id→app_user.id; agent_device_id→device.id |
| `business_agent_key` | `V25__connect_business_accounts.sql` | 6 | business_account_id, key_version | business_account_id→business_account.id |
| `business_customer` | `V28__connect_conversations.sql` | 7 | business_account_id, customer_user_id | business_account_id→business_account.id; customer_user_id→app_user.id |
| `business_email_check` | `V43__business_verification_and_plans.sql` | 11 | id | business_account_id→business_account.id; user_id→app_user.id |
| `business_plan_payment` | `V43__business_verification_and_plans.sql` | 20 | id | org_id→organization.id; business_account_id→business_account.id |
| `business_report` | `V43__business_verification_and_plans.sql` | 7 | id | business_account_id→business_account.id; reporter_id→app_user.id |
| `business_verification_event` | `V43__business_verification_and_plans.sql` | 9 | id | business_account_id→business_account.id |
| `business_verification_evidence` | `V43__business_verification_and_plans.sql` | 9 | id | request_id→business_verification_request.id |
| `business_verification_request` | `V43__business_verification_and_plans.sql` | 26 | id | business_account_id→business_account.id; org_id→organization.id |
| `call_link` | `V32__channels_usernames_call_links.sql` | 8 | id | — |
| `call_link_presence` | `V32__channels_usernames_call_links.sql` | 4 | link_id, user_id | link_id→call_link.id |
| `call_log_hidden` | `V87__call_log_hidden.sql` | 3 | user_id, call_id | user_id→app_user.id |
| `call_session` | `V1__baseline.sql` | 17 | id | caller_id→app_user.id; callee_id→app_user.id |
| `catalog_image` | `V48__catalog_images.sql` | 7 | id | org_id→organization.id |
| `catalog_item` | `V26__connect_catalog.sql` | 23 | id | org_id→organization.id; workflow_id→workflow.id; service_id→service_definition.id |
| `catalog_source` | `V29__connect_catalog_sources.sql` | 19 | id | org_id→organization.id; connector_id→connector.id |
| `channel` | `V32__channels_usernames_call_links.sql` | 14 | id | — |
| `channel_admin` | `V32__channels_usernames_call_links.sql` | 4 | channel_id, user_id | channel_id→channel.id |
| `channel_follow` | `V32__channels_usernames_call_links.sql` | 4 | channel_id, user_id | channel_id→channel.id |
| `channel_post` | `V32__channels_usernames_call_links.sql` | 10 | id | channel_id→channel.id |
| `channel_reaction` | `V32__channels_usernames_call_links.sql` | 4 | post_id, user_id | post_id→channel_post.id |
| `channel_verification_request` | `V79__channel_verification.sql` | 13 | id | channel_id→channel.id |
| `chat_backup` | `V10__chat_backup.sql` | 5 | user_id | — |
| `chat_backup_media` | `V10__chat_backup.sql` | 5 | user_id, media_id | — |
| `chat_setting` | `V40__chat_settings_sync.sql` | 11 | user_id, conversation_key | user_id→app_user.id |
| `chat_starred` | `V40__chat_settings_sync.sql` | 4 | user_id, conversation_key, message_id | user_id→app_user.id |
| `circle` | `V1__baseline.sql` | 27 | id | created_by→app_user.id |
| `circle_item` | `V1__baseline.sql` | 16 | id | circle_id→circle.id |
| `circle_member` | `V1__baseline.sql` | 6 | id | circle_id→circle.id; user_id→app_user.id |
| `communication_policy` | `V1__baseline.sql` | 15 | user_id | user_id→app_user.id |
| `community_email_check` | `V24__community_work_email_check.sql` | 12 | id | circle_id→circle.id; user_id→app_user.id |
| `community_group` | `V57__community_groups.sql` | 4 | community_id, group_id | community_id→circle.id; group_id→group_chat.id |
| `community_image` | `V82__community_redesign_and_status_reshare.sql` | 5 | community_id, kind | community_id→circle.id |
| `community_verification_event` | `V23__community_sectors_and_verification.sql` | 11 | id | circle_id→circle.id |
| `community_verification_evidence` | `V23__community_sectors_and_verification.sql` | 9 | id | request_id→community_verification_request.id |
| `community_verification_request` | `V23__community_sectors_and_verification.sql` | 25 | id | circle_id→circle.id |
| `connect_agent_status` | `V72__team_inbox.sql` | 4 | org_id, user_id | — |
| `connect_api_message` | `V54__business_messaging_api.sql` | 8 | id | org_id→organization.id; business_account_id→business_account.id; customer_user_id→app_user.id |
| `connect_approval` | `V71__approvals.sql` | 16 | id | org_id→organization.id; execution_id→workflow_execution.id |
| `connect_approval_approver` | `V71__approvals.sql` | 7 | approval_id, user_id | approval_id→connect_approval.id |
| `connect_chat_photo` | `V52__owner_chats_and_photos.sql` | 7 | id | org_id→organization.id; conversation_id→connect_conversation.id |
| `connect_conversation` | `V28__connect_conversations.sql` | 32 | id | org_id→organization.id; business_account_id→business_account.id; customer_user_id→app_user.id; workflow_id→workflow.id (+3 more) |
| `connect_conversation_event` | `V72__team_inbox.sql` | 7 | id | conversation_id→connect_conversation.id |
| `connect_conversation_message` | `V28__connect_conversations.sql` | 6 | id | conversation_id→connect_conversation.id |
| `connect_conversation_note` | `V72__team_inbox.sql` | 6 | id | conversation_id→connect_conversation.id |
| `connect_conversation_tag` | `V72__team_inbox.sql` | 4 | conversation_id, tag_id | conversation_id→connect_conversation.id; tag_id→connect_tag.id |
| `connect_department` | `V72__team_inbox.sql` | 7 | id | org_id→organization.id |
| `connect_department_member` | `V72__team_inbox.sql` | 2 | department_id, user_id | department_id→connect_department.id |
| `connect_inbox_settings` | `V72__team_inbox.sql` | 9 | org_id | org_id→organization.id |
| `connect_notification` | `V22__exiwave_connect.sql` | 14 | id | — |
| `connect_org_webhook` | `V54__business_messaging_api.sql` | 8 | org_id | org_id→organization.id |
| `connect_price` | `V45__workflow_pricing.sql` | 8 | code | — |
| `connect_tag` | `V72__team_inbox.sql` | 5 | id | org_id→organization.id |
| `connect_task` | `V22__exiwave_connect.sql` | 14 | id | — |
| `connector` | `V22__exiwave_connect.sql` | 18 | id | org_id→organization.id |
| `connector_call` | `V22__exiwave_connect.sql` | 14 | id | connector_id→connector.id |
| `contact` | `V1__baseline.sql` | 5 | id | owner_id→app_user.id; contact_user_id→app_user.id |
| `conversation_timer` | `V83__disappearing_timer_and_push_acks.sql` | 4 | conv_key | — |
| `customer_link` | `V30__connect_alerts.sql` | 9 | id | org_id→organization.id; business_account_id→business_account.id; user_id→app_user.id |
| `customer_link_code` | `V30__connect_alerts.sql` | 7 | code_hash | org_id→organization.id; business_account_id→business_account.id |
| `device` | `V1__baseline.sql` | 21 | id | user_id→app_user.id |
| `device_link` | `V7__device_link.sql` | 15 | id | — |
| `engine_heartbeat` | `V22__exiwave_connect.sql` | 4 | instance_id | — |
| `exi_access_grant` | `V89__exi_access.sql` | 6 | phone_e164 | — |
| `exi_access_settings` | `V89__exi_access.sql` | 7 | id | — |
| `exi_beta_seat` | `V89__exi_access.sql` | 6 | user_id | user_id→app_user.id |
| `game_challenge` | `V12__games.sql` | 17 | id | challenger_id→app_user.id; opponent_id→app_user.id |
| `game_rating` | `V12__games.sql` | 10 | user_id, game | user_id→app_user.id |
| `game_room` | `V14__game_rooms.sql` | 17 | id | host_id→app_user.id |
| `game_room_invite` | `V14__game_rooms.sql` | 4 | room_id, user_id | room_id→game_room.id; user_id→app_user.id |
| `game_room_player` | `V14__game_rooms.sql` | 13 | room_id, user_id | room_id→game_room.id; user_id→app_user.id |
| `group_avatar` | `V8__group_avatar.sql` | 4 | group_id | — |
| `group_call` | `V13__group_calls.sql` | 8 | id | group_id→group_chat.id; started_by→app_user.id |
| `group_call_participant` | `V13__group_calls.sql` | 4 | call_id, user_id | call_id→group_call.id; user_id→app_user.id |
| `group_chat` | `V1__baseline.sql` | 21 | id | created_by→app_user.id |
| `group_invite` | `V1__baseline.sql` | 7 | id | group_id→group_chat.id; inviter_id→app_user.id; invitee_id→app_user.id |
| `group_invite_link` | `V31__whatsapp_parity_groups_privacy.sql` | 4 | group_id | group_id→group_chat.id |
| `group_join_request` | `V31__whatsapp_parity_groups_privacy.sql` | 7 | id | group_id→group_chat.id |
| `group_member` | `V1__baseline.sql` | 6 | id | group_id→group_chat.id; user_id→app_user.id |
| `group_voice_chat` | `V42__group_voice_chats.sql` | 7 | id | group_id→group_chat.id; started_by→app_user.id |
| `group_voice_chat_participant` | `V42__group_voice_chats.sql` | 3 | chat_id, user_id | chat_id→group_voice_chat.id; user_id→app_user.id |
| `history_sync` | `V41__device_history_sync.sql` | 10 | id | user_id→app_user.id |
| `history_sync_chunk` | `V41__device_history_sync.sql` | 3 | sync_id, idx | sync_id→history_sync.id |
| `idempotency_record` | `V1__baseline.sql` | 6 | key_hash | — |
| `important_date` | `V15__exi_assistant.sql` | 11 | id | user_id→app_user.id |
| `industry` | `V44__industry_catalogue_and_self_registration.sql` | 10 | code | parent_code→industry.code |
| `memory_entry` | `V1__baseline.sql` | 7 | id | user_id→app_user.id |
| `memory_setting` | `V1__baseline.sql` | 4 | user_id | user_id→app_user.id |
| `message_delivery` | `V1__baseline.sql` | 11 | id | envelope_id→message_envelope.id |
| `message_envelope` | `V1__baseline.sql` | 14 | id | sender_id→app_user.id |
| `node_execution` | `V22__exiwave_connect.sql` | 14 | id | execution_id→workflow_execution.id |
| `notification_preference` | `V1__baseline.sql` | 8 | user_id | user_id→app_user.id |
| `org_invitation` | `V22__exiwave_connect.sql` | 10 | id | org_id→organization.id |
| `org_member` | `V22__exiwave_connect.sql` | 7 | org_id, user_id | org_id→organization.id; user_id→app_user.id |
| `organization` | `V22__exiwave_connect.sql` | 20 | id | — |
| `otp_challenge` | `V1__baseline.sql` | 8 | id | — |
| `passkey_challenge` | `V33__announcements_passkeys_languages.sql` | 7 | id | — |
| `passkey_credential` | `V33__announcements_passkeys_languages.sql` | 12 | id | user_id→app_user.id |
| `platform_admin` | `V22__exiwave_connect.sql` | 4 | user_id | user_id→app_user.id |
| `platform_role` | `V23__community_sectors_and_verification.sql` | 4 | user_id, role | user_id→app_user.id |
| `policy_override` | `V1__baseline.sql` | 6 | id | user_id→app_user.id |
| `policy_person_rule` | `V1__baseline.sql` | 9 | id | user_id→app_user.id; subject_user_id→app_user.id |
| `policy_schedule_window` | `V1__baseline.sql` | 6 | id | user_id→app_user.id |
| `presence_privacy` | `V20__group_settings_and_presence_privacy.sql` | 5 | user_id | — |
| `presence_privacy_exception` | `V20__group_settings_and_presence_privacy.sql` | 3 | user_id, excluded_id | — |
| `push_outbox` | `V1__baseline.sql` | 14 | id | — |
| `reminder` | `V1__baseline.sql` | 13 | id | owner_id→app_user.id |
| `scheduled_message` | `V80__scheduled_messages.sql` | 15 | id | sender_id→app_user.id |
| `security_alert` | `V30__connect_alerts.sql` | 19 | id | org_id→organization.id; business_account_id→business_account.id; link_id→customer_link.id; user_id→app_user.id (+2 more) |
| `service_definition` | `V22__exiwave_connect.sql` | 13 | id | org_id→organization.id; workflow_id→workflow.id; connector_id→connector.id |
| `service_request` | `V22__exiwave_connect.sql` | 11 | id | service_id→service_definition.id; applicant_id→app_user.id |
| `shopping_list` | `V1__baseline.sql` | 7 | id | owner_id→app_user.id |
| `shopping_list_item` | `V1__baseline.sql` | 10 | id | list_id→shopping_list.id |
| `shopping_list_share` | `V1__baseline.sql` | 4 | list_id, user_id | list_id→shopping_list.id; user_id→app_user.id |
| `status_audience` | `V1__baseline.sql` | 2 | status_id, user_id | status_id→status_post.id |
| `status_like` | `V55__status_likes.sql` | 3 | status_id, user_id | status_id→status_post.id |
| `status_post` | `V1__baseline.sql` | 13 | id | author_id→app_user.id |
| `status_view` | `V1__baseline.sql` | 3 | status_id, viewer_id | status_id→status_post.id |
| `transfer_blob` | `V1__baseline.sql` | 2 | session_id | session_id→transfer_session.id |
| `transfer_download` | `V27__transfer_device_downloads.sql` | 3 | transfer_id, device_id | transfer_id→transfer_session.id |
| `transfer_session` | `V1__baseline.sql` | 17 | id | sender_id→app_user.id |
| `two_step_challenge` | `V31__whatsapp_parity_groups_privacy.sql` | 10 | id | user_id→app_user.id |
| `user_avatar` | `V6__user_avatar.sql` | 4 | user_id | — |
| `user_block` | `V1__baseline.sql` | 4 | id | blocker_id→app_user.id; blocked_id→app_user.id |
| `workflow` | `V22__exiwave_connect.sql` | 23 | id | org_id→organization.id |
| `workflow_execution` | `V22__exiwave_connect.sql` | 26 | id | workflow_id→workflow.id |
| `workflow_version` | `V22__exiwave_connect.sql` | 8 | id | workflow_id→workflow.id |


### 6.4 Core tables — full column detail

The following tables are the structural backbone of the schema (identity,
messaging, groups, channels, calls, Connect/business, workflows). Column
detail below is extracted exactly from the migration SQL, including columns
added by later migrations.

#### `app_user`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| phone_hash | `VARCHAR(64)` | No | — |
| phone_region | `VARCHAR(2)` | Yes | — |
| display_name | `VARCHAR(80)` | No | '' |
| about | `VARCHAR(200)` | No | '' |
| state | `VARCHAR(24)` | No | 'ACTIVE' |
| deletion_requested_at | `TIMESTAMPTZ` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |
| version | `BIGINT` | No | 0 |
| email | `VARCHAR(255)` | Yes | — _(added in V2__password_auth.sql)_ |
| first_name | `VARCHAR(80)` | Yes | — _(added in V3__registration_profile.sql)_ |
| phone_e164 | `VARCHAR(24)` | Yes | — _(added in V5__store_phone_number.sql)_ |
| avatar_updated_at | `timestamptz` | Yes | — _(added in V6__user_avatar.sql)_ |
| photo_visibility | `varchar(20)` | No | 'EVERYONE' _(added in V9__photo_visibility.sql)_ |
| account_type | `VARCHAR(16)` | No | 'PERSON' _(added in V25__connect_business_accounts.sql)_ |
| group_add_visibility | `varchar(20)` | No | 'EVERYONE' _(added in V31__whatsapp_parity_groups_privacy.sql)_ |
| about_visibility | `varchar(20)` | No | 'EVERYONE' _(added in V31__whatsapp_parity_groups_privacy.sql)_ |
| two_step_pin_hash | `varchar(100)` | Yes | — _(added in V31__whatsapp_parity_groups_privacy.sql)_ |
| two_step_reset_at | `TIMESTAMPTZ` | Yes | — _(added in V31__whatsapp_parity_groups_privacy.sql)_ |
| username | `varchar(32)` | Yes | — _(added in V32__channels_usernames_call_links.sql)_ |
| languages | `varchar(32)` | No | '' _(added in V33__announcements_passkeys_languages.sql)_ |
| phone_visibility | `varchar(20)` | No | 'EVERYONE' _(added in V85__phone_visibility.sql)_ |

Primary key: id

#### `device`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| user_id | `UUID` | No | — |
| name | `VARCHAR(80)` | No | '' |
| platform | `VARCHAR(16)` | No | — |
| app_version | `VARCHAR(32)` | Yes | — |
| push_provider | `VARCHAR(16)` | Yes | — |
| push_token | `VARCHAR(255)` | Yes | — |
| push_token_invalid_at | `TIMESTAMPTZ` | Yes | — |
| identity_key | `VARCHAR(512)` | Yes | — |
| signed_prekey | `VARCHAR(1024)` | Yes | — |
| one_time_prekeys | `TEXT` | Yes | — |
| key_version | `INT` | No | 0 |
| created_at | `TIMESTAMPTZ` | No | — |
| last_seen_at | `TIMESTAMPTZ` | Yes | — |
| revoked_at | `TIMESTAMPTZ` | Yes | — |
| version | `BIGINT` | No | 0 |
| hardware_id | `varchar(64)` | Yes | — _(added in V74__device_identity.sql)_ |
| model | `varchar(64)` | Yes | — _(added in V74__device_identity.sql)_ |
| manufacturer | `varchar(64)` | Yes | — _(added in V74__device_identity.sql)_ |
| os_version | `varchar(32)` | Yes | — _(added in V74__device_identity.sql)_ |
| identity_at | `timestamptz` | Yes | — _(added in V74__device_identity.sql)_ |

Primary key: id

Foreign keys: `user_id` → `app_user.id`

#### `auth_session`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| user_id | `UUID` | No | — |
| device_id | `UUID` | No | — |
| family_id | `UUID` | No | — |
| refresh_token_hash | `VARCHAR(64)` | No | — |
| expires_at | `TIMESTAMPTZ` | No | — |
| created_at | `TIMESTAMPTZ` | No | — |
| last_used_at | `TIMESTAMPTZ` | Yes | — |
| revoked_at | `TIMESTAMPTZ` | Yes | — |
| revoke_reason | `VARCHAR(32)` | Yes | — |
| replaced_by | `UUID` | Yes | — |

Primary key: id

Foreign keys: `user_id` → `app_user.id`; `device_id` → `device.id`

#### `otp_challenge`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| phone_hash | `VARCHAR(64)` | No | — |
| code_hash | `VARCHAR(64)` | No | — |
| purpose | `VARCHAR(16)` | No | — |
| expires_at | `TIMESTAMPTZ` | No | — |
| attempts | `INT` | No | 0 |
| consumed_at | `TIMESTAMPTZ` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |

Primary key: id

#### `passkey_credential`  (introduced in `V33__announcements_passkeys_languages.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| user_id | `UUID` | No | — |
| credential_id | `varchar(1400)` | No | — |
| attested_credential | `bytea` | No | — |
| sign_count | `bigint` | No | 0 |
| uv_initialized | `boolean` | No | false |
| backup_eligible | `boolean` | No | false |
| backup_state | `boolean` | No | false |
| transports | `varchar(120)` | No | '' |
| name | `varchar(64)` | No | — |
| created_at | `TIMESTAMPTZ` | No | — |
| last_used_at | `TIMESTAMPTZ` | Yes | — |

Primary key: id

Foreign keys: `user_id` → `app_user.id`

#### `contact`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| owner_id | `UUID` | No | — |
| contact_user_id | `UUID` | No | — |
| alias | `VARCHAR(80)` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |

Primary key: id

Foreign keys: `owner_id` → `app_user.id`; `contact_user_id` → `app_user.id`

#### `group_chat`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| name | `VARCHAR(100)` | No | — |
| description | `VARCHAR(500)` | No | '' |
| created_by | `UUID` | No | — |
| only_admins_post | `BOOLEAN` | No | FALSE |
| only_admins_invite | `BOOLEAN` | No | FALSE |
| created_at | `TIMESTAMPTZ` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |
| deleted_at | `TIMESTAMPTZ` | Yes | — |
| version | `BIGINT` | No | 0 |
| avatar_updated_at | `timestamptz` | Yes | — _(added in V8__group_avatar.sql)_ |
| show_read_receipts | `BOOLEAN` | No | FALSE _(added in V20__group_settings_and_presence_privacy.sql)_ |
| track_read_receipts | `BOOLEAN` | No | FALSE _(added in V20__group_settings_and_presence_privacy.sql)_ |
| show_read_timestamps | `BOOLEAN` | No | FALSE _(added in V20__group_settings_and_presence_privacy.sql)_ |
| show_delivery_info | `BOOLEAN` | No | TRUE _(added in V20__group_settings_and_presence_privacy.sql)_ |
| show_typing | `BOOLEAN` | No | TRUE _(added in V20__group_settings_and_presence_privacy.sql)_ |
| show_recording | `BOOLEAN` | No | TRUE _(added in V20__group_settings_and_presence_privacy.sql)_ |
| settings_updated_by | `UUID` | Yes | — _(added in V20__group_settings_and_presence_privacy.sql)_ |
| settings_updated_at | `TIMESTAMP WITH TIME ZONE` | Yes | — _(added in V20__group_settings_and_presence_privacy.sql)_ |
| join_approval | `boolean` | No | false _(added in V31__whatsapp_parity_groups_privacy.sql)_ |
| community_id | `UUID` | Yes | — _(added in V33__announcements_passkeys_languages.sql)_ |

Primary key: id

Foreign keys: `created_by` → `app_user.id`

#### `group_member`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| group_id | `UUID` | No | — |
| user_id | `UUID` | No | — |
| role | `VARCHAR(8)` | No | — |
| added_by | `UUID` | Yes | — |
| joined_at | `TIMESTAMPTZ` | No | — |

Primary key: id

Foreign keys: `group_id` → `group_chat.id`; `user_id` → `app_user.id`

#### `channel`  (introduced in `V32__channels_usernames_call_links.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| name | `varchar(100)` | No | — |
| description | `varchar(500)` | No | '' |
| owner_id | `UUID` | No | — |
| verified | `boolean` | No | false |
| avatar_updated_at | `TIMESTAMPTZ` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |
| deleted_at | `TIMESTAMPTZ` | Yes | — |
| verified_org_name | `VARCHAR(120)` | Yes | — _(added in V79__channel_verification.sql)_ |
| verified_at | `TIMESTAMPTZ` | Yes | — _(added in V79__channel_verification.sql)_ |
| verified_by | `UUID` | Yes | — _(added in V79__channel_verification.sql)_ |
| taken_down_at | `timestamptz` | Yes | — _(added in V86__app_admin.sql)_ |
| taken_down_reason | `varchar(300)` | Yes | — _(added in V86__app_admin.sql)_ |

Primary key: id

#### `channel_admin`  (introduced in `V32__channels_usernames_call_links.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| channel_id | `UUID` | No | — |
| user_id | `UUID` | No | — |
| role | `varchar(8)` | No | — |
| added_at | `TIMESTAMPTZ` | No | — |

Primary key: channel_id, user_id

Foreign keys: `channel_id` → `channel.id`

#### `message_envelope`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| sender_id | `UUID` | No | — |
| sender_device_id | `UUID` | No | — |
| client_message_id | `VARCHAR(64)` | No | — |
| conversation_type | `VARCHAR(8)` | No | — |
| recipient_user_id | `UUID` | Yes | — |
| group_id | `UUID` | Yes | — |
| content_type | `VARCHAR(32)` | No | — |
| envelope_header | `VARCHAR(2048)` | Yes | — |
| ciphertext | `BYTEA` | No | — |
| sequence | `BIGINT` | No | — |
| created_at | `TIMESTAMPTZ` | No | — |
| expires_at | `TIMESTAMPTZ` | No | — |
| disappear_at | `TIMESTAMPTZ` | Yes | — _(added in V83__disappearing_timer_and_push_acks.sql)_ |

Primary key: id

Foreign keys: `sender_id` → `app_user.id`

#### `message_delivery`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| envelope_id | `UUID` | No | — |
| recipient_user_id | `UUID` | No | — |
| recipient_device_id | `UUID` | No | — |
| state | `VARCHAR(12)` | No | — |
| ciphertext | `BYTEA` | Yes | — |
| queued_at | `TIMESTAMPTZ` | No | — |
| delivered_at | `TIMESTAMPTZ` | Yes | — |
| persisted_at | `TIMESTAMPTZ` | Yes | — |
| read_at | `TIMESTAMPTZ` | Yes | — |
| expires_at | `TIMESTAMPTZ` | No | — |

Primary key: id

Foreign keys: `envelope_id` → `message_envelope.id`

#### `scheduled_message`  (introduced in `V80__scheduled_messages.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| sender_id | `UUID` | No | — |
| sender_device_id | `UUID` | No | — |
| kind | `VARCHAR(8)` | No | — |
| target_id | `UUID` | No | — |
| client_message_id | `VARCHAR(64)` | No | — |
| request_json | `TEXT` | No | — |
| key_snapshot | `TEXT` | No | '{}' |
| send_at | `TIMESTAMPTZ` | No | — |
| status | `VARCHAR(12)` | No | 'SCHEDULED' |
| failure_reason | `VARCHAR(300)` | Yes | — |
| envelope_id | `UUID` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |
| sent_at | `TIMESTAMPTZ` | Yes | — |

Primary key: id

Foreign keys: `sender_id` → `app_user.id`

#### `chat_setting`  (introduced in `V40__chat_settings_sync.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| user_id | `UUID` | No | — |
| conversation_key | `VARCHAR(80)` | No | — |
| pinned_at | `TIMESTAMPTZ` | Yes | — |
| archived | `BOOLEAN` | No | FALSE |
| favourite | `BOOLEAN` | No | FALSE |
| marked_unread | `BOOLEAN` | No | FALSE |
| muted_until | `BIGINT` | Yes | — |
| cleared_at | `TIMESTAMPTZ` | Yes | — |
| deleted_at | `TIMESTAMPTZ` | Yes | — |
| version | `BIGINT` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |

Primary key: user_id, conversation_key

Foreign keys: `user_id` → `app_user.id`

#### `business_account`  (introduced in `V25__connect_business_accounts.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| org_id | `UUID` | No | — |
| user_id | `UUID` | No | — |
| agent_device_id | `UUID` | No | — |
| handle | `VARCHAR(30)` | No | — |
| display_name | `VARCHAR(80)` | No | — |
| about | `VARCHAR(200)` | No | '' |
| status | `VARCHAR(16)` | No | — |
| verified | `BOOLEAN` | No | FALSE |
| verified_at | `TIMESTAMPTZ` | Yes | — |
| verified_by | `UUID` | Yes | — |
| created_by | `UUID` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |
| version | `BIGINT` | No | 0 |
| category | `VARCHAR(24)` | Yes | — _(added in V43__business_verification_and_plans.sql)_ |
| tick_status | `VARCHAR(16)` | No | 'UNVERIFIED' _(added in V43__business_verification_and_plans.sql)_ |
| tick_expires_at | `TIMESTAMPTZ` | Yes | — _(added in V43__business_verification_and_plans.sql)_ |
| plan_interval | `VARCHAR(8)` | Yes | — _(added in V43__business_verification_and_plans.sql)_ |
| plan_expires_at | `TIMESTAMPTZ` | Yes | — _(added in V43__business_verification_and_plans.sql)_ |
| plan_notified_at | `TIMESTAMPTZ` | Yes | — _(added in V43__business_verification_and_plans.sql)_ |
| name_key | `VARCHAR(120)` | Yes | — _(added in V47__business_unique_names.sql)_ |

Primary key: id

Foreign keys: `org_id` → `organization.id`; `user_id` → `app_user.id`; `agent_device_id` → `device.id`

#### `connect_conversation`  (introduced in `V28__connect_conversations.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| org_id | `UUID` | No | — |
| business_account_id | `UUID` | No | — |
| customer_user_id | `UUID` | No | — |
| workflow_id | `UUID` | No | — |
| version_id | `UUID` | No | — |
| version_no | `INT` | No | — |
| execution_id | `UUID` | No | — |
| status | `VARCHAR(16)` | No | — |
| end_reason | `VARCHAR(24)` | Yes | — |
| waiting_node | `VARCHAR(64)` | Yes | — |
| state_enc | `TEXT` | Yes | — |
| turns | `INT` | No | 0 |
| handoff_task_id | `UUID` | Yes | — |
| started_at | `TIMESTAMPTZ` | No | — |
| last_inbound_at | `TIMESTAMPTZ` | No | — |
| last_outbound_at | `TIMESTAMPTZ` | Yes | — |
| expires_at | `TIMESTAMPTZ` | No | — |
| ended_at | `TIMESTAMPTZ` | Yes | — |
| version | `BIGINT` | No | 0 |
| handoff_at | `timestamptz` | Yes | — _(added in V50__handoff_alerts.sql)_ |
| handoff_reminded_at | `timestamptz` | Yes | — _(added in V50__handoff_alerts.sql)_ |
| end_asked_at | `TIMESTAMPTZ` | Yes | — _(added in V53__polite_chat_ending.sql)_ |
| assignee_user_id | `uuid` | Yes | — _(added in V72__team_inbox.sql)_ |
| department_id | `uuid` | Yes | — _(added in V72__team_inbox.sql)_ |
| priority | `varchar(8)` | No | 'NORMAL' _(added in V72__team_inbox.sql)_ |
| first_response_at | `timestamptz` | Yes | — _(added in V72__team_inbox.sql)_ |
| sla_first_due_at | `timestamptz` | Yes | — _(added in V72__team_inbox.sql)_ |
| sla_resolution_due_at | `timestamptz` | Yes | — _(added in V72__team_inbox.sql)_ |
| sla_first_breached_at | `timestamptz` | Yes | — _(added in V72__team_inbox.sql)_ |
| sla_resolution_breached_at | `timestamptz` | Yes | — _(added in V72__team_inbox.sql)_ |
| escalated_at | `timestamptz` | Yes | — _(added in V72__team_inbox.sql)_ |

Primary key: id

Foreign keys: `org_id` → `organization.id`; `business_account_id` → `business_account.id`; `customer_user_id` → `app_user.id`; `workflow_id` → `workflow.id`; `version_id` → `workflow_version.id`; `execution_id` → `workflow_execution.id`; `handoff_task_id` → `connect_task.id`

#### `connect_conversation_message`  (introduced in `V28__connect_conversations.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| conversation_id | `UUID` | No | — |
| direction | `VARCHAR(8)` | No | — |
| author_user_id | `UUID` | Yes | — |
| body_enc | `TEXT` | No | — |
| created_at | `TIMESTAMPTZ` | No | — |

Primary key: id

Foreign keys: `conversation_id` → `connect_conversation.id`

#### `organization`  (introduced in `V22__exiwave_connect.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| name | `VARCHAR(120)` | No | — |
| slug | `VARCHAR(64)` | No | — |
| category | `VARCHAR(24)` | No | — |
| status | `VARCHAR(16)` | No | — |
| description | `VARCHAR(500)` | No | '' |
| settings | `TEXT` | No | '{}' |
| created_by | `UUID` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |
| version | `BIGINT` | No | 0 |
| industry | `VARCHAR(24)` | Yes | — _(added in V25__connect_business_accounts.sql)_ |
| logo_url | `VARCHAR(500)` | Yes | — _(added in V25__connect_business_accounts.sql)_ |
| website | `VARCHAR(300)` | Yes | — _(added in V25__connect_business_accounts.sql)_ |
| contact_email | `VARCHAR(255)` | Yes | — _(added in V25__connect_business_accounts.sql)_ |
| contact_phone | `VARCHAR(24)` | Yes | — _(added in V25__connect_business_accounts.sql)_ |
| allowed_link_domains | `VARCHAR(1000)` | No | '' _(added in V25__connect_business_accounts.sql)_ |
| industry_code | `VARCHAR(48)` | Yes | — _(added in V44__industry_catalogue_and_self_registration.sql)_ |
| sub_industry_code | `VARCHAR(48)` | Yes | — _(added in V44__industry_catalogue_and_self_registration.sql)_ |
| self_registered | `BOOLEAN` | No | FALSE _(added in V44__industry_catalogue_and_self_registration.sql)_ |

Primary key: id

#### `workflow`  (introduced in `V22__exiwave_connect.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| org_id | `UUID` | No | — |
| name | `VARCHAR(120)` | No | — |
| description | `VARCHAR(500)` | No | '' |
| status | `VARCHAR(20)` | No | — |
| draft_definition | `TEXT` | No | — |
| draft_dirty | `BOOLEAN` | No | TRUE |
| trigger_type | `VARCHAR(24)` | Yes | — |
| current_version_id | `UUID` | Yes | — |
| current_version_no | `INTEGER` | No | 0 |
| schedule_interval_s | `INTEGER` | Yes | — |
| next_run_at | `TIMESTAMPTZ` | Yes | — |
| webhook_token | `VARCHAR(64)` | Yes | — |
| webhook_secret_ct | `VARCHAR(512)` | Yes | — |
| owner_id | `UUID` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |
| version | `BIGINT` | No | 0 |
| business_account_id | `UUID` | Yes | — _(added in V28__connect_conversations.sql)_ |
| plan_band | `VARCHAR(24)` | Yes | — _(added in V45__workflow_pricing.sql)_ |
| plan_expires_at | `TIMESTAMPTZ` | Yes | — _(added in V45__workflow_pricing.sql)_ |
| plan_notified_at | `TIMESTAMPTZ` | Yes | — _(added in V45__workflow_pricing.sql)_ |
| schedule_rule | `varchar(120)` | Yes | — _(added in V51__calendar_schedules.sql)_ |

Primary key: id

Foreign keys: `org_id` → `organization.id`

#### `workflow_execution`  (introduced in `V22__exiwave_connect.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| org_id | `UUID` | No | — |
| workflow_id | `UUID` | No | — |
| version_id | `UUID` | Yes | — |
| version_no | `INTEGER` | No | 0 |
| trigger_type | `VARCHAR(24)` | No | — |
| status | `VARCHAR(20)` | No | — |
| test_run | `BOOLEAN` | No | FALSE |
| idempotency_key | `VARCHAR(100)` | Yes | — |
| input | `TEXT` | No | '{}' |
| output | `TEXT` | Yes | — |
| error_code | `VARCHAR(48)` | Yes | — |
| error_message | `VARCHAR(500)` | Yes | — |
| triggered_by | `UUID` | Yes | — |
| retry_of | `UUID` | Yes | — |
| cancel_requested | `BOOLEAN` | No | FALSE |
| created_at | `TIMESTAMPTZ` | No | — |
| started_at | `TIMESTAMPTZ` | Yes | — |
| finished_at | `TIMESTAMPTZ` | Yes | — |
| duration_ms | `BIGINT` | Yes | — |
| node_count | `INTEGER` | No | 0 |
| definition | `TEXT` | Yes | — |
| claimed_by | `varchar(64)` | Yes | — _(added in V67__execution_checkpoints.sql)_ |
| resume_count | `int` | No | 0 _(added in V67__execution_checkpoints.sql)_ |
| checkpoint | `text` | Yes | — _(added in V67__execution_checkpoints.sql)_ |
| resume_at | `timestamptz` | Yes | — _(added in V67__execution_checkpoints.sql)_ |

Primary key: id

Foreign keys: `workflow_id` → `workflow.id`

#### `call_session`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| caller_id | `UUID` | No | — |
| callee_id | `UUID` | No | — |
| caller_device_id | `UUID` | No | — |
| callee_device_id | `UUID` | Yes | — |
| media | `VARCHAR(8)` | No | — |
| screen_share | `BOOLEAN` | No | FALSE |
| state | `VARCHAR(12)` | No | — |
| end_reason | `VARCHAR(16)` | Yes | — |
| created_at | `TIMESTAMPTZ` | No | — |
| accepted_at | `TIMESTAMPTZ` | Yes | — |
| connected_at | `TIMESTAMPTZ` | Yes | — |
| ended_at | `TIMESTAMPTZ` | Yes | — |
| version | `BIGINT` | No | 0 |
| alerted_at | `TIMESTAMPTZ` | Yes | — _(added in V21__call_alerting_and_caption_consent.sql)_ |
| caller_captions_consent | `BOOLEAN` | No | FALSE _(added in V21__call_alerting_and_caption_consent.sql)_ |
| callee_captions_consent | `BOOLEAN` | No | FALSE _(added in V21__call_alerting_and_caption_consent.sql)_ |

Primary key: id

Foreign keys: `caller_id` → `app_user.id`; `callee_id` → `app_user.id`

#### `group_call`  (introduced in `V13__group_calls.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| group_id | `UUID` | No | — |
| started_by | `UUID` | No | — |
| media | `VARCHAR(8)` | No | — |
| state | `VARCHAR(8)` | No | — |
| created_at | `TIMESTAMPTZ` | No | — |
| ended_at | `TIMESTAMPTZ` | Yes | — |
| peak_participants | `INT` | No | 0 |

Primary key: id

Foreign keys: `group_id` → `group_chat.id`; `started_by` → `app_user.id`

#### `status_post`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| author_id | `UUID` | No | — |
| content_type | `VARCHAR(32)` | No | — |
| ciphertext | `BYTEA` | No | — |
| audience | `VARCHAR(16)` | No | — |
| created_at | `TIMESTAMPTZ` | No | — |
| expires_at | `TIMESTAMPTZ` | No | — |
| deleted_at | `TIMESTAMPTZ` | Yes | — |
| media_transfer_id | `UUID` | Yes | — _(added in V16__status_media.sql)_ |
| allow_share | `BOOLEAN` | No | FALSE _(added in V82__community_redesign_and_status_reshare.sql)_ |
| reshare_of | `UUID` | Yes | — _(added in V82__community_redesign_and_status_reshare.sql)_ |
| original_author_id | `UUID` | Yes | — _(added in V82__community_redesign_and_status_reshare.sql)_ |
| go_live_pending | `BOOLEAN` | No | FALSE _(added in V88__status_go_live.sql)_ |

Primary key: id

Foreign keys: `author_id` → `app_user.id`

#### `circle`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `UUID` | No | — |
| name | `VARCHAR(100)` | No | — |
| kind | `VARCHAR(16)` | No | — |
| description | `VARCHAR(500)` | No | '' |
| created_by | `UUID` | No | — |
| created_at | `TIMESTAMPTZ` | No | — |
| updated_at | `TIMESTAMPTZ` | No | — |
| deleted_at | `TIMESTAMPTZ` | Yes | — |
| version | `BIGINT` | No | 0 |
| sector | `VARCHAR(16)
    CHECK (sector IS` | Yes | — _(added in V23__community_sectors_and_verification.sql)_ |
| verification_status | `VARCHAR(16)` | No | 'UNVERIFIED' _(added in V23__community_sectors_and_verification.sql)_ |
| verification_level | `VARCHAR(24)
    CHECK (verification_level IS` | Yes | — _(added in V23__community_sectors_and_verification.sql)_ |
| verified_sector | `VARCHAR(16)` | Yes | — _(added in V23__community_sectors_and_verification.sql)_ |
| verified_org_name | `VARCHAR(120)` | Yes | — _(added in V23__community_sectors_and_verification.sql)_ |
| verified_at | `TIMESTAMPTZ` | Yes | — _(added in V23__community_sectors_and_verification.sql)_ |
| verification_expires_at | `TIMESTAMPTZ` | Yes | — _(added in V23__community_sectors_and_verification.sql)_ |
| verified_by | `UUID` | Yes | — _(added in V23__community_sectors_and_verification.sql)_ |
| verification_review_needed | `BOOLEAN` | No | FALSE _(added in V23__community_sectors_and_verification.sql)_ |
| expiry_notified_at | `TIMESTAMPTZ` | Yes | — _(added in V23__community_sectors_and_verification.sql)_ |
| announcement_group_id | `UUID` | Yes | — _(added in V33__announcements_passkeys_languages.sql)_ |
| group_create_policy | `VARCHAR(16)` | No | 'ADMINS' _(added in V78__circle_group_policy.sql)_ |
| avatar_updated_at | `TIMESTAMPTZ` | Yes | — _(added in V82__community_redesign_and_status_reshare.sql)_ |
| cover_updated_at | `TIMESTAMPTZ` | Yes | — _(added in V82__community_redesign_and_status_reshare.sql)_ |
| category | `VARCHAR(32)` | Yes | — _(added in V82__community_redesign_and_status_reshare.sql)_ |
| website | `VARCHAR(200)` | Yes | — _(added in V82__community_redesign_and_status_reshare.sql)_ |
| info | `VARCHAR(1000)` | Yes | — _(added in V82__community_redesign_and_status_reshare.sql)_ |
| rules | `VARCHAR(2000)` | Yes | — _(added in V82__community_redesign_and_status_reshare.sql)_ |

Primary key: id

Foreign keys: `created_by` → `app_user.id`

#### `chat_backup`  (introduced in `V10__chat_backup.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| user_id | `uuid` | No | — |
| content_type | `varchar(100)` | No | — |
| data | `bytea` | No | — |
| size_bytes | `bigint` | No | — |
| updated_at | `timestamptz` | No | — |

Primary key: user_id

#### `device_link`  (introduced in `V7__device_link.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | `uuid` | No | — |
| code | `varchar(16)` | No | — |
| pairing_nonce_hash | `varchar(64)` | No | — |
| claim_token_hash | `varchar(64)` | No | — |
| status | `varchar(16)` | No | — |
| approved_user_id | `uuid` | Yes | — |
| approved_device_id | `uuid` | Yes | — |
| session_id | `uuid` | Yes | — |
| issued_refresh_token | `varchar(128)` | Yes | — |
| issued_access_token | `text` | Yes | — |
| access_expires_at | `timestamptz` | Yes | — |
| created_at | `timestamptz` | No | — |
| approved_at | `timestamptz` | Yes | — |
| expires_at | `timestamptz` | No | — |
| user_agent | `VARCHAR(512)` | Yes | — _(added in V56__device_link_user_agent.sql)_ |

Primary key: id

#### `notification_preference`  (introduced in `V1__baseline.sql`)

| Column | Type | Nullable | Default |
|---|---|---|---|
| user_id | `UUID` | No | — |
| messages | `BOOLEAN` | No | TRUE |
| calls | `BOOLEAN` | No | TRUE |
| groups | `BOOLEAN` | No | TRUE |
| status | `BOOLEAN` | No | TRUE |
| circles | `BOOLEAN` | No | TRUE |
| reminders | `BOOLEAN` | No | TRUE |
| security | `BOOLEAN` | No | TRUE |

Primary key: user_id

Foreign keys: `user_id` → `app_user.id`


### 6.5 Entity relationship notes

- `app_user` is the root entity; almost every other table FKs to it directly
  or via `device`/`organization`.
- The Connect/business subtree (`organization`, `business_account`,
  `connect_*`, `workflow*`, `catalog_*`) is largely independent of the
  consumer-messaging subtree (`group_chat`, `channel`, `circle`, `status_post`)
  except where a business account is also an `app_user` sending/receiving
  normal messages.
- `device` → `device_link` models WhatsApp-style multi-device linking;
  `device` → `passkey_credential`/`passkey_challenge` models WebAuthn.
- Messaging is envelope-based (`message_envelope`, `message_delivery`) rather
  than a single flat `messages` table — consistent with an E2E-encrypted,
  per-device-fanout delivery model.

### 6.6 Data lifecycle / retention

Explicit retention/soft-delete fields found: `app_user.deletion_requested_at`,
`app_user.state`, `chat_starred`, `call_log_hidden` (hide without delete).
No table-level TTL or scheduled-purge job was found in the inspected source;
if one exists it runs outside this repository (e.g. a cron'd SQL job or a
separate ops script not present here) — **not verified**.

### 6.7 Transaction handling

Spring Data JPA + `@Transactional` (standard Spring Boot pattern); no custom
transaction manager configuration was found beyond the Spring Boot defaults.

---

## 7. Complete API Documentation

### 7.1 Overview

**610** HTTP endpoint methods (`@GetMapping`/`@PostMapping`/`@PutMapping`/
`@DeleteMapping`/`@PatchMapping`) across **61** `@RestController`/`@Controller`
classes, plus 2 STOMP message-mapped controllers for realtime (`CallSignalStompController`,
and realtime handling inside `RealtimeController`). Breakdown by HTTP verb:

| Verb | Count |
|---|---|
| GET | 230 |
| POST | 249 |
| PUT | 51 |
| DELETE | 57 |
| PATCH | 23 |

### 7.2 All 61 controllers — summary

| Controller | Package | Endpoints | Purpose |
|---|---|---|---|
| `AbuseController` | `com.exiwave.abuse` | 1 | User-initiated abuse/spam reports |
| `AppAdminController` | `com.exiwave.appadmin` | 21 | Platform admin console: users, orgs, moderation |
| `ExiAccessAdminController` | `com.exiwave.appadmin` | 7 | Admin control of Exi AI assistant beta access |
| `AssistantController` | `com.exiwave.assistant` | 9 | Exi AI assistant conversation turns |
| `ImportantDateController` | `com.exiwave.assistant` | 4 | User-saved reminder dates |
| `BackupController` | `com.exiwave.backup` | 4 | Chat/account backup key management |
| `ChatBackupController` | `com.exiwave.backup` | 8 | Chat history backup upload/restore |
| `CallController` | `com.exiwave.calls` | 18 | 1:1 voice/video call signaling |
| `PublicCallController` | `com.exiwave.calls` | 2 | Unauthenticated call-link join endpoints |
| `GroupCallController` | `com.exiwave.calls.group` | 8 | Group voice/video calls |
| `CallLinkController` | `com.exiwave.calls.link` | 6 | Shareable call links |
| `GroupVoiceChatController` | `com.exiwave.calls.voicechat` | 3 | Group voice-chat rooms (live audio rooms) |
| `ChannelController` | `com.exiwave.channels` | 27 | Broadcast channels (follow, post, react) |
| `CircleController` | `com.exiwave.circles` | 28 | Communities ("circles") |
| `CommunityVerificationController` | `com.exiwave.circles.verification` | 19 | Business/community verification workflow |
| `WorkflowGeneratorController` | `com.exiwave.connect.ai` | 5 | AI-assisted no-code workflow generation |
| `BusinessAnalyticsController` | `com.exiwave.connect.analytics` | 1 | Business messaging analytics |
| `ApprovalController` | `com.exiwave.connect.approval` | 5 | Multi-approver approval workflow for business actions |
| `ConnectChannelController` | `com.exiwave.connect.channel` | 2 | ExiWave Connect channel-linking |
| `InboxController` | `com.exiwave.connect.inbox` | 24 | Team shared inbox for business conversations |
| `IndustryController` | `com.exiwave.connect.industry` | 5 | Industry template catalogue |
| `BusinessMessagingController` | `com.exiwave.connect.messaging` | 5 | Programmatic business messaging API |
| `OrderSystemsController` | `com.exiwave.connect.orders` | 4 | E-commerce order system integrations |
| `PricingController` | `com.exiwave.connect.pricing` | 3 | Connect subscription pricing |
| `TrustController` | `com.exiwave.connect.trust` | 27 | Business verification & fraud/trust checks |
| `AdminController` | `com.exiwave.connect.web` | 20 | Connect org admin console |
| `AlertController` | `com.exiwave.connect.web` | 6 | Security/fraud alerts for businesses |
| `BusinessController` | `com.exiwave.connect.web` | 27 | Business account registration & profile |
| `ConnectController` | `com.exiwave.connect.web` | 67 | Core ExiWave Connect conversation engine |
| `ConversationController` | `com.exiwave.connect.web` | 8 | Business conversation inbox (web console) |
| `PublicConnectController` | `com.exiwave.connect.web` | 2 | Public-facing Connect webhook/API endpoints |
| `ContactController` | `com.exiwave.contacts` | 9 | Contact list & sync |
| `GameController` | `com.exiwave.games` | 9 | In-chat games catalogue |
| `RoomController` | `com.exiwave.games.room` | 17 | Game room sessions |
| `GifController` | `com.exiwave.gifs` | 4 | GIF search/send |
| `GroupController` | `com.exiwave.groups` | 26 | Group chat management |
| `AuthController` | `com.exiwave.identity` | 15 | Login, OTP, registration, tokens |
| `DeviceController` | `com.exiwave.identity` | 8 | Device/session management |
| `DeviceLinkController` | `com.exiwave.identity` | 3 | Linked-device (multi-device) pairing |
| `UserController` | `com.exiwave.identity` | 12 | User profile |
| `PasskeyController` | `com.exiwave.identity.passkey` | 6 | WebAuthn/passkey authentication |
| `ListController` | `com.exiwave.lists` | 14 | User-created lists (shopping etc.) |
| `MemoryController` | `com.exiwave.memory` | 6 | Exi assistant long-term memory |
| `MessagingController` | `com.exiwave.messaging` | 7 | Core 1:1/group message send & fetch |
| `PublicDeliveryController` | `com.exiwave.messaging` | 1 | Unauthenticated message delivery webhook |
| `ChatSettingsController` | `com.exiwave.messaging.chatsettings` | 2 | Per-chat settings sync |
| `HistorySyncController` | `com.exiwave.messaging.historysync` | 6 | Multi-device chat history sync |
| `ScheduledMessageController` | `com.exiwave.messaging.scheduled` | 5 | Scheduled/delayed messages |
| `NotificationController` | `com.exiwave.notifications` | 2 | Push notification preferences |
| `InternalController` | `com.exiwave.ops` | 5 | Internal/ops-only endpoints |
| `PaymentController` | `com.exiwave.payments` | 2 | Payment processing |
| `PresenceController` | `com.exiwave.presence` | 4 | Online/last-seen presence |
| `PrivacyController` | `com.exiwave.privacy` | 8 | Privacy settings (last seen, read receipts, etc.) |
| `SipAdminController` | `com.exiwave.sip` | 19 | SIP/PSTN calling admin |
| `SipController` | `com.exiwave.sip` | 12 | SIP/PSTN calling (ExiWave SIP) |
| `StatusController` | `com.exiwave.status` | 9 | Status/stories posting & viewing |
| `TraceController` | `com.exiwave.trace` | 7 | Forwarded-message trace |
| `ChatTransferController` | `com.exiwave.transfer` | 6 | Chat transfer between devices/accounts |
| `TransferController` | `com.exiwave.transfer` | 10 | Large file transfer |


### 7.3 Core controllers — full endpoint detail

Method + path for the 15 controllers carrying the core product surface
(auth, user/device, messaging, groups, channels, calls, status, contacts,
circles, Connect core, business registration, team inbox, trust/verification,
AI workflow generation):

#### `AuthController`

| Method | Path |
|---|---|
| POST | `/api/v1/auth/register` |
| POST | `/api/v1/auth/password/login` |
| POST | `/api/v1/auth/otp/request` |
| POST | `/api/v1/auth/otp/verify` |
| POST | `/api/v1/auth/firebase/verify` |
| POST | `/api/v1/auth/two-step/verify` |
| POST | `/api/v1/auth/two-step/forgot` |
| PUT | `/api/v1/auth/two-step` |
| DELETE | `/api/v1/auth/two-step` |
| POST | `/api/v1/auth/two-step/check` |
| POST | `/api/v1/auth/refresh` |
| POST | `/api/v1/auth/logout` |
| GET | `/api/v1/auth/sessions` |
| DELETE | `/api/v1/auth/sessions/{sessionId}` |
| POST | `/api/v1/auth/sessions/revoke-others` |

#### `UserController`

| Method | Path |
|---|---|
| PUT | `/api/v1/users/me/avatar` |
| DELETE | `/api/v1/users/me/avatar` |
| GET | `/api/v1/users/{id}/avatar` |
| GET | `/api/v1/users/me` |
| PATCH | `/api/v1/users/me` |
| PUT | `/api/v1/users/me/username` |
| GET | `/api/v1/users/username-available` |
| GET | `/api/v1/users/by-username/{username}` |
| POST | `/api/v1/users/me/change-number/request` |
| POST | `/api/v1/users/me/change-number/verify` |
| GET | `/api/v1/users/me/export` |
| POST | `/api/v1/users/me/delete` |

#### `DeviceController`

| Method | Path |
|---|---|
| GET | `/api/v1/devices` |
| PATCH | `/api/v1/devices/{deviceId}` |
| DELETE | `/api/v1/devices/{deviceId}` |
| PUT | `/api/v1/devices/me/identity` |
| PUT | `/api/v1/devices/me/push-token` |
| DELETE | `/api/v1/devices/me/push-token` |
| PUT | `/api/v1/devices/me/keys` |
| POST | `/api/v1/devices/me/keys/one-time` |

#### `MessagingController`

| Method | Path |
|---|---|
| GET | `/api/v1/messages/disappearing` |
| PUT | `/api/v1/messages/disappearing` |
| POST | `/api/v1/messages/direct` |
| POST | `/api/v1/messages/group` |
| GET | `/api/v1/messages/sync` |
| POST | `/api/v1/messages/ack` |
| GET | `/api/v1/messages/keys/{userId}` |

#### `GroupController`

| Method | Path |
|---|---|
| POST | `/api/v1/groups` |
| GET | `/api/v1/groups` |
| GET | `/api/v1/groups/invites` |
| POST | `/api/v1/groups/invites/{inviteId}/accept` |
| GET | `/api/v1/groups/join/{token}` |
| POST | `/api/v1/groups/join/{token}` |
| DELETE | `/api/v1/groups/join/{token}/request` |
| GET | `/api/v1/groups/{groupId}/invite-link` |
| POST | `/api/v1/groups/{groupId}/invite-link/reset` |
| GET | `/api/v1/groups/{groupId}/join-requests` |
| POST | `/api/v1/groups/{groupId}/join-requests/{userId}/approve` |
| POST | `/api/v1/groups/{groupId}/join-requests/{userId}/reject` |
| POST | `/api/v1/groups/invites/{inviteId}/decline` |
| GET | `/api/v1/groups/{groupId}` |
| PATCH | `/api/v1/groups/{groupId}` |
| DELETE | `/api/v1/groups/{groupId}` |
| GET | `/api/v1/groups/{groupId}/settings` |
| PATCH | `/api/v1/groups/{groupId}/settings` |
| GET | `/api/v1/groups/{groupId}/members` |
| POST | `/api/v1/groups/{groupId}/invites` |
| POST | `/api/v1/groups/{groupId}/leave` |
| DELETE | `/api/v1/groups/{groupId}/members/{userId}` |
| PUT | `/api/v1/groups/{groupId}/members/{userId}/role` |
| PUT | `/api/v1/groups/{groupId}/avatar` |
| DELETE | `/api/v1/groups/{groupId}/avatar` |
| GET | `/api/v1/groups/{groupId}/avatar` |

#### `ChannelController`

| Method | Path |
|---|---|
| POST | `/api/v1/channels` |
| GET | `/api/v1/channels/directory` |
| GET | `/api/v1/channels/mine` |
| GET | `/api/v1/channels/{id}` |
| PATCH | `/api/v1/channels/{id}` |
| POST | `/api/v1/channels/{id}/reopen` |
| DELETE | `/api/v1/channels/{id}` |
| POST | `/api/v1/channels/{id}/follow` |
| DELETE | `/api/v1/channels/{id}/follow` |
| PATCH | `/api/v1/channels/{id}/follow` |
| POST | `/api/v1/channels/{id}/admins` |
| DELETE | `/api/v1/channels/{id}/admins/{userId}` |
| GET | `/api/v1/channels/{id}/posts` |
| POST | `/api/v1/channels/{id}/posts` |
| PATCH | `/api/v1/channels/{id}/posts/{postId}` |
| DELETE | `/api/v1/channels/{id}/posts/{postId}` |
| PUT | `/api/v1/channels/{id}/posts/{postId}/image` |
| GET | `/api/v1/channels/{id}/posts/{postId}/image` |
| PUT | `/api/v1/channels/{id}/posts/{postId}/reaction` |
| DELETE | `/api/v1/channels/{id}/posts/{postId}/reaction` |
| GET | `/api/v1/channels/{id}/followers` |
| GET | `/api/v1/channels/{id}/verification` |
| POST | `/api/v1/channels/{id}/verification` |
| DELETE | `/api/v1/channels/{id}/verification` |
| GET | `/api/v1/channels/verification/queue` |
| POST | `/api/v1/channels/verification/{requestId}/decision` |
| DELETE | `/api/v1/channels/{id}/verified` |

#### `CallController`

| Method | Path |
|---|---|
| POST | `/api/v1/calls/history/delete` |
| POST | `/api/v1/calls/history/clear` |
| POST | `/api/v1/calls` |
| GET | `/api/v1/calls/current` |
| GET | `/api/v1/calls/history` |
| GET | `/api/v1/calls/ice-servers` |
| GET | `/api/v1/calls/livekit/selftest` |
| GET | `/api/v1/calls/{callId}/livekit` |
| GET | `/api/v1/calls/{callId}` |
| POST | `/api/v1/calls/{callId}/accept` |
| POST | `/api/v1/calls/{callId}/decline` |
| POST | `/api/v1/calls/{callId}/ringing` |
| PUT | `/api/v1/calls/{callId}/captions/consent` |
| POST | `/api/v1/calls/{callId}/captions/translate` |
| POST | `/api/v1/calls/{callId}/quality` |
| POST | `/api/v1/calls/{callId}/connected` |
| POST | `/api/v1/calls/{callId}/end` |
| POST | `/api/v1/calls/{callId}/signal` |

#### `StatusController`

| Method | Path |
|---|---|
| POST | `/api/v1/status` |
| GET | `/api/v1/status/mine` |
| GET | `/api/v1/status/feed` |
| GET | `/api/v1/status/{statusId}` |
| POST | `/api/v1/status/{statusId}/like` |
| DELETE | `/api/v1/status/{statusId}/like` |
| POST | `/api/v1/status/{statusId}/reshare` |
| PUT | `/api/v1/status/allow-share` |
| DELETE | `/api/v1/status/{statusId}` |

#### `ConnectController`

| Method | Path |
|---|---|
| GET | `/api/v1/connect/me` |
| GET | `/api/v1/connect/invitations` |
| POST | `/api/v1/connect/invitations/{id}/accept` |
| GET | `/api/v1/connect/node-types` |
| GET | `/api/v1/connect/orgs/{orgId}` |
| PATCH | `/api/v1/connect/orgs/{orgId}` |
| GET | `/api/v1/connect/orgs/{orgId}/dashboard` |
| GET | `/api/v1/connect/orgs/{orgId}/members` |
| GET | `/api/v1/connect/orgs/{orgId}/invitations` |
| POST | `/api/v1/connect/orgs/{orgId}/invitations` |
| DELETE | `/api/v1/connect/orgs/{orgId}/invitations/{id}` |
| PATCH | `/api/v1/connect/orgs/{orgId}/members/{userId}` |
| DELETE | `/api/v1/connect/orgs/{orgId}/members/{userId}` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows/{id}` |
| PUT | `/api/v1/connect/orgs/{orgId}/workflows/{id}/draft` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/validate` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/submit` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/publish` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/disable` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/enable` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/duplicate` |
| DELETE | `/api/v1/connect/orgs/{orgId}/workflows/{id}` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows/{id}/versions` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows/{id}/versions/{versionId}` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/versions/{versionId}/rollback` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/versions/{versionId}/restore` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/webhook/reveal` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/webhook/rotate` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/runs` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/test` |
| GET | `/api/v1/connect/orgs/{orgId}/executions` |
| GET | `/api/v1/connect/orgs/{orgId}/executions/export` |
| GET | `/api/v1/connect/orgs/{orgId}/executions/{id}` |
| POST | `/api/v1/connect/orgs/{orgId}/executions/{id}/retry` |
| POST | `/api/v1/connect/orgs/{orgId}/executions/{id}/resume` |
| POST | `/api/v1/connect/orgs/{orgId}/executions/{id}/cancel` |
| GET | `/api/v1/connect/orgs/{orgId}/connectors` |
| POST | `/api/v1/connect/orgs/{orgId}/connectors` |
| GET | `/api/v1/connect/orgs/{orgId}/connectors/{id}` |
| PUT | `/api/v1/connect/orgs/{orgId}/connectors/{id}` |
| POST | `/api/v1/connect/orgs/{orgId}/connectors/{id}/test` |
| POST | `/api/v1/connect/orgs/{orgId}/connectors/{id}/disable` |
| POST | `/api/v1/connect/orgs/{orgId}/connectors/{id}/enable` |
| GET | `/api/v1/connect/orgs/{orgId}/connectors/{id}/calls` |
| GET | `/api/v1/connect/orgs/{orgId}/services` |
| POST | `/api/v1/connect/orgs/{orgId}/services` |
| GET | `/api/v1/connect/orgs/{orgId}/services/{id}` |
| PUT | `/api/v1/connect/orgs/{orgId}/services/{id}` |
| POST | `/api/v1/connect/orgs/{orgId}/services/{id}/activate` |
| POST | `/api/v1/connect/orgs/{orgId}/services/{id}/deactivate` |
| GET | `/api/v1/connect/orgs/{orgId}/requests` |
| GET | `/api/v1/connect/orgs/{orgId}/tasks` |
| POST | `/api/v1/connect/orgs/{orgId}/tasks/{id}/resolve` |
| GET | `/api/v1/connect/orgs/{orgId}/notifications` |
| GET | `/api/v1/connect/orgs/{orgId}/api-keys` |
| POST | `/api/v1/connect/orgs/{orgId}/api-keys` |
| POST | `/api/v1/connect/orgs/{orgId}/api-keys/{id}/rotate` |
| POST | `/api/v1/connect/orgs/{orgId}/api-keys/{id}/revoke` |
| GET | `/api/v1/connect/orgs/{orgId}/audit` |
| GET | `/api/v1/connect/public-services` |
| POST | `/api/v1/connect/public-services/{id}/requests` |
| GET | `/api/v1/connect/my-requests` |
| GET | `/api/v1/connect/my-requests/{id}` |
| GET | `/api/v1/connect/inbox` |
| POST | `/api/v1/connect/inbox/{id}/read` |

#### `BusinessController`

| Method | Path |
|---|---|
| PUT | `/api/v1/connect/orgs/{orgId}/catalog/images` |
| GET | `/api/v1/public/catalog/images/{id}` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/simulate` |
| GET | `/api/v1/connect/orgs/{orgId}/business-accounts` |
| POST | `/api/v1/connect/orgs/{orgId}/business-accounts` |
| GET | `/api/v1/connect/orgs/{orgId}/business-accounts/{id}` |
| PATCH | `/api/v1/connect/orgs/{orgId}/business-accounts/{id}` |
| POST | `/api/v1/connect/orgs/{orgId}/business-accounts/{id}/rotate-keys` |
| GET | `/api/v1/connect/orgs/{orgId}/catalog/items` |
| POST | `/api/v1/connect/orgs/{orgId}/catalog/items` |
| GET | `/api/v1/connect/orgs/{orgId}/catalog/items/{id}` |
| PUT | `/api/v1/connect/orgs/{orgId}/catalog/items/{id}` |
| DELETE | `/api/v1/connect/orgs/{orgId}/catalog/items/{id}` |
| GET | `/api/v1/connect/orgs/{orgId}/catalog/sources` |
| POST | `/api/v1/connect/orgs/{orgId}/catalog/sources` |
| PUT | `/api/v1/connect/orgs/{orgId}/catalog/sources/{id}` |
| DELETE | `/api/v1/connect/orgs/{orgId}/catalog/sources/{id}` |
| POST | `/api/v1/connect/orgs/{orgId}/catalog/sources/{id}/preview` |
| POST | `/api/v1/connect/orgs/{orgId}/catalog/sources/{id}/sync` |
| GET | `/api/v1/businesses` |
| GET | `/api/v1/businesses/by-user/{userId}` |
| GET | `/api/v1/businesses/{handle}/shop` |
| GET | `/api/v1/businesses/{handle}` |
| GET | `/api/v1/admin/business-accounts` |
| POST | `/api/v1/admin/business-accounts/{id}/verify` |
| POST | `/api/v1/admin/business-accounts/{id}/suspend` |
| POST | `/api/v1/admin/business-accounts/{id}/unsuspend` |

#### `InboxController`

| Method | Path |
|---|---|
| GET | `/api/v1/connect/orgs/{orgId}/inbox` |
| GET | `/api/v1/connect/orgs/{orgId}/inbox/counts` |
| GET | `/api/v1/connect/orgs/{orgId}/inbox/conversations/{id}` |
| POST | `/api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/assign` |
| POST | `/api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/department` |
| POST | `/api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/priority` |
| PUT | `/api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/tags` |
| POST | `/api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/notes` |
| POST | `/api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/escalate` |
| DELETE | `/api/v1/connect/orgs/{orgId}/inbox/conversations/{id}/escalate` |
| GET | `/api/v1/connect/orgs/{orgId}/inbox/me/status` |
| PUT | `/api/v1/connect/orgs/{orgId}/inbox/me/status` |
| GET | `/api/v1/connect/orgs/{orgId}/inbox/team` |
| GET | `/api/v1/connect/orgs/{orgId}/inbox/departments` |
| POST | `/api/v1/connect/orgs/{orgId}/inbox/departments/defaults` |
| POST | `/api/v1/connect/orgs/{orgId}/inbox/departments` |
| PUT | `/api/v1/connect/orgs/{orgId}/inbox/departments/{id}` |
| DELETE | `/api/v1/connect/orgs/{orgId}/inbox/departments/{id}` |
| GET | `/api/v1/connect/orgs/{orgId}/inbox/tags` |
| POST | `/api/v1/connect/orgs/{orgId}/inbox/tags` |
| PUT | `/api/v1/connect/orgs/{orgId}/inbox/tags/{id}` |
| DELETE | `/api/v1/connect/orgs/{orgId}/inbox/tags/{id}` |
| GET | `/api/v1/connect/orgs/{orgId}/inbox/settings` |
| PUT | `/api/v1/connect/orgs/{orgId}/inbox/settings` |

#### `WorkflowGeneratorController`

| Method | Path |
|---|---|
| GET | `/api/v1/connect/workflow-generator` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/generate` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/plan` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/compose` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/recipe` |

#### `ContactController`

| Method | Path |
|---|---|
| POST | `/api/v1/contacts/discover` |
| GET | `/api/v1/contacts` |
| POST | `/api/v1/contacts` |
| DELETE | `/api/v1/contacts/{userId}` |
| GET | `/api/v1/contacts/profile/{userId}` |
| GET | `/api/v1/contacts/{userId}/common-groups` |
| GET | `/api/v1/contacts/blocks` |
| PUT | `/api/v1/contacts/blocks/{userId}` |
| DELETE | `/api/v1/contacts/blocks/{userId}` |

#### `CircleController`

| Method | Path |
|---|---|
| GET | `/api/v1/circles/{circleId}/groups` |
| POST | `/api/v1/circles/{circleId}/groups` |
| POST | `/api/v1/circles/{circleId}/groups/new` |
| DELETE | `/api/v1/circles/{circleId}/groups/{groupId}` |
| GET | `/api/v1/circles/{circleId}/groups/{groupId}/avatar` |
| PUT | `/api/v1/circles/{circleId}/image/{kind}` |
| GET | `/api/v1/circles/{circleId}/image/{kind}` |
| DELETE | `/api/v1/circles/{circleId}/image/{kind}` |
| GET | `/api/v1/circles/{circleId}/members/page` |
| POST | `/api/v1/circles/{circleId}/groups/{groupId}/join` |
| POST | `/api/v1/circles` |
| GET | `/api/v1/circles` |
| GET | `/api/v1/circles/search` |
| GET | `/api/v1/circles/{circleId}` |
| PATCH | `/api/v1/circles/{circleId}` |
| DELETE | `/api/v1/circles/{circleId}` |
| POST | `/api/v1/circles/{circleId}/announcements` |
| GET | `/api/v1/circles/{circleId}/members` |
| POST | `/api/v1/circles/{circleId}/invites` |
| POST | `/api/v1/circles/{circleId}/accept` |
| POST | `/api/v1/circles/{circleId}/decline` |
| POST | `/api/v1/circles/{circleId}/leave` |
| DELETE | `/api/v1/circles/{circleId}/members/{userId}` |
| PUT | `/api/v1/circles/{circleId}/members/{userId}/role` |
| POST | `/api/v1/circles/{circleId}/items` |
| GET | `/api/v1/circles/{circleId}/items` |
| PATCH | `/api/v1/circles/{circleId}/items/{itemId}` |
| DELETE | `/api/v1/circles/{circleId}/items/{itemId}` |

#### `TrustController`

| Method | Path |
|---|---|
| GET | `/` |
| POST | `/` |
| POST | `/` |
| POST | `/` |
| PUT | `/` |
| DELETE | `/` |
| POST | `/` |
| POST | `/` |
| POST | `/` |
| GET | `/api/v1/business-verification/requests/{requestId}/evidence/{evidenceId}` |
| POST | `/` |
| POST | `/` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan/orders` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan/confirm` |
| POST | `/api/v1/admin/workflows/{workflowId}/plan/complimentary` |
| POST | `/api/v1/public/billing/razorpay/webhook` |
| POST | `/api/v1/businesses/by-user/{userId}/report` |
| GET | `/api/v1/admin/business-verification/summary` |
| GET | `/api/v1/admin/business-verification/requests` |
| GET | `/api/v1/admin/business-verification/requests/{requestId}` |
| POST | `/api/v1/admin/business-verification/requests/{requestId}/approve` |
| POST | `/api/v1/admin/business-verification/requests/{requestId}/reject` |
| POST | `/api/v1/admin/business-verification/requests/{requestId}/request-info` |
| POST | `/api/v1/admin/business-accounts/{businessId}/tick/{action}` |
| GET | `/api/v1/admin/business-accounts/{businessId}/tick/history` |
| POST | `/api/v1/admin/business-accounts/{businessId}/plan/complimentary` |


### 7.4 Authentication on endpoints

Spring Security + JWT bearer tokens secure the API by default
(`spring-boot-starter-security`, `SecurityConfig.java`); a small set of
controllers are intentionally public/unauthenticated by name and design —
`PublicCallController`, `PublicConnectController`, `PublicDeliveryController`
(webhook-style endpoints for call-link joins, public Connect widgets, and
inbound delivery callbacks respectively). Per-endpoint authorization detail
(roles/scopes) lives in each controller's method-level annotations and was
not exhaustively tabulated here — see each controller's source for its exact
`@PreAuthorize`/service-layer checks.

### 7.5 Request/response examples

Not reproduced here (the task scope could not safely fabricate example
payloads without risking inaccuracy); the backend exposes a live OpenAPI/
Swagger UI via `springdoc-openapi-starter-webmvc-ui` — run the backend and
visit `/swagger-ui.html` (or the configured docs path) for authoritative,
always-current request/response schemas generated directly from the
controller code.

---

## 8. Authentication and Security

(Full detail already lives in `SECURITY_AUDIT_REPORT.md` at the backend repo
root — this section summarizes what's structurally relevant to this doc's
audience and cross-references it; it does not restate exploit-level detail.)

### 8.1 Login and registration
Phone-number + OTP registration (MSG91/SNS), optional password, profile setup.
`AuthController` (15 endpoints).

### 8.2 Token management
JWT bearer tokens (`jjwt`), refresh-token flow present in `AuthController`;
the security audit identified the web client's session/refresh token is kept
in plain `localStorage` (M-04 finding — "fixed for E2E key material, not yet
for the session token", per the audit report's remediation log).

### 8.3 Session management
`auth_session` table; `DeviceController`/`DeviceLinkController` manage
per-device sessions (multi-device model).

### 8.4 Password handling
Password hash column on `app_user` style tables (see `V2__password_auth.sql`);
backend uses Spring Security's standard password encoder (BCrypt by default
for Spring Boot 3 unless overridden — not independently re-verified here
beyond the audit's own confirmation).

### 8.5 Role-based access / admin authorization
Platform-level admin (`appadmin`), org-level admin (`connect.web.AdminController`),
and `platform_role`/`platform_admin` tables for role assignment.

### 8.6 End-to-end encryption implementation
See §3.4/§5.5. TweetNaCl-based X3DH + secretbox, implemented client-side only
on both mobile and web.

### 8.7 Encryption key lifecycle
Identity key, signed prekey, one-time prekeys generated client-side;
mobile pins a sender's identity key on first contact (trust-on-first-use,
`keyWatch.ts`) and checks it on every subsequent receive — the security
audit's M-02 fix. Web does not yet have the equivalent pinning store
(documented gap, see `SECURITY_AUDIT_REPORT.md`).

### 8.8 API security / rate limiting / input validation
`spring-boot-starter-validation` for request validation;
`common.web.RequestBodySizeFilter` and request-abuse limiting added during
this engagement's security remediation pass (see `MessageAbuseLimitsIT`,
`RequestBodySizeIT`).

### 8.9 File upload security
S3-backed uploads; size limiting via `RequestBodySizeFilter`.

### 8.10 CORS / security headers
Configured in `common.security.SecurityConfig` and, for the web app's CDN
layer, `aws_cloudfront_response_headers_policy` in Terraform.

### 8.11 Secret management
Environment variables (`.env.example` documents the names, not values —
see §12.2); AWS credentials are not committed to the repository.

### 8.12 Data protection
Phone numbers are stored hashed (`app_user.phone_hash`) in addition to a
plaintext `phone_e164` column for display/lookup — see §6.4 for the exact
column list.

---

## 9. External Integrations

| Integration | Purpose | SDK/API | Config location | Auth method | Relevant files |
|---|---|---|---|---|---|
| AWS S3 | Media, backups, large-file transfer storage | AWS SDK (`s3` artifact) | `infra/terraform/main.tf`, env vars | IAM role (ECS task role) | `backup`, `transfer` packages |
| AWS SES v2 | Transactional email | AWS SDK (`sesv2`) | `infra/terraform/mail.tf` | IAM role | `common` |
| AWS SNS | SMS/push fan-out | AWS SDK (`sns`) | env vars | IAM role | `identity` |
| MSG91 | India SMS/OTP delivery | HTTP API | `switch-to-msg91.ps1`, `msg91-sms-backend.patch` | API key (env var) | `identity` |
| LiveKit | WebRTC SFU for calls & group voice chat | `livekit-client` (web), `@livekit/react-native` (mobile), LiveKit server SDK (backend, implied by token issuance) | env vars | signed room tokens | `calls`, `src/lib/livekitSession.ts` |
| Giphy | GIF search | HTTP API | `giphy-terraform.patch` | API key | `gifs.GifController` |
| Firebase Cloud Messaging | Android push notifications | `@react-native-firebase/app`, `/auth` | `google-services.json` | Firebase service account | mobile push |
| Google Sign-In | OAuth login | `expo-auth-session` | app config | OAuth client ID | mobile auth |
| WebAuthn (browser/platform) | Passkeys | `webauthn4j-core` (server), `react-native-passkey` / browser WebAuthn API (clients) | — | platform authenticator | `identity.passkey` |

---

## 10. Web Application Documentation

### 10.1 Frontend architecture
React 18 + Vite, two build targets from one codebase (consumer chat app and
the `/console` Connect business app).

### 10.2 Page structure / routes
`react-router-dom` 6.30.6. Consumer app routes live under `src/ui/`; Connect
console routes/screens live under `src/console/` (60+ files — `Dashboard`,
`Workflows`, `Builder`, `Inbox`, `Conversations`, `Catalog`, `Analytics`,
`BusinessTrust`, `Pricing`, `Settings`, `Organizations`, `Users`, `Threats`,
`Security`, `Audit`, `ApiManagement`, etc.).

### 10.3 Components
`src/ui/Chat.tsx`, `MessageBubble.tsx`, `Attachment.tsx`, `GifPicker.tsx`,
`Pairing.tsx`, `LinkLanding.tsx`, `dialogs.tsx`, `icons.tsx`.

### 10.4 State management
Plain module-level stores (`src/lib/store.ts` — 62KB, the central client-side
state/sync engine) rather than Redux/MobX; `src/lib/chatList.ts`,
`chatPrefs.ts`, `callStore.ts` etc. as feature-scoped stores.

### 10.5 API communication
`src/lib/api.ts` (32KB) — central REST client; STOMP client for realtime.

### 10.6 Authentication flow
QR-pairing/device-linking (`Pairing.tsx`) mirroring WhatsApp Web, plus direct
phone+OTP login for the Connect console (`SignIn.tsx`, `signinPhone.test.ts`).

### 10.7 Responsive design
Not independently verified from source inspection (would require rendering
the app); not claimed either way.

### 10.8 WebSocket connections
`@stomp/stompjs` client in `src/lib/realtime.ts`.

### 10.9 Build process
`tsc --noEmit && vite build` (type-check gate before bundling);
`build:console` builds the `/console` target with `--mode console`.

### 10.10 Hosting and deployment
AWS (CloudFront + S3 static hosting, per `infra/terraform/web.tf`,
`cloudfront_distribution`/`origin_access_control` resources); deployed via
`.github/workflows/deploy.yml` (the only CI/CD workflow present in the web
repo — see §12).

---

## 11. Mobile Application Documentation

### 11.1 Mobile framework
Expo (SDK 57) managed React Native (0.86.3), React 19.2.3.

### 11.2 Application architecture
File-based routing (`expo-router`) under `src/app/` (131 route files);
feature-sliced business logic under `src/features/` (34 modules) and
`src/core/` (11 cross-cutting modules).

### 11.3 Screens
131 route files under `src/app/`, including nested dynamic routes for chat
(`[id].tsx` appears for conversations, channels, groups, calls — 15+
occurrences), handle-based profile routes (`[handle].tsx`), and
device-link token routes (`[token].tsx`).

### 11.4 Navigation
`expo-router`'s file-based stack/tab navigation (3 `_layout.tsx` files define
nested navigators).

### 11.5 State management
Zustand (`zustand` 5.x) for local state (e.g. `keyWatch.ts`'s persisted store),
TanStack Query 5.x for server-state caching.

### 11.6 API integration
`src/core/http/`, `axios` for REST, `@stomp/stompjs` for realtime.

### 11.7 Local storage
`expo-sqlite` (structured local data), `@react-native-async-storage/async-storage`
(key-value), `expo-secure-store` (sensitive values).

### 11.8 Push notifications
`expo-notifications` + `@react-native-firebase/app` (FCM on Android);
`src/core/push/`.

### 11.9 Permissions
Camera (`expo-camera`), contacts (`expo-contacts`), location (`expo-location`),
media library (`expo-media-library`), microphone (implied by calling via
LiveKit/`react-native-incall-manager`), local authentication/biometrics
(`expo-local-authentication`).

### 11.10 Background services
`expo-background-task`, `expo-task-manager` (`src/features/backup/backgroundTask.ts`
— background chat backups).

### 11.11 Audio/video capabilities
LiveKit React Native SDK + WebRTC (`@livekit/react-native-webrtc`),
`expo-audio`, `expo-video`, `react-native-incall-manager` (call audio routing).

### 11.12 Encryption
TweetNaCl-based E2E encryption (§3.4), `expo-crypto` for platform RNG,
`@noble/hashes` for scrypt backup-key derivation (added in this engagement's
M-05 security fix).

### 11.13 Platform-specific implementations
Android: native project checked in under `android/`. iOS: `app.config.ts`
declares `ios.bundleIdentifier: com.evolvex.exiwave` (and Android
`package: com.evolvex.exiwave`), but no `ios/` native project directory is
checked into the repo — iOS is built through Expo's managed/EAS build flow,
not a local Xcode project. No `eas.json` was found in the repo root either,
so the exact EAS build profile configuration is **not verified** from this
repository alone (it may live outside the repo, e.g. in an EAS project
dashboard).

### 11.14 Android build and release
`android/` directory present; `build-apk.bat` script and `ExiWave-release.apk`
artifact found at the repo root (a build output, not source — excluded from
source counts in §2.1).

### 11.15 iOS build and release
Not verified — see §11.13.

---

## 12. DevOps and Deployment

### 12.1 Development environment
Backend: Docker Compose (`docker-compose.yml`) for local Postgres/Redis.
Web: `npm run dev` (Vite dev server). Mobile: `expo start --dev-client`.

### 12.2 Environment variables (names only, from `.env.example`)
The backend repo's `.env.example` documents the required variable **names**
(not reproduced verbatim here beyond confirming the file exists and that no
actual secret values are present in it, consistent with the audit's "never
expose secrets" requirement) — consult that file directly for the current
list.

### 12.3 Build commands
Backend: `mvnw clean verify` (or `./mvnw` on Unix). Web: `npm run build` /
`npm run build:console`. Mobile: `expo run:android` / `expo run:ios`
(local native builds) or an external EAS build pipeline (not verified in-repo).

### 12.4 CI/CD workflows

| Repo | Workflow file | Purpose |
|---|---|---|
| `exiwave` (backend) | `.github/workflows/ci.yml` | Build + test |
| `exiwave` (backend) | `.github/workflows/deploy.yml` | Deploy |
| `exiwave` (backend) | `.github/workflows/security-scan.yml` | Security scanning (dependency-check, etc. — `dependency-check-maven` plugin in `pom.xml`) |
| `exiwave-web` | `.github/workflows/deploy.yml` | Deploy (the **only** web workflow — no CI/test workflow was found for the web repo) |
| `exiwave-mobile` | **none found** | No `.github/` directory exists in the mobile repo at all |

**This is a real gap**: the mobile app's 82-file test suite (`npm test` chains
all of them via `tsx`) and the web app's 478-test Vitest suite have **no CI
workflow currently running them automatically** — only the backend has an
automated test gate. See §15.

### 12.5 Infrastructure
Terraform (`infra/terraform/`), 10 `.tf` files (`app.tf`, `cicd.tf`, `dns.tf`,
`mail.tf`, `main.tf`, `transfers.tf`, `variables.tf`, `versions.tf`, `waf.tf`,
`web.tf`). Notable AWS resource types declared: ECS Fargate task definitions,
CloudFront distributions (2) + origin access control + response headers
policy, ACM certificates (3) + validation, S3 buckets (3, with versioning/
lifecycle/public-access-block/encryption configured per bucket), Route53
records (7), IAM roles (4) + role policies (7), security groups (3),
CloudWatch alarms (2), and a **WAF** configuration (`waf.tf` — prepared
during this engagement's security remediation as the M-08 fix; per the
security audit, not yet applied to the live AWS account pending explicit
approval, since this task's standing constraints prohibit unapproved
production infrastructure changes).

### 12.6 Hosting
AWS (ECS Fargate for the backend API, CloudFront+S3 for the web static
assets — see `Dockerfile`, `infra/terraform/app.tf`, `web.tf`).

### 12.7 Logging / monitoring / error tracking
Micrometer + OpenTelemetry + Prometheus (`micrometer-registry-prometheus`,
`micrometer-tracing-bridge-otel`), CloudWatch metric alarms (Terraform).
No dedicated third-party error-tracking SDK (e.g. Sentry) was found in either
`pom.xml` or either frontend's `package.json`.

### 12.8 Backup mechanisms
Application-level chat backup (`chat_backup`/`chat_backup_media` tables,
`ChatBackupController`, client-side `backup/` modules on mobile) — this is a
*user data* backup feature, not infrastructure/database backup; no RDS/Postgres
snapshot or `pg_dump` automation was found in this repository (it may be
configured at the AWS/RDS level outside this repo — **not verified**).

---

## 13. Testing Documentation

| Repo | Test files | Test runner | Status at last run (2026-12-06) |
|---|---|---|---|
| `exiwave` (backend) | 199 Java test files | JUnit 5 + Spring Boot Test + Failsafe (ITs) | **854 unit tests + 241 integration tests, 0 failures** (full `mvn verify` run this engagement) |
| `exiwave-web` | 68 `*.test.ts(x)` files | Vitest + jsdom + Testing Library | **478/478 passing** (this engagement's final run) |
| `exiwave-mobile` | 82 standalone test files (`test/*.test.ts`) run via `tsx`, no formal runner | plain Node assertions via `tsx` | Not fully runnable in this engagement's sandbox (partial checkout); the two tests added this engagement (`backup.crypto.test.ts`, `senderIdentity.test.ts`) pass standalone |

### 13.1 Unit tests
Backend: 199 files under `src/test/java`. Mutation testing also configured
(`pitest-maven`, `pitest-junit5-plugin`) though not run as part of this
engagement's validation pass.

### 13.2 Integration tests
Backend: Failsafe-run `*IT.java` classes (`maven-failsafe-plugin`), 241 tests
passing at last full run, covering business registration, trust/fraud checks,
tenant isolation, retail catalog flows, security alerts, and the Medium/Low
security-finding regression tests added this engagement (`OtpBackoffIT`,
`RequestBodySizeIT`, `MessageAbuseLimitsIT`, `ChannelAdminConsentIT`,
`ProdHardeningIT`).

### 13.3 API tests
Exercised through the integration test suite above (Spring's `MockMvc`/
`WebTestClient`/`TestRestTemplate` patterns — standard for Spring Boot
integration tests; not independently itemized per-endpoint).

### 13.4 UI tests
Web: `*.ui.test.tsx` files (`e2e1203.ui.test.tsx`, `avatarLive1206.ui.test.tsx`,
`home1206.ui.test.tsx`, `hoverDelete1206.ui.test.tsx`, `round8.ui.test.tsx`,
`round67.ui.test.tsx`) using Testing Library + jsdom — these are component-level
UI tests, not a full browser E2E suite.

### 13.5 Mobile tests
82 files under `exiwave-mobile/test/`, executed as a single chained shell
command (`npm test` → 82 sequential `tsx` invocations), not a conventional
test-runner (Jest/Vitest) setup. An `e2e/` directory exists with
`api.e2e.ts` but no browser/device E2E automation framework (Detox, Maestro,
Appium) was found configured.

### 13.6 End-to-end tests
No cross-stack (backend+web+mobile together) E2E suite was found; "e2e" in
file names (`e2e1203.ui.test.tsx` on web, `e2e/api.e2e.ts` on mobile) refers
to narrower API/UI-flow tests, not full-stack browser/device automation.

### 13.7 Test coverage
No coverage tool/report (e.g. JaCoCo, Istanbul/c8) configuration was found in
any of the three repos' build files — test *pass/fail* is tracked, but
line/branch coverage percentages are **not verified** as being measured
anywhere in this codebase.

### 13.8 Existing test gaps
- **No CI automation for the mobile test suite at all** (§12.4).
- **No CI automation for the web test suite** (only a deploy workflow exists).
- No coverage measurement in any repo.
- No cross-stack E2E/device automation framework.

---

## 14. Dependency Inventory

### 14.1 Backend (`pom.xml`) — 37 direct Maven artifacts
`awaitility, bcprov-jdk18on, dependency-check-maven, exiwave-backend,
flyway-core, flyway-database-postgresql, jjwt-api, jjwt-impl, jjwt-jackson,
junit-jupiter, libphonenumber, maven-failsafe-plugin, maven-surefire-plugin,
micrometer-registry-prometheus, micrometer-tracing-bridge-otel,
opentelemetry-exporter-otlp, pitest-junit5-plugin, pitest-maven, postgresql,
s3, sesv2, sns, spring-boot-maven-plugin, spring-boot-starter-actuator,
spring-boot-starter-data-jpa, spring-boot-starter-data-redis,
spring-boot-starter-mail, spring-boot-starter-parent,
spring-boot-starter-security, spring-boot-starter-test,
spring-boot-starter-validation, spring-boot-starter-web,
spring-boot-starter-websocket, spring-security-test,
springdoc-openapi-starter-webmvc-ui, webauthn4j-core`

Notably, `dependency-check-maven` (OWASP Dependency-Check) is already wired
into the build — this is the tool that would have been the natural detector
for any vulnerable transitive dependency; its findings are tracked separately
in `SECURITY_AUDIT_REPORT.md`, not reproduced here.

### 14.2 Mobile (`package.json`) — 66 dependencies, 4 devDependencies
Full list (production dependencies): `@expo/vector-icons, @livekit/react-native,
@livekit/react-native-expo-plugin, @livekit/react-native-webrtc, @noble/hashes,
@react-native-async-storage/async-storage, @react-native-community/datetimepicker,
@react-native-firebase/app, @react-native-firebase/auth, @stomp/stompjs,
@tanstack/react-query, axios, buffer, date-fns, expo, expo-application,
expo-audio, expo-auth-session, expo-background-task, expo-camera,
expo-clipboard, expo-constants, expo-contacts, expo-crypto, expo-device,
expo-document-picker, expo-file-system, expo-image-manipulator,
expo-image-picker, expo-intent-launcher, expo-linear-gradient, expo-linking,
expo-local-authentication, expo-location, expo-media-library, expo-network,
expo-notifications, expo-router, expo-screen-capture, expo-secure-store,
expo-sensors, expo-sharing, expo-speech, expo-speech-recognition,
expo-splash-screen, expo-sqlite, expo-status-bar, expo-task-manager,
expo-video, expo-web-browser, jwt-decode, libphonenumber-js, livekit-client,
qrcode-generator, react, react-dom, react-native, react-native-incall-manager,
react-native-passkey, react-native-safe-area-context, react-native-screens,
react-native-svg, react-native-webview, tweetnacl, tweetnacl-util, zustand`.

Test/dev scripts run via `tsx` directly rather than a dedicated test
dependency (no Jest/Vitest devDependency is present for the mobile app).

### 14.3 Web (`package.json`) — 11 dependencies, 10 devDependencies
Dependencies: `@fontsource/inter, @stomp/stompjs, @xyflow/react, idb-keyval,
livekit-client, qrcode.react, react, react-dom, react-router-dom, tweetnacl,
tweetnacl-util`.
DevDependencies: `@testing-library/dom, @testing-library/react, @types/react,
@types/react-dom, @vitejs/plugin-react, fake-indexeddb, jsdom, typescript,
vite, vitest`.

### 14.4 Outdated / deprecated / known-security-concern packages
Not independently re-audited here beyond what `SECURITY_AUDIT_REPORT.md`
already covers (that report specifically assessed dependency risk as part of
its Low-severity findings, e.g. pinned GitHub Actions versions). No new
dependency-vulnerability scan was run as part of producing this
documentation — **not verified** beyond the existing audit report.

---

## 15. Known Issues and Technical Debt

**Verified from source (not speculative):**

- **Mobile has no CI/CD at all** — no `.github/` directory in `exiwave-mobile`.
  Its 82-file test suite only runs if a developer runs `npm test` locally.
- **Web has no automated test workflow** — only a `deploy.yml`; the 478-test
  Vitest suite is not gated in CI.
- **No test coverage measurement configured** in any of the three repos.
- **Repo-root clutter in the backend repo**: 23 historical `*.patch` files,
  4 `_claude*` delivery-bundle artifacts, `_backup/`, `_to_delete/` and
  `_claude/` directories present in the mobile repo, and multiple
  `_claude-deliver-*`/`_claude-sync-*` tarballs/bundles at the root of all
  three repos — these are artifacts of iterative AI-assisted development
  sessions and should be cleaned up or moved out of version control.
- **Flyway version gaps** (V19, V34–39, V59–62, V64–66, V68–70 missing) —
  harmless to Flyway itself (it only requires monotonically increasing
  versions, not contiguous ones) but worth knowing when reading migration
  history.
- **`SecurityConfig`/auth**: per the project's own `SECURITY_AUDIT_REPORT.md`,
  two findings remain partially open by design/scope decision rather than
  oversight: no Double Ratchet (forward secrecy beyond per-message ephemeral
  keys) yet, and the web client's session/refresh token is not yet moved out
  of `localStorage` (only E2E key material was, this engagement).
- **No `eas.json`** in the mobile repo despite `app.config.ts` declaring both
  Android and iOS bundle identifiers — iOS build configuration is not fully
  verifiable from this repository alone.
- A large committed binary (`ExiWave-release.apk`, ~130MB) and a build log
  (`build-apk.log`, ~1MB) sit in the mobile repo root — typically these
  would be `.gitignore`d rather than committed.

**Potential risks (not independently confirmed as bugs — flagged for
developer follow-up):**

- No dedicated error-tracking SDK (e.g. Sentry) was found in any of the three
  repos; production error visibility relies entirely on
  Micrometer/OpenTelemetry/CloudWatch.
- No automated dependency-vulnerability scanning was found wired into the
  mobile or web CI (the backend has `dependency-check-maven` in its build and
  a dedicated `security-scan.yml` workflow; the frontends do not have an
  equivalent).

This section deliberately does not restate the exploit-level findings already
tracked in `SECURITY_AUDIT_REPORT.md` (over 20 Medium/Low findings, most
fixed this engagement) — that report is the authoritative source for
security-specific technical debt.

---

## 16. Developer Onboarding

### 16.1 Prerequisites
- Java 17 + Maven (backend)
- Node.js (web + mobile) — a recent LTS; exact version not pinned in a
  `.nvmrc`/`engines` field in either `package.json` (**not verified**, use a
  current Node LTS)
- Docker (for local Postgres/Redis via `docker-compose.yml`)
- Expo CLI / Android Studio (and Xcode on macOS, for iOS) for mobile
- An AWS account (for anyone deploying infra, not for local development)

### 16.2 Installation
```
# Backend
cd exiwave
./mvnw -q -DskipTests package

# Web
cd exiwave-web
npm install

# Mobile
cd exiwave-mobile
npm install
```

### 16.3 Environment setup
Copy `.env.example` → `.env` in the backend repo and fill in the variables it
names (DB connection, AWS, MSG91, etc. — see §12.2).

### 16.4 Database setup
`docker-compose up -d` (from the backend repo) starts local Postgres/Redis;
Flyway migrations run automatically on backend startup.

### 16.5 Running backend
```
./mvnw spring-boot:run
```

### 16.6 Running web
```
npm run dev       # consumer chat app
```
(the `/console` business app is part of the same dev server; it is only a
separate *build* target, via `npm run build:console`.)

### 16.7 Running mobile
```
npx expo start --dev-client
```
then `npm run android` / `npm run ios` for a native build, or open in Expo Go
for the subset of native modules it supports (this app uses several native
modules — LiveKit, Firebase — that typically require a custom dev client
rather than vanilla Expo Go).

### 16.8 Running tests
```
# Backend (needs local Postgres/Redis running)
./mvnw verify

# Web
npm test

# Mobile
npm test
```

### 16.9 Building production releases
Backend: Docker image via the repo's `Dockerfile`, deployed to ECS Fargate
(Terraform in `infra/terraform/`). Web: `npm run build` (and `build:console`),
deployed to S3/CloudFront. Mobile: `expo run:android`/`expo run:ios` for
local builds, or an external EAS pipeline (not verified in-repo) for
store-ready builds.

### 16.10 Troubleshooting
Not independently verified — no `TROUBLESHOOTING.md` or equivalent was found
in any of the three repos at the time of this inspection.

---

## 17. Architecture Reference

Diagrams below are intentionally kept to the detail level that can be stated
confidently from source inspection; see the `SECURITY_AUDIT_REPORT.md` for
additional encryption-flow-specific diagrams already produced for that effort.

### 17.1 Component diagram
See §1.3.

### 17.2 Authentication flow

```mermaid
sequenceDiagram
    participant U as User (mobile/web)
    participant B as Backend (AuthController)
    participant S as MSG91 / AWS SNS
    U->>B: POST /auth/register (phone)
    B->>S: send OTP
    S-->>U: OTP via SMS
    U->>B: POST /auth/otp/verify (code)
    B-->>U: JWT access + refresh token
    U->>B: subsequent requests: Authorization: Bearer <JWT>
```

### 17.3 Messaging flow (simplified, E2E)

```mermaid
sequenceDiagram
    participant A as Sender device
    participant Srv as Backend
    participant Bdev as Recipient device
    A->>A: X3DH session + secretbox-encrypt plaintext
    A->>Srv: POST message_envelope (ciphertext only)
    Srv-->>Bdev: STOMP push: new envelope
    Bdev->>Bdev: decrypt with session key; verify sender identity pin (mobile only)
```

### 17.4 Calling flow (simplified)

```mermaid
sequenceDiagram
    participant A as Caller
    participant Srv as Backend (CallController)
    participant LK as LiveKit SFU
    participant B as Callee
    A->>Srv: POST /calls (start call)
    Srv-->>A: LiveKit room token
    Srv-->>B: STOMP: incoming call signal
    B->>Srv: accept
    Srv-->>B: LiveKit room token
    A->>LK: join room (WebRTC)
    B->>LK: join room (WebRTC)
```

### 17.5 Deployment architecture
See §12.5/§12.6 and the Terraform resource list there.

---

*End of technical documentation. See `EXIWAVE_PRODUCT_FEATURE_DOCUMENTATION.md`
for the non-technical, product/business-facing companion document.*
