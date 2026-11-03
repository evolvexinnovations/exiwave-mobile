# ADR-0101 — Industry catalogue as master data; businesses register themselves

Date: 2026-11-03 · Status: accepted

## Context
The master prompt asks for 40+ sectors with sub-industries, addable without code. It also asks that any business can register itself.
Before this ADR, `organization.industry` was an 11-value enum (it drives templates, verification rules and tick colours), and only platform admins created organizations.

## Decision
- **Catalogue:** a new `industry` table (code, parent, name, labels in other languages, sort order, active, **family**).
  - **Family** is one of the existing 11 enum values. It keeps the verification rules (documents, work-email domains, tick colour) stable.
  - Platform admins add, rename and retire entries in the console.
  - The engine never branches on industry codes.
- `organization.industry_code` and `organization.sub_industry_code` reference the catalogue. `organization.industry` (the family) is derived from the chosen entry.
- **Self-registration:** any signed-in user can call `POST /connect/register`.
  - They become ORG_OWNER.
  - Limits: 3 organizations per person and 5 registrations per day.
  - Names that imitate a bank or authority are recorded in the audit log and flagged again at verification.
  - Self-registration can be switched off with `exiwave.connect.trust.self-registration=false`.
- Nothing a self-registered business builds can answer customers until it passes the trust gate (ADR in `business-verification-and-plans`: reviewed tick + paid plan).

## Consequences
- New sectors are data, not deploys. Changing an entry's family changes the rules for *new* verifications only; existing ticks stay.
- Migration V44 carries existing organizations' enum value over to a catalogue sector.
