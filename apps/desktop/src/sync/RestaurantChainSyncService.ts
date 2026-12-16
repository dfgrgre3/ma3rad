import { DatabaseManager } from '../database/repositories/databaseManager.ts';
import { v4 as uuidv4 } from 'uuid';
import { OutboxRepository } from './OutboxRepository.ts';
import { SyncPolicyService } from './SyncPolicyService.ts';
import { MasterDataSyncService } from './MasterDataSyncService.ts';
import type { SyncEvent, SyncOperation } from '../types/sync/index.ts';
import type { EventDispatcher } from './PullChangesService.ts';

/**
 * Restaurant chain master-data sync.
 *
 * Menu categories/items, modifier groups/options, recipes, kitchen stations,
 * price lists and their per-branch visibility/price attachments are published
 * by the head-office device (TENANT scope, head-office managed policies) and
 * applied on branch devices through the central server event log.
 *
 * Rows keep their original `branch_id` (the owning branch) plus the
 * `restaurant_menu_item_branches` / `restaurant_menu_category_branches`
 * junctions, which is exactly the local visibility model used by
 * RestaurantMenuService: a received item becomes visible in a branch when the
 * branch is its owner or is listed in the junction table.
 */

export type RestaurantChainEntityType =
  | 'restaurant_menu_category'
  | 'restaurant_menu_item'
  | 'restaurant_menu_item_branch'
  | 'restaurant_menu_category_branch'
  | 'restaurant_modifier_group'
  | 'restaurant_modifier'
  | 'restaurant_item_modifier_map'
  | 'restaurant_modifier_recipe_item'
  | 'restaurant_kitchen_station'
  | 'restaurant_recipe'
  | 'restaurant_recipe_item'
  | 'restaurant_recipe_size_factor'
  | 'restaurant_recipe_size_item'
  | 'restaurant_menu_item_size'
  | 'restaurant_menu_item_service_mode'
  | 'restaurant_menu_branch_price'
  | 'restaurant_menu_item_exclusion'
  | 'restaurant_price_list'
  | 'restaurant_price_list_item'
  // Unified wallet across branches: loyalty tiers/balances and gift cards.
  // Card/loyalty ledgers travel with their balance rows so every branch
  // converges on the same wallet through the central event log (online sync
  // is near-real-time; offline events queue in the outbox and flush later).
  | 'loyalty_tier'
  | 'restaurant_gift_card'
  | 'restaurant_gift_card_txn'
  | 'customer_loyalty'
  | 'loyalty_transaction';

export interface RestaurantChainEntitySpec {
  entityType: RestaurantChainEntityType;
  table: string;
  /** Primary-key columns of the table, in entity-id encoding order. */
  keyColumns: string[];
  /** Candidate columns; intersected with the live schema at runtime. */
  columns: string[];
}

const KEY = '::';

export const RESTAURANT_CHAIN_ENTITY_SPECS: Record<RestaurantChainEntityType, RestaurantChainEntitySpec> = {
  restaurant_menu_category: {
    entityType: 'restaurant_menu_category',
    table: 'restaurant_menu_categories',
    keyColumns: ['id'],
    columns: ['id', 'branch_id', 'name', 'name_en', 'image_path', 'icon', 'sort_order', 'is_active', 'available_from', 'available_until', 'created_at', 'updated_at'],
  },
  restaurant_menu_item: {
    entityType: 'restaurant_menu_item',
    table: 'restaurant_menu_items',
    keyColumns: ['id'],
    columns: ['id', 'branch_id', 'product_id', 'menu_category_id', 'unit_price_minor', 'custom_price', 'description', 'image_path', 'spice_level', 'allergens', 'is_featured', 'sort_order', 'channels', 'is_available', 'is_hidden', 'station_id', 'prep_station', 'prep_minutes', 'prep_instructions', 'food_type', 'publication_status', 'requires_approval', 'aliases', 'shortcut', 'temperature_options', 'default_temperature', 'unavailable_reason', 'unavailable_until', 'available_from', 'available_until', 'created_by', 'created_at', 'updated_at'],
  },
  restaurant_menu_item_branch: {
    entityType: 'restaurant_menu_item_branch',
    table: 'restaurant_menu_item_branches',
    keyColumns: ['menu_item_id', 'branch_id'],
    columns: ['menu_item_id', 'branch_id'],
  },
  restaurant_menu_category_branch: {
    entityType: 'restaurant_menu_category_branch',
    table: 'restaurant_menu_category_branches',
    keyColumns: ['category_id', 'branch_id'],
    columns: ['category_id', 'branch_id'],
  },
  restaurant_modifier_group: {
    entityType: 'restaurant_modifier_group',
    table: 'restaurant_modifier_groups',
    keyColumns: ['id'],
    columns: ['id', 'branch_id', 'name', 'name_en', 'selection_type', 'required', 'is_required', 'min_select', 'max_select', 'free_select_count', 'sort_order', 'is_active', 'created_by', 'created_at', 'updated_at'],
  },
  restaurant_modifier: {
    entityType: 'restaurant_modifier',
    table: 'restaurant_modifiers',
    keyColumns: ['id'],
    columns: ['id', 'group_id', 'name', 'price_minor', 'price_delta', 'is_default', 'rules_json', 'sort_order', 'is_active', 'created_at', 'updated_at'],
  },
  restaurant_item_modifier_map: {
    entityType: 'restaurant_item_modifier_map',
    table: 'restaurant_item_modifier_map',
    keyColumns: ['menu_item_id', 'group_id'],
    columns: ['menu_item_id', 'group_id'],
  },
  restaurant_modifier_recipe_item: {
    entityType: 'restaurant_modifier_recipe_item',
    table: 'restaurant_modifier_recipe_items',
    keyColumns: ['id'],
    columns: ['id', 'modifier_id', 'product_id', 'quantity', 'unit', 'waste_percent', 'created_at'],
  },
  restaurant_kitchen_station: {
    entityType: 'restaurant_kitchen_station',
    table: 'restaurant_kitchen_stations',
    keyColumns: ['id'],
    columns: ['id', 'branch_id', 'name', 'printer_target', 'sort_order', 'is_active', 'created_at', 'updated_at'],
  },
  restaurant_recipe: {
    entityType: 'restaurant_recipe',
    table: 'restaurant_recipes',
    keyColumns: ['id'],
    columns: ['id', 'branch_id', 'menu_item_id', 'yield_quantity', 'yield_unit', 'notes', 'deduct_stock', 'is_active', 'created_by', 'created_at', 'updated_at'],
  },
  restaurant_recipe_item: {
    entityType: 'restaurant_recipe_item',
    table: 'restaurant_recipe_items',
    keyColumns: ['id'],
    columns: ['id', 'recipe_id', 'product_id', 'quantity', 'unit', 'waste_percent', 'notes', 'created_at'],
  },
  restaurant_recipe_size_factor: {
    entityType: 'restaurant_recipe_size_factor',
    table: 'restaurant_recipe_size_factors',
    keyColumns: ['recipe_id', 'size_id'],
    columns: ['recipe_id', 'size_id', 'multiplier'],
  },
  restaurant_recipe_size_item: {
    entityType: 'restaurant_recipe_size_item',
    table: 'restaurant_recipe_size_items',
    keyColumns: ['recipe_id', 'size_id', 'product_id'],
    columns: ['recipe_id', 'size_id', 'product_id', 'quantity'],
  },
  restaurant_menu_item_size: {
    entityType: 'restaurant_menu_item_size',
    table: 'restaurant_menu_item_sizes',
    keyColumns: ['id'],
    columns: ['id', 'menu_item_id', 'name', 'price_minor', 'sku', 'volume_ml', 'is_available', 'is_default', 'sort_order', 'prep_instructions', 'created_at', 'updated_at'],
  },
  restaurant_menu_item_service_mode: {
    entityType: 'restaurant_menu_item_service_mode',
    table: 'restaurant_menu_item_service_modes',
    keyColumns: ['menu_item_id', 'service_mode'],
    columns: ['menu_item_id', 'service_mode'],
  },
  restaurant_menu_branch_price: {
    entityType: 'restaurant_menu_branch_price',
    table: 'restaurant_menu_branch_prices',
    keyColumns: ['menu_item_id', 'size_id', 'branch_id'],
    columns: ['menu_item_id', 'size_id', 'branch_id', 'price_minor', 'updated_at'],
  },
  restaurant_menu_item_exclusion: {
    entityType: 'restaurant_menu_item_exclusion',
    table: 'restaurant_menu_item_exclusions',
    keyColumns: ['id'],
    columns: ['id', 'menu_item_id', 'name', 'product_id', 'sort_order'],
  },
  restaurant_price_list: {
    entityType: 'restaurant_price_list',
    table: 'restaurant_price_lists',
    keyColumns: ['id'],
    columns: ['id', 'branch_id', 'name', 'channel', 'starts_at', 'ends_at', 'is_active', 'created_by', 'created_at', 'updated_at'],
  },
  restaurant_price_list_item: {
    entityType: 'restaurant_price_list_item',
    table: 'restaurant_price_list_items',
    keyColumns: ['list_id', 'product_id'],
    columns: ['list_id', 'product_id', 'price', 'price_minor'],
  },
  loyalty_tier: {
    entityType: 'loyalty_tier',
    table: 'loyalty_tiers',
    keyColumns: ['id'],
    columns: ['id', 'name', 'min_points', 'discount_percentage', 'benefits', 'is_active', 'created_at'],
  },
  restaurant_gift_card: {
    entityType: 'restaurant_gift_card',
    table: 'restaurant_gift_cards',
    keyColumns: ['id'],
    columns: ['id', 'code', 'branch_id', 'initial_minor', 'balance_minor', 'status', 'expires_at', 'recipient_name', 'purchaser_name', 'issue_method', 'notes', 'issued_by', 'card_kind', 'recipient_email', 'recipient_phone', 'is_frozen', 'created_at'],
  },
  restaurant_gift_card_txn: {
    entityType: 'restaurant_gift_card_txn',
    table: 'restaurant_gift_card_txns',
    keyColumns: ['id'],
    columns: ['id', 'card_id', 'type', 'amount_minor', 'balance_after_minor', 'order_id', 'invoice_id', 'notes', 'created_by', 'created_at'],
  },
  customer_loyalty: {
    entityType: 'customer_loyalty',
    table: 'customer_loyalty',
    keyColumns: ['id'],
    columns: ['id', 'customer_id', 'current_points', 'total_points_earned', 'total_points_redeemed', 'tier_id', 'joined_at', 'last_activity_at'],
  },
  loyalty_transaction: {
    entityType: 'loyalty_transaction',
    table: 'loyalty_transactions',
    keyColumns: ['id'],
    columns: ['id', 'customer_id', 'type', 'points', 'reference_type', 'reference_id', 'description', 'created_by', 'created_at'],
  },
};

/** Wallet entities that make loyalty balances and gift cards usable chain-wide. */
export const RESTAURANT_CHAIN_WALLET_ENTITY_TYPES: RestaurantChainEntityType[] = [
  'loyalty_tier',
  'restaurant_gift_card',
  'restaurant_gift_card_txn',
  'customer_loyalty',
  'loyalty_transaction',
];

/** FK-safe publish order: parents before attachments. */
export const RESTAURANT_CHAIN_PUBLISH_ORDER: RestaurantChainEntityType[] = [
  'restaurant_menu_category',
  'restaurant_kitchen_station',
  'restaurant_modifier_group',
  'restaurant_modifier',
  'restaurant_menu_item',
  'restaurant_menu_item_branch',
  'restaurant_menu_category_branch',
  'restaurant_item_modifier_map',
  'restaurant_menu_item_size',
  'restaurant_menu_item_service_mode',
  'restaurant_menu_branch_price',
  'restaurant_menu_item_exclusion',
  'restaurant_recipe',
  'restaurant_recipe_item',
  'restaurant_recipe_size_factor',
  'restaurant_recipe_size_item',
  'restaurant_modifier_recipe_item',
  'restaurant_price_list',
  'restaurant_price_list_item',
  // Unified wallet last: tiers before balances, cards before their ledgers.
  'loyalty_tier',
  'restaurant_gift_card',
  'restaurant_gift_card_txn',
  'customer_loyalty',
  'loyalty_transaction',
];

export const RESTAURANT_CHAIN_ENTITY_TYPES: readonly RestaurantChainEntityType[] = RESTAURANT_CHAIN_PUBLISH_ORDER;

type SyncIdentity = {
  tenantId: string;
  branchId: string;
  deviceId: string;
  canManagePolicies?: boolean;
  canPublishHrData?: boolean;
  canReadHrData?: boolean;
};

export interface RestaurantChainPublishResult {
  publishedAt: string;
  total: number;
  byEntityType: Partial<Record<RestaurantChainEntityType, number>>;
  /** Products referenced by menu/recipe rows, captured through master-data sync so FKs resolve on branches. */
  products: number;
}

function snakeToCamel(column: string): string {
  return column.replace(/_([a-z])/g, (_m, letter: string) => letter.toUpperCase());
}

function normalizeValue(value: unknown): unknown {
  if (value === true) return 1;
  if (value === false) return 0;
  return value === undefined ? null : value;
}

/** Serialize a row in a fixed column order so snapshots can be compared safely. */
function stableRowJson(columns: string[], row: Record<string, unknown>): string {
  const normalized: Record<string, unknown> = {};
  for (const column of columns) {
    const camel = snakeToCamel(column);
    normalized[column] = normalizeValue(
      Object.prototype.hasOwnProperty.call(row, column) ? row[column] : row[camel],
    );
  }
  return JSON.stringify(normalized);
}

export function encodeChainEntityId(keyValues: string[]): string {
  return keyValues.join(KEY);
}

export function decodeChainEntityId(spec: RestaurantChainEntitySpec, entityId: string): string[] {
  const parts = entityId.split(KEY);
  if (parts.length !== spec.keyColumns.length) {
    throw new Error(`Invalid ${spec.entityType} entity id: ${entityId}`);
  }
  return parts;
}

export function isRestaurantChainEntityType(value: string): value is RestaurantChainEntityType {
  return Object.prototype.hasOwnProperty.call(RESTAURANT_CHAIN_ENTITY_SPECS, value);
}

export class RestaurantChainSyncService {
  private static configuredIdentity: SyncIdentity | null = null;
  private readonly dbManager: DatabaseManager;
  private readonly outbox: OutboxRepository;
  private readonly policies: SyncPolicyService;

  constructor(dbManager: DatabaseManager = DatabaseManager.getInstance()) {
    this.dbManager = dbManager;
    this.outbox = new OutboxRepository(dbManager);
    this.policies = new SyncPolicyService(dbManager);
  }

  static configure(identity: SyncIdentity | null): void {
    if (!identity) {
      RestaurantChainSyncService.configuredIdentity = null;
      return;
    }
    for (const [field, value] of Object.entries(identity)) {
      if (field === 'canManagePolicies' || field === 'canPublishHrData' || field === 'canReadHrData') continue;
      if (typeof value !== 'string' || !value.trim()) {
        throw new TypeError(`Sync ${field} must be a non-empty string`);
      }
    }
    RestaurantChainSyncService.configuredIdentity = { ...identity };
  }

  static isConfigured(): boolean {
    return RestaurantChainSyncService.configuredIdentity !== null;
  }

  static getIdentity(): SyncIdentity | null {
    const identity = RestaurantChainSyncService.configuredIdentity;
    return identity ? { ...identity } : null;
  }

  /**
   * Capture one restaurant master-data row into the outbox.
   * Returns the queued event id, or null when sync is not configured or the
   * entity policy does not allow sending from this device.
   */
  capture(
    transaction: DatabaseManager,
    entityType: RestaurantChainEntityType,
    keyValues: string[],
    operationType: SyncOperation = 'UPSERT',
  ): string | null {
    const identity = RestaurantChainSyncService.configuredIdentity;
    if (!identity) return null;
    if (!this.policies.canSend(entityType)) return null;
    const spec = RESTAURANT_CHAIN_ENTITY_SPECS[entityType];
    if (keyValues.length !== spec.keyColumns.length) {
      throw new TypeError(`Invalid key for ${entityType}: expected ${spec.keyColumns.join(', ')}`);
    }
    const entityId = encodeChainEntityId(keyValues);
    const columns = this.availableColumns(transaction, spec);
    const entityVersion = this.nextLocalVersion(transaction, identity, entityType, entityId);

    if (operationType === 'DELETE') {
      return this.outbox.enqueue({
        tenantId: identity.tenantId,
        branchId: identity.branchId,
        deviceId: identity.deviceId,
        entityType,
        entityId,
        operationType,
        entityVersion,
        dataScope: this.policies.get(entityType).dataScope,
        payload: { deleted: true },
      });
    }

    const row = this.readRow(transaction, spec, columns, keyValues);
    if (!row) {
      throw new Error(`Cannot enqueue ${entityType} sync event because the record does not exist: ${entityId}`);
    }
    return this.outbox.enqueue({
      tenantId: identity.tenantId,
      branchId: identity.branchId,
      deviceId: identity.deviceId,
      entityType,
      entityId,
      operationType,
      entityVersion,
      dataScope: this.policies.get(entityType).dataScope,
      payload: { row },
    });
  }

  /** Convenience capture for single-key (id) entities. */
  captureById(
    transaction: DatabaseManager,
    entityType: RestaurantChainEntityType,
    id: string,
    operationType: SyncOperation = 'UPSERT',
  ): string | null {
    return this.capture(transaction, entityType, [id], operationType);
  }

  /**
   * Publish the full local restaurant master dataset to the central event log
   * in FK-safe order. Also captures products referenced by menu/recipe rows
   * through the master-data sync so branch FKs resolve.
   */
  publishAll(): RestaurantChainPublishResult {
    const identity = RestaurantChainSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');
    const byEntityType: Partial<Record<RestaurantChainEntityType, number>> = {};
    let total = 0;
    let products = 0;
    const master = new MasterDataSyncService(this.dbManager);

    this.dbManager.executeTransaction((transaction) => {
      const productIds = new Set<string>();
      const collect = (sql: string) => {
        for (const row of transaction.query<{ productId: string }>(sql)) {
          if (row.productId) productIds.add(row.productId);
        }
      };
      try {
        collect('SELECT DISTINCT product_id AS productId FROM restaurant_menu_items');
        collect('SELECT DISTINCT product_id AS productId FROM restaurant_recipe_items');
        collect('SELECT DISTINCT product_id AS productId FROM restaurant_modifier_recipe_items');
        collect('SELECT DISTINCT product_id AS productId FROM restaurant_price_list_items');
      } catch { /* tables optional on legacy DBs */ }

      // Queue products before restaurant snapshots that reference them.
      for (const productId of productIds) {
        const eventId = master.capture(transaction, 'product', productId, 'UPSERT');
        if (!eventId) {
          throw new Error(`Cannot publish restaurant data because referenced product sync is unavailable: ${productId}`);
        }
        products++;
      }

      for (const entityType of RESTAURANT_CHAIN_PUBLISH_ORDER) {
        const spec = RESTAURANT_CHAIN_ENTITY_SPECS[entityType];
        const keySelect = spec.keyColumns.map((c) => `"${c}" AS "${snakeToCamel(c)}"`).join(', ');
        let rows: Array<Record<string, unknown>>;
        try {
          rows = transaction.query<Record<string, unknown>>(
            `SELECT ${keySelect} FROM "${spec.table}" ORDER BY ${spec.keyColumns.map((c) => `"${c}"`).join(', ')}`,
          );
        } catch {
          continue; // table may not exist on older databases
        }
        let count = 0;
        for (const row of rows) {
          const keyValues = spec.keyColumns.map((c) => String(row[snakeToCamel(c)] ?? ''));
          const eventId = this.capture(transaction, entityType, keyValues, 'UPSERT');
          if (eventId) count++;
        }
        byEntityType[entityType] = count;
        total += count;
      }
    });

    return { publishedAt: new Date().toISOString(), total, byEntityType, products };
  }

  /**
   * Publish only the unified wallet (loyalty tiers/balances/ledgers and gift
   * cards/ledgers) from this device to every branch through the central log.
   * Callable from any branch after it issues/redeems a card or moves points,
   * so balances converge chain-wide when online (queued offline otherwise).
   */
  publishUnifiedWallet(): RestaurantChainPublishResult {
    const identity = RestaurantChainSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');
    const byEntityType: Partial<Record<RestaurantChainEntityType, number>> = {};
    let total = 0;
    this.dbManager.executeTransaction((transaction) => {
      for (const entityType of RESTAURANT_CHAIN_WALLET_ENTITY_TYPES) {
        const spec = RESTAURANT_CHAIN_ENTITY_SPECS[entityType];
        const keySelect = spec.keyColumns.map((c) => `"${c}" AS "${snakeToCamel(c)}"`).join(', ');
        let rows: Array<Record<string, unknown>>;
        try {
          rows = transaction.query<Record<string, unknown>>(
            `SELECT ${keySelect} FROM "${spec.table}" ORDER BY ${spec.keyColumns.map((c) => `"${c}"`).join(', ')}`,
          );
        } catch { continue; }
        let count = 0;
        for (const row of rows) {
          const keyValues = spec.keyColumns.map((c) => String(row[snakeToCamel(c)] ?? ''));
          if (this.capture(transaction, entityType, keyValues, 'UPSERT')) count++;
        }
        byEntityType[entityType] = count;
        total += count;
      }
    });
    return { publishedAt: new Date().toISOString(), total, byEntityType, products: 0 };
  }

  registerHandlers(dispatcher: EventDispatcher): void {
    for (const entityType of RESTAURANT_CHAIN_ENTITY_TYPES) {
      dispatcher.register(entityType, (event) => this.applyIncoming(event));
    }
  }

  private applyIncoming(event: SyncEvent): void | 'DEFERRED' {
    const identity = RestaurantChainSyncService.configuredIdentity;
    if (!identity || event.tenantId !== identity.tenantId) {
      throw new Error('Restaurant chain sync event tenant or visibility scope is not authorized');
    }
    if (!isRestaurantChainEntityType(event.entityType)) {
      throw new Error(`Unsupported restaurant chain entity: ${event.entityType}`);
    }
    if (!this.policies.canReceive(event.entityType)) return 'DEFERRED';
    const policy = this.policies.get(event.entityType);
    if (event.dataScope !== policy.dataScope) {
      throw new Error('Restaurant chain sync event scope does not match the configured policy');
    }
    const payload = event.payload as { row?: unknown; deleted?: unknown } | null;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('Restaurant chain sync event payload must be an object');
    }
    const spec = RESTAURANT_CHAIN_ENTITY_SPECS[event.entityType];
    const keyValues = decodeChainEntityId(spec, event.entityId);
    const columns = this.availableColumns(this.dbManager, spec);

    const isDeletion = payload.deleted === true;
    let remoteRow: Record<string, unknown> | null = null;
    if (isDeletion) {
      if (event.operationType !== 'DELETE') {
        throw new Error('Restaurant chain deletion marker must match a DELETE event');
      }
    } else {
      remoteRow = payload.row as Record<string, unknown> | null;
      if (!remoteRow || typeof remoteRow !== 'object' || Array.isArray(remoteRow)) {
        throw new Error('Restaurant chain event must contain a row snapshot or deletion marker');
      }
      spec.keyColumns.forEach((column, index) => {
        const value = remoteRow![column] ?? remoteRow![snakeToCamel(column)];
        if (value === undefined || String(value) !== keyValues[index]) {
          throw new Error(`Restaurant chain payload key mismatch for ${column}`);
        }
      });
    }

    const incomingVersion = Number(event.entityVersion) || 0;
    const localVersion = this.currentVersion(event.entityType, event.entityId);
    if (incomingVersion <= localVersion) {
      const localRow = this.readRow(this.dbManager, spec, columns, keyValues);
      if (!this.isIdempotentReplay(incomingVersion, localVersion, localRow, remoteRow, isDeletion, columns)) {
        this.recordConflict(event, incomingVersion, localVersion, localRow, columns);
      }
      return; // stale or duplicate: full-row snapshots are idempotent, keep the local row
    }

    if (isDeletion) {
      this.deleteRow(spec, columns, keyValues);
    } else {
      this.writeRow(spec, columns, remoteRow!);
    }

    this.dbManager.run(
      `INSERT INTO sync_entity_versions (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(tenant_id, entity_type, entity_id)
       DO UPDATE SET entity_version=excluded.entity_version,
                     source_branch_id=excluded.source_branch_id,
                     updated_at=CURRENT_TIMESTAMP`,
      [identity.tenantId, event.entityType, event.entityId, incomingVersion, event.branchId],
    );
  }

  private writeRow(spec: RestaurantChainEntitySpec, columns: string[], sourceRow: Record<string, unknown>): void {
    const allowed = new Set(columns.flatMap((c) => [c, snakeToCamel(c)]));
    for (const [key, value] of Object.entries(sourceRow)) {
      if (!allowed.has(key)) throw new Error(`Unexpected synchronized field: ${key}`);
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
        throw new Error(`Invalid synchronized value for field: ${key}`);
      }
    }
    const row: Record<string, unknown> = {};
    for (const column of columns) {
      const camel = snakeToCamel(column);
      if (Object.prototype.hasOwnProperty.call(sourceRow, column)) row[column] = sourceRow[column];
      else if (Object.prototype.hasOwnProperty.call(sourceRow, camel)) row[column] = sourceRow[camel];
    }
    this.remapMissingCreatedBy(row);

    const names = Object.keys(row);
    const quoted = names.map((c) => `"${c}"`).join(', ');
    const placeholders = names.map(() => '?').join(', ');
    const updates = names.filter((c) => !spec.keyColumns.includes(c));
    const conflictTarget = spec.keyColumns.map((c) => `"${c}"`).join(', ');
    const sql = updates.length
      ? `INSERT INTO "${spec.table}" (${quoted}) VALUES (${placeholders})
         ON CONFLICT(${conflictTarget}) DO UPDATE SET ${updates.map((c) => `"${c}"=excluded."${c}"`).join(', ')}`
      : `INSERT OR IGNORE INTO "${spec.table}" (${quoted}) VALUES (${placeholders})`;
    this.dbManager.run(sql, names.map((c) => row[c]));
  }

  private deleteRow(spec: RestaurantChainEntitySpec, columns: string[], keyValues: string[]): void {
    const where = spec.keyColumns.map((c) => `"${c}"=?`).join(' AND ');
    try {
      this.dbManager.run(`DELETE FROM "${spec.table}" WHERE ${where}`, keyValues);
    } catch (error) {
      if (columns.includes('is_active') && spec.keyColumns.length === 1) {
        this.dbManager.run(`UPDATE "${spec.table}" SET is_active=0 WHERE ${where}`, keyValues);
        return;
      }
      throw error;
    }
  }

  /** A replay of the exact version already stored must not be reported as a conflict. */
  private isIdempotentReplay(
    incomingVersion: number,
    localVersion: number,
    localRow: Record<string, unknown> | null,
    remoteRow: Record<string, unknown> | null,
    isDeletion: boolean,
    columns: string[],
  ): boolean {
    if (incomingVersion !== localVersion) return false;
    if (isDeletion) return localRow === null;
    if (!localRow || !remoteRow) return false;
    return stableRowJson(columns, localRow) === stableRowJson(columns, remoteRow);
  }

  /**
   * A different snapshot arriving at the same (or an older) version means two
   * devices edited the same menu row concurrently. The local row is kept and
   * the divergence is recorded for review instead of being silently dropped.
   */
  private recordConflict(
    event: SyncEvent,
    incomingVersion: number,
    localVersion: number,
    localRow: Record<string, unknown> | null,
    columns: string[],
  ): void {
    const identity = RestaurantChainSyncService.configuredIdentity;
    if (!identity) return;
    const reason = `Concurrent restaurant edit: branch ${event.branchId} sent version ${incomingVersion} but local version is ${localVersion}`;
    this.dbManager.executeTransaction((transaction) => {
      transaction.run(
        `INSERT OR IGNORE INTO sync_conflicts
          (id, event_id, tenant_id, source_branch_id, entity_type, entity_id,
           remote_version, local_version, remote_payload, local_payload, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `scf_${uuidv4()}`,
          event.eventId,
          identity.tenantId,
          event.branchId,
          event.entityType,
          event.entityId,
          incomingVersion,
          localVersion,
          JSON.stringify(event),
          localRow ? stableRowJson(columns, localRow) : null,
          reason.slice(0, 1000),
        ],
      );
      transaction.run(
        `INSERT INTO sync_audit_log (id, tenant_id, branch_id, device_id, action, details)
         VALUES (?, ?, ?, ?, 'CONFLICT_RECORDED', ?)`,
        [
          `sal_${uuidv4()}`,
          identity.tenantId,
          identity.branchId,
          identity.deviceId,
          JSON.stringify({
            eventId: event.eventId,
            entityType: event.entityType,
            entityId: event.entityId,
            reason,
          }),
        ],
      );
    });
  }

  /**
   * `created_by` references a user of the publishing branch, which may not
   * exist locally. Substitute a local active admin so NOT NULL/FK columns
   * (price lists, modifier groups) can be inserted; audit fields only.
   */
  private remapMissingCreatedBy(row: Record<string, unknown>): void {
    const createdBy = row['created_by'];
    if (createdBy === null || createdBy === undefined || createdBy === '') return;
    const exists = this.dbManager.query<{ id: string }>(
      'SELECT id FROM users WHERE id=?', [String(createdBy)],
    )[0];
    if (exists) return;
    const fallback = this.dbManager.query<{ id: string }>(
      `SELECT id FROM users WHERE is_active=1 ORDER BY CASE WHEN role='ADMIN' THEN 0 ELSE 1 END, id ASC LIMIT 1`,
    )[0];
    if (fallback) row['created_by'] = fallback.id;
  }

  private availableColumns(transaction: DatabaseManager, spec: RestaurantChainEntitySpec): string[] {
    const present = new Set(
      transaction.query<{ name: string }>(`PRAGMA table_info("${spec.table}")`).map((c) => c.name),
    );
    for (const keyColumn of spec.keyColumns) {
      if (!present.has(keyColumn)) throw new Error(`Sync entity table is unavailable: ${spec.table}`);
    }
    return spec.columns.filter((c) => present.has(c));
  }

  private readRow(
    transaction: DatabaseManager,
    spec: RestaurantChainEntitySpec,
    columns: string[],
    keyValues: string[],
  ): Record<string, unknown> | null {
    const where = spec.keyColumns.map((c) => `"${c}"=?`).join(' AND ');
    const result = transaction.query<Record<string, unknown>>(
      `SELECT ${columns.map((c) => `"${c}"`).join(', ')} FROM "${spec.table}" WHERE ${where}`,
      keyValues,
    )[0];
    if (!result) return null;
    const row: Record<string, unknown> = {};
    for (const column of columns) {
      row[column] = result[snakeToCamel(column)] ?? result[column] ?? null;
    }
    return row;
  }

  private currentVersion(entityType: string, entityId: string): number {
    const identity = RestaurantChainSyncService.configuredIdentity;
    if (!identity) return 0;
    return this.dbManager.query<{ entityVersion: number }>(
      `SELECT entity_version AS entityVersion FROM sync_entity_versions
       WHERE tenant_id=? AND entity_type=? AND entity_id=?`,
      [identity.tenantId, entityType, entityId],
    )[0]?.entityVersion ?? 0;
  }

  private nextLocalVersion(
    transaction: DatabaseManager,
    identity: SyncIdentity,
    entityType: string,
    entityId: string,
  ): number {
    const current = transaction.query<{ entityVersion: number }>(
      `SELECT entity_version AS entityVersion FROM sync_entity_versions
       WHERE tenant_id=? AND entity_type=? AND entity_id=?`,
      [identity.tenantId, entityType, entityId],
    )[0]?.entityVersion ?? 0;
    const next = current + 1;
    transaction.run(
      `INSERT INTO sync_entity_versions (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(tenant_id, entity_type, entity_id)
       DO UPDATE SET entity_version=excluded.entity_version,
                     source_branch_id=excluded.source_branch_id,
                     updated_at=CURRENT_TIMESTAMP`,
      [identity.tenantId, entityType, entityId, next, identity.branchId],
    );
    return next;
  }
}
