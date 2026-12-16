import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import type { AccountType } from './FinanceExtrasService/types';

export interface ConsolidatedAccountRow {
  /** Group consolidation code (group_code or account code). */
  groupCode: string;
  accountName: string;
  type: AccountType;
  /** Gross consolidated amounts across all accessible companies. */
  debit: number;
  credit: number;
  /** Intercompany amounts removed at consolidation (debit/credit parts). */
  eliminationDebit: number;
  eliminationCredit: number;
  /** debit/credit after eliminations. */
  adjustedDebit: number;
  adjustedCredit: number;
}

export interface ConsolidatedCompanyRow {
  companyId: string;
  companyName: string | null;
  revenue: number;
  expenses: number;
  netProfit: number;
}

export interface ConsolidatedStatements {
  from: string;
  to: string;
  accounts: ConsolidatedAccountRow[];
  companies: ConsolidatedCompanyRow[];
  totals: {
    revenue: number;
    expenses: number;
    netProfit: number;
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
  };
}

const IC_REFERENCE_TYPES = ['INTERCOMPANY_SALE', 'INTERCOMPANY_PURCHASE'];
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Group consolidation reads (Release 3).
 *
 * journal_entry_lines carry account_id; journal_entries carry company_id and
 * is_posted. Aggregating lines by COALESCE(group_code, code) across companies
 * yields the consolidated trial balance; lines whose entry reference_type is
 * an intercompany posting are reported separately so they can be eliminated —
 * the pair postings (seller Dr IC-receivable/Cr IC-revenue, buyer
 * Dr IC-purchase-cost/Cr IC-payable) net out inside the group.
 */
export class ConsolidationService {
  private db = DatabaseManager.getInstance();
  private access = new BranchAccessService();

  private scope(user = AuthService.requireAuth()): { clause: string; params: string[] } {
    PermissionService.require(user, 'ui.finance.accounts.view');
    const allowed = this.access.getAccessibleCompanyIds(user);
    if (allowed === null) return { clause: '1 = 1', params: [] };
    if (!allowed.length) return { clause: '1 = 0', params: [] };
    return {
      clause: `COALESCE(e.company_id, 'cmp_main') IN (${allowed.map(() => '?').join(', ')})`,
      params: allowed,
    };
  }

  private companyScope(user = AuthService.requireAuth()): { clause: string; params: string[] } {
    PermissionService.require(user, 'ui.finance.accounts.view');
    const allowed = this.access.getAccessibleCompanyIds(user);
    if (allowed === null) return { clause: '1 = 1', params: [] };
    if (!allowed.length) return { clause: '1 = 0', params: [] };
    return {
      clause: `COALESCE(e.company_id, 'cmp_main') IN (${allowed.map(() => '?').join(', ')})`,
      params: allowed,
    };
  }

  /**
   * Consolidated trial balance for a date range: every account rolled up by its
   * consolidation group code, with the intercompany slice shown as an
   * elimination column before producing adjusted figures.
   */
  public getConsolidatedTrialBalance(from: string, to: string): ConsolidatedAccountRow[] {
    const scope = this.scope();
    const params = [from, to, ...scope.params];
    const gross = this.db.query<{
      groupCode: string; accountName: string; type: AccountType;
      debit: number; credit: number;
    }>(
      `SELECT COALESCE(NULLIF(a.group_code, ''), a.code) AS groupCode,
              MIN(a.name) AS accountName, a.type,
              ROUND(SUM(l.debit) / 100.0, 2) AS debit,
              ROUND(SUM(l.credit) / 100.0, 2) AS credit
       FROM journal_entry_lines l
       JOIN journal_entries e ON e.id = l.entry_id AND e.is_posted = 1
       JOIN chart_of_accounts a ON a.id = l.account_id
       WHERE e.date BETWEEN ? AND ? AND ${scope.clause}
       GROUP BY groupCode, a.type
       ORDER BY groupCode ASC`,
      params
    );

    const eliminations = new Map<string, { debit: number; credit: number }>();
    const icScope = this.companyScope();
    const icRows = this.db.query<{ groupCode: string; debit: number; credit: number }>(
      `SELECT COALESCE(NULLIF(a.group_code, ''), a.code) AS groupCode,
              ROUND(SUM(l.debit) / 100.0, 2) AS debit,
              ROUND(SUM(l.credit) / 100.0, 2) AS credit
       FROM journal_entry_lines l
       JOIN journal_entries e ON e.id = l.entry_id AND e.is_posted = 1
       JOIN chart_of_accounts a ON a.id = l.account_id
       WHERE e.date BETWEEN ? AND ?
         AND e.reference_type IN (${IC_REFERENCE_TYPES.map(() => '?').join(', ')})
         AND ${icScope.clause}
       GROUP BY groupCode`,
      [from, to, ...IC_REFERENCE_TYPES, ...icScope.params]
    );
    for (const row of icRows) {
      eliminations.set(row.groupCode, { debit: Number(row.debit), credit: Number(row.credit) });
    }

    return gross.map((row) => {
      const elim = eliminations.get(row.groupCode) ?? { debit: 0, credit: 0 };
      return {
        groupCode: row.groupCode,
        accountName: row.accountName,
        type: row.type,
        debit: Number(row.debit),
        credit: Number(row.credit),
        eliminationDebit: elim.debit,
        eliminationCredit: elim.credit,
        adjustedDebit: round2(Number(row.debit) - elim.debit),
        adjustedCredit: round2(Number(row.credit) - elim.credit),
      };
    });
  }

  /**
   * Consolidated P&L + balance-sheet totals with per-company breakdown.
   * Amounts use the natural balance of each account type (debit-positive for
   * ASSET/EXPENSE, credit-positive for LIABILITY/EQUITY/REVENUE).
   */
  public getConsolidatedStatements(from: string, to: string): ConsolidatedStatements {
    const rows = this.getConsolidatedTrialBalance(from, to);

    const totals = { revenue: 0, expenses: 0, netProfit: 0, totalAssets: 0, totalLiabilities: 0, totalEquity: 0 };
    for (const row of rows) {
      const net =
        row.type === 'ASSET' || row.type === 'EXPENSE'
          ? row.adjustedDebit - row.adjustedCredit
          : row.adjustedCredit - row.adjustedDebit;
      switch (row.type) {
        case 'REVENUE': totals.revenue = round2(totals.revenue + net); break;
        case 'EXPENSE': totals.expenses = round2(totals.expenses + net); break;
        case 'ASSET': totals.totalAssets = round2(totals.totalAssets + net); break;
        case 'LIABILITY': totals.totalLiabilities = round2(totals.totalLiabilities + net); break;
        case 'EQUITY': totals.totalEquity = round2(totals.totalEquity + net); break;
      }
    }
    totals.netProfit = round2(totals.revenue - totals.expenses);

    const scope = this.companyScope();
    const companies = this.db.query<{
      companyId: string | null; companyName: string | null;
      revenue: number; expenses: number;
    }>(
      `SELECT e.company_id AS companyId, c.name AS companyName,
              ROUND(SUM(CASE WHEN a.type = 'REVENUE' THEN l.credit - l.debit ELSE 0 END) / 100.0, 2) AS revenue,
              ROUND(SUM(CASE WHEN a.type = 'EXPENSE' THEN l.debit - l.credit ELSE 0 END) / 100.0, 2) AS expenses
       FROM journal_entry_lines l
       JOIN journal_entries e ON e.id = l.entry_id AND e.is_posted = 1
       JOIN chart_of_accounts a ON a.id = l.account_id
       LEFT JOIN companies c ON c.id = e.company_id
       WHERE e.date BETWEEN ? AND ? AND ${scope.clause}
       GROUP BY e.company_id
       ORDER BY c.name ASC`,
      [from, to, ...scope.params]
    ).map((row) => ({
      companyId: row.companyId ?? 'cmp_main',
      companyName: row.companyName,
      revenue: Number(row.revenue),
      expenses: Number(row.expenses),
      netProfit: round2(Number(row.revenue) - Number(row.expenses)),
    }));

    return { from, to, accounts: rows, companies, totals };
  }
}
