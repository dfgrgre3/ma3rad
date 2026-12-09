import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { inventoryExtrasDomain } from '../../../services/domains/lan/routedDomains';
import { DataTable } from '../../../components/ui/DataTable';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Modal } from '../../../components/ui/Modal';
import {
  Scale, CheckCircle2, AlertTriangle, RefreshCw, BookmarkCheck, Building2,
  ShieldCheck, Database, Layers, Check, ClipboardCheck
} from 'lucide-react';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { stockBalanceAuditService, type StockBalanceAuditReport } from '../../../services/domains/inventory/StockBalanceAuditService';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';

export const InventoryReconciliationPage: React.FC = () => {
  const inventoryService = useMemo(() => inventoryExtrasDomain.create(), []);
  const toast = useToast();
  const canManage = usePermission()('inventory.reconciliation.manage');

  const [reconciliation, setReconciliation] = useState<any | null>(null);
  const [historyLogs, setHistoryLogs] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<{ id: string; name: string }[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);

  // Notes modal for formal audit saving
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveNotes, setSaveNotes] = useState('');

  // Stock balance audit (ledger vs book balances)
  const [auditReport, setAuditReport] = useState<StockBalanceAuditReport | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadData = useCallback(() => {
    setLoading(true);
    try {
      const whs = inventoryService.getAllWarehouses();
      setWarehouses(whs);

      const result = inventoryService.reconcileInventoryWithGL(selectedWarehouseId || undefined);
      setReconciliation(result);

      const logs = inventoryService.getReconciliationLogs();
      setHistoryLogs(logs);
    } catch (e: any) {
      toast.error(e?.message || 'تعذر استخراج بيانات المطابقة المحاسبية.');
    } finally {
      setLoading(false);
    }
  }, [inventoryService, setLoading, setWarehouses, setReconciliation, setHistoryLogs, toast, selectedWarehouseId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveAuditStamp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !reconciliation) return;
    setReconciling(true);
    try {
      await inventoryService.saveReconciliationLog({
        warehouseId: selectedWarehouseId || undefined,
        notes: saveNotes.trim() || undefined
      });
      toast.success('تم توثيق محضر المطابقة الدوري وسجله في سجل التدقيق المالي.');
      setShowSaveModal(false);
      setSaveNotes('');
      loadData();
    } catch (err: any) {
      toast.error(err?.message || 'فشل حفظ محضر المطابقة.');
    } finally {
      setReconciling(false);
    }
  };

  const handleRunBalanceAudit = () => {
    setAuditLoading(true);
    try {
      const report = stockBalanceAuditService.runAudit({
        warehouseId: selectedWarehouseId || undefined,
        includeMatched: false,
      });
      setAuditReport(report);
      if (report.discrepancyPairs === 0) {
        toast.success('تدقيق الأرصدة: جميع الأزواج مطابقة بين دفتر الحركات والأرصدة.');
      } else {
        toast.error(`تدقيق الأرصدة: تم رصد ${report.discrepancyPairs} زوج صنف/مخزن بفروقات.`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'فشل تشغيل تدقيق الأرصدة.');
    } finally {
      setAuditLoading(false);
    }
  };

  const fmtQty = (n: number) => Number(n || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });
  const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج.م';
  const isBalanced = reconciliation?.status === 'BALANCED'
    && reconciliation?.quantityBalanced === true
    && reconciliation?.ledgerComparable === true;

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <div className="bg-surface px-6 pt-4">
        <PageHeader
          icon={<Scale className="w-5 h-5" />}
          title="مطابقة المخزون مع الأستاذ العام ودفتر التكلفة"
          description="المطابقة الثلاثية الدورية بين رصيد المخزون الفعلي، طبقات تكلفة FIFO، ورصيد حساب المخزون (1104)"
          actions={<>
            <select
              value={selectedWarehouseId}
              onChange={(e) => setSelectedWarehouseId(e.target.value)}
              className="ui-input text-xs font-bold"
            >
              <option value="">جميع المخازن الموحدة</option>
              {warehouses.map(w => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>

            <button
              onClick={handleRunBalanceAudit}
              disabled={auditLoading}
              className="flex items-center gap-2 px-4 py-2 rounded-xl border border-line bg-surface hover:bg-surface-muted text-ink-secondary text-xs font-bold transition disabled:opacity-50"
              title="مقارنة أرصدة المخزن مع دفتر الحركات والحجوزات وطبقات التكلفة"
            >
              <ClipboardCheck className={`w-4 h-4 ${auditLoading ? 'animate-spin' : ''}`} />
              تدقيق الأرصدة
            </button>

            {canManage && (
              <ActivityGate element="run"><button
                onClick={() => setShowSaveModal(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-success hover:bg-success text-white text-xs font-black shadow-md shadow-success/20 transition active:scale-95"
              >
                <BookmarkCheck className="w-4 h-4" />
                توثيق محضر مطابقة دوري
              </button></ActivityGate>
            )}

            <button
              onClick={loadData}
              className="p-2 rounded-xl border border-line bg-surface hover:bg-surface-muted text-ink-secondary transition"
              title="إعادة الفحص والمطابقة"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>}
        />
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {/* Triangular Status Card */}
        <div className={`p-6 rounded-3xl border shadow-sm transition ${
          isBalanced 
            ? 'bg-gradient-to-br from-success/10 via-success/5 to-transparent border-success' 
            : 'bg-gradient-to-br from-warning/10 via-danger/5 to-transparent border-warning'
        }`}>
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {isBalanced ? (
                <div className="w-12 h-12 rounded-2xl bg-success text-white flex items-center justify-center shadow-lg shadow-success/30">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-warning text-white flex items-center justify-center shadow-lg shadow-warning/30">
                  <AlertTriangle className="w-7 h-7" />
                </div>
              )}
              <div>
                <h2 className="text-lg font-black text-ink">
                  {isBalanced ? 'المطابقة الثلاثية متطابقة بالكامل وموزونة 100%' : 'تنبيه: تم رصد فروقات بين سجلات المخزون والحسابات'}
                </h2>
                <p className="text-xs text-ink-secondary font-medium">
                  {isBalanced
                    ? 'لا توجد فروقات بين أرصدة البضاعة الفعلية ودفتر طبقات التكلفة FIFO وحساب الأستاذ العام (1104).'
                    : reconciliation?.ledgerComparable === false
                      ? 'تمت مقارنة الكميات والقيم بين المخزون وFIFO. رصيد الأستاذ العام بنطاق الفرع/الشركة ولا يمكن مطابقته مباشرةً مع مستودع مفرد.'
                      : reconciliation?.quantityBalanced === false
                        ? 'توجد فروقات كمية بين الرصيد الفعلي وطبقات FIFO حتى إذا تطابقت القيمة المالية.'
                        : 'يوجد تباين يحتاج إلى تدقيق الحركات غير المرحلة أو تسوية جردية.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs font-bold">
              <span className="text-muted">تاريخ آخر مطابقة: {reconciliation?.reconciliationDate}</span>
              <span className="text-muted">المحقق: {reconciliation?.performedByName || 'النظام'}</span>
            </div>
          </div>

          {/* Three Pillars */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
            {/* Pillar 1: Physical Stock */}
            <div className="bg-surface border border-line/80 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-muted">1. قيمة المخزون الفعلي (Physical)</span>
                <Database className="w-4 h-4 text-primary" />
              </div>
              <div className="text-2xl font-black text-ink">{fmt(reconciliation?.totalPhysicalCost || 0)}</div>
              <div className="text-xs text-muted font-bold mt-1">تُعرض كميات الأصناف بوحدة كل صنف على حدة.</div>
              <div className="text-[11px] text-muted bg-surface-muted p-2 rounded-xl mt-3 font-medium">
                محسوب من جداول أرصدة المخازن الحالية مضروباً في سعر التكلفة لكل صنف.
              </div>
            </div>

            {/* Pillar 2: FIFO Cost Ledger */}
            <div className="bg-surface border border-line/80 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-muted">2. دفتر طبقات التكلفة (FIFO Layers)</span>
                <Layers className="w-4 h-4 text-primary" />
              </div>
              <div className="text-2xl font-black text-ink">{fmt(reconciliation?.totalFifoLayerCost || 0)}</div>
              <div className="text-xs text-muted font-bold mt-1">تُعرض كميات الطبقات بوحدة كل صنف على حدة.</div>
              <div className="text-[11px] text-muted bg-surface-muted p-2 rounded-xl mt-3 font-medium">
                مجموع الدفعات الواردة غير المنصرفة (الوارد أولاً يصرف أولاً).
              </div>
            </div>

            {/* Pillar 3: General Ledger */}
            <div className="bg-surface border border-line/80 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-muted">3. حساب المخزون بالأستاذ العام (GL 1104)</span>
                <Building2 className="w-4 h-4 text-success" />
              </div>
              <div className="text-2xl font-black text-ink">{fmt(reconciliation?.totalGlInventoryCost || 0)}</div>
              <div className="text-xs text-muted font-bold mt-1">
                رصيد قيود اليومية المرحل لحساب 1104
              </div>
              <div className="text-[11px] text-muted bg-surface-muted p-2 rounded-xl mt-3 font-medium">
                النطاق المحاسبي: الفرع والشركة. {reconciliation?.ledgerComparable === false
                  ? 'غير قابل للمقارنة المباشرة بمخزون مستودع مفرد.'
                  : 'متوافق مع نطاق المخزون المعروض.'}
              </div>
            </div>
          </div>

          {/* Variance Breakdown */}
          <div className="mt-6 pt-4 border-t border-line/60 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex items-center justify-between bg-surface/80 border border-line p-3.5 rounded-xl">
              <span className="text-xs font-bold text-ink">فرق القيمة بين الفعلي وFIFO:</span>
              <span className={`font-mono font-black text-sm ${Math.abs(reconciliation?.variancePhysicalVsFifo || 0) < 0.05 ? 'text-success' : 'text-warning'}`}>
                {fmt(reconciliation?.variancePhysicalVsFifo || 0)}
              </span>
            </div>

            <div className="flex items-center justify-between bg-surface/80 border border-line p-3.5 rounded-xl">
              <span className="text-xs font-bold text-ink">فرق الكمية بين الفعلي وFIFO:</span>
              <span className={`font-mono font-black text-sm ${reconciliation?.quantityBalanced ? 'text-success' : 'text-warning'}`}>
                {Number(reconciliation?.variancePhysicalVsFifoQty || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })}
              </span>
            </div>

            <div className="flex items-center justify-between bg-surface/80 border border-line p-3.5 rounded-xl">
              <span className="text-xs font-bold text-ink">فرق FIFO / الأستاذ (1104):</span>
              <span className={`font-mono font-black text-sm ${reconciliation?.ledgerComparable && Math.abs(reconciliation?.varianceFifoVsGl || 0) < 0.05 ? 'text-success' : 'text-warning'}`}>
                {reconciliation?.ledgerComparable ? fmt(reconciliation?.varianceFifoVsGl || 0) : 'غير قابل للمقارنة'}
              </span>
            </div>
          </div>
        </div>

        {/* Historical Reconciliation Logs */}
        <div className="bg-surface border border-line rounded-3xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-black text-ink text-sm">سجل محاضر المطابقة الدورية المعتمدة</h3>
              <p className="text-xs text-muted">سجل تدقيق رقابي تاريخي غير قابل للمحو لمحاضر المطابقة الشهرية والسنوية</p>
            </div>
            <ShieldCheck className="w-5 h-5 text-success" />
          </div>

          <div className="overflow-x-auto rounded-2xl border border-line">
            <DataTable
              ariaLabel="محاضر مطابقة المخزون"
              rows={historyLogs}
              rowKey={(log: any) => String(log.id)}
              tableClassName="text-sm"
              columns={[
                { key: 'date', header: 'تاريخ المحضر', render: (log: any) => <span className="font-bold text-ink">{log.reconciliationDate}</span> },
                { key: 'wh', header: 'المستودع', render: (log: any) => <span className="text-xs font-bold text-ink-secondary">{log.warehouseName || 'جميع المخازن'}</span> },
                { key: 'physical', header: 'المخزون الفعلي', align: 'center', render: (log: any) => <span className="font-mono font-bold text-ink">{fmt(log.totalPhysicalCost)}</span> },
                { key: 'fifo', header: 'طبقات FIFO', align: 'center', render: (log: any) => <span className="font-mono font-bold text-primary">{fmt(log.totalFifoLayerCost)}</span> },
                { key: 'gl', header: 'الأستاذ العام (1104)', align: 'center', render: (log: any) => <span className="font-mono font-bold text-success">{fmt(log.totalGlInventoryCost)}</span> },
                {
                  key: 'variance', header: 'الفروقات والنطاق', align: 'center',
                  render: (log: any) => (
                    <span className="block font-mono text-xs font-black">
                      <span className="block">قيمة فعلي/FIFO: {fmt(log.variancePhysicalVsFifo)}</span>
                      <span className="block">كمية فعلي/FIFO: {log.variancePhysicalVsFifoQty == null
                        ? 'غير مسجلة'
                        : Number(log.variancePhysicalVsFifoQty).toLocaleString('ar-EG', { maximumFractionDigits: 2 })}</span>
                      <span className="block text-warning">FIFO/GL: {log.ledgerComparable
                        ? fmt(log.varianceFifoVsGl)
                        : 'نطاق الفرع/الشركة'}</span>
                    </span>
                  ),
                },
                {
                  key: 'status', header: 'الحالة', align: 'center',
                  render: (log: any) => log.status === 'BALANCED'
                    && Boolean(log.ledgerComparable)
                    && log.variancePhysicalVsFifoQty != null
                    && Math.abs(Number(log.variancePhysicalVsFifoQty)) < 0.01
                    && Math.abs(Number(log.variancePhysicalVsFifo)) < 0.05
                    && Math.abs(Number(log.varianceFifoVsGl)) < 0.05 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-black text-success">
                        <Check className="h-3 w-3" /> مطابق وموزون
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-black text-warning">
                        <AlertTriangle className="h-3 w-3" /> {log.variancePhysicalVsFifoQty == null || !log.ledgerComparable
                          ? 'مطابقة غير مكتملة'
                          : 'يوجد فروقات'}
                      </span>
                    ),
                },
                {
                  key: 'inspector', header: 'المحقق / ملاحظات',
                  render: (log: any) => (
                    <span className="block text-xs">
                      <span className="block font-bold text-ink">{log.performedByName || 'المشرف المالي'}</span>
                      {log.notes && <span className="mt-0.5 block text-[11px] text-muted">{log.notes}</span>}
                    </span>
                  ),
                },
              ]}
              emptyTitle={'لا توجد محاضر مطابقة مؤرشفة سابقة. اضغط "توثيق محضر مطابقة دوري" لحفظ أول محضر.'}
            />
          </div>
        </div>
      </div>

      {/* Stock Balance Audit Report Modal */}
      {auditReport && (
        <Modal
          open
          onClose={() => setAuditReport(null)}
          title="تدقيق أرصدة المخزون مقابل دفتر الحركات"
          icon={<ClipboardCheck className="h-4 w-4" />}
          size="xl"
          description={`${auditReport.scopeNote} — أجري في ${new Date(auditReport.generatedAt).toLocaleString('ar-EG')}`}
          footer={
            <button type="button" onClick={() => setAuditReport(null)} className="erp-btn erp-btn--sm">
              إغلاق
            </button>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-surface-muted border border-line rounded-xl p-3 text-center">
                <div className="text-lg font-black text-ink">{auditReport.totalPairs}</div>
                <div className="text-[11px] text-muted font-bold">إجمالي الأزواج</div>
              </div>
              <div className="bg-success-soft border border-success/30 rounded-xl p-3 text-center">
                <div className="text-lg font-black text-success">{auditReport.matchedPairs}</div>
                <div className="text-[11px] text-muted font-bold">مطابقة</div>
              </div>
              <div className={`border rounded-xl p-3 text-center ${auditReport.discrepancyPairs > 0 ? 'bg-danger-soft border-danger/30' : 'bg-surface-muted border-line'}`}>
                <div className={`text-lg font-black ${auditReport.discrepancyPairs > 0 ? 'text-danger' : 'text-ink'}`}>{auditReport.discrepancyPairs}</div>
                <div className="text-[11px] text-muted font-bold">بفروقات</div>
              </div>
              <div className="bg-surface-muted border border-line rounded-xl p-3 text-center">
                <div className="text-lg font-black text-ink">{auditReport.costingMethod}</div>
                <div className="text-[11px] text-muted font-bold">طريقة التكلفة</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(Object.keys(auditReport.checksSummary) as Array<keyof typeof auditReport.checksSummary>).map((key) => {
                const s = auditReport.checksSummary[key];
                return (
                  <span key={key} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${s.differences > 0 ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
                    {s.differences > 0 ? `${s.differences} فرق` : 'مطابق'} — {key === 'STOCK_VS_LEDGER' ? 'الرصيد/سجل الحركات' : key === 'RESERVED_VS_RESERVATIONS' ? 'المحجوز/الحجوزات' : key === 'FIFO_LAYERS' ? 'طبقات FIFO' : key === 'BATCHES' ? 'الدفعات' : 'الرفوف'}
                  </span>
                );
              })}
            </div>

            {auditReport.rows.length === 0 ? (
              <div className="flex items-center gap-2 rounded-2xl bg-success-soft border border-success/30 p-4 text-sm font-bold text-success">
                <CheckCircle2 className="w-5 h-5" />
                لا توجد فروقات — جميع أرصدة المخزن مطابقة للمصادر المرجعية.
              </div>
            ) : (
              <div className="max-h-96 overflow-auto rounded-2xl border border-line">
                <DataTable
                  ariaLabel="نتائج تدقيق الأرصدة"
                  rows={auditReport.rows}
                  rowKey={(row: any) => `${row.productId}-${row.warehouseId}`}
                  dense
                  tableClassName="text-xs"
                  columns={[
                    { key: 'product', header: 'الصنف', render: (row: any) => <span className="font-bold">{row.productName}<span className="block text-[10px] text-muted">{row.sku}</span></span> },
                    { key: 'wh', header: 'المخزن', render: (row: any) => <span className="font-bold">{row.warehouseName}</span> },
                    { key: 'qty', header: 'الرصيد', align: 'center', render: (row: any) => <span className="font-mono">{fmtQty(row.quantityM2)}</span> },
                    { key: 'res', header: 'محجوز', align: 'center', render: (row: any) => <span className="font-mono">{fmtQty(row.reservedM2)}</span> },
                    {
                      key: 'diffs', header: 'الفروقات',
                      render: (row: any) => (
                        <span className="block space-y-0.5">
                          {row.checks.filter((c: any) => c.status === 'DIFFERENCE').map((c: any) => (
                            <span key={c.key} className="block text-danger font-bold">
                              {c.label}: دفتري {fmtQty(c.book)} / مرجعي {fmtQty(c.ledger)} (فرق {fmtQty(c.difference)})
                            </span>
                          ))}
                        </span>
                      ),
                    },
                  ]}
                />
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Save Audit Stamp Modal */}
      {canManage && showSaveModal && (
        <Modal
          open
          onClose={() => setShowSaveModal(false)}
          title="توثيق محضر مطابقة دوري رسمي"
          icon={<BookmarkCheck className="h-4 w-4" />}
          size="md"
          description="سيتم حفظ الأرصدة الحالية في سجل التدقيق المحاسبي غير القابل للتعديل لأغراض الرقابة وإعداد القوائم المالية."
        >
            <form onSubmit={handleSaveAuditStamp} className="space-y-3">
              <div className="bg-surface-muted p-3 rounded-2xl border border-line text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-muted">المخزون الفعلي:</span>
                  <span className="font-black">{fmt(reconciliation?.totalPhysicalCost || 0)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">طبقات تكلفة FIFO:</span>
                  <span className="font-black">{fmt(reconciliation?.totalFifoLayerCost || 0)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">الأستاذ العام (1104):</span>
                  <span className="font-black">{fmt(reconciliation?.totalGlInventoryCost || 0)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">فرق الكمية الفعلي/FIFO:</span>
                  <span className="font-black">{Number(reconciliation?.variancePhysicalVsFifoQty || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 })}</span>
                </div>
                {!reconciliation?.ledgerComparable && (
                  <div className="border-t border-line pt-1.5 text-warning font-bold">
                    رصيد GL بنطاق الفرع/الشركة وغير قابل للمقارنة بمستودع مفرد.
                  </div>
                )}
                <div className="flex justify-between border-t border-line pt-1.5 font-bold">
                  <span>حالة المطابقة:</span>
                  <span className={isBalanced ? 'text-success' : 'text-warning'}>
                    {isBalanced ? 'متطابق بالكامل' : 'توجد فروقات'}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink-secondary mb-1">ملاحظات المحضر وتوقيع المشرف المالي</label>
                <textarea
                  rows={3}
                  value={saveNotes}
                  onChange={(e) => setSaveNotes(e.target.value)}
                  placeholder="تمت مطابقة أرصدة نهاية الشهر وتبين تطابق الأرصدة..."
                  className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-success"
                />
              </div>

              <div className="pt-3 flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setShowSaveModal(false)}
                  className="px-4 py-2 rounded-xl border border-line text-xs font-bold text-ink-secondary hover:bg-surface-muted"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={reconciling}
                  className="px-5 py-2 rounded-xl bg-success hover:bg-success text-white text-xs font-black shadow-md shadow-success/20 disabled:opacity-50"
                >
                  {reconciling ? 'جارٍ التوثيق...' : 'اعتماد وتوثيق المحضر'}
                </button>
              </div>
            </form>
        </Modal>
      )}
    </div>
  );
};
