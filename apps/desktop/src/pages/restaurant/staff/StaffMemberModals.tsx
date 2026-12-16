import React, { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { PerformanceService, type PerformanceCycle, type PerformanceEvaluation } from '../../../services/domains/hr/PerformanceService';
import { createRoutedContractService, createRoutedEmployeeService, createRoutedPerformanceService } from '../../../services/domains/hr/hrLanOps';
import {
  RESTAURANT_STAFF_AREAS,
  type RestaurantStaffArea,
  type RestaurantStaffMember,
} from '../../../services/domains/restaurant/RestaurantStaffService';
import type { createRoutedRestaurantStaffService } from '../../../services/domains/restaurant/restaurantOpsLanOps';
import type { ContractType, EmployeeContract } from '../../../types/hr/contract';
import type { Employee } from '../../../types/hr/employeesPage';
import { localDateString } from '../../../utils/shared/date';

type StaffService = ReturnType<typeof createRoutedRestaurantStaffService>;
const money = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const CONTRACT_TYPE_LABELS: Record<ContractType, string> = { PERMANENT: 'دائم', FIXED_TERM: 'محدد المدة', PART_TIME: 'دوام جزئي', TEMPORARY: 'مؤقت' };

/** Downscales an image file to a small JPEG data URL (≤ 256px) so it fits the 300 KB photo limit. */
async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('اختر صورة PNG أو JPEG أو WebP.');
  const bitmap = await createImageBitmap(file);
  const side = Math.min(256, Math.max(bitmap.width, bitmap.height));
  const scale = side / Math.max(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

const input = 'mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm';

interface MemberProps {
  member: RestaurantStaffMember | null;
  service: StaffService;
  canManage: boolean;
  canEditEmployees: boolean;
  canViewFinance: boolean;
  onClose: () => void;
  onChanged: () => void;
}

/** ملف الموظف + إجراءات: نقل فرع، إيقاف، تعيين محطة. التعديل عبر خدمات HR نفسها. */
export const StaffMemberModal: React.FC<MemberProps> = ({ member, service, canManage, canEditEmployees, canViewFinance, onClose, onChanged }) => {
  const toast = useToast();
  const employeeService = useMemo(() => createRoutedEmployeeService(), []);
  const contractService = useMemo(() => createRoutedContractService(), []);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [contract, setContract] = useState<EmployeeContract | null>(null);
  const [evaluation, setEvaluation] = useState<PerformanceEvaluation | null>(null);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [targetBranch, setTargetBranch] = useState('');
  const [area, setArea] = useState<RestaurantStaffArea>('KITCHEN');
  const [busy, setBusy] = useState(false);
  const performanceService = useMemo(() => createRoutedPerformanceService(), []);
  const [cycles, setCycles] = useState<PerformanceCycle[]>([]);
  const [contractForm, setContractForm] = useState<{ contractType: ContractType; startDate: string; endDate: string; salary: number; jobTitle: string } | null>(null);
  const [evalForm, setEvalForm] = useState<{ cycleId: string; score: number; notes: string } | null>(null);

  useEffect(() => {
    if (!member) return;
    setEmployee(null); setContract(null); setEvaluation(null); setTargetBranch('');
    try { setEmployee(EmployeeService.getById(member.id)); } catch { /* no HR view permission */ }
    try {
      const list = contractService.getContracts({ employeeId: member.id });
      setContract(list.find((c) => c.status === 'ACTIVE') ?? list[0] ?? null);
    } catch { /* no contract permission */ }
    try { setEvaluation(PerformanceService.getEvaluations(member.id)[0] ?? null); } catch { /* no performance permission */ }
    try { setBranches(service.getTransferBranches()); } catch { setBranches([]); }
    try { setCycles(PerformanceService.getCycles()); } catch { setCycles([]); }
    setContractForm(null); setEvalForm(null);
  }, [member, contractService, service]);

  if (!member) return null;

  const run = async (ok: string, fail: string, action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); toast.success(ok); onChanged(); onClose(); }
    catch (e) { toast.error(fail, e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 border-b border-line py-1.5"><span className="text-ink-secondary">{label}</span><b>{value || '—'}</b></div>
  );

  return (
    <Modal open onClose={onClose} title={`ملف الموظف — ${member.name}`} size="lg">
      <div className="space-y-4 text-sm">
        <div className="flex items-center gap-3">
          {member.photoUrl
            ? <img src={member.photoUrl} alt={member.name} className="h-16 w-16 rounded-full object-cover" />
            : <div className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-muted text-xl font-bold">{member.name.slice(0, 1)}</div>}
          <div><div className="text-base font-bold">{member.name}</div><div className="text-ink-secondary">{member.code} — {member.jobTitle}</div>
            {canEditEmployees && (
              <div className="mt-1 flex gap-2 text-xs">
                <label className="cursor-pointer text-primary underline">
                  {member.photoUrl ? 'تغيير الصورة' : 'رفع صورة'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => {
                    const file = e.currentTarget.files?.[0]; e.currentTarget.value = '';
                    if (file) void run('تم حفظ الصورة', 'تعذر حفظ الصورة', async () => service.setEmployeePhoto(member.id, await fileToAvatarDataUrl(file)));
                  }} />
                </label>
                {member.photoUrl && <button type="button" className="text-danger underline" onClick={() => void run('تم حذف الصورة', 'تعذر الحذف', async () => service.setEmployeePhoto(member.id, null))}>حذف</button>}
              </div>
            )}
          </div>
        </div>
        <div className="grid gap-x-6 md:grid-cols-2">
          {row('الهاتف', member.phone)}
          {row('الفرع', member.branchName)}
          {row('تاريخ التعيين', member.hiredAt?.slice(0, 10))}
          {row('الحالة', member.employmentStatus)}
          {canViewFinance && row('الراتب الأساسي', employee ? money.format(employee.baseSalary) : '')}
          {row('العقد', contract ? `${contract.contractNumber} (${contract.status}) ${contract.startDate} → ${contract.endDate ?? 'مفتوح'}` : 'لا يوجد عقد')}
          {row('آخر تقييم أداء', evaluation ? `${evaluation.rating} (${evaluation.score})` : 'لا يوجد تقييم')}
        </div>

        {canEditEmployees && employee && (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border p-3">
              <div className="mb-2 flex items-center justify-between font-bold">العقد
                {!contractForm && <Button size="sm" variant="secondary" onClick={() => setContractForm({ contractType: 'PERMANENT', startDate: localDateString(), endDate: '', salary: employee.baseSalary, jobTitle: member.jobTitle })}>{contract ? 'عقد جديد' : 'إنشاء عقد'}</Button>}
              </div>
              {contractForm ? (
                <div className="space-y-2 text-xs">
                  <select className={input} value={contractForm.contractType} onChange={(e) => setContractForm({ ...contractForm, contractType: e.target.value as ContractType })}>
                    {(Object.keys(CONTRACT_TYPE_LABELS) as ContractType[]).map((t) => <option key={t} value={t}>{CONTRACT_TYPE_LABELS[t]}</option>)}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <label>البداية<input type="date" className={input} value={contractForm.startDate} onChange={(e) => setContractForm({ ...contractForm, startDate: e.target.value })} /></label>
                    <label>النهاية<input type="date" className={input} value={contractForm.endDate} onChange={(e) => setContractForm({ ...contractForm, endDate: e.target.value })} /></label>
                  </div>
                  <label>الراتب<input type="number" min={0} className={input} value={contractForm.salary} onChange={(e) => setContractForm({ ...contractForm, salary: Number(e.target.value) })} /></label>
                  <div className="flex gap-2">
                    <Button size="sm" variant="primary" loading={busy} onClick={() => void run('تم إنشاء العقد كمسودة — اعتماده وتفعيله من الموارد البشرية', 'تعذر إنشاء العقد', () => contractService.createContract({
                      employeeId: member.id, contractType: contractForm.contractType, startDate: contractForm.startDate,
                      endDate: contractForm.endDate || null, jobTitle: contractForm.jobTitle, salary: contractForm.salary }))}>حفظ</Button>
                    <Button size="sm" variant="secondary" onClick={() => setContractForm(null)}>إلغاء</Button>
                  </div>
                </div>
              ) : <p className="text-xs text-ink-secondary">{contract ? `${contract.contractNumber} — ${contract.status}` : 'لا يوجد عقد.'}</p>}
            </div>
            <div className="rounded-lg border p-3">
              <div className="mb-2 flex items-center justify-between font-bold">تقييم الأداء
                {!evalForm && <Button size="sm" variant="secondary" disabled={!cycles.length} onClick={() => setEvalForm({ cycleId: cycles[0]?.id ?? '', score: 80, notes: '' })}>تقييم جديد</Button>}
              </div>
              {evalForm ? (
                <div className="space-y-2 text-xs">
                  <select className={input} value={evalForm.cycleId} onChange={(e) => setEvalForm({ ...evalForm, cycleId: e.target.value })}>
                    {cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <label>الدرجة (0–100)<input type="number" min={0} max={100} className={input} value={evalForm.score} onChange={(e) => setEvalForm({ ...evalForm, score: Math.min(100, Math.max(0, Number(e.target.value))) })} /></label>
                  <label>ملاحظات<input className={input} value={evalForm.notes} onChange={(e) => setEvalForm({ ...evalForm, notes: e.target.value })} /></label>
                  <div className="flex gap-2">
                    <Button size="sm" variant="primary" loading={busy} onClick={() => void run('تم تسجيل التقييم', 'تعذر تسجيل التقييم', async () => {
                      const ev = await performanceService.createEvaluation({ employeeId: member.id, cycleId: evalForm.cycleId, notes: evalForm.notes });
                      await performanceService.addEvaluationItem({ evaluationId: ev.id, score: evalForm.score, weight: 1, comments: evalForm.notes });
                      await performanceService.submitEvaluation(ev.id);
                    })}>حفظ وإرسال</Button>
                    <Button size="sm" variant="secondary" onClick={() => setEvalForm(null)}>إلغاء</Button>
                  </div>
                </div>
              ) : <p className="text-xs text-ink-secondary">{cycles.length ? (evaluation ? `آخر تقييم: ${evaluation.rating} (${evaluation.score})` : 'لا يوجد تقييم.') : 'لا توجد دورة تقييم مفتوحة — أنشئها من الموارد البشرية.'}</p>}
            </div>
          </div>
        )}

        {canManage && member.scheduleEntryId && !member.isRest && (
          <div className="rounded-lg border p-3">
            <div className="mb-2 font-bold">تعيين محطة لليوم</div>
            <div className="flex gap-2">
              <select className={input} value={area} onChange={(e) => setArea(e.target.value as RestaurantStaffArea)}>
                {RESTAURANT_STAFF_AREAS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
              <Button variant="primary" loading={busy} onClick={() => void run('تم تعيين المحطة', 'تعذر تعيين المحطة', () => service.assignStation(member.scheduleEntryId!, area))}>تعيين</Button>
            </div>
          </div>
        )}
        {canManage && (!member.scheduleEntryId || member.isRest) && <p className="text-xs text-ink-secondary">تعيين المحطة يتطلب بند جدول منشور للموظف في هذا اليوم وليس يوم راحة.</p>}

        {canEditEmployees && employee && (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border p-3">
              <div className="mb-2 font-bold">نقل إلى فرع آخر</div>
              <select className={input} value={targetBranch} onChange={(e) => setTargetBranch(e.target.value)}>
                <option value="">اختر الفرع</option>
                {branches.filter((b) => b.id !== employee.branchId).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <Button className="mt-2" variant="secondary" disabled={!targetBranch} loading={busy}
                onClick={() => void run('تم نقل الموظف', 'تعذر النقل', () => employeeService.update(member.id, { branchId: targetBranch }))}>نقل</Button>
            </div>
            <div className="rounded-lg border p-3">
              <div className="mb-2 font-bold">إيقاف الموظف</div>
              <p className="mb-2 text-xs text-ink-secondary">يُخفى من جدول الطاقم ويُعاد تفعيله من ملف الموظف في الموارد البشرية. الاستقالة وإنهاء الخدمة من دورة العقد.</p>
              <Button variant="secondary" loading={busy} disabled={employee.status === 'SUSPENDED'}
                onClick={() => void run('تم إيقاف الموظف', 'تعذر الإيقاف', () => employeeService.update(member.id, { status: 'SUSPENDED' }))}>إيقاف</Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

interface AddProps { open: boolean; onClose: () => void; onCreated: () => void }

export const AddEmployeeModal: React.FC<AddProps> = ({ open, onClose, onCreated }) => {
  const toast = useToast();
  const employeeService = useMemo(() => createRoutedEmployeeService(), []);
  const [f, setF] = useState({ name: '', phone: '', role: '', baseSalary: 0, joinedDate: localDateString(), email: '' });
  const [busy, setBusy] = useState(false);
  if (!open) return null;
  const submit = async () => {
    setBusy(true);
    try {
      await employeeService.create({
        name: f.name.trim(), phone: f.phone.trim(), role: f.role.trim(), email: f.email.trim(), location: '',
        baseSalary: Number(f.baseSalary) || 0, salaryType: 'MONTHLY', status: 'ACTIVE', joinedDate: f.joinedDate,
      } as Parameters<typeof employeeService.create>[0]);
      toast.success('تمت إضافة الموظف');
      setF({ name: '', phone: '', role: '', baseSalary: 0, joinedDate: localDateString(), email: '' });
      onCreated(); onClose();
    } catch (e) { toast.error('تعذر إضافة الموظف', e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title="إضافة موظف" size="md"
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button>
        <Button variant="primary" loading={busy} disabled={!f.name.trim() || !f.phone.trim() || !f.role.trim()} onClick={() => void submit()}>حفظ</Button></>}>
      <div className="grid gap-3 text-sm md:grid-cols-2">
        <label>الاسم *<input className={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label>الهاتف *<input className={input} dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label>الوظيفة *<input className={input} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} placeholder="شيف / ويتر / كاشير" /></label>
        <label>البريد<input className={input} dir="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label>الراتب الأساسي<input type="number" min={0} className={input} value={f.baseSalary} onChange={(e) => setF({ ...f, baseSalary: Number(e.target.value) })} /></label>
        <label>تاريخ التعيين<input type="date" className={input} value={f.joinedDate} onChange={(e) => setF({ ...f, joinedDate: e.target.value })} /></label>
      </div>
      <p className="mt-3 text-xs text-ink-secondary">يُسجَّل في الفرع الحالي. بقية بيانات الملف (العقد، الصورة، الأقسام) تُستكمل من الموارد البشرية.</p>
    </Modal>
  );
};
