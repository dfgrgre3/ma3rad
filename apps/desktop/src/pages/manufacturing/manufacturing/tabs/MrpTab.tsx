import React from 'react';
import { AlertTriangle, CheckCircle2, GitCompareArrows, ShieldCheck } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import type { MrpPeg, MrpPlannedOrder, MrpProductPolicy, MrpRunRecord, MrpRunResult } from '../../../../services/domains/manufacturing/ManufacturingService/types';

/**
 * MRP tab: uncovered sales demand + MPS entries exploded through BOMs,
 * netted against available-to-promise stock → planned production + material
 * purchase needs, plus the weekly time-phased MRP buckets.
 */
export const MrpTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId, sites, loadState }) => {
  const can = usePermission();
  const canCreatePo = can('ui.purchases.orders.create');
  const [mpsForm, setMpsForm] = React.useState({ productId: '', quantity: '', needDate: '', warehouseId: '', notes: '' });
  const [targetSiteId, setTargetSiteId] = React.useState('');
  const run = async (action: () => unknown, success: string) => {
    try { await action(); toast.success(success); reload(); }
    catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ الإجراء.'); }
  };

  const [runs, setRuns] = React.useState<MrpRunRecord[]>([]);
  const [activeRun, setActiveRun] = React.useState<MrpRunRecord | null>(null);
  const [policy, setPolicy] = React.useState({ productId: '', lotRule: 'LOT_FOR_LOT', fixedQty: '', minQty: '', maxQty: '', multipleQty: '', safetyStock: '' });
  const [supplierDelay, setSupplierDelay] = React.useState('7');
  const [timeView, setTimeView] = React.useState<'week' | 'day'>('week');
  const [decision, setDecision] = React.useState<{ kind: 'PLAN' | 'MATERIAL'; planId?: string; componentProductId?: string; warehouseId?: string; label: string; action: 'RESCHEDULE' | 'CANCEL'; currentDate: string | null } | null>(null);
  const [decisionDate, setDecisionDate] = React.useState('');
  const [decisionReason, setDecisionReason] = React.useState('');
  const [compareA, setCompareA] = React.useState('');
  const [compareB, setCompareB] = React.useState('');
  const [compareRows, setCompareRows] = React.useState<Array<{ key: string; label: string; a: number; b: number; delta: number }> | null>(null);
  const loadRuns = React.useCallback(() => {
    try { setRuns(service.listMrpRuns(30)); }
    catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل سجلات MRP.');
      setRuns([]);
    }
  }, [service, toast]);
  React.useEffect(() => { loadRuns(); }, [loadRuns]);
  const runMultiLevel = async () => {
    try {
      const rec = await service.runMultiLevelMrp({ siteId: siteId || undefined }, true);
      setActiveRun(rec);
      loadRuns();
      toast.success('تم تشغيل MRP متعدد المستويات وحفظ السجل.');
    } catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تشغيل MRP.'); }
  };
  const openRun = async (id: string) => {
    try { setActiveRun(service.getMrpRun(id)); }
    catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر فتح السجل.'); }
  };

  const addDays = (date: string | null, days: number): string | null => {
    if (!date) return null;
    const parsed = new Date(`${date}T00:00:00Z`);
    parsed.setUTCDate(parsed.getUTCDate() + days);
    return parsed.toISOString().slice(0, 10);
  };
  const daysBetween = (from: string | null, to: string | null): number | null => {
    if (!from || !to) return null;
    return Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000);
  };

  const approveRun = async () => {
    if (!activeRun) return;
    try {
      setActiveRun(await service.approveMrpRun(activeRun.id));
      loadRuns();
      toast.success('تم اعتماد تشغيل MRP — يمكن الآن إنشاء الأوامر.');
    } catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر اعتماد التشغيل.'); }
  };

  const openDecision = (input: NonNullable<typeof decision>) => {
    setDecision(input);
    setDecisionDate(input.currentDate || '');
    setDecisionReason('');
  };

  const submitDecision = async () => {
    if (!decision || !activeRun) return;
    if (!decisionReason.trim()) { toast.error('سبب القرار مطلوب.'); return; }
    try {
      const updated = await service.updateMrpProposal(activeRun.id, {
        planId: decision.planId,
        componentProductId: decision.componentProductId,
        warehouseId: decision.warehouseId,
        ...(decision.kind === 'PLAN'
          ? { neededBy: decision.action === 'CANCEL' ? undefined : decisionDate }
          : { orderByDate: decision.action === 'CANCEL' ? undefined : decisionDate }),
        cancel: decision.action === 'CANCEL',
        reason: decisionReason.trim(),
      });
      setActiveRun(updated);
      setDecision(null);
      toast.success('تم تسجيل القرار على المقترح وتحديث التشغيل.');
    } catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تسجيل القرار.'); }
  };

  const compareRuns = () => {
    if (!compareA || !compareB) { toast.error('اختر تشغيلين للمقارنة.'); return; }
    try {
      const aggregate = (runId: string) => {
        const result = service.getMrpRun(runId).result;
        const map = new Map<string, { label: string; qty: number }>();
        for (const plan of result?.plannedOrders || []) {
          const key = `plan:${plan.productId}`;
          const current = map.get(key) ?? { label: `إنتاج ${plan.productName}`, qty: 0 };
          current.qty += Number(plan.quantity) || 0;
          map.set(key, current);
        }
        for (const material of result?.materials || []) {
          const key = `mat:${material.componentProductId}`;
          const current = map.get(key) ?? { label: `شراء ${material.componentName}`, qty: 0 };
          current.qty += Number(material.plannedQty) || 0;
          map.set(key, current);
        }
        return map;
      };
      const a = aggregate(compareA);
      const b = aggregate(compareB);
      const rows = [...new Set([...a.keys(), ...b.keys()])].map((key) => {
        const left = a.get(key)?.qty ?? 0;
        const right = b.get(key)?.qty ?? 0;
        return { key, label: a.get(key)?.label || b.get(key)?.label || key, a: left, b: right, delta: right - left };
      }).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta)).slice(0, 20);
      setCompareRows(rows);
    } catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر مقارنة التشغيلات.'); }
  };
  const savePolicy = (event: React.FormEvent) => {
    event.preventDefault();
    const numOrNull = (value: string): number | null => {
      if (!value.trim()) return null;
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0) throw new Error('قيم سياسة التخطيط يجب أن تكون أرقاماً موجبة.');
      return parsed;
    };
    try {
      run(() => service.setProductPolicy({
        productId: policy.productId,
        lotRule: policy.lotRule as MrpProductPolicy['lotRule'],
        fixedQty: numOrNull(policy.fixedQty), minQty: numOrNull(policy.minQty), maxQty: numOrNull(policy.maxQty),
        multipleQty: numOrNull(policy.multipleQty), safetyStock: numOrNull(policy.safetyStock) ?? 0,
      }), 'تم حفظ سياسة التخطيط للمنتج.');
    } catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'قيم غير صالحة.'); }
  };
  const LOT_LABEL: Record<string, string> = { LOT_FOR_LOT: 'دفعة بدفعة', FIXED_QTY: 'كمية ثابتة', MIN_MAX_MULTIPLE: 'حد أدنى/أقصى/مضاعف' };
  const pegText = (pegs: MrpPeg[] = []) => pegs.filter((p) => p.kind !== 'PARENT').map((p) => p.label).join('، ') || '—';
  const runPlanned: MrpPlannedOrder[] = activeRun?.result?.plannedOrders || [];
  const runMaterials: MrpRunResult['materials'] = activeRun?.result?.materials || [];

  const planned = data.mrp?.plannedProduction || [];
  const needs = data.mrp?.materialNeeds || [];
  const mpsEntries = data.mpsEntries || [];
  const buckets = React.useMemo(() => data.timePhasedMrp?.buckets || [], [data.timePhasedMrp]);
  const bucketIssues = buckets
    .map((row, index) => {
      if (!row.weekStart || !row.weekEnd) return `${index + 1}: أسبوع بلا تاريخ بداية/نهاية`;
      if (row.weekStart > row.weekEnd) return `${row.weekStart}: البداية بعد النهاية`;
      if (index > 0 && row.weekStart <= buckets[index - 1].weekStart) return `${row.weekStart}: تكرار أو عدم ترتيب`;
      return null;
    })
    .filter(Boolean) as string[];

  const dailyBuckets = React.useMemo(() => {
    const map = new Map<string, { date: string; planned: number; mps: number; materialLines: number; suggested: number; pegs: Set<string> }>();
    const touch = (date: string | null, fallback: string) => {
      const key = date || fallback;
      const current = map.get(key) ?? { date: key, planned: 0, mps: 0, materialLines: 0, suggested: 0, pegs: new Set<string>() };
      map.set(key, current);
      return current;
    };
    for (const bucket of buckets) {
      for (const row of bucket.plannedProduction) {
        const entry = touch(row.neededBy, bucket.weekStart);
        entry.planned += Number(row.quantity) || 0;
        entry.pegs.add(`بيع ${row.salesOrderNumber}`);
      }
      for (const row of bucket.mpsPlanned) {
        const entry = touch(row.needDate, bucket.weekStart);
        entry.mps += Number(row.quantity) || 0;
        entry.pegs.add(`MPS ${row.productName}`);
      }
      for (const row of bucket.materialNeeds) {
        const entry = touch(row.neededBy || row.orderByDate, bucket.weekStart);
        entry.materialLines += 1;
        entry.suggested += Number(row.suggestedQty) || 0;
        row.orderNumbers.forEach((number) => entry.pegs.add(`بيع ${number}`));
      }
    }
    return [...map.values()]
      .map((row) => ({ ...row, pegs: [...row.pegs] }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [buckets]);

  const productName = (id: string) => data.products.find((product) => product.id === id)?.name || id;
  const warehouseName = (id: string | null) => id ? (data.warehouses.find((warehouse) => warehouse.id === id)?.name || id) : '—';

  const createMps = (event: React.FormEvent) => {
    event.preventDefault();
    run(() => service.createMpsEntry({
      productId: mpsForm.productId,
      quantity: Number(mpsForm.quantity),
      needDate: mpsForm.needDate,
      warehouseId: mpsForm.warehouseId || undefined,
      siteId: targetSiteId || undefined,
      notes: mpsForm.notes || undefined,
    }), 'تمت إضافة طلب MPS.');
    setMpsForm({ productId: '', quantity: '', needDate: '', warehouseId: '', notes: '' });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3">
        <div className="text-xs text-ink-secondary">
          <b>{planned.length}</b> عنصر بيع غير مغطى بإنتاج — <b>{needs.length}</b> حاجة مواد متوقعة للشراء.
        </div>
        {canManage && planned.length > 0 && (
          <>
            {!siteId && (sites?.length ?? 0) > 1 && (
              <select
                value={targetSiteId}
                onChange={(e) => setTargetSiteId(e.target.value)}
                className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-bold"
                title="المصنع الذي ستُنشأ فيه أوامر الإنتاج — اتركه فارغًا للاشتقاق من فرع أمر البيع"
              >
                <option value="">مصنع الإنتاج: تلقائي (فرع أمر البيع)</option>
                {(sites || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            <button
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white"
              onClick={() => run(() => service.createProductionOrdersFromMrp({ priority: 'HIGH', siteId: targetSiteId || undefined }), 'تم إنشاء أوامر الإنتاج المخططة.')}
            >
              تحويل إلى أوامر إنتاج مخططة
            </button>
          </>
        )}
        {canManage && (
          <button className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white" onClick={runMultiLevel}>
            تشغيل MRP متعدد المستويات
          </button>
        )}
        {canManage && needs.length > 0 && (
          <button
            className="rounded-lg bg-success px-3 py-1.5 text-xs font-bold text-white"
            onClick={() => run(() => service.createPurchaseRequestsFromMrp({ priority: 'HIGH' }), 'تم إنشاء طلبات الشراء من خطة MRP.')}
          >
            إنشاء طلبات شراء من الاحتياجات
          </button>
        )}
        {canManage && canCreatePo && needs.length > 0 && (
          <button
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white"
            title="تجميع الاحتياجات حسب المورد وإنشاء أوامر شراء مسودة مباشرة — المتبقي بلا مورد يُترك لطلبات الشراء"
            onClick={async () => {
              try {
                const result = await service.createPurchaseOrdersFromMrp();
                const skippedNote = result.skipped.length > 0 ? ` — ${result.skipped.length} حاجة بلا مورد محدد (استخدم طلبات الشراء)` : '';
                toast.success(`تم إنشاء ${result.orders.length} أمر شراء مجمّع حسب المورد${skippedNote}.`);
                reload();
              } catch (error: unknown) {
                toast.error(error instanceof Error ? error.message : 'تعذر إنشاء أوامر الشراء.');
              }
            }}
          >
            أوامر شراء مجمعة حسب المورد
          </button>
        )}
      </div>


      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-1 text-sm font-black text-ink">سجل تشغيلات MRP متعدد المستويات</h3>
        <p className="mb-2 text-[11px] text-muted">البنود الفرعية غير الوهمية (Phantom) تُنتج بأوامر إنتاج فرعية مرتبطة بالأمر الأب؛ التسوية تراعي المخزون الآمن وأوامر الشراء والإنتاج المفتوحة وقواعد حجم الدفعة.</p>
        <DataTable
          ariaLabel="سجل تشغيلات MRP"
          rows={runs}
          rowKey={(row) => row.id}
          columns={[
            { key: 'date', header: 'التاريخ', render: (row) => <span className="font-mono text-xs">{row.runDate}</span> },
            { key: 'site', header: 'المصنع', render: (row) => row.siteId ? ((sites || []).find((s) => s.id === row.siteId)?.name || row.siteId) : 'كل المواقع' },
            { key: 'planned', header: 'أوامر مخططة', render: (row) => row.plannedOrdersCount },
            { key: 'mat', header: 'احتياجات مواد', render: (row) => row.materialNeedsCount },
            {
              key: 'params', header: 'المدخلات',
              render: (row) => (
                <span className="text-[10px] text-muted">
                  {[
                    row.params?.includeMps === false ? 'بدون MPS' : 'مع MPS',
                    row.params?.includeOpenPurchaseOrders === false ? 'بدون أوامر شراء' : 'مع أوامر شراء',
                    row.params?.includeOpenProductionOrders === false ? 'بدون أوامر إنتاج' : 'مع أوامر إنتاج',
                    row.params?.notes,
                  ].filter(Boolean).join(' · ')}
                </span>
              ),
            },
            {
              key: 'action', header: '',
              render: (row) => (
                <span className="flex flex-wrap gap-1">
                  <button className="rounded bg-surface-sunken px-2 py-0.5 text-xs" onClick={() => openRun(row.id)}>مراجعة</button>
                  {canManage && (
                    <button className="rounded bg-success-soft px-2 py-0.5 text-xs font-bold text-success"
                      onClick={() => { void service.approveMrpRun(row.id).then(() => { loadRuns(); toast.success('تم اعتماد التشغيل.'); }).catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'تعذر الاعتماد.')); }}>
                      اعتماد
                    </button>
                  )}
                  {canManage && (
                    <button className="rounded bg-primary px-2 py-0.5 text-xs text-white"
                      onClick={() => run(async () => {
                        const r = await service.createProductionOrdersFromRun(row.id, { siteId: siteId || undefined });
                        if (r.skipped?.length) toast.error(`تعذر إنشاء ${r.skipped.length} أمر: ${r.skipped[0].reason}`);
                      }, 'تم إنشاء أوامر الإنتاج المتعددة المستويات.')}>
                      إنشاء أوامر إنتاج
                    </button>
                  )}
                </span>
              ),
            },
          ]}
          emptyTitle="لا توجد تشغيلات محفوظة."
        />
        {activeRun && (
          <div className="mt-3 space-y-3 border-t border-line pt-3">
            <div className={`flex flex-wrap items-center gap-2 rounded-lg p-2 text-xs ${activeRun.result?.approval?.status === 'APPROVED' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
              <ShieldCheck className="h-4 w-4" />
              <span className="font-bold">
                حالة المراجعة: {activeRun.result?.approval?.status === 'APPROVED' ? 'معتمد' : 'مسودة للمراجعة'}
                {activeRun.result?.approval?.approvedByName ? ` — ${activeRun.result.approval.approvedByName}` : ''}
                {activeRun.result?.approval?.approvedAt ? ` (${activeRun.result.approval.approvedAt.slice(0, 16).replace('T', ' ')})` : ''}
              </span>
              {activeRun.result?.approval?.note && <span>— {activeRun.result.approval.note}</span>}
              {canManage && activeRun.result?.approval?.status !== 'APPROVED' && (
                <button className="rounded bg-success px-2 py-0.5 font-bold text-white" onClick={approveRun}>اعتماد التشغيل</button>
              )}
            </div>
            <div className="text-[10px] text-muted">
              نسخة التشغيل: <span className="font-mono">{activeRun.id}</span> · أُنشئت {activeRun.createdAt?.slice(0, 16).replace('T', ' ')} ·
              المدخلات: {JSON.stringify(activeRun.params || {})}
            </div>
            <h4 className="text-xs font-black text-ink">تفاصيل التشغيل {activeRun.runDate} — التتبع (Pegging)</h4>
            <DataTable
              ariaLabel="الأوامر المخططة متعددة المستويات"
              rows={runPlanned}
              rowKey={(row) => row.planId}
              columns={[
                { key: 'product', header: 'المنتج', render: (row) => <span style={{ paddingInlineStart: `${row.level * 16}px` }}>{row.level > 0 ? '↳ ' : ''}{row.productName}</span> },
                { key: 'level', header: 'المستوى', render: (row) => row.level },
                { key: 'qty', header: 'الكمية', render: (row) => row.quantity },
                { key: 'cov', header: 'مغطى (مخزون / أوامر مفتوحة)', render: (row) => `${row.onHandCovered} / ${row.openOrdersCovered}` },
                { key: 'start', header: 'أحدث بدء', render: (row) => row.startBy || '—' },
                { key: 'need', header: 'مطلوب بحلول', render: (row) => row.neededBy || '—' },
                { key: 'peg', header: 'المصدر (طلب ← أمر)', render: (row) => <span className="text-xs text-muted">{pegText(row.pegging)}{row.parentPlanId ? ` ← ${runPlanned.find((plannedOrder) => plannedOrder.planId === row.parentPlanId)?.productName || ''}` : ''}</span> },
                {
                  key: 'exceptions', header: 'رسائل استثنائية',
                  render: (row) => row.cancelled
                    ? <span className="font-bold text-muted">ملغى — {row.cancelReason || row.decisionNote}</span>
                    : (row.exceptions?.length
                      ? <span className="space-y-0.5">{row.exceptions.map((exception) => <span key={exception.code} className={`block text-[10px] font-bold ${exception.severity === 'CRITICAL' ? 'text-danger' : exception.severity === 'WARNING' ? 'text-warning' : 'text-muted'}`}>{exception.message}</span>)}</span>
                      : <span className="text-success">سليم</span>),
                },
                {
                  key: 'decision', header: 'قرار',
                  render: (row) => row.productionOrderId
                    ? <span className="rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-bold text-success">محوَّل</span>
                    : row.cancelled
                      ? <span className="text-[10px] text-muted">ملغى</span>
                      : canManage && (
                        <span className="flex flex-wrap gap-1">
                          <button className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary" onClick={() => openDecision({ kind: 'PLAN', planId: row.planId, label: row.productName, action: 'RESCHEDULE', currentDate: row.neededBy })}>تقديم/تأجيل</button>
                          <button className="rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-bold text-danger" onClick={() => openDecision({ kind: 'PLAN', planId: row.planId, label: row.productName, action: 'CANCEL', currentDate: row.neededBy })}>إلغاء</button>
                        </span>
                      ),
                },
              ]}
              rowClassName={(row) => row.cancelled ? 'opacity-50 line-through' : ''}
              emptyTitle="لا توجد أوامر مخططة في هذا التشغيل."
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-ink-secondary">احتياجات المواد المصافاة — الاستلامات المتوقعة = أوامر الشراء المفتوحة</span>
              <label className="flex items-center gap-1">
                محاكاة تأخر المورد (أيام)
                <input type="number" min="0" step="1" value={supplierDelay} onChange={(e) => setSupplierDelay(e.target.value)} className="w-16 rounded border border-line px-1.5 py-0.5" />
              </label>
            </div>
            <DataTable
              ariaLabel="احتياجات المواد المصافاة"
              rows={runMaterials}
              rowKey={(row) => `${row.componentProductId}|${row.warehouseId}`}
              columns={[
                { key: 'c', header: 'المادة', render: (row) => row.componentName },
                { key: 'g', header: 'الإجمالي', render: (row) => row.grossQty },
                { key: 'stock', header: 'المخزون الفعلي', render: (row) => row.stockOnHandQty ?? row.onHandQty },
                { key: 'reserved', header: 'محجوز', render: (row) => row.reservedQty ?? '—' },
                { key: 'available', header: 'المتاح', render: (row) => row.availableQty ?? row.onHandQty },
                { key: 'ss', header: 'مخزون الأمان', render: (row) => row.safetyStock },
                { key: 'po', header: 'استلامات متوقعة (PO)', render: (row) => row.openPoQty },
                { key: 'prod', header: 'أوامر إنتاج مفتوحة', render: (row) => row.openProductionQty ?? 0 },
                { key: 'n', header: 'الصافي', render: (row) => <b className="text-danger">{row.netQty}</b> },
                {
                  key: 'p', header: 'المخطط (الدفعة)',
                  render: (row) => (
                    <span>
                      <b>{row.plannedQty}</b>
                      <span className="block text-[10px] text-muted">
                        {LOT_LABEL[row.lotRule] || row.lotRule}
                        {row.minOrderQty != null ? ` · حد أدنى ${row.minOrderQty}` : ''}
                        {row.multipleQty != null ? ` · مضاعف ${row.multipleQty}` : ''}
                        {row.fixedOrderQty != null ? ` · ثابت ${row.fixedOrderQty}` : ''}
                      </span>
                    </span>
                  ),
                },
                {
                  key: 'yield', header: 'عامل العائد Yield',
                  render: (row) => row.wastePercent
                    ? <span className="text-[11px]"><b className="text-warning">{row.wastePercent}% هالك/تحضير</b><span className="block text-[10px] text-muted">×{(row.yieldFactor ?? 1).toFixed(3)}</span></span>
                    : <span className="text-muted">×1</span>,
                },
                { key: 'ob', header: 'يُطلب قبل', render: (row) => row.orderByDate || '—' },
                {
                  key: 'delay', header: `أثر تأخر المورد ${supplierDelay || 0} يوم`,
                  render: (row) => {
                    const arrival = addDays(row.orderByDate, Number(row.leadTimeDays || 0) + (Number(supplierDelay) || 0));
                    const lateDays = daysBetween(row.neededBy, arrival);
                    if (lateDays == null) return <span className="text-muted">—</span>;
                    return lateDays > 0
                      ? <span className="font-bold text-danger">متأخر {lateDays} يوم<br /><span className="text-[10px] font-normal text-muted">وصول {arrival}</span></span>
                      : <span className="text-success">في الموعد<br /><span className="text-[10px] text-muted">وصول {arrival}</span></span>;
                  },
                },
                { key: 'peg', header: 'لماذا نحتاجها؟ (Pegging)', render: (row) => <span className="text-xs text-muted">{pegText(row.pegging)}</span> },
                {
                  key: 'exceptions', header: 'رسائل استثنائية',
                  render: (row) => row.exceptions?.length
                    ? <span className="space-y-0.5">{row.exceptions.map((exception) => <span key={exception.code} className={`block text-[10px] font-bold ${exception.severity === 'CRITICAL' ? 'text-danger' : exception.severity === 'WARNING' ? 'text-warning' : 'text-muted'}`}>{exception.message}</span>)}</span>
                    : <span className="text-success">سليم</span>,
                },
                {
                  key: 'decision', header: 'قرار',
                  render: (row) => canManage && (
                    <span className="flex flex-wrap gap-1">
                      <button className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary" onClick={() => openDecision({ kind: 'MATERIAL', componentProductId: row.componentProductId, warehouseId: row.warehouseId, label: row.componentName, action: 'RESCHEDULE', currentDate: row.orderByDate })}>تقديم/تأجيل</button>
                      <button className="rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-bold text-danger" onClick={() => openDecision({ kind: 'MATERIAL', componentProductId: row.componentProductId, warehouseId: row.warehouseId, label: row.componentName, action: 'CANCEL', currentDate: row.orderByDate })}>إلغاء</button>
                    </span>
                  ),
                },
              ]}
              emptyTitle="لا احتياجات مواد."
            />
          </div>
        )}
        {canManage && (
          <form onSubmit={savePolicy} className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-xs md:grid-cols-8">
            <select required value={policy.productId} onChange={(e) => setPolicy({ ...policy, productId: e.target.value })} className="rounded-lg border border-line px-2 py-1.5 md:col-span-2">
              <option value="">سياسة التخطيط: المنتج</option>
              {data.products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select>
            <select value={policy.lotRule} onChange={(e) => setPolicy({ ...policy, lotRule: e.target.value })} className="rounded-lg border border-line px-2 py-1.5">
              {Object.entries(LOT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input type="number" min="0" step="any" placeholder="كمية ثابتة" value={policy.fixedQty} onChange={(e) => setPolicy({ ...policy, fixedQty: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <input type="number" min="0" step="any" placeholder="حد أدنى" value={policy.minQty} onChange={(e) => setPolicy({ ...policy, minQty: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <input type="number" min="0" step="any" placeholder="حد أقصى" value={policy.maxQty} onChange={(e) => setPolicy({ ...policy, maxQty: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <input type="number" min="0" step="any" placeholder="مضاعف" value={policy.multipleQty} onChange={(e) => setPolicy({ ...policy, multipleQty: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <input type="number" min="0" step="any" placeholder="مخزون الأمان" value={policy.safetyStock} onChange={(e) => setPolicy({ ...policy, safetyStock: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <button type="submit" className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white md:col-span-8">حفظ السياسة</button>
          </form>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-black text-ink"><GitCompareArrows className="h-4 w-4 text-primary" /> مقارنة تشغيلات MRP السابقة</h3>
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <select value={compareA} onChange={(e) => setCompareA(e.target.value)} className="rounded border border-line px-2 py-1">
              <option value="">تشغيل A</option>
              {runs.map((row) => <option key={row.id} value={row.id}>{row.runDate} · {row.id.slice(-6)}</option>)}
            </select>
            <select value={compareB} onChange={(e) => setCompareB(e.target.value)} className="rounded border border-line px-2 py-1">
              <option value="">تشغيل B</option>
              {runs.map((row) => <option key={row.id} value={row.id}>{row.runDate} · {row.id.slice(-6)}</option>)}
            </select>
            <button type="button" onClick={compareRuns} className="rounded bg-primary px-3 py-1 font-bold text-white">مقارنة</button>
          </div>
        </div>
        {compareRows && (
          <DataTable
            ariaLabel="فروقات تشغيلات MRP"
            rows={compareRows}
            rowKey={(row) => row.key}
            dense
            columns={[
              { key: 'label', header: 'البند', render: (row) => row.label },
              { key: 'a', header: 'تشغيل A', render: (row) => row.a.toLocaleString() },
              { key: 'b', header: 'تشغيل B', render: (row) => row.b.toLocaleString() },
              { key: 'delta', header: 'الفرق (B − A)', render: (row) => <span className={`font-bold ${row.delta > 0 ? 'text-danger' : row.delta < 0 ? 'text-success' : 'text-muted'}`}>{row.delta > 0 ? '+' : ''}{row.delta.toLocaleString()}</span> },
            ]}
            emptyTitle="لا فروقات."
          />
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">الإنتاج المخطط (طلب بيع → إنتاج)</h3>
        <SourceGate loadState={loadState} sources={['mrp']} compact>
        <DataTable
          ariaLabel="الإنتاج المخطط"
          rows={planned}
          rowKey={(row) => row.orderItemId}
          columns={[
            { key: 'so', header: 'أمر البيع', render: (row) => <span className="font-mono text-xs">{row.salesOrderNumber}</span> },
            { key: 'customer', header: 'العميل', render: (row) => row.customerName || '—' },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'qty', header: 'الكمية', render: (row) => `${row.quantity} ${row.unit || ''}` },
            { key: 'needed', header: 'مطلوب بحلول', render: (row) => row.neededBy || '—' },
            { key: 'latest', header: 'أحدث بدء', render: (row) => row.latestStartDate || '—' },
            { key: 'bom', header: 'قائمة المواد', render: (row) => <span className="text-xs text-muted">{row.bomName}</span> },
          ]}
          emptyTitle="لا توجد طلبات بيع غير مغطاة."
        />
        </SourceGate>
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">احتياجات المواد الصافية (بعد خصم المتاح المحجوز)</h3>
        <SourceGate loadState={loadState} sources={['mrp']} compact>
        <DataTable
          ariaLabel="احتياجات المواد"
          rows={needs}
          rowKey={(row) => `${row.componentProductId}|${row.warehouseId}`}
          columns={[
            { key: 'component', header: 'المادة', render: (row) => row.componentName },
            { key: 'required', header: 'المطلوب', render: (row) => row.totalRequiredQty },
            { key: 'available', header: 'المتاح للالتزام', render: (row) => row.availableQty },
            { key: 'suggested', header: 'المقترح شراؤه', render: (row) => <b className="text-danger">{row.suggestedQty}</b> },
            { key: 'lead', header: 'مهلة التوريد', render: (row) => `${row.leadTimeDays ?? '—'} يوم` },
            { key: 'neededBy', header: 'مطلوب بحلول', render: (row) => row.neededBy || '—' },
            { key: 'orderBy', header: 'يُطلب قبل', render: (row) => row.orderByDate ? <b className="text-warning">{row.orderByDate}</b> : '—' },
            { key: 'value', header: 'القيمة التقديرية', render: (row) => row.estimatedValue.toLocaleString() },
            { key: 'orders', header: 'أوامر البيع', render: (row) => <span className="text-xs text-muted">{row.orderNumbers.join('، ')}</span> },
          ]}
          emptyTitle="لا توجد احتياجات مواد — المخزون يغطي الطلب."
        />
        </SourceGate>
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">خطة الإنتاج الرئيسية MPS (طلب مستقل)</h3>
        <SourceGate loadState={loadState} sources={['mpsEntries']} compact>
        <DataTable
          ariaLabel="إدخالات MPS"
          rows={mpsEntries}
          rowKey={(row) => row.id}
          columns={[
            { key: 'product', header: 'المنتج', render: (row) => productName(row.productId) },
            { key: 'qty', header: 'الكمية', render: (row) => row.quantity },
            { key: 'need', header: 'مطلوب بحلول', render: (row) => row.needDate },
            { key: 'wh', header: 'المستودع', render: (row) => warehouseName(row.warehouseId) },
            { key: 'status', header: 'الحالة', render: (row) => row.status === 'OPEN' ? 'مفتوح' : 'ملغى' },
            {
              key: 'action', header: '',
              render: (row) => canManage && row.status === 'OPEN' && (
                <button className="rounded bg-danger-soft px-2 py-0.5 text-xs text-danger" onClick={() => run(() => service.cancelMpsEntry(row.id), 'تم إلغاء طلب MPS.')}>إلغاء</button>
              ),
            },
          ]}
          emptyTitle="لا توجد إدخالات MPS."
        />
        </SourceGate>
        {canManage && (
          <form onSubmit={createMps} className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-xs md:grid-cols-6">
            <select required value={mpsForm.productId} onChange={(e) => setMpsForm({ ...mpsForm, productId: e.target.value })} className="rounded-lg border border-line px-2 py-1.5">
              <option value="">المنتج</option>
              {data.products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select>
            <input required type="number" min="0.001" step="any" placeholder="الكمية" value={mpsForm.quantity} onChange={(e) => setMpsForm({ ...mpsForm, quantity: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <input required type="date" value={mpsForm.needDate} onChange={(e) => setMpsForm({ ...mpsForm, needDate: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <select value={mpsForm.warehouseId} onChange={(e) => setMpsForm({ ...mpsForm, warehouseId: e.target.value })} className="rounded-lg border border-line px-2 py-1.5">
              <option value="">المستودع</option>
              {data.warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
            </select>
            {(sites?.length ?? 0) > 0 && (
              <select value={targetSiteId} onChange={(e) => setTargetSiteId(e.target.value)} className="rounded-lg border border-line px-2 py-1.5" title="المصنع">
                <option value="">كل المواقع</option>
                {(sites || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            <input placeholder="ملاحظات" value={mpsForm.notes} onChange={(e) => setMpsForm({ ...mpsForm, notes: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <button type="submit" className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white">إضافة</button>
          </form>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black text-ink">MRP مُدرَّج زمنياً ({data.timePhasedMrp?.weeks || 0} أسابيع)</h3>
          <div className="flex rounded-lg border border-line p-0.5 text-[11px]">
            {([['week', 'أسبوعي'], ['day', 'يومي']] as const).map(([key, label]) => (
              <button key={key} type="button" onClick={() => setTimeView(key)} className={`rounded-md px-2.5 py-1 font-bold ${timeView === key ? 'bg-primary text-white' : 'text-muted'}`}>{label}</button>
            ))}
          </div>
        </div>
        <p className="mb-2 text-[11px] text-muted">طلبات البيع + MPS تُفجَّر عبر قوائم المواد وتُسوّى مخزونياً أسبوعاً بأسبوع (صافي متطلبات لكل دلو).</p>
        <SourceGate loadState={loadState} sources={['timePhasedMrp']} compact>
        {bucketIssues.length > 0
          ? <p className="mb-2 rounded-lg bg-danger-soft p-2 text-[11px] text-danger"><AlertTriangle className="ml-1 inline h-3.5 w-3.5" /> مشاكل في الفترات: {bucketIssues.slice(0, 4).join(' · ')}</p>
          : <p className="mb-2 flex items-center gap-1 text-[11px] text-success"><CheckCircle2 className="h-3.5 w-3.5" /> الفترات مرتبة وسليمة ({buckets.length} أسبوعًا).</p>}
        {timeView === 'week' ? (
          <DataTable
            ariaLabel="MRP أسبوعي"
            rows={buckets}
            rowKey={(row) => row.weekStart}
            columns={[
              { key: 'week', header: 'الأسبوع', render: (row) => <span className="font-mono text-xs">{row.weekStart} ← {row.weekEnd}</span> },
              { key: 'planned', header: 'إنتاج (مبيعات)', render: (row) => row.plannedProduction.length },
              { key: 'mps', header: 'إنتاج (MPS)', render: (row) => row.mpsPlanned.length },
              { key: 'needs', header: 'احتياجات مواد', render: (row) => row.materialNeeds.length },
              { key: 'suggested', header: 'كمية شراء مقترحة', render: (row) => row.materialNeeds.reduce((sum, need) => sum + (Number(need.suggestedQty) || 0), 0).toLocaleString() },
            ]}
            emptyTitle="لا توجد بيانات MRP زمنية."
          />
        ) : (
          <>
            <p className="mb-2 text-[10px] text-muted">العرض اليومي مشتق من تواريخ الاحتياج الفعلية داخل الدلاء الأسبوعية (ليس توزيعًا متناسبًا).</p>
            <DataTable
              ariaLabel="MRP يومي"
              rows={dailyBuckets}
              rowKey={(row) => row.date}
              columns={[
                { key: 'date', header: 'التاريخ', render: (row) => <span className="font-mono text-xs font-bold">{row.date}</span> },
                { key: 'planned', header: 'إنتاج مطلوب (مبيعات)', render: (row) => row.planned.toLocaleString() },
                { key: 'mps', header: 'إنتاج مطلوب (MPS)', render: (row) => row.mps.toLocaleString() },
                { key: 'lines', header: 'أسطر مواد', render: (row) => row.materialLines },
                { key: 'suggested', header: 'شراء مقترح', render: (row) => <b className="text-danger">{row.suggested.toLocaleString()}</b> },
                { key: 'pegs', header: 'المصدر', render: (row) => <span className="text-[10px] text-muted">{row.pegs.join('، ') || '—'}</span> },
              ]}
              emptyTitle="لا توجد احتياجات بتاريخ يومي."
            />
          </>
        )}
        </SourceGate>
      </div>

      <Modal
        open={!!decision}
        onClose={() => setDecision(null)}
        size="sm"
        title={decision ? `${decision.action === 'CANCEL' ? 'إلغاء' : 'تقديم/تأجيل'} مقترح — ${decision.label}` : ''}
        footer={
          <>
            <button className="rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setDecision(null)}>عودة</button>
            <button className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white" onClick={submitDecision}>تأكيد القرار</button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          {decision?.action === 'RESCHEDULE' && (
            <label className="block font-bold text-ink-secondary">
              التاريخ الجديد ({decision.kind === 'PLAN' ? 'مطلوب بحلول' : 'يُطلب قبل'})
              <input type="date" value={decisionDate} onChange={(e) => setDecisionDate(e.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5" />
            </label>
          )}
          <label className="block font-bold text-ink-secondary">
            سبب القرار (إلزامي)
            <input value={decisionReason} onChange={(e) => setDecisionReason(e.target.value)} placeholder="مثال: تأخر المورد / أولوية أمر بيع أعلى" className="mt-1 w-full rounded-lg border border-line px-2 py-1.5" />
          </label>
          <p className="rounded-lg bg-surface-sunken p-2 text-[10px] text-muted">
            القرار يُحفظ داخل تشغيل MRP ويُسجَّل في التدقيق، ويؤثر على التحويل إلى أوامر إنتاج.
          </p>
        </div>
      </Modal>
    </div>
  );
};
