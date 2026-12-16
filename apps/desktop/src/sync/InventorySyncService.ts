import { SyncEngine } from './SyncEngine.ts';
import type { SyncOperation } from '../types/sync/index.ts';

export class InventorySyncService {
  private engine: SyncEngine;
  private initialized = false;

  constructor(engine?: SyncEngine) {
    this.engine = engine || new SyncEngine();
  }

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;
    const dispatcher = this.engine.dispatcher;
    const deferInventoryRecord = (): 'DEFERRED' => 'DEFERRED';
    dispatcher.register('stock_transfer', deferInventoryRecord);
    dispatcher.register('inventory_transaction', deferInventoryRecord);
    dispatcher.register('stock_adjustment', deferInventoryRecord);
  }

  public enqueueStockTransfer(input: {
    branchId: string;
    tenantId?: string | null;
    deviceId?: string | null;
    transferId: string;
    operation: SyncOperation;
    payload: Record<string, unknown>;
    entityVersion?: number;
  }): string {
    return this.engine.enqueueChange({
      tenantId: input.tenantId ?? null,
      branchId: input.branchId,
      deviceId: input.deviceId ?? null,
      entityType: 'stock_transfer',
      entityId: input.transferId,
      operationType: input.operation,
      entityVersion: input.entityVersion ?? 1,
      schemaVersion: 1,
      dataScope: 'BRANCH',
      payload: input.payload,
    });
  }

  public enqueueInventoryTransaction(input: {
    branchId: string;
    tenantId?: string | null;
    deviceId?: string | null;
    transactionId: string;
    operation: SyncOperation;
    payload: Record<string, unknown>;
    entityVersion?: number;
  }): string {
    return this.engine.enqueueChange({
      tenantId: input.tenantId ?? null,
      branchId: input.branchId,
      deviceId: input.deviceId ?? null,
      entityType: 'inventory_transaction',
      entityId: input.transactionId,
      operationType: input.operation,
      entityVersion: input.entityVersion ?? 1,
      schemaVersion: 1,
      dataScope: 'BRANCH',
      payload: input.payload,
    });
  }

  public enqueueStockAdjustment(input: {
    branchId: string;
    tenantId?: string | null;
    deviceId?: string | null;
    adjustmentId: string;
    operation: SyncOperation;
    payload: Record<string, unknown>;
    entityVersion?: number;
  }): string {
    return this.engine.enqueueChange({
      tenantId: input.tenantId ?? null,
      branchId: input.branchId,
      deviceId: input.deviceId ?? null,
      entityType: 'stock_adjustment',
      entityId: input.adjustmentId,
      operationType: input.operation,
      entityVersion: input.entityVersion ?? 1,
      schemaVersion: 1,
      dataScope: 'BRANCH',
      payload: input.payload,
    });
  }

  public getSyncStatus() {
    return this.engine.status();
  }

  public async runCycle(): Promise<void> {
    await this.engine.runCycle();
  }

  public countPending(): number {
    return this.engine.status().pendingCount;
  }
}

export const inventorySyncService = new InventorySyncService();