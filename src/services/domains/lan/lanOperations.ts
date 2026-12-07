import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { SalesService } from '../sales/SalesService';
import { OrderService } from '../sales/OrderService';
import { QuotationService } from '../sales/QuotationService';
import { OperationsService } from '../operations/OperationsService';
import { InventoryService } from '../inventory/InventoryService';
import { PurchaseService } from '../purchases/PurchaseService';
import { CustomerService } from '../customers/CustomerService';
import { SupplierService } from '../suppliers/SupplierService';
import { ProcurementService } from '../procurement/ProcurementService';
import { RestaurantService } from '../restaurant/RestaurantService';
import { RestaurantDeliveryService } from '../restaurant/RestaurantDeliveryService';
import { RESTAURANT_LAN_OPS } from '../restaurant/restaurantLanOps';
import type { CreateSaleDTO, ReturnRequestItem } from '../../../types/sales/serviceTypes';
import { registerLanOperation, notifyLanClients, type LanCallContext } from './LanHostBridge';
import { runAsActor } from './lanActor';
import { lanLogin, lanLogout, resolveLanSession } from './lanAuth';

/**
 * Write operations clients may run on the Host. Envelope sent by clients:
 *   { sessionToken, idempotencyKey, args }
 * - sessionToken: issued by `lan.login` after the Host verified the cashier's
 *   credentials; bound to the cashier AND the device. Permissions are enforced
 *   as that cashier.
 * - idempotencyKey: a retry after a timeout must NOT create a second invoice;
 *   the Host replays the first result instead.
 */
interface Envelope<T> {
  sessionToken?: string;
  idempotencyKey?: string;
  args?: T;
}

const IDEMPOTENCY_RETENTION_DAYS = 30;
let tableReady = false;

/**
 * Results are stored IN the Host database, in the same transaction as the
 * operation itself. A retry after a lost reply (or after the Host restarted)
 * therefore replays the first result instead of creating a second document,
 * and a crash can never leave an operation done but unrecorded.
 */
function ensureIdempotencyTable(): void {
  if (tableReady) return;
  // Normally created by migration 351. This fallback only covers a database
  // that has not been migrated yet (e.g. an older restored backup).
  const db = DatabaseManager.getInstance();
  db.run(`CREATE TABLE IF NOT EXISTS lan_idempotency (
    key TEXT PRIMARY KEY,
    operation TEXT NOT NULL,
    device_id TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.run('CREATE INDEX IF NOT EXISTS idx_lan_idempotency_created ON lan_idempotency(created_at)');
  tableReady = true;
}

function readReplay(key: string): { found: boolean; value?: unknown } {
  const row = DatabaseManager.getInstance().query<{ resultJson: string }>(
    'SELECT result_json AS resultJson FROM lan_idempotency WHERE key = ?', [key],
  )[0];
  return row ? { found: true, value: JSON.parse(row.resultJson) } : { found: false };
}

function pruneIdempotency(): void {
  const cutoff = new Date(Date.now() - IDEMPOTENCY_RETENTION_DAYS * 86400000).toISOString();
  DatabaseManager.getInstance().run('DELETE FROM lan_idempotency WHERE created_at < ?', [cutoff]);
}

/** Builds a mutating operation: idempotent, executed as the cashier, then announced. */
function mutation<A, R>(
  name: string,
  entity: string,
  run: (args: A, ctx: LanCallContext) => R,
): void {
  registerLanOperation(name, (payload, ctx) => {
    const env = (payload ?? {}) as Envelope<A>;
    if (!env.idempotencyKey) throw new Error('مفتاح منع التكرار (idempotencyKey) مطلوب.');
    // Authenticate first: an unauthenticated retry must not learn cached results.
    const actorUserId = resolveLanSession(env.sessionToken, ctx.device.id);
    ensureIdempotencyTable();
    const key = `${ctx.device.id}:${name}:${env.idempotencyKey}`;
    const replay = readReplay(key);
    if (replay.found) return replay.value;

    const db = DatabaseManager.getInstance();
    let result!: R;
    db.executeTransaction(() => {
      result = runAsActor(actorUserId, () => run(env.args as A, ctx));
      db.run(
        'INSERT INTO lan_idempotency (key, operation, device_id, result_json, created_at) VALUES (?,?,?,?,?)',
        [key, name, ctx.device.id, JSON.stringify(result ?? null), new Date().toISOString()],
      );
    });
    try { pruneIdempotency(); } catch { /* best-effort housekeeping */ }
    notifyLanClients({ type: 'changed', entity, op: name });
    return result;
  });
}

let registered = false;

export function registerSalesLanOperations(): void {
  if (registered) return;
  registered = true;
  registerSnapshotOperation();
  registerLanOperation('lan.login', (payload, ctx) => lanLogin(ctx.device.id, (payload ?? {}) as never));
  registerLanOperation('lan.logout', (payload) => {
    lanLogout(String((payload as { sessionToken?: string })?.sessionToken ?? ''));
    return { ok: true };
  });
  const sales = new SalesService();

  mutation<CreateSaleDTO, unknown>('sales.createInvoice', 'sales_invoice', (dto, ctx) => {
    if (dto.offlineNumber) {
      // Only the device that issued the number may replay it: INV-<deviceCode>-...
      const code = ctx.device.deviceCode;
      if (!code || !dto.offlineNumber.startsWith(`INV-${code}-`)) {
        throw new Error('رقم الفاتورة غير المتصلة لا يخص هذا الجهاز.');
      }
    }
    return sales.createSale(dto);
  });

  mutation<{
    invoiceId: string;
    items: ReturnRequestItem[];
    refundCash?: boolean;
    performedBy?: string;
    options?: Record<string, unknown>;
  }, unknown>('sales.createReturn', 'sales_return', (a) =>
    sales.returnSale(a.invoiceId, a.items, a.refundCash ?? true, a.performedBy, a.options as never));

  // Document conversions / billing: same service methods the screens already
  // call, executed on the Host as the cashier. Payload: { args: [...] }.
  const forward = <T extends object>(name: string, entity: string, make: () => T, method: keyof T & string) =>
    mutation<{ args: unknown[] }, unknown>(name, entity, (a) =>
      (make()[method] as unknown as (...x: unknown[]) => unknown).apply(make(), a.args));
  forward('orders.convertToInvoice', 'sales_invoice', () => new OrderService(), 'convertToInvoice');
  forward('quotations.convertToInvoice', 'sales_invoice', () => new QuotationService(), 'convertToInvoice');
  forward('operations.convertDeliveryToInvoice', 'sales_invoice', () => new OperationsService(), 'convertDeliveryToInvoice');
  forward('restaurant.billOrder', 'sales_invoice', () => new RestaurantService(), 'billOrder');
  for (const method of RESTAURANT_LAN_OPS) {
    forward(`restaurant.${method}`, 'restaurant_order', () => new RestaurantService(), method);
  }
  forward('restaurant.ensureDeliveryOrder', 'restaurant_order', () => new RestaurantDeliveryService(), 'ensureDeliveryOrder');
  forward('sales.recordInvoicePayment', 'sales_invoice', () => new SalesService(), 'recordInvoicePayment');
  forward('sales.deleteInvoicePayment', 'sales_invoice', () => new SalesService(), 'deleteInvoicePayment');
  forward('sales.recordCustomerPaymentAllocations', 'sales_invoice', () => new SalesService(), 'recordCustomerPaymentAllocations');
  forward('sales.exchangeSale', 'sales_return', () => new SalesService(), 'exchangeSale');
  forward('inventory.createAdjustment', 'inventory', () => new InventoryService(), 'createAdjustment');
  forward('inventory.createTransferRequest', 'inventory', () => new InventoryService(), 'createTransferRequest');
  forward('inventory.submitTransferDraft', 'inventory', () => new InventoryService(), 'submitTransferDraft');
  forward('inventory.approveTransfer', 'inventory', () => new InventoryService(), 'approveTransfer');
  forward('inventory.prepareTransfer', 'inventory', () => new InventoryService(), 'prepareTransfer');
  forward('inventory.dispatchTransfer', 'inventory', () => new InventoryService(), 'dispatchTransfer');
  forward('inventory.receiveTransfer', 'inventory', () => new InventoryService(), 'receiveTransfer');
  forward('inventory.rejectTransfer', 'inventory', () => new InventoryService(), 'rejectTransfer');
  forward('purchases.createPurchase', 'purchase', () => new PurchaseService(), 'createPurchase');
  forward('purchases.recordPayment', 'purchase', () => new PurchaseService(), 'recordPayment');
  forward('purchases.deletePurchase', 'purchase', () => new PurchaseService(), 'deletePurchase');
  forward('customers.recordPayment', 'customer', () => new CustomerService(), 'recordPayment');
  forward('suppliers.recordPayment', 'supplier', () => new SupplierService(), 'recordPayment');
  forward('customers.createCustomer', 'customer', () => new CustomerService(), 'createCustomer');
  forward('customers.updateCustomer', 'customer', () => new CustomerService(), 'updateCustomer');
  forward('suppliers.createSupplier', 'supplier', () => new SupplierService(), 'createSupplier');
  forward('suppliers.updateSupplier', 'supplier', () => new SupplierService(), 'updateSupplier');
  forward('procurement.createGoodsReceipt', 'goods_receipt', () => new ProcurementService(), 'createGoodsReceipt');

  mutation<{ invoiceId: string; reason: string }, unknown>('sales.voidInvoice', 'sales_invoice', (a) =>
    sales.voidInvoice(a.invoiceId, a.reason));
}

/**
 * Whole-database snapshot for client replicas. Clients keep a local read copy
 * (fast, synchronous reads for every existing screen) and send all WRITES to
 * the Host; after each change they pull a fresh snapshot.
 */
export function registerSnapshotOperation(): void {
  registerLanOperation('db.snapshot', () => {
    const bytes = DatabaseManager.getInstance().exportReplicaSnapshot();
    return { base64: bytesToBase64(bytes), size: bytes.length, at: new Date().toISOString() };
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
