import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import {
  CUSTOM_PAGE_PATH_PREFIX,
  emptyCustomPageBlocks,
  normalizeCustomPagePath,
  type CustomPage,
  type CustomPageBlock,
  type CustomizationDomain,
} from '../../../config/customizationCatalog';
import {
  CONFIGURATION_SCOPE_PRECEDENCE,
  type ConfigurationScopeContext,
  type ConfigurationScopeType,
} from '../../../config/configurationScopes';
import { AppConfigService } from './AppConfigService';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { AuditService } from '../security/AuditService';
import type { User } from '../../../types';
import { CustomizationSyncService } from '../../../sync/CustomizationSyncService';
import { MasterDataSyncService } from '../../../sync/MasterDataSyncService';

interface OverrideRow {
  domain: string;
  key: string;
  scope_type: string;
  scope_id: string;
  value: string;
}

interface CustomPageRow {
  id: string;
  path: string;
  label: string;
  group_id: string;
  icon: string;
  description: string;
  blocks_json: string;
  enabled: number;
  sort_order: number;
  origin?: string | null;
  created_at: string;
  updated_at: string;
}

const VALID_DOMAINS: readonly CustomizationDomain[] = ['terminology', 'page', 'text'];
const VALID_BLOCK_KINDS: readonly CustomPageBlock['kind'][] = ['heading', 'paragraph', 'metric', 'link', 'table'];

type Listener = () => void;

/**
 * Single read/write model for administrator-defined customizations.
 *
 * Reads are permission-free and cached; writes require `settings.update` and
 * are audited. Every mutation notifies subscribers so hooks re-render live
 * without a page reload.
 */
export class CustomizationService {
  private static listeners = new Set<Listener>();
  private static cache: { db: unknown; signature: string; rows: OverrideRow[] } | null = null;

  private static db() {
    return DatabaseManager.getInstance();
  }

  public static subscribe(listener: Listener): () => void {
    CustomizationService.listeners.add(listener);
    return () => CustomizationService.listeners.delete(listener);
  }

  public static notify(): void {
    for (const listener of CustomizationService.listeners) {
      try { listener(); } catch (error) { console.error('Customization listener failed:', error); }
    }
  }

  /** Best-effort outbox capture — never blocks or rolls back a local edit. */
  private static capture(
    fn: (sync: CustomizationSyncService) => void,
  ): void {
    try {
      const identity = MasterDataSyncService.getIdentity();
      if (!identity) return;
      CustomizationSyncService.configure(identity);
      fn(new CustomizationSyncService());
    } catch (error) {
      console.warn('Customization sync capture failed:', error);
    }
  }

  private static requireManage(): User {
    const user = AuthService.getCurrentUser();
    if (!user || !PermissionService.can(user, 'settings.update')) {
      throw new Error('لا تملك صلاحية تعديل التخصيصات.');
    }
    return user;
  }

  private static audit(action: string, targetId: string, details: Record<string, unknown>): void {
    const actor = AuthService.getCurrentUser();
    if (!actor) return;
    try {
      new AuditService().log({
        userId: actor.id,
        userName: actor.fullName,
        action,
        module: 'CUSTOMIZATION',
        newValues: JSON.stringify({ targetId, ...details }),
      });
    } catch {
      // Audit failure must not roll back a validated customization change.
    }
  }

  // ─── Scoped overrides ────────────────────────────────────────────────────────

  private static readRows(): OverrideRow[] {
    let rows: OverrideRow[] = [];
    try {
      rows = CustomizationService.db().query<OverrideRow>(
        `SELECT domain, key, scope_type AS scope_type, scope_id AS scope_id, value
         FROM customization_overrides`,
      );
    } catch {
      return [];
    }
    return rows;
  }

  /** Ordered scope refs for the active runtime context, lowest → highest authority. */
  private static activeScopes(): Array<{ scopeType: ConfigurationScopeType | 'organization'; scopeId: string }> {
    const context: ConfigurationScopeContext = AppConfigService.getActiveContext();
    const scopes: Array<{ scopeType: ConfigurationScopeType | 'organization'; scopeId: string }> = [
      { scopeType: 'organization', scopeId: '' },
    ];
    for (const type of CONFIGURATION_SCOPE_PRECEDENCE) {
      if (type === 'platform') {
        // Platform-distributed overrides are highest authority and cannot be
        // changed from the local device.
        scopes.push({ scopeType: 'platform', scopeId: 'platform' });
        continue;
      }
      const id = (context as Record<string, string | undefined>)[`${type}Id`];
      if (id) scopes.push({ scopeType: type, scopeId: id });
    }
    return scopes;
  }

  /** Resolve an override with scope precedence (highest authority wins). */
  public static getOverride(domain: CustomizationDomain, key: string): string | null {
    if (!VALID_DOMAINS.includes(domain) || !key) return null;
    let rows: OverrideRow[];
    try {
      rows = CustomizationService.readRows();
    } catch {
      return null;
    }
    let value: string | null = null;
    for (const { scopeType, scopeId } of CustomizationService.activeScopes()) {
      const match = rows.find((row) =>
        row.domain === domain && row.key === key &&
        row.scope_type === scopeType && row.scope_id === scopeId,
      );
      if (match) value = match.value;
    }
    return value;
  }

  /** All overrides, optionally filtered — used by the editor. */
  public static listOverrides(domain?: CustomizationDomain): OverrideRow[] {
    const rows = CustomizationService.readRows();
    return domain ? rows.filter((row) => row.domain === domain) : rows;
  }

  /** Save a single scoped override. An empty value removes the override. */
  public static setOverride(
    domain: CustomizationDomain,
    key: string,
    value: string,
    scopeType: ConfigurationScopeType | 'organization' = 'organization',
    scopeId = '',
  ): void {
    const user = CustomizationService.requireManage();
    if (!VALID_DOMAINS.includes(domain) || !key.trim()) throw new Error('مفتاح التخصيص غير صالح.');
    const db = CustomizationService.db();
    db.executeTransaction(() => {
      if (value.trim() === '') {
        db.run(
          `DELETE FROM customization_overrides
           WHERE domain=? AND key=? AND scope_type=? AND scope_id=?`,
          [domain, key, scopeType, scopeId],
        );
      } else {
        db.run(
          `INSERT INTO customization_overrides (domain, key, scope_type, scope_id, value, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?)
           ON CONFLICT(domain, key, scope_type, scope_id)
           DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP, updated_by=excluded.updated_by`,
          [domain, key, scopeType, scopeId, value, user.id],
        );
      }
    });
    CustomizationService.audit('تعديل تخصيص', key, { domain, scopeType, scopeId, value });
    CustomizationService.capture((sync) => sync.captureOverride(
      { domain, key, scopeType, scopeId }, value.trim() === '' ? null : value,
    ));
    CustomizationService.invalidate();
    CustomizationService.notify();
  }

  public static deleteOverride(
    domain: CustomizationDomain,
    key: string,
    scopeType: ConfigurationScopeType | 'organization' = 'organization',
    scopeId = '',
  ): void {
    CustomizationService.requireManage();
    CustomizationService.db().run(
      `DELETE FROM customization_overrides WHERE domain=? AND key=? AND scope_type=? AND scope_id=?`,
      [domain, key, scopeType, scopeId],
    );
    CustomizationService.audit('حذف تخصيص', key, { domain, scopeType, scopeId });
    CustomizationService.capture((sync) => sync.captureOverride(
      { domain, key, scopeType, scopeId }, null,
    ));
    CustomizationService.invalidate();
    CustomizationService.notify();
  }

  // ─── Custom pages ────────────────────────────────────────────────────────────

  private static toPage(row: CustomPageRow): CustomPage {
    let blocks: CustomPageBlock[] = [];
    try {
      const parsed = JSON.parse(row.blocks_json);
      if (Array.isArray(parsed)) {
        blocks = parsed.filter((block) => block && VALID_BLOCK_KINDS.includes(block.kind));
      }
    } catch { /* ignore malformed blocks */ }
    return {
      id: row.id,
      path: row.path,
      label: row.label,
      groupId: row.group_id,
      icon: row.icon,
      description: row.description,
      blocks,
      enabled: row.enabled === 1,
      order: row.sort_order,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  public static listPages(includeDisabled = false): CustomPage[] {
    try {
      const rows = CustomizationService.db().query<CustomPageRow>(
        `SELECT * FROM custom_pages ${includeDisabled ? '' : 'WHERE enabled=1'} ORDER BY sort_order, created_at`,
      );
      return rows.map(CustomizationService.toPage);
    } catch {
      return [];
    }
  }

  public static getPage(path: string): CustomPage | null {
    const normalized = normalizeCustomPagePath(path);
    if (!normalized.startsWith(CUSTOM_PAGE_PATH_PREFIX)) return null;
    try {
      const row = CustomizationService.db().query<CustomPageRow>(
        'SELECT * FROM custom_pages WHERE path=?', [normalized],
      )[0];
      return row ? CustomizationService.toPage(row) : null;
    } catch {
      return null;
    }
  }

  public static createPage(input: {
    path: string;
    label: string;
    groupId?: string;
    icon?: string;
    description?: string;
    blocks?: CustomPageBlock[];
    enabled?: boolean;
    order?: number;
  }): CustomPage {
    const user = CustomizationService.requireManage();
    const path = normalizeCustomPagePath(input.path);
    if (!path || path === CUSTOM_PAGE_PATH_PREFIX) throw new Error('مسار الصفحة غير صالح.');
    if (!input.label?.trim()) throw new Error('عنوان الصفحة مطلوب.');
    if (CustomizationService.getPage(path)) throw new Error('صفحة بهذا المسار موجودة بالفعل.');

    const id = uuidv4();
    const blocks = input.blocks?.length ? input.blocks : emptyCustomPageBlocks();
    CustomizationService.db().run(
      `INSERT INTO custom_pages
         (id, path, label, group_id, icon, description, blocks_json, enabled, sort_order, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, path, input.label.trim(), input.groupId || 'custom', input.icon || 'FileText',
        input.description || '', JSON.stringify(blocks), input.enabled === false ? 0 : 1,
        input.order ?? 0, user.id,
      ],
    );
    CustomizationService.audit('إنشاء صفحة مخصصة', id, { path, label: input.label });
    CustomizationService.capture((sync) => sync.capturePage(id));
    CustomizationService.notify();
    return CustomizationService.getPage(path)!;
  }

  public static updatePage(id: string, patch: Partial<Omit<CustomPage, 'id' | 'createdAt' | 'updatedAt'>>): CustomPage {
    const user = CustomizationService.requireManage();
    const existing = CustomizationService.listPages(true).find((page) => page.id === id);
    if (!existing) throw new Error('الصفحة غير موجودة.');
    const next = { ...existing, ...patch };
    const path = normalizeCustomPagePath(next.path);
    if (!path || path === CUSTOM_PAGE_PATH_PREFIX) throw new Error('مسار الصفحة غير صالح.');
    CustomizationService.db().run(
      `UPDATE custom_pages
         SET path=?, label=?, group_id=?, icon=?, description=?, blocks_json=?, enabled=?, sort_order=?, updated_at=CURRENT_TIMESTAMP, updated_by=?
       WHERE id=?`,
      [
        path, next.label, next.groupId, next.icon, next.description,
        JSON.stringify(next.blocks ?? []), next.enabled ? 1 : 0, next.order ?? 0, user.id, id,
      ],
    );
    CustomizationService.audit('تعديل صفحة مخصصة', id, { path, label: next.label });
    CustomizationService.capture((sync) => sync.capturePage(id));
    CustomizationService.notify();
    return CustomizationService.getPage(path)!;
  }

  public static deletePage(id: string): void {
    CustomizationService.requireManage();
    const page = CustomizationService.listPages(true).find((item) => item.id === id);
    CustomizationService.db().run('DELETE FROM custom_pages WHERE id=?', [id]);
    CustomizationService.audit('حذف صفحة مخصصة', id, { path: page?.path || '' });
    CustomizationService.capture((sync) => sync.capturePage(id, true));
    CustomizationService.notify();
  }

  /**
   * Apply a signed platform customization bundle. Called by CentralConfigApplier
   * when a device receives a new signed configuration. Platform-owned rows are
   * authoritative and are never overwritten by local edits.
   */
  public static applyPlatformBundle(bundle: {
    terminology?: Array<{ key: string; value: string }>;
    text?: Array<{ key: string; value: string }>;
    page?: Array<{ key: string; value: string }>;
    pages?: Array<{ path: string; label: string; groupId?: string; icon?: string; description?: string; blocks?: CustomPageBlock[]; enabled?: boolean; order?: number }>;
  }): void {
    const db = CustomizationService.db();
    let changed = false;
    db.executeTransaction(() => {
      for (const domain of ['terminology', 'text', 'page'] as const) {
        const entries = bundle[domain] || [];
        for (const entry of entries) {
          if (!entry || typeof entry.key !== 'string' || typeof entry.value !== 'string') continue;
          if (entry.value.trim() === '') {
            db.run(
              `DELETE FROM customization_overrides WHERE domain = ? AND key = ? AND scope_type = 'platform' AND scope_id = 'platform'`,
              [domain, entry.key],
            );
          } else {
            db.run(
              `INSERT INTO customization_overrides (domain, key, scope_type, scope_id, value, updated_at, updated_by)
               VALUES (?, ?, 'platform', 'platform', ?, CURRENT_TIMESTAMP, 'platform')
               ON CONFLICT(domain, key, scope_type, scope_id)
               DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
              [domain, entry.key, entry.value],
            );
          }
          changed = true;
        }
      }
      for (const page of bundle.pages || []) {
        if (!page || typeof page.path !== 'string') continue;
        const path = normalizeCustomPagePath(page.path);
        if (!path || path === CUSTOM_PAGE_PATH_PREFIX) continue;
        const existing = db.query<CustomPageRow>('SELECT id, origin FROM custom_pages WHERE path = ?', [path])[0];
        const blocks = Array.isArray(page.blocks) ? page.blocks : emptyCustomPageBlocks();
        if (existing?.origin === 'platform') {
          db.run(
            `UPDATE custom_pages SET label = ?, group_id = ?, icon = ?, description = ?, blocks_json = ?,
                    enabled = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP, updated_by = 'platform'
             WHERE id = ?`,
            [page.label || path, page.groupId || 'custom', page.icon || 'FileText',
              page.description || '', JSON.stringify(blocks), page.enabled === false ? 0 : 1,
              page.order ?? 0, existing.id],
          );
        } else if (!existing) {
          db.run(
            `INSERT INTO custom_pages
               (id, path, label, group_id, icon, description, blocks_json, enabled, sort_order, origin, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'platform', 'platform')`,
            [uuidv4(), path, page.label || path, page.groupId || 'custom', page.icon || 'FileText',
              page.description || '', JSON.stringify(blocks), page.enabled === false ? 0 : 1,
              page.order ?? 0],
          );
        }
        // A local page with the same path is left untouched: local ownership wins.
        changed = true;
      }
    });
    if (changed) {
      CustomizationService.invalidate();
      CustomizationService.notify();
    }
  }

  /** Store applied platform rollout versions for diagnostics/UI. */
  public static setPlatformVersions(versions: Array<Record<string, unknown>>): void {
    try {
      const db = CustomizationService.db();
      db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)',
        ['customizationPlatformVersions', JSON.stringify(versions)]);
    } catch { /* diagnostics only */ }
  }

  public static invalidate(): void {
    CustomizationService.cache = null;
  }
}
