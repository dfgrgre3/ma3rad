import { ReportCenterContext } from './context';
import type { ReportParams, ReportResult } from './types';
import { num, daysBetween } from './helpers';
import { round2 } from '../../finance/financials';

type Constructor<T = object> = new (...args: any[]) => T;

export function InventoryReports<TBase extends Constructor<ReportCenterContext>>(Base: TBase) {
  return class InventoryReports extends Base {
  public async inventoryBalances(): Promise<ReportResult> {
    const scope = this.tableScope(
      'br.id',
      'w.id',
    );
    const rows = await this.db.queryAsync<any>(`
      SELECT p.id AS productId, p.sku, p.name AS product, c.name AS category,
        w.name AS warehouse, ws.quantity_m2 AS quantity, ws.reserved_m2 AS reserved,
        (ws.quantity_m2 - ws.reserved_m2) AS available,
        COALESCE(p.cost_price, 0) / 100.0 AS unitCost,
        (ws.quantity_m2 * COALESCE(p.cost_price, 0)) / 100.0 AS stockValue,
        (ws.quantity_m2 * COALESCE(p.selling_price_m2, 0)) / 100.0 AS retailValue,
        COALESCE(p.min_stock_level, 0) AS minLevel
      FROM warehouse_stock ws
      JOIN products p ON p.id = ws.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      JOIN warehouses w ON w.id = ws.warehouse_id
      LEFT JOIN branches br ON br.id = w.branch_id
      WHERE p.is_active = 1 AND ws.quantity_m2 > 0 AND ${scope.clause}
      ORDER BY stockValue DESC
    `, scope.params);
    const result = rows.map((row) => ({
      ...row,
      quantity: round2(num(row.quantity)),
      reserved: round2(num(row.reserved)),
      available: round2(num(row.available)),
      stockValue: round2(num(row.stockValue)),
      retailValue: round2(num(row.retailValue)),
      status: num(row.available) <= num(row.minLevel) ? 'تحت حد الطلب' : 'متاح',
    }));
    return {
      kpis: [
        { label: 'قيمة المخزون بالتكلفة', value: round2(result.reduce((total, row) => total + row.stockValue, 0)), tone: 'success' },
        { label: 'القيمة البيعية', value: round2(result.reduce((total, row) => total + row.retailValue, 0)), tone: 'info' },
        { label: 'أصناف تحت الحد', value: result.filter((row) => row.status !== 'متاح').length, tone: 'danger' },
        { label: 'إجمالي الكمية', value: round2(result.reduce((total, row) => total + row.quantity, 0)), tone: 'neutral' },
      ],
      columns: [
        { key: 'product', label: 'الصنف' },
        { key: 'sku', label: 'الكود' },
        { key: 'warehouse', label: 'المخزن' },
        { key: 'quantity', label: 'الرصيد (م²)', type: 'qty' },
        { key: 'reserved', label: 'المحجوز', type: 'qty' },
        { key: 'available', label: 'المتاح', type: 'qty' },
        { key: 'unitCost', label: 'تكلفة الوحدة', type: 'currency' },
        { key: 'stockValue', label: 'قيمة المخزون', type: 'currency' },
        { key: 'minLevel', label: 'حد الطلب', type: 'qty' },
        { key: 'status', label: 'الحالة', type: 'badge' },
      ],
      rows: result,
    };
  }
  public async slowMoving({ from, to }: ReportParams): Promise<ReportResult> {
    const scope = this.salesScope();
    const stockScope = this.tableScope('w.branch_id');
    const days = Math.max(1, daysBetween(from, to));
    const rows = await this.db.queryAsync<any>(`
      SELECT p.id AS productId, p.sku, p.name AS product,
        w.name AS warehouse, ws.quantity_m2 AS quantity,
        (ws.quantity_m2 * COALESCE(p.cost_price, 0)) / 100.0 AS stockValue,
        COALESCE((
          SELECT MAX(si.date) FROM sales_invoice_items sii
          JOIN sales_invoices si ON si.id = sii.invoice_id
          WHERE sii.product_id = p.id AND si.invoice_status != 'VOID' AND ${scope.clause}
        ), '') AS lastSaleDate,
        COALESCE((
          SELECT SUM(sii.quantity_m2) FROM sales_invoice_items sii
          JOIN sales_invoices si ON si.id = sii.invoice_id
          WHERE sii.product_id = p.id AND si.date >= ? AND si.date <= ? AND si.invoice_status != 'VOID' AND ${scope.clause}
        ), 0) AS soldInPeriod
      FROM warehouse_stock ws
      JOIN products p ON p.id = ws.product_id
      JOIN warehouses w ON w.id = ws.warehouse_id
      WHERE ws.quantity_m2 > 0 AND p.is_active = 1 AND ${stockScope.clause}
      ORDER BY stockValue DESC
    `, [...scope.params, from, to, ...scope.params, ...stockScope.params]);
    const result = rows.map((row) => {
      const quantity = num(row.quantity);
      const sold = num(row.soldInPeriod);
      const daily = sold / days;
      const coverage = daily > 0 ? Math.round(quantity / daily) : null;
      const lastSale = row.lastSaleDate || '';
      const daysSinceLast = lastSale ? daysBetween(lastSale, to) : null;
      return {
        sku: row.sku,
        product: row.product,
        warehouse: row.warehouse,
        quantity: round2(quantity),
        stockValue: round2(num(row.stockValue)),
        lastSaleDate: lastSale,
        daysSinceLast,
        coverage,
        status: daily === 0 ? 'راكد' : coverage !== null && coverage > 120 ? 'بطيء' : 'نشط',
      };
    }).sort((a, b) => b.stockValue - a.stockValue);
    return {
      kpis: [
        { label: 'قيمة المخزون البطيء', value: round2(result.filter((row) => row.status !== 'نشط').reduce((total, row) => total + row.stockValue, 0)), tone: 'danger' },
        { label: 'أصناف راكدة', value: result.filter((row) => row.status === 'راكد').length, tone: 'danger' },
        { label: 'أصناف بطيئة', value: result.filter((row) => row.status === 'بطيء').length, tone: 'warning' },
        { label: 'رأس المال المعرض', value: round2(result.reduce((total, row) => total + row.stockValue, 0)), tone: 'info' },
      ],
      columns: [
        { key: 'product', label: 'الصنف' },
        { key: 'sku', label: 'الكود' },
        { key: 'warehouse', label: 'المخزن' },
        { key: 'quantity', label: 'الرصيد', type: 'qty' },
        { key: 'stockValue', label: 'قيمة الرصيد', type: 'currency' },
        { key: 'lastSaleDate', label: 'آخر بيع', type: 'date' },
        { key: 'daysSinceLast', label: 'أيام منذ آخر بيع', type: 'number' },
        { key: 'coverage', label: 'أيام التغطية', type: 'number' },
        { key: 'status', label: 'التصنيف', type: 'badge' },
      ],
      rows: result,
    };
  }

  /** Stock exception flags: below-min, expired/expiring, QC-held and reserved (page 80). */
  public async inventoryAvailability({ to }: ReportParams): Promise<ReportResult> {
    const stockScope = this.tableScope('w.branch_id');
    const flags: Array<{ kind: string; product: string; sku: string; warehouse: string; quantity: number; detail: string; severity: string }> = [];

    const lowRows = await this.db.queryAsync<any>(`
      SELECT p.sku, p.name AS product, w.name AS warehouse,
        ws.quantity_m2 AS quantity, ws.reserved_m2 AS reserved,
        (ws.quantity_m2 - ws.reserved_m2) AS available, COALESCE(p.min_stock_level,0) AS minLevel
      FROM warehouse_stock ws
      JOIN products p ON p.id = ws.product_id
      JOIN warehouses w ON w.id = ws.warehouse_id
      WHERE p.is_active = 1 AND ${stockScope.clause}
        AND ((ws.quantity_m2 - ws.reserved_m2) <= COALESCE(p.min_stock_level,0) OR ws.quantity_m2 <= 0)`,
      stockScope.params);
    for (const row of lowRows) {
      flags.push({
        kind: num(row.quantity) <= 0 ? 'نافص' : 'تحت حد الطلب',
        product: row.product, sku: row.sku || '—', warehouse: row.warehouse,
        quantity: round2(num(row.available)),
        detail: `متاح ${round2(num(row.available))} / حد الطلب ${num(row.minLevel)}`,
        severity: num(row.quantity) <= 0 ? 'حرج' : 'تحذير',
      });
    }

    const expiryRows = await this.db.queryAsync<any>(`
      SELECT p.sku, p.name AS product, COALESCE(w.name, '—') AS warehouse,
        el.quantity_remaining AS quantity, el.expiry_date AS expiryDate, el.lot_number AS lotNumber,
        COALESCE(p.expiry_alert_days, 30) AS alertDays
      FROM product_expiry_lots el
      JOIN products p ON p.id = el.product_id
      LEFT JOIN warehouses w ON w.id = el.warehouse_id
      WHERE el.quantity_remaining > 0.001 AND el.expiry_date <= date(?, '+' || COALESCE(p.expiry_alert_days,30) || ' days')
        AND ${stockScope.clause}`,
      [to, ...stockScope.params]);
    for (const row of expiryRows) {
      const expired = String(row.expiryDate) < to;
      flags.push({
        kind: expired ? 'منتهي الصلاحية' : 'قارب الانتهاء',
        product: row.product, sku: row.sku || '—', warehouse: row.warehouse,
        quantity: round2(num(row.quantity)),
        detail: `دفعة ${row.lotNumber || '—'} — ينتهي ${row.expiryDate}`,
        severity: expired ? 'حرج' : 'تحذير',
      });
    }

    const holdRows = await this.db.queryAsync<any>(`
      SELECT p.sku, p.name AS product, COALESCE(w.name,'—') AS warehouse,
        SUM(h.quantity) AS quantity, h.reason
      FROM qms_batch_holds h
      JOIN products p ON p.id = h.product_id
      LEFT JOIN warehouses w ON w.id = h.warehouse_id
      WHERE h.status = 'HELD' AND ${stockScope.clause}
      GROUP BY h.product_id, h.warehouse_id, h.reason`,
      stockScope.params);
    for (const row of holdRows) {
      flags.push({
        kind: 'تحت فحص الجودة',
        product: row.product, sku: row.sku || '—', warehouse: row.warehouse,
        quantity: round2(num(row.quantity)),
        detail: `سبب الحجز: ${row.reason}`,
        severity: 'تحذير',
      });
    }

    const reservedRows = await this.db.queryAsync<any>(`
      SELECT p.sku, p.name AS product, w.name AS warehouse, ws.reserved_m2 AS reserved
      FROM warehouse_stock ws
      JOIN products p ON p.id = ws.product_id
      JOIN warehouses w ON w.id = ws.warehouse_id
      WHERE ws.reserved_m2 > 0.001 AND p.is_active = 1 AND ${stockScope.clause}`,
      stockScope.params);
    for (const row of reservedRows) {
      flags.push({
        kind: 'محجوز',
        product: row.product, sku: row.sku || '—', warehouse: row.warehouse,
        quantity: round2(num(row.reserved)),
        detail: `كمية محجوزة لأوامر/حجوزات نشطة`,
        severity: 'معلومة',
      });
    }

    const severityRank: Record<string, number> = { 'حرج': 0, 'تحذير': 1, 'معلومة': 2 };
    const result = flags.sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || a.kind.localeCompare(b.kind));
    return {
      kpis: [
        { label: 'بنود تحتاج انتباه', value: result.length, tone: result.some((f) => f.severity === 'حرج') ? 'danger' : 'warning' },
        { label: 'نافص/تحت الحد', value: result.filter((f) => f.kind === 'نافص' || f.kind === 'تحت حد الطلب').length, tone: 'danger' },
        { label: 'صلاحية', value: result.filter((f) => f.kind.includes('الصلاحية')).length, tone: 'warning' },
        { label: 'تحت فحص الجودة', value: result.filter((f) => f.kind === 'تحت فحص الجودة').length, tone: 'info' },
        { label: 'محجوز', value: result.filter((f) => f.kind === 'محجوز').length, tone: 'neutral' },
      ],
      columns: [
        { key: 'kind', label: 'الحالة', type: 'badge' },
        { key: 'product', label: 'الصنف' },
        { key: 'sku', label: 'الكود' },
        { key: 'warehouse', label: 'المخزن' },
        { key: 'quantity', label: 'الكمية', type: 'qty', align: 'end' as const },
        { key: 'detail', label: 'التفاصيل' },
        { key: 'severity', label: 'الأولوية', type: 'badge' },
      ],
      rows: result,
      notes: ['يجمع: الناقص/تحت حد الطلب، دفعات الصلاحية المنتهية أو القريبة، حجز الجودة (QMS)، والكميات المحجوزة.'],
    };
  }

  /** Inventory turnover: period sales vs on-hand stock per product (page 80). */
  public async inventoryTurnover({ from, to }: ReportParams): Promise<ReportResult> {
    const salesScope = this.salesScope();
    const stockScope = this.tableScope('w.branch_id');
    const days = Math.max(1, daysBetween(from, to));
    const rows = await this.db.queryAsync<any>(`
      SELECT p.id AS productId, p.sku, p.name AS product,
        SUM(ws.quantity_m2) AS onHand, SUM(ws.quantity_m2 * COALESCE(p.cost_price,0)) / 100.0 AS stockValue,
        (SELECT COALESCE(SUM(sii.quantity_m2),0) FROM sales_invoice_items sii
          JOIN sales_invoices si ON si.id = sii.invoice_id
          WHERE sii.product_id = p.id AND si.date >= ? AND si.date <= ?
            AND si.invoice_status != 'VOID' AND ${salesScope.clause}) AS soldQty,
        (SELECT COALESCE(SUM(sii.quantity_m2 * sii.unit_cost),0) FROM sales_invoice_items sii
          JOIN sales_invoices si ON si.id = sii.invoice_id
          WHERE sii.product_id = p.id AND si.date >= ? AND si.date <= ?
            AND si.invoice_status != 'VOID' AND ${salesScope.clause}) / 100.0 AS cogs
      FROM warehouse_stock ws
      JOIN products p ON p.id = ws.product_id
      JOIN warehouses w ON w.id = ws.warehouse_id
      WHERE p.is_active = 1 AND ${stockScope.clause}
      GROUP BY p.id
      HAVING SUM(ws.quantity_m2) > 0 OR cogs > 0
      ORDER BY cogs DESC`,
      [from, to, ...salesScope.params, from, to, ...salesScope.params, ...stockScope.params]);

    const result = rows.map((row) => {
      const onHand = num(row.onHand);
      const sold = num(row.soldQty);
      const cogs = num(row.cogs);
      const avgDaily = sold / days;
      const coverageDays = avgDaily > 0 ? Math.round(onHand / avgDaily) : null;
      const stockCost = num(row.stockValue);
      const turnoverRatio = stockCost > 0 && days > 0 ? round2((cogs / stockCost) * (365 / days)) : null;
      return {
        sku: row.sku, product: row.product,
        onHand: round2(onHand), soldQty: round2(sold), cogs: round2(cogs),
        stockValue: round2(stockCost),
        avgDailySales: round2(avgDaily),
        coverageDays,
        turnoverPerYear: turnoverRatio,
        status: sold === 0 ? 'لا مبيعات' : coverageDays !== null && coverageDays > 180 ? 'راكد' : 'نشط',
      };
    });
    return {
      kpis: [
        { label: 'أصناف مبيعة', value: result.filter((r) => r.soldQty > 0).length, tone: 'info' },
        { label: 'أصناف راكدة', value: result.filter((r) => r.status === 'راكد').length, tone: 'danger' },
        { label: 'قيمة المخزون المتداولة', value: round2(result.reduce((t, r) => t + r.stockValue, 0)), tone: 'success' },
        { label: 'تكلفة البضاعة المباعة', value: round2(result.reduce((t, r) => t + r.cogs, 0)), tone: 'warning' },
      ],
      columns: [
        { key: 'product', label: 'الصنف' },
        { key: 'sku', label: 'الكود' },
        { key: 'onHand', label: 'الرصيد الحالي', type: 'qty', align: 'end' as const },
        { key: 'soldQty', label: 'المبيعات (فترة)', type: 'qty', align: 'end' as const },
        { key: 'cogs', label: 'تكلفة المبيعات', type: 'currency', align: 'end' as const },
        { key: 'stockValue', label: 'قيمة المخزون', type: 'currency', align: 'end' as const },
        { key: 'avgDailySales', label: 'متوسط البيع/يوم', type: 'qty', align: 'end' as const },
        { key: 'coverageDays', label: 'أيام التغطية', type: 'number', align: 'end' as const },
        { key: 'turnoverPerYear', label: 'دوران سنوي ×', type: 'number', align: 'end' as const },
        { key: 'status', label: 'الحالة', type: 'badge' },
      ],
      rows: result,
      notes: ['الدوران السنوي = (تكلفة المبيعات / قيمة المخزون) × (365 / أيام الفترة). الرصيد لقطة حالية — للأثر التاريخي راجع حركة الأصناف.'],
    };
  }
  };
}
