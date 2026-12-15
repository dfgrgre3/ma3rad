import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, Eye, Plus, Send, ShieldAlert, Trash2, Unlock, XCircle } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  COUNT_TYPE_LABEL, type CountStatus, type CountType, type ExpiryLotRow, type ExpiryOverview, type StockCount,
} from '../../../services/domains/restaurant/RestaurantStockControlService';
import { createRoutedRestaurantStockControlService } from '../../../services/domains/restaurant/restaurantStockControlLanOps';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { ConfirmModal } from '../shared/ConfirmModal';
import { PromptModal } from '../shared/PromptModal';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const COUNT_STATUS_LABEL: Record<CountStatus, string> = { DRAFT: 'مسودة', SUBMITTED: 'بانتظار الاعتماد', APPROVED: 'معتمد', REJECTED: 'مرفوض' };
const COUNT_STATUS_CLASS: Record<CountStatus, string> = {
  DRAFT: 'bg-surface-muted text-muted', SUBMITTED: 'bg-warning-soft text-warning', APPROVED: 'bg-success-soft text-success', REJECTED: 'bg-danger-soft text-danger',
};
const QUARANTINE_LABEL = { HELD: 'محجور', DISPOSAL_PENDING: 'التخلص قيد الاعتماد', RELEASED: 'مُفرج عنه', DISPOSED: 'تم التخلص' } as const;

type Tab = 'expiry' | 'counts' | 'dead';
type LotFilter = 'attention' | 'expired' | 'near' | 'held' | 'all';

export const RestaurantStockControlPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const can = usePermission();
  const canManage = can('restaurant.waste.manage');
  const canApprove = can('restaurant.waste.approve');
  const service = useMemo(() => createRoutedRestaurantStockControlService(), []);
  const inventory = useMemo(() => new InventoryService(), []);

  const [tab, setTab] = useState<Tab>('expiry');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alertDays, setAlertDays] = useState(7);
  const [lotFilter, setLotFilter] = useState<LotFilter>('attention');
  const [overview, setOverview] = useState<ExpiryOverview | null>(null);
  const [counts, setCounts] = useState<StockCount[]>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [holding, setHolding] = useState<ExpiryLotRow | null>(null);
  const [releasing, setReleasing] = useState<ExpiryLotRow | null>(null);
  const [disposing, setDisposing] = useState<ExpiryLotRow | null>(null);
  const [newCount, setNewCount] = useState<{ countType: CountType; warehouseId: string; notes: string; sampleSize: string; productIds: string[]; search: string; isBlind: boolean; freezeMovements: boolean } | null>(null);
  const [secondEntries, setSecondEntries] = useState<Record<string, string>>({});
  const [deadStock, setDeadStock] = useState<Array<{ productId: string; productName: string; warehouseName: string | null; qty: number; unitCost: number; value: number; lastOutAt: string | null }>>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string; sku?: string | null }>>([]);
  const [active, setActive] = useState<StockCount | null>(null);
  const [entries, setEntries] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<StockCount | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; label: string; run: () => void } | null>(null);

  const load = () => {
    setLoading(true);
    try {
      setOverview(service.getExpiryOverview(alertDays));
      setCounts(service.getCounts());
      setWarehouses(inventory.getAllWarehouses());
      setProducts(new ProductService().getProductOptions());
      try { setDeadStock(service.getDeadStockReport(30)); } catch { setDeadStock([]); }
    } catch (e: any) { toast.error('تعذر تحميل البيانات', e?.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [alertDays]);

  const run = async (fn: () => unknown, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); load(); return true; }
    catch (e: any) { toast.error('تعذر تنفيذ العملية', e?.message); return false; }
    finally { setBusy(false); }
  };

  const openCount = (c: StockCount) => {
    try {
      const full = service.getCount(c.id);
      setActive(full);
      setEntries(Object.fromEntries((full.lines ?? []).map((l) => [l.id, l.countedQty == null ? '' : String(l.countedQty)])));
      setSecondEntries(Object.fromEntries((full.lines ?? []).map((l) => [l.id, l.secondCountedQty == null ? '' : String(l.secondCountedQty)])));
    } catch (e: any) { toast.error(e?.message); }
  };

  const saveEntries = async (submit: boolean) => {
    if (!active) return;
    setBusy(true);
    try {
      await service.saveCountLines(active.id, (active.lines ?? []).map((l) => ({
        lineId: l.id, countedQty: entries[l.id] === '' || entries[l.id] == null ? null : Number(entries[l.id]),
      })));
      const sec = (active.lines ?? []).filter((l) => secondEntries[l.id] !== '' && secondEntries[l.id] != null && (l.needsSecondCount || (!active.isBlind && entries[l.id] !== '' && Math.abs(Number(entries[l.id]) - l.bookQty) > 0.0001)));
      if (sec.length) await service.saveSecondCount(active.id, sec.map((l) => ({ lineId: l.id, secondCountedQty: Number(secondEntries[l.id]) })));
      if (submit) await service.submitCount(active.id);
      toast.success(submit ? 'تم الحفظ والإرسال للاعتماد' : 'تم حفظ الكميات');
      const refreshed = service.getCount(active.id);
      setActive(submit ? null : refreshed);
      load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const lots = (overview?.lots ?? []).filter((l) => {
    if (lotFilter === 'expired') return l.isExpired;
    if (lotFilter === 'near') return l.isNearExpiry;
    if (lotFilter === 'held') return !!l.quarantineStatus;
    if (lotFilter === 'attention') return l.isExpired || l.isNearExpiry || l.fefoAlert || !!l.quarantineStatus;
    return true;
  });

  const lotColumns: DataTableColumn<ExpiryLotRow>[] = [
    { key: 'product', header: 'الصنف', render: (l) => <span className="font-medium">{l.productName}</span> },
    { key: 'wh', header: 'المخزن', render: (l) => l.warehouseName ?? '—' },
    { key: 'lot', header: 'التشغيلة', render: (l) => l.lotNumber ?? '—' },
    { key: 'exp', header: 'الانتهاء', render: (l) => l.expiryDate },
    {
      key: 'days', header: 'المتبقي', render: (l) => (
        <span className={`rounded-full px-2 py-0.5 text-xs ${l.isExpired ? 'bg-danger-soft text-danger' : l.isNearExpiry ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>
          {l.isExpired ? `منتهي منذ ${Math.abs(l.daysToExpiry)} يوم` : l.daysToExpiry === 0 ? 'ينتهي اليوم' : `${l.daysToExpiry} يوم`}
        </span>
      ),
    },
    { key: 'qty', header: 'الكمية', render: (l) => l.quantityRemaining },
    { key: 'val', header: 'القيمة', render: (l) => currency.format(l.value) },
    {
      key: 'fefo', header: 'FEFO', render: (l) => (l.fefoAlert
        ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning" title="استخدم هذه التشغيلة أولًا قبل الأحدث">استخدمها أولًا</span>
        : <span className="text-xs text-muted">#{l.fefoRank}</span>),
    },
    { key: 'q', header: 'الحالة', render: (l) => (l.quarantineStatus ? <span className="text-xs text-danger">{QUARANTINE_LABEL[l.quarantineStatus]}</span> : '—') },
    {
      key: 'actions', header: '', render: (l) => (
        <div className="flex gap-1">
          {canManage && !l.quarantineStatus && (
            <Button size="sm" variant="ghost" iconOnly title="حجر التشغيلة" leadingIcon={<ShieldAlert size={14} />} onClick={() => setHolding(l)} />
          )}
          {canApprove && l.quarantineStatus === 'HELD' && !l.isExpired && (
            <Button size="sm" variant="ghost" iconOnly title="الإفراج" leadingIcon={<Unlock size={14} />}
              onClick={() => setReleasing(l)} />
          )}
          {canManage && l.quarantineStatus !== 'DISPOSAL_PENDING' && (l.isExpired || l.quarantineStatus === 'HELD') && (
            <Button size="sm" variant="ghost" iconOnly title="التخلص (إعدام)" leadingIcon={<Trash2 size={14} className="text-danger" />} onClick={() => setDisposing(l)} />
          )}
          {l.quarantineStatus === 'DISPOSAL_PENDING' && (
            <Button size="sm" variant="ghost" iconOnly title="متابعة الاعتماد في الهالك" leadingIcon={<Eye size={14} />} onClick={() => navigate('/restaurant/waste')} />
          )}
        </div>
      ),
    },
  ];

  const countColumns: DataTableColumn<StockCount>[] = [
    { key: 'n', header: 'المرجع', render: (c) => <span className="font-medium">{c.countNumber}</span> },
    { key: 't', header: 'النوع', render: (c) => COUNT_TYPE_LABEL[c.countType] },
    { key: 'w', header: 'المخزن', render: (c) => c.warehouseName },
    { key: 'd', header: 'التاريخ', render: (c) => c.date },
    { key: 'l', header: 'الأصناف', render: (c) => c.lineCount },
    { key: 'diff', header: 'قيمة الفرق', render: (c) => <b className={c.differenceValue < 0 ? 'text-danger' : ''}>{currency.format(c.differenceValue)}</b> },
    { key: 'u', header: 'أنشأه', render: (c) => c.createdByName ?? '—' },
    { key: 'a', header: 'اعتمده', render: (c) => c.approvedByName ?? '—' },
    { key: 's', header: 'الحالة', render: (c) => <span className={`rounded-full px-2 py-0.5 text-xs ${COUNT_STATUS_CLASS[c.status]}`}>{COUNT_STATUS_LABEL[c.status]}</span> },
    { key: 'x', header: '', render: (c) => <Button size="sm" variant="ghost" iconOnly title="فتح" leadingIcon={<Eye size={14} />} onClick={() => openCount(c)} /> },
  ];

  const editable = !!active && (active.status === 'DRAFT' || active.status === 'REJECTED') && canManage;

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="الجرد وإدارة الصلاحية" description="الأصناف المنتهية وقريبة الانتهاء وتنبيهات FEFO والحجر والتخلص، وجرد كامل/جزئي/يومي/مفاجئ مع اعتماد الفروقات"
        actions={(
          <div className="flex flex-wrap gap-2">
            {canManage && tab === 'counts' && (
              <Button variant="primary" leadingIcon={<Plus size={16} />} onClick={() => setNewCount({ countType: 'PARTIAL', warehouseId: warehouses[0]?.id ?? '', notes: '', sampleSize: '10', productIds: [], search: '', isBlind: false, freezeMovements: false })}>جرد جديد</Button>
            )}
          </div>
        )} />

      <div className="flex gap-2">
        <Button variant={tab === 'expiry' ? 'primary' : 'secondary'} leadingIcon={<CalendarClock size={14} />} onClick={() => setTab('expiry')}>الصلاحية وFEFO</Button>
        <Button variant={tab === 'counts' ? 'primary' : 'secondary'} leadingIcon={<ClipboardList size={14} />} onClick={() => setTab('counts')}>عمليات الجرد</Button>
        <Button variant={tab === 'dead' ? 'primary' : 'secondary'} leadingIcon={<AlertTriangle size={14} />} onClick={() => setTab('dead')}>المخزون الراكد (30 يومًا)</Button>
      </div>

      {loading ? <LoadingState /> : tab === 'expiry' ? (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatCard label="أصناف منتهية" value={`${overview?.expiredCount ?? 0} (${currency.format(overview?.expiredValue ?? 0)})`} icon={<AlertTriangle size={18} />} tone={overview?.expiredCount ? 'danger' : 'default'} />
            <StatCard label={`تنتهي خلال ${alertDays} يوم`} value={`${overview?.nearCount ?? 0} (${currency.format(overview?.nearValue ?? 0)})`} icon={<CalendarClock size={18} />} tone={overview?.nearCount ? 'warning' : 'default'} />
            <StatCard label="تنبيهات FEFO" value={overview?.fefoAlertCount ?? 0} icon={<AlertTriangle size={18} />} tone={overview?.fefoAlertCount ? 'warning' : 'default'} />
            <StatCard label="محجور / قيد التخلص" value={overview?.heldCount ?? 0} icon={<ShieldAlert size={18} />} />
            <StatCard label="إجمالي التشغيلات" value={overview?.lots.length ?? 0} icon={<ClipboardList size={18} />} />
          </div>
          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <select className="rounded-lg border px-2 py-1" value={lotFilter} onChange={(e) => setLotFilter(e.target.value as LotFilter)}>
                <option value="attention">تحتاج إجراء</option><option value="expired">المنتهية</option><option value="near">قريبة الانتهاء</option>
                <option value="held">المحجورة</option><option value="all">كل التشغيلات</option>
              </select>
              <label className="flex items-center gap-1">تنبيه قبل
                <input type="number" min={1} max={90} className="w-16 rounded-lg border px-2 py-1" value={alertDays}
                  onChange={(e) => setAlertDays(Math.max(1, Number(e.target.value) || 7))} /> يوم</label>
              <span className="text-muted">FEFO: الأقدم صلاحية يُصرف أولًا — الحجر يمنع صرف التشغيلة، والتخلص يمر بالهالك المعتمد فقط. المنتهية تُمنع من البيع.</span>
              {canManage && <Button size="sm" variant="secondary" onClick={() => run(async () => { const n = await service.sweepExpiredLots(); toast.success(`تم حجر ${n} تشغيلة منتهية تلقائيًا`); }, 'اكتمل الحجز التلقائي')}>حجر تلقائي للمنتهي</Button>}
            </div>
            <DataTable ariaLabel="تشغيلات الصلاحية" columns={lotColumns} rows={lots} rowKey={(l) => l.lotId}
              emptyTitle="لا توجد تشغيلات تحتاج إجراء" emptyDescription="سجّل تواريخ الصلاحية عند الاستلام لتفعيل التنبيهات" />
          </Card>
        </>
      ) : tab === 'dead' ? (
        <Card className="p-4">
          <div className="grid grid-cols-2 gap-2 mb-3">
            <StatCard label="أصناف راكدة" value={String(deadStock.length)} tone={deadStock.length ? 'warning' : 'success'} />
            <StatCard label="قيمة الراكد المجمدة" value={currency.format(deadStock.reduce((s, d) => s + d.value, 0))} tone="default" />
          </div>
          <DataTable ariaLabel="المخزون الراكد" rows={deadStock} rowKey={(d) => `${d.productId}|${d.warehouseName ?? ''}`}
            columns={[
              { key: 'p', header: 'الصنف', render: (d) => d.productName },
              { key: 'w', header: 'المخزن', render: (d) => d.warehouseName ?? '—' },
              { key: 'q', header: 'الكمية', render: (d) => d.qty },
              { key: 'v', header: 'القيمة', render: (d) => currency.format(d.value) },
              { key: 'l', header: 'آخر صرف', render: (d) => d.lastOutAt ?? 'أبدًا' },
            ]} emptyTitle="لا مخزون راكد" emptyDescription="كل الأصناف ذات الرصيد صُرفت خلال 30 يومًا" />
        </Card>
      ) : (
        <Card className="p-4">
          <DataTable ariaLabel="عمليات الجرد" columns={countColumns} rows={counts} rowKey={(c) => c.id}
            emptyTitle="لا توجد عمليات جرد" emptyDescription="ابدأ جردًا كاملًا أو جزئيًا أو يوميًا للمواد الحساسة" />
        </Card>
      )}

      {/* New count */}
      <Modal open={!!newCount} onClose={() => setNewCount(null)} title="عملية جرد جديدة" size="md"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setNewCount(null)}>إلغاء</Button>
            <Button variant="primary" loading={busy} disabled={!newCount?.warehouseId || (newCount.countType === 'PARTIAL' && newCount.productIds.length === 0)}
              onClick={async () => {
                if (!newCount) return;
                const ok = await run(async () => {
                  const created = await service.createCount({
                    countType: newCount.countType, warehouseId: newCount.warehouseId, notes: newCount.notes,
                    sampleSize: Number(newCount.sampleSize) || 10,
                    productIds: newCount.countType === 'PARTIAL' ? newCount.productIds : undefined,
                    isBlind: newCount.isBlind, freezeMovements: newCount.freezeMovements,
                  });
                  setNewCount(null); openCount(created);
                }, 'تم فتح الجرد');
                void ok;
              }}>فتح</Button>
          </>
        )}>
        {newCount && (
          <div className="space-y-3">
            <FormField label="نوع الجرد" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={newCount.countType} onChange={(e) => setNewCount({ ...newCount, countType: e.target.value as CountType })}>
                {(Object.keys(COUNT_TYPE_LABEL) as CountType[]).map((t) => <option key={t} value={t}>{COUNT_TYPE_LABEL[t]}</option>)}
              </select>
            </FormField>
            <FormField label="المخزن" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={newCount.warehouseId} onChange={(e) => setNewCount({ ...newCount, warehouseId: e.target.value })}>
                <option value="">اختر…</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </FormField>
            {newCount.countType === 'SURPRISE' && (
              <FormField label="عدد الأصناف العشوائية"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={newCount.sampleSize} onChange={(e) => setNewCount({ ...newCount, sampleSize: e.target.value })} /></FormField>
            )}
            <p className="text-xs text-muted">
              {newCount.countType === 'FULL' && 'يشمل كل الأصناف ذات الرصيد في المخزن.'}
              {newCount.countType === 'PARTIAL' && 'اختر الأصناف المراد جردها من القائمة أدناه.'}
              {newCount.countType === 'DAILY_SENSITIVE' && 'يشمل الأصناف المفعّل لها تتبع الصلاحية (المواد الحساسة).'}
              {newCount.countType === 'SURPRISE' && 'يختار النظام أصنافًا عشوائية دون إشعار مسبق.'}
            </p>
            {newCount.countType === 'PARTIAL' && (
              <div className="space-y-1">
                <input className="w-full rounded-lg border px-2 py-1 text-xs" placeholder="بحث عن صنف" value={newCount.search} onChange={(e) => setNewCount({ ...newCount, search: e.target.value })} />
                <div className="max-h-40 overflow-auto rounded border p-1 text-xs">
                  {products.filter((p) => !newCount.search.trim() || p.name.includes(newCount.search.trim())).slice(0, 100).map((p) => (
                    <label key={p.id} className="flex items-center gap-2 py-0.5">
                      <input type="checkbox" checked={newCount.productIds.includes(p.id)}
                        onChange={(e) => setNewCount({ ...newCount, productIds: e.target.checked ? [...newCount.productIds, p.id] : newCount.productIds.filter((x) => x !== p.id) })} />
                      {p.name}{p.sku ? ` (${p.sku})` : ''}
                    </label>
                  ))}
                </div>
                <div className="text-xs text-muted">المحدد: {newCount.productIds.length}</div>
              </div>
            )}
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={newCount.isBlind} onChange={(e) => setNewCount({ ...newCount, isBlind: e.target.checked })} /> جرد أعمى (Blind Count) — إخفاء الكميات الدفترية</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={newCount.freezeMovements} onChange={(e) => setNewCount({ ...newCount, freezeMovements: e.target.checked })} /> تجميد الحركات المتعارضة خلال الجرد</label>
            </div>
            <FormField label="ملاحظات"><input className="w-full rounded-lg border px-2 py-1.5" value={newCount.notes} onChange={(e) => setNewCount({ ...newCount, notes: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>

      {/* Count sheet */}
      <Modal open={!!active} onClose={() => setActive(null)} size="xl"
        title={active ? `${COUNT_TYPE_LABEL[active.countType]} — ${active.countNumber}` : ''}
        footer={active && (
          <>
            <Button variant="secondary" onClick={() => setActive(null)}>إغلاق</Button>
            {editable && <Button variant="secondary" loading={busy} onClick={() => saveEntries(false)}>حفظ</Button>}
            {editable && <Button variant="primary" loading={busy} leadingIcon={<Send size={14} />} onClick={() => saveEntries(true)}>إرسال للاعتماد</Button>}
            {canApprove && active.status === 'SUBMITTED' && <Button variant="danger" leadingIcon={<XCircle size={14} />} onClick={() => { setRejecting(active); setActive(null); }}>رفض</Button>}
            {canApprove && active.status === 'SUBMITTED' && (
              <Button variant="success" loading={busy} leadingIcon={<CheckCircle2 size={14} />}
                onClick={() => setConfirm({
                  title: 'اعتماد فروقات الجرد', label: 'اعتماد',
                  message: `سيتم ترحيل الفروقات (${currency.format(active.differenceValue)}) كتسويات مخزنية خاضعة لسياسة الاعتماد. متابعة؟`,
                  run: () => run(async () => { await service.approveCount(active.id); setActive(null); }, 'تم اعتماد الجرد وترحيل الفروقات'),
                })}>اعتماد الفروقات</Button>
            )}
          </>
        )}>
        {active && (
          <div className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`rounded-full px-2 py-0.5 text-xs ${COUNT_STATUS_CLASS[active.status]}`}>{COUNT_STATUS_LABEL[active.status]}</span>
              <span>المخزن: <b>{active.warehouseName}</b></span><span>التاريخ: <b>{active.date}</b></span>
              <span>أنشأه: <b>{active.createdByName ?? '—'}</b></span>{active.approvedByName && <span>اعتمده: <b>{active.approvedByName}</b></span>}
              <span>قيمة الفرق: <b className={active.differenceValue < 0 ? 'text-danger' : ''}>{currency.format(active.differenceValue)}</b></span>
              {active.isBlind && <span className="rounded bg-warning-soft px-2 py-0.5 text-xs text-warning">جرد أعمى</span>}
              {active.freezeMovements && <span className="rounded bg-warning-soft px-2 py-0.5 text-xs text-warning">حركات مجمّدة</span>}
            </div>
            <p className="text-xs text-muted">نقص: {active.shortageQty} × ({currency.format(active.shortageValue)}) • زيادة: {active.overageQty} × ({currency.format(active.overageValue)}) • أصناف تحتاج عدًّا ثانيًا: {active.linesNeedingSecondCount}</p>
            {active.rejectionReason && <p className="rounded bg-danger-soft p-2 text-danger">سبب الرفض: {active.rejectionReason}</p>}
            <div className="max-h-[50vh] overflow-auto">
              <table className="w-full text-xs">
                <thead><tr className="sticky top-0 bg-surface text-muted">
                  <th className="p-1 text-start">الصنف</th><th className="p-1 text-start">الدفتري</th><th className="p-1 text-start">العدّ الأول</th><th className="p-1 text-start">العدّ الثاني</th>
                  <th className="p-1 text-start">الفرق</th><th className="p-1 text-start">قيمة الفرق</th>
                </tr></thead>
                <tbody>
                  {(active.lines ?? []).map((l) => {
                    const raw = entries[l.id];
                    const diff = raw === '' || raw == null ? null : Math.round((Number(raw) - l.bookQty) * 100) / 100;
                    return (
                      <tr key={l.id} className="border-t">
                        <td className="p-1">{l.productName}<div className="text-[10px] text-muted">{l.countedByName ? `عـ1: ${l.countedByName}` : ''}{l.secondCountedByName ? ` • عـ2: ${l.secondCountedByName}` : ''}</div></td><td className="p-1">{l.bookHidden ? '•••' : l.bookQty}</td>
                        <td className="p-1">{editable
                          ? <input type="number" min={0} step="0.001" className="w-24 rounded border px-1 py-0.5" value={raw ?? ''} onChange={(e) => setEntries({ ...entries, [l.id]: e.target.value })} />
                          : (l.countedQty ?? '—')}</td>
                        <td className="p-1">{editable && l.needsSecondCount
                          ? <input type="number" min={0} step="0.001" className="w-24 rounded border px-1 py-0.5 border-warning" placeholder="إلزامي للفرق" value={secondEntries[l.id] ?? ''} onChange={(e) => setSecondEntries({ ...secondEntries, [l.id]: e.target.value })} />
                          : (l.secondCountedQty ?? '—')}</td>
                        <td className={`p-1 ${(diff ?? l.differenceQty) < 0 ? 'text-danger' : (diff ?? l.differenceQty) > 0 ? 'text-warning' : ''}`}>{l.bookHidden ? '•••' : (diff ?? (l.countedQty == null ? '—' : l.differenceQty))}</td>
                        <td className="p-1">{l.bookHidden ? '•••' : currency.format((diff ?? l.differenceQty) * l.unitCost)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <PromptModal open={!!holding} title="حجر التشغيلة" label="سبب الحجر" required confirmLabel="حجر" onClose={() => setHolding(null)}
        onSubmit={async (value: string) => { const l = holding; setHolding(null); if (l) run(() => service.holdLot(l.lotId, value), 'تم حجر التشغيلة'); }} />
      <PromptModal open={!!releasing} title="الإفراج عن التشغيلة" label="سبب الإفراج واعتماد النتيجة" required confirmLabel="اعتماد الإفراج" onClose={() => setReleasing(null)}
        onSubmit={async (value: string) => { const l = releasing; setReleasing(null); if (l) run(() => service.releaseLot(l.quarantineId!, value), 'تم الإفراج واعتماده'); }} />
      <PromptModal open={!!disposing} title="التخلص من التشغيلة" label="ملاحظات (اختياري)" danger confirmLabel="إرسال للاعتماد" onClose={() => setDisposing(null)}
        onSubmit={async (value: string) => {
          const l = disposing; setDisposing(null);
          if (l) run(async () => { const r = await service.disposeLot(l.lotId, value); toast.success(`أُنشئ هالك ${r.wasteNumber} بانتظار الاعتماد`); }, 'تم إرسال طلب التخلص للاعتماد في الهالك');
        }} />
      <PromptModal open={!!rejecting} title="رفض الجرد" label="سبب الرفض" required danger confirmLabel="رفض" onClose={() => setRejecting(null)}
        onSubmit={async (value: string) => { const c = rejecting; setRejecting(null); if (c) run(() => service.rejectCount(c.id, value), 'تم رفض الجرد'); }} />
      <ConfirmModal open={!!confirm} title={confirm?.title ?? ''} message={confirm?.message ?? ''} confirmLabel={confirm?.label} busy={busy}
        onConfirm={() => { const c = confirm; setConfirm(null); c?.run(); }} onClose={() => setConfirm(null)} />
    </div>
  );
};
