# ADR-0102 — Channel capability registry with numbered-text fallback

Date: 2026-11-03 · Status: accepted

## Context
Workflows must run on many channels (ExiWave app/web, WhatsApp, SMS, email, voice…), and each channel can show different things. Only the ExiWave app and web are connected today. The others need provider accounts or aren't built yet.

## Decision
- `ChannelCatalog` declares, for every channel:
  - its capabilities (button and list limits, sections, product cards, media, receipts, end-to-end encryption, whether business-started messages need templates);
  - its **availability**: LIVE, NEEDS_PROVIDER (with the exact requirement) or PLANNED.
- The builder and Channels page get a step × channel matrix: NATIVE, FALLBACK (numbered text), UNSUPPORTED.
- The runtime contract stays: every interactive message carries a numbered plain-text fallback, and replies match by tap, number or option name. A channel without buttons therefore still works.
- Capabilities live in code until a second live channel exists. Then a `business_channel` table (credentials, status, health) is added behind the same contract. No table is created for channels that can't be connected.

## Consequences
- The UI never shows a channel as connected without a real integration.
- Adding WhatsApp later means a connector implementing send/receive plus template rules. Workflows don't change.
