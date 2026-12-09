# `system_settings` key inventory (LAN replica)

Status: INVENTORY ONLY — no code changed. Awaiting a decision on the policy at the end.

`system_settings(key, value)` is **not** in `REPLICA_PROTECTED_TABLES` (it mixes global and device keys). A client write is
(a) not blocked, and (b) lost on the next snapshot unless the key starts with `device.` / `local.`
(see `REPLICA_LOCAL_SETTING_PREFIXES` in `binaryIO.ts`). No existing key uses those prefixes, so today **every**
client-side settings write is silently reverted by the next sync.

## A. Global business settings — must be written on the Host (route + guard by key)

| Key(s) | Written by |
|---|---|
| showroomName, tagline, phone, address, taxNumber, commercialRecord, currency, currencySymbol, language, timezone, dateFormat, logoPath, brandName/ShortName/LogoDataUrl/PrimaryColor, receiptHeader/Footer, defaultInvoiceSize/Template, defaultTaxPercentage, isTaxInclusive, enableNegativeStock, costingMethod, autoBackupIntervalHours | `SettingsService.save`/`applyCentral`, `CompanyService` (company fields), `InventoryCostingPolicyService` (`costingMethod`) |
| `enabledModules`, `nav.hidden`, `nav.hidden.manual` | `ModuleRegistryService` |
| `appearance.customThemes` | `themeStorage.ts` |
| `customizationPlatformVersions` (+ customization keys) | `CustomizationService` |
| `units_master_v1` | `UnitsService` |
| `gs1.company_prefix` | `PackagingService` |
| `cashShiftAutoCloseEnabled`, `cashShiftAutoCloseTime` | `CashierService` |
| operations work mode key (`WORK_MODE_KEY`) | `OperationsShiftService.saveWorkMode` — **already routed** (`operationsShift.saveWorkMode`) |
| `sync.change_approval.mode` | `PendingChangeService` |
| `etaConfig` | `EtaIntegration` (secrets inside are `secretBox`-encrypted) |
| `restaurant.*` scalar settings (service charge, tax, order types, QR port/url, open time, rounding…) | `RestaurantSettingsService.saveSettings` |
| `restaurant.print_tax_config`, `restaurant.happy_hour`, `restaurant.multi_menus`, `restaurant.tips_pooling`, `restaurant.tips_history` | `RestaurantSettingsService.saveJsonDoc` |
| `restaurant.operating_model` | `RestaurantOperatingModelService` |
| `restaurant.stock_policy` | `StockPolicyService` |
| `restaurant.external_integrations` | `RestaurantSettingsService` (integration config; secrets stripped from snapshots separately) |
| `machine_gateway.url/token/enabled/cursor/last_poll` | `ManufacturingService/monitor.ts` — Host-only poller state |

## B. Device-local — belong on the device (rename to `device.*`, or move out of the DB)

| Key(s) | Why local | Written by |
|---|---|---|
| thermalPrinterName, thermalCodepage, thermalPaperWidth, thermalTransport, thermalHost, thermalPort, barcodePrinterName | each till has its own printer | `SettingsService.save` (same call that writes group A!) |
| `integration.devices`, `integration.scanner` (and scale config) | per-device hardware (scanner, scale, drawers) | `IntegrationHubService` |
| `lastBackupOffsite`, `backupRetentionDays`, `backupMaxCount` | per-device backup outcome/policy | `BackupService` |
| `restaurant.pos_held_orders`, `restaurant.kds_postponed`, `restaurant.kds_help_alert` | in-progress POS/KDS state (like `held_orders`) | `saveJsonDoc` from POS/KDS pages — **shared KDS state is arguably Host data**; decide per key |
| theme/appearance choice per user (if stored here) | per-user | `themeStorage.ts` (custom theme *definitions* are global; the *selected* one is not in this table) |

## C. Bootstrap / migration markers — leave alone

`setup_completed`, setup draft key (`SetupWizard`), permission-seeder markers (`permissionSeeder.ts`, ~9 marker keys).
They are written during first-run/startup on the device that owns the database. A client replica receives the Host's markers
in each snapshot, so re-running seeders on a client is a no-op as long as the Host already ran them.

## Findings that need a decision

1. **Mixed write**: `SettingsService.save` writes group A and group B keys in one transaction. Printer settings edited on a client
   vanish at the next sync, and the Host's printer name is imported onto every client. Fix = rename group B keys to `device.*`
   (needs a read-fallback/migration for existing values) **before** routing group A to the Host.
2. **No central guard**: there is no `system_settings` write guard. Proposed: extend `assertReplicaWriteAllowed` to inspect the
   key for `INSERT/UPDATE/DELETE ... system_settings` — allow `device.*`/`local.*` and bootstrap markers, reject everything else
   with the usual "route through Host" error. Statements with a bound `?` key need the param, so this requires passing params
   into the guard (today it only sees SQL text).
3. **Routing**: group A writers are ~14 services/pages; most can share one generic Host op (`settings.saveKeys`) instead of
   per-service forwards, because they only need `(key, value)` persistence plus the service's own permission check.
4. `restaurant.pos_held_orders` / `kds_*`: shared across tills in the same restaurant? If yes they must live on the Host
   (routed doc write); if each till has its own, they are `device.*`.

## Proposed order (needs your approval)
1. Rename group B keys to `device.*` with read fallback to the old key (no behaviour change on a single device).
2. Add a param-aware guard for `system_settings` (reject non-local, non-marker keys on replicas).
3. Add Host ops for group A (generic `settings.*` plus the few services with their own validation), convert the callers.
