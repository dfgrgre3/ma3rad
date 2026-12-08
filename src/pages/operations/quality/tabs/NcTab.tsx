import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Lock, Plus, Search, ShieldAlert, UserPlus, XCircle } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { NcSeverity, NcStatus, Nonconformance } from '../../../../services/domains/operations/QmsService';
import { Modal } from '../../../../components/ui/Modal';
import { ProductService } from '../../../../services/domains/products/ProductService';

const SEVERITY_META: Record<NcSeverity, { label: string; cls: string }> = {
  LOW: { label: 'منخفضة', cls: 'bg-surface-muted text-muted' },
  MEDIUM: { label: 'متوسطة', cls: 'bg-warning-soft text-warning' },
  HIGH: { label: 'عالية', cls: 'bg-danger-soft text-danger' },
  CRITICAL: { label: 'حرجة', cls: 'bg-danger text-white' },
};
const STATUS_META: Record<NcStatus, { label: string; cls: string }> = {
  OPEN: { label: 'مفتوحة', cls: 'bg-warning-soft text-warning' },
  CONTAINED: { label: 'تم الاحتواء', cls: 'bg-info-soft text-info' },
  UNDER_REVIEW: { label: 'قيد المراجعة', cls: 'bg-accent-soft text-primary' },
  CLOSED: { label: 'مغلقة', cls: 'bg-success-soft text-success' },
};
const POINT_LABEL: Record<string, string> = {
  INCOMING: 'فحص الوارد', IN_PROCESS: 'أثناء التصنيع', FINAL: 'الفحص النهائي', DELIVERY: 'التسليم',
};

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

export const NcTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { qms } = services;
  const [ncs, setNcs] = useState<Nonconformance[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [active, setActive] = useState<Nonconformance | null>(null);
  const [form, setForm] = useState({ productId: '', itemName: '', productionOrderId: '', batchRef: '', detectionPoint: 'IN_PROCESS', description: '', severity: 'MEDIUM' as NcSeverity, affectedQty: '', ownerName: '' });
  const [assignName, setAssignName] = useState('');
  const [decision, setDecision] = useState('');
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setNcs(qms.getNonconformances()); } catch { setNcs([]); }
  }, [qms]);
  useEffect(() => { reload(); }, [reload, refreshKey]);
  useEffect(() => {
    try { setProducts(new ProductService().getAllProducts().map((p: any) => ({ id: p.id, name: p.name }))); } catch { setProducts([]); }
  }, []);

  const filtered = useMemo(() => ncs.filter((n) =>
    (!statusFilter || n.status === statusFilter) &&
    (!search.trim() || n.code.toLowerCase().includes(search.toLowerCase()) || n.itemName.toLowerCase().includes(search.toLowerCase()) || n.description.toLowerCase().includes(search.toLowerCase()))
  ), [ncs, statusFilter, search]);

  const openNew = () => {
    setForm({ productId: '', itemName: '', productionOrderId: '', batchRef: '', detectionPoint: 'IN_PROCESS', description: '', severity: 'MEDIUM', affectedQty: '', ownerName: '' });
    setShowForm(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await qms.openNonconformance({
        productId: form.productId || undefined, itemName: form.itemName,
        productionOrderId: form.productionOrderId || undefined, batchRef: form.batchRef || undefined,
        detectionPoint: form.detectionPoint, description: form.description,
        severity: form.severity, affectedQty: form.affectedQty ? Number(form.affectedQty) : undefined,
        ownerName: form.ownerName || undefined,
      });
      setShowForm(false); reload(); onChanged(); setError('');
    } catch (err: any) { setError(err?.message || 'تعذر فتح الحالة'); }
  };

  const setStatus = async (id: string, status: NcStatus) => {
    try { await qms.updateNc(id, { status }); reload(); onChanged(); setActive(qms.getNonconformances().find((n) => n.id === id) || null); } catch (e: any) { setError(e.message); }
  };

  const assign = async () => {
    if (!active || !assignName.trim()) return;
    try { await qms.updateNc(active.id, { ownerName: assignName.trim() }); setActive(qms.getNonconformances().find((n) => n.id === active.id) || null); reload(); onChanged(); setAssignName(''); } catch (e: any) { setError(e.message); }
  };

  const approveDecision = async () => {
    if (!active || !decision.trim()) return;
    try { await qms.updateNc(active.id, { decision: decision.trim(), status: 'UNDER_REVIEW' }); setActive(qms.getNonconformances().find((n) => n.id === active.id) || null); reload(); onChanged(); setDecision(''); } catch (e: any) { setError(e.message); }
  };

  const holdQty = async () => {
    if (!active) return;
    const productId = active.productId;
    if (!productId) { setError('لا يمكن حجز الكمية — الحالة غير مرتبطة بصنف.'); return; }
    try {
      await qms.holdQuantity({ productId, quantity: active.affectedQty, reason: `حجز بسبب ${active.code}: ${active.description.slice(0, 80)}`, ncId: active.id });
      reload(); onChanged();
    } catch (e: any) { setError(e.message); }
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['', 'OPEN', 'CONTAINED', 'UNDER_REVIEW', 'CLOSED'] as const).map((s) => (
            <button key={s} onClick={() => setStatusFilter(s)} className={`rounded px-3 py-1.5 text-xs font-bold ${statusFilter === s ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
              {s ? STATUS_META[s as NcStatus].label : 'الكل'}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..." className="rounded border border-line bg-surface-muted py-1.5 pr-8 pl-3 text-xs" />
          </div>
          <button onClick={openNew} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" /> فتح حالة</button>
        </div>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">الرقم</th><th className="px-3 py-2">الصنف</th><th className="px-3 py-2">أمر الإنتاج</th>
              <th className="px-3 py-2">مكان الاكتشاف</th><th className="px-3 py-2">الوصف</th><th className="px-3 py-2">الخطورة</th>
              <th className="px-3 py-2">الكمية</th><th className="px-3 py-2">المسؤول</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={10} className="px-3 py-8 text-center text-muted">لا توجد حالات عدم مطابقة.</td></tr>
            ) : filtered.map((n) => {
              const sm = SEVERITY_META[n.severity];
              const tm = STATUS_META[n.status];
              return (
                <tr key={n.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono font-bold text-primary">{n.code}</td>
                  <td className="px-3 py-2 font-bold">{n.productName || n.itemName}<div className="font-mono text-[10px] text-muted">{n.batchRef || ''}</div></td>
                  <td className="px-3 py-2 font-mono">{n.orderNumber || '—'}</td>
                  <td className="px-3 py-2">{POINT_LABEL[n.detectionPoint] || n.detectionPoint}</td>
                  <td className="max-w-[200px] truncate px-3 py-2">{n.description}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${sm.cls}`}>{sm.label}</span></td>
                  <td className="px-3 py-2 text-center">{n.affectedQty}</td>
                  <td className="px-3 py-2">{n.ownerName || '—'}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tm.cls}`}>{tm.label}</span></td>
                  <td className="px-3 py-2"><button onClick={() => setActive(n)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إدارة</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* New NC modal */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title="فتح حالة عدم مطابقة">
        <form onSubmit={submit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select value={form.productId} onChange={(e) => setForm((f) => ({ ...f, productId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">
            <option value="">اختر الصنف (اختياري)</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input required placeholder="اسم الصنف / البند" value={form.itemName} onChange={(e) => setForm((f) => ({ ...f, itemName: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="رقم أمر الإنتاج" value={form.productionOrderId} onChange={(e) => setForm((f) => ({ ...f, productionOrderId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="رقم التشغيلة" value={form.batchRef} onChange={(e) => setForm((f) => ({ ...f, batchRef: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <select value={form.detectionPoint} onChange={(e) => setForm((f) => ({ ...f, detectionPoint: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            <option value="INCOMING">فحص الوارد</option>
            <option value="IN_PROCESS">أثناء التصنيع</option>
            <option value="FINAL">الفحص النهائي</option>
            <option value="DELIVERY">التسليم</option>
          </select>
          <select value={form.severity} onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value as NcSeverity }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            <option value="LOW">منخفضة</option><option value="MEDIUM">متوسطة</option>
            <option value="HIGH">عالية</option><option value="CRITICAL">حرجة</option>
          </select>
          <input type="number" step="any" placeholder="الكمية المتأثرة" value={form.affectedQty} onChange={(e) => setForm((f) => ({ ...f, affectedQty: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="المسؤول (اسم)" value={form.ownerName} onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <textarea required placeholder="وصف المشكلة / عدم المطابقة" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" rows={3} />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white"><ShieldAlert className="ml-1 inline h-3.5 w-3.5" />فتح الحالة</button>
          </div>
        </form>
      </Modal>

      {/* Manage modal */}
      {active && (
        <Modal open onClose={() => setActive(null)} title={`حالة عدم المطابقة ${active.code}`} size="lg">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded border border-line p-2"><div className="text-muted">الصنف</div><div className="font-bold">{active.productName || active.itemName}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">الخطورة</div><div className="font-bold">{SEVERITY_META[active.severity].label}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">الكمية</div><div className="font-bold">{active.affectedQty}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">الحالة</div><div className="font-bold">{STATUS_META[active.status].label}</div></div>
            </div>
            <div className="rounded bg-surface-muted p-2 text-xs">{active.description}</div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div><span className="text-muted">مكان الاكتشاف:</span> {POINT_LABEL[active.detectionPoint] || active.detectionPoint}</div>
              <div><span className="text-muted">أمر الإنتاج:</span> {active.orderNumber || '—'}</div>
              <div><span className="text-muted">التشغيلة:</span> {active.batchRef || '—'}</div>
              <div><span className="text-muted">المسؤول:</span> {active.ownerName || '—'}</div>
              {active.decision && <div className="col-span-2"><span className="text-muted">القرار المعتمد:</span> {active.decision}</div>}
            </div>

            {active.status !== 'CLOSED' && (
              <div className="space-y-2 rounded border border-line p-3">
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => setStatus(active.id, 'CONTAINED')} className="inline-flex items-center gap-1 rounded bg-info px-2.5 py-1 text-[10px] font-bold text-white"><Lock className="h-3 w-3" /> حجز الكمية / احتواء</button>
                  <button onClick={() => setStatus(active.id, 'UNDER_REVIEW')} className="rounded bg-primary px-2.5 py-1 text-[10px] font-bold text-white">بدء المراجعة</button>
                  <button onClick={() => setStatus(active.id, 'CLOSED')} className="inline-flex items-center gap-1 rounded bg-success px-2.5 py-1 text-[10px] font-bold text-white"><CheckCircle2 className="h-3 w-3" /> إغلاق الحالة</button>
                </div>
                <div className="flex gap-2">
                  <input placeholder="اسم المسؤول" value={assignName} onChange={(e) => setAssignName(e.target.value)} className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                  <button onClick={assign} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold text-ink-secondary"><UserPlus className="h-3.5 w-3.5" /> إسناد</button>
                </div>
                <div className="flex gap-2">
                  <input placeholder="القرار / التصرف المعتمد" value={decision} onChange={(e) => setDecision(e.target.value)} className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                  <button onClick={approveDecision} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">اعتماد التصرف</button>
                </div>
                <button onClick={holdQty} className="inline-flex items-center gap-1 rounded border border-warning bg-warning-soft px-3 py-1.5 text-xs font-bold text-warning"><Lock className="h-3.5 w-3.5" /> حجز الكمية المتأثرة</button>
              </div>
            )}
            {active.status === 'CLOSED' && (
              <div className="flex items-center gap-1 rounded bg-success-soft px-3 py-2 text-xs font-bold text-success"><XCircle className="h-3.5 w-3.5" /> الحالة مغلقة{active.closedAt ? ` في ${String(active.closedAt).slice(0, 10)}` : ''}</div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};
