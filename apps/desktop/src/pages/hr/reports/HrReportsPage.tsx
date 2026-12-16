import React, { useEffect, useState } from 'react';
import { PageHeader } from '../../../components/ui/PageHeader';
import {
  BarChart3, BookmarkPlus, CalendarClock, Download, Filter, Printer, RefreshCw,
} from 'lucide-react';
import {
  HrReportsService, REPORT_DEFINITIONS, REPORT_GROUPS,
  ReportFilters, ReportGroupId, ReportPreset, ReportResult, ReportSchedule,
} from '../../../services/domains/hr/HrReportsService';
import { createRoutedHrReportsService } from '../../../services/domains/hr/hrLanOps';

const routedHrReportsService = createRoutedHrReportsService();

export const HrReportsPage: React.FC = () => {
  const [activeGroup, setActiveGroup] = useState<ReportGroupId>('employees');
  const [selectedReportId, setSelectedReportId] = useState<string>('emp_all');
  const [filters, setFilters] = useState<ReportFilters>({
    dateFrom: new Date().toISOString().slice(0, 7) + '-01',
    dateTo: new Date().toISOString().slice(0, 10),
    factory: '',
    department: '',
    jobTitle: '',
    groupBy: '',
    sortBy: '',
  });
  const [result, setResult] = useState<ReportResult | null>(null);
  const [presets, setPresets] = useState<ReportPreset[]>([]);
  const [schedules, setSchedules] = useState<ReportSchedule[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const groupReports = REPORT_DEFINITIONS.filter((r) => r.group === activeGroup);
  const selectedReport = REPORT_DEFINITIONS.find((r) => r.id === selectedReportId) || groupReports[0];

  const loadMeta = () => {
    try {
      setPresets(HrReportsService.getPresets());
      setSchedules(HrReportsService.getSchedules());
    } catch {
      // ignore if permissions restricted
    }
  };

  const run = async (repId = selectedReportId) => {
    setError(null);
    try {
      setResult(HrReportsService.runReport(repId, filters));
    } catch (e: any) {
      setError(e?.message || 'تعذر تشغيل التقرير.');
    }
  };

  useEffect(() => {
    loadMeta();
    run('emp_all');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const exportCsv = () => {
    if (!result || result.rows.length === 0) return;
    const header = result.columns.map((c) => c.label).join(',');
    const body = result.rows.map((r) => result.columns.map((c) => `"${String(r[c.key] ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + header + '\n' + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedReportId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice('تم تصدير التقرير بصيغة Excel/CSV.');
  };

  const savePreset = async () => {
    const name = window.prompt('اسم إعداد التقرير المحفوظ:');
    if (!name?.trim()) return;
    await routedHrReportsService.savePreset(selectedReportId, name.trim(), filters);
    loadMeta();
    setNotice('تم حفظ إعداد التقرير.');
  };

  const scheduleReport = async () => {
    const recipients = window.prompt('البريد الإلكتروني أو المستلمون:', 'hr@factory.com');
    if (!recipients?.trim()) return;
    await routedHrReportsService.createSchedule(selectedReportId, selectedReport?.title || selectedReportId, 'MONTHLY', recipients.trim(), new Date().toISOString().slice(0, 10));
    loadMeta();
    setNotice('تمت جدولة التقرير الدوري.');
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-surface-muted text-ink" dir="rtl">
      <div className="border-b border-line bg-surface px-6 pt-4">
        <PageHeader
          icon={<BarChart3 className="h-5 w-5" />}
          title="مركز التقارير والتحليلات (HR Reports)"
          description="تقارير العاملين، الحضور، الرواتب، الأداء والتوظيف، وتكلفة العمالة الصناعية"
        />
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-4">
        {error && <div className="rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-xs font-bold text-danger">{error}</div>}
        {notice && <div className="rounded-xl border border-success-border bg-success-soft px-4 py-2.5 text-xs font-bold text-success">{notice}</div>}

        {/* Group Tabs */}
        <div className="flex flex-wrap gap-2">
          {REPORT_GROUPS.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                setActiveGroup(g.id);
                const first = REPORT_DEFINITIONS.find((r) => r.group === g.id);
                if (first) { setSelectedReportId(first.id); run(first.id); }
              }}
              className={`rounded-lg px-3 py-2 text-xs font-bold transition ${activeGroup === g.id ? 'bg-primary text-white' : 'border border-line bg-surface text-ink hover:bg-surface-muted'}`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_1fr]">
          {/* Reports List */}
          <div className="rounded-xl border border-line bg-surface p-3 space-y-1.5 h-fit">
            <h3 className="px-2 py-1 text-xs font-black text-muted">التقارير المتاحة ({groupReports.length})</h3>
            {groupReports.map((rep) => (
              <button
                key={rep.id}
                onClick={() => { setSelectedReportId(rep.id); run(rep.id); }}
                className={`w-full text-start rounded-lg px-3 py-2 text-xs transition ${selectedReportId === rep.id ? 'bg-primary/10 font-black text-primary' : 'hover:bg-surface-muted text-ink'}`}
              >
                <div>{rep.title}</div>
                <div className="text-[10px] text-muted font-normal">{rep.description}</div>
              </button>
            ))}
          </div>

          {/* Filters + Results */}
          <div className="space-y-4">
            {/* Filters Bar */}
            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black flex items-center gap-1.5"><Filter className="h-3.5 w-3.5" /> أدوات التصفية والإعداد</h3>
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => run()} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white"><RefreshCw className="h-3.5 w-3.5" /> عرض التفاصيل</button>
                  <button onClick={() => window.print()} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-bold hover:bg-surface-muted"><Printer className="h-3.5 w-3.5" /> طباعة PDF</button>
                  <button onClick={exportCsv} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-bold hover:bg-surface-muted"><Download className="h-3.5 w-3.5" /> تصدير Excel</button>
                  <button onClick={savePreset} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-bold hover:bg-surface-muted"><BookmarkPlus className="h-3.5 w-3.5" /> حفظ الإعداد</button>
                  <button onClick={scheduleReport} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-bold hover:bg-surface-muted"><CalendarClock className="h-3.5 w-3.5" /> جدولة دوري</button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                <input type="date" value={filters.dateFrom || ''} onChange={(e) => setFilters((p) => ({ ...p, dateFrom: e.target.value }))} className="rounded-lg border border-line px-2.5 py-1.5 text-xs" title="من تاريخ" />
                <input type="date" value={filters.dateTo || ''} onChange={(e) => setFilters((p) => ({ ...p, dateTo: e.target.value }))} className="rounded-lg border border-line px-2.5 py-1.5 text-xs" title="إلى تاريخ" />
                <input value={filters.factory || ''} onChange={(e) => setFilters((p) => ({ ...p, factory: e.target.value }))} placeholder="المصنع..." className="rounded-lg border border-line px-2.5 py-1.5 text-xs" />
                <input value={filters.department || ''} onChange={(e) => setFilters((p) => ({ ...p, department: e.target.value }))} placeholder="الإدارة / القسم..." className="rounded-lg border border-line px-2.5 py-1.5 text-xs" />
                <input value={filters.jobTitle || ''} onChange={(e) => setFilters((p) => ({ ...p, jobTitle: e.target.value }))} placeholder="الوظيفة..." className="rounded-lg border border-line px-2.5 py-1.5 text-xs" />
                <select value={filters.groupBy || ''} onChange={(e) => setFilters((p) => ({ ...p, groupBy: e.target.value }))} className="rounded-lg border border-line px-2.5 py-1.5 text-xs">
                  <option value="">بدون تجميع</option>
                  <option value="department">تجميع بالإدارة</option>
                  <option value="factory">تجميع بالمصنع</option>
                  <option value="jobTitle">تجميع بالوظيفة</option>
                </select>
              </div>
            </div>

            {/* Summary KPIs */}
            {result && result.summary.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {result.summary.map((s, i) => (
                  <div key={i} className="rounded-xl border border-line bg-surface p-3">
                    <div className="text-[10px] font-bold text-muted">{s.label}</div>
                    <div className="mt-1 text-sm font-black">{s.value}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Results Table */}
            {result && (
              <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-line bg-surface-muted">
                      {result.columns.map((col) => (
                        <th key={col.key} className="px-3 py-2.5 text-start font-black text-muted">{col.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.length === 0 ? (
                      <tr><td colSpan={result.columns.length} className="py-10 text-center text-muted">لا توجد بيانات مطابقة.</td></tr>
                    ) : (
                      result.rows.map((row, idx) => (
                        <tr key={idx} className="border-b border-line last:border-0 hover:bg-surface-muted/50">
                          {result.columns.map((col) => (
                            <td key={col.key} className="px-3 py-2">{row[col.key]}</td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Presets & Schedules */}
            {(presets.length > 0 || schedules.length > 0) && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {presets.length > 0 && (
                  <div className="rounded-xl border border-line bg-surface p-3 space-y-1.5">
                    <h4 className="text-xs font-black">الإعدادات المحفوظة ({presets.length})</h4>
                    {presets.map((p) => (
                      <div key={p.id} className="flex items-center justify-between text-[11px] bg-surface-muted rounded px-2.5 py-1.5">
                        <span className="font-bold">{p.name}</span>
                        <button onClick={() => { setSelectedReportId(p.reportId); setFilters(p.filters); run(p.reportId); }} className="text-primary font-bold">تشغيل</button>
                      </div>
                    ))}
                  </div>
                )}
                {schedules.length > 0 && (
                  <div className="rounded-xl border border-line bg-surface p-3 space-y-1.5">
                    <h4 className="text-xs font-black">التقارير المجدولة ({schedules.length})</h4>
                    {schedules.map((s) => (
                      <div key={s.id} className="flex items-center justify-between text-[11px] bg-surface-muted rounded px-2.5 py-1.5">
                        <span className="font-bold">{s.reportTitle}</span>
                        <span className="text-muted">{s.frequency} • {s.recipients}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default HrReportsPage;
