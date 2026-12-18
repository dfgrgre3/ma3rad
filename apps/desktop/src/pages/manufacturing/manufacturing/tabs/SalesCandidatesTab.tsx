import React, { useMemo, useState } from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { InventoryService } from '../../../../services/domains/inventory/InventoryService';
import { addLocalDays, localDateString } from '../../../../utils/shared/date';
import { AlertTriangle, CalendarClock, CheckCircle2, Factory, Link2, PackageSearch } from 'lucide-react';
import type { SalesOrderProductionOverviewRow } from '../../../../services/domains/manufacturing/ManufacturingService/types';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { isSourceFresh } from '../manufacturingShared';

const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'منخفضة' },
  { value: 'MEDIUM', label: 'متوسطة' },
  { value: 'HIGH', label: 'عالية' },
  { value: 'URGENT', label: 'عاجلة' },
];

const inputCls = 'w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs';

const dayDiff = (later: string, earlier: string): number =>
  Math.round((new Date(`${later}T00:00:00`).getTime() - new Date(`${earlier}T00:00:00`).getTime()) / 86_400_000);

const suggestedPriority = (deliveryDate: string | null): string => {
  if (!deliveryDate) return 'MEDIUM';
  const days = dayDiff(deliveryDate, localDateString());
  if (days <= 3) return 'URGENT';
  if (days <= 7) return 'HIGH';
  if (days <= 14) return 'MEDIUM';
  return 'LOW';
};

interface EnrichedRow extends SalesOrderProductionOverviewRow {
  reasons: string[];
  convertible: boolean;
  sourcing: string;
  prioritySuggested: string;
  daysToDelivery: number | null;
}

interface CheckResult {
  materials: Array<{ name: string; required: number; available: number; deficit: number }>;
  centers: Array<{ id: string; name: string; requiredMinutes: number; capacityPerDay: number; days: number; bottleneck: boolean }>;
  totalDays: number;
  proposedStart: string;
  proposedFinish: string;
  lateAgainstDelivery: boolean;
}

export const SalesCandidatesTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId, loadState }) => {
  const [selected, setSelected] = useState<EnrichedRow | null>(null);
  const [form, setForm] = useState({ quantity: '', priority: 'MEDIUM', startDate: '', dueDate: '', notes: '' });
  const [checks, setChecks] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'READY' | 'BLOCKED'>('ALL');
  const [search, setSearch] = useState('');

  const rows = useMemo<EnrichedRow[]>(() => data.salesProductionOverview.map((row) => {
    const reasons: string[] = [];
    if (!row.bomId) reasons.push('لا يوجد BOM نشط — المنتج شراء/تعهيد أو غير مهيأ للتصنيع');
    if (row.remainingQty <= 0) reasons.push('تم تحويل الكمية بالكامل إلى أوامر إنتاج');
    if (row.salesStatus === 'CANCELLED') reasons.push('طلب البيع ملغى');
    if (row.salesStatus === 'COMPLETED') reasons.push('طلب البيع مكتمل');
    const daysToDelivery = row.deliveryDate ? dayDiff(row.deliveryDate, localDateString()) : null;
    return {
      ...row,
      reasons,
      convertible: reasons.length === 0,
      sourcing: row.bomId ? 'تصنيع داخلي' : 'شراء / تعهيد',
      prioritySuggested: suggestedPriority(row.deliveryDate),
      daysToDelivery,
    };
  }), [data.salesProductionOverview]);

  const filtered = rows.filter((row) => {
    if (statusFilter === 'READY' && !row.convertible) return false;
    if (statusFilter === 'BLOCKED' && row.convertible) return false;
    if (search.trim()) {
      const term = search.trim().toLowerCase();
      if (!`${row.salesOrderNumber} ${row.customerName || ''} ${row.productName}`.toLowerCase().includes(term)) return false;
    }
    return true;
  });

  const runChecks = (row: EnrichedRow, quantity: number): CheckResult => {
    const inventory = new InventoryService();
    let materials: CheckResult['materials'] = [];
    if (row.bomId) {
      materials = service.getBomLeafRequirements(row.bomId, quantity).map((leaf) => {
        let available = 0;
        if (row.warehouseId) {
          try {
            const stock: any = inventory.getProductStock(leaf.componentProductId, row.warehouseId);
            available = Number(stock?.availableM2 ?? stock?.quantityM2 ?? 0);
          } catch { available = 0; }
        }
        const required = Number(leaf.quantity) || 0;
        return { name: leaf.componentName || leaf.componentProductId, required, available, deficit: Math.max(0, required - available) };
      });
    }
    const centerMap = new Map<string, CheckResult['centers'][number]>();
    if (row.bomId) {
      for (const op of service.getBomOperations(row.bomId)) {
        const center = data.workCenters.find((candidate) => candidate.id === op.workCenterId);
        const current = centerMap.get(op.workCenterId) ?? {
          id: op.workCenterId,
          name: center?.name || op.workCenterName || op.workCenterId,
          requiredMinutes: 0,
          capacityPerDay: Number(center?.capacityPerDay) || 480,
          days: 0,
          bottleneck: false,
        };
        current.requiredMinutes += (Number(op.setupMinutes) || 0) + (Number(op.minutesPerUnit) || 0) * quantity;
        centerMap.set(op.workCenterId, current);
      }
    }
    const centers = [...centerMap.values()]
      .map((center) => {
        const aps = data.apsCapacity.find((candidate) => candidate.workCenterId === center.id);
        return {
          ...center,
          days: center.capacityPerDay > 0 ? center.requiredMinutes / center.capacityPerDay : 0,
          bottleneck: !!aps?.isBottleneck || (aps?.utilizationPercent ?? 0) > 100,
        };
      })
      .sort((a, b) => b.days - a.days);
    const totalDays = Math.max(1, Math.ceil(centers[0]?.days || 1));
    const finish = row.deliveryDate
      ? row.deliveryDate
      : localDateString(addLocalDays(new Date(), totalDays));
    const start = localDateString(addLocalDays(new Date(`${finish}T00:00:00`), -totalDays));
    return {
      materials,
      centers,
      totalDays,
      proposedStart: start,
      proposedFinish: finish,
      lateAgainstDelivery: start < localDateString(),
    };
  };

  const openFor = (row: EnrichedRow) => {
    setSelected(row);
    setForm({
      quantity: String(row.remainingQty),
      priority: row.prioritySuggested,
      startDate: '',
      dueDate: row.deliveryDate || '',
      notes: '',
    });
    try {
      setChecks(runChecks(row, row.remainingQty));
    } catch {
      setChecks(null);
    }
  };

  const recalc = (quantity: number) => {
    if (!selected || !(quantity > 0)) { setChecks(null); return; }
    try { setChecks(runChecks(selected, quantity)); }
    catch (error: any) { toast.error(error?.message || 'تعذر حساب الطاقة والمواد.'); setChecks(null); }
  };

  const createFromItem = async () => {
    if (!selected) return;
    const quantity = form.quantity === '' ? selected.remainingQty : Number(form.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) { toast.error('أدخل كمية صحيحة أكبر من صفر.'); return; }
    if (quantity - selected.remainingQty > 1e-6) { toast.error(`الكمية تتجاوز المتبقي غير المحوّل (${selected.remainingQty}).`); return; }
    setBusy(true);
    try {
      const order = await service.createProductionOrderFromSalesItem(selected.orderItemId, {
        quantity,
        bomId: selected.bomId || undefined,
        priority: form.priority as any,
        startDate: form.startDate || checks?.proposedStart || undefined,
        dueDate: form.dueDate || undefined,
        warehouseId: selected.warehouseId || undefined,
        siteId: siteId || undefined,
        notes: form.notes || undefined,
      });
      toast.success(`تم إنشاء أمر الإنتاج ${order.orderNumber} وربطه بطلب البيع ${selected.salesOrderNumber}.`);
      setSelected(null);
      setChecks(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إنشاء أمر الإنتاج.');
    } finally {
      setBusy(false);
    }
  };

  const kpis = useMemo(() => ({
    total: rows.length,
    convertible: rows.filter((row) => row.convertible).length,
    blocked: rows.filter((row) => !row.convertible).length,
    partial: rows.filter((row) => row.convertedQty > 0 && row.remainingQty > 0).length,
    delivered: rows.reduce((sum, row) => sum + (Number(row.deliveredQty) || 0), 0),
    ordered: rows.reduce((sum, row) => sum + (Number(row.orderedQty) || 0), 0),
  }), [rows]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {([
          ['بنود البيع', kpis.total, 'text-ink'],
          ['قابلة للتحويل', kpis.convertible, 'text-success'],
          ['ممنوعة ولها سبب', kpis.blocked, kpis.blocked ? 'text-danger' : 'text-ink'],
          ['تحويل جزئي قائم', kpis.partial, 'text-warning'],
          ['الكمية المطلوبة', kpis.ordered, 'text-ink'],
          ['المسلّم', kpis.delivered, 'text-primary'],
        ] as Array<[string, React.ReactNode, string]>).map(([label, value, cls]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-3 text-center">
            <p className="text-[10px] font-bold text-muted">{label}</p>
            <p className={`mt-1 text-xl font-black ${cls}`}>{typeof value === 'number' ? value.toLocaleString() : value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Factory className="h-4 w-4 text-primary" />
            <div>
              <h3 className="text-sm font-black text-ink">تحويل أوامر البيع إلى إنتاج (Make-to-Order)</h3>
              <p className="text-[11px] text-muted">طلب العميل ← الإنتاج ← المخزون ← التسليم، دون تكرار الكمية.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث: طلب/عميل/منتج" className="rounded-lg border border-line bg-surface px-2 py-1" />
            {([['ALL', 'الكل'], ['READY', 'قابلة للتحويل'], ['BLOCKED', 'ممنوعة']] as const).map(([key, label]) => (
              <button key={key} onClick={() => setStatusFilter(key)} className={`rounded-full px-2.5 py-1 font-bold ${statusFilter === key ? 'bg-primary text-white' : 'bg-surface-sunken text-ink-secondary'}`}>{label}</button>
            ))}
          </div>
        </div>
        <SourceGate loadState={loadState} sources={['salesProductionOverview']} compact>
        <DataTable
          ariaLabel="متابعة أوامر البيع والإنتاج"
          rows={filtered}
          rowKey={(row) => row.orderItemId}
          minWidth={1200}
          dense
          columns={[
            { key: 'order', header: 'طلب البيع', render: (row) => <span className="font-mono text-xs">{row.salesOrderNumber}<span className="block text-[10px] text-muted">{row.salesStatus}</span></span> },
            { key: 'customer', header: 'العميل', render: (row) => row.customerName || '—' },
            {
              key: 'product', header: 'المنتج',
              render: (row) => (
                <span>
                  <span className="font-bold text-ink">{row.productName}</span>
                  <span className={`mt-0.5 block w-fit rounded-full px-1.5 py-0.5 text-[9px] font-bold ${row.bomId ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'}`}>{row.sourcing}</span>
                </span>
              ),
            },
            { key: 'ordered', header: 'مطلوب', render: (row) => `${row.orderedQty.toLocaleString()} ${row.unit || ''}` },
            { key: 'converted', header: 'محوَّل', render: (row) => <span className={row.convertedQty > 0 ? 'font-bold text-primary' : ''}>{row.convertedQty.toLocaleString()}</span> },
            { key: 'produced', header: 'مُنتج', render: (row) => <span className={row.producedQty > 0 ? 'font-bold text-success' : ''}>{row.producedQty.toLocaleString()}</span> },
            { key: 'delivered', header: 'مسلَّم', render: (row) => <span className={row.deliveredQty > 0 ? 'font-bold text-primary' : ''}>{row.deliveredQty.toLocaleString()}</span> },
            { key: 'remaining', header: 'متبقي للتحويل', render: (row) => <b className={row.remainingQty > 0 ? 'text-warning' : 'text-success'}>{row.remainingQty.toLocaleString()}</b> },
            {
              key: 'delivery', header: 'التسليم',
              render: (row) => (
                <span className={row.daysToDelivery != null && row.daysToDelivery < 0 ? 'font-bold text-danger' : ''}>
                  {row.deliveryDate || '—'}
                  {row.daysToDelivery != null && <span className="block text-[10px] text-muted">{row.daysToDelivery < 0 ? `متأخر ${Math.abs(row.daysToDelivery)} يوم` : `خلال ${row.daysToDelivery} يوم`}</span>}
                </span>
              ),
            },
            {
              key: 'priority', header: 'أولوية مقترحة',
              render: (row) => <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${row.prioritySuggested === 'URGENT' ? 'bg-danger-soft text-danger' : row.prioritySuggested === 'HIGH' ? 'bg-warning-soft text-warning' : 'bg-surface-sunken text-ink-secondary'}`}>{PRIORITY_OPTIONS.find((option) => option.value === row.prioritySuggested)?.label}</span>,
            },
            {
              key: 'bom', header: 'BOM / Routing',
              render: (row) => (
                <span className="text-[11px]">
                  {row.bomName || <span className="text-danger">لا يوجد BOM</span>}
                  <span className="block text-[10px] text-muted">{row.routeCode ? `${row.routeCode} v${row.routeVersion}` : 'بدون Routing معتمد'}</span>
                </span>
              ),
            },
            {
              key: 'links', header: 'أوامر الإنتاج',
              render: (row) => row.productionOrderNumbers.length === 0
                ? '—'
                : <span className="flex flex-wrap gap-1">{row.productionOrderNumbers.map((number) => <span key={number} className="rounded bg-accent-soft px-1.5 py-0.5 font-mono text-[10px] text-primary">{number}</span>)}</span>,
            },
            {
              key: 'status', header: 'الحالة / سبب المنع',
              render: (row) => row.convertible
                ? <span className="flex items-center gap-1 text-[11px] font-bold text-success"><CheckCircle2 className="h-3 w-3" /> قابلة للتحويل</span>
                : <span className="flex items-start gap-1 text-[11px] text-danger"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /><span>{row.reasons.join('؛ ')}</span></span>,
            },
            {
              key: 'action', header: 'إجراء',
              render: (row) => canManage && (
                <button
                  className="rounded bg-accent-soft px-2 py-1 text-xs font-bold text-primary disabled:opacity-40"
                  disabled={!row.convertible}
                  onClick={() => openFor(row)}
                >
                  تحويل
                </button>
              ),
            },
          ]}
          emptyTitle="لا توجد بنود بيع."
          emptyDescription="تظهر بنود أوامر البيع المؤهلة وغير المؤهلة هنا مع سبب المنع."
        />
        </SourceGate>
      </div>

      <Modal
        open={!!selected}
        onClose={() => !busy && setSelected(null)}
        title={selected ? `تحويل إلى إنتاج — ${selected.productName}` : ''}
        description={selected ? `${selected.salesOrderNumber} · ${selected.customerName || 'بدون عميل'} · مطلوب ${selected.orderedQty} · محوَّل ${selected.convertedQty} · متبقي ${selected.remainingQty}` : ''}
        icon={<Factory className="h-5 w-5 text-primary" />}
        size="lg"
        busy={busy}
        footer={
          <>
            <button disabled={busy} onClick={() => setSelected(null)} className="rounded-lg px-3 py-1.5 text-sm text-ink-secondary">إلغاء</button>
            <button
              disabled={busy || !checks || Boolean(loadState && (!isSourceFresh(loadState, 'workCenters') || !isSourceFresh(loadState, 'apsCapacity')))}
              onClick={createFromItem}
              className="rounded-lg bg-primary px-4 py-1.5 text-sm font-bold text-white disabled:opacity-50"
            >إنشاء أمر إنتاج</button>
          </>
        }
      >
        {selected && (
          <div className="space-y-3 text-xs">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-line p-2"><span className="text-[10px] text-muted">الكمية المتبقية</span><div className="font-black text-warning">{selected.remainingQty.toLocaleString()}</div></div>
              <div className="rounded-lg border border-line p-2"><span className="text-[10px] text-muted">المُنتج / المسلَّم</span><div className="font-black text-ink">{selected.producedQty.toLocaleString()} / {selected.deliveredQty.toLocaleString()}</div></div>
              <div className="rounded-lg border border-line p-2"><span className="text-[10px] text-muted">التسليم المتفق</span><div className="font-black text-ink">{selected.deliveryDate || '—'}</div></div>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block font-bold text-ink-secondary">الكمية (جزئية مسموحة)</span>
                <input
                  type="number" min="0.001" step="any" max={selected.remainingQty}
                  value={form.quantity}
                  onChange={(e) => { setForm({ ...form, quantity: e.target.value }); recalc(Number(e.target.value)); }}
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="mb-1 block font-bold text-ink-secondary">الأولوية</span>
                <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputCls}>
                  {PRIORITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block font-bold text-ink-secondary">الاستحقاق</span>
                <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={inputCls} />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block font-bold text-ink-secondary">ملاحظات</span>
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />
            </label>

            <SourceGate loadState={loadState} sources={['workCenters', 'apsCapacity']} compact>
            {checks && (
              <div className="space-y-2 rounded-lg border border-line p-2">
                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  <span className={`rounded-full px-2 py-0.5 font-bold ${checks.lateAgainstDelivery ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
                    <CalendarClock className="ml-1 inline h-3 w-3" /> مقترح: {checks.proposedStart} → {checks.proposedFinish} ({checks.totalDays} يوم)
                  </span>
                  {checks.lateAgainstDelivery && <span className="font-bold text-danger">البدء المقترح قبل اليوم — خطر تأخير عن التسليم.</span>}
                  <span className={`rounded-full px-2 py-0.5 font-bold ${checks.materials.some((row) => row.deficit > 0) ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
                    <PackageSearch className="ml-1 inline h-3 w-3" /> عجز المواد: {checks.materials.reduce((sum, row) => sum + row.deficit, 0).toLocaleString()}
                  </span>
                </div>

                <div className="grid gap-2 lg:grid-cols-2">
                  <div>
                    <div className="mb-1 flex items-center gap-1 font-black text-ink">المواد <Link2 className="h-3 w-3" /></div>
                    <div className="max-h-40 overflow-y-auto rounded border border-line">
                      <table className="ui-data-table erp-table--dense text-[10px]">
                        <caption className="sr-only">توافر خامات أمر البيع</caption>
                        <thead><tr><th>الخامة</th><th>مطلوب</th><th>متاح</th><th>عجز</th></tr></thead>
                        <tbody>
                          {checks.materials.length === 0 && <tr><td colSpan={4} className="text-center text-muted">لا توجد قائمة مواد.</td></tr>}
                          {checks.materials.map((row) => (
                            <tr key={row.name}><td>{row.name}</td><td>{row.required}</td><td>{row.available}</td><td className={row.deficit ? 'font-bold text-danger' : 'text-success'}>{row.deficit}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 font-black text-ink">الطاقة والاختناق</div>
                    <div className="max-h-40 overflow-y-auto rounded border border-line">
                      <table className="ui-data-table erp-table--dense text-[10px]">
                        <caption className="sr-only">طاقة مراكز العمل</caption>
                        <thead><tr><th>المركز</th><th>دقائق</th><th>سعة/يوم</th><th>أيام</th><th>الحالة</th></tr></thead>
                        <tbody>
                          {checks.centers.length === 0 && <tr><td colSpan={5} className="text-center text-muted">لا توجد عمليات.</td></tr>}
                          {checks.centers.map((row) => (
                            <tr key={row.id}><td>{row.name}</td><td>{Math.round(row.requiredMinutes)}</td><td>{row.capacityPerDay}</td><td>{row.days.toFixed(1)}</td><td>{row.bottleneck || row.days > 1 ? <span className="font-bold text-danger">اختناق</span> : <span className="text-success">سليم</span>}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
                {!selected.warehouseId && <p className="text-[10px] text-warning">طلب البيع بلا مخزن محدد — تعذر التحقق من المخزون الفعلي.</p>}
              </div>
            )}
            </SourceGate>
          </div>
        )}
      </Modal>
    </div>
  );
};
