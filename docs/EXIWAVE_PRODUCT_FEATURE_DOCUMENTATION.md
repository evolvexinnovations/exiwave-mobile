# ExiWave — Complete Product & Feature Documentation

*This document explains ExiWave in plain language for business stakeholders,
product managers, sales and marketing teams, customers, investors, new
employees, and anyone else who wants to understand what ExiWave does without
reading code. Every feature named below was confirmed to exist in the actual
application (as of 2026-12-06) — nothing here is a roadmap item or an
assumption from a feature's name alone.*

---

## 1. Product Introduction

### What is ExiWave?
ExiWave is a private messaging app — in the same family as WhatsApp, Signal or
Telegram — that also includes a built-in platform for businesses to run
automated, chat-based customer conversations. A person uses ExiWave to message
friends and family privately; a business uses "ExiWave Connect" (part of the
same app and the same account system) to talk to its customers at scale,
without a human typing every reply.

### Why was it created?
To combine two things that are normally sold as separate products: a genuinely
private messaging app (with real end-to-end encryption, not just a privacy
claim) and a no-code tool for businesses to automate customer conversations
over chat.

### What problems does it solve?
- For individuals: a private way to message, call, and share with friends,
  family, and communities, with the content of conversations encrypted so
  that even ExiWave's own servers cannot read message text.
- For businesses: a way to register, get verified, and go live with an
  automated chat assistant (built visually, with drag-and-drop, or generated
  from a plain-language description) without hiring developers — complete
  with a shared team inbox, a product catalog, order handling, and pricing,
  all inside the same app their customers already use to message friends.

### Who can use it?
Anyone with a phone number can create a personal ExiWave account. Any
business can additionally register a business account, go through a
verification process, and publish a customer-facing chat workflow.

### What makes it different?
Most consumer messaging apps don't offer a serious business-automation
platform; most business-chat platforms aren't end-to-end encrypted messaging
apps in their own right. ExiWave is both at once, from one account system.

### Product vision
A single chat surface where personal conversations stay private by default,
and businesses can build and run customer conversations without needing an
engineering team — all without leaving the app.

---

## 2. Platform Availability

### ExiWave Web
A browser-based client, used the same way WhatsApp Web works: you link it to
your phone by scanning a QR code (or an equivalent linking flow), after which
you can chat from a desktop browser. The web app also hosts the entire
**ExiWave Connect business console** — the dashboard a business uses to build
and manage its automated conversations, team inbox, catalog, and verification.

### ExiWave Mobile
A native-feeling app built with React Native, available for **Android** (a
release build and native project are present) and **iOS** (the app is
configured for iOS, but it is built through a managed cloud build process
rather than a project checked directly into the code — so iOS availability
depends on that external build pipeline being run; this document can confirm
the app is *built for* iOS but cannot independently confirm it is currently
*published* to the App Store).

### Supported operating systems
Android and iOS (mobile), any modern desktop browser (web).

### Platform-specific differences
Only the mobile apps can make voice/video calls and host group voice chat
rooms through the device's microphone/camera, store things locally in a
phone-native database, and show push notifications the operating-system way.
The web app relies on the same realtime connection and encryption but is
secondary — it mirrors a phone account rather than being a fully independent
account, the same model WhatsApp Web uses. The business console
(ExiWave Connect) is currently a web-only experience.

---

## 3. Complete Feature Catalogue

| Feature | Description | Who Can Use It | How It Works | Business Value | Platform |
|---|---|---|---|---|---|
| Private 1:1 messaging | End-to-end encrypted direct messages | Everyone | Messages are encrypted on your device before they ever leave it; ExiWave's servers only ever see scrambled data | Core trust proposition — private by default | Web + Mobile |
| Group messaging | Multi-person encrypted chats | Everyone | Create a group, add members, each message is encrypted separately for every member's device | Supports families, teams, communities | Web + Mobile |
| Voice calls | 1:1 voice calling | Everyone | Calls are carried over a dedicated real-time media system (LiveKit), not through the regular chat servers | Replaces a phone call with an in-app one | Mobile only |
| Video calls | 1:1 video calling | Everyone | Same real-time media system as voice calls, with video | Face-to-face conversation without leaving the app | Mobile only |
| Group calls | Multi-person voice/video calls | Everyone | Same media system, extended to multiple participants | Team/family group calling | Mobile only |
| Group voice chat rooms | Drop-in audio rooms (like a live audio lounge) | Everyone | Anyone in the room can speak; others can listen and join in | Community/event use cases (live audio) | Mobile only |
| Call links | A shareable link that starts/joins a call | Everyone | Generate a link, send it anywhere (even outside ExiWave); whoever opens it joins the call | Easy ad-hoc calling, including with people not yet in your contacts | Mobile (link creation), anyone (joining) |
| ExiWave SIP (PSTN calling) | Calling out to/from regular phone numbers | Businesses (primarily) | The app bridges to traditional telephone networks via SIP trunking | Lets a business call customers' real phone numbers from the app | Backend-powered, business-facing |
| Broadcast channels | One-to-many announcement channels (like a public feed) | Everyone (follow); channel owners (post) | A channel owner posts; followers see posts and can react | Lets a brand, creator, or community broadcast to many people at once | Web + Mobile |
| Communities ("Circles") | Larger group spaces that can contain multiple topic groups | Everyone | Create or join a community; communities can go through a verification process | Supports larger, structured communities (not just flat group chats) | Mobile primarily |
| Status / stories | Short-lived photo/text updates visible to your contacts | Everyone | Post a status; it can be liked and viewed by your audience; a "go live" status mode also exists | Casual, ambient sharing (same concept as WhatsApp/Instagram Stories) | Mobile |
| Scheduled messages | Write a message now, send it later automatically | Everyone | Compose a message and pick a future send time | Useful for reminders, time-zone-aware sending | Mobile (feature is surfaced there) |
| File & media sharing | Send photos, videos, documents, and large files | Everyone | Media is encrypted before upload; large files use a dedicated chunked transfer system | Full-featured sharing, not just small attachments | Web + Mobile |
| Chat backup | Back up your chat history (encrypted) and restore it on a new device | Everyone | A backup key protects your history; restoring on a new device unlocks it with that key | Protects against losing history when switching phones | Mobile primarily |
| Device linking / multi-device | Use ExiWave from more than one device at once | Everyone | Link a new device (e.g. the web app) to your account; it gets its own encryption identity, pinned to your account | Matches the convenience of WhatsApp's multi-device model | Web + Mobile |
| Device/account transfer | Move your whole account and chat history to a new phone | Everyone | A guided transfer flow moves everything to the new device | Reduces friction when upgrading phones | Mobile |
| Contacts | See which of your phone contacts are on ExiWave | Everyone | Contacts sync (with permission) against ExiWave's user directory | Standard "who do I already know on here" discovery | Mobile |
| User profiles | Name, photo, about text, and privacy controls for who can see them | Everyone | Edit your profile; control visibility per-field (e.g. photo visibility, phone visibility) | Lets people present themselves and control their privacy precisely | Web + Mobile |
| Presence / last seen | See when a contact was last online | Everyone (subject to their privacy settings) | Presence is tracked and shared according to each user's own privacy choice | Familiar messaging-app convenience, user-controlled | Web + Mobile |
| Privacy controls | Fine-grained control over who sees your photo, "about", phone number, last-seen, group-add permission, etc. | Everyone | Each setting can be set independently (e.g. "everyone", contacts only, nobody) | Gives users real control, not an all-or-nothing switch | Web + Mobile |
| Passkey / biometric login | Sign in without typing a password, using your device's built-in biometrics or security key | Everyone | Uses the WebAuthn/passkey industry standard | Faster, more secure login than passwords alone | Web + Mobile |
| Shopping lists | Create and share simple lists | Everyone | Create a list, add items, optionally share it | Lightweight personal/shared productivity feature | Mobile |
| In-chat games | Play games with contacts directly inside a chat | Everyone | Start a game room, invite others, play (includes at least a Ludo-style board game) | Adds a social/entertainment layer to messaging | Mobile |
| Exi — AI assistant | A built-in AI assistant you can talk to by text or voice | Everyone (subject to beta access) | Ask Exi questions or give it tasks (e.g. manage a shopping list, remind you of a date); it remembers relevant context over time | Differentiates ExiWave from plain messaging apps | Mobile (voice features), Web + Mobile (text) |
| Important dates / reminders | Save and get reminded about dates that matter | Everyone | Save a date; the system reminds you ahead of it | Practical, everyday utility | Mobile |
| Abuse reporting | Report a user, message, or business for abuse | Everyone | Submit a report; it's reviewed through the admin system | Trust & safety | Mobile |
| **ExiWave Connect: Business registration** | A business signs up and creates a business account | Businesses | Register through a guided setup flow; pick an industry template to start from | Lowers the barrier for a business to get started | Web (Connect console) |
| **ExiWave Connect: Business verification & trust** | A business proves it's legitimate (e.g. via GSTIN or document checks) and gets a trust/verification badge | Businesses | Submit verification evidence; the system runs fraud/trust checks and a human reviewer can acknowledge high-risk cases | Protects customers from impersonation and fraud; protects legitimate businesses' reputation | Web (Connect console) |
| **ExiWave Connect: No-code workflow builder** | Build an automated chat flow visually, by dragging and connecting steps | Businesses | A drag-and-drop canvas lets a non-developer design how the chatbot should respond and act | The core differentiator — automation without hiring developers | Web (Connect console) |
| **ExiWave Connect: AI workflow generation** | Describe what you want in plain language and have a workflow generated for you | Businesses | Type a description of the desired conversation flow; the system proposes a working workflow to refine | Even faster than building by hand | Web (Connect console) |
| **ExiWave Connect: Workflow pricing** | Pay based on the size/complexity of the workflow you run | Businesses | Pricing scales with workflow size and usage, with a launch grace period | Clear, usage-aligned pricing model | Web (Connect console) |
| **ExiWave Connect: Shared team inbox** | Multiple team members handle customer conversations from one inbox | Businesses | Conversations can be tagged, assigned to a department, noted, and tracked as tasks; a workflow can hand off to a human when needed | Lets a team scale customer support without losing context | Web (Connect console) |
| **ExiWave Connect: Product catalog & orders** | Attach a product catalog to the chat and let customers order through it | Businesses | Import a catalog (including from an existing retail system), customers browse/order inside the chat | Turns chat into a sales channel | Web (Connect console) |
| **ExiWave Connect: Business messaging API** | Let a business's own systems send/receive messages programmatically | Businesses (technical) | A dedicated API for business messaging, separate from the consumer app's internal API | Enables integration with a business's existing CRM/support tools | API (used by businesses' own systems) |
| **ExiWave Connect: Analytics** | See how your automated conversations are performing | Businesses | A dashboard of conversation/engagement metrics | Lets a business measure and improve its chat automation | Web (Connect console) |
| **ExiWave Connect: Approvals** | Require a second person's sign-off before a sensitive automated action happens | Businesses | A configurable multi-approver approval step inside a workflow | Adds safety/oversight to automation | Web (Connect console) |
| **ExiWave Connect: Security alerts** | Automatic alerts when something looks like fraud or a security risk | Businesses | The system raises an alert; a linked customer can also be notified and asked to confirm | Protects both the business and its customers | Web (Connect console) + customer-facing notification |
| App-level administration | Platform staff can manage users, organizations, and moderate content | ExiWave's own admin/support team | A dedicated admin console | Keeps the platform healthy and compliant | Web (admin console) |

*Not limited to the above* — every feature in this table was found in the
actual codebase; features not listed here were not found as implemented
functionality (as opposed to a name that merely appears somewhere in the
code without a working feature behind it).

---

## 4. User Journeys

### New user registration
1. Open the app and enter your phone number.
2. Receive a one-time code by SMS and enter it to verify.
3. Optionally set a password as a second way to sign in.
4. Set up your profile (name, photo).

### Login
Enter your phone number and verify via OTP, your password, or — if you've set
one up — a passkey (biometric/security-key sign-in, no password needed).

### Profile setup
From Settings, set your display name, profile photo, and "about" text, and
choose who can see each one (everyone, your contacts, or nobody).

### Finding contacts
ExiWave checks which of your phone's existing contacts already use ExiWave
(with your permission) so you can start chatting with people you already know.

### Starting conversations
Pick a contact and send a message — it's encrypted automatically; there's no
separate "turn on encryption" step.

### Creating groups
Start a new group, name it, add members from your contacts, and start
chatting — every member's device gets its own encrypted copy of each message.

### Joining communities
Find or get invited to a community ("Circle"); some communities go through a
verification process, giving members extra confidence in who they're
interacting with.

### Sending media
Attach a photo, video, document, or file to a message the same way you'd send
text; large files use a dedicated transfer path so they don't time out.

### Making voice calls
Tap the call button on a contact's chat; the call connects over ExiWave's
dedicated calling system.

### Making video calls
Same as a voice call, with your camera on.

### Sharing statuses
Post a photo or text update that your contacts can view for a limited time,
and optionally go "live."

### Using scheduled messages
Write your message, choose a future date/time, and ExiWave sends it for you
automatically.

### Using the AI assistant (Exi)
Open the Exi assistant and type or speak a request — ask it a question, have
it manage a shopping list, or remind you of an important date. Exi remembers
relevant context across conversations (within its memory settings).

### Using workflows (for businesses)
1. Register a business account and complete verification.
2. Pick an industry template or start from scratch.
3. Build the conversation flow visually (drag-and-drop) or describe it in
   plain language and let the system generate a first draft.
4. Test it in a simulator before it talks to real customers.
5. Publish it, and route conversations it can't handle to your team's shared
   inbox.

### Using other available capabilities
Playing an in-chat game, managing a shopping list, setting an important-date
reminder, and reporting abusive content are all available from within the
relevant chat or settings screen.

---

## 5. Feature-by-Feature Explanation

*(For brevity, this section expands on features whose purpose or mechanics
benefit from more detail than the catalogue table in §3 already gives; every
feature in §3 is "live" functionality found in the app, available on the
platform(s) noted there.)*

**End-to-end encryption** — What it does: scrambles your message content on
your own device before it's sent, so that only the person (or group members)
you're talking to can unscramble it. Why it exists: so that even ExiWave
cannot read the content of your private conversations. How users access it:
automatically — there is nothing to turn on. What happens after you send a
message: it travels across the internet and sits on ExiWave's servers only as
unreadable scrambled data, until the recipient's device unscrambles it.
Availability: Web + Mobile, using the same underlying encryption method on
both so a conversation stays protected regardless of which device you're
using it from.

**Multi-device / device linking** — What it does: lets you use ExiWave from a
second device (like a browser) while staying linked to your main phone
account, the same way WhatsApp Web works. Why it exists: convenience, without
giving up the privacy model of the phone being the "home" of your account.

**Business verification & trust** — What it does: checks a business's
identity and legitimacy before (or while) it talks to customers at scale. Why
it exists: to prevent impersonation and fraud on a platform that lets
businesses automate conversations at scale — a bigger trust requirement than
an individual chatting with friends. What happens after: a verified business
gets a trust indicator; high-risk cases can require a human reviewer's
acknowledgement before the business can proceed.

**No-code workflow builder** — What it does: lets someone without
programming experience design exactly how an automated conversation should
flow — what the bot says, what it asks, when it hands off to a person. Why it
exists: most small and medium businesses can't afford to hire developers to
build a custom chatbot; this removes that barrier entirely.

---

## 6. Security and Privacy

*(Stated only for capabilities that are actually implemented, per source
inspection — not aspirational claims.)*

- **Message content is end-to-end encrypted** on both the web and mobile
  apps, using the same underlying encryption approach, so conversations
  look the same regardless of which device sent them.
- **On mobile, ExiWave checks that a message genuinely comes from the person
  it claims to**, the first time you talk to someone, and flags it if that
  ever unexpectedly changes — similar in spirit to WhatsApp's "security code
  changed" notice. This specific check is not yet available on the web app.
- **Granular, per-field privacy controls** — a user can independently decide
  who can see their profile photo, "about" text, phone number, last-seen
  time, and who can add them to groups.
- **Passkey support** — users can sign in with their device's built-in
  biometric security (fingerprint/face) or a hardware security key instead
  of a password.
- **Business verification** reduces the chance that an unverified or
  fraudulent business can impersonate a legitimate one.
- **What ExiWave does not yet claim**: full "disappearing message" forward
  secrecy beyond the encryption described above is still being developed
  (an industry-standard technique called a "Double Ratchet," used by apps
  like Signal, is not yet implemented) — this is openly tracked as a known,
  not-yet-closed gap rather than a hidden one.

This section intentionally avoids restating a full security audit; a
separate, detailed `SECURITY_AUDIT_REPORT.md` document covers that in
technical depth for the engineering team.

---

## 7. Product Comparison and Differentiation

ExiWave sits at the intersection of two product categories that are usually
separate:

- **Consumer encrypted messaging** (the category WhatsApp, Signal, and
  Telegram compete in): ExiWave offers the same core experience — 1:1 and
  group chat, voice/video calling, status updates, channels, communities —
  with end-to-end encryption on both its web and mobile clients.
- **No-code business chat automation** (the category platforms like
  Intercom, Freshchat, or WhatsApp Business API resellers compete in):
  ExiWave offers a visual, no-code (or AI-generated) workflow builder, a
  shared team inbox, business verification, a product catalog with ordering,
  and usage-based pricing — built directly into the same app and account
  system its consumer users already have.

The differentiator is having both in one place, under one account model,
rather than a business needing to bolt a third-party chatbot platform onto a
messaging channel it doesn't otherwise control. This document does not make
unsupported claims about how ExiWave compares to any named competitor's
current feature set, pricing, or market share — those claims would require
verification outside this codebase.

---

## 8. Complete Product Navigation Guide

### Mobile app — top-level areas (from the app's own screen/route structure)
Home (chats list), Calls, Status, Communities, Channels, Settings. Within
Settings: Account, Privacy, Security, Chats, Notifications, Storage &
Data, Help, Linked Devices, App Lock, Change Number, Blocked Contacts,
Language. A dedicated "Exi" area hosts the AI assistant. Admin-only users
additionally see an Admin area.

### Web app — consumer client
A chat list and an open conversation pane, mirroring the layout of similar
web messaging clients, reached after linking the web client to a phone
account.

### Web app — ExiWave Connect business console (`/console`)
Dashboard, Workflows (list + visual Builder + AI-generated Create Workflow),
Inbox (shared team inbox) and Conversations, Catalog (+ Catalog Sources for
imports), Business Trust (verification status), Pricing, Analytics, Industry
picker/Guided Setup (onboarding), Organizations/People/Users (team
management), Security/Threats/Audit (security monitoring), API Management
(for the Business Messaging API), and a Sign-In screen for business accounts.

### Admin console (platform staff)
A separate administrative app area for ExiWave's own staff to manage users,
organizations, and platform-wide moderation and security settings.

---

## 9. Frequently Asked Questions

**Is ExiWave end-to-end encrypted?**
Yes, for message content, on both the mobile and web apps.

**Can I use ExiWave on more than one device?**
Yes — link additional devices (such as the web app) to your main account,
similar to how WhatsApp Web works.

**Can I back up my chat history?**
Yes, through the app's backup feature, protected by a backup key.

**What happens if I lose my phone?**
The account/device-transfer and backup features are designed to help you
move your account and chat history to a new device; consult the app's own
in-product guidance for the exact current recovery steps, since this is a
product-support question rather than one this documentation effort verified
end-to-end.

**Can a business automate its customer conversations without hiring a
developer?**
Yes — that's the purpose of ExiWave Connect's no-code visual workflow builder
and its AI-assisted workflow generation.

**Does ExiWave verify businesses before they can message customers at
scale?**
Yes, through a verification and trust-check process in ExiWave Connect.

**Is ExiWave available on iPhone?**
The app is built and configured for iOS; this documentation cannot confirm
from the codebase alone whether it is currently published on the App Store,
since iOS builds for this app go through an external cloud build process
rather than a project stored in this repository.

**Can businesses sell products directly in chat?**
Yes, through ExiWave Connect's product catalog and order-handling features.

**Is there an AI assistant?**
Yes — "Exi" — available by text and, on mobile, by voice.

---

## 10. Product Glossary

| Term | Meaning |
|---|---|
| **End-to-end encryption (E2E)** | Content is scrambled on the sender's device and can only be unscrambled by the intended recipient(s) — not even ExiWave can read it in transit. |
| **ExiWave Connect** | The business side of ExiWave: registration, verification, no-code workflow builder, team inbox, catalog, pricing, analytics. |
| **Workflow** | An automated conversation flow a business designs for its customers to interact with. |
| **Circle (Community)** | A larger group space on ExiWave, which can be verified for added trust. |
| **Channel** | A one-to-many broadcast feed that people can follow. |
| **Linked device** | A second device (e.g. a browser) connected to your main ExiWave account, the same way WhatsApp Web links to a phone. |
| **Passkey** | A way to sign in using your device's built-in biometrics or a security key, instead of a password. |
| **Trust / verification** | A process a business goes through to prove its identity and legitimacy before serving customers at scale. |
| **Exi** | ExiWave's built-in AI assistant. |
| **Status** | A short-lived update (photo/text) visible to your contacts, similar to a "story." |
| **Call link** | A shareable link that opens directly into a voice/video call. |

---

## 11. Platform Feature Matrix

| Feature | Web | Android | iOS | Status |
|---|---|---|---|---|
| 1:1 messaging (E2E encrypted) | Fully Available | Fully Available | Fully Available | Confirmed in shared, platform-agnostic encryption code |
| Group messaging | Fully Available | Fully Available | Fully Available | Confirmed |
| Voice calls | Not Available | Fully Available | Not Verified | Calling code is mobile-only in the inspected source |
| Video calls | Not Available | Fully Available | Not Verified | Same as above |
| Group calls / voice chat rooms | Not Available | Fully Available | Not Verified | Mobile-only feature modules |
| Call links (creating) | Not Available | Fully Available | Not Verified | Mobile feature |
| Call links (joining) | Fully Available | Fully Available | Not Verified | Public call-link endpoint is platform-agnostic |
| Broadcast channels | Partially Available | Fully Available | Not Verified | Web console manages channels (business side); full consumer channel UI confirmed on mobile |
| Communities (Circles) | Not Available | Fully Available | Not Verified | Mobile feature module; no equivalent consumer UI found on web |
| Status / stories | Not Available | Fully Available | Not Verified | Mobile-only feature module |
| Scheduled messages | Not Verified | Fully Available | Not Verified | Confirmed on mobile; not confirmed as a web UI feature |
| File & media sharing | Fully Available | Fully Available | Not Verified | Both clients have media/crypto handling |
| Chat backup | Not Verified | Fully Available | Not Verified | Mobile-only backup modules found |
| Device linking | Fully Available (as the linked device) | Fully Available (as the host) | Not Verified | Core to the web app's design |
| Contacts sync | Not Available | Fully Available | Not Verified | Uses phone-native contact book; not applicable to a browser |
| Passkey sign-in | Fully Available | Fully Available | Not Verified | WebAuthn on web, `react-native-passkey` on mobile |
| Shopping lists | Not Available | Fully Available | Not Verified | Mobile feature module |
| In-chat games | Not Available | Fully Available | Not Verified | Mobile feature module |
| Exi AI assistant (text) | Not Verified | Fully Available | Not Verified | Confirmed on mobile; not confirmed as a web surface |
| Exi AI assistant (voice) | Not Available | Fully Available | Not Verified | Uses phone-native speech APIs |
| ExiWave Connect (business console) | Fully Available | Not Available | Not Available | Web-only product surface |
| No-code workflow builder | Fully Available | Not Available | Not Available | Web-only (`@xyflow/react` visual canvas) |
| Business verification | Fully Available | Not Available | Not Available | Web console feature |
| Shared team inbox | Fully Available | Not Available | Not Available | Web console feature |
| Product catalog & orders | Fully Available | Not Available | Not Available | Web console feature |

*"Not Verified" means this documentation effort found no definitive evidence
either way in the inspected source for that specific platform — it does not
mean the feature is known to be broken or unavailable, only that it could not
be confirmed from the code alone (most commonly because iOS ships through an
external build pipeline not fully represented in this repository).*

---

*End of product and feature documentation. See
`EXIWAVE_TECHNICAL_DOCUMENTATION.md` for the full engineering reference.*
