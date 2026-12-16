import { ReportCenterContext } from './context';
import type { ReportParams, ReportResult } from './types';
import { num, dimensionLabel } from './helpers';
import { round2 } from '../../finance/financials';

type Constructor<T = object> = new (...args: any[]) => T;

export function PurchaseReports<TBase extends Constructor<ReportCenterContext>>(Base: TBase) {
  return class PurchaseReports extends Base {
  public async purchaseAnalysis(params: ReportParams): Promise<ReportResult> {
    const dimension = params.dimension || 'supplier';
    const scope = this.purchaseScope();
    const rows = await this.db.queryAsync<any>(`
      SELECT pi.date, COALESCE(s.name, 'بدون مورد') AS supplier,
        COALESCE(w.name, 'بدون مخزن') AS warehouse, p.name AS product,
        pii.quantity_m2 AS quantity, pii.total_cost / 100.0 AS amount, 0 AS isReturn
      FROM purchase_invoice_items pii
      JOIN purchase_invoices pi ON pi.id = pii.purchase_id
      JOIN products p ON p.id = pii.product_id
      LEFT JOIN suppliers s ON s.id = pi.supplier_id
      LEFT JOIN warehouses w ON w.id = pi.warehouse_id
      WHERE pi.date >= ? AND pi.date <= ? AND ${scope.clause}
      UNION ALL
      SELECT pr.date, COALESCE(s.name, 'بدون مورد'), COALESCE(w.name, 'بدون مخزن'), p.name,
        -pri.quantity_m2, -pri.total_refund / 100.0, 1
      FROM purchase_return_items pri
      JOIN purchase_returns pr ON pr.id = pri.return_id
      JOIN purchase_invoices pi ON pi.id = pr.original_purchase_id
      JOIN products p ON p.id = pri.product_id
      LEFT JOIN suppliers s ON s.id = pr.supplier_id
      LEFT JOIN warehouses w ON w.id = pr.warehouse_id
      WHERE pr.date >= ? AND pr.date <= ? AND ${scope.clause}
    `, [params.from, params.to, ...scope.params, params.from, params.to, ...scope.params]);
    const labelOf = (row: any): string => {
      if (dimension === 'warehouse') return row.warehouse;
      if (dimension === 'product') return row.product;
      return row.supplier;
    };
    const groups = new Map<string, { label: string; quantity: number; amount: number; returns: number }>();
    for (const row of rows) {
      const label = labelOf(row);
      const group = groups.get(label) || { label, quantity: 0, amount: 0, returns: 0 };
      group.quantity += num(row.quantity);
      group.amount += num(row.amount);
      if (row.isReturn) group.returns += Math.abs(num(row.amount));
      groups.set(label, group);
    }
    const result = Array.from(groups.values())
      .map((group) => ({
        label: group.label,
        quantity: round2(group.quantity),
        amount: round2(group.amount),
        returns: round2(group.returns),
        net: round2(group.amount - group.returns),
        averageCost: group.quantity ? round2(group.amount / group.quantity) : 0,
      }))
      .sort((a, b) => b.net - a.net);
    return {
      kpis: [
        { label: 'إجمالي المشتريات', value: round2(result.reduce((total, row) => total + row.amount, 0)), tone: 'warning' },
        { label: 'مرتجعات الشراء', value: round2(result.reduce((total, row) => total + row.returns, 0)), tone: 'danger' },
        { label: 'صافي المشتريات', value: round2(result.reduce((total, row) => total + row.net, 0)), tone: 'info' },
        { label: 'الكمية المشتراة', value: round2(result.reduce((total, row) => total + row.quantity, 0)), tone: 'neutral' },
      ],
      columns: [
        { key: 'label', label: dimensionLabel(dimension) },
        { key: 'quantity', label: 'الكمية (م²)', type: 'qty' },
        { key: 'amount', label: 'القيمة', type: 'currency' },
        { key: 'returns', label: 'المرتجعات', type: 'currency' },
        { key: 'net', label: 'الصافي', type: 'currency' },
        { key: 'averageCost', label: 'متوسط التكلفة', type: 'currency' },
      ],
      rows: result,
    };
  }
  public async supplierPrices({ from, to }: ReportParams): Promise<ReportResult> {
    const scope = this.purchaseScope();
    const rows = await this.db.queryAsync<any>(`
      SELECT p.id AS productId, p.name AS product, s.name AS supplier,
        MIN(pii.unit_cost) / 100.0 AS minPrice, MAX(pii.unit_cost) / 100.0 AS maxPrice,
        AVG(pii.unit_cost) / 100.0 AS avgPrice,
        (SELECT pii2.unit_cost / 100.0 FROM purchase_invoice_items pii2
          JOIN purchase_invoices pi2 ON pi2.id = pii2.purchase_id
          WHERE pii2.product_id = p.id AND pi2.supplier_id = s.id AND pi2.date <= ?
          ORDER BY pi2.date DESC, pii2.id DESC LIMIT 1) AS lastPrice,
        SUM(pii.quantity_m2) AS quantity, MAX(pi.date) AS lastPurchase
      FROM purchase_invoice_items pii
      JOIN purchase_invoices pi ON pi.id = pii.purchase_id
      JOIN products p ON p.id = pii.product_id
      JOIN suppliers s ON s.id = pi.supplier_id
      WHERE pi.date >= ? AND pi.date <= ? AND ${scope.clause}
      GROUP BY p.id, s.id
      ORDER BY p.name, avgPrice ASC
    `, [to, from, to, ...scope.params]);
    const best = new Map<string, number>();
    for (const row of rows) {
      const current = best.get(row.productId);
      if (current === undefined || num(row.avgPrice) < current) best.set(row.productId, num(row.avgPrice));
    }
    const result = rows.map((row) => ({
      product: row.product,
      supplier: row.supplier,
      minPrice: round2(num(row.minPrice)),
      maxPrice: round2(num(row.maxPrice)),
      avgPrice: round2(num(row.avgPrice)),
      lastPrice: round2(num(row.lastPrice)),
      quantity: round2(num(row.quantity)),
      lastPurchase: row.lastPurchase,
      cheapest: num(row.avgPrice) <= (best.get(row.productId) ?? Infinity),
      saving: round2(Math.max(0, num(row.maxPrice) - num(row.minPrice))),
    })).sort((a, b) => a.product.localeCompare(b.product) || a.avgPrice - b.avgPrice);
    return {
      kpis: [
        { label: 'أصناف مقارنة', value: best.size, tone: 'info' },
        { label: 'موردون', value: new Set(result.map((row) => row.supplier)).size, tone: 'neutral' },
        { label: 'فرق السعر المتاح', value: round2(result.reduce((total, row) => total + row.saving, 0)), hint: 'الفرق بين أعلى وأقل سعر لكل صنف', tone: 'success' },
      ],
      columns: [
        { key: 'product', label: 'الصنف' },
        { key: 'supplier', label: 'المورد' },
        { key: 'minPrice', label: 'أقل سعر', type: 'currency' },
        { key: 'avgPrice', label: 'متوسط السعر', type: 'currency' },
        { key: 'lastPrice', label: 'آخر سعر', type: 'currency' },
        { key: 'maxPrice', label: 'أعلى سعر', type: 'currency' },
        { key: 'quantity', label: 'الكمية', type: 'qty' },
        { key: 'saving', label: 'فرق السعر', type: 'currency' },
      ],
      rows: result,
    };
  }
  public async countVariance({ from, to }: ReportParams): Promise<ReportResult> {
    const scope = this.tableScope('w.branch_id');
    const rows = await this.db.queryAsync<any>(`
      SELECT sc.count_number AS countNumber, sc.date, w.name AS warehouse,
        p.name AS product, sci.system_quantity_m2 AS systemQty,
        sci.counted_quantity_m2 AS countedQty, sci.variance_m2 AS variance,
        sci.unit_cost / 100.0 AS unitCost, sci.variance_value / 100.0 AS varianceValue,
        sc.status
      FROM stock_count_items sci
      JOIN stock_counts sc ON sc.id = sci.count_id
      JOIN products p ON p.id = sci.product_id
      LEFT JOIN warehouses w ON w.id = sc.warehouse_id
      WHERE sc.date >= ? AND sc.date <= ? AND sc.status = 'POSTED' AND ABS(sci.variance_m2) > 0.001 AND ${scope.clause}
      ORDER BY ABS(sci.variance_value) DESC
    `, [from, to, ...scope.params]);
    const result = rows.map((row) => ({
      ...row,
      systemQty: round2(num(row.systemQty)),
      countedQty: round2(num(row.countedQty)),
      variance: round2(num(row.variance)),
      varianceValue: round2(num(row.varianceValue)),
      kind: num(row.variance) > 0 ? 'زيادة' : 'عجز',
    }));
    return {
      kpis: [
        { label: 'صافي فروقات الجرد', value: round2(result.reduce((total, row) => total + row.varianceValue, 0)), tone: 'warning' },
        { label: 'قيمة العجز', value: round2(result.filter((row) => num(row.variance) < 0).reduce((total, row) => total + Math.abs(num(row.varianceValue)), 0)), tone: 'danger' },
        { label: 'قيمة الزيادة', value: round2(result.filter((row) => num(row.variance) > 0).reduce((total, row) => total + num(row.varianceValue), 0)), tone: 'success' },
        { label: 'جلسات جرد', value: new Set(result.map((row) => row.countNumber)).size, tone: 'info' },
      ],
      columns: [
        { key: 'countNumber', label: 'رقم الجرد' },
        { key: 'date', label: 'التاريخ', type: 'date' },
        { key: 'warehouse', label: 'المخزن' },
        { key: 'product', label: 'الصنف' },
        { key: 'systemQty', label: 'رصيد النظام', type: 'qty' },
        { key: 'countedQty', label: 'الرصيد المعدود', type: 'qty' },
        { key: 'variance', label: 'الفرق', type: 'qty' },
        { key: 'varianceValue', label: 'قيمة الفرق', type: 'currency' },
        { key: 'kind', label: 'النوع', type: 'badge' },
      ],
      rows: result,
    };
  }

  /** Supplier scorecard: spend, fulfilment, delays and quality of receipts (page 81). */
  public async supplierScorecard({ from, to }: ReportParams): Promise<ReportResult> {
    const scope = this.purchaseScope();
    const actor = this.actor();
    const key = `supplier-scorecard:${this.cachePartition(actor)}:${from}:${to}`;
    return this.withCache(key, async () => {
      const pos = await this.db.queryAsync<any>(`
        SELECT po.id, po.order_number AS orderNumber, po.date, po.expected_date AS expectedDate,
               po.status, po.total_amount AS totalAmount, s.id AS supplierId, s.name AS supplier
        FROM purchase_orders po
        JOIN suppliers s ON s.id = po.supplier_id
        WHERE po.date >= ? AND po.date <= ? AND ${scope.clause}
        ORDER BY po.date DESC`,
        [from, to, ...scope.params]);

      const grns = pos.length > 0
        ? await this.db.queryAsync<any>(`
            SELECT grn.purchase_order_id AS poId, grn.date, grn.status,
                   grn.total_received_m2 AS received, grn.total_accepted_m2 AS accepted,
                   grn.total_damaged_m2 AS damaged, grn.total_shortage_m2 AS shortage
            FROM goods_receipt_notes grn
            WHERE grn.purchase_order_id IN (${pos.map(() => '?').join(',')})`,
            pos.map((p) => p.id))
        : [];
      const grnByPo = new Map<string, typeof grns>();
      for (const g of grns) {
        const list = grnByPo.get(g.poId) || [];
        list.push(g);
        grnByPo.set(g.poId, list);
      }

      interface Agg {
        supplier: string; pos: number; ordered: number; receivedPos: number; openPos: number;
        cancelledPos: number; grns: number; rejectedGrns: number;
        receivedQty: number; acceptedQty: number; damagedQty: number; shortageQty: number;
        delayDays: number[]; spend: number;
      }
      const map = new Map<string, Agg>();
      for (const po of pos) {
        const key2 = po.supplierId;
        const a: Agg = map.get(key2) || {
          supplier: po.supplier, pos: 0, ordered: 0, receivedPos: 0, openPos: 0,
          cancelledPos: 0, grns: 0, rejectedGrns: 0,
          receivedQty: 0, acceptedQty: 0, damagedQty: 0, shortageQty: 0,
          delayDays: [], spend: 0,
        };
        a.pos += 1;
        a.ordered += num(po.totalAmount);
        a.spend += ['RECEIVED', 'PARTIAL'].includes(po.status) ? num(po.totalAmount) : 0;
        if (po.status === 'RECEIVED') a.receivedPos += 1;
        else if (po.status === 'PARTIAL') a.receivedPos += 0.5;
        else if (['DRAFT', 'SENT', 'CONFIRMED'].includes(po.status)) a.openPos += 1;
        else if (po.status === 'CANCELLED') a.cancelledPos += 1;

        const list = grnByPo.get(po.id) || [];
        a.grns += list.length;
        a.rejectedGrns += list.filter((g) => g.status === 'REJECTED').length;
        for (const g of list) {
          a.receivedQty += num(g.received);
          a.acceptedQty += num(g.accepted);
          a.damagedQty += num(g.damaged);
          a.shortageQty += num(g.shortage);
          if (po.expectedDate && g.date) {
            const diff = Math.round((new Date(String(g.date)).getTime() - new Date(String(po.expectedDate)).getTime()) / 86400000);
            a.delayDays.push(diff);
          }
        }
        map.set(key2, a);
      }

      const rows = [...map.values()].map((a) => {
        const avgDelay = a.delayDays.length
          ? Math.round((a.delayDays.reduce((s, d) => s + d, 0) / a.delayDays.length) * 10) / 10
          : null;
        const fulfilment = a.pos > 0 ? Math.round((a.receivedPos / a.pos) * 1000) / 10 : null;
        const quality = a.receivedQty > 0
          ? Math.round((a.acceptedQty / a.receivedQty) * 1000) / 10
          : null;
        const lateRate = a.delayDays.length
          ? Math.round((a.delayDays.filter((d) => d > 0).length / a.delayDays.length) * 1000) / 10
          : null;
        return {
          supplier: a.supplier,
          posCount: a.pos,
          orderedAmount: round2(a.ordered),
          spend: round2(a.spend),
          openPos: a.openPos,
          cancelledPos: a.cancelledPos,
          fulfilmentPercent: fulfilment,
          grnsCount: a.grns,
          rejectedGrns: a.rejectedGrns,
          qualityPercent: quality,
          avgDelayDays: avgDelay,
          lateRatePercent: lateRate,
          damagedQty: round2(a.damagedQty),
          shortageQty: round2(a.shortageQty),
          score: fulfilment !== null && quality !== null
            ? Math.round(((fulfilment + quality + Math.max(0, 100 - (lateRate ?? 0))) / 3) * 10) / 10
            : null,
        };
      }).sort((x, y) => (y.score ?? -1) - (x.score ?? -1));

      return {
        kpis: [
          { label: 'الموردون', value: rows.length, tone: 'info' },
          { label: 'أوامر شراء', value: pos.length, tone: 'neutral' },
          { label: 'أوامر مفتوحة', value: rows.reduce((s, r) => s + r.openPos, 0), tone: 'warning' },
          { label: 'متوسط الإنجاز', value: rows.filter((r) => r.fulfilmentPercent !== null).length
            ? `${Math.round(rows.reduce((s, r) => s + (r.fulfilmentPercent ?? 0), 0) / Math.max(1, rows.filter((r) => r.fulfilmentPercent !== null).length))}%` : '—', tone: 'success' },
        ],
        columns: [
          { key: 'supplier', label: 'المورد' },
          { key: 'posCount', label: 'أوامر', type: 'number', align: 'end' as const },
          { key: 'orderedAmount', label: 'قيمة الأوامر', type: 'currency', align: 'end' as const },
          { key: 'spend', label: 'المنفذ', type: 'currency', align: 'end' as const },
          { key: 'openPos', label: 'مفتوحة', type: 'number', align: 'end' as const },
          { key: 'cancelledPos', label: 'ملغاة', type: 'number', align: 'end' as const },
          { key: 'fulfilmentPercent', label: 'الإنجاز %', align: 'end' as const },
          { key: 'grnsCount', label: 'سندات استلام', type: 'number', align: 'end' as const },
          { key: 'rejectedGrns', label: 'مرفوضة', type: 'number', align: 'end' as const },
          { key: 'qualityPercent', label: 'جودة التوريد %', align: 'end' as const },
          { key: 'avgDelayDays', label: 'متوسط التأخير (ي)', type: 'number', align: 'end' as const },
          { key: 'lateRatePercent', label: 'نسبة التأخير %', align: 'end' as const },
          { key: 'damagedQty', label: 'تالف', type: 'qty', align: 'end' as const },
          { key: 'shortageQty', label: 'عجز', type: 'qty', align: 'end' as const },
          { key: 'score', label: 'التقييم', type: 'number', align: 'end' as const },
        ],
        rows,
        notes: ['الإنجاز = أوامر مستلمة ÷ إجمالي الأوامر. الجودة = المقبول ÷ المستلم من سندات الاستلام. التقييم = متوسط (الإنجاز + الجودة + الالتزام بالمواعيد).'],
      };
    });
  }
  };
}
