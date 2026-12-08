import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Printer, Plus, Search, Wrench, X } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import type {
  CmmsService, CmmsAsset, AssetStatus,
} from '../../../../services/domains/operations/CmmsService';
import type { CmmsTabId } from '../MaintenanceHubPage';

import type { RoutedCmmsService } from '../../../../services/domains/operations/cmmsLanOps';
interface Props {
  service: RoutedCmmsService;
  refreshKey: number;
  onChanged: () => void;
  onNavigate: (tab: CmmsTabId) => void;
}

const STATUS_LABEL: Record<AssetStatus, string> = {
  ACTIVE: 'تعمل', IDLE: 'خاملة', MAINTENANCE: 'تحت الصيانة',
  OUT_OF_SERVICE: 'خارج الخدمة', RETIRED: 'خارج من الخدمة نهائياً',
};
const STATUS_CLS: Record<AssetStatus, string> = {
  ACTIVE: 'bg-success-soft text-success', IDLE: 'bg-surface-muted text-muted',
  MAINTENANCE: 'bg-warning-soft text-warning', OUT_OF_SERVICE: 'bg-danger-soft text-danger',
  RETIRED: 'bg-surface-muted text-muted',
};

const emptyForm = {
  id: '', workCenterId: '', code: '', name: '', category: '', location: '', status: 'ACTIVE' as AssetStatus,
  model: '', serialNumber: '', manufacturer: '', capacityNote: '', powerKw: '',
  purchaseDate: '', supplier: '', purchasePrice: '', warrantyUntil: '', commissionDate: '',
  runtimeHours: '', notes: '',
};

type DetailTab = 'basic' | 'specs' | 'purchase' | 'maintenance' | 'breakdowns' | 'parts' | 'costs' | 'performance';
const DETAIL_TABS: { id: DetailTab; label: string }[] = [
  { id: 'basic', label: 'البيانات الأساسية' },
  { id: 'specs', label: 'المواصفات' },
  { id: 'purchase', label: 'الشراء والضمان' },
  { id: 'maintenance', label: 'الصيانة' },
  { id: 'breakdowns', label: 'الأعطال' },
  { id: 'parts', label: 'قطع الغيار' },
  { id: 'costs', label: 'التكاليف' },
  { id: 'performance', label: 'الأداء' },
];

export const AssetsTab: React.FC<Props> = ({ service, refreshKey, onChanged, onNavigate }) => {
  const [assets, setAssets] = useState<CmmsAsset[]>([]);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<'none' | 'form' | 'detail'>('none');
  const [form, setForm] = useState(emptyForm);
  const [detail, setDetail] = useState<ReturnType<CmmsService['getAssetDetail']> | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('basic');
  const [machines, setMachines] = useState<{ id: string; name: string }[]>([]);

  const reload = useCallback(() => {
    try { setAssets(service.listAssets()); } catch { setAssets([]); }
    try { setMachines(service.getMachines()); } catch { setMachines([]); }
  }, [service]);

  useEffect(() => { reload(); }, [reload, refreshKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter((a) =>
      a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) ||
      (a.location || '').toLowerCase().includes(q) || (a.model || '').toLowerCase().includes(q));
  }, [assets, search]);

  const openForm = (asset?: CmmsAsset) => {
    if (asset) {
      setForm({
        id: asset.id.startsWith('wc-') ? '' : asset.id,
        workCenterId: asset.workCenterId || '', code: asset.code, name: asset.name,
        category: asset.category || '', location: asset.location || '', status: asset.status,
        model: asset.model || '', serialNumber: asset.serialNumber || '',
        manufacturer: asset.manufacturer || '', capacityNote: asset.capacityNote || '',
        powerKw: asset.powerKw?.toString() || '', purchaseDate: asset.purchaseDate || '',
        supplier: asset.supplier || '', purchasePrice: asset.purchasePrice ? String(asset.purchasePrice) : '',
        warrantyUntil: asset.warrantyUntil || '', commissionDate: asset.commissionDate || '',
        runtimeHours: asset.runtimeHours ? String(asset.runtimeHours) : '', notes: asset.notes || '',
      });
    } else setForm(emptyForm);
    setModal('form');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) return;
    await service.upsertAsset({
      id: form.id || undefined,
      workCenterId: form.workCenterId || null,
      code: form.code, name: form.name, category: form.category || undefined,
      location: form.location || undefined, status: form.status,
      model: form.model || undefined, serialNumber: form.serialNumber || undefined,
      manufacturer: form.manufacturer || undefined, capacityNote: form.capacityNote || undefined,
      powerKw: form.powerKw === '' ? undefined : Number(form.powerKw),
      purchaseDate: form.purchaseDate || undefined, supplier: form.supplier || undefined,
      purchasePrice: form.purchasePrice === '' ? undefined : Number(form.purchasePrice),
      warrantyUntil: form.warrantyUntil || undefined, commissionDate: form.commissionDate || undefined,
      runtimeHours: form.runtimeHours === '' ? undefined : Number(form.runtimeHours),
      notes: form.notes || undefined,
    });
    setModal('none'); onChanged();
  };

  const openDetail = (asset: CmmsAsset) => {
    const ref = asset.id.startsWith('wc-') ? asset.workCenterId! : asset.id;
    try { setDetail(service.getAssetDetail(ref)); } catch { setDetail(null); }
    setDetailTab('basic'); setModal('detail');
  };

  const changeStatus = async (asset: CmmsAsset, status: AssetStatus) => {
    if (asset.id.startsWith('wc-')) return; // work-center-only rows can't hold CMMS status
    await service.setAssetStatus(asset.id, status);
    onChanged();
  };

  const printCard = () => {
    window.print();
  };

  const d = detail?.asset;

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative">
          <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالكود/الاسم/الموقع..."
            className="min-h-9 w-72 rounded-[2px] border border-line bg-surface pr-8 pl-3 text-xs focus:border-primary focus:outline-none" />
        </div>
        <button type="button" onClick={() => openForm()}
          className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
          <Plus className="h-3.5 w-3.5" /> إضافة معدة
        </button>
      </section>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">الكود</th>
              <th className="px-3 py-2 font-bold">المعدة</th>
              <th className="px-3 py-2 font-bold">مركز العمل</th>
              <th className="px-3 py-2 font-bold">الموقع</th>
              <th className="px-3 py-2 font-bold">الموديل</th>
              <th className="px-3 py-2 font-bold">ساعات التشغيل</th>
              <th className="px-3 py-2 font-bold">أعطال مفتوحة</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
              <th className="px-3 py-2 font-bold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={9} className="px-3 py-8 text-center text-muted">لا توجد معدات مسجلة.</td></tr>
            ) : filtered.map((a) => (
              <tr key={a.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2.5 font-mono font-bold text-primary">{a.code}</td>
                <td className="px-3 py-2.5 font-bold">{a.name}</td>
                <td className="px-3 py-2.5">{a.workCenterName || '—'}</td>
                <td className="px-3 py-2.5">{a.location || '—'}</td>
                <td className="px-3 py-2.5">{a.model || '—'}</td>
                <td className="px-3 py-2.5 font-mono">{a.runtimeHours ? a.runtimeHours.toFixed(0) : '—'}</td>
                <td className="px-3 py-2.5">
                  {a.openBreakdowns > 0
                    ? <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">{a.openBreakdowns}</span>
                    : <span className="text-muted">0</span>}
                </td>
                <td className="px-3 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CLS[a.status]}`}>
                    {STATUS_LABEL[a.status]}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex gap-1">
                    <button type="button" onClick={() => openDetail(a)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">بطاقة المعدة</button>
                    {!a.id.startsWith('wc-') && (
                      <button type="button" onClick={() => openForm(a)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted">تعديل</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Add/Edit modal */}
      <Modal open={modal === 'form'} onClose={() => setModal('none')} title={form.id ? 'تعديل المعدة' : 'إضافة معدة'}>
        <form onSubmit={save} className="grid grid-cols-2 gap-3 text-xs">
          <label className="col-span-2 flex flex-col gap-1">الكود *
            <input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="col-span-2 flex flex-col gap-1">الاسم *
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">مركز العمل
            <select value={form.workCenterId} onChange={(e) => setForm({ ...form, workCenterId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— بدون —</option>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">التصنيف
            <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}
              placeholder="ماكينة إنتاج / ASN..." className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الموقع
            <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الحالة
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as AssetStatus })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">الموديل
            <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الرقم التسلسلي
            <input value={form.serialNumber} onChange={(e) => setForm({ ...form, serialNumber: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الشركة المصنعة
            <input value={form.manufacturer} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">القدرة / الطاقة
            <input value={form.capacityNote} onChange={(e) => setForm({ ...form, capacityNote: e.target.value })}
              placeholder="مثال: 50 طن/ساعة" className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الطاقة (kW)
            <input type="number" min={0} value={form.powerKw} onChange={(e) => setForm({ ...form, powerKw: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">تاريخ الشراء
            <input type="date" value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">المورد
            <input value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">السعر
            <input type="number" min={0} value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الضمان حتى
            <input type="date" value={form.warrantyUntil} onChange={(e) => setForm({ ...form, warrantyUntil: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">تاريخ التشغيل
            <input type="date" value={form.commissionDate} onChange={(e) => setForm({ ...form, commissionDate: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">ساعات التشغيل المتراكمة
            <input type="number" min={0} value={form.runtimeHours} onChange={(e) => setForm({ ...form, runtimeHours: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="col-span-2 flex flex-col gap-1">ملاحظات
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <div className="col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setModal('none')} className="rounded border border-line px-3 py-1.5 font-bold">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 font-bold text-white">حفظ</button>
          </div>
        </form>
      </Modal>

      {/* Asset detail modal */}
      <Modal open={modal === 'detail' && !!detail} onClose={() => setModal('none')}
        title={d ? `بطاقة المعدة — ${d.name}` : 'بطاقة المعدة'}>
        {detail && d && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {DETAIL_TABS.map((t) => (
                  <button key={t.id} type="button" onClick={() => setDetailTab(t.id)}
                    className={`rounded px-2.5 py-1 text-[11px] font-bold ${detailTab === t.id ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex gap-1">
                {!d.id.startsWith('wc-') && (
                  <select value={d.status} onChange={(e) => { changeStatus(d, e.target.value as AssetStatus); setModal('none'); reload(); }}
                    className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]">
                    {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                )}
                <button type="button" onClick={printCard}
                  className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-bold text-ink hover:bg-surface-muted">
                  <Printer className="h-3 w-3" /> طباعة
                </button>
                <button type="button" onClick={() => { setModal('none'); onNavigate('workorders'); }}
                  className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-bold text-white">
                  <Wrench className="h-3 w-3" /> طلب صيانة
                </button>
                <button type="button" onClick={() => setModal('none')}
                  className="rounded border border-line p-1 text-muted hover:text-ink"><X className="h-3.5 w-3.5" /></button>
              </div>
            </div>

            {detailTab === 'basic' && (
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[
                  ['الكود', d.code], ['الاسم', d.name], ['مركز العمل', d.workCenterName || '—'],
                  ['التصنيف', d.category || '—'], ['الموقع', d.location || '—'], ['الحالة', STATUS_LABEL[d.status]],
                  ['تاريخ الإنشاء', ''],
                ].map(([k, v]) => (
                  <div key={k} className="rounded border border-line p-2"><dt className="text-[10px] text-muted">{k}</dt><dd className="font-bold">{v || '—'}</dd></div>
                ))}
              </dl>
            )}
            {detailTab === 'specs' && (
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[['الموديل', d.model], ['الرقم التسلسلي', d.serialNumber], ['الشركة المصنعة', d.manufacturer],
                  ['القدرة', d.capacityNote], ['الطاقة (kW)', d.powerKw], ['ساعات التشغيل', d.runtimeHours ? `${d.runtimeHours.toFixed(0)} ساعة` : '—'],
                ].map(([k, v]) => (
                  <div key={k} className="rounded border border-line p-2"><dt className="text-[10px] text-muted">{k}</dt><dd className="font-bold">{v || '—'}</dd></div>
                ))}
              </dl>
            )}
            {detailTab === 'purchase' && (
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {[['تاريخ الشراء', d.purchaseDate], ['المورد', d.supplier],
                  ['السعر', d.purchasePrice ? `${d.purchasePrice.toLocaleString('ar-EG')}` : '—'],
                  ['الضمان حتى', d.warrantyUntil], ['تاريخ التشغيل', d.commissionDate],
                ].map(([k, v]) => (
                  <div key={k} className="rounded border border-line p-2"><dt className="text-[10px] text-muted">{k}</dt><dd className="font-bold">{v || '—'}</dd></div>
                ))}
              </dl>
            )}
            {detailTab === 'maintenance' && (
              detail.workOrders.length === 0
                ? <p className="py-6 text-center text-muted">لا توجد أوامر صيانة لهذه المعدة.</p>
                : <table className="w-full text-right"><thead className="text-[10px] text-muted"><tr><th className="py-1">الأمر</th><th>النوع</th><th>الحالة</th><th>التاريخ</th></tr></thead>
                  <tbody className="divide-y divide-line">{detail.workOrders.map((w) => (
                    <tr key={w.id}><td className="py-1.5 font-mono text-primary">{w.woNumber}</td><td>{w.orderType}</td><td>{w.status}</td><td className="font-mono">{w.createdAt?.slice(0, 10)}</td></tr>
                  ))}</tbody></table>
            )}
            {detailTab === 'breakdowns' && (
              detail.breakdowns.length === 0
                ? <p className="py-6 text-center text-muted">لا توجد أعطال مسجلة.</p>
                : <table className="w-full text-right"><thead className="text-[10px] text-muted"><tr><th className="py-1">البلاغ</th><th>الوصف</th><th>الخطورة</th><th>الحالة</th><th>التاريخ</th></tr></thead>
                  <tbody className="divide-y divide-line">{detail.breakdowns.map((b) => (
                    <tr key={b.id}><td className="py-1.5 font-mono text-primary">{b.reportNumber}</td><td>{b.description.slice(0, 40)}</td><td>{b.severity}</td><td>{b.status}</td><td className="font-mono">{b.reportedAt?.slice(0, 10)}</td></tr>
                  ))}</tbody></table>
            )}
            {detailTab === 'parts' && (
              detail.parts.length === 0
                ? <p className="py-6 text-center text-muted">لا توجد قطع غيار مرتبطة.</p>
                : <table className="w-full text-right"><thead className="text-[10px] text-muted"><tr><th className="py-1">الكود</th><th>الاسم</th><th>الكمية</th><th>تاريخ الصرف</th></tr></thead>
                  <tbody className="divide-y divide-line">{detail.parts.map((p) => (
                    <tr key={p.id}><td className="py-1.5 font-mono">{p.code}</td><td>{p.name}</td><td>{p.quantity}</td><td className="font-mono">{p.issuedAt?.slice(0, 10) || '—'}</td></tr>
                  ))}</tbody></table>
            )}
            {detailTab === 'costs' && (
              <dl className="grid grid-cols-3 gap-2">
                {[['تكلفة الصيانة', detail.costSummary.maintenance], ['تكلفة الأعطال', detail.costSummary.breakdowns], ['الإجمالي', detail.costSummary.total]].map(([k, v]) => (
                  <div key={k} className="rounded border border-line p-3 text-center">
                    <dt className="text-[10px] text-muted">{k}</dt>
                    <dd className="text-lg font-black text-primary">{Number(v).toLocaleString('ar-EG')}</dd>
                  </div>
                ))}
              </dl>
            )}
            {detailTab === 'performance' && (
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[['ساعات التشغيل', d.runtimeHours ? `${d.runtimeHours.toFixed(0)} س` : '—'],
                  ['أوامر صيانة', String(detail.workOrders.length)],
                  ['أعطال مسجلة', String(detail.breakdowns.length)],
                  ['قطع غيار مستخدمة', String(detail.parts.length)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded border border-line p-3 text-center">
                    <dt className="text-[10px] text-muted">{k}</dt><dd className="font-black">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            {d.notes && <p className="rounded border border-line bg-surface-muted p-2 text-muted">{d.notes}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default AssetsTab;
