import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { RestaurantSettingsService } from './RestaurantSettingsService';
import { encryptSecret, decryptSecret, isEncryptedSecret } from '../security/secretBox';

export type SettingsScopeType = 'GLOBAL' | 'BRANCH' | 'DEVICE';
export interface ScopedSettingDef { key: string; label: string; type: 'number' | 'string' | 'boolean'; min?: number; max?: number; scopes: SettingsScopeType[] }
export const SETTINGS_REGISTRY: ScopedSettingDef[] = [
  { key: 'serviceChargePct', label: 'نسبة رسوم الخدمة %', type: 'number', min: 0, max: 100, scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
  { key: 'taxPct', label: 'نسبة الضريبة %', type: 'number', min: 0, max: 100, scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
  { key: 'defaultDeliveryFee', label: 'رسوم توصيل افتراضية', type: 'number', min: 0, scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'defaultPrepMinutes', label: 'زمن تحضير افتراضي (د)', type: 'number', min: 0, max: 600, scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'openTime', label: 'وقت الفتح', type: 'string', scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'closeTime', label: 'وقت الإغلاق', type: 'string', scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'closedDays', label: 'أيام الإجازة (0-6 مفصولة بفاصلة)', type: 'string', scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'businessName', label: 'اسم النشاط التجاري', type: 'string', scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'brandName', label: 'العلامة التجارية', type: 'string', scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'logoUrl', label: 'رابط الشعار', type: 'string', scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
  { key: 'primaryColor', label: 'لون العلامة الأساسي', type: 'string', scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'defaultLanguage', label: 'اللغة الافتراضية', type: 'string', scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
  { key: 'currency', label: 'العملة', type: 'string', scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'timezone', label: 'المنطقة الزمنية', type: 'string', scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
  { key: 'preorderEnabled', label: 'تفعيل الطلبات المسبقة', type: 'boolean', scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'preorderAdvanceMinutes', label: 'حد أدنى للطلب المسبق (دقيقة)', type: 'number', min: 0, max: 10080, scopes: ['GLOBAL', 'BRANCH'] },
  { key: 'receiptHeader', label: 'ترويسة الإيصال', type: 'string', scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
  { key: 'receiptFooter', label: 'تذييل الإيصال', type: 'string', scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
  { key: 'packingPrinter', label: 'طابعة التغليف', type: 'string', scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
  { key: 'deliveryPrinter', label: 'طابعة التوصيل', type: 'string', scopes: ['GLOBAL', 'BRANCH', 'DEVICE'] },
];

export interface ResolvedSettings {
  values: Record<string, unknown>;
  provenance: Record<string, { scopeType: SettingsScopeType; scopeId: string } | 'BASE'>;
}
export interface SettingsAuditRow { id: string; scopeType: string; scopeId: string; key: string; oldValue: unknown; newValue: unknown; actorId: string | null; createdAt: string }
export interface SettingsBackup { id: string; name: string; scopeType: string; scopeId: string; createdAt: string; keys: number }
export interface IntegrationRow { id: string; branchId: string; kind: string; name: string; config: Record<string, unknown>; isActive: boolean; updatedAt: string }
export interface DocumentTemplateRow { id: string; branchId: string; kind: string; name: string; bodyTemplate: string; isDefault: boolean }

const SECRET_KEYS = ['secret', 'apiSecret', 'secretKey', 'password', 'token', 'apiKey'];

export class RestaurantScopedSettingsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private base = new RestaurantSettingsService();

  private actor() {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    return AuthService.requireAuth();
  }
  private requireManage() {
    const a = this.actor();
    PermissionService.require(a, 'restaurant.settings.manage');
    return a;
  }
  private def(key: string): ScopedSettingDef {
    const d = SETTINGS_REGISTRY.find((x) => x.key === key);
    if (!d) throw new Error(`إعداد غير معروف: ${key}`);
    return d;
  }
  private assertScopeAccess(scopeType: SettingsScopeType, scopeId: string, actor: Parameters<BranchAccessService['requireBranchAccess']>[1]) {
    if (scopeType === 'BRANCH' && scopeId) this.branchAccess.requireBranchAccess(scopeId, actor);
  }
  private validate(def: ScopedSettingDef, value: unknown): unknown {
    if (def.type === 'number') {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error(`${def.label}: قيمة رقمية مطلوبة.`);
      if (def.min != null && n < def.min) throw new Error(`${def.label} يجب أن تكون ≥ ${def.min}.`);
      if (def.max != null && n > def.max) throw new Error(`${def.label} يجب أن تكون ≤ ${def.max}.`);
      return n;
    }
    if (def.type === 'boolean') return value === true || value === 'true' || value === 1;
    const s = String(value ?? '');
    if (def.key === 'openTime' || def.key === 'closeTime') {
      const m = s.match(/^(\d{2}):(\d{2})$/);
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`${def.label}: صيغة HH:MM مطلوبة.`);
    }
    if (def.key === 'timezone' && s) { try { new Intl.DateTimeFormat('en-US', { timeZone: s }); } catch { throw new Error('منطقة زمنية غير صالحة.'); } }
    if (def.key === 'closedDays' && s) {
      for (const p of s.split(',').map((x) => x.trim()).filter(Boolean)) {
        const n = Number(p);
        if (!Number.isInteger(n) || n < 0 || n > 6) throw new Error('أيام الإجازة يجب أن تكون أرقام 0-6.');
      }
    }
    return s;
  }

  /** Effective settings for a branch/device: DEVICE > BRANCH > GLOBAL overrides over the tenant base values. */
  public resolveSettings(branchId?: string, deviceId?: string): ResolvedSettings {
    const actor = this.actor();
    PermissionService.requireAny(actor, ['restaurant.view', 'restaurant.settings.manage', 'restaurant.manage']);
    const baseValues = this.base.getSettings() as unknown as Record<string, unknown>;
    const values: Record<string, unknown> = { ...baseValues };
    const provenance: ResolvedSettings['provenance'] = {};
    for (const k of Object.keys(baseValues)) provenance[k] = 'BASE';
    const applyScope = (scopeType: SettingsScopeType, scopeId: string) => {
      let rows: any[] = [];
      try { rows = this.db.query<any>(`SELECT setting_key AS key, value_json AS v FROM restaurant_scoped_settings WHERE scope_type=? AND scope_id=?`, [scopeType, scopeId]); } catch { rows = []; }
      for (const r of rows) {
        try { values[r.key] = JSON.parse(r.v); provenance[r.key] = { scopeType, scopeId }; } catch { /* ignore corrupt */ }
      }
    };
    applyScope('GLOBAL', '');
    if (branchId) applyScope('BRANCH', branchId);
    if (deviceId) applyScope('DEVICE', deviceId);
    // Sensible defaults for brand/locale keys not present in the base settings.
    if (values.defaultLanguage === undefined) { values.defaultLanguage = 'ar'; provenance.defaultLanguage = 'BASE'; }
    if (values.currency === undefined) { values.currency = 'EGP'; provenance.currency = 'BASE'; }
    if (values.timezone === undefined) { values.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone; provenance.timezone = 'BASE'; }
    return { values, provenance };
  }

  public getScopedSettings(scopeType: SettingsScopeType, scopeId = ''): Record<string, unknown> {
    const actor = this.actor();
    PermissionService.requireAny(actor, ['restaurant.view', 'restaurant.settings.manage', 'restaurant.manage']);
    this.assertScopeAccess(scopeType, scopeId, actor);
    const out: Record<string, unknown> = {};
    try {
      for (const r of this.db.query<any>(`SELECT setting_key AS key, value_json AS v FROM restaurant_scoped_settings WHERE scope_type=? AND scope_id=?`, [scopeType, scopeType === 'GLOBAL' ? '' : scopeId])) out[r.key] = JSON.parse(r.v);
    } catch { /* table optional pre-migration in tests using fresh DB it's migrated */ }
    // The query above duplicates params intentionally safe for GLOBAL ''.
    return out;
  }

  public setScopedSetting(scopeType: SettingsScopeType, scopeId: string, key: string, value: unknown): void {
    const actor = this.requireManage();
    const def = this.def(key);
    const sid = scopeType === 'GLOBAL' ? '' : scopeId;
    if (scopeType !== 'GLOBAL' && !sid) throw new Error('حدّد الفرع أو الجهاز للنطاق.');
    if (!def.scopes.includes(scopeType)) throw new Error(`الإعداد «${def.label}» غير متاح لنطاق ${scopeType}.`);
    this.assertScopeAccess(scopeType, sid, actor);
    const validated = this.validate(def, value);
    const old = this.db.query<any>(`SELECT value_json AS v FROM restaurant_scoped_settings WHERE scope_type=? AND scope_id=? AND setting_key=?`, [scopeType, sid, key])[0];
    this.db.executeTransaction((db) => {
      db.run(`INSERT INTO restaurant_scoped_settings (scope_type, scope_id, setting_key, value_json, updated_by, updated_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(scope_type, scope_id, setting_key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
        [scopeType, sid, key, JSON.stringify(validated), actor.id]);
      db.run(`INSERT INTO restaurant_settings_audit (id, scope_type, scope_id, setting_key, old_value_json, new_value_json, actor_id) VALUES (?,?,?,?,?,?,?)`,
        [`rsa_${uuidv4().replace(/-/g, '').slice(0, 12)}`, scopeType, sid, key, old?.v ?? null, JSON.stringify(validated), actor.id]);
    });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'تعديل إعداد مطعم (نطاق)', module: 'RESTAURANT', recordId: `${scopeType}:${sid}:${key}`, newValues: JSON.stringify({ key, value: validated }), source: 'RESTAURANT' });
  }

  public deleteScopedSetting(scopeType: SettingsScopeType, scopeId: string, key: string): void {
    const actor = this.requireManage();
    const sid = scopeType === 'GLOBAL' ? '' : scopeId;
    this.assertScopeAccess(scopeType, sid, actor);
    const old = this.db.query<any>(`SELECT value_json AS v FROM restaurant_scoped_settings WHERE scope_type=? AND scope_id=? AND setting_key=?`, [scopeType, sid, key])[0];
    this.db.executeTransaction((db) => {
      db.run(`DELETE FROM restaurant_scoped_settings WHERE scope_type=? AND scope_id=? AND setting_key=?`, [scopeType, sid, key]);
      db.run(`INSERT INTO restaurant_settings_audit (id, scope_type, scope_id, setting_key, old_value_json, new_value_json, actor_id) VALUES (?,?,?,?,?,?,?)`,
        [`rsa_${uuidv4().replace(/-/g, '').slice(0, 12)}`, scopeType, sid, key, old?.v ?? null, null, actor.id]);
    });
  }

  /** Dry-run validation of candidate settings without persisting anything. */
  public testSettings(scopeType: SettingsScopeType, scopeId: string, candidates: Record<string, unknown>): { ok: boolean; errors: string[]; warnings: string[] } {
    const actor = this.requireManage();
    const errors: string[] = []; const warnings: string[] = [];
    this.assertScopeAccess(scopeType, scopeId === 'GLOBAL' ? '' : scopeId, actor);
    for (const [key, value] of Object.entries(candidates)) {
      try {
        const def = SETTINGS_REGISTRY.find((d) => d.key === key);
        if (!def) { warnings.push(`إعداد غير معروف سيُتجاهل: ${key}`); continue; }
        if (!def.scopes.includes(scopeType)) { errors.push(`«${def.label}» غير متاح لنطاق ${scopeType}.`); continue; }
        this.validate(def, value);
      } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
    }
    return { ok: errors.length === 0, errors, warnings };
  }

  public getSettingsAudit(limit = 100): SettingsAuditRow[] {
    const actor = this.actor();
    PermissionService.requireAny(actor, ['restaurant.view', 'restaurant.settings.manage', 'restaurant.manage']);
    return this.db.query<any>(`SELECT id, scope_type AS scopeType, scope_id AS scopeId, setting_key AS key, old_value_json AS oldJson, new_value_json AS newJson, actor_id AS actorId, created_at AS createdAt FROM restaurant_settings_audit ORDER BY created_at DESC, rowid DESC LIMIT ?`, [Math.min(Math.max(limit, 1), 500)])
      .map((r: any) => ({ id: r.id, scopeType: r.scopeType, scopeId: r.scopeId, key: r.key,
        oldValue: r.oldJson ? JSON.parse(r.oldJson) : null, newValue: r.newJson ? JSON.parse(r.newJson) : null, actorId: r.actorId, createdAt: r.createdAt }));
  }

  // Backups
  public backupSettings(scopeType: SettingsScopeType, scopeId: string, name: string): SettingsBackup {
    const actor = this.requireManage();
    const sid = scopeType === 'GLOBAL' ? '' : scopeId;
    this.assertScopeAccess(scopeType, sid, actor);
    const snapshot = this.getScopedSettings(scopeType, sid);
    const id = `rsb_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(`INSERT INTO restaurant_settings_backups (id, name, scope_type, scope_id, snapshot_json, created_by) VALUES (?,?,?,?,?,?)`,
      [id, name.trim() || `نسخة ${new Date().toISOString().slice(0, 10)}`, scopeType, sid, JSON.stringify(snapshot), actor.id]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'نسخة احتياطية لإعدادات مطعم', module: 'RESTAURANT', recordId: id, newValues: JSON.stringify({ scopeType, sid, keys: Object.keys(snapshot).length }), source: 'RESTAURANT' });
    return this.listBackups().find((b) => b.id === id)!;
  }
  public listBackups(): SettingsBackup[] {
    const actor = this.actor();
    PermissionService.requireAny(actor, ['restaurant.view', 'restaurant.settings.manage', 'restaurant.manage']);
    return this.db.query<any>(`SELECT id, name, scope_type AS scopeType, scope_id AS scopeId, snapshot_json AS snap, created_at AS createdAt FROM restaurant_settings_backups ORDER BY created_at DESC LIMIT 100`)
      .map((r: any) => ({ id: r.id, name: r.name, scopeType: r.scopeType, scopeId: r.scopeId, createdAt: r.createdAt, keys: Object.keys(JSON.parse(r.snap || '{}')).length }));
  }
  public restoreBackup(id: string): { restored: number } {
    const actor = this.requireManage();
    const row = this.db.query<any>(`SELECT scope_type AS scopeType, scope_id AS scopeId, snapshot_json AS snap FROM restaurant_settings_backups WHERE id=?`, [id])[0];
    if (!row) throw new Error('النسخة الاحتياطية غير موجودة.');
    const snapshot = JSON.parse(row.snap || '{}') as Record<string, unknown>;
    const test = this.testSettings(row.scopeType, row.scopeId, snapshot);
    if (!test.ok) throw new Error(`النسخة غير صالحة: ${test.errors.join('، ')}`);
    for (const [k, v] of Object.entries(snapshot)) this.setScopedSetting(row.scopeType, row.scopeId, k, v);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'استعادة نسخة إعدادات مطعم', module: 'RESTAURANT', recordId: id, newValues: JSON.stringify({ scopeType: row.scopeType, keys: Object.keys(snapshot).length }), source: 'RESTAURANT' });
    return { restored: Object.keys(snapshot).length };
  }

  // Integrations (payment gateways, webhooks, APIs, notifications) — secrets masked on read.
  private maskConfig(config: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(config)) {
      if (!SECRET_KEYS.includes(k) || !v) {
        out[k] = v;
      } else if (isEncryptedSecret(String(v))) {
        out[k] = '••••••••';
      } else {
        out[k] = `•••${String(v).slice(-4)}`;
      }
    }
    return out;
  }
  public async saveIntegration(input: { id?: string; branchId?: string; kind: IntegrationRow['kind']; name: string; config: Record<string, unknown>; isActive?: boolean }): Promise<IntegrationRow> {
    const actor = this.requireManage();
    if (input.kind === 'PAYMENT_GATEWAY') throw new Error('الدفع الإلكتروني وبوابات الدفع غير مدعومة في هذا النظام.');
    if (!input.name?.trim()) throw new Error('اسم التكامل مطلوب.');
    const branchId = input.branchId ?? (this.branchAccess.getCurrentBranchId(actor) ?? '');
    if (branchId) this.branchAccess.requireBranchAccess(branchId, actor);
    // Preserve old encrypted secrets when a masked placeholder is submitted back.
    const config = { ...input.config };
    if (input.id) {
      const existing = this.db.query<any>(`SELECT config_json AS c FROM restaurant_integrations WHERE id=?`, [input.id])[0];
      if (existing) {
        const old = JSON.parse(existing.c || '{}');
        for (const k of Object.keys(config)) {
          if (SECRET_KEYS.includes(k) && String(config[k] ?? '').startsWith('•••')) config[k] = old[k];
        }
      }
    }
    for (const k of SECRET_KEYS) {
      const value = config[k];
      if (value == null || value === '') continue;
      const plain = isEncryptedSecret(String(value)) ? await decryptSecret(String(value)) : String(value);
      if (plain) config[k] = await encryptSecret(plain);
    }
    const id = input.id ?? `rint_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    if (input.id) {
      this.db.run(`UPDATE restaurant_integrations SET branch_id=?, kind=?, name=?, config_json=?, is_active=?, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [branchId, input.kind, input.name.trim(), JSON.stringify(config), input.isActive === false ? 0 : 1, actor.id, id]);
    } else {
      this.db.run(`INSERT INTO restaurant_integrations (id, branch_id, kind, name, config_json, is_active, updated_by) VALUES (?,?,?,?,?,?,?)`,
        [id, branchId, input.kind, input.name.trim(), JSON.stringify(config), input.isActive === false ? 0 : 1, actor.id]);
    }
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حفظ تكامل مطعم', module: 'RESTAURANT', recordId: id, newValues: JSON.stringify({ kind: input.kind, name: input.name }), source: 'RESTAURANT' });
    return this.getIntegrations().find((i) => i.id === id)!;
  }
  public getIntegrations(): IntegrationRow[] {
    const actor = this.actor();
    PermissionService.requireAny(actor, ['restaurant.view', 'restaurant.settings.manage', 'restaurant.manage']);
    const branches = new Set(this.branchAccess.getSelectableBranches(actor).map((b) => b.id));
    return this.db.query<any>(`SELECT id, branch_id AS branchId, kind, name, config_json AS configJson, is_active AS isActive, updated_at AS updatedAt FROM restaurant_integrations ORDER BY kind, name`)
      .filter((r: any) => !r.branchId || branches.has(r.branchId))
      .filter((r: any) => r.kind !== 'PAYMENT_GATEWAY')
      .map((r: any) => ({ id: r.id, branchId: r.branchId ?? '', kind: r.kind, name: r.name, config: this.maskConfig(JSON.parse(r.configJson || '{}')), isActive: Number(r.isActive) === 1, updatedAt: r.updatedAt }));
  }
  /** Pre-publish connectivity/config test (no external call is faked). */
  public testIntegration(id: string): { ok: boolean; checks: { name: string; ok: boolean; detail: string }[] } {
    this.requireManage();
    const row = this.db.query<any>(`SELECT kind, config_json AS c FROM restaurant_integrations WHERE id=?`, [id])[0];
    if (!row) throw new Error('التكامل غير موجود.');
    const cfg = JSON.parse(row.c || '{}') as Record<string, unknown>;
    const checks: { name: string; ok: boolean; detail: string }[] = [];
    const need = (k: string, label: string) => checks.push({ name: label, ok: !!cfg[k], detail: cfg[k] ? 'مُهيأ' : 'مفقود' });
    if (row.kind === 'PAYMENT_GATEWAY') throw new Error('الدفع الإلكتروني وبوابات الدفع غير مدعومة في هذا النظام.');
    else if (row.kind === 'WEBHOOK') { checks.push({ name: 'رابط Webhook', ok: /^https:\/\//.test(String(cfg.url ?? '')), detail: String(cfg.url ?? '') ? 'رابط HTTPS' : 'أدخل رابط https' }); need('secret', 'سر التوقيع'); }
    else if (row.kind === 'API') { need('apiKey', 'مفتاح API'); checks.push({ name: 'النطاق', ok: !!cfg.baseUrl, detail: String(cfg.baseUrl ?? 'مفقود') }); }
    else { need('provider', 'مزود الإشعارات'); need('apiKey', 'مفتاح المزود'); }
    return { ok: checks.every((c) => c.ok), checks };
  }

  // Document templates (invoice / receipt / kitchen ticket)
  public saveDocumentTemplate(input: { id?: string; branchId?: string; kind: DocumentTemplateRow['kind']; name: string; bodyTemplate: string; isDefault?: boolean }): DocumentTemplateRow {
    const actor = this.requireManage();
    if (!input.name?.trim() || !input.bodyTemplate?.trim()) throw new Error('اسم القالب ونصه مطلوبان.');
    const branchId = input.branchId ?? (this.branchAccess.getCurrentBranchId(actor) ?? '');
    if (branchId) this.branchAccess.requireBranchAccess(branchId, actor);
    const id = input.id ?? `rdt_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((db) => {
      if (input.isDefault) db.run(`UPDATE restaurant_document_templates SET is_default=0 WHERE branch_id=? AND kind=?`, [branchId, input.kind]);
      if (input.id) db.run(`UPDATE restaurant_document_templates SET branch_id=?, kind=?, name=?, body_template=?, is_default=? WHERE id=?`, [branchId, input.kind, input.name.trim(), input.bodyTemplate, input.isDefault ? 1 : 0, id]);
      else db.run(`INSERT INTO restaurant_document_templates (id, branch_id, kind, name, body_template, is_default, created_by) VALUES (?,?,?,?,?,?,?)`, [id, branchId, input.kind, input.name.trim(), input.bodyTemplate, input.isDefault ? 1 : 0, actor.id]);
    });
    return this.getDocumentTemplates().find((t) => t.id === id)!;
  }
  public getDocumentTemplates(): DocumentTemplateRow[] {
    const actor = this.actor();
    PermissionService.requireAny(actor, ['restaurant.view', 'restaurant.settings.manage', 'restaurant.manage']);
    const branches = new Set(this.branchAccess.getSelectableBranches(actor).map((b) => b.id));
    return this.db.query<any>(`SELECT id, branch_id AS branchId, kind, name, body_template AS bodyTemplate, is_default AS isDefault FROM restaurant_document_templates ORDER BY kind, name`)
      .filter((r: any) => !r.branchId || branches.has(r.branchId))
      .map((r: any) => ({ ...r, isDefault: Number(r.isDefault) === 1 }));
  }
}
