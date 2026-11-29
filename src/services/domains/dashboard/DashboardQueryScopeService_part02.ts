import type { User } from '../../../types';
import { DashboardQueryScopeService, scalar } from './DashboardQueryScopeService_part01';
import type { DashboardDb, FinanceOverviewMetrics } from './DashboardQueryScopeService_part01';
import { BranchAccessService } from '../auth/BranchAccessService';

/** Financial dashboard totals are calculated from branch-owned transactions,
 * never from company-wide customer/supplier denormalized balances.
 * companyId (group drill-down) is access-checked and narrows every metric to
 * that company while keeping the actor's branch scope ANDed on top. */
export function queryFinanceOverviewMetrics(
  db: DashboardDb,
  from: string,
  to: string,
  user: User,
  companyId?: string
): FinanceOverviewMetrics {
  if (companyId) new BranchAccessService().requireCompanyAccess(companyId, user);
  const co = (clause: string) => ({ clause, params: [companyId!] });
  const viaBranch = (branchExpr: string) => ({
    clause: `${branchExpr} IN (SELECT id FROM branches WHERE company_id = ? AND is_active = 1)`,
    params: [companyId!],
  });
  const sales = DashboardQueryScopeService.branch('si', user);
  const salesCompany = companyId ? co('si.company_id = ?') : DashboardQueryScopeService.company('si', user);
  const purchase = DashboardQueryScopeService.branch('pi', user);
  const purchaseCompany = companyId ? co('pi.company_id = ?') : DashboardQueryScopeService.company('pi', user);
  const expense = DashboardQueryScopeService.expenseBranch('e', user);
  const expenseCompany = companyId
    ? viaBranch('(SELECT crx.branch_id FROM cash_registers crx WHERE crx.id = e.register_id)')
    : { clause: '1 = 1', params: [] as string[] };
  const register = DashboardQueryScopeService.branch('cr', user);
  const registerCompany = companyId ? viaBranch('cr.branch_id') : { clause: '1 = 1', params: [] as string[] };
  const warehouse = DashboardQueryScopeService.warehouseBranch('w', user);
  const warehouseCompany = companyId ? co('w.company_id = ?') : { clause: '1 = 1', params: [] as string[] };
  const companyParams = [...sales.params, ...salesCompany.params];
  const salesWhere = `${sales.clause} AND ${salesCompany.clause}`;
  const revenue = scalar(db.exec(
    `SELECT COALESCE(SUM(si.subtotal - si.discount_amount + si.shipping_cost + COALESCE(si.extra_fees,0)),0) / 100.0 FROM sales_invoices si WHERE si.date BETWEEN ? AND ? AND si.invoice_status != 'VOID' AND ${salesWhere}`,
    [from, to, ...companyParams]
  ));
  const expenses = scalar(db.exec(
    `SELECT COALESCE(SUM(e.amount),0) / 100.0 FROM expenses e WHERE e.date BETWEEN ? AND ? AND ${expense.clause} AND ${expenseCompany.clause}`,
    [from, to, ...expense.params, ...expenseCompany.params]
  ));
  const grossProfit = scalar(db.exec(
    `SELECT COALESCE(SUM(si.gross_profit),0) / 100.0 FROM sales_invoices si WHERE si.date BETWEEN ? AND ? AND si.invoice_status != 'VOID' AND ${salesWhere}`,
    [from, to, ...companyParams]
  ));
  const shipping = scalar(db.exec(
    `SELECT COALESCE(SUM(si.shipping_cost),0) / 100.0 FROM sales_invoices si WHERE si.date BETWEEN ? AND ? AND si.invoice_status != 'VOID' AND ${salesWhere}`,
    [from, to, ...companyParams]
  ));
  const receivables = scalar(db.exec(
    `SELECT COALESCE(SUM(si.remaining_amount),0) / 100.0 FROM sales_invoices si WHERE si.remaining_amount > 1 AND si.invoice_status != 'VOID' AND ${salesWhere}`,
    companyParams
  ));
  const payables = scalar(db.exec(
    `SELECT COALESCE(SUM(pi.remaining_amount),0) / 100.0 FROM purchase_invoices pi WHERE pi.remaining_amount > 1 AND ${purchase.clause} AND ${purchaseCompany.clause}`,
    [...purchase.params, ...purchaseCompany.params]
  ));
  const cash = scalar(db.exec(
    `SELECT COALESCE(SUM(cr.current_balance) / 100.0,0) FROM cash_registers cr WHERE cr.is_active = 1 AND ${register.clause} AND ${registerCompany.clause}`,
    [...register.params, ...registerCompany.params]
  ));
  const inventory = scalar(db.exec(
    `SELECT COALESCE(SUM(ws.quantity_m2 * p.cost_price),0) / 100.0 FROM warehouse_stock ws JOIN products p ON p.id = ws.product_id JOIN warehouses w ON w.id = ws.warehouse_id WHERE ${warehouse.clause} AND ${warehouseCompany.clause}`,
    [...warehouse.params, ...warehouseCompany.params]
  ));
  return {
    totalRevenue: revenue,
    totalExpenses: expenses,
    netProfit: grossProfit + shipping - expenses,
    totalReceivables: receivables,
    totalPayables: payables,
    cashBalance: cash,
    inventoryValue: inventory,
  };
}
