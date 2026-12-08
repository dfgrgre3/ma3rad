import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Copy, Pencil, Plus, Ruler, Trash2 } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { InspectionPlan, PlanCharacteristic, QmsStage, PlanStatus } from '../../../../services/domains/operations/QmsService';
import { ProductService } from '../../../../services/domains/products/ProductService';
import { Modal } from '../../../../components/ui/Modal';

const STAGE_LABEL: Record<QmsStage, string> = { INCOMING: 'وارد', IN_PROCESS: 'أثناء التصنيع', FINAL: 'نهائي', DELIVERY: 'تسليم' };
const STATUS_META: Record<PlanStatus, { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-muted text-muted' },
  ACTIVE: { label: 'معتمدة', cls: 'bg-success-soft text-success' },
  RETIRED: { label: 'متقاعدة', cls: 'bg-danger-soft text-danger' },
};

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

export const PlansTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { qms } = services;
  const [plans, setPlans] = useState<InspectionPlan[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [stageFilter, setStageFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<InspectionPlan | null>(null);
  const [charPlan, setCharPlan] = useState<InspectionPlan | null>(null);
  const [charForm, setCharForm] = useState({ name: '', specMin: '', specMax: '', unit: '', method: '', measurementToolId: '', required: true });
  const [instruments, setInstruments] = useState<any[]>([]);
  const [form, setForm] = useState({
    productId: '', itemName: '', stage: 'IN_PROCESS' as QmsStage, method: '',
    frequency: '', sampleSize: '', acceptCriteria: '', rejectCriteria: '', notes: '',
  });

  const reload = useCallback(() => {
    try { setPlans(qms.getPlans()); } catch { setPlans([]); }
    try { setInstruments(qms.getInstruments()); } catch { setInstruments([]); }
  }, [qms]);
  useEffect(() => { reload(); }, [reload, refreshKey]);
  useEffect(() => {
    try { setProducts(new ProductService().getAllProducts().map((p: any) => ({ id: p.id, name: p.name }))); } catch { setProducts([]); }
  }, []);

  const filtered = useMemo(() => plans.filter((p) => !stageFilter || p.stage === stageFilter), [plans, stageFilter]);

  const openNew = () => { setEditing(null); setForm({ productId: '', itemName: '', stage: 'IN_PROCESS', method: '', frequency: '', sampleSize: '', acceptCriteria: '', rejectCriteria: '', notes: '' }); setShowForm(true); };
  const openEdit = (p: InspectionPlan) => {
    setEditing(p);
    setForm({
      productId: p.productId || '', itemName: p.itemName, stage: p.stage,
      method: p.method || '', frequency: p.frequency || '',
      sampleSize: p.sampleSize === null ? '' : String(p.sampleSize),
      acceptCriteria: p.acceptCriteria || '', rejectCriteria: p.rejectCriteria || '', notes: p.notes || '',
    });
    setShowForm(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      productId: form.productId || undefined, itemName: form.itemName, stage: form.stage,
      method: form.method || undefined, frequency: form.frequency || undefined,
      sampleSize: form.sampleSize ? Number(form.sampleSize) : undefined,
      acceptCriteria: form.acceptCriteria || undefined, rejectCriteria: form.rejectCriteria || undefined,
      notes: form.notes || undefined,
    };
    if (editing) await qms.updatePlan(editing.id, payload as any);
    else await qms.createPlan(payload as any);
    setShowForm(false); reload(); onChanged();
  };

  const addChar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!charPlan || !charForm.name.trim()) return;
    await qms.addCharacteristic(charPlan.id, {
      name: charForm.name, specMin: charForm.specMin ? Number(charForm.specMin) : null,
      specMax: charForm.specMax ? Number(charForm.specMax) : null, unit: charForm.unit || undefined,
      method: charForm.method || undefined, measurementToolId: charForm.measurementToolId || null,
      required: charForm.required,
    });
    setCharPlan(qms.getPlan(charPlan.id)); reload(); onChanged();
    setCharForm({ name: '', specMin: '', specMax: '', unit: '', method: '', measurementToolId: '', required: true });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {(['', 'INCOMING', 'IN_PROCESS', 'FINAL', 'DELIVERY'] as const).map((s) => (
            <button key={s} onClick={() => setStageFilter(s)} className={`rounded px-3 py-1.5 text-xs font-bold ${stageFilter === s ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
              {s ? STAGE_LABEL[s as QmsStage] : 'الكل'}
            </button>
          ))}
        </div>
        <button onClick={openNew} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
          <Plus className="h-3.5 w-3.5" /> إنشاء خطة
        </button>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">الكود</th><th className="px-3 py-2">الصنف</th><th className="px-3 py-2">مرحلة الفحص</th>
              <th className="px-3 py-2">الخصائص</th><th className="px-3 py-2">العينات</th><th className="px-3 py-2">التكرار</th>
              <th className="px-3 py-2">الإصدار</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={9} className="px-3 py-8 text-center text-muted">لا توجد خطط فحص.</td></tr>
            ) : filtered.map((p) => {
              const sm = STATUS_META[p.status];
              return (
                <tr key={p.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono font-bold text-primary">{p.code} <span className="text-muted">v{p.version}</span></td>
                  <td className="px-3 py-2 font-bold">{p.productName || p.itemName}</td>
                  <td className="px-3 py-2">{STAGE_LABEL[p.stage]}</td>
                  <td className="px-3 py-2">{p.characteristics.length}</td>
                  <td className="px-3 py-2 text-center">{p.sampleSize ?? '—'}</td>
                  <td className="px-3 py-2">{p.frequency || '—'}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${sm.cls}`}>{sm.label}</span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      <button title="تعديل" onClick={() => openEdit(p)} className="rounded p-1 text-muted hover:bg-surface-muted hover:text-primary"><Pencil className="h-3.5 w-3.5" /></button>
                      <button title="الخصائص" onClick={() => { setCharPlan(qms.getPlan(p.id)); }} className="rounded p-1 text-muted hover:bg-surface-muted hover:text-primary"><Ruler className="h-3.5 w-3.5" /></button>
                      {p.status === 'DRAFT' && (
                        <button title="اعتماد الخطة" onClick={async () => { await qms.setPlanStatus(p.id, 'ACTIVE'); reload(); onChanged(); }} className="rounded p-1 text-muted hover:bg-success-soft hover:text-success"><CheckCircle2 className="h-3.5 w-3.5" /></button>
                      )}
                      {p.status !== 'RETIRED' && (
                        <button title="إصدار نسخة جديدة" onClick={async () => { await qms.newPlanVersion(p.id); reload(); onChanged(); }} className="rounded p-1 text-muted hover:bg-surface-muted hover:text-primary"><Copy className="h-3.5 w-3.5" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Characteristics modal */}
      {charPlan && (
        <Modal open onClose={() => setCharPlan(null)} title={`خصائص الخطة ${charPlan.code}`} size="lg">
          <div className="space-y-3">
            <div className="overflow-x-auto rounded border border-line">
              <table className="w-full text-right text-xs">
                <thead className="bg-surface-muted text-[11px] text-ink-secondary">
                  <tr><th className="px-2 py-1.5">الخاصية</th><th className="px-2 py-1.5">الأدنى</th><th className="px-2 py-1.5">الأقصى</th><th className="px-2 py-1.5">الوحدة</th><th className="px-2 py-1.5">أداة القياس</th><th className="px-2 py-1.5">الطريقة</th><th className="px-2 py-1.5">مطلوبة</th><th className="px-2 py-1.5"></th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {charPlan.characteristics.length === 0 && <tr><td colSpan={8} className="px-2 py-4 text-center text-muted">لا توجد خصائص — أضف أول خاصية بالأسفل.</td></tr>}
                  {charPlan.characteristics.map((c: PlanCharacteristic) => (
                    <tr key={c.id}>
                      <td className="px-2 py-1.5 font-bold">{c.name}</td>
                      <td className="px-2 py-1.5 text-center">{c.specMin ?? '—'}</td>
                      <td className="px-2 py-1.5 text-center">{c.specMax ?? '—'}</td>
                      <td className="px-2 py-1.5 text-center">{c.unit || '—'}</td>
                      <td className="px-2 py-1.5">{c.measurementToolName || '—'}</td>
                      <td className="px-2 py-1.5">{c.method || '—'}</td>
                      <td className="px-2 py-1.5 text-center">{c.required ? 'نعم' : 'لا'}</td>
                      <td className="px-2 py-1.5">
                        <button onClick={async () => { await qms.removeCharacteristic(c.id); setCharPlan(qms.getPlan(charPlan.id)); reload(); }} className="text-danger hover:opacity-70"><Trash2 className="h-3.5 w-3.5" /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {charPlan.status !== 'RETIRED' && (
              <form onSubmit={addChar} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <input required placeholder="اسم الخاصية" value={charForm.name} onChange={(e) => setCharForm((f) => ({ ...f, name: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <input type="number" step="any" placeholder="الحد الأدنى" value={charForm.specMin} onChange={(e) => setCharForm((f) => ({ ...f, specMin: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <input type="number" step="any" placeholder="الحد الأقصى" value={charForm.specMax} onChange={(e) => setCharForm((f) => ({ ...f, specMax: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <input placeholder="الوحدة" value={charForm.unit} onChange={(e) => setCharForm((f) => ({ ...f, unit: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <select value={charForm.measurementToolId} onChange={(e) => setCharForm((f) => ({ ...f, measurementToolId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
                  <option value="">بدون أداة قياس</option>
                  {instruments.filter((i) => i.status === 'ACTIVE').map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
                </select>
                <input placeholder="طريقة الفحص" value={charForm.method} onChange={(e) => setCharForm((f) => ({ ...f, method: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
                  <input type="checkbox" checked={charForm.required} onChange={(e) => setCharForm((f) => ({ ...f, required: e.target.checked }))} /> مطلوبة
                </label>
                <button type="submit" className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">إضافة خاصية</button>
              </form>
            )}
          </div>
        </Modal>
      )}

      {/* Plan form modal */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? `تعديل ${editing.code}` : 'خطة فحص جديدة'} size="lg">
        <form onSubmit={submit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select value={form.productId} onChange={(e) => setForm((f) => ({ ...f, productId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">
            <option value="">بدون صنف محدد (عام)</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input required placeholder="اسم الصنف / البند" value={form.itemName} onChange={(e) => setForm((f) => ({ ...f, itemName: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <select value={form.stage} onChange={(e) => setForm((f) => ({ ...f, stage: e.target.value as QmsStage }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input placeholder="طريقة الفحص" value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="عدد العينات" type="number" step="any" value={form.sampleSize} onChange={(e) => setForm((f) => ({ ...f, sampleSize: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="التكرار (مثال: كل تشغيلة / يومي)" value={form.frequency} onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="معيار القبول" value={form.acceptCriteria} onChange={(e) => setForm((f) => ({ ...f, acceptCriteria: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="معيار الرفض" value={form.rejectCriteria} onChange={(e) => setForm((f) => ({ ...f, rejectCriteria: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white hover:opacity-90">{editing ? 'حفظ' : 'إنشاء خطة'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
