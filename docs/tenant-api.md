# Tenant API — `/api/v1/tenant/v1`

Read-only API that lets a customer (tenant) query its own platform data. Each
key is scoped to exactly one tenant — a key can never read another tenant's
rows.

## Authentication

```
Authorization: Bearer pk_<48+ hex chars>
```

Keys are created by a platform admin in **Tenant detail → API العميل** (or via
`POST /api/v1/admin/tenants/:id/api-keys`). The plaintext key is returned **once**
at creation; only its SHA-256 hash is stored. Keys support scopes and optional
expiry. Revocation takes effect immediately.

For central HR synchronization, issue separate keys from **Tenant detail →
API العميل**:

- A branch publisher uses `read` + `hr_write`.
- The authorized head-office reader uses `read` + `hr_read`.

Do not install the HR reader key on branch devices or reuse one key for both
roles. `hr_write` only authorizes HR events on the sync push endpoint;
`hr_read` only unlocks HR records in the ERP read API.

Platform staff keys (Security Center → API keys) are **rejected** on this
surface — only tenant-owned keys work here.

## Base URL

```
https://<central-host>/api/v1/tenant/v1
```

## Endpoints

All responses use the shared envelope: `{ success, data, error, message, requestId }`.

### `GET /me`

Tenant identity, plan summary, and the API key used.

```bash
curl -s https://<host>/api/v1/tenant/v1/me \
  -H "Authorization: Bearer $TENANT_API_KEY" | jq .data
```

### `GET /subscription`

Current subscription (TRIAL/ACTIVE/PAST_DUE) plus plan pricing summary.

### `GET /licenses`

All issued licenses: key, status, validity window, seats/device limits,
module and feature sets.

### `GET /usage`

Consumption vs limits: seats, active devices, open branches, module count.

### `GET /devices`

Registered devices: name, hardware id, status, first/last seen. No credentials
are ever exposed.

### `GET /entitlements`

Effective modules and features after plan defaults + tenant overrides.

## ERP business-data API — `/api/v1/tenant/v1/erp`

Read-only REST access to the business records that tenant devices push through
`POST /sync/push` (customers, products, suppliers, sales/purchase documents,
inventory movements, payments, expenses…). Reads always return the **latest
known state** of each entity; writes are not exposed here — mutations flow
through the offline-first sync channel.

Common `entityType` values: `customer`, `product`, `supplier`, `brand`,
`category`, `sales_invoice`, `sales_order`, `sales_quotation`, `sales_return`,
`held_order`, `customer_payment`, `purchase_invoice`, `purchase_order`,
`purchase_return`, `supplier_payment`, `expense`, `inventory_transaction`,
`stock_adjustment`, `stock_transfer`.

Central-only HR records (`hr_employee`, `hr_attendance`, `hr_attendance_period`, and
`hr_payroll_run`) are never returned by branch sync feeds and are not applied to
branch operational tables. Reading them from `/erp` requires `hr_read`;
publishing them through sync requires `hr_write` and tenant-wide (`TENANT`)
scope. Enable their entity policies from the authorized head-office device
before expecting new changes to publish.

### `GET /erp/types`

Catalog of synced entity types with event/entity counts and last event time.

### `GET /erp/:entityType`

Latest record per entity of the given type, newest first.

Query params: `entityId`, `branchId`, `operationType`, `q` (substring search
over entity id and payload), `updatedAfter` / `updatedBefore` (ISO timestamps),
`sort=recent|entity`, `limit` (≤500, default 100), `offset`.

```bash
curl -s "$BASE/erp/sales_invoice?updatedAfter=2025-01-01T00:00:00Z&limit=50" \
  -H "Authorization: Bearer $TENANT_API_KEY" | jq '.data.records[] | {entityId, entityVersion, createdAt}'
```

### `GET /erp/:entityType/:entityId`

Latest known state of a single entity (404 when never synced).

### `GET /erp/:entityType/:entityId/history`

Every synced version of one entity, oldest first, cursor-paginated by `seq`
(same contract as `/sync/events`): `cursor`, `limit` (≤500).

## Errors

| Status | Meaning                                            |
|--------|----------------------------------------------------|
| 401    | Missing, malformed, revoked, or expired key        |
| 403    | Valid key without the required scope, or a staff key |
| 404    | Tenant no longer exists                            |

## Example

```bash
export TENANT_API_KEY="pk_..."
BASE="https://<host>/api/v1/tenant/v1"

curl -s "$BASE/me"            -H "Authorization: Bearer $TENANT_API_KEY" | jq .data.tenant
curl -s "$BASE/subscription"  -H "Authorization: Bearer $TENANT_API_KEY" | jq .data
curl -s "$BASE/usage"         -H "Authorization: Bearer $TENANT_API_KEY" | jq .data.usage
curl -s "$BASE/devices"       -H "Authorization: Bearer $TENANT_API_KEY" | jq '.data.devices[] | {name,status,lastSeenAt}'
```
