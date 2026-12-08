import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, PackagePlus, Pause, Play, Plus, X } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import type {
  CmmsService, CmmsWorkOrder, WoStatus, WoType, BreakdownPriority,
} from '../../../../services/domains/operations/CmmsService';
import type { CmmsTabId } from '../MaintenanceHubPage';

import type { RoutedCmmsService } from '../../../../services/domains/operations/cmmsLanOps';
interface Props {
  service: RoutedCmmsService;
  refreshKey: number;
  onChanged: () => void;
  onNavigate: (tab: CmmsTabId) => void;
}

const TYPE_LABEL: Record<WoType, string> = {
  PREVENTIVE: 'وقائية', CORRECTIVE: 'تصحيحية', PREDICTIVE: 'تنبؤية', INSPECTION: 'فحص',
};
const STATUS_LABEL: Record<WoStatus, string> = {
  OPEN: 'مفتوح', IN_PROGRESS: 'قيد التنفيذ', ON_HOLD: 'موقوف', PENDING_TEST: 'بانتظار الاختبار',
  COMPLETED: 'مكتمل', CLOSED: 'مغلق', CANCELLED: 'ملغى',
};
const STATUS_CLS: Record<WoStatus, string> = {
  OPEN: 'bg-warning-soft text-warning', IN_PROGRESS: 'bg-info/10 text-info',
  ON_HOLD: 'bg-surface-muted text-muted', PENDING_TEST: 'bg-primary/10 text-primary',
  COMPLETED: 'bg-success-soft text-success', CLOSED: 'bg-success text-white', CANCELLED: 'bg-surface-muted text-muted',
};

const emptyForm = {
  title: '', problem: '', orderType: 'CORRECTIVE' as WoType, priority: 'NORMAL' as BreakdownPriority,
  assetId: '', technicianId: '', scheduledDate: '', tasks: '' as string, notes: '',
};

export const WorkOrdersTab: React.FC<Props> = ({ service, refreshKey, onChanged }) => {
  const [rows, setRows] = useState<CmmsWorkOrder[]>([]);
  const [filter, setFilter] = useState('');
  const [modal, setModal] = useState<'none' | 'form' | 'detail'>('none');
  const [form, setForm] = useState(emptyForm);
  const [detail, setDetail] = useState<CmmsWorkOrder | null>(null);
  const [assets, setAssets] = useState<{ id: string; name: string; workCenterId: string | null }[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [parts, setParts] = useState<{ id: string; code: string; name: string }[]>([]);
  const [newTask, setNewTask] = useState('');
  const [newPartId, setNewPartId] = useState('');
  const [newPartQty, setNewPartQty] = useState('1');
  const [workHours, setWorkHours] = useState('');
  const [laborCost, setLaborCost] = useState('');
  const [otherCost, setOtherCost] = useState('');
  const [result, setResult] = useState('');
  const [testResult, setTestResult] = useState('');

  const reload = useCallback(() => {
    try { setRows(service.listWorkOrders(filter || undefined)); } catch { setRows([]); }
    try {
      setAssets(service.listAssets().map((a) => ({
        id: a.id.startsWith('wc-') ? (a.workCenterId || a.id) : a.id,
        name: a.name, workCenterId: a.workCenterId,
      })));
    } catch { setAssets([]); }
    try { setUsers(service.getUsers()); } catch { setUsers([]); }
    try { setParts(service.listSpareParts().filter((p) => p.isActive).map((p) => ({ id: p.id, code: p.code, name: p.name }))); } catch { setParts([]); }
  }, [service, filter]);

  useEffect(() => { reload(); }, [reload, refreshKey]);

  const openForm = () => { setForm(emptyForm); setModal('form'); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    const asset = assets.find((a) => a.id === form.assetId);
    await service.createWorkOrder({
      title: form.title, problem: form.problem || undefined,
      orderType: form.orderType, priority: form.priority,
      assetId: asset?.workCenterId ? undefined : (form.assetId || undefined),
      workCenterId: asset?.workCenterId || undefined,
      technicianId: form.technicianId || undefined,
      scheduledDate: form.scheduledDate || undefined,
      notes: form.notes || undefined,
      tasks: form.tasks.split('\n').map((t) => t.trim()).filter(Boolean),
    });
    setModal('none'); onChanged();
  };

  const openDetail = (id: string) => {
    const wo = service.getWorkOrder(id);
    if (wo) {
      setDetail(wo);
      setWorkHours(wo.workHours ? String(wo.workHours) : '');
      setLaborCost(wo.laborCost ? String(wo.laborCost) : '');
      setOtherCost(wo.otherCost ? String(wo.otherCost) : '');
      setResult(wo.result || ''); setTestResult(wo.testResult || '');
      setModal('detail');
    }
  };

  const refreshDetail = () => {
    if (detail) { const wo = service.getWorkOrder(detail.id); if (wo) setDetail(wo); }
    onChanged();
  };

  const act = async (action: Parameters<CmmsService['transitionWorkOrder']>[1]) => {
    if (!detail) return;
    await service.transitionWorkOrder(detail.id, action);
    refreshDetail();
  };

  const saveCosts = async () => {
    if (!detail) return;
    await service.updateWorkOrder(detail.id, {
      workHours: workHours === '' ? undefined : Number(workHours),
      laborCost: laborCost === '' ? undefined : Number(laborCost),
      otherCost: otherCost === '' ? undefined : Number(otherCost),
      result: result || undefined, testResult: testResult || undefined,
    });
    refreshDetail();
  };

  const totalCost = rows.reduce((s, w) => s + w.totalCost, 0);
  const openCount = rows.filter((w) => !['COMPLETED', 'CLOSED', 'CANCELLED'].includes(w.status)).length;

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs text-muted">
          <span>أوامر مفتوحة: <b className="text-warning">{openCount}</b></span>
          <span>إجمالي التكاليف: <b className="text-primary">{totalCost.toLocaleString('ar-EG')}</b></span>
        </div>
        <div className="flex items-center gap-2">
          <select value={filter} onChange={(e) => setFilter(e.target.value)}
            className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            <option value="">كل الحالات</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button type="button" onClick={openForm}
            className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
            <Plus className="h-3.5 w-3.5" /> إنشاء أمر صيانة
          </button>
        </div>
      </section>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم الأمر</th>
              <th className="px-3 py-2 font-bold">المعدة</th>
              <th className="px-3 py-2 font-bold">النوع</th>
              <th className="px-3 py-2 font-bold">العنوان</th>
              <th className="px-3 py-2 font-bold">الفني</th>
              <th className="px-3 py-2 font-bold">التكلفة</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
              <th className="px-3 py-2 font-bold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد أوامر صيانة.</td></tr>
            ) : rows.map((w) => (
              <tr key={w.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2.5 font-mono font-bold text-primary">{w.woNumber}</td>
                <td className="px-3 py-2.5 font-bold">{w.assetName || w.workCenterName || '—'}</td>
                <td className="px-3 py-2.5">{TYPE_LABEL[w.orderType]}</td>
                <td className="max-w-[200px] truncate px-3 py-2.5" title={w.title}>{w.title}</td>
                <td className="px-3 py-2.5">{w.technicianName || '—'}</td>
                <td className="px-3 py-2.5 font-bold">{w.totalCost.toLocaleString('ar-EG')}</td>
                <td className="px-3 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CLS[w.status]}`}>{STATUS_LABEL[w.status]}</span>
                </td>
                <td className="px-3 py-2.5">
                  <button type="button" onClick={() => openDetail(w.id)}
                    className="rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">فتح</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Create WO modal */}
      <Modal open={modal === 'form'} onClose={() => setModal('none')} title="إنشاء أمر صيانة">
        <form onSubmit={save} className="grid grid-cols-2 gap-3 text-xs">
          <label className="col-span-2 flex flex-col gap-1">عنوان الأمر *
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="مثال: إصلاح عطل المحرك الرئيسي" className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">النوع
            <select value={form.orderType} onChange={(e) => setForm({ ...form, orderType: e.target.value as WoType })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">الأولوية
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as BreakdownPriority })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="LOW">منخفضة</option><option value="NORMAL">عادية</option>
              <option value="HIGH">عالية</option><option value="URGENT">عاجلة</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">المعدة
            <select value={form.assetId} onChange={(e) => setForm({ ...form, assetId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— بدون —</option>
              {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">الفني
            <select value={form.technicianId} onChange={(e) => setForm({ ...form, technicianId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— بدون —</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">تاريخ الجدولة
            <input type="date" value={form.scheduledDate} onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="col-span-2 flex flex-col gap-1">وصف المشكلة
            <textarea rows={2} value={form.problem} onChange={(e) => setForm({ ...form, problem: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="col-span-2 flex flex-col gap-1">المهام (سطر لكل مهمة)
            <textarea rows={3} value={form.tasks} onChange={(e) => setForm({ ...form, tasks: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 font-mono" />
          </label>
          <label className="col-span-2 flex flex-col gap-1">ملاحظات
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <div className="col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setModal('none')} className="rounded border border-line px-3 py-1.5 font-bold">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 font-bold text-white">إنشاء الأمر</button>
          </div>
        </form>
      </Modal>

      {/* WO detail modal */}
      <Modal open={modal === 'detail' && !!detail} onClose={() => setModal('none')}
        title={detail ? `أمر صيانة ${detail.woNumber}` : ''}>
        {detail && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2 text-muted">
                <span>المعدة: <b className="text-ink">{detail.assetName || detail.workCenterName || '—'}</b></span>
                <span>النوع: <b className="text-ink">{TYPE_LABEL[detail.orderType]}</b></span>
                {detail.breakdownNumber && <span>بلاغ: <b className="font-mono text-primary">{detail.breakdownNumber}</b></span>}
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CLS[detail.status]}`}>{STATUS_LABEL[detail.status]}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {detail.status === 'OPEN' && <button type="button" onClick={() => act('start')} className="inline-flex items-center gap-1 rounded bg-info px-2 py-1 text-[10px] font-bold text-white"><Play className="h-3 w-3" /> بدء الإصلاح</button>}
                {detail.status === 'IN_PROGRESS' && <>
                  <button type="button" onClick={() => act('hold')} className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold"><Pause className="h-3 w-3" /> إيقاف</button>
                  <button type="button" onClick={() => act('complete')} className="inline-flex items-center gap-1 rounded bg-success px-2 py-1 text-[10px] font-bold text-white"><CheckCircle2 className="h-3 w-3" /> تسجيل النتيجة</button>
                </>}
                {detail.status === 'ON_HOLD' && <button type="button" onClick={() => act('resume')} className="inline-flex items-center gap-1 rounded bg-info px-2 py-1 text-[10px] font-bold text-white"><Play className="h-3 w-3" /> استئناف</button>}
                {detail.status === 'COMPLETED' && <>
                  <button type="button" onClick={() => act('test')} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">اختبار التشغيل</button>
                  <button type="button" onClick={() => act('close')} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white">اعتماد الإغلاق</button>
                </>}
                {detail.status === 'PENDING_TEST' && <button type="button" onClick={() => act('close')} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white">اعتماد الإغلاق</button>}
                {['OPEN', 'IN_PROGRESS', 'ON_HOLD'].includes(detail.status) && (
                  <button type="button" onClick={() => act('cancel')} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-danger">إلغاء</button>
                )}
              </div>
            </div>
            {detail.problem && <p className="rounded border border-line bg-surface-muted p-2 text-muted">{detail.problem}</p>}

            {/* Tasks */}
            <div>
              <h4 className="mb-1 font-bold">المهام</h4>
              <ul className="space-y-1">
                {detail.tasks.map((t) => (
                  <li key={t.id} className="flex items-center gap-2">
                    <input type="checkbox" checked={t.done} onChange={async () => { await service.toggleWoTask(t.id); refreshDetail(); }} />
                    <span className={t.done ? 'line-through text-muted' : ''}>{t.description}</span>
                  </li>
                ))}
                {detail.tasks.length === 0 && <li className="text-muted">لا مهام.</li>}
              </ul>
              <div className="mt-2 flex gap-1">
                <input value={newTask} onChange={(e) => setNewTask(e.target.value)} placeholder="مهمة جديدة..."
                  className="flex-1 rounded border border-line bg-surface-muted px-2 py-1" />
                <button type="button" onClick={async () => { if (newTask.trim()) { await service.addWoTask(detail.id, newTask); setNewTask(''); refreshDetail(); } }}
                  className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white"><Plus className="h-3 w-3" /></button>
              </div>
            </div>

            {/* Parts */}
            <div>
              <h4 className="mb-1 font-bold">قطع الغيار</h4>
              <table className="w-full text-right">
                <thead className="text-[10px] text-muted"><tr><th className="py-1">القطعة</th><th>الكمية</th><th>الحجز</th><th>الصرف</th><th></th></tr></thead>
                <tbody className="divide-y divide-line">
                  {detail.parts.map((p) => (
                    <tr key={p.id}>
                      <td className="py-1.5">{p.partCode} — {p.partName}</td>
                      <td>{p.quantity}</td>
                      <td>{p.reserved ? 'محجوزة' : '—'}</td>
                      <td>{p.issued ? `مصروفة ${p.issuedAt?.slice(0, 10) || ''}` : '—'}</td>
                      <td>
                        <div className="flex gap-1">
                          {!p.reserved && !p.issued && <button type="button" onClick={async () => { await service.reserveWoPart(p.id); refreshDetail(); }} className="rounded border border-line px-1.5 py-0.5 text-[10px]">حجز</button>}
                          {p.reserved && !p.issued && <>
                            <button type="button" onClick={async () => { await service.issueWoPart(p.id); refreshDetail(); }} className="rounded bg-success px-1.5 py-0.5 text-[10px] font-bold text-white">صرف</button>
                            <button type="button" onClick={async () => { await service.releaseWoPart(p.id); refreshDetail(); }} className="rounded border border-line px-1.5 py-0.5 text-[10px]">تحرير</button>
                          </>}
                          <button type="button" onClick={async () => { await service.removeWoPart(p.id); refreshDetail(); }} className="rounded border border-line p-0.5 text-danger"><X className="h-3 w-3" /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {detail.parts.length === 0 && <tr><td colSpan={5} className="py-3 text-center text-muted">لا قطع غيار مضافة.</td></tr>}
                </tbody>
              </table>
              <div className="mt-2 flex gap-1">
                <select value={newPartId} onChange={(e) => setNewPartId(e.target.value)}
                  className="flex-1 rounded border border-line bg-surface-muted px-2 py-1">
                  <option value="">— اختر قطعة غيار —</option>
                  {parts.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
                </select>
                <input type="number" min={0.01} step="any" value={newPartQty} onChange={(e) => setNewPartQty(e.target.value)}
                  className="w-20 rounded border border-line bg-surface-muted px-2 py-1" placeholder="كمية" />
                <button type="button" onClick={async () => { if (newPartId) { await service.addWoPart(detail.id, newPartId, Number(newPartQty) || 1); setNewPartId(''); setNewPartQty('1'); refreshDetail(); } }}
                  className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[10px] font-bold text-white"><PackagePlus className="h-3 w-3" /> إضافة</button>
              </div>
            </div>

            {/* Costs & result */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <label className="flex flex-col gap-1">ساعات العمل
                <input type="number" min={0} step="any" value={workHours} onChange={(e) => setWorkHours(e.target.value)}
                  className="rounded border border-line bg-surface-muted px-2 py-1" /></label>
              <label className="flex flex-col gap-1">أجر العمل
                <input type="number" min={0} value={laborCost} onChange={(e) => setLaborCost(e.target.value)}
                  className="rounded border border-line bg-surface-muted px-2 py-1" /></label>
              <label className="flex flex-col gap-1">تكاليف أخرى
                <input type="number" min={0} value={otherCost} onChange={(e) => setOtherCost(e.target.value)}
                  className="rounded border border-line bg-surface-muted px-2 py-1" /></label>
              <div className="flex flex-col justify-end">
                <span className="text-[10px] text-muted">التكلفة الكلية</span>
                <b className="text-primary">{detail.totalCost.toLocaleString('ar-EG')}</b>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1">نتيجة الإصلاح
                <input value={result} onChange={(e) => setResult(e.target.value)}
                  className="rounded border border-line bg-surface-muted px-2 py-1" /></label>
              <label className="flex flex-col gap-1">نتيجة اختبار التشغيل
                <input value={testResult} onChange={(e) => setTestResult(e.target.value)}
                  className="rounded border border-line bg-surface-muted px-2 py-1" /></label>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={saveCosts} className="rounded bg-primary px-3 py-1.5 font-bold text-white">حفظ التكاليف والنتيجة</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default WorkOrdersTab;
