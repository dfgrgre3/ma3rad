import { v4 as uuidv4 } from 'uuid';
import { round2 } from './financials';
import { FinanceEnterprisePart06 } from './FinanceEnterprisePart06';

export abstract class FinanceEnterprisePart07 extends FinanceEnterprisePart06 {
public async saveBudget(input: {
    fiscalYearId: string;
    costCenterId?: string;
    name: string;
    items: Array<{ accountId: string; allocatedAmount: number; notes?: string }>;
  }): Promise<string> {
    const actor = this.requireManage();
    if (!input.name.trim()) throw new Error('اسم الموازنة التقديرية مطلوب.');
    if (!input.items?.length) throw new Error('يجب إدراج حساب وبند مالي واحد على الأقل في الموازنة.');

    const budgetId = `bgt_${uuidv4().substring(0, 8)}`;
    const budgetCode = `BGT-${new Date().getFullYear()}-${uuidv4().substring(0, 4).toUpperCase()}`;
    const totalAllocated = round2(input.items.reduce((sum, item) => sum + Number(item.allocatedAmount || 0), 0));

    await this.db.executeDurableTransaction(async (tx) => {
      tx.run(`
        INSERT INTO budgets (id, budget_code, fiscal_year_id, cost_center_id, name, total_allocated, status, approved_by, approved_at)
        VALUES (?, ?, ?, ?, ?, ROUND(?*100), 'APPROVED', ?, CURRENT_TIMESTAMP)
      `, [budgetId, budgetCode, input.fiscalYearId, input.costCenterId || null, input.name.trim(), totalAllocated, actor.id]);

      for (const item of input.items) {
        tx.run(`
          INSERT INTO budget_items (id, budget_id, account_id, allocated_amount, notes)
          VALUES (?, ?, ?, ROUND(?*100), ?)
        `, [`bi_${uuidv4().substring(0, 8)}`, budgetId, item.accountId, round2(item.allocatedAmount), item.notes || null]);
      }
    });

    return budgetId;
  }
}
