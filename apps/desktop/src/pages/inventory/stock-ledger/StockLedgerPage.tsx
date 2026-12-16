import React, { useState, useEffect } from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { BookOpen, Search, Download } from 'lucide-react';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { format } from 'date-fns';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { exportToExcel } from '../../../utils/export/export';
import { STOCK_LEDGER_BALANCE_AMOUNT } from './stockLedgerBalance';
import { StockLedgerMovementPolicy } from '../../../services/domains/inventory/StockLedgerMovementPolicy';
import { LoadingState, EmptyState } from '../../../components/ui/StateViews';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../config/productsActivityCopy';

interface LedgerEntry {
  id: string;
  date: string;
  product: string;
  productType: 'CERAMIC' | 'GENERAL';
  baseUnit: string;
  customUnit?: string;
  warehouse: string;
  type: string;
  qtyIn: number;
  qtyOut: number;
  qtyLoss: number;
  previousBalance: number;
  balance: number;
  ref: string;
  user: string;
  notes: string;
}

const TYPE_COLORS: Record<string, string> = {
  PURCHASE: 'text-success', SALE: 'text-primary', PURCHASE_RETURN: 'text-warning',
  SALES_RETURN: 'text-primary', RETURN_IN: 'text-primary', RETURN_OUT: 'text-warning',
  TRANSFER_IN: 'text-success', TRANSFER_OUT: 'text-warning', ADJUSTMENT_ADD: 'text-success',
  ADJUSTMENT_SUB: 'text-warning', ADJUSTMENT: 'text-warning', OPENING_BALANCE: 'text-muted',
  STOCK_COUNT: 'text-primary', DAMAGE: 'text-danger', VOID: 'text-muted',
};

const branchAccess = new BranchAccessService();

export const StockLedgerPage: React.FC = () => {
  const pc = useProductsActivityCopy();
  const tpl = (t: string, vars: Record<string, string | number>) => prodTpl(t, vars);
  const typeLabels: Record<string, string> = {
    PURCHASE: pc.ledgerTypePurchase, SALE: pc.ledgerTypeSale,
    PURCHASE_RETURN: pc.ledgerTypePurchaseReturn, SALES_RETURN: pc.ledgerTypeSalesReturn,
    RETURN_IN: pc.ledgerTypeReturnIn, RETURN_OUT: pc.ledgerTypeReturnOut,
    TRANSFER_IN: pc.ledgerTypeTransferIn, TRANSFER_OUT: pc.ledgerTypeTransferOut,
    ADJUSTMENT_ADD: pc.ledgerTypeAdjustAdd, ADJUSTMENT_SUB: pc.ledgerTypeAdjustSub,
    ADJUSTMENT: pc.ledgerTypeAdjust, OPENING_BALANCE: pc.ledgerTypeOpening,
    STOCK_COUNT: pc.ledgerTypeStockCount, DAMAGE: pc.ledgerTypeDamage, VOID: pc.ledgerTypeVoid,
  };
  const can = usePermission();
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [warehouses, setWarehouses] = useState<{ id: string; name: string }[]>([]);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;

  useEffect(() => {
    try {
      const scope = branchAccess.warehouseBranchScope('w');
      const wRows = DatabaseManager.getInstance().query<{ id: string; name: string }>(
        `SELECT w.id, w.name FROM warehouses w
         WHERE w.is_active = 1 AND ${scope.clause} ORDER BY w.name`,
        scope.params
      );
      setWarehouses(wRows);
    } catch (e) { console.error(e); }
  }, []);

  useEffect(() => {
    setPage(1);
    loadData();
  }, [search, typeFilter, warehouseFilter, fromDate, toDate]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadData = () => {
    setLoading(true);
    try {
      const scope = branchAccess.warehouseBranchScope('w');
      let sql = `
        WITH balances AS (
          SELECT it.id,
                 COALESCE(SUM(${STOCK_LEDGER_BALANCE_AMOUNT}) OVER (
                   PARTITION BY it.product_id, it.warehouse_id
                   ORDER BY it.created_at ASC, it.rowid ASC
                   ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                 ), 0) AS previous_balance,
                 SUM(${STOCK_LEDGER_BALANCE_AMOUNT}) OVER (
                   PARTITION BY it.product_id, it.warehouse_id
                   ORDER BY it.created_at ASC, it.rowid ASC
                   ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                 ) AS balance
          FROM inventory_transactions it
          JOIN warehouses w ON w.id = it.warehouse_id
          WHERE ${scope.clause}
        )
        SELECT it.id, it.created_at as date, p.name as product,
               p.product_type AS productType, p.base_unit AS baseUnit, p.custom_unit AS customUnit,
               w.name as warehouse, it.type,
               ${StockLedgerMovementPolicy.qtyInSql} as qtyIn,
               ${StockLedgerMovementPolicy.qtyOutSql} as qtyOut,
               ${StockLedgerMovementPolicy.qtyLossSql} as qtyLoss,
               b.previous_balance AS previousBalance,
               b.balance AS balance,
               COALESCE(si.invoice_number, pi.invoice_number,
                        sr.original_invoice_number, pr.original_invoice_number,
                        sr.return_number, pr.return_number, st.transfer_number, sc.count_number,
                        sa.adjustment_number, it.transaction_number, it.reference_id, '') as ref,
               COALESCE(u.full_name,'النظام') as user,
               COALESCE(it.notes,'') as notes
        FROM inventory_transactions it
        JOIN products p ON p.id = it.product_id
        JOIN warehouses w ON w.id = it.warehouse_id
        JOIN balances b ON b.id = it.id
        LEFT JOIN users u ON u.id = it.performed_by
        LEFT JOIN sales_invoices si
          ON si.id = it.reference_id AND it.reference_type IN ('INVOICE', 'SALES_INVOICE')
        LEFT JOIN purchase_invoices pi
          ON pi.id = it.reference_id AND it.reference_type IN ('PURCHASE', 'PURCHASE_INVOICE')
        LEFT JOIN sales_returns sr
          ON sr.id = it.reference_id AND it.reference_type = 'SALES_RETURN'
        LEFT JOIN purchase_returns pr
          ON pr.id = it.reference_id AND it.reference_type = 'PURCHASE_RETURN'
        LEFT JOIN stock_transfers st
          ON st.id = it.reference_id AND it.reference_type = 'TRANSFER'
        LEFT JOIN stock_counts sc
          ON sc.id = it.reference_id AND it.reference_type = 'STOCK_COUNT'
        LEFT JOIN stock_adjustments sa
          ON sa.id = it.reference_id
        WHERE 1=1 AND ${scope.clause}
      `;
      const params: string[] = [...scope.params];
      params.push(...scope.params);

      if (search) {
        sql += ` AND (p.name LIKE ? OR it.transaction_number LIKE ? OR it.reference_id LIKE ?
                      OR si.invoice_number LIKE ? OR pi.invoice_number LIKE ?
                      OR sr.return_number LIKE ? OR pr.return_number LIKE ?
                      OR sr.original_invoice_number LIKE ? OR pr.original_invoice_number LIKE ?
                      OR st.transfer_number LIKE ? OR sc.count_number LIKE ?
                      OR sa.adjustment_number LIKE ?)`;
        params.push(...Array(12).fill(`%${search}%`));
      }
      if (typeFilter) {
        sql += ` AND it.type = ?`;
        params.push(typeFilter);
      }
      if (warehouseFilter) {
        sql += ` AND it.warehouse_id = ?`;
        params.push(warehouseFilter);
      }
      if (fromDate) {
        sql += ` AND date(it.created_at) >= date(?)`;
        params.push(fromDate);
      }
      if (toDate) {
        sql += ` AND date(it.created_at) <= date(?)`;
        params.push(toDate);
      }

      sql += ` ORDER BY it.created_at DESC, it.rowid DESC`;

      const rows = DatabaseManager.getInstance().query<{
        id: string;
        date: string;
        product: string;
        productType: 'CERAMIC' | 'GENERAL';
        baseUnit: string;
        customUnit?: string;
        warehouse: string;
        type: string;
        qtyIn: number;
        qtyOut: number;
        qtyLoss: number;
        previousBalance: number;
        balance: number;
        ref: string;
        user: string;
        notes: string;
      }>(sql, params);
      const data: LedgerEntry[] = rows.map(r => ({
        id: r.id,
        date: format(new Date(r.date), 'dd/MM/yyyy HH:mm'),
        product: r.product,
        productType: r.productType,
        baseUnit: r.baseUnit,
        customUnit: r.customUnit,
        warehouse: r.warehouse,
        type: r.type,
        qtyIn: r.qtyIn || 0,
        qtyOut: r.qtyOut || 0,
        qtyLoss: r.qtyLoss || 0,
        previousBalance: r.previousBalance || 0,
        balance: r.balance || 0,
        ref: r.ref,
        user: r.user,
        notes: r.notes,
      }));

      setEntries(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const paginated = entries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const totalPages = Math.ceil(entries.length / PAGE_SIZE);

  const exportLedger = () => {
    exportToExcel({
      title: pc.ledgerExportTitle,
      subtitle: [
        warehouses.find((w) => w.id === warehouseFilter)?.name ?? pc.trfAllWarehouses,
        fromDate && tpl(pc.ledgerExportFromTemplate, { date: fromDate }),
        toDate && tpl(pc.ledgerExportToTemplate, { date: toDate }),
        tpl(pc.ledgerMovementsTemplate, { count: entries.length }),
      ].filter(Boolean).join(' · '),
      fileName: 'stock-ledger',
      permission: 'inventory.export',
      columns: [
        { key: 'date', label: pc.ledgerColDate },
        { key: 'product', label: pc.ledgerColProduct },
        { key: 'warehouse', label: pc.ledgerColWarehouse },
        { key: 'type', label: pc.ledgerColType },
        { key: 'qtyIn', label: pc.ledgerColIn },
        { key: 'qtyOut', label: pc.ledgerColOut },
        { key: 'qtyLoss', label: pc.ledgerColLoss },
        { key: 'previousBalance', label: pc.ledgerColPrev },
        { key: 'balance', label: pc.ledgerColBalance },
        { key: 'ref', label: pc.ledgerColRef },
        { key: 'user', label: pc.ledgerColUser },
        { key: 'notes', label: pc.ledgerColNotes },
      ],
      rows: entries.map((entry) => ({
        ...entry,
        type: typeLabels[entry.type] ?? entry.type,
        previousBalance: formatProductQuantity(entry.previousBalance, entry as any),
        balance: formatProductQuantity(entry.balance, entry as any),
      })),
    });
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <div className="bg-surface border-b border-line px-6 pt-4">
        <PageHeader
          icon={<BookOpen className="w-5 h-5" />}
          title={pc.ledgerTitle}
          meta={<span className="text-xs bg-primary/20 text-primary px-2 py-0.5 rounded-full font-bold">
            {tpl(pc.ledgerMovementsTemplate, { count: entries.length })}
          </span>}
          actions={
            <ActivityGate element="export"><button
              type="button"
              onClick={exportLedger}
              disabled={!entries.length || !can('inventory.export')}
              title={can('inventory.export') ? pc.ledgerExportOkTitle : pc.ledgerExportNoPermTitle}
              className="flex items-center gap-1.5 px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-lg text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {pc.ledgerExportBtn}
            </button></ActivityGate>
          }
        />
      </div>

      {/* Filters */}
      <div className="bg-surface border-b border-line px-6 py-3 flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={pc.ledgerSearchPlaceholder}
            className="ui-input w-full pr-9"
          />
        </div>

        <select
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
          className="px-3 py-2 bg-surface-sunken text-sm text-ink rounded-lg border border-line-strong focus:border-primary focus:outline-none"
        >
          <option value="">{pc.ledgerAllTypes}</option>
          {Object.entries(typeLabels).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>

        <select
          value={warehouseFilter}
          onChange={e => setWarehouseFilter(e.target.value)}
          className="px-3 py-2 bg-surface-sunken text-sm text-ink rounded-lg border border-line-strong focus:border-primary focus:outline-none"
        >
          <option value="">{pc.trfAllWarehouses}</option>
          {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>

        <label className="flex items-center gap-2 text-xs text-muted">
          {pc.ledgerFromLabel}
          <input
            type="date"
            value={fromDate}
            onChange={e => setFromDate(e.target.value)}
            aria-label={pc.trfFromDate}
            className="px-2 py-2 bg-surface-sunken text-sm text-ink rounded-lg border border-line-strong focus:border-primary focus:outline-none"
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-muted">
          {pc.ledgerToLabel}
          <input
            type="date"
            value={toDate}
            onChange={e => setToDate(e.target.value)}
            aria-label={pc.trfToDate}
            className="px-2 py-2 bg-surface-sunken text-sm text-ink rounded-lg border border-line-strong focus:border-primary focus:outline-none"
          />
        </label>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        {loading ? (
<LoadingState compact />
        ) : paginated.length === 0 ? (
<EmptyState icon={BookOpen} title={pc.ledgerEmpty} />
        ) : (
          <DataTable
            ariaLabel={pc.ledgerTableAria}
            rows={paginated}
            rowKey={(r: any) => String(r.id)}
            minWidth={1250}
            stickyHeader
            tableClassName="text-xs"
            columns={[
              { key: 'date', header: pc.ledgerColDate, render: (r: any) => <span className="whitespace-nowrap font-mono text-muted">{r.date}</span> },
              { key: 'product', header: pc.ledgerColProduct, render: (r: any) => <span className="block max-w-[200px] truncate font-medium text-ink">{r.product}</span> },
              { key: 'wh', header: pc.ledgerColWarehouse, render: (r: any) => <span className="text-ink">{r.warehouse}</span> },
              {
                key: 'type', header: pc.ledgerColType,
                render: (r: any) => {
                  const color = TYPE_COLORS[r.type] ?? 'text-muted';
                  return <span className={`font-bold ${color}`}>{typeLabels[r.type] ?? r.type}</span>;
                },
              },
              { key: 'in', header: pc.ledgerColIn, render: (r: any) => <span className="font-bold text-success">{r.qtyIn > 0 ? `+${formatProductQuantity(r.qtyIn, r)}` : '—'}</span> },
              { key: 'out', header: pc.ledgerColOut, render: (r: any) => <span className="font-bold text-danger">{r.qtyOut > 0 ? `-${formatProductQuantity(r.qtyOut, r)}` : '—'}</span> },
              { key: 'loss', header: pc.ledgerColLoss, render: (r: any) => <span className="font-bold text-warning">{r.qtyLoss > 0 ? `-${formatProductQuantity(r.qtyLoss, r)}` : '—'}</span> },
              { key: 'prev', header: pc.ledgerColPrev, render: (r: any) => <span className="font-bold text-ink">{formatProductQuantity(r.previousBalance, r)}</span> },
              { key: 'balance', header: pc.ledgerColBalance, render: (r: any) => <span className="font-bold text-ink">{formatProductQuantity(r.balance, r)}</span> },
              { key: 'ref', header: pc.ledgerColRef, render: (r: any) => <span className="font-mono text-muted">{r.ref || '—'}</span> },
              { key: 'user', header: pc.ledgerColUser, render: (r: any) => <span className="text-muted">{r.user}</span> },
            ]}
          />
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="bg-surface border-t border-line px-6 py-3 flex items-center justify-between">
          <span className="text-xs text-muted">
            {tpl(pc.ledgerPageTemplate, { page, total: totalPages, count: entries.length })}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-3 py-1.5 bg-surface-sunken text-ink rounded-lg text-xs disabled:opacity-40 hover:bg-surface-sunken transition"
            >
              {pc.ledgerPrevBtn}
            </button>
            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="px-3 py-1.5 bg-surface-sunken text-ink rounded-lg text-xs disabled:opacity-40 hover:bg-surface-sunken transition"
            >
              {pc.ledgerNextBtn}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
