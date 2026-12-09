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
  type RestaurantStaffMember,
  type RestaurantStaffingCoverage,
  type RestaurantStaffingRequirement,
} from '../../../services/domains/restaurant/RestaurantStaffService';
import { StaffPlanningTab } from './StaffPlanningTab';
import { localDateString } from '../../../utils/shared/date';

type StaffTab = 'roster' | 'requirements' | 'planning';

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
  }, [date, service, toast]);

  useEffect(() => { load(); }, [load]);

  const presentCount = employees.filter((employee) => Boolean(employee.checkInAt)).length;
  const scheduledCount = employees.filter((employee) => employee.scheduleShiftId && !employee.isRest).length;
  const missingAttendanceCount = employees.filter((employee) => !employee.attendanceStatus).length;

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
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button variant={tab === 'roster' ? 'primary' : 'secondary'} onClick={() => setTab('roster')}>الموظفون والحضور</Button>
          <Button variant={tab === 'requirements' ? 'primary' : 'secondary'} onClick={() => setTab('requirements')}>احتياج العمالة</Button>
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
      ) : tab === 'roster' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-right text-sm">
              <thead className="bg-surface-muted text-ink-secondary">
                <tr>
                  <th className="px-4 py-3">الموظف</th>
                  <th className="px-4 py-3">المسمى الوظيفي</th>
                  <th className="px-4 py-3">وردية اليوم</th>
                  <th className="px-4 py-3">منطقة العمل</th>
                  <th className="px-4 py-3">الحضور</th>
                  <th className="px-4 py-3">دخول</th>
                  <th className="px-4 py-3">انصراف</th>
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
                      <td className="px-4 py-3">{shiftLabel}</td>
                      <td className="px-4 py-3">{scheduleAreaLabel(employee.scheduleWorkCenterId)}</td>
                      <td className={`px-4 py-3 font-medium ${attendanceTone(employee.attendanceStatus)}`}>{attendanceLabel}</td>
                      <td className="px-4 py-3" dir="ltr">{formatTime(employee.checkInAt)}</td>
                      <td className="px-4 py-3" dir="ltr">{formatTime(employee.checkOutAt)}</td>
                    </tr>
                  );
                })}
                {!loading && employees.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-ink-secondary">لا يوجد موظفون نشطون في الفرع الحالي.</td></tr>
                )}
                {loading && (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-ink-secondary">جارٍ تحميل بيانات الموظفين...</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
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
    </div>
  );
};
