import type { PosDraft } from './posShared';

/**
 * Limited offline mode for a LAN client POS.
 *
 * Only NEW orders (create + send to kitchen) are queued while the Host is unreachable.
 * Billing, payment, returns and edits of existing orders stay blocked: the Host is the single
 * authority for invoice numbers and stock. Each queued order carries a stable idempotency
 * key, so replaying it after a lost reply or an app restart can never create a second order.
 */
export const OFFLINE_ORDERS_KEY = 'restaurant_pos_offline_orders_v1';
export const OFFLINE_BILLINGS_KEY = 'restaurant_pos_offline_billings_v1';
export const HOST_OFFLINE_MARKER = 'الجهاز الرئيسي غير متصل';

const OFFLINE_DB_NAME = 'restaurant-pos-offline';
const OFFLINE_DB_VERSION = 1;
const OFFLINE_STORE = 'orders';
const OFFLINE_QUEUE_RECORD = 'queue';
const OFFLINE_BACKUP_KEY = `${OFFLINE_ORDERS_KEY}_backup`;

export interface OfflineOrder {
  id: string;
  /** Stable idempotency key sent with the replay. */
  key: string;
  /** Local reference printed on the kitchen ticket until the Host assigns a real number. */
  localNumber: string;
  savedAt: string;
  /** Exact createOrder payload. */
  input: Record<string, unknown>;
  /** Cart snapshot, used to restore the order as a held order if the replay conflicts. */
  draft: PosDraft;
}

export interface OfflineBilling {
  id: string;
  key: string;
  localNumber: string;
  savedAt: string;
  orderId: string;
  paymentType: string;
  options: Record<string, unknown>;
  status: 'PENDING';
}

function isOfflineBilling(value: unknown): value is OfflineBilling {
  if (!value || typeof value !== 'object') return false;
  const billing = value as Partial<OfflineBilling>;
  return typeof billing.id === 'string'
    && typeof billing.key === 'string'
    && typeof billing.localNumber === 'string'
    && typeof billing.savedAt === 'string'
    && typeof billing.orderId === 'string'
    && typeof billing.paymentType === 'string'
    && Boolean(billing.options && typeof billing.options === 'object')
    && billing.status === 'PENDING';
}

export const isHostOfflineError = (error: unknown): boolean =>
  String(error instanceof Error ? error.message : error ?? '').includes(HOST_OFFLINE_MARKER);

function isOfflineOrder(value: unknown): value is OfflineOrder {
  if (!value || typeof value !== 'object') return false;
  const order = value as Partial<OfflineOrder>;
  return typeof order.id === 'string'
    && typeof order.key === 'string'
    && typeof order.localNumber === 'string'
    && typeof order.savedAt === 'string'
    && Boolean(order.input && typeof order.input === 'object' && !Array.isArray(order.input))
    && Boolean(order.draft && typeof order.draft === 'object' && Array.isArray(order.draft.lines));
}

function parseQueue(raw: string | null): OfflineOrder[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error('طابور الطلبات غير المتصلة تالف ولا يمكن قراءته.', { cause: error });
  }
  if (!Array.isArray(parsed) || !parsed.every(isOfflineOrder)) {
    throw new Error('صيغة طابور الطلبات غير المتصلة غير صالحة.');
  }
  return parsed;
}

function openQueueDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB غير متاح.'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(OFFLINE_STORE)) {
        request.result.createObjectStore(OFFLINE_STORE);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('تعذر فتح مخزن الطلبات غير المتصلة.'));
    request.onblocked = () => reject(new Error('مخزن الطلبات غير المتصلة محجوب بواسطة نافذة أخرى.'));
  });
}

function readDatabaseQueue(db: IDBDatabase): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_STORE, 'readonly');
    const request = transaction.objectStore(OFFLINE_STORE).get(OFFLINE_QUEUE_RECORD);
    request.onsuccess = () => resolve(request.result as string | undefined);
    request.onerror = () => reject(request.error ?? new Error('تعذرت قراءة طابور الطلبات غير المتصلة.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('أُلغيت قراءة طابور الطلبات غير المتصلة.'));
  });
}

function writeDatabaseQueue(db: IDBDatabase, serialized: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_STORE, 'readwrite');
    transaction.objectStore(OFFLINE_STORE).put(serialized, OFFLINE_QUEUE_RECORD);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('تعذر حفظ طابور الطلبات غير المتصلة.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('أُلغيت كتابة طابور الطلبات غير المتصلة.'));
  });
}

function readLocalQueue(key: string): OfflineOrder[] {
  try {
    return parseQueue(localStorage.getItem(key));
  } catch (error) {
    throw new Error('تعذر استعادة نسخة طابور الطلبات غير المتصلة من التخزين المحلي.', { cause: error });
  }
}

function requestPersistentStorage(): void {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
  void navigator.storage.persist().catch(() => undefined);
}

export async function loadOfflineOrders(): Promise<OfflineOrder[]> {
  if (typeof indexedDB === 'undefined') {
    try {
      return readLocalQueue(OFFLINE_ORDERS_KEY);
    } catch (error) {
      const backup = localStorage.getItem(OFFLINE_BACKUP_KEY);
      if (backup === null) throw error;
      return parseQueue(backup);
    }
  }

  const db = await openQueueDatabase();
  try {
    let serialized: string | undefined;
    try {
      serialized = await readDatabaseQueue(db);
      if (serialized !== undefined) {
        requestPersistentStorage();
        return parseQueue(serialized);
      }
    } catch (error) {
      try {
        const backup = localStorage.getItem(OFFLINE_BACKUP_KEY);
        if (backup === null) throw error;
        const recovered = parseQueue(backup);
        await writeDatabaseQueue(db, JSON.stringify(recovered));
        return recovered;
      } catch (backupError) {
        throw new Error('تعذر قراءة أو استعادة طابور الطلبات غير المتصلة.', { cause: backupError ?? error });
      }
    }

    let initial: OfflineOrder[];
    try {
      initial = readLocalQueue(OFFLINE_ORDERS_KEY);
      if (initial.length === 0) {
        const backup = localStorage.getItem(OFFLINE_BACKUP_KEY);
        if (backup !== null) {
          const backedUp = parseQueue(backup);
          if (backedUp.length > 0) initial = backedUp;
        }
      }
    } catch {
      const backup = localStorage.getItem(OFFLINE_BACKUP_KEY);
      if (backup === null) throw new Error('تعذر استعادة نسخة طابور الطلبات غير المتصلة.');
      initial = parseQueue(backup);
    }
    await writeDatabaseQueue(db, JSON.stringify(initial));
    try {
      localStorage.setItem(OFFLINE_BACKUP_KEY, JSON.stringify(initial));
    } catch {
      // The IndexedDB write is durable even when the optional backup cannot be updated.
    }
    requestPersistentStorage();
    return initial;
  } finally {
    db.close();
  }
}

/** Rejects failed writes so callers never assume an offline order was saved. */
export async function saveOfflineOrders(list: OfflineOrder[]): Promise<void> {
  if (!Array.isArray(list) || !list.every(isOfflineOrder)) {
    throw new Error('تعذر حفظ طابور الطلبات: يحتوي على بيانات غير صالحة.');
  }

  const serialized = JSON.stringify(list);
  if (typeof indexedDB === 'undefined') {
    localStorage.setItem(OFFLINE_ORDERS_KEY, serialized);
    try {
      localStorage.setItem(OFFLINE_BACKUP_KEY, serialized);
    } catch {
      // The primary write succeeded; keep the order and rely on that durable copy.
    }
    return;
  }

  const db = await openQueueDatabase();
  try {
    await writeDatabaseQueue(db, serialized);
    requestPersistentStorage();
    try {
      localStorage.setItem(OFFLINE_BACKUP_KEY, serialized);
    } catch {
      // IndexedDB is the primary store; a full localStorage backup must not undo its commit.
    }
  } finally {
    db.close();
  }
}

export function newOfflineOrder(input: Record<string, unknown>, draft: PosDraft): OfflineOrder {
  const uid = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return {
    id: `off_${uid}`,
    key: `restaurant-offline-order:${uid}`,
    localNumber: `OFF-${uid.slice(0, 4).toUpperCase()}`,
    savedAt: new Date().toISOString(),
    input,
    draft,
  };
}

function parseBillingQueue(raw: string | null): OfflineBilling[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('طابور الفواتير غير المتصلة تالف ولا يمكن قراءته.');
  }
  if (!Array.isArray(parsed) || !parsed.every(isOfflineBilling)) {
    throw new Error('صيغة طابور الفواتير غير المتصلة غير صالحة.');
  }
  return parsed;
}

async function writeDatabaseQueueByKey(db: IDBDatabase, recordKey: string, serialized: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OFFLINE_STORE, 'readwrite');
    transaction.objectStore(OFFLINE_STORE).put(serialized, recordKey);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('تعذر حفظ طابور الفواتير غير المتصلة.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('أُلغيت كتابة طابور الفواتير غير المتصلة.'));
  });
}

export async function loadOfflineBillings(): Promise<OfflineBilling[]> {
  const fallback = () => parseBillingQueue(localStorage.getItem(OFFLINE_BILLINGS_KEY));
  if (typeof indexedDB === 'undefined') return fallback();
  const db = await openQueueDatabase();
  try {
    const recordKey = 'billings';
    const transaction = db.transaction(OFFLINE_STORE, 'readonly');
    const result = await new Promise<string | undefined>((resolve, reject) => {
      const request = transaction.objectStore(OFFLINE_STORE).get(recordKey);
      request.onsuccess = () => resolve(request.result as string | undefined);
      request.onerror = () => reject(request.error ?? new Error('تعذرت قراءة طابور الفواتير غير المتصلة.'));
    });
    if (result !== undefined) return parseBillingQueue(result);
    const initial = fallback();
    await writeDatabaseQueueByKey(db, recordKey, JSON.stringify(initial));
    return initial;
  } finally {
    db.close();
  }
}

export async function saveOfflineBillings(list: OfflineBilling[]): Promise<void> {
  if (!Array.isArray(list) || !list.every(isOfflineBilling)) {
    throw new Error('تعذر حفظ طابور الفواتير: يحتوي على بيانات غير صالحة.');
  }
  const serialized = JSON.stringify(list);
  if (typeof indexedDB === 'undefined') {
    localStorage.setItem(OFFLINE_BILLINGS_KEY, serialized);
    return;
  }
  const db = await openQueueDatabase();
  try {
    await writeDatabaseQueueByKey(db, 'billings', serialized);
    try {
      localStorage.setItem(OFFLINE_BILLINGS_KEY, serialized);
    } catch {
      // IndexedDB remains authoritative.
    }
  } finally {
    db.close();
  }
}

export function newOfflineBilling(orderId: string, paymentType: string, options: Record<string, unknown>): OfflineBilling {
  const uid = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return {
    id: `offbill_${uid}`,
    key: `restaurant-offline-billing:${uid}`,
    localNumber: `OFF-BILL-${uid.slice(0, 6).toUpperCase()}`,
    savedAt: new Date().toISOString(),
    orderId,
    paymentType,
    options,
    status: 'PENDING',
  };
}
