# ExiWave Connect + Admin Console — API Contracts

Base URL `https://api.exiwave.org` (local: `http://localhost:8080`). All responses use the platform envelope
`{ success, message, data }`; errors `{ success:false, errorCode, message, reference, details? }` with the existing
`ErrorCode` vocabulary (`UNAUTHENTICATED`, `PERMISSION_DENIED`, `RESOURCE_NOT_FOUND`, `VALIDATION_FAILED`,
`INVALID_STATE`, `BUSINESS_RULE_VIOLATION`, `CONFLICT`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, `DEPENDENCY_UNAVAILABLE`…).
Lists are paginated `PageResponse { items, page, size, totalItems, totalPages, hasNext }` (max 100–200 per page).
JSON `null` fields are omitted (server-wide Jackson setting) — clients must treat a missing field as null.

## Authentication & authorization

* `/api/v1/connect/**` and `/api/v1/admin/**`: `Authorization: Bearer <JWT>` (phone-OTP session, same as the app).
* Every `/connect/orgs/{orgId}/**` call is authorized in the service layer by membership role → permission
  (`Permission.java`). Non-members receive **404**; members lacking a permission **403 PERMISSION_DENIED**;
  suspended organizations are read-only (**409 INVALID_STATE** on writes).
* `/api/v1/admin/**` requires a platform role; role grants and account suspension require `SUPER_ADMIN`.
* `/api/v1/public/connect/**` (machine-to-machine): API trigger uses `X-ExiWave-Key: exw_live_…`; webhook uses
  `X-ExiWave-Signature: sha256=<hex HMAC-SHA256(secret, raw body)>`. Both accept `Idempotency-Key`.

| Role | Permissions |
|---|---|
| VIEWER | ORG_VIEW, MEMBERS_VIEW, WORKFLOW_VIEW, EXECUTION_VIEW, CONNECTOR_VIEW, SERVICE_VIEW, TASK_VIEW |
| OPERATOR | VIEWER + WORKFLOW_RUN, EXECUTION_MANAGE, TASK_MANAGE |
| BUILDER | OPERATOR + WORKFLOW_EDIT, SERVICE_MANAGE |
| ORG_ADMIN | everything incl. WORKFLOW_PUBLISH, CONNECTOR_MANAGE, MEMBERS_MANAGE, APIKEY_MANAGE, ORG_MANAGE, AUDIT_VIEW |
| PLATFORM_ADMIN (any org) | VIEWER + AUDIT_VIEW, plus Admin Console operations |
| SUPER_ADMIN (any org) | everything |

## Workflow definition (persisted JSON = editor format)

```json
{ "nodes": [ { "id": "check", "type": "CALL_API", "label": "Verify", "position": {"x": 0, "y": 120},
               "config": { "connectorId": "…", "method": "GET", "path": "/applications/{{request.reference}}" },
               "retry": { "maxAttempts": 3, "backoffMs": 1000 }, "timeoutMs": 15000 } ],
  "edges": [ { "id": "e1", "source": "trigger", "target": "check", "sourceHandle": null } ] }
```

Ports (`sourceHandle`): `out` (default), `error` (actions), `true`/`false` (CONDITION), `valid`/`invalid` (VALIDATE).
Node contracts (inputs, outputs, failure behaviour) are served by `GET /api/v1/connect/node-types`.
Templates: `{{input.x}}`, `{{vars.x}}`, `{{nodes.<id>.output.x}}`, `{{request.reference|applicantId|status|data.x}}`,
`{{execution.id}}`, `{{workflow.name}}` — lookups only, no expressions.

Node types: triggers `TRIGGER_MANUAL`, `TRIGGER_API`, `TRIGGER_WEBHOOK`, `TRIGGER_SCHEDULE` (`intervalMinutes` 5–10080),
`TRIGGER_FORM` (`serviceId`); actions `SEND_EMAIL`, `SEND_SMS`, `SEND_NOTIFICATION`, `CALL_API`, `UPDATE_RECORD`,
`CREATE_REVIEW_TASK`, `CREATE_SUPPORT_TICKET`; logic `CONDITION` (ops `EQ NEQ GT GTE LT LTE CONTAINS EXISTS NOT_EXISTS`,
match `ALL|ANY`), `VALIDATE` (`required`, `pattern`, `maxLength`), `TRANSFORM` (`set` variables).

## Status vocabularies

* Workflow: `DRAFT → PENDING_APPROVAL → PUBLISHED ⇄ DISABLED → ARCHIVED`
* Execution: `QUEUED → RUNNING → SUCCEEDED | FAILED | CANCELLED | TIMED_OUT`; node runs `SUCCEEDED | FAILED`
* Connector: `UNVERIFIED | CONNECTED | FAILING | DISABLED`, mode `LIVE | SANDBOX`
* Service: `DRAFT | ACTIVE | INACTIVE`; integration `OPERATIONAL | CONFIGURED | SIMULATED | UNAVAILABLE`
* Application: `SUBMITTED | IN_REVIEW | APPROVED | REJECTED | COMPLETED | FAILED`

## Endpoints (87)

| Method | Path | Returns (`data`) |
|---|---|---|
| GET | `/api/v1/connect/me` | `ConnectMe` |
| GET | `/api/v1/connect/invitations` | `List<InvitationView>` |
| POST | `/api/v1/connect/invitations/{id}/accept` | `MembershipView` |
| GET | `/api/v1/connect/node-types` | `List<Map<String, Object>>` |
| GET | `/api/v1/connect/orgs/{orgId}` | `OrgView` |
| PATCH | `/api/v1/connect/orgs/{orgId}` | `OrgView` |
| GET | `/api/v1/connect/orgs/{orgId}/dashboard` | `ConnectDashboard` |
| GET | `/api/v1/connect/orgs/{orgId}/members` | `PageResponse<MemberView>` |
| GET | `/api/v1/connect/orgs/{orgId}/invitations` | `List<InvitationView>` |
| POST | `/api/v1/connect/orgs/{orgId}/invitations` | `InviteResult` |
| DELETE | `/api/v1/connect/orgs/{orgId}/invitations/{id}` | `Void` |
| PATCH | `/api/v1/connect/orgs/{orgId}/members/{userId}` | `MemberView` |
| DELETE | `/api/v1/connect/orgs/{orgId}/members/{userId}` | `Void` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows` | `PageResponse<WorkflowSummary>` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows` | `WorkflowDetail` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows/{id}` | `WorkflowDetail` |
| PUT | `/api/v1/connect/orgs/{orgId}/workflows/{id}/draft` | `WorkflowDetail` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/validate` | `WorkflowValidator.Result` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/submit` | `WorkflowDetail` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/publish` | `WorkflowDetail` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/disable` | `WorkflowDetail` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/enable` | `WorkflowDetail` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/duplicate` | `WorkflowDetail` |
| DELETE | `/api/v1/connect/orgs/{orgId}/workflows/{id}` | `Void` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows/{id}/versions` | `List<VersionView>` |
| GET | `/api/v1/connect/orgs/{orgId}/workflows/{id}/versions/{versionId}` | `VersionDetail` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/versions/{versionId}/restore` | `WorkflowDetail` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/webhook/reveal` | `WebhookSecret` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/webhook/rotate` | `WebhookSecret` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/runs` | `ExecutionView` |
| POST | `/api/v1/connect/orgs/{orgId}/workflows/{id}/test` | `ExecutionView` |
| GET | `/api/v1/connect/orgs/{orgId}/executions` | `PageResponse<ExecutionView>` |
| GET | `/api/v1/connect/orgs/{orgId}/executions/export` | `ResponseEntity<String>` |
| GET | `/api/v1/connect/orgs/{orgId}/executions/{id}` | `ExecutionDetail` |
| POST | `/api/v1/connect/orgs/{orgId}/executions/{id}/retry` | `ExecutionView` |
| POST | `/api/v1/connect/orgs/{orgId}/executions/{id}/cancel` | `ExecutionView` |
| GET | `/api/v1/connect/orgs/{orgId}/connectors` | `List<ConnectorView>` |
| POST | `/api/v1/connect/orgs/{orgId}/connectors` | `ConnectorView` |
| GET | `/api/v1/connect/orgs/{orgId}/connectors/{id}` | `ConnectorView` |
| PUT | `/api/v1/connect/orgs/{orgId}/connectors/{id}` | `ConnectorView` |
| POST | `/api/v1/connect/orgs/{orgId}/connectors/{id}/test` | `TestResult` |
| POST | `/api/v1/connect/orgs/{orgId}/connectors/{id}/disable` | `ConnectorView` |
| POST | `/api/v1/connect/orgs/{orgId}/connectors/{id}/enable` | `ConnectorView` |
| GET | `/api/v1/connect/orgs/{orgId}/connectors/{id}/calls` | `PageResponse<ConnectorCallView>` |
| GET | `/api/v1/connect/orgs/{orgId}/services` | `List<ServiceView>` |
| POST | `/api/v1/connect/orgs/{orgId}/services` | `ServiceView` |
| GET | `/api/v1/connect/orgs/{orgId}/services/{id}` | `ServiceView` |
| PUT | `/api/v1/connect/orgs/{orgId}/services/{id}` | `ServiceView` |
| POST | `/api/v1/connect/orgs/{orgId}/services/{id}/activate` | `ServiceView` |
| POST | `/api/v1/connect/orgs/{orgId}/services/{id}/deactivate` | `ServiceView` |
| GET | `/api/v1/connect/orgs/{orgId}/requests` | `PageResponse<RequestView>` |
| GET | `/api/v1/connect/orgs/{orgId}/tasks` | `PageResponse<TaskView>` |
| POST | `/api/v1/connect/orgs/{orgId}/tasks/{id}/resolve` | `TaskView` |
| GET | `/api/v1/connect/orgs/{orgId}/notifications` | `PageResponse<NotificationView>` |
| GET | `/api/v1/connect/orgs/{orgId}/api-keys` | `List<ApiKeyView>` |
| POST | `/api/v1/connect/orgs/{orgId}/api-keys` | `ApiKeyCreated` |
| POST | `/api/v1/connect/orgs/{orgId}/api-keys/{id}/rotate` | `ApiKeyCreated` |
| POST | `/api/v1/connect/orgs/{orgId}/api-keys/{id}/revoke` | `ApiKeyView` |
| GET | `/api/v1/connect/orgs/{orgId}/audit` | `PageResponse<AuditView>` |
| GET | `/api/v1/connect/public-services` | `List<ServiceView>` |
| POST | `/api/v1/connect/public-services/{id}/requests` | `RequestView` |
| GET | `/api/v1/connect/my-requests` | `PageResponse<RequestView>` |
| GET | `/api/v1/connect/my-requests/{id}` | `RequestView` |
| GET | `/api/v1/connect/inbox` | `PageResponse<NotificationView>` |
| POST | `/api/v1/connect/inbox/{id}/read` | `Void` |
| GET | `/api/v1/admin/overview` | `AdminOverview` |
| GET | `/api/v1/admin/organizations` | `PageResponse<OrgView>` |
| POST | `/api/v1/admin/organizations` | `OrgView` |
| GET | `/api/v1/admin/organizations/{id}` | `OrgView` |
| POST | `/api/v1/admin/organizations/{id}/status` | `OrgView` |
| POST | `/api/v1/admin/organizations/{id}/admins` | `InviteResult` |
| GET | `/api/v1/admin/users` | `PageResponse<AdminUserView>` |
| GET | `/api/v1/admin/users/{id}` | `AdminUserView` |
| PUT | `/api/v1/admin/users/{id}/platform-role` | `AdminUserView` |
| POST | `/api/v1/admin/users/{id}/suspension` | `AdminUserView` |
| GET | `/api/v1/admin/workflows` | `PageResponse<WorkflowSummary>` |
| POST | `/api/v1/admin/workflows/{id}/disable` | `WorkflowDetail` |
| POST | `/api/v1/admin/workflows/{id}/enable` | `WorkflowDetail` |
| GET | `/api/v1/admin/executions` | `PageResponse<ExecutionView>` |
| GET | `/api/v1/admin/connectors` | `PageResponse<ConnectorView>` |
| GET | `/api/v1/admin/services` | `PageResponse<ServiceView>` |
| GET | `/api/v1/admin/api-keys` | `PageResponse<ApiKeyView>` |
| POST | `/api/v1/admin/api-keys/{id}/revoke` | `ApiKeyView` |
| GET | `/api/v1/admin/notifications` | `PageResponse<NotificationView>` |
| GET | `/api/v1/admin/audit` | `PageResponse<AuditView>` |
| POST | `/api/v1/public/connect/workflows/{id}/runs` | `PublicTriggerService.Accepted` |
| POST | `/api/v1/public/connect/hooks/{token}` | `PublicTriggerService.Accepted` |

Query parameters (lists): `page`, `size`; workflows `q`, `status`; executions `workflowId`, `status`, `from`, `to`
(ISO-8601 instants), `trigger`, `includeTests`; audit `action` (prefix), `outcome`, `from`, `to`, `actorId`, `security`;
dashboard/overview `from`, `to` (default last 7 days, max 366).

## Breaking changes

None. All existing endpoints are unchanged. `audit_event` gained a nullable `org_id` column (additive).
