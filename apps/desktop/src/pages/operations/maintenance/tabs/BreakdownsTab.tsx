import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Plus, UserPlus } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import type {
  CmmsService, CmmsBreakdown, BreakdownSeverity, BreakdownPriority, BreakdownStatus,
} from '../../../../services/domains/operations/CmmsService';
import type { CmmsTabId } from '../MaintenanceHubPage';

import type { RoutedCmmsService } from '../../../../services/domains/operations/cmmsLanOps';
interface Props {
  service: RoutedCmmsService;
  refreshKey: number;
  onChanged: () => void;
  onNavigate: (tab: CmmsTabId) => void;
}

const SEV_LABEL: Record<BreakdownSeverity, string> = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', CRITICAL: 'حرجة' };
const PRI_LABEL: Record<BreakdownPriority, string> = { LOW: 'منخفضة', NORMAL: 'عادية', HIGH: 'عالية', URGENT: 'عاجلة' };
const STATUS_LABEL: Record<BreakdownStatus, string> = {
  OPEN: 'مفتوح', ASSIGNED: 'مُسند', IN_PROGRESS: 'قيد المعالجة',
  CONVERTED: 'محوّل لأمر صيانة', CLOSED: 'مغلق', CANCELLED: 'ملغى',
};
const STATUS_CLS: Record<BreakdownStatus, string> = {
  OPEN: 'bg-warning-soft text-warning', ASSIGNED: 'bg-info/10 text-info',
  IN_PROGRESS: 'bg-primary/10 text-primary', CONVERTED: 'bg-primary text-white',
  CLOSED: 'bg-success-soft text-success', CANCELLED: 'bg-surface-muted text-muted',
};
const FAULT_TYPES = ['كهربائي', 'ميكانيكي', 'هيدروليك', 'هوائي', 'تحكم', 'تروس', 'محرك', 'أخرى'];

const emptyForm = {
  assetId: '', workCenterId: '', downtimeStart: '', faultType: '', description: '',
  severity: 'MEDIUM' as BreakdownSeverity, priority: 'NORMAL' as BreakdownPriority,
  productionImpact: '', mediaPath: '', assignedTo: '',
};

export const BreakdownsTab: React.FC<Props> = ({ service, refreshKey, onChanged, onNavigate }) => {
  const [rows, setRows] = useState<CmmsBreakdown[]>([]);
  const [filter, setFilter] = useState('');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [assets, setAssets] = useState<{ id: string; name: string; workCenterId: string | null }[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [assignTarget, setAssignTarget] = useState<CmmsBreakdown | null>(null);
  const [assignUser, setAssignUser] = useState('');
  const [closeTarget, setCloseTarget] = useState<CmmsBreakdown | null>(null);
  const [closeNotes, setCloseNotes] = useState('');
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setRows(service.listBreakdowns(filter || undefined)); } catch { setRows([]); }
    try {
      setAssets(service.listAssets().map((a) => ({
        id: a.id.startsWith('wc-') ? (a.workCenterId || a.id) : a.id,
        name: a.name, workCenterId: a.workCenterId,
      })));
    } catch { setAssets([]); }
    try { setUsers([...service.getUsers(), ...service.getEmployees()]); } catch { setUsers([]); }
  }, [service, filter]);

  useEffect(() => { reload(); }, [reload, refreshKey]);

  const filtered = useMemo(() => rows, [rows]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.description.trim()) return;
    const asset = assets.find((a) => a.id === form.assetId);
    await service.createBreakdown({
      assetId: asset?.workCenterId ? undefined : (form.assetId || undefined),
      workCenterId: asset?.workCenterId || (!asset ? form.workCenterId || undefined : undefined),
      downtimeStart: form.downtimeStart || undefined,
      faultType: form.faultType || undefined, description: form.description,
      severity: form.severity, priority: form.priority,
      productionImpact: form.productionImpact || undefined,
      mediaPath: form.mediaPath || undefined,
      assignedTo: form.assignedTo || undefined,
    });
    setModal(false); setForm(emptyForm); onChanged();
  };

  const doAssign = async () => {
    if (!assignTarget || !assignUser) return;
    const u = users.find((x) => x.id === assignUser);
    try {
      await service.assignBreakdown(assignTarget.id, assignUser, u?.name);
      setAssignTarget(null); setAssignUser(''); onChanged(); setError('');
    } catch (e: any) { setError(e?.message || 'تعذر إسناد البلاغ'); }
  };

  const closeBreakdown = async () => {
    if (!closeTarget) return;
    try {
      await service.closeBreakdown(closeTarget.id, closeNotes.trim() || undefined);
      setCloseTarget(null); setCloseNotes(''); onChanged(); setError('');
    } catch (e: any) { setError(e?.message || 'تعذر إغلاق البلاغ'); }
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}
      <section className="flex flex-wrap items-center justify-between gap-2">
        <select value={filter} onChange={(e) => setFilter(e.target.value)}
          className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
          <option value="">كل البلاغات</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button type="button" onClick={() => setModal(true)}
          className="inline-flex items-center gap-1 rounded bg-danger px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
          <Plus className="h-3.5 w-3.5" /> تسجيل بلاغ عطل
        </button>
      </section>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم البلاغ</th>
              <th className="px-3 py-2 font-bold">المعدة</th>
              <th className="px-3 py-2 font-bold">نوع العطل</th>
              <th className="px-3 py-2 font-bold">الوصف</th>
              <th className="px-3 py-2 font-bold">الخطورة</th>
              <th className="px-3 py-2 font-bold">الأولوية</th>
              <th className="px-3 py-2 font-bold">المُسند إليه</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
              <th className="px-3 py-2 font-bold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={9} className="px-3 py-8 text-center text-muted">لا توجد بلاغات أعطال.</td></tr>
            ) : filtered.map((b) => (
              <tr key={b.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2.5 font-mono font-bold text-primary">{b.reportNumber}</td>
                <td className="px-3 py-2.5 font-bold">{b.assetName || b.workCenterName || '—'}</td>
                <td className="px-3 py-2.5">{b.faultType || '—'}</td>
                <td className="max-w-[220px] truncate px-3 py-2.5" title={b.description}>{b.description}</td>
                <td className="px-3 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    b.severity === 'CRITICAL' ? 'bg-danger-soft text-danger'
                    : b.severity === 'HIGH' ? 'bg-warning-soft text-warning'
                    : b.severity === 'MEDIUM' ? 'bg-info/10 text-info' : 'bg-surface-muted text-muted'}`}>
                    {SEV_LABEL[b.severity]}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <select value={b.priority} onChange={async (e) => { await service.setBreakdownPriority(b.id, e.target.value as BreakdownPriority); onChanged(); }}
                    className="rounded border border-line bg-surface-muted px-1.5 py-0.5 text-[10px]">
                    {Object.entries(PRI_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2.5">{b.assigneeName || '—'}</td>
                <td className="px-3 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CLS[b.status]}`}>{STATUS_LABEL[b.status]}</span>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    {!['CONVERTED', 'CLOSED', 'CANCELLED'].includes(b.status) && (
                      <>
                        <button type="button" onClick={() => { setAssignTarget(b); setAssignUser(b.assigneeName ? users.find((u) => u.name === b.assigneeName)?.id || '' : ''); }}
                          className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted">
                          <UserPlus className="h-3 w-3" /> إسناد
                        </button>
                        <button type="button" onClick={async () => { await service.convertBreakdownToWorkOrder(b.id); onChanged(); onNavigate('workorders'); }}
                          className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[10px] font-bold text-white hover:opacity-90">
                          <ArrowLeftRight className="h-3 w-3" /> تحويل لأمر
                        </button>
                        <button type="button" onClick={() => { setCloseTarget(b); setCloseNotes(''); setError(''); }}
                          className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold text-success hover:bg-surface-muted">
                          <CheckCircle2 className="h-3 w-3" /> إغلاق
                        </button>
                      </>
                    )}
                    {b.workOrderNumber && <span className="font-mono text-[10px] text-primary">{b.workOrderNumber}</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* New breakdown modal */}
      <Modal open={modal} onClose={() => setModal(false)} title="تسجيل بلاغ عطل">
        <form onSubmit={save} className="grid grid-cols-2 gap-3 text-xs">
          <label className="flex flex-col gap-1">المعدة
            <select value={form.assetId} onChange={(e) => setForm({ ...form, assetId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— بدون —</option>
              {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">وقت بدء التوقف
            <input type="datetime-local" value={form.downtimeStart} onChange={(e) => setForm({ ...form, downtimeStart: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">نوع العطل
            <select value={form.faultType} onChange={(e) => setForm({ ...form, faultType: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— اختر —</option>
              {FAULT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">مستوى الخطورة
            <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as BreakdownSeverity })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              {Object.entries(SEV_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">الأولوية
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as BreakdownPriority })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              {Object.entries(PRI_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">الفني المُسند (اختياري)
            <select value={form.assignedTo} onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— بدون —</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1">وصف المشكلة *
            <textarea required rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">تأثيره على الإنتاج
            <input value={form.productionImpact} onChange={(e) => setForm({ ...form, productionImpact: e.target.value })}
              placeholder="مثال: توقف خط الإنتاج بالكامل" className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">صورة / مرفق (مسار)
            <input value={form.mediaPath} onChange={(e) => setForm({ ...form, mediaPath: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <div className="col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setModal(false)} className="rounded border border-line px-3 py-1.5 font-bold">إلغاء</button>
            <button type="submit" className="rounded bg-danger px-4 py-1.5 font-bold text-white">تسجيل البلاغ</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!closeTarget} onClose={() => setCloseTarget(null)} title="إغلاق بلاغ العطل">
        <div className="space-y-3">
          <p className="text-xs text-muted">يمكن إضافة ملخص للحل المنفذ قبل إغلاق البلاغ.</p>
          <textarea value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)}
            className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" rows={3}
            placeholder="ملاحظات الإغلاق (اختياري)" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCloseTarget(null)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="button" onClick={closeBreakdown} className="rounded bg-success px-4 py-1.5 text-xs font-bold text-white">تأكيد الإغلاق</button>
          </div>
        </div>
      </Modal>

      {/* Assign modal */}
      <Modal open={!!assignTarget} onClose={() => setAssignTarget(null)} title="إسناد البلاغ لفني">
        <div className="space-y-3 text-xs">
          <p className="text-muted">البلاغ: <span className="font-mono font-bold text-primary">{assignTarget?.reportNumber}</span> — {assignTarget?.description.slice(0, 60)}</p>
          <select value={assignUser} onChange={(e) => setAssignUser(e.target.value)}
            className="w-full rounded border border-line bg-surface-muted px-2 py-1.5">
            <option value="">— اختر الفني —</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssignTarget(null)} className="rounded border border-line px-3 py-1.5 font-bold">إلغاء</button>
            <button type="button" onClick={doAssign} className="rounded bg-primary px-4 py-1.5 font-bold text-white">إسناد</button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default BreakdownsTab;
