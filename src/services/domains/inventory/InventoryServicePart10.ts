import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { postLedgerEntry } from '../../../database/repositories/ledger';
import { InventoryCostingService } from './InventoryCostingService';
import { InventoryLocationStockService } from './InventoryLocationStockService';
import { InventoryTransferTrackingService } from './InventoryTransferTrackingService';
import { InventoryServicePart09 } from './InventoryServicePart09';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';

export class InventoryServicePart10 extends InventoryServicePart09 {
public async receiveTransfer(transferId: string, receipts: Array<{
    itemId: string;
    receivedM2: number;
    lostM2?: number;
    damagedM2?: number;
    notes?: string;
  }>, options: { idempotencyKey?: string; notes?: string } = {}): Promise<{ receiptId: string; replayed: boolean }> {
    this.assertInventoryModuleEnabled();
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'inventory.transfer.receive');
    if (!Array.isArray(receipts) || receipts.length === 0) {
      throw new Error('يجب تسجيل استلام بند واحد على الأقل.');
    }

    const idempotencyKey = options.idempotencyKey?.trim() || `RECEIVE:${uuidv4()}`;
    const payloadJson = JSON.stringify(receipts);

    return await this.db.executeDurableTransaction(async (txDb) => {
      const transfer = txDb.query<any>(`SELECT * FROM stock_transfers WHERE id = ?`, [transferId])[0];
      if (!transfer) throw new Error('طلب التحويل غير موجود.');
      this.requireTransferWarehouseAuthorization(transferId, actor, 'destination');

      // Replaying the same receipt authorization must not post stock again.
      const existing = InventoryTransferTrackingService.findReceiptByKey(txDb, transferId, idempotencyKey);
      if (existing) {
        if (existing.payloadJson && existing.payloadJson !== payloadJson) {
          throw new Error('مفتاح تكرار الاستلام مستخدم بالفعل لطلب استلام مختلف.');
        }
        return { receiptId: existing.id, replayed: true };
      }

      if (transfer.status !== 'IN_TRANSIT' && transfer.status !== 'RECEIVED_PARTIAL') {
        throw new Error('لا يمكن استلام تحويل ليس قيد النقل (IN_TRANSIT).');
      }

      const fromWarehouseId = transfer.fromWarehouseId ?? transfer.from_warehouse_id;
      const toWarehouseId = transfer.toWarehouseId ?? transfer.to_warehouse_id;
      const intercompanyRequestId = transfer.intercompanyRequestId ?? transfer.intercompany_request_id ?? null;
      // بُعد نطاق المخازن يُقيَّم هنا لأن معرفات المخازن تُعرف بعد جلب التحويل.
      // التحويل بين الشركات تُقيَّد صلاحيته بمخزن الوجهة فقط — المستلم لا يملك
      // بالضرورة صلاحية على مخزن الشركة المورّدة.
      PermissionService.require(actor, 'inventory.transfer.receive', undefined, {
        warehouseIds: (intercompanyRequestId ? [toWarehouseId] : [fromWarehouseId, toWarehouseId]).filter(Boolean) as string[],
      });
      const transitWarehouseId: string | null = transfer.transitWarehouseId ?? transfer.transit_warehouse_id ?? null;
      const transferNumber = transfer.transferNumber ?? transfer.transfer_number ?? transfer.id;
      const totalShippedM2 = Number(txDb.query<{ total: number }>(
        'SELECT COALESCE(SUM(shipped_m2), 0) AS total FROM stock_transfer_items WHERE transfer_id = ?',
        [transferId]
      )[0]?.total || 0);

      const receiptId = InventoryTransferTrackingService.createReceipt(txDb, {
        transferId,
        idempotencyKey,
        payloadJson,
        receivedBy: actor.id,
        notes: options.notes,
      });

      const receiptReceived = receipts.reduce((sum, receipt) => sum + Math.max(0, Number(receipt.receivedM2 || 0)), 0);
      const receiptLost = receipts.reduce(
        (sum, receipt) => sum + Math.max(0, Number(receipt.lostM2 || 0)) + Math.max(0, Number(receipt.damagedM2 || 0)),
        0,
      );

      this.processTransferReceipts(
        txDb,
        transfer,
        receipts,
        toWarehouseId,
        fromWarehouseId,
        transitWarehouseId,
        transferNumber,
        actor
      );
      const cumulative = txDb.query<{ totalReceived: number; totalLost: number }>(`
        SELECT COALESCE(SUM(received_m2), 0) AS totalReceived,
               COALESCE(SUM(lost_m2 + damaged_m2), 0) AS totalLost
        FROM stock_transfer_items WHERE transfer_id = ?
      `, [transferId])[0] || { totalReceived: 0, totalLost: 0 };
      this.updateTransferReceiptStatus(txDb, transferId, totalShippedM2, {
        totalReceived: Number(cumulative.totalReceived) || 0,
        totalLost: Number(cumulative.totalLost) || 0,
      }, actor.id);

      InventoryTransferTrackingService.finalizeReceipt(txDb, receiptId, {
        received: receiptReceived,
        lost: receiptLost,
      });
      InventoryTransferTrackingService.recordOperation(txDb, {
        transferId,
        operation: 'RECEIVE',
        idempotencyKey,
        resultReference: receiptId,
        payloadJson,
        actorId: actor.id,
      });
      new BusinessRecordSyncService(txDb).capture(txDb, 'stock_transfer', transferId, 'UPDATE');

      return { receiptId, replayed: false };
    });
  }

  private processTransferReceipts(
    txDb: DatabaseManager,
    transfer: any,
    receipts: Array<{ itemId: string; receivedM2: number; lostM2?: number; damagedM2?: number; notes?: string }>,
    toWarehouseId: string,
    fromWarehouseId: string,
    transitWarehouseId: string | null,
    transferNumber: string,
    actor: ReturnType<typeof AuthService.requireAuth>
  ): { totalReceived: number; totalLost: number } {
    let totalReceived = 0;
    let totalLost = 0;
    const seenItems = new Set<string>();

    for (const receipt of receipts) {
      if (seenItems.has(receipt.itemId)) {
        throw new Error('لا يمكن تسجيل استلام البند نفسه أكثر من مرة في التحويل.');
      }
      seenItems.add(receipt.itemId);

      const item = txDb.query<any>(
        `SELECT * FROM stock_transfer_items WHERE id = ? AND transfer_id = ?`,
        [receipt.itemId, transfer.id]
      )[0];
      if (!item) throw new Error('بند الاستلام لا ينتمي إلى التحويل المحدد.');

      const shipped = Number(item.shippedM2 ?? item.shipped_m2 ?? 0);
      const receivedQuantity = Number(receipt.receivedM2);
      const lost = Number(receipt.lostM2 || 0);
      const damaged = Number(receipt.damagedM2 || 0);
      if (![receivedQuantity, lost, damaged].every(Number.isFinite)
        || receivedQuantity < 0 || lost < 0 || damaged < 0) {
        throw new Error('كميات الاستلام والفقد والتلف يجب أن تكون أرقامًا غير سالبة.');
      }
      if (receivedQuantity + lost + damaged > shipped + 0.009) {
        throw new Error(`إجمالي الكميات المسجلة يتجاوز الكمية المشحونة للبند (${shipped}).`);
      }
      const priorReceived = Number(item.receivedM2 ?? item.received_m2 ?? 0);
      const priorLost = Number(item.lostM2 ?? item.lost_m2 ?? 0);
      const priorDamaged = Number(item.damagedM2 ?? item.damaged_m2 ?? 0);
      if (receivedQuantity + lost + damaged + priorReceived + priorLost + priorDamaged > shipped + 0.009) {
        throw new Error(`إجمالي الاستلام التراكمي يتجاوز الكمية المشحونة للبند (${shipped}).`);
      }

      const received = this.processTransferReceipt(
        txDb,
        receipt,
        item,
        transfer,
        toWarehouseId,
        fromWarehouseId,
        transitWarehouseId,
        transferNumber,
        actor
      );
      totalReceived += priorReceived + received;
      const lostQuantity = lost + damaged;
      totalLost += priorLost + priorDamaged + lostQuantity;
    }

    return { totalReceived, totalLost };
  }

  private processTransferReceipt(
    txDb: DatabaseManager,
    receipt: { itemId: string; receivedM2: number; lostM2?: number; damagedM2?: number; notes?: string },
    item: any,
    transfer: any,
    toWarehouseId: string,
    fromWarehouseId: string,
    transitWarehouseId: string | null,
    transferNumber: string,
    actor: ReturnType<typeof AuthService.requireAuth>
  ): number {
    const productId = item.productId ?? item.product_id;
    const productName = item.productName ?? item.product_name;
    const itemUnitCost = Number(item.unitCost ?? item.unit_cost ?? 0) / 100;
    const itemNotes = item.itemNotes ?? item.item_notes ?? null;
    const received = Math.max(0, Number(receipt.receivedM2 || 0));
    const lost = Math.max(0, Number(receipt.lostM2 || 0));
    const damaged = Math.max(0, Number(receipt.damagedM2 || 0));
    const priorReceived = Number(item.receivedM2 ?? item.received_m2 ?? 0);
    const priorLost = Number(item.lostM2 ?? item.lost_m2 ?? 0);
    const priorDamaged = Number(item.damagedM2 ?? item.damaged_m2 ?? 0);

    if (received > 0) {
      this.recordTransferReceipt(
        txDb, productId, itemUnitCost, received, transfer, toWarehouseId, fromWarehouseId,
        transitWarehouseId, transferNumber, actor
      );
    }
    this.recordTransferLoss(
      txDb, lost + damaged, itemUnitCost, productId, productName, transfer,
      transitWarehouseId, transferNumber, actor
    );

    if (transitWarehouseId) {
      InventoryTransferTrackingService.receiveBatches(txDb, {
        transferItemId: item.id,
        productId,
        transitWarehouseId,
        toWarehouseId,
        received,
        lost: lost + damaged,
        transferNumber,
        actorId: actor.id,
      });
    }

    txDb.run(`
      UPDATE stock_transfer_items
      SET received_m2 = ?, lost_m2 = ?, damaged_m2 = ?, item_notes = ?
      WHERE id = ?
    `, [priorReceived + received, priorLost + lost, priorDamaged + damaged, receipt.notes || itemNotes || null, item.id]);

    return received;
  }

  private recordTransferReceipt(
    txDb: DatabaseManager,
    productId: string,
    itemUnitCost: number,
    received: number,
    transfer: any,
    toWarehouseId: string,
    fromWarehouseId: string,
    transitWarehouseId: string | null,
    transferNumber: string,
    actor: ReturnType<typeof AuthService.requireAuth>
  ): void {
    const fifoEnabled = InventoryCostingService.costingMethod(txDb) === 'FIFO';
    let receiptUnitCost = itemUnitCost;
    let transitPlan: ReturnType<typeof InventoryCostingService.planFifo> | null = null;
    let transitOutTransactionId: string | null = null;

    if (transitWarehouseId) {
      transitOutTransactionId = `tx_${uuidv4().substring(0, 8)}`;
      if (fifoEnabled) {
        transitPlan = InventoryCostingService.planFifo(txDb, productId, transitWarehouseId, received);
        receiptUnitCost = transitPlan.unitCost;
      }
      InventoryTransferTrackingService.ensureWarehouseStock(txDb, transitWarehouseId, productId, -received);
      txDb.run(`
        INSERT INTO inventory_transactions (
          id, transaction_number, type, product_id, warehouse_id,
          quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id,
          notes, performed_by, created_at
        ) VALUES (?, ?, 'TRANSFER_OUT', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'TRANSFER_TRANSIT_OUT', ?, ?, ?, CURRENT_TIMESTAMP)
      `, [
        transitOutTransactionId, txDb.nextNumber('TX-TRF-TRANSIT-OUT'), productId, transitWarehouseId,
        -received, receiptUnitCost, Number((received * receiptUnitCost).toFixed(2)),
        transfer.id, `خروج شحنة من مخزن النقل لاستلامها في ${toWarehouseId} (${transferNumber})`, actor.id,
      ]);
      new BusinessRecordSyncService(txDb).capture(txDb, 'inventory_transaction', transitOutTransactionId, 'CREATE');
      if (transitPlan) {
        InventoryCostingService.moveLayers(txDb, {
          fromWarehouseId: transitWarehouseId,
          toWarehouseId,
          productId,
          quantity: received,
          transactionId: transitOutTransactionId,
          transferId: transfer.id,
          plan: transitPlan,
        });
      }
    }

    const destStock = txDb.query<any>(
      `SELECT id FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
      [toWarehouseId, productId]
    )[0];
    if (destStock) {
      txDb.run(`
        UPDATE warehouse_stock
        SET quantity_m2 = quantity_m2 + ?, last_updated = CURRENT_TIMESTAMP
        WHERE id = ?
      `, [received, destStock.id]);
    } else {
      txDb.run(`
        INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
        VALUES (?, ?, ?, ?, 0)
      `, [`stk_${uuidv4().substring(0, 8)}`, toWarehouseId, productId, received]);
    }

    InventoryLocationStockService.receive(txDb, {
      warehouseId: toWarehouseId,
      productId,
      quantity: received,
      actorId: actor.id,
      reason: `استلام تحويل مخزني (${transferNumber})`,
    });

    const txId = `tx_${uuidv4().substring(0, 8)}`;
    const txNum = txDb.nextNumber('TX-TRF-IN');
    const product = txDb.query<any>(
      `SELECT meters_per_box AS metersPerBox, product_type AS productType, base_unit AS baseUnit FROM products WHERE id = ?`,
      [productId]
    )[0];
    const boxes = product?.productType === 'GENERAL'
      ? product.baseUnit === 'BOX' ? received : 0
      : Number((received / (product?.metersPerBox ?? 1.44)).toFixed(2));

    txDb.run(`
      INSERT INTO inventory_transactions (
        id, transaction_number, type, product_id, warehouse_id,
        quantity_m2, boxes_count, unit_cost, total_cost, reference_type, reference_id,
        notes, performed_by, created_at
      ) VALUES (?, ?, 'TRANSFER_IN', ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), 'TRANSFER', ?, ?, ?, CURRENT_TIMESTAMP)
    `, [
      txId, txNum, productId, toWarehouseId,
      received, boxes, receiptUnitCost, Number((received * receiptUnitCost).toFixed(2)),
      transfer.id, `استلام تحويل مخزني (${transferNumber}) من ${fromWarehouseId}`, actor.id
    ]);
    new BusinessRecordSyncService(txDb).capture(txDb, 'inventory_transaction', txId, 'CREATE');

    if (fifoEnabled && !transitWarehouseId) {
      InventoryCostingService.addLayer(txDb, {
        productId,
        warehouseId: toWarehouseId,
        sourceTransactionId: txId,
        sourceType: 'TRANSFER',
        sourceId: transfer.id,
        date: localDateString(),
        quantity: received,
        unitCost: itemUnitCost,
      });
    }
  }

  private recordTransferLoss(
    txDb: DatabaseManager,
    lossQuantity: number,
    itemUnitCost: number,
    productId: string,
    productName: string,
    transfer: any,
    transitWarehouseId: string | null,
    transferNumber: string,
    actor: ReturnType<typeof AuthService.requireAuth>
  ): void {
    if (lossQuantity <= 0) return;

    const fifoEnabled = InventoryCostingService.costingMethod(txDb) === 'FIFO';
    let lossCost = Number((lossQuantity * itemUnitCost).toFixed(2));
    let lossWarehouseId = transfer.fromWarehouseId ?? transfer.from_warehouse_id;
    let lossPlan: ReturnType<typeof InventoryCostingService.planFifo> | null = null;

    if (transitWarehouseId) {
      lossWarehouseId = transitWarehouseId;
      if (fifoEnabled) {
        lossPlan = InventoryCostingService.planFifo(txDb, productId, transitWarehouseId, lossQuantity);
        lossCost = lossPlan.totalCost;
      }
      InventoryTransferTrackingService.ensureWarehouseStock(txDb, transitWarehouseId, productId, -lossQuantity);
    }

    const lossTransactionId = `tx_${uuidv4().substring(0, 8)}`;
    txDb.run(`
      INSERT INTO inventory_transactions (
        id, transaction_number, type, product_id, warehouse_id, quantity_m2,
        boxes_count, unit_cost, total_cost, reference_type, reference_id,
        notes, performed_by, created_at
      ) VALUES (?, ?, 'DAMAGE', ?, ?, ?, 0, ROUND(?*100), ROUND(?*100), 'TRANSFER_LOSS', ?, ?, ?, CURRENT_TIMESTAMP)
    `, [
      lossTransactionId, txDb.nextNumber('TX-TRF-LOSS'), productId,
      lossWarehouseId, -lossQuantity,
      itemUnitCost, lossCost, transfer.id,
      `فقد/تلف أثناء التحويل ${transferNumber} - الصنف ${productName}`, actor.id,
    ]);
    new BusinessRecordSyncService(txDb).capture(txDb, 'inventory_transaction', lossTransactionId, 'CREATE');

    if (lossPlan) {
      InventoryCostingService.consumeFifo(txDb, lossTransactionId, lossPlan);
    }

    if (lossCost <= 0) return;

    const lossWhRow = txDb.query<{ branch_id: string | null }>(
      `SELECT branch_id FROM warehouses WHERE id = ?`,
      [lossWarehouseId]
    )[0];

    postLedgerEntry(txDb.getDatabase(), {
      date: localDateString(),
      description: `فقد/تلف أثناء التحويل المخزني ${transferNumber} - الصنف ${productName}`,
      referenceType: 'TRANSFER_LOSS',
      referenceId: lossTransactionId,
      branchId: lossWhRow?.branch_id ?? undefined,
      createdBy: actor.id,
      lines: [
        { accountCode: '5201', debit: lossCost, credit: 0 },
        { accountCode: '1104', debit: 0, credit: lossCost },
      ],
    });
  }

  private updateTransferReceiptStatus(
    txDb: DatabaseManager,
    transferId: string,
    totalQuantityM2: number,
    totals: { totalReceived: number; totalLost: number },
    actorId: string
  ): void {
    const isSettled = totals.totalReceived + totals.totalLost >= totalQuantityM2 - 0.009;
    const finalStatus = !isSettled
      ? 'RECEIVED_PARTIAL'
      : totals.totalLost > 0
        ? 'COMPLETED'
        : 'RECEIVED_FULL';

    txDb.run(`
      UPDATE stock_transfers
      SET status = ?, total_received_m2 = ?, total_lost_m2 = ?,
          received_by = ?, received_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status IN ('IN_TRANSIT', 'RECEIVED_PARTIAL')
    `, [finalStatus, totals.totalReceived, totals.totalLost, actorId, transferId]);
    if (InventoryTransferTrackingService.changedRows(txDb) !== 1) {
      throw new Error('تم تحديث حالة التحويل من طلب آخر؛ أعد تحميل الطلب.');
    }
  }
}
