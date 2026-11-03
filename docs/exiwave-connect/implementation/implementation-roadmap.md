# ExiWave Business Connect — roadmap (from 3 Nov 2026)

Order follows master-prompt §17 priorities, skipping what's already built (see `platform-audit-2026-11.md`).

| # | Milestone | Status | Notes |
|---|---|---|---|
| A | Business self-registration + industry catalogue | **DONE** | V44; `BusinessRegistrationIT`; console Register / Industries / go-live checklist |
| B | Channel capability discovery | **DONE (registry)** | `ChannelCatalog`; builder hint; Channels page. External channels are listed, not connected. |
| C | Builder: undo/redo, copy/paste, export/import | **DONE** | Console E2E |
| D | Richer chat steps | NEXT | Media message (image/document/video by https URL on allowed domains); interactive list with **sections + descriptions** (WhatsApp-style "Menu" sheet; app rendering); delay/wait; OTP verification step (customer's own ExiWave session proves the phone — no SMS cost) |
| E | Inbox for teams | NEXT | Assign to agent/department, tags, internal notes, SLA timers, close/reopen; agent view in the app |
| F | AI workflow generator | PLANNED | Describe → draft workflow + missing-config list → owner edits → publish. Uses the configured AI provider; never invents endpoints or credentials. Needs an AI key in production (cost: approval gate). |
| G | Sector template marketplace | PLANNED | Browse by sector/sub-industry; healthcare, hospitality, education, banking packs |
| H | WhatsApp Business channel | **BLOCKED** | Needs a Meta Business account, WABA phone number, display-name approval and per-conversation fees: owner approval + account. Built behind the channel contract when available. |
| I | Website chat widget | PLANNED | Embeddable script; anonymous visitor sessions; same engine |
| J | Inbound SMS / email conversations | PLANNED | Needs provider inbound webhooks; DLT templates for India |
| K | Analytics: CSAT, conversion, agent performance | PLANNED | |

## Approval gates (stop only that item)
- WhatsApp / Telegram / Meta channels: external accounts and paid messaging.
- AI generator in production: AI provider key and usage cost.
- Any production deploy: owner runs it (scripts and Terraform documented in RUNBOOK and the project docs).
