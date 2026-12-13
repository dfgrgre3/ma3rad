# LAN replica: classification of unguarded written tables

Status: PROPOSAL — no guards added yet; awaiting approval.

## Key finding (changes the meaning of "local by design")
`syncFromHost()` → `importDatabaseBytes()` (binaryIO.ts) **replaces the whole client database** with the Host snapshot. Nothing local survives a sync. So a client write to ANY table not routed to the Host is silently lost on the next sync (≈400 ms after any Host change). "Local by design" is therefore only safe for data that is acceptable to lose or is re-created, or must be fixed by a preserve-and-restore step around the import.

## A. Must be routed to Host (business data) — guard after routing
- operations: cmms_*, facility_*, qms_*, operation_shift_*, logistics_*, deliveries/delivery_items/pod, drivers, vehicles (91 tables)
- restaurant config & CRM: menu/categories/modifiers/recipes/price lists/coupons/loyalty/reservations/waitlist/delivery/drivers/waste/tasks/feedback/supplier contracts (≈50)
- inventory extras: pick lists/waves, material_issues, serials, expiry lots, batch allocations, stock_transfer_*, label_*, putaway, cost allocations
- manufacturing extras: HSE, defect codes, downtime, QC holds, BOM, closures
- hospitality (hotel_*), education (edu_*), workshop_*, ceramics_*, professional (time_*), retail showroom_*
- CRM: leads, crm_activities; customers: complaints, contacts, business_partners + partner_* ledgers
- sales: warranty claims, promotion_*, legacy `electronic_invoices` records, sales_*_reconciliations, quotation_service_items
- purchases/suppliers: supplier_payment_allocations, supplier_documents, supplier_items
- documents/approvals/contracts: enterprise_*, document_*, approval_*
- config/products: app_config_*, attributes/options, operational_field_definitions/options, product_*_options, custom_pages, module_settings
- organization/auth admin: branches, companies, sites, users*, roles, permissions, *_branches (admin-only screens; Host-side admin)
- reports: report_designs, analytics_snapshots (low value)

## B. Device-local by design — needs preserve-across-sync (or accept loss)
- audit_logs, login_history, user_sessions, platform_staff_sessions: append-only; must be forwarded to Host or preserved, else client audit trail is erased on each sync
- lan_idempotency, held_orders, pos_invoice_drafts: in-progress POS state; **lost mid-sale on sync** → preserve across import
- cash_registers (device-bound state), notification_preferences, dashboard_user_preferences, restaurant_dashboard_layouts, product_form_field_preferences: per-user prefs; lost on sync unless preserved
- machine_live_states, machine_telemetry_events: device telemetry (Host-side ingest recommended)

## C. Secrets (never replicated; sanitised by REPLICA_SANITIZE_SQL)
integration_secrets(+archive), secret_audit_log, user_2fa → client writes are meaningless; route to Host or disallow.

## D. Special
- system_settings: mixed; device-local keys (printer, scale) vs global keys → split by key prefix.
- lan_idempotency/users in `lan` domain: Host-side only.

## Recommended order (needs your approval)
1. Preserve-across-sync step for B (held_orders, pos_invoice_drafts, audit_logs, prefs, system_settings device keys) — fixes real data loss today.
2. Guard + route A by domain, highest use first: operations, restaurant config, inventory extras, CRM.
3. Keep guards OFF for B; add tests asserting B stays writable.
