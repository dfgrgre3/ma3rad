import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { createRoutedShiftManagement } from '../../../services/domains/hr/hrLanOps';
import {
  RESTAURANT_STAFF_AREAS,
  type RestaurantScheduleEntryRow,
  type RestaurantScheduleRow,
  type RestaurantStaffMember,
} from '../../../services/domains/restaurant/RestaurantStaffService';
import { RESTAURANT_STAFF_AREA_PREFIX } from '../../../config/restaurantStaffingAreas';
import type { createRoutedRestaurantStaffService } from '../../../services/domains/restaurant/restaurantOpsLanOps';

type StaffService = ReturnType<typeof createRoutedRestaurantStaffService>;
const field = 'mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm';
const STATUS: Record<string, string> = { draft: 'مسودة', approved: 'معتمد', published: 'منشور' };

interface Props {
  service: StaffService;
  employees: RestaurantStaffMember[];
  shifts: Array<{ id: string; name: string; startTime: string; endTime: string }>;
  date: string;
  canManage: boolean;
  onChanged: () => void;
}

/** تعريف الورديات + جدول الموظفين وتوزيعهم على المحطات (عبر خدمة الجدولة في HR). */
export const StaffShiftsTab: React.FC<Props> = ({ service, employees, shifts, date, canManage, onChanged }) => {
  const toast = useToast();
  const hr = useMemo(() => createRoutedShiftManagement(), []);
  const [schedules, setSchedules] = useState<RestaurantScheduleRow[]>([]);
  const [scheduleId, setScheduleId] = useState('');
  const [entries, setEntries] = useState<RestaurantScheduleEntryRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [tpl, setTpl] = useState({ name: '', startTime: '09:00', endTime: '17:00' });
  const [sch, setSch] = useState({ name: '', startDate: date, endDate: date });
  const [asg, setAsg] = useState({ employeeId: '', workDate: date, shiftId: '', area: '', rest: false });

  const reload = useCallback(() => {
    try {
      const list = service.getSchedules();
      setSchedules(list);
      setScheduleId((cur) => cur && list.some((s) => s.id === cur) ? cur : list[0]?.id ?? '');
    } catch { setSchedules([]); }
  }, [service]);
  useEffect(reload, [reload]);
  useEffect(() => {
    try { setEntries(scheduleId ? service.getScheduleEntries(scheduleId) : []); } catch { setEntries([]); }
  }, [scheduleId, service, schedules]);

  const run = async (ok: string, fail: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); toast.success(ok); reload(); onChanged(); }
    catch (e) { toast.error(fail, e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const current = schedules.find((s) => s.id === scheduleId);
  const entriesRefresh = () => { try { setEntries(scheduleId ? service.getScheduleEntries(scheduleId) : []); } catch { /* ignore */ } };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-2 text-sm font-bold">تعريف وردية</div>
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          {shifts.map((s) => <span key={s.id} className="rounded bg-surface-muted px-2 py-1">{s.name} ({s.startTime}–{s.endTime})</span>)}
          {!shifts.length && <span className="text-ink-secondary">لا توجد ورديات معرّفة.</span>}
        </div>
        {canManage && (
          <div className="grid gap-3 text-sm md:grid-cols-4">
            <label>الاسم<input className={field} value={tpl.name} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} placeholder="صباحية / مسائية" /></label>
            <label>البداية<input type="time" className={field} value={tpl.startTime} onChange={(e) => setTpl({ ...tpl, startTime: e.target.value })} /></label>
            <label>النهاية<input type="time" className={field} value={tpl.endTime} onChange={(e) => setTpl({ ...tpl, endTime: e.target.value })} /></label>
            <div className="flex items-end"><Button variant="primary" loading={busy} disabled={!tpl.name.trim()}
              onClick={() => void run('تم حفظ الوردية', 'تعذر حفظ الوردية', async () => { await hr.saveShiftTemplate({ name: tpl.name.trim(), startTime: tpl.startTime, endTime: tpl.endTime }); setTpl({ ...tpl, name: '' }); })}>إضافة وردية</Button></div>
          </div>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="min-w-[220px]">جدول الورديات
            <select className={field} value={scheduleId} onChange={(e) => setScheduleId(e.target.value)}>
              {schedules.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.startDate} → {s.endDate}) — {STATUS[s.status] ?? s.status}</option>)}
              {!schedules.length && <option value="">لا توجد جداول</option>}
            </select>
          </label>
          {canManage && current?.status === 'draft' && <Button variant="secondary" loading={busy} onClick={() => void run('تم اعتماد الجدول', 'تعذر الاعتماد', async () => hr.updateScheduleStatus(current.id, 'approved'))}>اعتماد</Button>}
          {canManage && current && current.status !== 'published' && <Button variant="primary" loading={busy} onClick={() => void run('تم نشر الجدول', 'تعذر النشر', async () => hr.updateScheduleStatus(current.id, 'published'))}>نشر</Button>}
        </div>
        {canManage && (
          <div className="grid gap-3 rounded-lg border p-3 text-sm md:grid-cols-4">
            <label>جدول جديد<input className={field} value={sch.name} onChange={(e) => setSch({ ...sch, name: e.target.value })} placeholder="أسبوع ..." /></label>
            <label>من<input type="date" className={field} value={sch.startDate} onChange={(e) => setSch({ ...sch, startDate: e.target.value })} /></label>
            <label>إلى<input type="date" className={field} value={sch.endDate} onChange={(e) => setSch({ ...sch, endDate: e.target.value })} /></label>
            <div className="flex items-end"><Button variant="secondary" loading={busy} disabled={!sch.name.trim()}
              onClick={() => void run('تم إنشاء الجدول', 'تعذر إنشاء الجدول', async () => { const c = await hr.createShiftSchedule({ ...sch, name: sch.name.trim() }); setScheduleId(c.id); setSch({ ...sch, name: '' }); })}>إنشاء</Button></div>
          </div>
        )}
        {canManage && current && current.status !== 'published' && (
          <div className="grid gap-3 rounded-lg border p-3 text-sm md:grid-cols-5">
            <label>الموظف
              <select className={field} value={asg.employeeId} onChange={(e) => setAsg({ ...asg, employeeId: e.target.value })}>
                <option value="">اختر</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
            <label>اليوم<input type="date" min={current.startDate} max={current.endDate} className={field} value={asg.workDate} onChange={(e) => setAsg({ ...asg, workDate: e.target.value })} /></label>
            <label>الوردية
              <select className={field} disabled={asg.rest} value={asg.shiftId} onChange={(e) => setAsg({ ...asg, shiftId: e.target.value })}>
                <option value="">اختر</option>{shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label>المحطة
              <select className={field} disabled={asg.rest} value={asg.area} onChange={(e) => setAsg({ ...asg, area: e.target.value })}>
                <option value="">بدون</option>{RESTAURANT_STAFF_AREAS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </label>
            <div className="flex flex-col justify-end gap-1">
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={asg.rest} onChange={(e) => setAsg({ ...asg, rest: e.target.checked })} />يوم راحة</label>
              <Button variant="primary" loading={busy} disabled={!asg.employeeId || (!asg.rest && !asg.shiftId)}
                onClick={() => void run('تم تحديث الجدول', 'تعذر تحديث الجدول', async () => {
                  await hr.upsertScheduleEntry({
                    scheduleId: current.id, employeeId: asg.employeeId, workDate: asg.workDate,
                    shiftId: asg.rest ? null : asg.shiftId, isRest: asg.rest,
                    workCenterId: !asg.rest && asg.area ? `${RESTAURANT_STAFF_AREA_PREFIX}${asg.area}` : null,
                  });
                  entriesRefresh();
                })}>تعيين</Button>
            </div>
          </div>
        )}
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-right text-sm">
            <thead className="sticky top-0 bg-surface-muted text-ink-secondary"><tr>
              <th className="px-3 py-2">اليوم</th><th className="px-3 py-2">الموظف</th><th className="px-3 py-2">الوردية</th><th className="px-3 py-2">المحطة</th>
            </tr></thead>
            <tbody className="divide-y divide-line">
              {entries.map((e) => (
                <tr key={e.id}><td className="px-3 py-2">{e.workDate}</td><td className="px-3 py-2">{e.employeeName}</td>
                  <td className="px-3 py-2">{e.isRest ? 'راحة' : e.shiftName ?? '—'}</td><td className="px-3 py-2">{e.area ?? '—'}</td></tr>
              ))}
              {!entries.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-ink-secondary">لا توجد بنود في هذا الجدول.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
