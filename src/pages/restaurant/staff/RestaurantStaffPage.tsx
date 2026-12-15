import { createRoutedRestaurantStaffService } from '../../../services/domains/restaurant/restaurantOpsLanOps';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, ClipboardCheck, Users, UserRoundCog } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Card, StatCard } from '../../../components/ui/Card';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { ModuleRegistryService } from '../../../services/domains/config/ModuleRegistryService';
import { RESTAURANT_STAFF_AREA_PREFIX } from '../../../config/restaurantStaffingAreas';
import {
  RESTAURANT_STAFF_AREAS,
  type RestaurantStaffArea,
  type RestaurantAttendanceSummary,
  type RestaurantOvertimeRow,
  type RestaurantSwappableShift,
  type RestaurantStaffFinance,
  type RestaurantSuspendedStaff,
  type RestaurantSwapRow,
  type RestaurantStaffMember,
  type RestaurantStaffingCoverage,
  type RestaurantStaffingRequirement,
} from '../../../services/domains/restaurant/RestaurantStaffService';
import { LeaveService } from '../../../services/domains/hr/LeaveService';
import { AttendanceService } from '../../../services/domains/hr/AttendanceService';
import type { AttendanceCorrection } from '../../../services/domains/hr/AttendanceService/types';
import type { EmployeeLeaveRequest, LeaveType } from '../../../types/hr/leave';
import { createRoutedEmployeeService, createRoutedLeaveService, createRoutedAttendanceService } from '../../../services/domains/hr/hrLanOps';
import { createRoutedOperationsShiftService } from '../../../services/domains/operations/operationsLanOps';
import { Modal } from '../../../components/ui/Modal';
import { AddEmployeeModal, StaffMemberModal } from './StaffMemberModals';
import { StaffPayrollPanel } from './StaffPayrollPanel';
import { StaffShiftsTab } from './StaffShiftsTab';
import { StaffPlanningTab } from './StaffPlanningTab';
import { localDateString } from '../../../utils/shared/date';

type StaffTab = 'roster' | 'requirements' | 'planning' | 'finance' | 'absence' | 'shifts';

interface LeaveForm { editId?: string; employeeId: string; leaveType: string; startDate: string; endDate: string; reason: string }
interface SwapForm { requesterEmployeeId: string; requesterShiftId: string; targetEmployeeId: string; targetShiftId: string }

interface AttendanceForm {
  employeeId: string;
  name: string;
  status: 'ABSENT' | 'LATE' | 'PRESENT' | 'LEAVE';
  lateMinutes: number;
  overtimeMinutes: number;
  notes: string;
}

const LEAVE_TYPES: Record<string, string> = { ANNUAL: 'سنوية', SICK: 'مرضية', UNPAID: 'بدون أجر', OTHER: 'أخرى' };
const REQUEST_STATUS: Record<string, string> = { DRAFT: 'مسودة', RETURNED_FOR_EDIT: 'أُعيدت للتعديل', DOCUMENT_REQUESTED: 'مطلوب مستند', PENDING: 'قيد الانتظار', APPROVED: 'معتمدة', REJECTED: 'مرفوضة', CANCELLED: 'ملغاة' };

const money = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const PAYROLL_STATUS: Record<string, string> = { DRAFT: 'مسودة', APPROVED: 'معتمد', PAID: 'مصروف', CLOSED: 'مغلق' };

interface RequirementForm {
  id?: string;
  area: RestaurantStaffArea;
  shiftId: string;
  jobRole: string;
  requiredCount: number;
}

const ATTENDANCE_LABELS: Record<string, string> = {
  PRESENT: 'حاضر',
  LATE: 'متأخر',
  ABSENT: 'غائب',
  LEAVE: 'إجازة',
  MISSION: 'مأمورية',
  EARLY_LEAVE: 'انصراف مبكر',
  CHECK_IN_ONLY: 'حضور بدون انصراف',
  CHECK_OUT_ONLY: 'انصراف بدون حضور',
  NEEDS_REVIEW: 'يحتاج مراجعة',
};

function attendanceTone(status: string | null): string {
  if (status === 'PRESENT') return 'text-success';
  if (status === 'LATE' || status === 'EARLY_LEAVE' || status === 'CHECK_IN_ONLY') return 'text-warning';
  if (status === 'ABSENT' || status === 'NEEDS_REVIEW' || status === 'CHECK_OUT_ONLY') return 'text-danger';
  return 'text-ink-secondary';
}

function formatTime(value: string | null): string {
  return value ? value.slice(11, 16) : '—';
}

function scheduleAreaLabel(workCenterId: string | null): string {
  const areaId = workCenterId?.startsWith(RESTAURANT_STAFF_AREA_PREFIX)
    ? workCenterId.slice(RESTAURANT_STAFF_AREA_PREFIX.length)
    : '';
  return RESTAURANT_STAFF_AREAS.find((area) => area.id === areaId)?.label ?? '—';
}

export const RestaurantStaffPage: React.FC = () => {
  const service = useMemo(() => createRoutedRestaurantStaffService(), []);
  const navigate = useNavigate();
  const toast = useToast();
  const actor = AuthService.getCurrentUser();
  const canManage = Boolean(actor && PermissionService.can(actor, 'restaurant.staff.manage'));
  const canManageAttendance = Boolean(actor && PermissionService.can(actor, 'employees.attendance.manage'));
  const canViewAttendance = Boolean(actor && (
    PermissionService.can(actor, 'employees.attendance.view')
    || PermissionService.can(actor, 'employees.attendance.manage')
  ));
  const canManageEmployees = Boolean(actor && (
    PermissionService.can(actor, 'employees.view')
    || PermissionService.can(actor, 'ui.employees.employees.view')
  ));
  const canViewFinance = Boolean(actor && (
    PermissionService.can(actor, 'employees.payroll.view')
    || PermissionService.can(actor, 'employees.payroll.manage')
  ));
  const hrEnabled = ModuleRegistryService.isModuleEnabled('hr');

  const [date, setDate] = useState(localDateString());
  const [tab, setTab] = useState<StaffTab>('roster');
  const [employees, setEmployees] = useState<RestaurantStaffMember[]>([]);
  const [requirements, setRequirements] = useState<RestaurantStaffingRequirement[]>([]);
  const [coverage, setCoverage] = useState<RestaurantStaffingCoverage[]>([]);
  const [shifts, setShifts] = useState<Array<{ id: string; name: string; startTime: string; endTime: string }>>([]);
  const [form, setForm] = useState<RequirementForm>({
    area: 'KITCHEN',
    shiftId: '',
    jobRole: '',
    requiredCount: 1,
  });
  const [finance, setFinance] = useState<RestaurantStaffFinance[]>([]);
  const leaveService = useMemo(() => createRoutedLeaveService(), []);
  const attendanceService = useMemo(() => createRoutedAttendanceService(), []);
  const swapService = useMemo(() => createRoutedOperationsShiftService(), []);
  const [attForm, setAttForm] = useState<AttendanceForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [suspended, setSuspended] = useState<RestaurantSuspendedStaff[]>([]);
  const employeeService = useMemo(() => createRoutedEmployeeService(), []);
  const [selected, setSelected] = useState<RestaurantStaffMember | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [overtime, setOvertime] = useState<RestaurantOvertimeRow[]>([]);
  const [swappable, setSwappable] = useState<RestaurantSwappableShift[]>([]);
  const [leaveForm, setLeaveForm] = useState<LeaveForm | null>(null);
  const [swapForm, setSwapForm] = useState<SwapForm | null>(null);
  const [rejectLeave, setRejectLeave] = useState<{ id: string; note: string } | null>(null);
  const [summary, setSummary] = useState<RestaurantAttendanceSummary[]>([]);
  const [leaves, setLeaves] = useState<EmployeeLeaveRequest[]>([]);
  const [corrections, setCorrections] = useState<AttendanceCorrection[]>([]);
  const [returnLeave, setReturnLeave] = useState<{ id: string; note: string } | null>(null);
  const [otCheckout, setOtCheckout] = useState<{ row: RestaurantOvertimeRow; time: string } | null>(null);
  const [swaps, setSwaps] = useState<RestaurantSwapRow[]>([]);
  const [complianceAlerts, setComplianceAlerts] = useState<Array<{ employeeId: string; name: string; jobTitle: string; kind: string; name2: string; expiry: string; expired: boolean }>>([]);
  const [laborRatio, setLaborRatio] = useState<{ laborCost: number; revenue: number; ratioPct: number | null; basis: string } | null>(null);
  const [profile360, setProfile360] = useState<import('../../../services/domains/restaurant/RestaurantStaffService').RestaurantEmployee360 | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    try {
      const currentEmployees = service.getWorkforceSnapshot(date);
      const currentRequirements = service.getStaffingRequirements();
      setEmployees(currentEmployees);
      setRequirements(currentRequirements);
      setCoverage(service.getStaffingCoverage(date));
      setFinance(canViewFinance ? service.getFinancialSnapshot(date.slice(0, 7)) : []);
      try { setSuspended(service.getSuspendedStaff()); } catch { setSuspended([]); }
      const monthStart = `${date.slice(0, 7)}-01`;
      setSummary(service.getAttendanceSummary(monthStart, date));
      try { setLeaves(new LeaveService().getRequests({ from: monthStart, to: date })); } catch { setLeaves([]); }
      try { setCorrections(AttendanceService.getCorrectionRequests()); } catch { setCorrections([]); }
      try { setSwaps(service.getShiftSwapRequests()); } catch { setSwaps([]); }
      try { setOvertime(service.getOvertimeRecords(monthStart, date)); } catch { setOvertime([]); }
      try { setSwappable(service.getSwappableShifts(date)); } catch { setSwappable([]); }
      try { setComplianceAlerts(service.getComplianceAlerts()); } catch { setComplianceAlerts([]); }
      try { setLaborRatio(canViewFinance ? service.getLaborCostRatio(date.slice(0, 7)) : null); } catch { setLaborRatio(null); }
      const currentShifts = service.getShiftTemplates();
      setShifts(currentShifts);
      setForm((current) => ({
        ...current,
        shiftId: current.shiftId || currentShifts[0]?.id || '',
      }));
    } catch (error) {
      toast.error('تعذر تحميل بيانات طاقم المطعم', error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [date, service, toast, canViewFinance]);

  useEffect(() => { load(); }, [load]);

  const presentCount = employees.filter((employee) => Boolean(employee.checkInAt)).length;
  const scheduledCount = employees.filter((employee) => employee.scheduleShiftId && !employee.isRest).length;
  const missingAttendanceCount = employees.filter((employee) => !employee.attendanceStatus).length;

  const runAction = async (successMessage: string, failureMessage: string, action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      toast.success(successMessage);
      load();
    } catch (error) {
      toast.error(failureMessage, error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const decideLeave = (id: string, decision: 'APPROVED' | 'REJECTED', note = '') =>
    runAction(decision === 'APPROVED' ? 'تم اعتماد الإجازة' : 'تم رفض الإجازة', 'تعذر تنفيذ القرار', () => leaveService.decide(id, decision, note));

  const decideSwap = (id: string, approve: boolean) =>
    runAction(approve ? 'تم اعتماد التبديل' : 'تم رفض التبديل', 'تعذر تنفيذ القرار', () => swapService.decideShiftSwap(id, approve, ''));

  const submitLeave = async () => {
    if (!leaveForm) return;
    await runAction('تم تقديم طلب الإجازة', 'تعذر تقديم الطلب', async () => {
      await leaveService.requestLeave({
        employeeId: leaveForm.employeeId,
        leaveType: leaveForm.leaveType as 'ANNUAL',
        startDate: leaveForm.startDate,
        endDate: leaveForm.endDate,
        reason: leaveForm.reason.trim() || null,
      });
      setLeaveForm(null);
    });
  };

  const submitSwap = async () => {
    if (!swapForm) return;
    await runAction('تم تقديم طلب التبديل', 'تعذر تقديم الطلب', async () => {
      await swapService.requestShiftSwap({ ...swapForm });
      setSwapForm(null);
    });
  };

  const decideCorrection = (id: string, approve: boolean) =>
    runAction(approve ? 'تم اعتماد التصحيح' : 'تم رفض التصحيح', 'تعذر تنفيذ القرار', () => attendanceService.decideCorrection(id, approve, ''));

  const recordCheckout = async () => {
    if (!otCheckout) return;
    const { row, time } = otCheckout;
    await runAction('أُرسل طلب تصحيح بوقت الانصراف — اعتمده ثم اعتمد الإضافي', 'تعذر تسجيل الانصراف', async () => {
      await attendanceService.saveManualRecord({
        employeeId: row.employeeId, date: row.date, status: row.status as AttendanceForm['status'],
        lateMinutes: row.lateMinutes, overtimeMinutes: row.overtimeMinutes,
        checkInAt: row.checkInAt, checkOutAt: `${row.date}T${time}:00`, notes: 'انصراف مسجل من صفحة طاقم المطعم',
      });
      setOtCheckout(null);
    });
  };

  const submitLeaveEdit = async () => {
    if (!leaveForm?.editId) return submitLeave();
    await runAction('أُعيد تقديم طلب الإجازة', 'تعذرت إعادة التقديم', async () => {
      await leaveService.resubmitRequest(leaveForm.editId!, {
        employeeId: leaveForm.employeeId, leaveType: leaveForm.leaveType as LeaveType, startDate: leaveForm.startDate,
        endDate: leaveForm.endDate, reason: leaveForm.reason.trim() || null,
      });
      setLeaveForm(null);
    });
  };

  const approveOvertime = (attendanceId: string) =>
    runAction('تم اعتماد العمل الإضافي', 'تعذر اعتماد العمل الإضافي', () => attendanceService.approveOvertime(attendanceId));

  const saveAttendance = async () => {
    if (!attForm) return;
    await runAction('تم إرسال التسجيل', 'تعذر تسجيل الحضور', async () => {
      const result = await attendanceService.saveManualRecord({
        employeeId: attForm.employeeId,
        date,
        status: attForm.status,
        lateMinutes: attForm.status === 'LATE' ? Math.max(0, Math.round(attForm.lateMinutes)) : 0,
        overtimeMinutes: Math.max(0, Math.round(attForm.overtimeMinutes)),
        notes: attForm.notes.trim() || undefined,
      });
      setAttForm(null);
      toast.info(result?.pendingApproval
        ? 'السجل موجود أو بتاريخ سابق، فأُنشئ طلب تصحيح — اعتمده من «طلبات تصحيح الحضور» أسفل.'
        : 'تم تسجيل الحضور.');
    });
  };

  const saveRequirement = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManage) return;
    setSaving(true);
    try {
      await service.saveStaffingRequirement(form);
      toast.success('تم حفظ احتياج العمالة');
      setForm({ area: 'KITCHEN', shiftId: shifts[0]?.id ?? '', jobRole: '', requiredCount: 1 });
      load();
    } catch (error) {
      toast.error('تعذر حفظ احتياج العمالة', error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const editRequirement = (requirement: RestaurantStaffingRequirement) => {
    setForm({
      id: requirement.id,
      area: requirement.area,
      shiftId: requirement.shiftId,
      jobRole: requirement.jobRole,
      requiredCount: requirement.requiredCount,
    });
  };

  const shiftOptions = shifts.map((shift) => ({
    ...shift,
    label: `${shift.name} (${shift.startTime}–${shift.endTime})`,
  }));

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader
        title="طاقم المطعم"
        description="عرض موظفي الفرع وربط الحضور الفعلي بجدول الورديات واحتياجات العمالة."
        actions={(
          <div className="flex flex-wrap gap-2">
            {canManageEmployees && hrEnabled && <Button variant="primary" onClick={() => setAddOpen(true)}>إضافة موظف</Button>}
            {canManageEmployees && hrEnabled && (
              <Button variant="secondary" leadingIcon={<UserRoundCog size={16} />} onClick={() => navigate('/employees')}>
                ملفات الموظفين
              </Button>
            )}
            {canViewAttendance && hrEnabled && (
              <Button variant="secondary" leadingIcon={<ClipboardCheck size={16} />} onClick={() => navigate('/operations/attendance')}>
                إدارة الحضور
              </Button>
            )}
            {canManageAttendance && hrEnabled && (
              <Button variant="secondary" leadingIcon={<CalendarDays size={16} />} onClick={() => navigate('/hr/shifts')}>
                تخطيط الورديات
              </Button>
            )}
          </div>
        )}
      />

      {!hrEnabled && (
        <Card className="border border-warning-border bg-warning-soft p-4 text-sm text-warning">
          سجلات الموظفين والحضور متاحة للعرض، لكن أدوات تعديل الموظفين والورديات والحضور تتطلب تفعيل موديول الموارد البشرية.
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="موظفو الفرع" value={employees.length} icon={<Users size={18} />} />
        <StatCard label="سجلوا الحضور" value={presentCount} tone={presentCount ? 'success' : 'default'} />
        <StatCard label="مجدولون اليوم" value={scheduledCount} />
        <StatCard label="بدون سجل حضور" value={missingAttendanceCount} tone={missingAttendanceCount ? 'warning' : 'default'} />
        <StatCard label="تنبيهات شهادات/عقود" value={complianceAlerts.length} tone={complianceAlerts.length ? 'danger' : 'success'} hint="منتهية أو تنتهي خلال 30 يومًا" />
        {laborRatio && <StatCard label="تكلفة العمالة من المبيعات" value={laborRatio.ratioPct == null ? '—' : `${laborRatio.ratioPct}%`} hint={`${laborRatio.basis}: ${laborRatio.laborCost} / مبيعات ${laborRatio.revenue}`} tone={laborRatio.ratioPct != null && laborRatio.ratioPct > 35 ? 'warning' : 'default'} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button variant={tab === 'roster' ? 'primary' : 'secondary'} onClick={() => setTab('roster')}>الموظفون والحضور</Button>
          <Button variant={tab === 'requirements' ? 'primary' : 'secondary'} onClick={() => setTab('requirements')}>احتياج العمالة</Button>
          <Button variant={tab === 'shifts' ? 'primary' : 'secondary'} onClick={() => setTab('shifts')}>الورديات والجدول</Button>
          <Button variant={tab === 'absence' ? 'primary' : 'secondary'} onClick={() => setTab('absence')}>الغياب والإجازات والتبديل</Button>
          {canViewFinance && <Button variant={tab === 'finance' ? 'primary' : 'secondary'} onClick={() => setTab('finance')}>الحساب المالي</Button>}
          <Button variant={tab === 'planning' ? 'primary' : 'secondary'} onClick={() => setTab('planning')}>التخطيط الذكي</Button>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink-secondary">
          التاريخ
          <input
            type="date"
            className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
      </div>

      {tab === 'planning' ? (
        <StaffPlanningTab canManage={canManage} onApplied={load} />
      ) : tab === 'shifts' ? (
        <StaffShiftsTab service={service} employees={employees} shifts={shifts} date={date} canManage={canManageAttendance} onChanged={load} />
      ) : tab === 'absence' ? (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="p-3 text-xs text-ink-secondary">من بداية الشهر حتى {date}. الإجراءات تُنفَّذ عبر نفس خدمات الموارد البشرية وبصلاحياتها.</div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-right text-sm">
                <thead className="bg-surface-muted text-ink-secondary"><tr>
                  <th className="px-4 py-3">الموظف</th><th className="px-4 py-3">حضور</th><th className="px-4 py-3">غياب</th>
                  <th className="px-4 py-3">أيام تأخير</th><th className="px-4 py-3">دقائق تأخير</th>
                  <th className="px-4 py-3">عمل إضافي (دقيقة)</th><th className="px-4 py-3">إجازة</th>
                  {canManageAttendance && <th className="px-4 py-3">إجراء ({date})</th>}
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {summary.map((row) => (
                    <tr key={row.employeeId} className="hover:bg-surface-muted">
                      <td className="px-4 py-3 font-medium text-ink">{row.name}<div className="text-xs font-normal text-ink-secondary">{row.jobTitle}</div></td>
                      <td className="px-4 py-3">{row.presentDays}</td>
                      <td className={`px-4 py-3 ${row.absentDays ? 'font-bold text-danger' : ''}`}>{row.absentDays}</td>
                      <td className="px-4 py-3">{row.lateDays}</td>
                      <td className={`px-4 py-3 ${row.lateMinutes ? 'text-warning' : ''}`}>{row.lateMinutes}</td>
                      <td className="px-4 py-3">{row.overtimeMinutes}</td>
                      <td className="px-4 py-3">{row.leaveDays}</td>
                      {canManageAttendance && (
                        <td className="px-4 py-3">
                          <div className="flex gap-1">
                            <Button size="sm" variant="secondary" onClick={() => setAttForm({ employeeId: row.employeeId, name: row.name, status: 'ABSENT', lateMinutes: 0, overtimeMinutes: 0, notes: '' })}>غياب</Button>
                            <Button size="sm" variant="secondary" onClick={() => setAttForm({ employeeId: row.employeeId, name: row.name, status: 'LATE', lateMinutes: 15, overtimeMinutes: 0, notes: '' })}>تأخير</Button>
                            <Button size="sm" variant="secondary" onClick={() => setAttForm({ employeeId: row.employeeId, name: row.name, status: 'PRESENT', lateMinutes: 0, overtimeMinutes: 60, notes: '' })}>إضافي</Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                  {!loading && summary.length === 0 && <tr><td colSpan={8} className="px-4 py-10 text-center text-ink-secondary">لا توجد بيانات.</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between p-3"><span className="text-sm font-bold">الإجازات</span>
              <Button size="sm" variant="primary" onClick={() => setLeaveForm({ employeeId: summary[0]?.employeeId ?? '', leaveType: 'ANNUAL', startDate: date, endDate: date, reason: '' })}>طلب إجازة جديد</Button></div>
            <table className="w-full text-right text-sm">
              <thead className="bg-surface-muted text-ink-secondary"><tr>
                <th className="px-4 py-2">الموظف</th><th className="px-4 py-2">النوع</th><th className="px-4 py-2">من</th><th className="px-4 py-2">إلى</th><th className="px-4 py-2">الأيام</th><th className="px-4 py-2">الحالة</th><th className="px-4 py-2" />
              </tr></thead>
              <tbody className="divide-y divide-line">
                {leaves.map((l) => (
                  <tr key={l.id}><td className="px-4 py-2">{l.employeeName}</td><td className="px-4 py-2">{l.leaveTypeName ?? LEAVE_TYPES[l.leaveType] ?? l.leaveType}</td>
                    <td className="px-4 py-2">{l.startDate}</td><td className="px-4 py-2">{l.endDate}</td><td className="px-4 py-2">{l.days}</td>
                    <td className="px-4 py-2">{REQUEST_STATUS[l.status] ?? l.status}</td>
                    <td className="px-4 py-2"><div className="flex flex-wrap gap-1">
                      {l.status === 'PENDING' && (<>
                        <Button size="sm" variant="primary" disabled={busy} onClick={() => void decideLeave(l.id, 'APPROVED')}>اعتماد</Button>
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => setRejectLeave({ id: l.id, note: '' })}>رفض</Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReturnLeave({ id: l.id, note: '' })}>إرجاع للتعديل</Button>
                      </>)}
                      {['DRAFT', 'RETURNED_FOR_EDIT', 'DOCUMENT_REQUESTED'].includes(l.status) && (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => setLeaveForm({ editId: l.id, employeeId: l.employeeId, leaveType: l.leaveType, startDate: l.startDate, endDate: l.endDate, reason: l.reason ?? '' })}>تعديل وإعادة تقديم</Button>
                      )}
                    </div></td></tr>
                ))}
                {leaves.length === 0 && <tr><td colSpan={7} className="px-4 py-6 text-center text-ink-secondary">لا إجازات في الفترة.</td></tr>}
              </tbody>
            </table>
          </Card>
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between p-3"><span className="text-sm font-bold">طلبات تبديل الورديات</span>
              <div className="flex gap-2">
                <Button size="sm" variant="primary" disabled={!swappable.length} onClick={() => setSwapForm({ requesterEmployeeId: '', requesterShiftId: '', targetEmployeeId: '', targetShiftId: '' })}>طلب تبديل جديد</Button>
                {canManageAttendance && hrEnabled && <Button size="sm" variant="secondary" onClick={() => navigate('/hr/shifts')}>إدارة التبديل</Button>}
              </div>
            </div>
            <table className="w-full text-right text-sm">
              <thead className="bg-surface-muted text-ink-secondary"><tr>
                <th className="px-4 py-2">الطالب</th><th className="px-4 py-2">وردية الطالب</th><th className="px-4 py-2">الطرف الآخر</th><th className="px-4 py-2">وردية الطرف الآخر</th><th className="px-4 py-2">الحالة</th><th className="px-4 py-2" />
              </tr></thead>
              <tbody className="divide-y divide-line">
                {swaps.map((w) => (
                  <tr key={w.id}><td className="px-4 py-2">{w.requesterName}</td><td className="px-4 py-2">{w.requesterShift}</td>
                    <td className="px-4 py-2">{w.targetName}</td><td className="px-4 py-2">{w.targetShift}</td>
                    <td className="px-4 py-2">{REQUEST_STATUS[w.status] ?? w.status}</td>
                    <td className="px-4 py-2">{w.status === 'PENDING' && (
                      <div className="flex gap-1">
                        <Button size="sm" variant="primary" disabled={busy} onClick={() => void decideSwap(w.id, true)}>اعتماد</Button>
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void decideSwap(w.id, false)}>رفض</Button>
                      </div>
                    )}</td></tr>
                ))}
                {swaps.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-ink-secondary">لا طلبات تبديل.</td></tr>}
              </tbody>
            </table>
          </Card>
          {corrections.length > 0 && (
            <Card className="overflow-hidden">
              <div className="p-3 text-sm font-bold">طلبات تصحيح الحضور بانتظار الاعتماد</div>
              <table className="w-full text-right text-sm">
                <thead className="bg-surface-muted text-ink-secondary"><tr>
                  <th className="px-4 py-2">الموظف</th><th className="px-4 py-2">اليوم</th><th className="px-4 py-2">المقترح</th><th className="px-4 py-2">طلبه</th><th className="px-4 py-2" />
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {corrections.map((c) => {
                    let proposed = '';
                    try { const p = JSON.parse(c.proposedJson); proposed = `${p.status}${p.checkOutAt ? ` — انصراف ${String(p.checkOutAt).slice(11, 16)}` : ''}${p.overtimeMinutes ? ` — إضافي ${p.overtimeMinutes}د` : ''}${p.lateMinutes ? ` — تأخير ${p.lateMinutes}د` : ''}`; } catch { /* ignore */ }
                    return (
                      <tr key={c.id}><td className="px-4 py-2">{c.employeeName}</td><td className="px-4 py-2">{c.attendanceDate}</td>
                        <td className="px-4 py-2">{proposed}</td><td className="px-4 py-2">{c.requestedByName}</td>
                        <td className="px-4 py-2"><div className="flex gap-1">
                          <Button size="sm" variant="primary" disabled={busy} onClick={() => void decideCorrection(c.id, true)}>اعتماد</Button>
                          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void decideCorrection(c.id, false)}>رفض</Button>
                        </div></td></tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}
          <Card className="overflow-hidden">
            <div className="p-3 text-sm font-bold">اعتماد العمل الإضافي</div>
            <table className="w-full text-right text-sm">
              <thead className="bg-surface-muted text-ink-secondary"><tr>
                <th className="px-4 py-2">الموظف</th><th className="px-4 py-2">التاريخ</th><th className="px-4 py-2">الدقائق</th><th className="px-4 py-2">الحالة</th><th className="px-4 py-2" />
              </tr></thead>
              <tbody className="divide-y divide-line">
                {overtime.map((o) => (
                  <tr key={o.attendanceId}><td className="px-4 py-2">{o.employeeName}</td><td className="px-4 py-2">{o.date}</td><td className="px-4 py-2">{o.overtimeMinutes}</td>
                    <td className="px-4 py-2">{o.approved ? 'معتمد' : o.hasCheckOut ? 'بانتظار الاعتماد' : 'لم يسجل انصراف'}</td>
                    <td className="px-4 py-2">
                      {!o.approved && o.hasCheckOut && <Button size="sm" variant="primary" disabled={busy} onClick={() => void approveOvertime(o.attendanceId)}>اعتماد</Button>}
                      {!o.approved && !o.hasCheckOut && <Button size="sm" variant="secondary" disabled={busy} onClick={() => setOtCheckout({ row: o, time: '17:00' })}>تسجيل الانصراف</Button>}
                    </td></tr>
                ))}
                {overtime.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-ink-secondary">لا عمل إضافي في الفترة.</td></tr>}
              </tbody>
            </table>
          </Card>
        </div>
      ) : tab === 'finance' ? (
        <div className="space-y-4">
        <StaffPayrollPanel month={date.slice(0, 7)} onChanged={load}
          canManage={Boolean(actor && PermissionService.can(actor, 'employees.payroll.manage'))}
          canApprove={Boolean(actor && PermissionService.can(actor, 'employees.payroll.approve'))} />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs text-ink-secondary">
            <span>شهر {date.slice(0, 7)} — الراتب الأساسي + الإكراميات والعمولات المعلّقة. التفصيل الكامل والاعتماد والصرف في لوحة المسير أعلاه.</span>
            {hrEnabled && <Button size="sm" variant="secondary" onClick={() => navigate('/employees/payroll')}>شاشة الرواتب الكاملة</Button>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-right text-sm">
              <thead className="bg-surface-muted text-ink-secondary">
                <tr>
                  <th className="px-4 py-3">الموظف</th><th className="px-4 py-3">الوظيفة</th>
                  <th className="px-4 py-3">الراتب الأساسي</th><th className="px-4 py-3">إكراميات/عمولات معلّقة</th>
                  <th className="px-4 py-3">المستحق التقديري</th><th className="px-4 py-3">مسير الرواتب</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {finance.map((row) => (
                  <tr key={row.employeeId} className="hover:bg-surface-muted">
                    <td className="px-4 py-3 font-medium text-ink">{row.name}</td>
                    <td className="px-4 py-3">{row.jobTitle || '—'}</td>
                    <td className="px-4 py-3">{money.format(row.baseSalary)}</td>
                    <td className="px-4 py-3">{money.format(row.pendingCommissions)}</td>
                    <td className="px-4 py-3 font-bold">{money.format(row.estimatedDue)}</td>
                    <td className="px-4 py-3">{row.payrollStatus ? `${PAYROLL_STATUS[row.payrollStatus] ?? row.payrollStatus} — صافي ${money.format(row.payrollNet ?? 0)}` : 'لم يُنشأ بعد'}</td>
                  </tr>
                ))}
                {!loading && finance.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-10 text-center text-ink-secondary">لا توجد بيانات مالية للفرع.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
        </div>
      ) : tab === 'roster' ? (
        <div className="space-y-4">
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1200px] text-right text-sm">
              <thead className="bg-surface-muted text-ink-secondary">
                <tr>
                  <th className="px-4 py-3">الموظف</th>
                  <th className="px-4 py-3">المسمى الوظيفي</th>
                  <th className="px-4 py-3">الهاتف</th>
                  <th className="px-4 py-3">الفرع</th>
                  <th className="px-4 py-3">تاريخ التعيين</th>
                  <th className="px-4 py-3">وردية اليوم</th>
                  <th className="px-4 py-3">منطقة العمل</th>
                  <th className="px-4 py-3">الحضور</th>
                  <th className="px-4 py-3">دخول</th>
                  <th className="px-4 py-3">انصراف</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {employees.map((employee) => {
                  const attendanceLabel = employee.attendanceStatus
                    ? ATTENDANCE_LABELS[employee.attendanceStatus] ?? employee.attendanceStatus
                    : 'لم يسجل';
                  const shiftLabel = employee.isRest
                    ? 'راحة'
                    : employee.scheduleShiftName
                      ? `${employee.scheduleShiftName} (${employee.scheduleStartTime}–${employee.scheduleEndTime})`
                      : employee.scheduleEntryId
                        ? 'غير محددة'
                        : 'لا يوجد جدول منشور';
                  return (
                    <tr key={employee.id} className="hover:bg-surface-muted">
                      <td className="px-4 py-3">
                        <div className="font-medium text-ink">{employee.name}</div>
                        <div className="text-xs text-ink-secondary">{employee.code}</div>
                      </td>
                      <td className="px-4 py-3">{employee.jobTitle || '—'}</td>
                      <td className="px-4 py-3" dir="ltr">{employee.phone || '—'}</td>
                      <td className="px-4 py-3">{employee.branchName || '—'}</td>
                      <td className="px-4 py-3">{employee.hiredAt?.slice(0, 10) || '—'}</td>
                      <td className="px-4 py-3">{shiftLabel}</td>
                      <td className="px-4 py-3">{scheduleAreaLabel(employee.scheduleWorkCenterId)}</td>
                      <td className={`px-4 py-3 font-medium ${attendanceTone(employee.attendanceStatus)}`}>{attendanceLabel}</td>
                      <td className="px-4 py-3" dir="ltr">{formatTime(employee.checkInAt)}</td>
                      <td className="px-4 py-3" dir="ltr">{formatTime(employee.checkOutAt)}</td>
                      <td className="px-4 py-3 whitespace-nowrap"><Button size="sm" variant="secondary" onClick={() => setSelected(employee)}>الملف والإجراءات</Button>{' '}<Button size="sm" variant="ghost" onClick={() => { try { setProfile360(service.getEmployee360(employee.id)); } catch (e: any) { toast.error('تعذر تحميل الملف الشامل', e?.message); } }}>360°</Button></td>
                    </tr>
                  );
                })}
                {!loading && employees.length === 0 && (
                  <tr><td colSpan={11} className="px-4 py-10 text-center text-ink-secondary">لا يوجد موظفون نشطون في الفرع الحالي.</td></tr>
                )}
                {loading && (
                  <tr><td colSpan={11} className="px-4 py-10 text-center text-ink-secondary">جارٍ تحميل بيانات الموظفين...</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
        {suspended.length > 0 && (
          <Card className="p-3">
            <div className="mb-2 text-sm font-bold">موظفون موقوفون ({suspended.length})</div>
            <div className="divide-y divide-line text-sm">
              {suspended.map((p) => (
                <div key={p.id} className="flex items-center justify-between py-2">
                  <span>{p.name} <span className="text-xs text-ink-secondary">— {p.code} — {p.jobTitle}</span></span>
                  {canManageEmployees && hrEnabled && (
                    <Button size="sm" variant="secondary" disabled={busy}
                      onClick={() => void runAction('تمت إعادة تفعيل الموظف', 'تعذر إعادة التفعيل', () => employeeService.update(p.id, { status: 'ACTIVE' }))}>إعادة تفعيل</Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}
        </div>
      ) : (
        <div className="space-y-4">
          {canManage && (
            <Card className="p-4">
              <form onSubmit={saveRequirement} className="grid grid-cols-1 items-end gap-3 md:grid-cols-5">
                <label className="space-y-1 text-xs text-ink-secondary">
                  منطقة العمل
                  <select
                    className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
                    value={form.area}
                    onChange={(event) => setForm((current) => ({ ...current, area: event.target.value as RestaurantStaffArea }))}
                  >
                    {RESTAURANT_STAFF_AREAS.map((area) => <option key={area.id} value={area.id}>{area.label}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs text-ink-secondary">
                  الوردية
                  <select
                    required
                    className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
                    value={form.shiftId}
                    onChange={(event) => setForm((current) => ({ ...current, shiftId: event.target.value }))}
                  >
                    {shiftOptions.map((shift) => <option key={shift.id} value={shift.id}>{shift.label}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs text-ink-secondary">
                  المسمى المطلوب
                  <input
                    required
                    maxLength={100}
                    className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
                    value={form.jobRole}
                    onChange={(event) => setForm((current) => ({ ...current, jobRole: event.target.value }))}
                    placeholder="مثال: شيف"
                  />
                </label>
                <label className="space-y-1 text-xs text-ink-secondary">
                  العدد المطلوب
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
                    value={form.requiredCount}
                    onChange={(event) => setForm((current) => ({ ...current, requiredCount: Number(event.target.value) }))}
                  />
                </label>
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" disabled={saving || !shifts.length}>
                    {saving ? 'جارٍ الحفظ...' : form.id ? 'حفظ التعديل' : 'إضافة الاحتياج'}
                  </Button>
                  {form.id && <Button type="button" variant="secondary" onClick={() => setForm({ area: 'KITCHEN', shiftId: shifts[0]?.id ?? '', jobRole: '', requiredCount: 1 })}>إلغاء</Button>}
                </div>
              </form>
              {!shifts.length && <p className="mt-3 text-xs text-warning">عرّف وردية نشطة للفرع قبل إضافة احتياج العمالة.</p>}
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-right text-sm">
                <thead className="bg-surface-muted text-ink-secondary">
                  <tr>
                    <th className="px-4 py-3">منطقة العمل</th>
                    <th className="px-4 py-3">الوردية</th>
                    <th className="px-4 py-3">المسمى</th>
                    <th className="px-4 py-3">الاحتياج</th>
                    <th className="px-4 py-3">مجدول</th>
                    <th className="px-4 py-3">حاضر</th>
                    <th className="px-4 py-3">العجز الفعلي</th>
                    {canManage && <th className="px-4 py-3" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {coverage.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3">{row.areaLabel}</td>
                      <td className="px-4 py-3">{row.shiftName}</td>
                      <td className="px-4 py-3">{row.jobRole}</td>
                      <td className="px-4 py-3">{row.requiredCount}</td>
                      <td className="px-4 py-3">{row.scheduledCount}</td>
                      <td className="px-4 py-3">{row.presentCount}</td>
                      <td className={`px-4 py-3 font-bold ${row.presentShortage ? 'text-danger' : 'text-success'}`}>{row.presentShortage}</td>
                      {canManage && <td className="px-4 py-3"><Button size="sm" variant="secondary" onClick={() => editRequirement(row)}>تعديل</Button></td>}
                    </tr>
                  ))}
                  {!loading && !requirements.length && (
                    <tr><td colSpan={canManage ? 8 : 7} className="px-4 py-10 text-center text-ink-secondary">لم تُحدد احتياجات عمالة للفرع حتى الآن.</td></tr>
                  )}
                  {loading && (
                    <tr><td colSpan={canManage ? 8 : 7} className="px-4 py-10 text-center text-ink-secondary">جارٍ تحميل الاحتياجات...</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
          {requirements.some((row) => coverage.find((item) => item.id === row.id)?.scheduledShortage) && (
            <Card className="border border-warning-border bg-warning-soft p-4 text-sm text-warning">
              يوجد عجز مجدول في بعض الورديات. راجع خطة الفرع في صفحة تخطيط الورديات، ثم حدّث جدول الموظفين.
            </Card>
          )}
        </div>
      )}

      <Modal open={!!rejectLeave} onClose={() => setRejectLeave(null)} title="رفض الإجازة" size="sm"
        footer={<><Button variant="secondary" onClick={() => setRejectLeave(null)}>إلغاء</Button>
          <Button variant="primary" loading={busy} disabled={!rejectLeave?.note.trim()} onClick={async () => { if (!rejectLeave) return; await decideLeave(rejectLeave.id, 'REJECTED', rejectLeave.note.trim()); setRejectLeave(null); }}>تأكيد الرفض</Button></>}>
        <label className="block text-sm">سبب الرفض
          <input className="mt-1 w-full rounded-lg border px-3 py-2" value={rejectLeave?.note ?? ''} onChange={(e) => setRejectLeave(rejectLeave ? { ...rejectLeave, note: e.target.value } : null)} />
        </label>
      </Modal>

      <Modal open={!!attForm} onClose={() => setAttForm(null)} title={`تسجيل حضور يدوي — ${attForm?.name ?? ''} (${date})`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setAttForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={() => void saveAttendance()}>حفظ</Button></>}>
        {attForm && (
          <div className="space-y-3 text-sm">
            <label className="block">الحالة
              <select className="mt-1 w-full rounded-lg border bg-white px-3 py-2" value={attForm.status} onChange={(e) => setAttForm({ ...attForm, status: e.target.value as AttendanceForm['status'] })}>
                <option value="ABSENT">غائب</option><option value="LATE">متأخر</option><option value="PRESENT">حاضر</option><option value="LEAVE">إجازة</option>
              </select>
            </label>
            {attForm.status === 'LATE' && (
              <label className="block">دقائق التأخير
                <input type="number" min={0} className="mt-1 w-full rounded-lg border px-3 py-2" value={attForm.lateMinutes} onChange={(e) => setAttForm({ ...attForm, lateMinutes: Number(e.target.value) })} />
              </label>
            )}
            <label className="block">دقائق العمل الإضافي
              <input type="number" min={0} className="mt-1 w-full rounded-lg border px-3 py-2" value={attForm.overtimeMinutes} onChange={(e) => setAttForm({ ...attForm, overtimeMinutes: Number(e.target.value) })} />
            </label>
            <label className="block">ملاحظات
              <input className="mt-1 w-full rounded-lg border px-3 py-2" value={attForm.notes} onChange={(e) => setAttForm({ ...attForm, notes: e.target.value })} />
            </label>
          </div>
        )}
      </Modal>

      <Modal open={!!leaveForm} onClose={() => setLeaveForm(null)} title={leaveForm?.editId ? 'تعديل طلب إجازة وإعادة تقديمه' : 'طلب إجازة جديد'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setLeaveForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} disabled={!leaveForm?.employeeId || !leaveForm.startDate || !leaveForm.endDate} onClick={() => void submitLeaveEdit()}>{leaveForm?.editId ? 'إعادة تقديم' : 'تقديم'}</Button></>}>
        {leaveForm && (
          <div className="space-y-3 text-sm">
            <label className="block">الموظف
              <select disabled={!!leaveForm.editId} className="mt-1 w-full rounded-lg border bg-white px-3 py-2" value={leaveForm.employeeId} onChange={(e) => setLeaveForm({ ...leaveForm, employeeId: e.target.value })}>
                {summary.map((r) => <option key={r.employeeId} value={r.employeeId}>{r.name}</option>)}
              </select>
            </label>
            <label className="block">النوع
              <select className="mt-1 w-full rounded-lg border bg-white px-3 py-2" value={leaveForm.leaveType} onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}>
                {Object.entries(LEAVE_TYPES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">من<input type="date" className="mt-1 w-full rounded-lg border px-3 py-2" value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} /></label>
              <label className="block">إلى<input type="date" className="mt-1 w-full rounded-lg border px-3 py-2" value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} /></label>
            </div>
            <label className="block">السبب<input className="mt-1 w-full rounded-lg border px-3 py-2" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} /></label>
          </div>
        )}
      </Modal>

      <Modal open={!!swapForm} onClose={() => setSwapForm(null)} title="طلب تبديل وردية" size="md"
        footer={<><Button variant="secondary" onClick={() => setSwapForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} disabled={!swapForm || !swapForm.requesterShiftId || !swapForm.targetShiftId} onClick={() => void submitSwap()}>تقديم</Button></>}>
        {swapForm && (() => {
          const people = [...new Map(summary.map((r) => [r.employeeId, r.name])).entries()];
          const shiftsOf = (id: string) => swappable.filter((x) => x.employeeId === id);
          return (
            <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
              {([['requester', 'الموظف الطالب'], ['target', 'الموظف الآخر']] as const).map(([side, title]) => {
                const empKey = `${side}EmployeeId` as 'requesterEmployeeId' | 'targetEmployeeId';
                const shiftKey = `${side}ShiftId` as 'requesterShiftId' | 'targetShiftId';
                return (
                  <div key={side} className="space-y-2">
                    <label className="block">{title}
                      <select className="mt-1 w-full rounded-lg border bg-white px-3 py-2" value={swapForm[empKey]} onChange={(e) => setSwapForm({ ...swapForm, [empKey]: e.target.value, [shiftKey]: '' })}>
                        <option value="">اختر</option>
                        {people.filter(([id]) => shiftsOf(id).length).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </select>
                    </label>
                    <label className="block">الوردية
                      <select className="mt-1 w-full rounded-lg border bg-white px-3 py-2" value={swapForm[shiftKey]} onChange={(e) => setSwapForm({ ...swapForm, [shiftKey]: e.target.value })}>
                        <option value="">اختر</option>
                        {shiftsOf(swapForm[empKey]).map((x) => <option key={x.shiftId} value={x.shiftId}>{x.label}</option>)}
                      </select>
                    </label>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </Modal>

      {complianceAlerts.length > 0 && (
        <Card className="p-4 border-danger">
          <h3 className="mb-2 text-sm font-bold text-danger">تنبيهات انتهاء الشهادات والعقود/فترة الاختبار (30 يومًا)</h3>
          {complianceAlerts.map((a, i) => (
            <p key={i} className="text-sm">{a.expired ? '⛔ منتهٍ' : '⏰ ينتهي'} — {a.name} ({a.jobTitle}): {a.kind} «{a.name2}» بتاريخ {a.expiry}</p>
          ))}
        </Card>
      )}

      <Modal open={!!profile360} onClose={() => setProfile360(null)} title={profile360 ? `الملف الشامل — ${profile360.name}` : ''} size="lg">
        {profile360 && (
          <div className="space-y-2 text-sm">
            <p><b>{profile360.name}</b> ({profile360.code}) • {profile360.jobTitle} • {profile360.departmentName ?? '—'} • {profile360.branchName ?? '—'} • المدير المباشر: {profile360.managerName ?? '—'}</p>
            <p className="text-muted">نوع التعيين: {profile360.employmentType ?? '—'} • الحالة: {profile360.employmentStatus ?? '—'} • التعيين: {profile360.hiredAt ?? '—'}{profile360.probationEnd ? ` • نهاية الاختبار: ${profile360.probationEnd}` : ''}</p>
            <p>حساب النظام: {profile360.linkedUser ? `${profile360.linkedUser.userName} (${profile360.linkedUser.role ?? '—'}) — صلاحيات: ${profile360.linkedUser.permissions.length ? profile360.linkedUser.permissions.join('، ') : 'لا صلاحيات مباشرة ظاهرة'}` : 'غير مرتبط بحساب مستخدم'}</p>
            <p>مهارات (${profile360.skills.length}): {profile360.skills.length ? profile360.skills.map((s) => `${s.skill} (مستوى ${s.level}${s.expiry ? `، تنتهي ${s.expiry}` : ''})`).join(' · ') : 'لا مهارات مسجلة'}</p>
            {profile360.requiredSkillsMissing.length > 0 && <p className="text-warning">مهارات مطلوبة للوظيفة وغير مستوفاة: {profile360.requiredSkillsMissing.join('، ')}</p>}
            <p>تدريبات (${profile360.trainings.length}): {profile360.trainings.length ? profile360.trainings.slice(0, 8).map((t) => `${t.course} [${t.status}]${t.certificateExpiry ? ` شهادة حتى ${t.certificateExpiry}` : ''}`).join(' · ') : 'لا تدريبات'}</p>
            {profile360.certificatesAlert.length > 0 && <p className="font-bold text-danger">تنبيهات استيفاء: {profile360.certificatesAlert.map((a) => `${a.kind} ${a.name} (${a.expiry})`).join(' · ')}</p>}
            <p>حضور آخر 30 يومًا: حاضر {profile360.attendance30.presentDays} • غائب {profile360.attendance30.absentDays} • تأخير {profile360.attendance30.lateDays} • إضافي {profile360.attendance30.overtimeMinutes} د • إجازة {profile360.attendance30.leaveDays} • إجازات معلقة: {profile360.pendingLeaves}</p>
            <p>إنتاجية (كمقدّم طلبات إن كان): طلبات {profile360.productivity30.orders} بقيمة {profile360.productivity30.revenue} آخر 30 يومًا</p>
            {profile360.finance && <p>مالية الشهر: أساسي {profile360.finance.baseSalary} • عمولات/إكراميات معلقة {profile360.finance.pendingCommissions}</p>}
          </div>
        )}
      </Modal>

      <StaffMemberModal member={selected} service={service} canManage={canManage} canEditEmployees={canManageEmployees && hrEnabled}
        canViewFinance={canViewFinance} onClose={() => setSelected(null)} onChanged={load} />
      <AddEmployeeModal open={addOpen} onClose={() => setAddOpen(false)} onCreated={load} />

      <Modal open={!!returnLeave} onClose={() => setReturnLeave(null)} title="إرجاع الإجازة للتعديل" size="sm"
        footer={<><Button variant="secondary" onClick={() => setReturnLeave(null)}>إلغاء</Button>
          <Button variant="primary" loading={busy} disabled={!returnLeave?.note.trim()} onClick={async () => { if (!returnLeave) return; await runAction('أُعيد الطلب للتعديل', 'تعذر الإرجاع', () => leaveService.returnForEdit(returnLeave.id, returnLeave.note.trim())); setReturnLeave(null); }}>إرجاع</Button></>}>
        <label className="block text-sm">ما المطلوب تعديله؟
          <input className="mt-1 w-full rounded-lg border px-3 py-2" value={returnLeave?.note ?? ''} onChange={(e) => setReturnLeave(returnLeave ? { ...returnLeave, note: e.target.value } : null)} />
        </label>
      </Modal>

      <Modal open={!!otCheckout} onClose={() => setOtCheckout(null)} title={`تسجيل انصراف — ${otCheckout?.row.employeeName ?? ''} (${otCheckout?.row.date ?? ''})`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setOtCheckout(null)}>إلغاء</Button><Button variant="primary" loading={busy} disabled={!otCheckout?.time} onClick={() => void recordCheckout()}>إرسال</Button></>}>
        <label className="block text-sm">وقت الانصراف
          <input type="time" className="mt-1 w-full rounded-lg border px-3 py-2" value={otCheckout?.time ?? ''} onChange={(e) => setOtCheckout(otCheckout ? { ...otCheckout, time: e.target.value } : null)} />
        </label>
        <p className="mt-2 text-xs text-ink-secondary">يُنشأ طلب تصحيح حضور يحتاج اعتمادًا، وبعده يظهر زر اعتماد الإضافي.</p>
      </Modal>
    </div>
  );
};
