import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { CashierService } from '../finance/CashierService';
import { paymentAccountCode, postLedgerEntry } from '../../../database/repositories/ledger';
import { writeAuditLog } from '../security/auditWriter';
import { localDateString } from '../../../utils/shared/date';
import { loadReservationRules, loadReservationMeta, patchReservationMetaLocal, loadTableRules, toMinutes, withinWindow } from './restaurantFloorRules';
import { major, minor } from '@ceramisys/domain-restaurant';
import { round2 } from '../finance/financials';
import type { RestaurantOrder, RestaurantReservation, RestaurantReservationStatus, RestaurantWaitlistEntry, RestaurantWaitlistStatus } from './types';

/**
 * Reservations, deposit ledger linkage and the waitlist. Extracted from
 * RestaurantService (delegated, API unchanged). Order lookup for deposit
 * receipts comes through an injected provider to avoid circular imports.
 */
export interface RestaurantReservationsDeps {
  getOrder: (orderId: string) => RestaurantOrder | null;
}

export class RestaurantReservationsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  constructor(private deps: RestaurantReservationsDeps) {}

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private audit(userId: string, userName: string, action: string, recordId: string, values: object): void {
    writeAuditLog({ userId, userName, action, module: 'RESTAURANT', recordId, newValues: JSON.stringify(values), source: 'RESTAURANT' });
  }

  public getReservations(date?: string): RestaurantReservation[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('r.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (date) {
      clauses.push('r.reservation_date = ?');
      params.push(date);
    }
    return this.db.query<any>(
      `SELECT r.id, r.branch_id AS branchId, r.customer_name AS customerName, r.phone,
              r.guests_count AS guestsCount, r.reservation_date AS reservationDate,
              r.reservation_time AS reservationTime, r.table_id AS tableId,
              t.table_number AS tableNumber, r.status, r.occasion,
              r.deposit_minor AS depositMinor, r.notes, r.created_at AS createdAt
       FROM restaurant_reservations r
       LEFT JOIN restaurant_tables t ON t.id = r.table_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY r.reservation_date, r.reservation_time, r.created_at`,
      params
    ).map((row: any) => ({
      ...row,
      depositMinor: row.depositMinor,
    }));
  }

  public async saveReservation(input: {
    id?: string; customerName: string; phone?: string; guestsCount?: number;
    reservationDate: string; reservationTime?: string; tableId?: string | null;
    status?: RestaurantReservationStatus; occasion?: string; depositMinor?: number; notes?: string;
    extraTableIds?: string[]; isEvent?: boolean; depositMethod?: 'CASH' | 'CARD' | 'BANK_TRANSFER';
    childrenCount?: number; sourceChannel?: 'WALKIN' | 'PHONE' | 'WEBSITE' | 'APP'; customerId?: string | null;
  }): Promise<RestaurantReservation> {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const name = input.customerName.trim();
    if (!name) throw new Error('اسم الضيف مطلوب.');
    if (!input.reservationDate) throw new Error('تاريخ الحجز مطلوب.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const now = new Date().toISOString();
    let resultId = input.id;
    let oldDeposit = 0;
    const status = input.status ?? 'PENDING';
    if (status !== 'CANCELLED' && status !== 'NO_SHOW') {
      this.assertReservationAllowed(input, branchId);
    }
    {
      const prev = input.id
        ? this.db.query<{ deposit: number }>(`SELECT deposit_minor AS deposit FROM restaurant_reservations WHERE id = ?`, [input.id])[0]
        : undefined;
      const m = input.id ? loadReservationMeta()[input.id] : undefined;
      const legacy = !!prev && prev.deposit > 0 && m?.depositPostedMinor === undefined;
      const held = (m?.depositState ?? 'HELD') === 'HELD';
      const target = Math.round(input.depositMinor ?? 0);
      const changes = held && !legacy && target !== (m?.depositPostedMinor ?? 0) && status !== 'CANCELLED' && status !== 'NO_SHOW';
      this.assertCashShiftIfNeeded(input.depositMethod ?? m?.depositMethod, changes);
    }
    if (input.id) {
      const existing = this.db.query<{ id: string; branchId: string; deposit: number }>(
        `SELECT id, branch_id AS branchId, deposit_minor AS deposit FROM restaurant_reservations WHERE id = ?`, [input.id]
      )[0];
      if (!existing) throw new Error('الحجز غير موجود.');
      oldDeposit = existing.deposit;
      this.branchAccess.requireBranchAccess(existing.branchId, actor);
      this.db.run(
        `UPDATE restaurant_reservations SET customer_name = ?, phone = ?, guests_count = ?,
           reservation_date = ?, reservation_time = ?, table_id = ?, status = ?, occasion = ?,
           deposit_minor = ?, notes = ?, updated_at = ? WHERE id = ?`,
        [name, input.phone?.trim() || null, input.guestsCount ?? 2, input.reservationDate,
          input.reservationTime || null, input.tableId || null, input.status ?? 'PENDING',
          input.occasion?.trim() || null, input.depositMinor ?? 0, input.notes?.trim() || null,
          now, input.id]
      );
    } else {
      const id = `rr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_reservations
          (id, branch_id, customer_name, phone, guests_count, reservation_date, reservation_time,
           table_id, status, occasion, deposit_minor, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, name, input.phone?.trim() || null, input.guestsCount ?? 2,
          input.reservationDate, input.reservationTime || null, input.tableId || null,
          input.status ?? 'PENDING', input.occasion?.trim() || null, input.depositMinor ?? 0,
          input.notes?.trim() || null, actor.id]
      );
      this.audit(actor.id, actor.fullName, 'إضافة حجز مطعم', id, { customerName: name });
      resultId = id;
    }
    if (input.id) this.audit(actor.id, actor.fullName, 'تعديل حجز مطعم', input.id, { customerName: name });
    if (resultId && (input.extraTableIds !== undefined || input.isEvent !== undefined)) {
      patchReservationMetaLocal(resultId, {
        extraTableIds: (input.extraTableIds ?? []).filter((t) => t && t !== input.tableId),
        isEvent: !!input.isEvent,
        ...(!input.id && (input.depositMinor ?? 0) > 0 ? { depositState: 'HELD' as const } : {}),
      });
    } else if (resultId && !input.id && (input.depositMinor ?? 0) > 0) {
      patchReservationMetaLocal(resultId, { depositState: 'HELD' });
    }
    if (resultId && (input.childrenCount !== undefined || input.sourceChannel !== undefined || input.customerId !== undefined)) {
      patchReservationMetaLocal(resultId, {
        childrenCount: Math.max(0, Math.round(input.childrenCount ?? 0)),
        sourceChannel: input.sourceChannel ?? 'WALKIN',
        customerId: input.customerId ?? null,
      });
    }
    if (resultId && input.depositMethod && ['CASH', 'CARD', 'BANK_TRANSFER'].includes(input.depositMethod)
        && (loadReservationMeta()[resultId]?.depositPostedMinor ?? 0) === 0) {
      patchReservationMetaLocal(resultId, { depositMethod: input.depositMethod });
    }
    if (resultId && status !== 'CANCELLED' && status !== 'NO_SHOW') {
      await this.syncDepositReceipt(resultId, branchId, actor.id, oldDeposit, input.depositMinor ?? 0, name);
    }
    return this.getReservations().find((r) => r.id === resultId)!;
  }

  /**
   * Booking rules: table conflicts (primary + extra tables) inside the occupancy window,
   * per-slot cap, table capacity (flexible max), events-only tables and service hours.
   */
  private assertReservationAllowed(input: {
    id?: string; guestsCount?: number; reservationDate: string; reservationTime?: string;
    tableId?: string | null; extraTableIds?: string[]; isEvent?: boolean;
  }, branchId: string): void {
    const rules = loadReservationRules();
    const tableRules = loadTableRules();
    const meta = loadReservationMeta();
    const time = input.reservationTime || '';
    const tableIds = [input.tableId, ...(input.extraTableIds ?? [])].filter((t): t is string => !!t);
    if (tableIds.length && !time) throw new Error('حدد وقت الحجز عند اختيار طاولة.');

    if (tableIds.length) {
      const caps = this.db.query<{ id: string; label: string | null; tableNumber: number; capacity: number; isActive: number; branchId: string | null }>(
        `SELECT id, label, table_number AS tableNumber, capacity, is_active AS isActive, branch_id AS branchId FROM restaurant_tables WHERE id IN (${tableIds.map(() => '?').join(',')})`,
        tableIds
      );
      if (caps.length !== [...new Set(tableIds)].length) throw new Error('بعض الطاولات المختارة غير موجودة.');
      for (const t of caps) {
        if (t.branchId !== branchId) throw new Error('إحدى الطاولات المختارة لا تتبع فرع الحجز.');
      }
      const nameOf = (id: string) => { const t = caps.find((c) => c.id === id); return t ? (t.label ?? `طاولة ${t.tableNumber}`) : id; };
      for (const t of caps) {
        if (!t.isActive) throw new Error(`${nameOf(t.id)} معطّلة.`);
        const r = tableRules[t.id] ?? {};
        if (r.eventsOnly && !input.isEvent) throw new Error(`${nameOf(t.id)} محجوزة للمناسبات فقط.`);
        if (!withinWindow(time, r.serviceFrom, r.serviceTo)) throw new Error(`${nameOf(t.id)} خارج وقت خدمتها (${r.serviceFrom} – ${r.serviceTo}).`);
      }
      const guests = input.guestsCount ?? 2;
      const seats = caps.reduce((sum, t) => sum + Math.max(t.capacity, tableRules[t.id]?.maxCapacity ?? 0), 0);
      if (!input.isEvent && guests > seats) throw new Error(`عدد الضيوف (${guests}) أكبر من سعة الطاولات المختارة (${seats}). أضف طاولة أو علّمه كحجز جماعي/مناسبة.`);
      if (caps.length === 1) {
        const min = tableRules[caps[0].id]?.minCapacity;
        if (min && guests < min && !input.isEvent) throw new Error(`${nameOf(caps[0].id)} تتطلب ${min} أفراد على الأقل.`);
      }

      const start = toMinutes(time);
      const others = this.db.query<{ id: string; tableId: string | null; time: string | null; customerName: string }>(
        `SELECT id, table_id AS tableId, reservation_time AS time, customer_name AS customerName FROM restaurant_reservations
         WHERE branch_id = ? AND reservation_date = ? AND status IN ('PENDING','CONFIRMED','SEATED')`,
        [branchId, input.reservationDate]
      );
      for (const o of others) {
        if (o.id === input.id || !o.time) continue;
        const oTables = [o.tableId, ...(meta[o.id]?.extraTableIds ?? [])].filter((t): t is string => !!t);
        const clash = tableIds.find((t) => oTables.includes(t));
        if (!clash) continue;
        if (Math.abs(toMinutes(o.time) - start) < rules.durationMinutes) {
          throw new Error(`${nameOf(clash)} محجوزة بالفعل للضيف ${o.customerName} الساعة ${o.time} (مدة الحجز ${rules.durationMinutes} د).`);
        }
      }
    }

    if (rules.maxPerSlot > 0 && time) {
      const slot = Math.floor(toMinutes(time) / rules.slotMinutes);
      const same = this.db.query<{ id: string; time: string | null }>(
        `SELECT id, reservation_time AS time FROM restaurant_reservations
         WHERE branch_id = ? AND reservation_date = ? AND status IN ('PENDING','CONFIRMED','SEATED')`,
        [branchId, input.reservationDate]
      ).filter((o) => o.id !== input.id && o.time && Math.floor(toMinutes(o.time) / rules.slotMinutes) === slot);
      if (same.length >= rules.maxPerSlot) throw new Error(`اكتمل الحد الأقصى للحجوزات في هذه الفترة (${rules.maxPerSlot}).`);
    }
  }

  /** Ledger posting for reservation deposits: receipt (DR cash / CR 2109), forfeiture (DR 2109 / CR 4195), refund. */
  private async postDepositEntry(
    reservationId: string, branchId: string, userId: string, kind: 'RECEIVE' | 'FORFEIT' | 'REFUND' | 'REFUND_FORFEITED',
    amountMinor: number, description: string, refSuffix: string
  ): Promise<void> {
    if (amountMinor <= 0) return;
    const amount = amountMinor / 100;
    const method = loadReservationMeta()[reservationId]?.depositMethod ?? 'CASH';
    const asset = paymentAccountCode(method);
    // Cash deposits/refunds go through the drawer of the actor's open shift (counted in expected cash).
    if (method === 'CASH' && kind !== 'FORFEIT') {
      await new CashierService().recordReservationDepositMovement(kind === 'RECEIVE' ? 'IN' : 'OUT', amount, description);
    }
    const lines = kind === 'RECEIVE'
      ? [{ accountCode: asset, debit: amount, credit: 0 }, { accountCode: '2109', debit: 0, credit: amount }]
      : kind === 'FORFEIT'
        ? [{ accountCode: '2109', debit: amount, credit: 0 }, { accountCode: '4195', debit: 0, credit: amount }]
        : kind === 'REFUND'
          ? [{ accountCode: '2109', debit: amount, credit: 0 }, { accountCode: asset, debit: 0, credit: amount }]
          : [{ accountCode: '4195', debit: amount, credit: 0 }, { accountCode: asset, debit: 0, credit: amount }];
    await this.db.executeDurableTransaction(async (db) => {
      postLedgerEntry(db.getDatabase(), {
        date: localDateString(), description, referenceType: 'RESERVATION_DEPOSIT',
        referenceId: `${reservationId}:${refSuffix}`, createdBy: userId, branchId, lines,
      });
    });
  }

  /** Cash deposits need an open shift: fail before anything is written. */
  private assertCashShiftIfNeeded(method: string | undefined, willMoveCash: boolean): void {
    if (willMoveCash && (method ?? 'CASH') === 'CASH') new CashierService().requireOwnOpenShift();
  }

  /** Keeps the deposit liability in step with the reservation's deposit amount while it is still held. */
  private async syncDepositReceipt(id: string, branchId: string, userId: string, oldMinor: number, newMinor: number, name: string): Promise<void> {
    const meta = loadReservationMeta()[id];
    const state = meta?.depositState ?? 'HELD';
    if (state !== 'HELD') return;
    const posted = meta?.depositPostedMinor;
    if (posted === undefined && oldMinor > 0) return; // legacy deposit collected before ledger tracking
    const target = Math.max(0, Math.round(newMinor));
    const current = posted ?? 0;
    if (target === current) return;
    const delta = target - current;
    const stamp = Date.now().toString(36);
    if (delta > 0) await this.postDepositEntry(id, branchId, userId, 'RECEIVE', delta, `استلام عربون حجز — ${name}`, `rcv:${stamp}`);
    else await this.postDepositEntry(id, branchId, userId, 'REFUND', -delta, `تخفيض عربون حجز — ${name}`, `adj:${stamp}`);
    patchReservationMetaLocal(id, { depositPostedMinor: target });
  }

  public async updateReservationStatus(id: string, status: RestaurantReservationStatus, opts?: { reason?: string }): Promise<void> {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const row = this.db.query<{ id: string; branchId: string; date: string; time: string | null; deposit: number; status: string }>(
      `SELECT id, branch_id AS branchId, reservation_date AS date, reservation_time AS time, deposit_minor AS deposit, status
       FROM restaurant_reservations WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الحجز غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_reservations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, id]
    );
    const values: Record<string, unknown> = { from: row.status, to: status, reason: opts?.reason ?? null };
    // Deposit policy: late cancellation / no-show forfeits it, an early cancellation leaves it refundable.
    if ((status === 'CANCELLED' || status === 'NO_SHOW') && row.deposit > 0 && (loadReservationMeta()[id]?.depositState ?? 'HELD') === 'HELD') {
      const rules = loadReservationRules();
      const at = row.time ? new Date(`${row.date}T${row.time}`).getTime() : NaN;
      const late = Number.isFinite(at) && at - Date.now() < rules.lateCancelHours * 3600000;
      const forfeit = status === 'NO_SHOW' ? rules.forfeitDepositOnNoShow : late;
      patchReservationMetaLocal(id, { depositState: forfeit ? 'FORFEITED' : 'HELD', cancelReason: opts?.reason });
      const posted = loadReservationMeta()[id]?.depositPostedMinor ?? 0;
      if (forfeit && posted > 0) {
        await this.postDepositEntry(id, row.branchId, actor.id, 'FORFEIT', posted, 'مصادرة عربون حجز', 'forfeit');
      }
      values.deposit = forfeit ? 'FORFEITED' : 'REFUNDABLE';
    } else if (opts?.reason) {
      patchReservationMetaLocal(id, { cancelReason: opts.reason });
    }
    this.audit(actor.id, actor.fullName, `حجز مطعم: ${status}`, id, values);
  }

  /** Marks a deposit as refunded (audited) and reverses its liability / forfeited revenue when it was posted to the ledger. */
  public async refundReservationDeposit(id: string, reason?: string): Promise<void> {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const row = this.db.query<{ id: string; branchId: string; deposit: number }>(
      `SELECT id, branch_id AS branchId, deposit_minor AS deposit FROM restaurant_reservations WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الحجز غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    if (row.deposit <= 0) throw new Error('لا يوجد عربون على هذا الحجز.');
    const state = loadReservationMeta()[id]?.depositState ?? 'HELD';
    if (state === 'REFUNDED') throw new Error('العربون مُسترد بالفعل.');
    const posted = loadReservationMeta()[id]?.depositPostedMinor ?? 0;
    this.assertCashShiftIfNeeded(loadReservationMeta()[id]?.depositMethod, posted > 0);
    if (posted > 0) {
      await this.postDepositEntry(id, row.branchId, actor.id, state === 'FORFEITED' ? 'REFUND_FORFEITED' : 'REFUND', posted, 'استرداد عربون حجز', 'refund');
    }
    patchReservationMetaLocal(id, { depositState: 'REFUNDED', depositNote: reason?.trim() || undefined });
    this.audit(actor.id, actor.fullName, 'استرداد عربون حجز', id, { amountMinor: row.deposit, reason: reason ?? null, wasForfeited: state === 'FORFEITED', ledgerPosted: posted > 0 });
  }

  /** Records why an order is late (shown in the order timeline). */
  public logOrderDelayReason(orderId: string, reason: string): void {
    const actor = this.requirePermission('restaurant.orders.update');
    const order = this.deps.getOrder(orderId);
    if (!order) throw new Error('طلب المطعم غير موجود.');
    const text = reason.trim();
    if (!text) throw new Error('سبب التأخير مطلوب.');
    this.audit(actor.id, actor.fullName, 'سبب تأخير', orderId, { orderNumber: order.orderNumber, reason: text });
  }

  // ── Waitlist ────────────────────────────────────────────────────────────

  public getWaitlist(): RestaurantWaitlistEntry[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    return this.db.query<RestaurantWaitlistEntry>(
      `SELECT w.id, w.branch_id AS branchId, w.customer_name AS customerName, w.phone,
              w.guests_count AS guestsCount, w.notes, w.status, w.created_at AS createdAt
       FROM restaurant_waitlist w
       WHERE ${scope.clause} AND w.status IN ('WAITING','NOTIFIED')
       ORDER BY w.created_at`,
      scope.params
    );
  }

  public addToWaitlist(input: { customerName: string; phone?: string; guestsCount?: number; notes?: string }): RestaurantWaitlistEntry {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const name = input.customerName.trim();
    if (!name) throw new Error('اسم الضيف مطلوب.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const id = `rw_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_waitlist (id, branch_id, customer_name, phone, guests_count, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, branchId, name, input.phone?.trim() || null, input.guestsCount ?? 2, input.notes?.trim() || null]
    );
    return this.getWaitlist().find((w) => w.id === id)!;
  }

  public updateWaitlistStatus(id: string, status: RestaurantWaitlistStatus): void {
    const actor = this.requirePermission('restaurant.reservations.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_waitlist WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الانتظار غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_waitlist SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, id]
    );
  }

  // ── Dashboard KPIs ──────────────────────────────────────────────────────

}
