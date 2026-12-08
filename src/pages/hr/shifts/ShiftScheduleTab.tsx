import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoutedShiftManagement } from '../../../services/domains/hr/hrLanOps';
import {
  CalendarPlus,
  Wand2,
  CheckCircle,
  Send,
  Printer,
  FileSpreadsheet,
  ArrowLeftRight,
  Copy,
  Search,
  AlertTriangle,
  Clock,
  Layers,
} from 'lucide-react';
import { DatabaseManager } from '../../../database/databaseManager';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { ModuleRegistryService } from '../../../services/domains/config/ModuleRegistryService';
import { AttendanceService } from '../../../services/domains/hr/AttendanceService';
import { RESTAURANT_STAFF_AREAS, RESTAURANT_STAFF_AREA_PREFIX } from '../../../config/restaurantStaffingAreas';
import {
  getShiftSchedules,
  createShiftSchedule,
  getShiftScheduleEntries,
  getShiftTemplates,
  autoDistributeSchedule,
  copySchedulePattern,
  swapScheduleEntries,
  upsertScheduleEntry,
  updateScheduleStatus,
  calculateShiftHours,
  type ShiftSchedule,
  type ShiftScheduleEntry,
  type ShiftTemplate,
} from '../../../services/domains/hr/ShiftManagementService';

const db = DatabaseManager.getInstance();
const routedShifts = createRoutedShiftManagement();
const branchAccess = new BranchAccessService();

type CalendarView = 'daily' | 'weekly' | 'monthly';

interface WorkCenterOption {
  id: string;
  name: string;
}

export const ShiftScheduleTab: React.FC = () => {
  const [schedules, setSchedules] = useState<ShiftSchedule[]>([]);
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>('');
  const [entries, setEntries] = useState<ShiftScheduleEntry[]>([]);
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [workCenters, setWorkCenters] = useState<WorkCenterOption[]>([]);
  const [viewMode, setViewMode] = useState<CalendarView>('weekly');

  const [newName, setNewName] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 6);
    return d.toISOString().slice(0, 10);
  });

  // Filters & options
  const [searchQuery, setSearchQuery] = useState('');
  const [shiftFilter, setShiftFilter] = useState<string>('ALL');
  const [selectedWorkCenterId, setSelectedWorkCenterId] = useState<string>('');
  const [maxWeeklyHours, setMaxWeeklyHours] = useState<number>(48);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Swap bar state
  const [showSwapBar, setShowSwapBar] = useState(false);
  const [swapDate, setSwapDate] = useState('');
  const [swapEmpA, setSwapEmpA] = useState('');
  const [swapEmpB, setSwapEmpB] = useState('');

  const showNotice = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3500);
  };

  const loadSchedules = useCallback(() => {
    const list = getShiftSchedules(db, branchAccess);
    setSchedules(list);
    setTemplates(getShiftTemplates(db, branchAccess).filter((t) => t.status !== 'inactive'));
    try {
      const centers = db.query<WorkCenterOption>("SELECT id, name FROM work_centers WHERE status = 'active' ORDER BY name");
      const restaurantAreas = ModuleRegistryService.isModuleEnabled('restaurant')
        ? RESTAURANT_STAFF_AREAS.map((area) => ({
          id: `${RESTAURANT_STAFF_AREA_PREFIX}${area.id}`,
          name: `المطعم - ${area.label}`,
        }))
        : [];
      setWorkCenters([...centers, ...restaurantAreas]);
    } catch {
      setWorkCenters([]);
    }
    setSelectedScheduleId((current) => current || list[0]?.id || '');
  }, []);

  useEffect(() => {
    loadSchedules();
  }, [loadSchedules]);

  useEffect(() => {
    if (selectedScheduleId) {
      setEntries(getShiftScheduleEntries(db, branchAccess, selectedScheduleId));
    } else {
      setEntries([]);
    }
  }, [selectedScheduleId]);

  const activeSchedule = schedules.find((s) => s.id === selectedScheduleId);

  const dates = useMemo(() => {
    if (!activeSchedule) return [];
    const result: string[] = [];
    const cur = new Date(activeSchedule.startDate);
    const end = new Date(activeSchedule.endDate);
    const limit = viewMode === 'daily' ? 1 : viewMode === 'weekly' ? 7 : 30;
    while (cur <= end && result.length < limit) {
      result.push(cur.toISOString().slice(0, 10));
      cur.setDate(cur.getDate() + 1);
    }
    return result;
  }, [activeSchedule, viewMode]);

  useEffect(() => {
    if (dates.length > 0 && !swapDate) {
      setSwapDate(dates[0]);
    }
  }, [dates, swapDate]);

  const templateMap = useMemo(() => {
    const map = new Map<string, ShiftTemplate>();
    templates.forEach((t) => map.set(t.id, t));
    return map;
  }, [templates]);

  const shiftHoursById = useMemo(() => {
    const map: Record<string, number> = {};
    templates.forEach((t) => {
      map[t.id] = calculateShiftHours(t.startTime, t.endTime, t.crossesMidnight, t.breakMinutes);
    });
    return map;
  }, [templates]);

  const workCenterMap = useMemo(() => {
    const map = new Map<string, string>();
    workCenters.forEach((wc) => map.set(wc.id, wc.name));
    return map;
  }, [workCenters]);

  const employees = useMemo(() => {
    const map = new Map<string, { id: string; name: string; jobTitle?: string }>();
    entries.forEach((e) => {
      if (!map.has(e.employeeId)) {
        map.set(e.employeeId, {
          id: e.employeeId,
          name: e.employeeName || e.employeeId,
          jobTitle: e.jobTitle,
        });
      }
    });
    return Array.from(map.values());
  }, [entries]);

  const filteredEmployees = useMemo(() => {
    return employees.filter((emp) => {
      const matchesSearch =
        !searchQuery.trim() ||
        emp.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (emp.jobTitle || '').toLowerCase().includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;
      if (shiftFilter === 'ALL') return true;
      return entries.some((e) => {
        if (e.employeeId !== emp.id) return false;
        if (shiftFilter === 'REST') return e.isRest;
        return e.shiftId === shiftFilter;
      });
    });
  }, [employees, searchQuery, shiftFilter, entries]);

  const employeeHours = useMemo(() => {
    const totals = new Map<string, number>();
    entries.forEach((e) => {
      if (!e.isRest && e.shiftId && dates.includes(e.workDate)) {
        const hrs = shiftHoursById[e.shiftId] ?? 8;
        totals.set(e.employeeId, (totals.get(e.employeeId) ?? 0) + hrs);
      }
    });
    return totals;
  }, [entries, dates, shiftHoursById]);

  const dailyCoverage = useMemo(() => {
    const map = new Map<string, { working: number; rest: number }>();
    dates.forEach((d) => map.set(d, { working: 0, rest: 0 }));
    entries.forEach((e) => {
      const slot = map.get(e.workDate);
      if (!slot) return;
      if (e.isRest) slot.rest += 1;
      else if (e.shiftId) slot.working += 1;
    });
    return map;
  }, [entries, dates]);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const created = await routedShifts.createShiftSchedule({ name: newName, startDate, endDate });
    setNewName('');
    loadSchedules();
    setSelectedScheduleId(created.id);
    showNotice('تم إنشاء الجدول بنجاح.');
  };

  const handleAutoDistribute = async () => {
    if (!activeSchedule || templates.length === 0) return;
    const activeEmps = AttendanceService.getEmployees()
      .filter((employee) => employee.status === 'ACTIVE')
      .slice(0, 100);
    const count = await routedShifts.autoDistributeSchedule(activeSchedule.id,
      activeEmps.map((employee) => employee.id),
      templates.map((t) => t.id),
      dates,
      selectedWorkCenterId || null,
      { maxWeeklyHours, maxConsecutiveDays: 6, shiftHoursById }
    );
    setEntries(getShiftScheduleEntries(db, branchAccess, activeSchedule.id));
    showNotice(`تم التوزيع التلقائي لـ ${count} سجل مع مراعاة الحد الأقصى للساعات (${maxWeeklyHours} ساعة).`);
  };

  const handleCopyWeekPattern = async () => {
    if (!activeSchedule || dates.length < 2) return;
    const sourceDates = dates.slice(0, Math.min(7, dates.length));
    const targetDates = dates.slice(sourceDates.length);
    if (targetDates.length === 0) {
      showNotice('اختر العرض الشهري أو فترة أطول من أسبوع لنسخ نمط الأسبوع الأول.');
      return;
    }
    const copied = await routedShifts.copySchedulePattern(activeSchedule.id, sourceDates, targetDates);
    setEntries(getShiftScheduleEntries(db, branchAccess, activeSchedule.id));
    showNotice(`تم نسخ نمط الأسبوع الأول إلى ${copied} سجل في باقي الفترة.`);
  };

  const handleSwapEmployees = async () => {
    if (!activeSchedule || !swapDate || !swapEmpA || !swapEmpB || swapEmpA === swapEmpB) return;
    const e1 = entries.find((e) => e.employeeId === swapEmpA && e.workDate === swapDate);
    const e2 = entries.find((e) => e.employeeId === swapEmpB && e.workDate === swapDate);
    if (!e1 || !e2) {
      showNotice('يجب أن يكون لكلا الموظفين سجل في التاريخ المحدد لإتمام التبديل.');
      return;
    }
    await routedShifts.swapScheduleEntries(e1.id, e2.id);
    setEntries(getShiftScheduleEntries(db, branchAccess, activeSchedule.id));
    setShowSwapBar(false);
    showNotice('تم تبديل الوردية بين الموظفين بنجاح.');
  };

  const handleExportCsv = () => {
    if (!dates.length) return;
    const header = ['الموظف', 'المسمى الوظيفي', 'إجمالي الساعات', ...dates].join(',');
    const rows = filteredEmployees.map((emp) => {
      const totalHrs = employeeHours.get(emp.id) ?? 0;
      const cells = dates.map((d) => {
        const entry = entries.find((e) => e.employeeId === emp.id && e.workDate === d);
        if (!entry) return '-';
        if (entry.isRest) return 'راحة';
        const shiftLabel = entry.shiftCode || entry.shiftName || '-';
        const wcLabel = entry.workCenterId ? workCenterMap.get(entry.workCenterId) : '';
        return wcLabel ? `${shiftLabel} (${wcLabel})` : shiftLabel;
      });
      return [emp.name, emp.jobTitle || '-', `${totalHrs}`, ...cells].join(',');
    });
    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shift-schedule-${activeSchedule?.name || 'export'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="rounded-xl bg-success-soft border border-success-border px-4 py-2.5 text-xs font-bold text-success">
          {feedback}
        </div>
      )}

      <form onSubmit={handleCreateSchedule} className="p-4 bg-white rounded-xl border border-line flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs font-medium text-ink-secondary mb-1">اسم الجدول الجديد</label>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="جدول الأسبوع الأول"
            className="w-full px-3 py-2 border border-line rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1">من تاريخ</label>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2 border border-line rounded-lg text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1">إلى تاريخ</label>
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2 border border-line rounded-lg text-sm" />
        </div>
        <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary">
          <CalendarPlus className="w-4 h-4" />
          إنشاء جدول
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-line">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedScheduleId}
            onChange={(e) => setSelectedScheduleId(e.target.value)}
            className="px-3 py-2 border border-line rounded-lg text-sm font-medium"
          >
            {schedules.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.startDate} → {s.endDate}) [{s.status}]
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-line overflow-hidden">
            {(['daily', 'weekly', 'monthly'] as CalendarView[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3 py-1.5 text-xs font-medium ${viewMode === m ? 'bg-primary text-white' : 'bg-white text-ink-secondary'}`}
              >
                {m === 'daily' ? 'يومي' : m === 'weekly' ? 'أسبوعي' : 'شهري'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {workCenters.length > 0 && (
            <select
              value={selectedWorkCenterId}
              onChange={(e) => setSelectedWorkCenterId(e.target.value)}
              className="px-2.5 py-1.5 border border-line rounded-lg text-xs"
              title="المورد / مركز العمل الافتراضي للتوزيع"
            >
              <option value="">كل الموارد / بدون تحديد</option>
              {workCenters.map((wc) => (
                <option key={wc.id} value={wc.id}>
                  {wc.name}
                </option>
              ))}
            </select>
          )}

          <label className="inline-flex items-center gap-1 text-xs text-ink-secondary bg-surface-muted px-2 py-1 rounded-lg border border-line">
            <Clock className="w-3.5 h-3.5 text-muted" />
            <span>حد الساعات:</span>
            <input
              type="number"
              min={12}
              max={84}
              value={maxWeeklyHours}
              onChange={(e) => setMaxWeeklyHours(Number(e.target.value) || 48)}
              className="w-12 bg-transparent text-center font-bold text-ink focus:outline-none"
            />
          </label>

          <button type="button" onClick={handleAutoDistribute} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-muted text-ink text-xs font-medium hover:bg-surface-sunken">
            <Wand2 className="w-3.5 h-3.5" />
            توزيع تلقائي ذكي
          </button>
          <button
            type="button"
            onClick={handleCopyWeekPattern}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-muted text-ink text-xs font-medium hover:bg-surface-sunken"
          >
            <Copy className="w-3.5 h-3.5" />
            نسخ نمط الأسبوع
          </button>
          <button
            type="button"
            onClick={() => setShowSwapBar((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              showSwapBar ? 'bg-primary/10 text-primary' : 'bg-surface-muted text-ink hover:bg-surface-sunken'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            تبديل موظفين
          </button>

          {activeSchedule && activeSchedule.status === 'draft' && (
            <button
              type="button"
              onClick={async () => {
                await routedShifts.updateScheduleStatus(activeSchedule.id, 'approved');
                loadSchedules();
                showNotice('تم اعتماد الجدول.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-success text-white text-xs font-medium hover:bg-success"
            >
              <CheckCircle className="w-3.5 h-3.5" />
              اعتماد الجدول
            </button>
          )}
          {activeSchedule && activeSchedule.status === 'approved' && (
            <button
              type="button"
              onClick={async () => {
                await routedShifts.updateScheduleStatus(activeSchedule.id, 'published');
                loadSchedules();
                showNotice('تم نشر الجدول.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-medium hover:bg-primary"
            >
              <Send className="w-3.5 h-3.5" />
              نشر الجدول
            </button>
          )}
          {activeSchedule && activeSchedule.status !== 'cancelled' && (
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm(`إلغاء الجدول «${activeSchedule.name}»؟ لن يمكن اعتماده أو نشره بعد الإلغاء.`)) return;
                await routedShifts.updateScheduleStatus(activeSchedule.id, 'cancelled');
                loadSchedules();
                showNotice('تم إلغاء الجدول.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-danger-border text-xs font-medium text-danger hover:bg-danger-soft"
            >
              إلغاء الجدول
            </button>
          )}
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line text-xs text-ink-secondary hover:bg-surface-muted">
            <Printer className="w-3.5 h-3.5" />
            طباعة
          </button>
          <button type="button" onClick={handleExportCsv} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line text-xs text-ink-secondary hover:bg-surface-muted">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            تصدير Excel
          </button>
        </div>
      </div>

      {showSwapBar && (
        <div className="bg-primary/5/70 border border-primary/30 rounded-xl p-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-primary">تبديل وردية سريع:</span>
          <select value={swapDate} onChange={(e) => setSwapDate(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-primary/30 bg-white text-xs">
            {dates.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <select value={swapEmpA} onChange={(e) => setSwapEmpA(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-primary/30 bg-white text-xs">
            <option value="">الموظف الأول</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>{emp.name}</option>
            ))}
          </select>
          <select value={swapEmpB} onChange={(e) => setSwapEmpB(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-primary/30 bg-white text-xs">
            <option value="">الموظف الثاني</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>{emp.name}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={!swapEmpA || !swapEmpB || swapEmpA === swapEmpB}
            onClick={handleSwapEmployees}
            className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold disabled:opacity-50"
          >
            تنفيذ التبديل
          </button>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 bg-white p-3 rounded-xl border border-line">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-muted absolute right-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث باسم الموظف أو المسمى الوظيفي..."
            className="w-full pr-9 pl-3 py-1.5 border border-line rounded-lg text-xs"
          />
        </div>
        <select
          value={shiftFilter}
          onChange={(e) => setShiftFilter(e.target.value)}
          className="px-3 py-1.5 border border-line rounded-lg text-xs"
        >
          <option value="ALL">كل الورديات</option>
          <option value="REST">أيام الراحة فقط</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        <div className="text-xs text-muted flex items-center gap-1">
          <Layers className="w-3.5 h-3.5" />
          <span>عرض {filteredEmployees.length} من {employees.length} موظف</span>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-line overflow-x-auto">
        <table className="w-full text-sm text-center">
          <thead className="bg-surface-muted text-ink-secondary border-b border-line">
            <tr>
              <th className="px-4 py-3 text-right">الموظف</th>
              <th className="px-3 py-3 whitespace-nowrap">الساعات</th>
              {dates.map((d) => (
                <th key={d} className="px-3 py-3 whitespace-nowrap text-xs">{d}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filteredEmployees.map((emp) => {
              const totalHrs = employeeHours.get(emp.id) ?? 0;
              const overLimit = totalHrs > maxWeeklyHours && viewMode !== 'monthly';
              return (
                <tr key={emp.id} className="hover:bg-surface-muted">
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="font-medium text-ink">{emp.name}</div>
                    {emp.jobTitle && <div className="text-[11px] text-muted">{emp.jobTitle}</div>}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold ${
                        overLimit ? 'bg-warning-soft text-warning' : 'bg-surface-muted text-ink-secondary'
                      }`}
                    >
                      {overLimit && <AlertTriangle className="w-3 h-3" />}
                      {totalHrs} س
                    </span>
                  </td>
                  {dates.map((d) => {
                    const entry = entries.find((e) => e.employeeId === emp.id && e.workDate === d);
                    const tpl = entry?.shiftId ? templateMap.get(entry.shiftId) : undefined;
                    return (
                      <td key={d} className="px-2 py-2">
                        <div className="flex flex-col items-center gap-1">
                          <select
                            value={entry?.isRest ? 'REST' : entry?.shiftId || ''}
                            onChange={async (e) => {
                              if (!activeSchedule) return;
                              const val = e.target.value;
                              await routedShifts.upsertScheduleEntry({
                                scheduleId: activeSchedule.id,
                                employeeId: emp.id,
                                workDate: d,
                                shiftId: val === 'REST' || !val ? null : val,
                                isRest: val === 'REST',
                                workCenterId: entry?.workCenterId ?? (selectedWorkCenterId || null),
                              });
                              setEntries(getShiftScheduleEntries(db, branchAccess, activeSchedule.id));
                            }}
                            style={
                              tpl && !entry?.isRest
                                ? {
                                    borderColor: ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'][
                                      templates.findIndex((t) => t.id === tpl.id) % 5
                                    ],
                                    backgroundColor: `${
                                      ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'][
                                        templates.findIndex((t) => t.id === tpl.id) % 5
                                      ]
                                    }15`,
                                  }
                                : undefined
                            }
                            className={`px-2 py-1 rounded text-xs border w-full max-w-[110px] ${
                              entry?.isRest
                                ? 'bg-surface-muted text-muted border-line'
                                : entry?.shiftId
                                ? 'text-primary font-medium border-primary/30'
                                : 'bg-white text-muted border-line'
                            }`}
                          >
                            <option value="">-</option>
                            <option value="REST">راحة</option>
                            {templates.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.code || t.name}
                              </option>
                            ))}
                          </select>
                          {entry && !entry.isRest && entry.shiftId && workCenters.length > 0 && (
                            <select
                              value={entry.workCenterId || ''}
                              onChange={async (e) => {
                                if (!activeSchedule) return;
                                await routedShifts.upsertScheduleEntry({
                                  scheduleId: activeSchedule.id,
                                  employeeId: emp.id,
                                  workDate: d,
                                  shiftId: entry.shiftId,
                                  isRest: false,
                                  workCenterId: e.target.value || null,
                                });
                                setEntries(getShiftScheduleEntries(db, branchAccess, activeSchedule.id));
                              }}
                              className="px-1.5 py-0.5 rounded text-[10px] border border-line bg-surface-muted text-ink-secondary w-full max-w-[110px]"
                            >
                              <option value="">بدون مورد</option>
                              {workCenters.map((wc) => (
                                <option key={wc.id} value={wc.id}>{wc.name}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {filteredEmployees.length === 0 && (
              <tr>
                <td colSpan={dates.length + 2} className="px-4 py-8 text-muted">
                  لا توجد توزيعات مطابقة. اضغط على "توزيع تلقائي ذكي" للبدء.
                </td>
              </tr>
            )}
          </tbody>
          {filteredEmployees.length > 0 && (
            <tfoot className="bg-surface-muted border-t border-line text-xs font-bold text-ink-secondary">
              <tr>
                <td className="px-4 py-2.5 text-right">تغطية اليوم (عامل / راحة)</td>
                <td className="px-3 py-2.5">-</td>
                {dates.map((d) => {
                  const cov = dailyCoverage.get(d) ?? { working: 0, rest: 0 };
                  return (
                    <td key={d} className="px-2 py-2.5">
                      <span className={cov.working === 0 ? 'text-danger' : 'text-success'}>
                        {cov.working}
                      </span>
                      <span className="text-muted"> / {cov.rest}</span>
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
};
