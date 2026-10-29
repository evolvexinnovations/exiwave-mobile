# ExiWave Connect — Implementation plan

Work happens on branch `feature/connect-conversations` created from `prod/www-and-connect` (Connect is not on `main` yet).
Small slices, each with tests; nothing is committed, pushed or deployed without the owner's go-ahead.

## Requirement matrix
| Requirement | Exists | Modify | New | Depends on | Security | Tests | Acceptance |
|---|---|---|---|---|---|---|---|
| Org management & roles | org, members, 4 roles | add ORG_OWNER, PUBLISHER, INTEGRATION_ADMIN, SUPPORT_AGENT; profile fields (industry, logo, contact) | — | — | server-side permissions | role × endpoint matrix IT | each role can do exactly its row in SECURITY_MODEL §4 |
| Business identity | — | `app_user.account_type`, `Platform.CONNECT_AGENT` | business_account, agent keys, discovery API | D-1, D-2 | key encryption, verified badge | unit (keys), IT (create/discover) | app user finds "Fashion Hub" by handle |
| Service & product catalog | citizen services | — | catalog_item, allowed domains, UI | — | URL allow-list | IT + web tests | CRUD + validation, paged |
| Visual builder | React Flow builder, node registry | node palette by kind, conversation preview pane | conversation nodes | engine wait | no code nodes | web vitest + validator unit | welcome-and-menu workflow builds & validates |
| Lifecycle & versions | draft/publish/versions/restore | PAUSED/RETIRED naming, rollback endpoint, version pinning for conversations | simulate, import/export | — | publish permission | IT publish→edit→publish→rollback | E2E-5 |
| Conversation runtime | engine (run-to-completion) | WAITING_INPUT, resume | router, inbox, state, reply composer, Java NaCl | D-2 | tenant from recipient, no content at rest | unit router/crypto; IT end-to-end via messaging API | E2E-1 |
| Mobile sync | messaging, rich kinds, push | chat bubbles, header, notifications | business search, deep link, bmenu/bbuttons/bproducts/bcard/bstatus, bselect | runtime | disclosure, content-free push | tsx tests for kinds/validators; device test on APK | "Hi" → menu on a real phone |
| Retail | Call API | — | PRODUCT_CATALOG connector (mapping), product nodes, checkout link node | catalog, runtime | allowed domains | IT with a stub catalog server (marked SIMULATED) | E2E-2 |
| Webhooks hardening | HMAC | timestamp, event inbox | — | — | replay protection | IT | duplicate → no second effect |
| Fraud / security alerts | — | — | alert rules, alerts, deliveries, customer link, templates, ack | runtime, webhooks | SECURITY_MODEL §3 | IT synthetic events | E2E-3 |
| Industry templates | `Templates.java` (citizen) | — | recruitment, education, corporate, real estate, automotive, logistics templates (JSON only) | M2–M5 | no fake live integrations | template validate unit test | templates validate & simulate |
| Dashboard & analytics | org dashboard | add conversations, delivery, alerts by severity | — | M3–M6 | tenant scoped | IT | numbers match DB counts, ranges labelled |

## Milestones
| # | Scope | Exit criteria |
|---|---|---|
| **0** | This audit + docs + baseline | owner approves D-1, D-2 and this plan |
| 1 | V25/V26, roles, org profile fields, business accounts (+ agent keys, Java NaCl + cross-test vs tweetnacl), catalog items, allowed domains, discovery API, web screens | authorized org manages its business account and catalog; IT + web tests green |
| 2 | Conversation node types + validator rules + builder palette + simulator (no runtime yet) | welcome-and-menu workflow configured, validated, simulated in the console |
| 3 | V27, WAITING_INPUT, inbox, router, state, reply composer, `sendAsBusiness`, version pinning, rollback | IT: customer API client sends encrypted "Hi" through `/messages/direct` → receives encrypted menu via `/messages/sync`; selection resumes; history shows version |
| 4 | Mobile: kinds, bubbles, selection controls, business header/disclosure, search, deep links, push text | on a real device: "Hi" → correct org menu → selection → response (owner runs the APK) |
| 5 | Product catalog connector, product nodes, checkout links | E2E-2 with a clearly labelled test catalog |
| 6 | V28, webhook hardening, alert rules, alerts, deliveries, customer link, ack | E2E-3 with synthetic data |
| 7 | Industry templates | templates validate/simulate on the same engine |
| 8 | Security review, load test (k6 against staging), accessibility pass, runbooks, staging deploy | release checklist; blockers resolved or accepted by owner |

## Release blockers carried forward
`otp_test_numbers = "*"`; SMS/DLT delivery; RDS public access + password rotation (earlier status doc); web & mobile not in git.
