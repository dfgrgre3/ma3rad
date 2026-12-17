import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import type { AccountType } from './FinanceExtrasService/types';

export interface CompanyChartAccount {
  id: string;
  /** Globally unique code stored on chart_of_accounts. */
  code: string;
  /** Code this company uses locally (map.local_code or the account code). */
  localCode: string;
  name: string;
  type: AccountType;
  parentCode: string | null;
  /** NULL = group/shared chart account; otherwise the owning company. */
  companyId: string | null;
  isCompanyOwned: boolean;
  /** Consolidation group code; NULL falls back to the account code. */
  groupCode: string | null;
  isActive: number;
  notes: string | null;
  /** Balance restricted to journal entries of this company (piastres → units). */
  companyBalance: number;
}

export interface AccountMapping {
  companyId: string;
  localCode: string;
  accountId: string;
  accountCode: string;
  accountName: string;
}

export interface ManufacturingAccountMapping {
  id: string;
  companyId: string;
  siteId: string | null;
  productCategoryId: string | null;
  sourceAccountCode: string;
  accountId: string;
  accountCode: string;
  accountName: string;
}

interface AccountRow {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  parent_code: string | null;
  company_id: string | null;
  group_code: string | null;
  is_active: number;
  notes: string | null;
}

const ACCOUNT_TYPES: AccountType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];

/**
 * Per-company chart of accounts (Release 3).
 *
 * The group chart remains the shared spine (company_id NULL). This service adds
 * the company layer on top:
 *   - company-owned accounts (chart_of_accounts.company_id = company) for local
 *     statutory accounts that do not exist in the group chart;
 *   - company_account_map rows so a company can post with its own local codes
 *     onto any account it may use.
 *
 * Postings resolve through ledger.ts: local map first, then the global code,
 * rejecting accounts owned by a different company.
 */
export class CompanyAccountService {
  private db = DatabaseManager.getInstance();
  private access = new BranchAccessService();

  private requireView() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.finance.accounts.view');
    return actor;
  }

  private requireManage() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.finance.accounts.manage');
    return actor;
  }

  private requireCompanyScope(companyId: string, actor = this.requireView()) {
    const company = this.db.query<{ id: string }>('SELECT id FROM companies WHERE id = ?', [companyId])[0];
    if (!company) throw new Error('الشركة غير موجودة.');
    this.access.requireCompanyAccess(companyId, actor);
    return actor;
  }

  /**
   * Effective chart visible to a company: every group account plus the
   * company's own accounts, annotated with the local code and the balance
   * restricted to that company's journal entries.
   */
  public getCompanyChart(companyId: string): CompanyChartAccount[] {
    const actor = this.requireCompanyScope(companyId);
    void actor;
    const mappings = new Map(
      this.db.query<{ account_id: string; local_code: string }>(
        'SELECT account_id, local_code FROM company_account_map WHERE company_id = ?',
        [companyId]
      ).map((row) => [row.account_id, row.local_code])
    );
    const rows = this.db.query<AccountRow & { company_balance: number }>(
      `SELECT a.id, a.code, a.name, a.type, a.parent_code, a.company_id, a.group_code,
              a.is_active, a.notes,
              COALESCE((
                SELECT ROUND(SUM(CASE WHEN a.type IN ('LIABILITY','EQUITY','REVENUE')
                                      THEN l.credit - l.debit ELSE l.debit - l.credit END) / 100.0, 2)
                FROM journal_entry_lines l
                JOIN journal_entries e ON e.id = l.entry_id
                WHERE l.account_id = a.id AND e.is_posted = 1
                  AND COALESCE(e.company_id, 'cmp_main') = ?
              ), 0) AS company_balance
       FROM chart_of_accounts a
       WHERE a.company_id IS NULL OR a.company_id = ?
       ORDER BY a.code ASC`,
      [companyId, companyId]
    );
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      localCode: mappings.get(row.id) ?? row.code,
      name: row.name,
      type: row.type,
      parentCode: row.parent_code,
      companyId: row.company_id,
      isCompanyOwned: row.company_id !== null,
      groupCode: row.group_code,
      isActive: row.is_active,
      notes: row.notes,
      companyBalance: Number(row.company_balance),
    }));
  }

  public listMappings(companyId: string): AccountMapping[] {
    this.requireCompanyScope(companyId);
    return this.db.query<AccountMapping>(
      `SELECT m.company_id AS companyId, m.local_code AS localCode, m.account_id AS accountId,
              a.code AS accountCode, a.name AS accountName
       FROM company_account_map m
       JOIN chart_of_accounts a ON a.id = m.account_id
       WHERE m.company_id = ?
       ORDER BY m.local_code ASC`,
      [companyId]
    );
  }

  /**
   * Map a local account code onto an account the company may use. The account
   * must be a group account or owned by this company.
   */
  public setAccountMapping(companyId: string, localCode: string, accountId: string): void {
    this.requireManage();
    this.requireCompanyScope(companyId);
    const code = localCode.trim();
    if (!code) throw new Error('الكود المحلي مطلوب.');
    const account = this.db.query<AccountRow>(
      'SELECT * FROM chart_of_accounts WHERE id = ? AND is_active = 1',
      [accountId]
    )[0];
    if (!account) throw new Error('الحساب غير موجود أو موقوف.');
    if (account.company_id && account.company_id !== companyId) {
      throw new Error('لا يمكن ربط حساب مملوك لشركة أخرى.');
    }
    this.db.run(
      `INSERT INTO company_account_map (company_id, local_code, account_id, created_at, updated_at)
       VALUES (?, ?, ?, datetime('now'), datetime('now'))
       ON CONFLICT(company_id, local_code)
       DO UPDATE SET account_id = excluded.account_id, updated_at = datetime('now')`,
      [companyId, code, accountId]
    );
  }

  public removeAccountMapping(companyId: string, localCode: string): void {
    this.requireManage();
    this.requireCompanyScope(companyId);
    this.db.run('DELETE FROM company_account_map WHERE company_id = ? AND local_code = ?', [companyId, localCode.trim()]);
  }

  public listManufacturingAccountMappings(companyId: string): ManufacturingAccountMapping[] {
    this.requireCompanyScope(companyId);
    return this.db.query<ManufacturingAccountMapping>(
      `SELECT m.id, m.company_id AS companyId,
              NULLIF(m.site_id, '') AS siteId,
              NULLIF(m.product_category_id, '') AS productCategoryId,
              m.source_account_code AS sourceAccountCode, m.account_id AS accountId,
              a.code AS accountCode, a.name AS accountName
       FROM manufacturing_account_mappings m
       JOIN chart_of_accounts a ON a.id = m.account_id
       WHERE m.company_id = ?
       ORDER BY m.source_account_code, m.site_id, m.product_category_id`,
      [companyId]
    );
  }

  public setManufacturingAccountMapping(input: {
    companyId: string;
    sourceAccountCode: string;
    accountId: string;
    siteId?: string;
    productCategoryId?: string;
  }): void {
    this.requireManage();
    this.requireCompanyScope(input.companyId);
    const sourceAccountCode = input.sourceAccountCode.trim();
    if (!sourceAccountCode) throw new Error('كود الحساب المصدر مطلوب.');

    const account = this.db.query<AccountRow>(
      'SELECT * FROM chart_of_accounts WHERE id = ? AND is_active = 1',
      [input.accountId]
    )[0];
    if (!account) throw new Error('الحساب المحدد غير موجود أو موقوف.');
    if (account.company_id && account.company_id !== input.companyId) {
      throw new Error('لا يمكن ربط حساب مملوك لشركة أخرى.');
    }

    const siteId = input.siteId?.trim() || '';
    if (siteId) {
      const site = this.db.query<{ id: string; companyId: string | null; branchCompanyId: string | null }>(
        `SELECT s.id, s.company_id AS companyId, b.company_id AS branchCompanyId
         FROM sites s LEFT JOIN branches b ON b.id = s.branch_id WHERE s.id = ?`,
        [siteId]
      )[0];
      if (!site) throw new Error('المصنع المحدد غير موجود.');
      const owningCompanyId = site.companyId || site.branchCompanyId;
      if (owningCompanyId && owningCompanyId !== input.companyId) {
        throw new Error('المصنع المحدد لا يتبع الشركة المختارة.');
      }
    }

    const productCategoryId = input.productCategoryId?.trim() || '';
    if (productCategoryId && !this.db.query<{ id: string }>(
      'SELECT id FROM categories WHERE id = ?', [productCategoryId]
    )[0]) {
      throw new Error('فئة الصنف المحددة غير موجودة.');
    }

    this.db.run(
      `INSERT INTO manufacturing_account_mappings
        (id, company_id, site_id, product_category_id, source_account_code, account_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(company_id, site_id, product_category_id, source_account_code)
       DO UPDATE SET account_id = excluded.account_id, updated_at = datetime('now')`,
      [uuidv4(), input.companyId, siteId, productCategoryId, sourceAccountCode, account.id]
    );
  }

  public removeManufacturingAccountMapping(
    companyId: string,
    sourceAccountCode: string,
    siteId?: string,
    productCategoryId?: string
  ): void {
    this.requireManage();
    this.requireCompanyScope(companyId);
    this.db.run(
      `DELETE FROM manufacturing_account_mappings
       WHERE company_id = ? AND source_account_code = ? AND site_id = ? AND product_category_id = ?`,
      [companyId, sourceAccountCode.trim(), siteId?.trim() || '', productCategoryId?.trim() || '']
    );
  }

  /**
   * Create an account owned by one company. The stored code stays globally
   * unique: the local code is used directly when free, otherwise suffixed with
   * the company code. A company_account_map row is always written so postings
   * with the local code resolve regardless of the stored code.
   */
  public createCompanyAccount(
    companyId: string,
    input: { localCode: string; name: string; type: AccountType; groupCode?: string; parentCode?: string; notes?: string }
  ): CompanyChartAccount {
    const actor = this.requireManage();
    this.requireCompanyScope(companyId, actor);
    const localCode = input.localCode.trim();
    const name = input.name.trim();
    if (!localCode) throw new Error('الكود المحلي مطلوب.');
    if (!name) throw new Error('اسم الحساب مطلوب.');
    if (!ACCOUNT_TYPES.includes(input.type)) throw new Error('نوع الحساب غير صحيح.');

    const company = this.db.query<{ code: string }>('SELECT code FROM companies WHERE id = ?', [companyId])[0];
    const companyPrefix = (company?.code || companyId.slice(0, 6)).replace(/[^A-Za-z0-9_-]/g, '');

    let code = localCode;
    if (this.db.query('SELECT id FROM chart_of_accounts WHERE code = ?', [code]).length) {
      code = `${companyPrefix}-${localCode}`;
      let attempt = 2;
      while (this.db.query('SELECT id FROM chart_of_accounts WHERE code = ?', [code]).length) {
        code = `${companyPrefix}-${localCode}-${attempt}`;
        attempt += 1;
      }
    }

    const parent = this.resolveParent(input.parentCode, input.type, companyId);
    const groupCode = input.groupCode?.trim() || null;
    if (groupCode) {
      const groupAccount = this.db.query<{ id: string }>(
        'SELECT id FROM chart_of_accounts WHERE code = ? AND company_id IS NULL AND is_active = 1',
        [groupCode]
      )[0];
      if (!groupAccount) throw new Error('كود التجميع يجب أن يشير إلى حساب في الدليل الموحد.');
    }

    const id = `acc_${uuidv4().substring(0, 8)}`;
    this.db.run(
      `INSERT INTO chart_of_accounts (id, code, name, type, parent_code, balance, is_active, notes, company_id, group_code)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`,
      [id, code, name, input.type, parent?.code ?? null,
        input.notes || null, companyId, groupCode]
    );
    this.db.run(
      `INSERT INTO company_account_map (company_id, local_code, account_id, created_at, updated_at)
       VALUES (?, ?, ?, datetime('now'), datetime('now'))`,
      [companyId, localCode, id]
    );

    const created = this.db.query<AccountRow>(
      'SELECT * FROM chart_of_accounts WHERE id = ?', [id]
    )[0];
    return {
      id: created.id,
      code: created.code,
      localCode,
      name: created.name,
      type: created.type,
      parentCode: created.parent_code,
      companyId: created.company_id,
      isCompanyOwned: true,
      groupCode: created.group_code,
      isActive: created.is_active,
      notes: created.notes,
      companyBalance: 0,
    };
  }

  /** Parent must be usable by the company (group account or same-company account). */
  private resolveParent(parentCode: string | undefined, type: AccountType, companyId: string): AccountRow | null {
    if (!parentCode) return null;
    const parent = this.db.query<AccountRow>(
      `SELECT * FROM chart_of_accounts
       WHERE code = ? AND is_active = 1 AND (company_id IS NULL OR company_id = ?)`,
      [parentCode, companyId]
    )[0];
    if (!parent) throw new Error('الحساب الأب غير موجود أو خارج دليل الشركة.');
    if (parent.type !== type) throw new Error('يجب أن يتطابق نوع الحساب الفرعي مع الحساب الأب.');
    const parentHasEntries = this.db.query<{ c: number }>(
      'SELECT COUNT(*) AS c FROM journal_entry_lines WHERE account_id = ?', [parent.id]
    )[0]?.c || 0;
    if (parentHasEntries) throw new Error('Cannot add children to an account with posted entries.');
    return parent;
  }
}
