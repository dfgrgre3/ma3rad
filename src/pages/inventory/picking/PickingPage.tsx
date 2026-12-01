import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PackageCheck, Play, ScanLine } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  PickingService, type PickableOrder, type PickList, type PickListStatus, type PickWave,
} from '../../../services/domains/inventory/PickingService';

const LIST_STATUS: Record<PickListStatus, { label: string; cls: string }> = {
  OPEN: { label: 'مفتوحة', cls: 'bg-surface-muted text-muted' },
  PICKING: { label: 'قيد الالتقاط', cls: 'bg-info-soft text-info' },
  PICKED: { label: 'تم الالتقاط', cls: 'bg-accent-soft text-primary' },
  PACKED: { label: 'معبأة', cls: 'bg-warning-soft text-warning' },
  CLOSED: { label: 'مغلقة', cls: 'bg-success-soft text-success' },
  CANCELLED: { label: 'ملغاة', cls: 'bg-danger-soft text-danger' },
};
const WAVE_STATUS: Record<PickWave['status'], string> = {
  OPEN: 'مفتوحة', RELEASED: 'صادرة', COMPLETED: 'مكتملة', CANCELLED: 'ملغاة',
};

export const PickingPage: React.FC = () => {
  const service = useMemo(() => new PickingService(), []);
  const toast = useToast();
  const can = usePermission();
  const canManage = can('inventory.issue');
  const [orders, setOrders] = useState<PickableOrder[]>([]);
  const [waves, setWaves] = useState<PickWave[]>([]);
  const [lists, setLists] = useState<PickList[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<'' | PickListStatus>('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [scanForm, setScanForm] = useState({ productBarcode: '', locationBarcode: '', qty: '1' });
  const [pack, setPack] = useState({ packages: '1', weight: '' });
  const [reason, setReason] = useState('');
  const productRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => {
    try {
      setOrders(service.getPickableOrders());
      setWaves(service.getWaves());
      setLists(service.getPickLists());
    } catch (e: any) { toast.error(e?.message || 'تعذر تحميل البيانات'); }
  }, [service, toast]);
  useEffect(() => { refresh(); }, [refresh]);

  const active = lists.find((l) => l.id === activeId) || null;
  const visible = lists.filter((l) => !filter || l.status === filter);

  const run = (fn: () => void, ok?: string) => {
    try { fn(); refresh(); if (ok) toast.success(ok); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const submitScan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    run(() => {
      service.scan(active.id, {
        productBarcode: scanForm.productBarcode, locationBarcode: scanForm.locationBarcode || undefined, qty: Number(scanForm.qty) || 1,
      });
      setScanForm((f) => ({ ...f, productBarcode: '' }));
      setTimeout(() => productRef.current?.focus(), 0);
    });
  };

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<PackageCheck className="h-5 w-5" />}
        eyebrow="المخازن WMS"
        title="الشحن الداخلي والتجهيز"
        description="موجات التجهيز وقوائم الالتقاط مع مسح تحقق للصنف والرف والتعبئة. التجهيز لا يخصم المخزون؛ الخصم يتم عبر أذون التسليم."
      />

      <section className="rounded-[2px] border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">أوامر بيع جاهزة للتجهيز ({orders.length})</h3>
          {canManage && (
            <div className="flex gap-2">
              <button disabled={selected.size === 0} onClick={() => run(() => { service.createWave([...selected]); setSelected(new Set()); }, 'تم إنشاء الموجة')} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">إنشاء موجة ({selected.size})</button>
              <button disabled={selected.size !== 1} onClick={() => run(() => { service.createPickList([...selected][0]); setSelected(new Set()); }, 'تم إنشاء قائمة الالتقاط')} className="rounded border border-primary px-3 py-1.5 text-xs font-bold text-primary disabled:opacity-40">قائمة منفردة</button>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="w-8 px-2 py-2"></th><th className="px-3 py-2">الأمر</th><th className="px-3 py-2">العميل</th><th className="px-3 py-2">موعد التسليم</th><th className="px-3 py-2">المتبقي للالتقاط</th></tr></thead>
            <tbody className="divide-y divide-line">
              {orders.length === 0 ? <tr><td colSpan={5} className="px-3 py-6 text-center text-muted">لا توجد أوامر بكميات متبقية.</td></tr> : orders.map((o) => (
                <tr key={o.orderId} className="hover:bg-surface-muted/40">
                  <td className="px-2 py-2"><input type="checkbox" checked={selected.has(o.orderId)} onChange={() => toggle(o.orderId)} disabled={!canManage} /></td>
                  <td className="px-3 py-2 font-mono font-bold text-primary">{o.orderNumber}</td>
                  <td className="px-3 py-2">{o.customerName || '—'}</td>
                  <td className="px-3 py-2 font-mono">{o.expectedDeliveryDate || '—'}</td>
                  <td className="px-3 py-2">{Math.round(o.remainingQty * 1000) / 1000}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-[2px] border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-bold">الموجات</h3>
        <ul className="space-y-1">
          {waves.length === 0 && <li className="text-xs text-muted">لا توجد موجات.</li>}
          {waves.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1.5 text-xs">
              <span className="font-mono font-bold text-primary">{w.code}</span>
              <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-bold">{WAVE_STATUS[w.status]}</span>
              <span className="text-muted">{w.listsCount} قائمة {w.notes ? `• ${w.notes}` : ''}</span>
              {canManage && w.status === 'OPEN' && <button onClick={() => run(() => service.releaseWave(w.id), 'تم إصدار الموجة')} className="mr-auto inline-flex items-center gap-1 rounded bg-success px-2 py-1 text-[10px] font-bold text-white"><Play className="h-3 w-3" />إصدار</button>}
              {canManage && (w.status === 'OPEN' || w.status === 'RELEASED') && <button onClick={() => run(() => service.cancelWave(w.id), 'تم إلغاء الموجة')} className={`${w.status === 'RELEASED' ? 'mr-auto ' : ''}rounded border border-danger px-2 py-1 text-[10px] font-bold text-danger`}>إلغاء</button>}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {(['', 'OPEN', 'PICKING', 'PICKED', 'PACKED', 'CLOSED', 'CANCELLED'] as const).map((s) => (
            <button key={s} onClick={() => setFilter(s)} className={`rounded px-3 py-1.5 text-xs font-bold ${filter === s ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{s ? LIST_STATUS[s].label : 'كل القوائم'}</button>
          ))}
        </div>
        <div className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">القائمة</th><th className="px-3 py-2">الموجة</th><th className="px-3 py-2">الأمر</th><th className="px-3 py-2">العميل</th><th className="px-3 py-2">المخزن</th><th className="px-3 py-2">التقدم</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th></tr></thead>
            <tbody className="divide-y divide-line">
              {visible.length === 0 ? <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد قوائم التقاط.</td></tr> : visible.map((l) => {
                const picked = l.lines.reduce((s, x) => s + x.qtyPicked, 0);
                const required = l.lines.reduce((s, x) => s + x.qtyRequired, 0);
                return (
                  <tr key={l.id} className="hover:bg-surface-muted/40">
                    <td className="px-3 py-2 font-mono font-bold text-primary">{l.code}</td>
                    <td className="px-3 py-2 font-mono">{l.waveCode || '—'}</td>
                    <td className="px-3 py-2 font-mono">{l.orderNumber}</td>
                    <td className="px-3 py-2">{l.customerName || '—'}</td>
                    <td className="px-3 py-2">{l.warehouseName || '—'}</td>
                    <td className="px-3 py-2">{Math.round(picked * 1000) / 1000} / {Math.round(required * 1000) / 1000}{l.unallocatedLines > 0 && <span className="mr-1 text-danger" title="أسطر بلا موقع">⚠</span>}</td>
                    <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${LIST_STATUS[l.status].cls}`}>{LIST_STATUS[l.status].label}</span></td>
                    <td className="px-3 py-2"><button onClick={() => { setActiveId(l.id); setReason(''); setScanForm({ productBarcode: '', locationBarcode: '', qty: '1' }); setPack({ packages: '1', weight: '' }); }} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">فتح</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {active && (
        <Modal open onClose={() => setActiveId(null)} title={`${active.code} — أمر ${active.orderNumber}`} size="xl">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${LIST_STATUS[active.status].cls}`}>{LIST_STATUS[active.status].label}</span>
              <span className="text-muted">{active.warehouseName} {active.assignedTo ? `• ${active.assignedTo}` : ''}</span>
              {active.shortReason && <span className="text-warning">({active.shortReason})</span>}
              {active.packagesCount && <span className="text-muted">{active.packagesCount} طرد {active.totalWeightKg ? `• ${active.totalWeightKg} كجم` : ''}</span>}
            </div>

            <div className="overflow-x-auto rounded border border-line">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-2 py-1.5">الموقع</th><th className="px-2 py-1.5">الصنف</th><th className="px-2 py-1.5">باركود</th><th className="px-2 py-1.5">المطلوب</th><th className="px-2 py-1.5">الملتقط</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {active.lines.map((ln) => (
                    <tr key={ln.id} className={ln.done ? 'bg-success-soft/40' : ''}>
                      <td className="px-2 py-1.5 font-mono">{ln.locationPath ? `${ln.locationPath} (${ln.locationBarcode})` : <span className="text-danger">بدون موقع</span>}</td>
                      <td className="px-2 py-1.5 font-bold">{ln.productName}</td>
                      <td className="px-2 py-1.5 font-mono">{ln.productBarcode || '—'}</td>
                      <td className="px-2 py-1.5">{ln.qtyRequired}</td>
                      <td className="px-2 py-1.5 font-bold">{ln.qtyPicked}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canManage && active.status === 'OPEN' && (
              <div className="flex gap-2">
                <button onClick={() => run(() => service.startPicking(active.id), 'بدأ الالتقاط')} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">بدء الالتقاط</button>
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب الإلغاء" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <button onClick={() => run(() => service.cancel(active.id, reason), 'تم الإلغاء')} className="rounded border border-danger px-3 py-1.5 text-xs font-bold text-danger">إلغاء</button>
              </div>
            )}

            {canManage && active.status === 'PICKING' && (
              <>
                <form onSubmit={submitScan} className="grid grid-cols-2 gap-1.5 rounded border border-line p-2 sm:grid-cols-4">
                  <input ref={productRef} autoFocus required placeholder="باركود الصنف" value={scanForm.productBarcode} onChange={(e) => setScanForm((f) => ({ ...f, productBarcode: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                  <input placeholder="باركود الموقع" value={scanForm.locationBarcode} onChange={(e) => setScanForm((f) => ({ ...f, locationBarcode: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                  <input type="number" step="any" min="0" value={scanForm.qty} onChange={(e) => setScanForm((f) => ({ ...f, qty: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                  <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><ScanLine className="h-3.5 w-3.5" />تسجيل المسح</button>
                </form>
                <div className="flex gap-2">
                  <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب النقص (لإنهاء الالتقاط بنقص)" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                  <button onClick={() => run(() => service.finishShort(active.id, reason), 'تم إنهاء الالتقاط بنقص')} className="rounded border border-warning px-3 py-1.5 text-xs font-bold text-warning">إنهاء بنقص</button>
                </div>
              </>
            )}

            {canManage && active.status === 'PICKED' && (
              <div className="flex flex-wrap gap-2">
                <input type="number" min="1" value={pack.packages} onChange={(e) => setPack((p) => ({ ...p, packages: e.target.value }))} title="عدد الطرود" className="w-24 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <input type="number" min="0" step="any" value={pack.weight} onChange={(e) => setPack((p) => ({ ...p, weight: e.target.value }))} placeholder="الوزن كجم" className="w-28 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <button onClick={() => run(() => service.pack(active.id, { packagesCount: Number(pack.packages), totalWeightKg: pack.weight === '' ? undefined : Number(pack.weight) }), 'تمت التعبئة')} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">تأكيد التعبئة</button>
              </div>
            )}

            {canManage && active.status === 'PACKED' && (
              <button onClick={() => run(() => service.close(active.id), 'تم إغلاق التجهيز')} className="rounded bg-success px-4 py-1.5 text-xs font-bold text-white">إغلاق التجهيز</button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

export default PickingPage;
