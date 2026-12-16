import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { InventoryTransferTrackingService } from './InventoryTransferTrackingService';
import { InventoryServicePart07 } from './InventoryServicePart07';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';

export class InventoryServicePart08 extends InventoryServicePart07 {
public getTransferItems(transferId: string): any[] {
    const actor = AuthService.requireAuth();
  PermissionService.requireAny(actor, [
    'inventory.transfer',
    'inventory.transfer.workflow.approve',
    'inventory.transfer.execute',
    'inventory.transfer.receive',
  ]);
    this.requireTransferWarehouseAuthorization(transferId, actor);
    return this.db.query<any>(`
      SELECT 
        sti.id, sti.transfer_id as transferId, sti.product_id as productId,
        sti.product_name as productName, p.sku, p.grade, p.size,
        p.product_type as productType, p.base_unit as baseUnit, p.custom_unit as customUnit,
        sti.quantity_m2 as quantityM2, sti.boxes_count as boxesCount,
        sti.shipped_m2 as shippedM2, sti.received_m2 as receivedM2,
        sti.lost_m2 as lostM2, sti.damaged_m2 as damagedM2,
        sti.unit_cost / 100.0 as unitCost, sti.total_cost / 100.0 as totalCost,
        sti.item_notes as itemNotes
      FROM stock_transfer_items sti
      JOIN products p ON sti.product_id = p.id
      WHERE sti.transfer_id = ?
    `, [transferId]);
  }

  public getTransferBatchAllocations(transferId: string): any[] {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, [
      'inventory.transfer',
      'inventory.transfer.workflow.approve',
      'inventory.transfer.execute',
      'inventory.transfer.receive',
    ]);
    this.requireTransferWarehouseAuthorization(transferId, actor);
    return this.db.query<any>(`
      SELECT a.id, a.transfer_item_id AS transferItemId,
        a.source_batch_id AS sourceBatchId, a.transit_batch_id AS transitBatchId,
        a.destination_batch_id AS destinationBatchId, a.batch_number AS batchNumber,
        a.tone_shade AS toneShade, a.caliber, a.grade, a.quantity_m2 AS quantityM2,
        a.received_m2 AS receivedM2, a.lost_m2 AS lostM2, a.reverted_m2 AS revertedM2,
        a.unit_cost / 100.0 AS unitCost, sti.product_id AS productId, sti.product_name AS productName
      FROM stock_transfer_batch_allocations a
      JOIN stock_transfer_items sti ON sti.id = a.transfer_item_id
      WHERE sti.transfer_id = ?
      ORDER BY a.created_at, a.id
    `, [transferId]);
  }

  public getTransferReceipts(transferId: string): any[] {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, [
      'inventory.transfer',
      'inventory.transfer.workflow.approve',
      'inventory.transfer.execute',
      'inventory.transfer.receive',
    ]);
    this.requireTransferWarehouseAuthorization(transferId, actor);
    return this.db.query<any>(`
      SELECT r.receipt_number AS receiptNumber, r.received_at AS receivedAt,
        r.total_received_m2 AS totalReceivedM2, r.total_lost_m2 AS totalLostM2,
        r.notes, u.full_name AS receivedByName
      FROM stock_transfer_receipts r
      LEFT JOIN users u ON u.id = r.received_by
      WHERE r.transfer_id = ?
      ORDER BY r.received_at, r.id
    `, [transferId]);
  }

protected requireTransferWarehouseAuthorization(
    transferId: string,
    actor: ReturnType<typeof AuthService.requireAuth>,
    side: 'either' | 'source' | 'destination' = 'either'
  ): void {
    const transfer = this.db.query<{ fromWarehouseId: string; toWarehouseId: string; intercompanyRequestId: string | null }>(
      `SELECT from_warehouse_id AS fromWarehouseId, to_warehouse_id AS toWarehouseId,
              intercompany_request_id AS intercompanyRequestId
       FROM stock_transfers WHERE id = ?`,
      [transferId]
    )[0];
    if (!transfer) throw new Error('طلب التحويل غير موجود.');
    if (transfer.intercompanyRequestId) {
      // تحويل بين شركتين: كل جهة تُخوَّل على مخزنها فقط — الإرسال يتطلب مخزن
      // المصدر والاستلام مخزن الوجهة، والعرض/الاعتماد يكفي أي منهما.
      const warehouses =
        side === 'source' ? [transfer.fromWarehouseId]
        : side === 'destination' ? [transfer.toWarehouseId]
        : [transfer.fromWarehouseId, transfer.toWarehouseId];
      if (!warehouses.some((warehouseId) => this.isWarehouseAuthorized(warehouseId, actor))) {
        throw new Error('ليس لديك صلاحية الوصول إلى مخازن هذا التحويل.');
      }
      return;
    }
    this.branchAccess.requireWarehouseAuthorization(transfer.fromWarehouseId, actor);
    this.branchAccess.requireWarehouseAuthorization(transfer.toWarehouseId, actor);
  }

  private isWarehouseAuthorized(warehouseId: string, actor: ReturnType<typeof AuthService.requireAuth>): boolean {
    const warehouse = this.db.query<{ branchId: string | null }>(
      'SELECT branch_id AS branchId FROM warehouses WHERE id = ? AND is_active = 1',
      [warehouseId]
    )[0];
    if (!warehouse) return false;
    const branchIds = warehouse.branchId
      ? [warehouse.branchId]
      : this.db.query<{ branchId: string }>(
        `SELECT branch_id AS branchId FROM branch_warehouses
         WHERE warehouse_id = ? ORDER BY is_primary DESC, branch_id ASC`,
        [warehouseId]
      ).map((row) => row.branchId);
    if (!branchIds.length) return false;
    const accessible = this.branchAccess.getAccessibleBranchIds(actor);
    return accessible === null || branchIds.some((branchId) => accessible.includes(branchId));
  }

public async createTransferRequest(input: {
    fromWarehouseId: string;
    toWarehouseId: string;
    items: Array<{ productId: string; quantityM2: number; notes?: string }>;
    notes?: string;
    /** تاريخ التحويل (YYYY-MM-DD)، الافتراضي اليوم. */
    date?: string;
    /** حفظ كمسودة بدون إرسال للاعتماد. */
    asDraft?: boolean;
  }, options: { approvalId?: string } = {}): Promise<string> {
    this.assertInventoryModuleEnabled();
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'inventory.transfer', undefined, {
      warehouseIds: [input.fromWarehouseId, input.toWarehouseId],
    });

    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new Error('لا يمكن التحويل لنفس المخزن.');
    }
    this.branchAccess.requireWarehouseAuthorization(input.fromWarehouseId, actor);
    this.branchAccess.requireWarehouseAuthorization(input.toWarehouseId, actor);
    InventoryTransferTrackingService.assertSameCompany(this.db, input.fromWarehouseId, input.toWarehouseId);
    const destination = this.db.query<{ type: string }>(
      `SELECT warehouse_type AS type FROM warehouses WHERE id = ?`,
      [input.toWarehouseId]
    )[0];
    if (destination?.type === 'TRANSIT_WAREHOUSE') {
      throw new Error('لا يمكن إنشاء تحويل إلى مخزن البضاعة أثناء النقل مباشرة. اختر مخزن الوجهة الفعلي.');
    }
    if (!input.items || input.items.length === 0) {
      throw new Error('يجب إضافة صنف واحد على الأقل للتحويل.');
    }

    // ── Approval gate: نقل المخزون قد يتطلب موافقة حسب سياسة العملية ──
    const gate = new OperationApprovalGate(this.db);
    const itemsKey = input.items
      .map(item => `${item.productId}:${Number(item.quantityM2) || 0}`)
      .sort()
      .join('|');
    const transferMatchDetails = {
      fromWarehouseId: input.fromWarehouseId,
      toWarehouseId: input.toWarehouseId,
      totalQuantity: Math.round(input.items.reduce((sum, item) => sum + (Number(item.quantityM2) || 0), 0) * 1000) / 1000,
      itemsKey,
    };
    if (input.date && !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      throw new Error('تاريخ التحويل غير صالح.');
    }
    const { policy: transferPolicy, required: transferApprovalRequired0 } = gate.evaluate('inventory.transfer.create');
    // المسودة لا تمر ببوابة الموافقة؛ تُطبّق عند إرسالها.
    const transferApprovalRequired = transferApprovalRequired0 && !input.asDraft;
    let transferApprovalId: string | null = null;
    if (transferApprovalRequired) {
      transferApprovalId = options.approvalId
        ?? gate.findApproved('inventory.transfer.create', 'OTHER', transferMatchDetails);
      if (options.approvalId) {
        gate.assertApproved(options.approvalId, 'inventory.transfer.create', transferMatchDetails);
      }
      if (!transferApprovalId) {
        const approvalId = gate.requestApproval({
          operationCode: 'inventory.transfer.create',
          requestType: 'OTHER',
          title: 'نقل مخزون بين المستودعات',
          description: `${transferMatchDetails.totalQuantity} وحدة من ${input.fromWarehouseId} إلى ${input.toWarehouseId}`,
          branchId: null,
          details: {
            ...transferMatchDetails,
            itemsCount: input.items.length,
            dedupeKey: `transfer:${input.fromWarehouseId}:${input.toWarehouseId}:${itemsKey}`,
            policy: transferPolicy,
          },
        });
        gate.throwRequested(approvalId);
      }
    }

    return await this.db.executeDurableTransaction(async (txDb) => {
      let totalQty = 0;
      let totalCost = 0;
      const transferId = `trf_${uuidv4().substring(0, 8)}`;
      const transferNum = txDb.nextNumber('TRF');

      const preparedItems: Array<{
        id: string;
        productId: string;
        productName: string;
        quantityM2: number;
        boxesCount: number;
        unitCost: number;
        itemCost: number;
        notes: string | null;
      }> = [];

      for (const item of input.items) {
        if (item.quantityM2 <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');
        const stock = this.getProductStock(item.productId, input.fromWarehouseId);
        if (!stock || stock.availableM2 < item.quantityM2) {
          const unitLabel = this.getUnitLabel(item.productId);
          throw new Error(`الرصيد المتاح للصنف ${item.productId} (${stock?.availableM2 || 0} ${unitLabel}) لا يكفي لتحويل ${item.quantityM2} ${unitLabel}`);
        }

        const prod = txDb.query<any>(`SELECT name, cost_price / 100.0 AS costPrice, meters_per_box AS metersPerBox, product_type AS productType, base_unit AS baseUnit FROM products WHERE id = ?`, [item.productId])[0];
        const unitCost = Number(prod?.costPrice || 0);
        const itemCost = Number((item.quantityM2 * unitCost).toFixed(2));
        const boxes = prod?.productType === 'GENERAL'
          ? prod.baseUnit === 'BOX' ? item.quantityM2 : 0
          : Number((item.quantityM2 / (prod?.metersPerBox ?? 1.44)).toFixed(2));

        totalQty += item.quantityM2;
        totalCost += itemCost;

        preparedItems.push({
          id: `trfi_${uuidv4().substring(0, 8)}`,
          productId: item.productId,
          productName: prod?.name || 'صنف',
          quantityM2: item.quantityM2,
          boxesCount: boxes,
          unitCost,
          itemCost,
          notes: item.notes || null,
        });
      }

      // 1. Insert parent stock_transfers master record
      txDb.run(`
        INSERT INTO stock_transfers (
          id, transfer_number, date, from_warehouse_id, to_warehouse_id,
          status, total_quantity_m2, total_cost, total_shipped_m2, total_received_m2,
          total_lost_m2, notes, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ROUND(?*100), 0, 0, 0, ?, ?, CURRENT_TIMESTAMP)
      `, [
        transferId, transferNum, input.date || localDateString(), input.fromWarehouseId, input.toWarehouseId,
        input.asDraft ? 'DRAFT' : 'REQUESTED', totalQty, totalCost, input.notes?.trim() || null, actor.id
      ]);

      // 2. Insert child stock_transfer_items records
      for (const pi of preparedItems) {
        txDb.run(`
          INSERT INTO stock_transfer_items (
            id, transfer_id, product_id, product_name, quantity_m2,
            boxes_count, shipped_m2, received_m2, lost_m2, damaged_m2,
            unit_cost, total_cost, item_notes
          ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ROUND(?*100), ROUND(?*100), ?)
        `, [
          pi.id, transferId, pi.productId, pi.productName,
          pi.quantityM2, pi.boxesCount, pi.unitCost, pi.itemCost, pi.notes
        ]);
      }

      new BusinessRecordSyncService(txDb).capture(txDb, 'stock_transfer', transferId, 'CREATE');

      if (transferApprovalId) {
        gate.consume(transferApprovalId, 'STOCK_TRANSFER', transferId, txDb);
      }

      return transferId;
    });
  }

public async submitTransferDraft(transferId: string): Promise<void> {
  this.assertInventoryModuleEnabled();
  const actor = AuthService.requireAuth();
  PermissionService.require(actor, 'inventory.transfer');
  const t = this.db.query<any>(
    `SELECT status, created_by AS createdBy, from_warehouse_id AS fromId, to_warehouse_id AS toId FROM stock_transfers WHERE id = ?`,
    [transferId]
  )[0];
  if (!t) throw new Error('التحويل غير موجود.');
  this.requireTransferWarehouseAuthorization(transferId, actor);
  if (t.status !== 'DRAFT') throw new Error('الإرسال متاح للمسودات فقط.');

  const items = this.db.query<any>(
    `SELECT product_id AS productId, quantity_m2 AS q FROM stock_transfer_items WHERE transfer_id = ?`, [transferId]);
  if (!items.length) throw new Error('المسودة لا تحتوي على أصناف.');
  for (const it of items) {
    const stock = this.getProductStock(it.productId, t.fromId);
    if (!stock || stock.availableM2 < it.q) throw new Error(`الرصيد المتاح لا يكفي لتحويل الصنف ${it.productId}.`);
  }
  const gate = new OperationApprovalGate(this.db);
  const { policy, required } = gate.evaluate('inventory.transfer.create');
  let approvalId: string | null = null;
  if (required) {
    const itemsKey = items.map((i: any) => `${i.productId}:${Number(i.q) || 0}`).sort().join('|');
    const details = {
      fromWarehouseId: t.fromId,
      toWarehouseId: t.toId,
      totalQuantity: Math.round(items.reduce((a: number, i: any) => a + (Number(i.q) || 0), 0) * 1000) / 1000,
      itemsKey,
    };
    approvalId = gate.findApproved('inventory.transfer.create', 'OTHER', details);
    if (!approvalId) {
      const id = gate.requestApproval({
        operationCode: 'inventory.transfer.create',
        requestType: 'OTHER',
        title: 'نقل مخزون بين المستودعات',
        description: `${details.totalQuantity} وحدة من ${t.fromId} إلى ${t.toId}`,
        branchId: null,
        details: { ...details, itemsCount: items.length, dedupeKey: `transfer:${t.fromId}:${t.toId}:${itemsKey}`, policy },
      });
      gate.throwRequested(id);
    }
  }
  await this.db.executeDurableTransaction(async (txDb) => {
    txDb.run(`UPDATE stock_transfers SET status = 'REQUESTED' WHERE id = ? AND status = 'DRAFT'`, [transferId]);
    if (InventoryTransferTrackingService.changedRows(txDb) !== 1) throw new Error('تم تحديث حالة التحويل؛ أعد تحميله.');
    new BusinessRecordSyncService(txDb).capture(txDb, 'stock_transfer', transferId, 'UPDATE');
    if (approvalId) gate.consume(approvalId, 'STOCK_TRANSFER', transferId, txDb);
  });
}

public async approveTransfer(transferId: string): Promise<void> {
    this.assertInventoryModuleEnabled();
    const actor = AuthService.requireAuth();
  PermissionService.require(actor, 'inventory.transfer.workflow.approve');

  const transfer = this.db.query<{ status: string; createdBy: string }>(
    `SELECT status, created_by AS createdBy FROM stock_transfers WHERE id = ?`,
    [transferId]
  )[0];
  if (!transfer) throw new Error('طلب التحويل غير موجود.');
  this.requireTransferWarehouseAuthorization(transferId, actor);
  if (transfer.status !== 'REQUESTED') throw new Error('لا يمكن اعتماد تحويل ليس في حالة الطلب.');
  if (transfer.createdBy === actor.id) throw new Error('لا يمكن لمنشئ طلب التحويل اعتماده.');

  await this.db.executeDurableTransaction(async (txDb) => {
    const current = txDb.query<{ status: string; createdBy: string }>(
      `SELECT status, created_by AS createdBy FROM stock_transfers WHERE id = ?`,
      [transferId]
    )[0];
    if (!current || current.status !== 'REQUESTED') throw new Error('تم تحديث حالة التحويل؛ أعد تحميله.');
    if (current.createdBy === actor.id) throw new Error('لا يمكن لمنشئ طلب التحويل اعتماده.');
    txDb.run(`
      UPDATE stock_transfers
      SET status = 'APPROVED', approved_by = ?, approved_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'REQUESTED'
    `, [actor.id, transferId]);
    if (InventoryTransferTrackingService.changedRows(txDb) !== 1) throw new Error('تم تحديث حالة التحويل؛ أعد تحميله.');
    new BusinessRecordSyncService(txDb).capture(txDb, 'stock_transfer', transferId, 'UPDATE');
  });
}

public async prepareTransfer(transferId: string): Promise<void> {
  this.assertInventoryModuleEnabled();
  const actor = AuthService.requireAuth();
  PermissionService.require(actor, 'inventory.transfer.execute');

    const transfer = this.db.query<any>(`SELECT * FROM stock_transfers WHERE id = ?`, [transferId])[0];
    if (!transfer) throw new Error('طلب التحويل غير موجود.');
    this.requireTransferWarehouseAuthorization(transferId, actor);
    if (transfer.status !== 'APPROVED') throw new Error('يجب اعتماد التحويل أولاً قبل بدء التجهيز.');

    await this.db.executeDurableTransaction(async (txDb) => {
      txDb.run(`UPDATE stock_transfers SET status = 'PREPARING' WHERE id = ? AND status = 'APPROVED'`, [transferId]);
      if (InventoryTransferTrackingService.changedRows(txDb) !== 1) throw new Error('تم تحديث حالة التحويل؛ أعد تحميله.');
      new BusinessRecordSyncService(txDb).capture(txDb, 'stock_transfer', transferId, 'UPDATE');
    });
  }
}
