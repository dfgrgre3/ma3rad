import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Pencil } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { createRoutedRestaurantInventoryService } from '../../../services/domains/restaurant/restaurantInventoryLanOps';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { STOCK_GROUPS, type RestaurantLedgerEntry, type RestaurantStockGroup, type RestaurantStockOverview, type RestaurantStockRow, type RestaurantStockStatus } from '../../../services/domains/restaurant/RestaurantInventoryService';

const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const inputCls = 'rounded-lg border bg-surface px-3 py-2 text-sm';
const GROUP_LABEL: Record<RestaurantStockGroup, string> = { RAW: 'المواد الخام', SEMI_FINISHED: 'نصف المصنّع', FINISHED: 'منتجات جاهزة ومشروبات', PACKAGING: 'التغليف' };
const STATUS_LABEL: Record<RestaurantStockStatus, string> = { OK: 'سليم', LOW: 'تحت الحد الأدنى', OUT: 'نفد', EXPIRING: 'ينتهي قريبًا', EXPIRED: 'منتهي الصلاحية', OVER: 'فوق الحد الأقصى' };
const STATUS_CLS: Record<RestaurantStockStatus, string> = { OK: '', LOW: 'text-warning', OUT: 'text-danger', EXPIRING: 'text-warning', EXPIRED: 'font-bold text-danger', OVER: 'text-warning' };
const ACTIONS: Array<[string, string]> = [
  ['/inventory/receiving', 'استلام'], ['/inventory/material-issues', 'صرف'], ['/inventory/transfers', 'تحويل'], ['/inventory/counts', 'جرد'],
  ['/inventory/adjustments', 'تسوية'], ['/restaurant/waste', 'إعدام/هالك'], ['/inventory/ledger', 'حركة الأصناف'], ['/inventory/valuation', 'تقرير المخزون'],
];

export const RestaurantInventoryPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantInventoryService(), []);
  const canEdit = usePermission()('restaurant.manage');
  const [edit, setEdit] = useState<{ id: string; name: string; min: string; max: string } | null>(null);
  const saveLevels = async () => {
    if (!edit) return;
    try { await service.setLevels(edit.id, Number(edit.min) || 0, Number(edit.max) || 0); toast.success('تم حفظ حدود المخزون'); setEdit(null); load(); }
    catch (e) { toast.error('تعذر الحفظ', e instanceof Error ? e.message : undefined); }
  };
  const [data, setData] = useState<RestaurantStockOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState<RestaurantStockGroup | ''>('');
  const [status, setStatus] = useState<RestaurantStockStatus | ''>('');
  const [search, setSearch] = useState('');
  const [ledgerRow, setLedgerRow] = useState<RestaurantStockRow | null>(null);
  const [ledger, setLedger] = useState<RestaurantLedgerEntry[]>([]);
  const [deadOnly, setDeadOnly] = useState(false);
  const openLedger = (r: RestaurantStockRow) => { setLedgerRow(r); try { setLedger(service.getProductLedger(r.productId)); } catch (e) { setLedger([]); toast.error('تعذر تحميل دفتر الحركات', e instanceof Error ? e.message : undefined); } };

  const load = useCallback(() => {
    setLoading(true);
    try { setData(service.getOverview()); } catch (e) { toast.error('تعذر تحميل المخزون', e instanceof Error ? e.message : undefined); } finally { setLoading(false); }
  }, [service, toast]);
  useEffect(() => { load(); }, [load]);

  const rows = (data?.rows ?? []).filter((r) => (!group || r.group === group) && (!status || r.status === status) && (!deadOnly || r.isDeadStock) && (!search || r.name.includes(search) || (r.sku ?? '').includes(search)));
  const deadCount = (data?.rows ?? []).filter((r) => r.isDeadStock).length;
  const discrepancyCount = (data?.rows ?? []).filter((r) => r.hasDiscrepancy).length;

  return (
    <div className="space-y-4">
      <PageHeader title="مخزون المطعم" description="مخزون المطبخ بالفرع والمخزن: متاح/محجوز/تحت الفحص، دفتر حركات موثق لكل تغيير كمية، دوران وعمر وراكد، ونقطة إعادة طلب محسوبة من الاستهلاك الفعلي ومهلة التوريد. أي تعديل كمية يتم بحركة مخزنية من وحدة المخزون — لا بتغيير الرصيد مباشرة." />
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map(([to, label]) => <Link key={to} to={to} className="rounded-lg border bg-surface px-3 py-1.5 text-sm hover:bg-muted/20">{label}</Link>)}
      </div>
      {loading || !data ? <LoadingState /> : (<>
        <div className="grid gap-3 sm:grid-cols-4">
          {STOCK_GROUPS.map((g) => <StatCard key={g} label={GROUP_LABEL[g]} value={`${data.totals[g].count} صنف`} hint={`القيمة: ${nf.format(data.totals[g].value)}`} tone="default" />)}
        </div>
        <div className="grid gap-3 sm:grid-cols-5">
          <StatCard label="تحت الحد الأدنى" value={String(data.low)} tone={data.low ? 'warning' : 'success'} />
          <StatCard label="فوق الحد الأقصى" value={String(data.over)} tone={data.over ? 'warning' : 'success'} />
          <StatCard label="نفدت" value={String(data.out)} tone={data.out ? 'danger' : 'success'} />
          <StatCard label="تنتهي خلال 3 أيام" value={String(data.expiring)} tone={data.expiring ? 'warning' : 'success'} />
          <StatCard label="منتهية الصلاحية" value={String(data.expired)} tone={data.expired ? 'danger' : 'success'} />
          <StatCard label="أصناف راكدة (بلا صرف 30 يومًا)" value={String(deadCount)} tone={deadCount ? 'warning' : 'success'} />
          <StatCard label="فروقات دفتر مقابل رصيد" value={String(discrepancyCount)} tone={discrepancyCount ? 'danger' : 'success'} hint="تُسوّى بحركة تسوية موثقة من الجرد" />
        </div>
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap gap-3">
            <input className={`${inputCls} max-w-xs`} placeholder="بحث بالاسم أو الكود…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className={inputCls} value={group} onChange={(e) => setGroup(e.target.value as RestaurantStockGroup | '')} aria-label="التصنيف">
              <option value="">كل التصنيفات</option>{STOCK_GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
            </select>
            <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as RestaurantStockStatus | '')} aria-label="الحالة">
              <option value="">كل الحالات</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={deadOnly} onChange={(e) => setDeadOnly(e.target.checked)} /> الراكد فقط</label>
          </div>
          {rows.length === 0 ? <p className="p-6 text-center text-sm text-muted">لا توجد أصناف مطابقة.</p> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الصنف</th><th>التصنيف</th><th>الرصيد (متاح/محجوز/فحص)</th><th>الوحدات والتحويل</th><th>نقطة إعادة الطلب (محسوبة/يدوية)</th><th>شراء مقترح (محسوب)</th><th>تغطية / دوران 30</th><th>عمر / راكد</th><th>متوسط التكلفة</th><th>القيمة</th><th>أقرب صلاحية</th><th>فرق الدفتر</th><th>الحالة</th><th /></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.productId} className="border-t">
                  <td className="p-1.5 font-semibold">{r.name}{r.sku && <span className="ms-1 text-xs text-muted">{r.sku}</span>}</td>
                  <td className="text-xs">{GROUP_LABEL[r.group]}</td>
                  <td>{nf.format(r.onHand)} {r.unit}<div className="text-[11px] text-muted">متاح {nf.format(r.availableQty)} • محجوز {nf.format(r.reservedQty)} • فحص {nf.format(r.qcHeldQty)}</div></td>
                  <td className="text-xs">{r.unitsInfo ?? '—'}</td>
                  <td className="text-xs">{nf.format(r.reorderPointCalc)} / {r.minLevel ? nf.format(r.minLevel) : '—'}<div className="text-[11px] text-muted">مهلة {r.leadTimeDays} يوم • حد أقصى {r.maxLevel ? nf.format(r.maxLevel) : '—'}</div></td>
                  <td>{r.suggestedOrderQtyCalc ? nf.format(r.suggestedOrderQtyCalc) : (r.suggestedOrderQty ? nf.format(r.suggestedOrderQty) : '—')}</td>
                  <td className="text-xs">{r.daysCover == null ? '—' : `${nf.format(r.daysCover)} يوم`}<div className="text-[11px] text-muted">دوران ×{nf.format(r.turnover30)}</div></td>
                  <td className="text-xs">{r.ageDays == null ? '—' : `${nf.format(r.ageDays)} يوم (${r.agingBucket})`}{r.isDeadStock ? <span className="ms-1 font-bold text-warning">راكد</span> : null}</td>
                  <td>{nf.format(r.avgCost)}</td><td>{nf.format(r.value)}</td><td className="text-xs">{r.nearestExpiry ?? '—'}</td>
                  <td className={`text-xs ${r.hasDiscrepancy ? 'font-bold text-danger' : ''}`}>{r.hasDiscrepancy ? nf.format(r.balanceDiff) : '—'}</td>
                  <td className={STATUS_CLS[r.status]}>{STATUS_LABEL[r.status]}</td>
                  <td className="whitespace-nowrap"><Button size="sm" variant="ghost" iconOnly title="دفتر الحركات وتفصيل المخازن" leadingIcon={<BookOpen size={14} />} onClick={() => openLedger(r)} />{canEdit && <Button size="sm" variant="ghost" iconOnly title="تعديل الحد الأدنى والأقصى" leadingIcon={<Pencil size={14} />} onClick={() => setEdit({ id: r.productId, name: r.name, min: r.minLevel ? String(r.minLevel) : '', max: r.maxLevel ? String(r.maxLevel) : '' })} />}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </Card>
      </>)}
      <Modal open={!!ledgerRow} onClose={() => setLedgerRow(null)} title={`دفتر الحركات — ${ledgerRow?.name ?? ''}`} size="lg">
        {ledgerRow && (
          <div className="space-y-3 text-sm">
            <p className="text-xs">رصيد دفتر الحركات: {nf.format(ledgerRow.ledgerBalance)} • الرصيد الفعلي: {nf.format(ledgerRow.onHand)} • الفرق: <b className={ledgerRow.hasDiscrepancy ? 'text-danger' : ''}>{nf.format(ledgerRow.balanceDiff)}</b> — أي تسوية تتم بحركة موثقة من <Link className="underline" to="/inventory/adjustments">التسويات</Link> أو <Link className="underline" to="/inventory/counts">الجرد</Link>، لا بتعديل الرصيد مباشرة.</p>
            <h4 className="font-semibold">الرصيد حسب الفرع / المخزن</h4>
            {ledgerRow.warehouses.length === 0 ? <p className="text-muted text-xs">لا أرصدة مخزنية.</p> : ledgerRow.warehouses.map((w) => <p key={w.warehouseId} className="text-xs">• {w.branchName ?? '—'} / {w.warehouseName ?? w.warehouseId}: {nf.format(w.qty)} (متاح {nf.format(w.available)}، محجوز {nf.format(w.reserved)})</p>)}
            <h4 className="font-semibold">الحركات الموثقة (الأحدث أولًا)</h4>
            {ledger.length === 0 ? <p className="text-muted text-xs">لا حركات مسجلة لهذا الصنف بعد.</p> : (
              <table className="w-full text-xs"><thead><tr className="text-right text-muted"><th className="p-1">التاريخ</th><th>النوع</th><th>المخزن/الفرع</th><th>الكمية</th><th>مرجع</th><th>بواسطة</th></tr></thead>
              <tbody>{ledger.map((l) => <tr key={l.id} className="border-t"><td className="p-1">{l.createdAt ? new Date(l.createdAt).toLocaleString('ar-EG') : '—'}</td><td>{l.type}</td><td>{l.branchName ?? '—'} / {l.warehouseName ?? '—'}</td><td className={l.quantity < 0 ? 'text-danger' : 'text-success'}>{nf.format(l.quantity)}</td><td>{l.referenceType ?? '—'} {l.referenceId ?? ''} {l.transactionNumber}</td><td>{l.performedBy ?? '—'}</td></tr>)}</tbody></table>
            )}
          </div>
        )}
      </Modal>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`حدود المخزون — ${edit?.name ?? ''}`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>إلغاء</Button><Button variant="primary" onClick={saveLevels}>حفظ</Button></>}>
        {edit && (
          <div className="space-y-3">
            <FormField label="الحد الأدنى (نقطة إعادة الطلب)"><input type="number" min={0} className={`${inputCls} w-full`} value={edit.min} onChange={(e) => setEdit({ ...edit, min: e.target.value })} /></FormField>
            <FormField label="الحد الأقصى (اتركه فارغًا لعدم التحديد)"><input type="number" min={0} className={`${inputCls} w-full`} value={edit.max} onChange={(e) => setEdit({ ...edit, max: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};
