import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownToLine, Link2, Plus, Search, Trash2 } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import type { CmmsService, CmmsSparePart, CmmsPartMovement } from '../../../../services/domains/operations/CmmsService';

import type { RoutedCmmsService } from '../../../../services/domains/operations/cmmsLanOps';
interface Props {
  service: RoutedCmmsService;
  refreshKey: number;
  onChanged: () => void;
}

const STOCK_CLS: Record<string, { label: string; cls: string }> = {
  OK: { label: 'متوفر', cls: 'bg-success-soft text-success' },
  LOW: { label: 'منخفض', cls: 'bg-warning-soft text-warning' },
  OUT: { label: 'نفد', cls: 'bg-danger-soft text-danger' },
};
const MOVE_LABEL: Record<string, string> = {
  RECEIPT: 'استلام', RESERVE: 'حجز', RELEASE: 'تحرير', ISSUE: 'صرف', ADJUST: 'تسوية',
};

const emptyForm = {
  id: '', code: '', name: '', category: '', unit: 'PCS', minStock: '', unitPrice: '',
  supplier: '', productId: '', stockQty: '', notes: '',
};

export const PartsTab: React.FC<Props> = ({ service, refreshKey, onChanged }) => {
  const [parts, setParts] = useState<CmmsSparePart[]>([]);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<'none' | 'form' | 'movements' | 'link'>('none');
  const [form, setForm] = useState(emptyForm);
  const [movements, setMovements] = useState<CmmsPartMovement[]>([]);
  const [movPart, setMovPart] = useState<CmmsSparePart | null>(null);
  const [linkPart, setLinkPart] = useState<CmmsSparePart | null>(null);
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [linkMachine, setLinkMachine] = useState('');
  const [machines, setMachines] = useState<{ id: string; name: string; workCenterId: string | null }[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [partLinks, setPartLinks] = useState<{ id: string; machineName: string | null }[]>([]);

  const reload = useCallback(() => {
    try { setParts(service.listSpareParts()); } catch { setParts([]); }
    try {
      setMachines(service.listAssets().map((a) => ({
        id: a.id.startsWith('wc-') ? (a.workCenterId || a.id) : a.id,
        name: a.name, workCenterId: a.workCenterId,
      })));
    } catch { setMachines([]); }
    try { setProducts(service.getProducts()); } catch { setProducts([]); }
  }, [service]);

  useEffect(() => { reload(); }, [reload, refreshKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return parts;
    return parts.filter((p) => p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q) || p.machineNames.some((m) => m.toLowerCase().includes(q)));
  }, [parts, search]);

  const lowCount = parts.filter((p) => p.stockStatus !== 'OK').length;

  const openForm = (part?: CmmsSparePart) => {
    if (part) {
      setForm({
        id: part.id, code: part.code, name: part.name, category: part.category || '',
        unit: part.unit, minStock: String(part.minStock), unitPrice: String(part.unitPrice),
        supplier: part.supplier || '', productId: part.productId || '', stockQty: '', notes: '',
      });
    } else setForm(emptyForm);
    setModal('form');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) return;
    if (form.id) {
      await service.updateSparePart(form.id, {
        name: form.name, category: form.category || undefined, unit: form.unit || undefined,
        minStock: form.minStock === '' ? undefined : Number(form.minStock),
        unitPrice: form.unitPrice === '' ? undefined : Number(form.unitPrice),
        supplier: form.supplier || undefined, productId: form.productId || null,
      });
    } else {
      await service.createSparePart({
        code: form.code, name: form.name, category: form.category || undefined,
        unit: form.unit || undefined, minStock: form.minStock === '' ? undefined : Number(form.minStock),
        unitPrice: form.unitPrice === '' ? undefined : Number(form.unitPrice),
        supplier: form.supplier || undefined, productId: form.productId || undefined,
        stockQty: form.stockQty === '' ? undefined : Number(form.stockQty), notes: form.notes || undefined,
      });
    }
    setModal('none'); onChanged();
  };

  const openMovements = (part: CmmsSparePart) => {
    setMovPart(part);
    try { setMovements(service.getPartMovements(part.id)); } catch { setMovements([]); }
    setModal('movements');
  };

  const doAdjust = async () => {
    if (!movPart || adjustQty === '') return;
    const qty = Number(adjustQty);
    if (!Number.isFinite(qty) || qty === 0) return;
    try {
      await service.adjustSparePartStock(movPart.id, qty, adjustNotes || undefined);
      setAdjustQty(''); setAdjustNotes('');
      setMovements(service.getPartMovements(movPart.id));
      onChanged();
    } catch { /* validation error */ }
  };

  const openLink = (part: CmmsSparePart) => {
    setLinkPart(part); setLinkMachine('');
    try { setPartLinks(service.getPartMachineLinks(part.id)); } catch { setPartLinks([]); }
    setModal('link');
  };

  const doLink = async () => {
    if (!linkPart || !linkMachine) return;
    const m = machines.find((x) => x.id === linkMachine);
    await service.linkPartMachine(linkPart.id, m?.workCenterId || linkMachine, null);
    setLinkMachine('');
    setPartLinks(service.getPartMachineLinks(linkPart.id));
    onChanged();
  };

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs text-muted">
          <span>قطع غيار: <b className="text-ink">{parts.length}</b></span>
          <span>منخفضة/نافدة: <b className="text-warning">{lowCount}</b></span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..."
              className="min-h-9 w-56 rounded-[2px] border border-line bg-surface pr-8 pl-3 text-xs" />
          </div>
          <button type="button" onClick={() => openForm()}
            className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
            <Plus className="h-3.5 w-3.5" /> إضافة قطعة غيار
          </button>
        </div>
      </section>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">الكود</th>
              <th className="px-3 py-2 font-bold">الاسم</th>
              <th className="px-3 py-2 font-bold">التصنيف</th>
              <th className="px-3 py-2 font-bold">الحد الأدنى</th>
              <th className="px-3 py-2 font-bold">الرصيد</th>
              <th className="px-3 py-2 font-bold">السعر</th>
              <th className="px-3 py-2 font-bold">المورد</th>
              <th className="px-3 py-2 font-bold">الماكينات</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
              <th className="px-3 py-2 font-bold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={10} className="px-3 py-8 text-center text-muted">لا توجد قطع غيار مسجلة.</td></tr>
            ) : filtered.map((p) => (
              <tr key={p.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2.5 font-mono font-bold text-primary">{p.code}</td>
                <td className="px-3 py-2.5 font-bold">{p.name}</td>
                <td className="px-3 py-2.5">{p.category || '—'}</td>
                <td className="px-3 py-2.5">{p.minStock} {p.unit}</td>
                <td className="px-3 py-2.5 font-bold">{p.stockQty} {p.unit}</td>
                <td className="px-3 py-2.5">{p.unitPrice.toLocaleString('ar-EG')}</td>
                <td className="px-3 py-2.5">{p.supplier || '—'}</td>
                <td className="max-w-[140px] truncate px-3 py-2.5" title={p.machineNames.join('، ')}>
                  {p.machineNames.length ? p.machineNames.join('، ') : '—'}
                </td>
                <td className="px-3 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STOCK_CLS[p.stockStatus].cls}`}>
                    {STOCK_CLS[p.stockStatus].label}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    <button type="button" onClick={() => openMovements(p)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted">المخزون</button>
                    <button type="button" onClick={() => openLink(p)} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted"><Link2 className="h-3 w-3" /> ربط</button>
                    <button type="button" onClick={() => openForm(p)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted">تعديل</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Form modal */}
      <Modal open={modal === 'form'} onClose={() => setModal('none')} title={form.id ? 'تعديل قطعة الغيار' : 'إضافة قطعة غيار'}>
        <form onSubmit={save} className="grid grid-cols-2 gap-3 text-xs">
          <label className="flex flex-col gap-1">الكود *
            <input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })}
              disabled={!!form.id} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 disabled:opacity-50" />
          </label>
          <label className="flex flex-col gap-1">الاسم *
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">التصنيف
            <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الوحدة
            <input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الحد الأدنى للمخزون
            <input type="number" min={0} step="any" value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">سعر الوحدة
            <input type="number" min={0} step="any" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">المورد
            <input value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">ربط بصنف مخزون (اختياري)
            <select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— بدون —</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {!form.id && (
            <label className="flex flex-col gap-1">الرصيد الافتتاحي
              <input type="number" min={0} step="any" value={form.stockQty} onChange={(e) => setForm({ ...form, stockQty: e.target.value })}
                className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
            </label>
          )}
          <label className="col-span-2 flex flex-col gap-1">ملاحظات
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <div className="col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setModal('none')} className="rounded border border-line px-3 py-1.5 font-bold">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 font-bold text-white">حفظ</button>
          </div>
        </form>
      </Modal>

      {/* Movements / stock modal */}
      <Modal open={modal === 'movements' && !!movPart} onClose={() => setModal('none')}
        title={movPart ? `المخزون — ${movPart.code} ${movPart.name}` : ''}>
        {movPart && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded border border-line bg-surface-muted p-2">
              <span>الرصيد الحالي: <b className="text-primary">{movPart.stockQty} {movPart.unit}</b></span>
              <span>الحد الأدنى: {movPart.minStock} {movPart.unit}</span>
            </div>
            <div className="flex gap-1">
              <input type="number" step="any" value={adjustQty} onChange={(e) => setAdjustQty(e.target.value)}
                placeholder="+استلام / -صرف (مثال: 5 أو -2)" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5" />
              <input value={adjustNotes} onChange={(e) => setAdjustNotes(e.target.value)} placeholder="ملاحظة"
                className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5" />
              <button type="button" onClick={doAdjust}
                className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 font-bold text-white"><ArrowDownToLine className="h-3.5 w-3.5" /> تطبيق</button>
            </div>
            <table className="w-full text-right">
              <thead className="text-[10px] text-muted"><tr><th className="py-1">النوع</th><th>الكمية</th><th>أمر الصيانة</th><th>ملاحظة</th><th>التاريخ</th></tr></thead>
              <tbody className="divide-y divide-line">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-1.5">{MOVE_LABEL[m.type] || m.type}</td>
                    <td className="font-bold">{m.quantity}</td>
                    <td className="font-mono">{m.woNumber || '—'}</td>
                    <td className="text-muted">{m.notes || '—'}</td>
                    <td className="font-mono text-muted">{m.createdAt?.slice(0, 16).replace('T', ' ')}</td>
                  </tr>
                ))}
                {movements.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-muted">لا حركات مسجلة.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      {/* Link machine modal */}
      <Modal open={modal === 'link' && !!linkPart} onClose={() => setModal('none')}
        title={linkPart ? `ربط قطعة غيار بماكينة — ${linkPart.code}` : ''}>
        {linkPart && (
          <div className="space-y-3 text-xs">
            <div className="flex gap-1">
              <select value={linkMachine} onChange={(e) => setLinkMachine(e.target.value)}
                className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5">
                <option value="">— اختر ماكينة —</option>
                {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <button type="button" onClick={doLink} className="rounded bg-primary px-3 py-1.5 font-bold text-white">ربط</button>
            </div>
            <table className="w-full text-right">
              <thead className="text-[10px] text-muted"><tr><th className="py-1">الماكينة</th><th></th></tr></thead>
              <tbody className="divide-y divide-line">
                {partLinks.map((l) => (
                  <tr key={l.id}>
                    <td className="py-1.5 font-bold">{l.machineName || '—'}</td>
                    <td>
                      <button type="button" onClick={async () => { await service.unlinkPartMachine(l.id); setPartLinks(service.getPartMachineLinks(linkPart.id)); onChanged(); }}
                        className="rounded border border-line p-1 text-danger"><Trash2 className="h-3 w-3" /></button>
                    </td>
                  </tr>
                ))}
                {partLinks.length === 0 && <tr><td colSpan={2} className="py-4 text-center text-muted">غير مرتبطة بأي ماكينة.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default PartsTab;
