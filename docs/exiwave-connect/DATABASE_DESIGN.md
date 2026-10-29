# ExiWave Connect — Database design

PostgreSQL 16, Flyway, `validate-on-migrate`. Existing Connect schema: `V22__exiwave_connect.sql` (16 tables:
platform_admin, organization, org_member, org_invitation, connector, connector_call, workflow, workflow_version,
workflow_execution, node_execution, service_definition, service_request, connect_task, connect_notification,
api_credential, engine_heartbeat). **V23/V24 are reserved by uncommitted community patches → new work starts at V25.**

## New migrations (all additive; no drops, no type narrowing)
| Migration | Tables / changes | Key constraints |
|---|---|---|
| `V25__connect_business_accounts` **(built, M1)** | `app_user.account_type` (PERSON/BUSINESS, CHECK); `org_member.role` / `org_invitation.role` widened to VARCHAR(24) for the new roles; `organization` + industry, logo_url, website, contact_email, contact_phone, `allowed_link_domains` (comma list — a column instead of the planned table: ≤ 20 entries, always read with the org); `business_account`; `business_agent_key` (AES-GCM `secrets_enc`, one row per key version, ACTIVE/RETIRED) | `business_account.handle` UNIQUE on lower(handle); `user_id` and `agent_device_id` UNIQUE FKs; partial unique index: one ACTIVE agent key per account |
| `V26__connect_catalog` **(built, M1)** | `catalog_item` (type, name, description, category, image_url, display_order, availability, price_minor + currency, external_id, action_type, url, workflow_id, service_id, localized JSON, status) | CHECK price ≥ 0, currency `^[A-Z]{3}$`, price ⇔ currency; UNIQUE (org_id, external_id) when set; FKs to workflow / service_definition |
| `V27__connect_conversations` | `connect_inbound` (inbox), `conversation_state`; `workflow_execution.status` gains `WAITING_INPUT`; `workflow.kind` (`AUTOMATION`/`CONVERSATION`) + `entry` flag; `workflow_trigger_term` | `connect_inbound.envelope_id` UNIQUE; `conversation_state` UNIQUE (business_account_id, customer_user_id); partial unique: one entry workflow per business account |
| `V28__connect_events_alerts` | `event_inbox`, `alert_rule`, `security_alert`, `notification_delivery`, `customer_link`, `org_quota` | `event_inbox (integration_id, external_event_id)` UNIQUE; `customer_link (org_id, external_ref_hash)` UNIQUE; deliveries FK alert |

## Rules
* Every Connect table carries `org_id` and every query filters by it (service layer + `ConnectAccess`).
* `workflow_version` rows stay immutable (no UPDATE path in code; publication = pointer on `workflow`).
* No message content in any table. `conversation_state.vars` holds only variables a node declares `persist: true`;
  validator rejects persisting fields named like secrets (`password`, `otp`, `card`, `cvv`, `pin`, `token`).
* Secrets: connector credentials and agent private keys are AES-GCM ciphertext (`SecretCipher`, key from
  Secrets Manager `connect-secret-key`); only references appear in workflow JSON.
* Retention (housekeeping job, existing `ConnectHousekeeping`): `connect_inbound` 7 d, `event_inbox` 30 d,
  `conversation_state` expired + 7 d, executions per org setting (default 90 d), alerts/deliveries 180 d.
* Images are URLs (object storage), never BLOBs.
* Rollback: each migration has a documented down script in `docs/exiwave-connect/rollback/` (drop new tables/columns),
  to be run only with a fresh RDS snapshot.
