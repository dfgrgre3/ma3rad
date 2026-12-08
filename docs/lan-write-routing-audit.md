# LAN write-routing audit (HR / Projects / Finance / Contracts)

Client replicas are overwritten by each Host snapshot. A write that is neither routed to the Host
(`routeCall` + registration in `lanOperations.ts`) nor blocked by `REPLICA_PROTECTED_TABLES`
succeeds locally and is silently lost on the next sync.

Unguarded tables written by services in each domain (service files with raw writes in parentheses):

| Domain | Files | Tables | Routed today |
|---|---|---|---|
| hr | 28 | ~117 (employees, payroll_runs, payroll_transactions, attendance, hr_advances, hr_loans, employee_contracts, ...) | none |
| projects | 10 | 23 (projects, project_tasks, project_budget_lines, project_payment_certificates, ...) | none |
| finance | 17 | ~53 (cheques, expenses, fixed_assets, fiscal_periods, bank_accounts, chart_of_accounts, installments, customer_payments, ...) | only journal/cash tables are guarded |
| contracts | 1 | commercial_contracts | none |

Re-generate the lists with the script in the PR description / by scanning `INSERT|UPDATE|DELETE` in
`src/services/domains/<domain>`. Options per domain: (a) route each write via a `*LanOps` list like
`manufacturingLanOps.ts` (requires making the calling screens `await`), or (b) add the tables to the
guard so the client fails loudly (read-only) until routing exists.

## Status
The ~160 tables above (excluding `audit_logs`, `system_settings`, `cash_registers`) are now in `REPLICA_PROTECTED_TABLES`: on a LAN client these modules are read-only and fail with a clear message. Remove a table from the guard only after its writes are routed via a `*LanOps` list and the calling screens `await` them.
