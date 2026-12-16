import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import type { TabProps } from './OverviewTab';
import type { MrpPeg, MrpPlannedOrder, MrpRunRecord, MrpRunResult } from '../../../../services/domains/manufacturing/ManufacturingService/types';

/**
 * MRP tab: uncovered sales demand + MPS entries exploded through BOMs,
 * netted against available-to-promise stock → planned production + material
 * purchase needs, plus the weekly time-phased MRP buckets.
 */
export const MrpTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId, sites }) => {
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
  const savePolicy = (event: React.FormEvent) => {
    event.preventDefault();
    run(() => service.setProductPolicy({
      productId: policy.productId, lotRule: policy.lotRule,
      fixedQty: policy.fixedQty, minQty: policy.minQty, maxQty: policy.maxQty,
      multipleQty: policy.multipleQty, safetyStock: policy.safetyStock || 0,
    }), 'تم حفظ سياسة التخطيط للمنتج.');
  };
  const LOT_LABEL: Record<string, string> = { LOT_FOR_LOT: 'دفعة بدفعة', FIXED_QTY: 'كمية ثابتة', MIN_MAX_MULTIPLE: 'حد أدنى/أقصى/مضاعف' };
  const pegText = (pegs: MrpPeg[] = []) => pegs.filter((p) => p.kind !== 'PARENT').map((p) => p.label).join('، ') || '—';
  const runPlanned: MrpPlannedOrder[] = activeRun?.result?.plannedOrders || [];
  const runMaterials: MrpRunResult['materials'] = activeRun?.result?.materials || [];

  const planned = data.mrp?.plannedProduction || [];
  const needs = data.mrp?.materialNeeds || [];
  const mpsEntries = data.mpsEntries || [];
  const buckets = data.timePhasedMrp?.buckets || [];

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
              key: 'action', header: '',
              render: (row) => (
                <span className="flex gap-1">
                  <button className="rounded bg-surface-sunken px-2 py-0.5 text-xs" onClick={() => openRun(row.id)}>عرض</button>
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
              ]}
              emptyTitle="لا توجد أوامر مخططة في هذا التشغيل."
            />
            <DataTable
              ariaLabel="احتياجات المواد المصافاة"
              rows={runMaterials}
              rowKey={(row) => `${row.componentProductId}|${row.warehouseId}`}
              columns={[
                { key: 'c', header: 'المادة', render: (row) => row.componentName },
                { key: 'g', header: 'الإجمالي', render: (row) => row.grossQty },
                { key: 'oh', header: 'المخزون', render: (row) => row.onHandQty },
                { key: 'ss', header: 'مخزون الأمان', render: (row) => row.safetyStock },
                { key: 'po', header: 'أوامر شراء مفتوحة', render: (row) => row.openPoQty },
                { key: 'n', header: 'الصافي', render: (row) => <b className="text-danger">{row.netQty}</b> },
                { key: 'p', header: 'المخطط (بعد الدفعة)', render: (row) => `${row.plannedQty} — ${LOT_LABEL[row.lotRule] || row.lotRule}` },
                { key: 'ob', header: 'يُطلب قبل', render: (row) => row.orderByDate || '—' },
                { key: 'peg', header: 'المصدر', render: (row) => <span className="text-xs text-muted">{pegText(row.pegging)}</span> },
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
        <h3 className="mb-2 text-sm font-black text-ink">الإنتاج المخطط (طلب بيع → إنتاج)</h3>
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
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">احتياجات المواد الصافية (بعد خصم المتاح المحجوز)</h3>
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
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">خطة الإنتاج الرئيسية MPS (طلب مستقل)</h3>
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
        <h3 className="mb-1 text-sm font-black text-ink">MRP مُدرَّج زمنياً ({data.timePhasedMrp?.weeks || 0} أسابيع)</h3>
        <p className="mb-2 text-[11px] text-muted">طلبات البيع + MPS تُفجَّر عبر قوائم المواد وتُسوّى مخزونياً أسبوعاً بأسبوع (صافي متطلبات لكل دلو).</p>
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
      </div>
    </div>
  );
};
