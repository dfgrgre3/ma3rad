import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { postLedgerEntry, paymentAccountCode } from '../../../database/repositories/ledger';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { writeAuditLog } from '../security/auditWriter';

const audit = (actor: { id: string; fullName: string }, action: string, recordId: string, values: object) =>
  writeAuditLog({ userId: actor.id, userName: actor.fullName, action, module: 'RESTAURANT', recordId, newValues: JSON.stringify(values), source: 'RESTAURANT' });

/** حساب التزامات بطاقات الهدايا (يُنشأ بالترحيل 374). */
export const GIFT_CARD_LIABILITY_ACCOUNT = '2108';
/** الاستبدال على فاتورة المطعم يُسجَّل كسطر دفع WALLET مرجعه GC:<code>. */
export const GIFT_CARD_REFERENCE_PREFIX = 'GC:';

const minor = (v: number) => Math.round(v * 100);
const major = (v: number | null | undefined) => Number(v || 0) / 100;

export type GiftCardStatus = 'ACTIVE' | 'REDEEMED' | 'CANCELLED';
export interface GiftCard {
  id: string; code: string; branchId: string; initialAmount: number; balance: number; status: GiftCardStatus;
  expiresAt: string | null; recipientName: string | null; purchaserName: string | null;
  issueMethod: 'CASH' | 'CARD'; notes: string | null; createdAt: string; expired: boolean;
  frozen: boolean; frozenReason: string | null; frozenAt: string | null;
  cardKind: 'PHYSICAL' | 'ELECTRONIC';
  recipientEmail: string | null; recipientPhone: string | null;
}
export interface GiftCardTxn {
  id: string; cardId: string; type: 'ISSUE' | 'RELOAD' | 'REDEEM' | 'CANCEL' | 'FREEZE' | 'UNFREEZE' | 'TRANSFER'; amount: number; balanceAfter: number;
  orderId: string | null; invoiceId: string | null; notes: string | null; createdAt: string;
}
export interface IssueGiftCardInput {
  amount: number; method: 'CASH' | 'CARD'; expiresAt?: string | null;
  recipientName?: string; purchaserName?: string; notes?: string; branchId?: string;
  cardKind?: 'PHYSICAL' | 'ELECTRONIC'; recipientEmail?: string; recipientPhone?: string;
}

const CARD_SELECT = `SELECT id, code, branch_id AS branchId, initial_minor AS initialMinor, balance_minor AS balanceMinor, status,
  expires_at AS expiresAt, recipient_name AS recipientName, purchaser_name AS purchaserName, issue_method AS issueMethod,
  notes, created_at AS createdAt, COALESCE(is_frozen, 0) AS isFrozen, frozen_reason AS frozenReason, frozen_at AS frozenAt,
  COALESCE(card_kind, 'PHYSICAL') AS cardKind, recipient_email AS recipientEmail, recipient_phone AS recipientPhone FROM restaurant_gift_cards`;

/**
 * بطاقات هدايا المطعم: البيع = التزام (مدين نقد/بنك، دائن 2108)،
 * والاستبدال = تسوية الالتزام مقابل سطر دفع WALLET على الفاتورة.
 */
export class RestaurantGiftCardService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private mapCard(r: any): GiftCard {
    return {
      id: r.id, code: r.code, branchId: r.branchId, initialAmount: major(r.initialMinor), balance: major(r.balanceMinor),
      status: r.status, expiresAt: r.expiresAt ?? null, recipientName: r.recipientName ?? null, purchaserName: r.purchaserName ?? null,
      issueMethod: r.issueMethod, notes: r.notes ?? null, createdAt: r.createdAt,
      expired: !!r.expiresAt && r.expiresAt < localDateString(),
      frozen: Number(r.isFrozen) === 1, frozenReason: r.frozenReason ?? null, frozenAt: r.frozenAt ?? null,
      cardKind: r.cardKind === 'ELECTRONIC' ? 'ELECTRONIC' : 'PHYSICAL',
      recipientEmail: r.recipientEmail ?? null, recipientPhone: r.recipientPhone ?? null,
    };
  }

  private requireManage() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.coupons.manage');
    return actor;
  }

  private normalizeCode(code: string): string {
    return String(code ?? '').trim().toUpperCase().replace(/\s+/g, '');
  }

  private newCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 10; attempt++) {
      const bytes = uuidv4().replace(/-/g, '');
      let part = '';
      for (let i = 0; i < 8; i++) part += alphabet[parseInt(bytes.slice(i * 2, i * 2 + 2), 16) % alphabet.length];
      const code = `GC-${part.slice(0, 4)}-${part.slice(4)}`;
      if (!this.db.query(`SELECT 1 FROM restaurant_gift_cards WHERE code = ?`, [code])[0]) return code;
    }
    throw new Error('تعذر توليد كود بطاقة فريد.');
  }

  private async openShift(actorId: string): Promise<{ id: string; registerId: string }> {
    const shift = (await this.db.queryAsync<{ id: string; registerId: string }>(
      `SELECT id, register_id AS registerId FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [actorId]
    ))[0];
    if (!shift) throw new Error('افتح وردية كاشير أولاً — البيع/الاسترداد النقدي يُسجَّل على الوردية.');
    return shift;
  }

  public async issue(input: IssueGiftCardInput): Promise<GiftCard> {
    const actor = this.requireManage();
    const amount = Math.round(Number(input.amount) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('قيمة البطاقة يجب أن تكون أكبر من صفر.');
    if (amount > 1_000_000) throw new Error('قيمة البطاقة تتجاوز الحد المسموح.');
    if (input.method !== 'CASH' && input.method !== 'CARD') throw new Error('طريقة دفع البطاقة غير مدعومة (نقدي أو بطاقة).');
    const expiresAt = input.expiresAt?.trim() || null;
    if (expiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) || expiresAt <= localDateString())) {
      throw new Error('تاريخ الانتهاء يجب أن يكون في المستقبل.');
    }
    const branchId = input.branchId || this.branchAccess.getCurrentBranchId(actor);
    this.branchAccess.requireBranchAccess(branchId, actor);
    const shift = input.method === 'CASH' ? await this.openShift(actor.id) : null;
    const id = `gc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = this.newCode();
    const date = localDateString();

    await this.db.executeDurableTransaction(async (tx) => {
      tx.run(
        `INSERT INTO restaurant_gift_cards (id, code, branch_id, initial_minor, balance_minor, status, expires_at,
           recipient_name, purchaser_name, issue_method, notes, issued_by, card_kind, recipient_email, recipient_phone)
         VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, code, branchId, minor(amount), minor(amount), expiresAt, input.recipientName?.trim() || null,
          input.purchaserName?.trim() || null, input.method, input.notes?.trim() || null, actor.id,
          input.cardKind === 'ELECTRONIC' ? 'ELECTRONIC' : 'PHYSICAL', input.recipientEmail?.trim() || null, input.recipientPhone?.trim() || null]
      );
      tx.run(
        `INSERT INTO restaurant_gift_card_txns (id, card_id, type, amount_minor, balance_after_minor, notes, created_by)
         VALUES (?, ?, 'ISSUE', ?, ?, ?, ?)`,
        [`gct_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, minor(amount), minor(amount), `بيع بطاقة ${code}`, actor.id]
      );
      postLedgerEntry(tx.getDatabase(), {
        date, description: `بيع بطاقة هدية ${code}`, referenceType: 'GIFT_CARD_ISSUE', referenceId: id, createdBy: actor.id, branchId,
        lines: [
          { accountCode: paymentAccountCode(input.method), debit: amount, credit: 0 },
          { accountCode: GIFT_CARD_LIABILITY_ACCOUNT, debit: 0, credit: amount },
        ],
      });
      if (shift) {
        tx.run('UPDATE cash_registers SET current_balance = current_balance + ? WHERE id = ?', [minor(amount), shift.registerId]);
        tx.run('UPDATE cash_shifts SET total_customer_payments = total_customer_payments + ? WHERE id = ?', [minor(amount), shift.id]);
      }
    });
    audit(actor, 'بيع بطاقة هدية مطعم', id, { code, amount, method: input.method });
    return this.getByCode(code)!;
  }

  public getByCode(code: string): GiftCard | null {
    const row = this.db.query<any>(`${CARD_SELECT} WHERE code = ?`, [this.normalizeCode(code)])[0];
    return row ? this.mapCard(row) : null;
  }

  /** Async twin of getByCode for pre-transaction reads inside async mutations. */
  private async getByCodeAsync(code: string): Promise<GiftCard | null> {
    const rows = await this.db.queryAsync<any>(`${CARD_SELECT} WHERE code = ?`, [this.normalizeCode(code)]);
    return rows[0] ? this.mapCard(rows[0]) : null;
  }

  /** بحث برصيد بطاقة (الكاشير أو مدير البطاقات). */
  public lookup(code: string): GiftCard {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.orders.create', 'restaurant.orders.update', 'restaurant.coupons.manage']);
    const card = this.getByCode(code);
    if (!card) throw new Error('بطاقة الهدية غير موجودة.');
    return card;
  }

  /** يتحقق قبل إصدار الفاتورة أن البطاقة صالحة وتكفي المبلغ. */
  public async assertRedeemable(code: string, amount: number): Promise<GiftCard> {
    const card = await this.getByCodeAsync(code);
    if (!card) throw new Error('بطاقة الهدية غير موجودة.');
    if (card.status !== 'ACTIVE') throw new Error(`بطاقة الهدية غير فعالة (${card.status === 'REDEEMED' ? 'مستنفدة' : 'ملغاة'}).`);
    if (card.frozen) throw new Error(`بطاقة الهدية مجمّدة${card.frozenReason ? `: ${card.frozenReason}` : ''}.`);
    if (card.expired) throw new Error('بطاقة الهدية منتهية الصلاحية.');
    if (minor(amount) > minor(card.balance)) throw new Error(`رصيد البطاقة (${card.balance}) لا يكفي المبلغ المطلوب (${amount}).`);
    return card;
  }

  /** يخصم الرصيد ويسوّي الالتزام بعد صدور الفاتورة (سطر WALLET). */
  public async redeem(code: string, amount: number, ctx: { orderId: string; invoiceId: string; branchId: string; actorId: string }): Promise<GiftCard> {
    return (await this.redeemReserved(code, amount, ctx)).card;
  }

  /**
   * Redeems before the invoice exists (invoiceId may be empty and linked later with `linkInvoice`).
   * If the bill then fails, `releaseRedeem` puts the balance and the liability back.
   */
  public async redeemReserved(code: string, amount: number, ctx: { orderId: string; invoiceId: string; branchId: string; actorId: string }): Promise<{ card: GiftCard; txnId: string }> {
    const card = await this.assertRedeemable(code, amount);
    let txnId = '';
    const amountMinor = minor(amount);
    const after = minor(card.balance) - amountMinor;
    await this.db.executeDurableTransaction(async (tx) => {
      tx.run(`UPDATE restaurant_gift_cards SET balance_minor = ?, status = ? WHERE id = ?`, [after, after === 0 ? 'REDEEMED' : 'ACTIVE', card.id]);
      txnId = `gct_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      tx.run(
        `INSERT INTO restaurant_gift_card_txns (id, card_id, type, amount_minor, balance_after_minor, order_id, invoice_id, notes, created_by)
         VALUES (?, ?, 'REDEEM', ?, ?, ?, ?, ?, ?)`,
        [txnId, card.id, amountMinor, after, ctx.orderId, ctx.invoiceId || null, `استبدال على فاتورة`, ctx.actorId]
      );
      // سطر WALLET على الفاتورة رفع 1107؛ نسوّيه مقابل الالتزام.
      postLedgerEntry(tx.getDatabase(), {
        date: localDateString(), description: `استبدال بطاقة هدية ${card.code}`, referenceType: 'GIFT_CARD_REDEEM', referenceId: txnId,
        createdBy: ctx.actorId, branchId: ctx.branchId,
        lines: [
          { accountCode: GIFT_CARD_LIABILITY_ACCOUNT, debit: amount, credit: 0 },
          { accountCode: paymentAccountCode('WALLET'), debit: 0, credit: amount },
        ],
      });
    });
    return { card: (await this.getByCodeAsync(card.code))!, txnId };
  }

  public async linkInvoice(txnId: string, invoiceId: string): Promise<void> {
    await this.db.runAsync(`UPDATE restaurant_gift_card_txns SET invoice_id = ? WHERE id = ? AND type = 'REDEEM'`, [invoiceId, txnId]);
  }

  /** Undoes a reserved redemption of a bill that never produced an invoice. */
  public async releaseRedeem(txnId: string, actorId: string, branchId: string): Promise<void> {
    const row = (await this.db.queryAsync<{ cardId: string; amountMinor: number; code: string }>(
      `SELECT t.card_id AS cardId, t.amount_minor AS amountMinor, c.code AS code
       FROM restaurant_gift_card_txns t JOIN restaurant_gift_cards c ON c.id = t.card_id
       WHERE t.id = ? AND t.type = 'REDEEM'`, [txnId]
    ))[0];
    if (!row) return;
    await this.db.executeDurableTransaction(async (tx) => {
      tx.run(`UPDATE restaurant_gift_cards SET balance_minor = balance_minor + ?, status = 'ACTIVE' WHERE id = ?`, [row.amountMinor, row.cardId]);
      tx.run(`DELETE FROM restaurant_gift_card_txns WHERE id = ?`, [txnId]);
      postLedgerEntry(tx.getDatabase(), {
        date: localDateString(), description: `عكس استبدال بطاقة هدية ${row.code} (تعذّرت الفوترة)`, referenceType: 'GIFT_CARD_REDEEM_REVERSAL', referenceId: txnId,
        createdBy: actorId, branchId,
        lines: [
          { accountCode: paymentAccountCode('WALLET'), debit: row.amountMinor / 100, credit: 0 },
          { accountCode: GIFT_CARD_LIABILITY_ACCOUNT, debit: 0, credit: row.amountMinor / 100 },
        ],
      });
    });
  }

  /** إلغاء بطاقة لم تُستخدم واسترداد ثمنها بنفس طريقة الشراء. */
  public async cancel(cardId: string, reason: string): Promise<GiftCard> {
    const actor = this.requireManage();
    if (!reason?.trim()) throw new Error('سبب الإلغاء مطلوب.');
    const row = (await this.db.queryAsync<any>(`${CARD_SELECT} WHERE id = ?`, [cardId]))[0];
    if (!row) throw new Error('بطاقة الهدية غير موجودة.');
    const card = this.mapCard(row);
    this.branchAccess.requireBranchAccess(card.branchId, actor);
    if (card.status !== 'ACTIVE') throw new Error('لا يمكن إلغاء بطاقة غير فعالة.');
    if (card.frozen) throw new Error('البطاقة مجمّدة — ارفع التجميد أولاً.');
    if (minor(card.balance) !== minor(card.initialAmount)) throw new Error('لا يمكن إلغاء بطاقة استُخدم جزء من رصيدها.');
    const shift = card.issueMethod === 'CASH' ? await this.openShift(actor.id) : null;
    await this.db.executeDurableTransaction(async (tx) => {
      tx.run(`UPDATE restaurant_gift_cards SET balance_minor = 0, status = 'CANCELLED' WHERE id = ?`, [card.id]);
      const txnId = `gct_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      tx.run(
        `INSERT INTO restaurant_gift_card_txns (id, card_id, type, amount_minor, balance_after_minor, notes, created_by)
         VALUES (?, ?, 'CANCEL', ?, 0, ?, ?)`,
        [txnId, card.id, minor(card.balance), reason.trim(), actor.id]
      );
      postLedgerEntry(tx.getDatabase(), {
        date: localDateString(), description: `إلغاء بطاقة هدية ${card.code}`, referenceType: 'GIFT_CARD_CANCEL', referenceId: txnId,
        createdBy: actor.id, branchId: card.branchId,
        lines: [
          { accountCode: GIFT_CARD_LIABILITY_ACCOUNT, debit: card.balance, credit: 0 },
          { accountCode: paymentAccountCode(card.issueMethod), debit: 0, credit: card.balance },
        ],
      });
      if (shift) {
        tx.run('UPDATE cash_registers SET current_balance = current_balance - ? WHERE id = ?', [minor(card.balance), shift.registerId]);
        tx.run('UPDATE cash_shifts SET total_customer_payments = total_customer_payments - ? WHERE id = ?', [minor(card.balance), shift.id]);
      }
    });
    audit(actor, 'إلغاء بطاقة هدية مطعم', card.id, { code: card.code, refunded: card.balance, reason: reason.trim() });
    return this.getByCode(card.code)!;
  }

  /** تجميد/رفع تجميد بطاقة فعالة (لا حركة مالية — يُسجَّل في كشف الحركات والتدقيق). */
  public async setFrozen(cardId: string, frozen: boolean, reason?: string): Promise<GiftCard> {
    const actor = this.requireManage();
    const row = (await this.db.queryAsync<any>(`${CARD_SELECT} WHERE id = ?`, [cardId]))[0];
    if (!row) throw new Error('بطاقة الهدية غير موجودة.');
    const card = this.mapCard(row);
    this.branchAccess.requireBranchAccess(card.branchId, actor);
    if (card.status !== 'ACTIVE') throw new Error('لا يمكن تجميد بطاقة غير فعالة.');
    if (frozen && !reason?.trim()) throw new Error('سبب التجميد مطلوب.');
    if (card.frozen === frozen) throw new Error(frozen ? 'البطاقة مجمّدة بالفعل.' : 'البطاقة غير مجمّدة.');
    await this.db.executeDurableTransaction(async (tx) => {
      tx.run(`UPDATE restaurant_gift_cards SET is_frozen = ?, frozen_reason = ?, frozen_at = ? WHERE id = ?`,
        [frozen ? 1 : 0, frozen ? reason!.trim() : null, frozen ? new Date().toISOString() : null, card.id]);
      tx.run(
        `INSERT INTO restaurant_gift_card_txns (id, card_id, type, amount_minor, balance_after_minor, notes, created_by)
         VALUES (?, ?, ?, 0, ?, ?, ?)`,
        [`gct_${uuidv4().replace(/-/g, '').slice(0, 12)}`, card.id, frozen ? 'FREEZE' : 'UNFREEZE', minor(card.balance),
          frozen ? reason!.trim() : 'رفع التجميد', actor.id]
      );
    });
    audit(actor, frozen ? 'تجميد بطاقة هدية مطعم' : 'رفع تجميد بطاقة هدية مطعم', card.id, { code: card.code, reason: reason ?? null });
    return this.getByCode(card.code)!;
  }

  /** Top-up a card: collected cash/card increases the 2108 liability (documented RELOAD txn). */
  public async reload(cardId: string, amount: number, method: 'CASH' | 'CARD'): Promise<GiftCard> {
    const actor = this.requireManage();
    const amt = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('مبلغ الشحن يجب أن يكون أكبر من صفر.');
    const row = (await this.db.queryAsync<any>(`${CARD_SELECT} WHERE id = ?`, [cardId]))[0];
    if (!row) throw new Error('بطاقة الهدية غير موجودة.');
    const card = this.mapCard(row);
    this.branchAccess.requireBranchAccess(card.branchId, actor);
    if (card.status === 'CANCELLED') throw new Error('لا يمكن شحن بطاقة ملغاة.');
    if (card.expired) throw new Error('لا يمكن شحن بطاقة منتهية الصلاحية.');
    if (card.frozen) throw new Error('البطاقة مجمّدة — ارفع التجميد أولًا.');
    const shift = method === 'CASH' ? await this.openShift(actor.id) : null;
    const after = minor(card.balance) + minor(amt);
    await this.db.executeDurableTransaction(async (tx) => {
      tx.run(`UPDATE restaurant_gift_cards SET balance_minor = ?, status = 'ACTIVE' WHERE id = ?`, [after, card.id]);
      tx.run(`INSERT INTO restaurant_gift_card_txns (id, card_id, type, amount_minor, balance_after_minor, notes, created_by) VALUES (?, ?, 'RELOAD', ?, ?, ?, ?)`,
        [`gct_${uuidv4().replace(/-/g, '').slice(0, 12)}`, card.id, minor(amt), after, `شحن رصيد بطاقة ${card.code}`, actor.id]);
      postLedgerEntry(tx.getDatabase(), {
        date: localDateString(), description: `شحن بطاقة هدية ${card.code}`, referenceType: 'GIFT_CARD_RELOAD', referenceId: card.id, createdBy: actor.id, branchId: card.branchId,
        lines: [{ accountCode: paymentAccountCode(method), debit: amt, credit: 0 }, { accountCode: GIFT_CARD_LIABILITY_ACCOUNT, debit: 0, credit: amt }],
      });
      if (shift) {
        tx.run('UPDATE cash_registers SET current_balance = current_balance + ? WHERE id = ?', [minor(amt), shift.registerId]);
        tx.run('UPDATE cash_shifts SET total_customer_payments = total_customer_payments + ? WHERE id = ?', [minor(amt), shift.id]);
      }
    });
    audit(actor, 'شحن بطاقة هدية مطعم', card.id, { code: card.code, amount: amt, method });
    return this.getByCode(card.code)!;
  }

  /** Transfer a card to another recipient (policy: active, unfrozen card only; documented TRANSFER txn). */
  public async transfer(cardId: string, toName: string, toEmail?: string, toPhone?: string): Promise<GiftCard> {
    const actor = this.requireManage();
    if (!toName?.trim() && !toEmail?.trim() && !toPhone?.trim()) throw new Error('حدد مستلمًا جديدًا (اسم أو بريد أو هاتف).');
    const row = (await this.db.queryAsync<any>(`${CARD_SELECT} WHERE id = ?`, [cardId]))[0];
    if (!row) throw new Error('بطاقة الهدية غير موجودة.');
    const card = this.mapCard(row);
    this.branchAccess.requireBranchAccess(card.branchId, actor);
    if (card.status !== 'ACTIVE') throw new Error('لا يمكن تحويل بطاقة غير فعالة.');
    if (card.frozen) throw new Error('البطاقة مجمّدة — ارفع التجميد أولًا.');
    await this.db.executeDurableTransaction(async (tx) => {
      tx.run(`UPDATE restaurant_gift_cards SET recipient_name = ?, recipient_email = ?, recipient_phone = ? WHERE id = ?`,
        [toName?.trim() || card.recipientName, toEmail?.trim() || null, toPhone?.trim() || null, card.id]);
      tx.run(`INSERT INTO restaurant_gift_card_txns (id, card_id, type, amount_minor, balance_after_minor, notes, created_by) VALUES (?, ?, 'TRANSFER', 0, ?, ?, ?)`,
        [`gct_${uuidv4().replace(/-/g, '').slice(0, 12)}`, card.id, minor(card.balance), `تحويل من «${card.recipientName ?? '—'}» إلى «${toName?.trim() || toEmail?.trim() || toPhone?.trim()}»`, actor.id]);
    });
    audit(actor, 'تحويل بطاقة هدية مطعم', card.id, { code: card.code, from: card.recipientName, to: toName?.trim() || null });
    return this.getByCode(card.code)!;
  }

  /** Balance integrity: balance must equal ISSUE + RELOAD − REDEEM − CANCEL for every card. */
  public getIntegrityReport(): { checked: number; mismatches: Array<{ cardId: string; code: string; balance: number; ledgerBalance: number; difference: number }> } {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.coupons.manage', 'restaurant.coupons.view', 'restaurant.manage']);
    const rows = this.db.query<any>(`${CARD_SELECT}`);
    const mismatches: Array<{ cardId: string; code: string; balance: number; ledgerBalance: number; difference: number }> = [];
    for (const r of rows) {
      const card = this.mapCard(r);
      try {
        const txns = this.getTransactions(card.id);
        let ledger = 0;
        for (const t of txns) {
          if (t.type === 'ISSUE' || t.type === 'RELOAD') ledger += t.amount;
          else if (t.type === 'REDEEM' || t.type === 'CANCEL') ledger -= t.amount;
        }
        const diff = Math.round((card.balance - ledger) * 100) / 100;
        if (Math.abs(diff) > 0.005) mismatches.push({ cardId: card.id, code: card.code, balance: card.balance, ledgerBalance: ledger, difference: diff });
      } catch { /* per-card read guard */ }
    }
    return { checked: rows.length, mismatches };
  }

  /** Fraud velocity signals: many redeems today on one card, or reloads immediately followed by full redemption. */
  public getFraudSignals(): Array<{ cardId: string; code: string; kind: string; detail: string }> {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.coupons.manage', 'restaurant.coupons.view', 'restaurant.manage']);
    const out: Array<{ cardId: string; code: string; kind: string; detail: string }> = [];
    for (const r of this.db.query<any>(`SELECT t.card_id AS cardId, c.code AS code, COUNT(*) AS n FROM restaurant_gift_card_txns t JOIN restaurant_gift_cards c ON c.id = t.card_id WHERE t.type = 'REDEEM' AND date(t.created_at) = date('now') GROUP BY t.card_id HAVING n >= 5`)) {
      out.push({ cardId: r.cardId, code: r.code, kind: 'استبدالات متكررة اليوم', detail: `${r.n} عملية استبدال اليوم` });
    }
    for (const r of this.db.query<any>(`SELECT c.id AS cardId, c.code AS code FROM restaurant_gift_card_txns rl JOIN restaurant_gift_card_txns rd ON rd.card_id = rl.card_id AND rd.type = 'REDEEM' AND rd.created_at >= rl.created_at AND rd.created_at <= datetime(rl.created_at, '+1 hour') AND rd.amount_minor >= rl.amount_minor JOIN restaurant_gift_cards c ON c.id = rl.card_id WHERE rl.type = 'RELOAD' AND date(rl.created_at) = date('now') GROUP BY c.id LIMIT 20`)) {
      out.push({ cardId: r.cardId, code: r.code, kind: 'شحن ثم تفريغ فوري', detail: 'شحن واستبدال كامل خلال ساعة' });
    }
    return out;
  }

  /** Sales & unused-balance report: issued/reloaded/redeemed totals, dormant balances, near-expiry balances. */
  public getSalesReport(): { issued: number; issuedCount: number; reloaded: number; redeemed: number; cancelled: number; outstanding: number; dormantCount: number; dormantBalance: number; expiringSoonBalance: number; expiringSoonCount: number } {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.coupons.manage', 'restaurant.coupons.view', 'restaurant.manage']);
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const sum = (sql: string) => Number(this.db.query<{ v: number }>(sql, scope.params)[0]?.v ?? 0);
    const issuedMinor = sum(`SELECT COALESCE(SUM(t.amount_minor),0) AS v FROM restaurant_gift_card_txns t JOIN restaurant_gift_cards c ON c.id = t.card_id WHERE t.type='ISSUE' AND ${scope.clause.replaceAll('branch_id', 'c.branch_id')}`);
    const issuedCount = Number(this.db.query<{ v: number }>(`SELECT COUNT(*) AS v FROM restaurant_gift_cards WHERE ${scope.clause}`, scope.params)[0]?.v ?? 0);
    const reloadedMinor = sum(`SELECT COALESCE(SUM(t.amount_minor),0) AS v FROM restaurant_gift_card_txns t JOIN restaurant_gift_cards c ON c.id = t.card_id WHERE t.type='RELOAD' AND ${scope.clause.replaceAll('branch_id', 'c.branch_id')}`);
    const redeemedMinor = sum(`SELECT COALESCE(SUM(t.amount_minor),0) AS v FROM restaurant_gift_card_txns t JOIN restaurant_gift_cards c ON c.id = t.card_id WHERE t.type='REDEEM' AND ${scope.clause.replaceAll('branch_id', 'c.branch_id')}`);
    const cancelledMinor = sum(`SELECT COALESCE(SUM(t.amount_minor),0) AS v FROM restaurant_gift_card_txns t JOIN restaurant_gift_cards c ON c.id = t.card_id WHERE t.type='CANCEL' AND ${scope.clause.replaceAll('branch_id', 'c.branch_id')}`);
    const dormant = this.db.query<any>(`SELECT COUNT(*) AS n, COALESCE(SUM(balance_minor),0) AS s FROM restaurant_gift_cards WHERE status='ACTIVE' AND balance_minor > 0 AND date(created_at) < date('now','-180 days') AND ${scope.clause}`, scope.params)[0];
    const expiring = this.db.query<any>(`SELECT COUNT(*) AS n, COALESCE(SUM(balance_minor),0) AS s FROM restaurant_gift_cards WHERE status='ACTIVE' AND balance_minor > 0 AND expires_at IS NOT NULL AND expires_at >= date('now') AND expires_at <= date('now','+30 days') AND ${scope.clause}`, scope.params)[0];
    return {
      issued: major(issuedMinor), issuedCount, reloaded: major(reloadedMinor), redeemed: major(redeemedMinor), cancelled: major(cancelledMinor),
      outstanding: this.getOutstandingLiability().outstanding,
      dormantCount: Number(dormant?.n ?? 0), dormantBalance: major(dormant?.s),
      expiringSoonCount: Number(expiring?.n ?? 0), expiringSoonBalance: major(expiring?.s),
    };
  }

  public list(filter: { status?: GiftCardStatus | 'ALL'; search?: string } = {}): GiftCard[] {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.coupons.manage', 'restaurant.coupons.view', 'restaurant.manage']);
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (filter.status && filter.status !== 'ALL') { clauses.push('status = ?'); params.push(filter.status); }
    if (filter.search?.trim()) {
      clauses.push('(code LIKE ? OR recipient_name LIKE ? OR purchaser_name LIKE ?)');
      const q = `%${filter.search.trim()}%`; params.push(q, q, q);
    }
    return this.db.query<any>(`${CARD_SELECT} WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 500`, params).map((r) => this.mapCard(r));
  }

  public getTransactions(cardId: string): GiftCardTxn[] {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.coupons.manage', 'restaurant.coupons.view', 'restaurant.manage']);
    return this.db.query<any>(
      `SELECT id, card_id AS cardId, type, amount_minor AS amountMinor, balance_after_minor AS balanceAfterMinor,
              order_id AS orderId, invoice_id AS invoiceId, notes, created_at AS createdAt
       FROM restaurant_gift_card_txns WHERE card_id = ? ORDER BY created_at ASC, rowid ASC`, [cardId]
    ).map((r) => ({ id: r.id, cardId: r.cardId, type: r.type, amount: major(r.amountMinor), balanceAfter: major(r.balanceAfterMinor),
      orderId: r.orderId ?? null, invoiceId: r.invoiceId ?? null, notes: r.notes ?? null, createdAt: r.createdAt }));
  }

  /** إجمالي الالتزام القائم على البطاقات الفعالة (لمطابقة حساب 2108). */
  public getOutstandingLiability(): { activeCards: number; outstanding: number } {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.coupons.manage', 'restaurant.coupons.view', 'restaurant.manage']);
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const r = this.db.query<{ n: number; s: number | null }>(
      `SELECT COUNT(*) AS n, SUM(balance_minor) AS s FROM restaurant_gift_cards WHERE status = 'ACTIVE' AND ${scope.clause}`, scope.params
    )[0];
    return { activeCards: Number(r?.n ?? 0), outstanding: major(r?.s ?? 0) };
  }
}
