import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useDashboardRefresh } from '../../../contexts/DashboardRefreshContext';
import { useDashboardEmbed } from '../../../contexts/DashboardEmbedContext';
import {
  Users, UserCheck, Calendar, Award, AlertCircle, Loader2,
  RefreshCw, HardHat, Clock, UserX, CheckCircle2, Wallet,
  AlertTriangle, FileSignature, UserPlus,
  GraduationCap, ShieldAlert, FileSpreadsheet, Building2, Factory,
  LineChartIcon,
  ListChecks,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useNavigate } from 'react-router-dom';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { ExportService } from '../../../services/shared/ExportService';
import { exportToExcel } from '../../../utils/export/export';
import {
  buildFactoryHrDashboardData,
  type FactoryHrDashboardData,
  type HrAlertRow,
  type HrDetailRow,
} from './hrDashboardData';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(n);
const fmtMoney = (n: number) => `${fmt(Math.round(n))} ج.م`;
const fmtHours = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}س ${m}د` : `${m}د`;
};

const ALERT_ICONS: Record<string, React.ElementType> = {
  contract: FileSignature,
  attendance: Clock,
  leave: Calendar,
  shift: HardHat,
  training: GraduationCap,
  hiring: UserPlus,
  payroll: Wallet,
  hse: ShieldAlert,
};
const ALERT_TONES: Record<string, string> = {
  contract: 'border-warning bg-warning-soft text-warning',
  attendance: 'border-danger bg-danger-soft text-danger',
  leave: 'border-primary bg-accent-soft text-primary',
  shift: 'border-danger bg-danger-soft text-danger',
  training: 'border-warning bg-warning-soft text-warning',
  hiring: 'border-primary bg-accent-soft text-primary',
  payroll: 'border-warning bg-warning-soft text-warning',
  hse: 'border-danger bg-danger-soft text-danger',
};


function KpiCard({ label, value, sub, icon: Icon, tone, onClick }: {
  label: string; value: string; sub?: string;
  icon: React.ElementType; tone: 'default' | 'success' | 'danger' | 'warning';
  onClick?: () => void;
}) {
  const toneClasses = {
    default: 'text-ink',
    success: 'text-success',
    danger: 'text-danger',
    warning: 'text-warning',
  }[tone];
  return (
    <button
      onClick={onClick}
      className="bg-surface rounded-2xl border border-line p-4 text-right hover:border-accent-border hover:shadow-md transition-all flex flex-col gap-2"
    >
      <div className="flex items-center justify-between">
        <Icon className={`w-5 h-5 ${toneClasses}`} />
        <span className="text-[10px] font-bold text-muted">عرض التفاصيل</span>
      </div>
      <p className={`text-2xl font-black ${toneClasses}`}>{value}</p>
      <p className="text-xs font-bold text-ink-secondary">{label}</p>
      {sub && <p className="text-[11px] text-muted">{sub}</p>}
    </button>
  );
}

function ChartCard({ title, icon: Icon, children, action }: {
  title: string; icon: React.ElementType; children: React.ReactNode; action?: React.ReactNode;
}) {
  return (
    <div className="bg-surface rounded-2xl border border-line p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Icon className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-black text-ink">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

function NamedCountChart({ data, color = 'bg-primary' }: { data: { name: string; count: number }[]; color?: string }) {
  const max = Math.max(...data.map(d => d.count), 1);
  if (data.length === 0) return <p className="text-xs text-muted text-center py-6">لا توجد بيانات</p>;
  return (
    <div className="space-y-2.5 max-h-64 overflow-y-auto">
      {data.slice(0, 12).map((d, i) => (
        <div key={d.name} className="flex items-center gap-3">
          <span className="text-xs text-ink-secondary w-28 shrink-0 font-medium truncate">{d.name}</span>
          <div className="flex-1 bg-surface-sunken rounded-full h-3.5 overflow-hidden">
            <div className={`h-full rounded-full ${color} transition-all duration-700`} style={{ width: `${Math.max((d.count / max) * 100, 4)}%` }} />
          </div>
          <span className="text-xs font-black text-ink w-8 text-center">{d.count}</span>
        </div>
      ))}
    </div>
  );
}

function DetailModal({ title, rows, onClose }: { title: string; rows: HrDetailRow[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onClick={onClose}>
      <div className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-lg max-h-[70vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <h3 className="text-sm font-black text-ink">{title}</h3>
          <button onClick={onClose} className="text-muted hover:text-ink text-lg leading-none">✕</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-1.5">
          {rows.length === 0 ? (
            <p className="text-xs text-muted text-center py-8">لا توجد بيانات</p>
          ) : rows.map((row, i) => (
            <div key={i} className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-surface-muted border border-line">
              <span className="text-xs font-bold text-ink truncate">{row.title}</span>
              <span className="text-[11px] text-muted shrink-0">{row.sub}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const HrDashboardPage: React.FC = () => {
  const refreshToken = useDashboardRefresh()?.refreshToken;
  const embedded = useDashboardEmbed();
  const initialRef = useRef(true);
  const navigate = useNavigate();
  const user = AuthService.getCurrentUser();
  const canViewFinancials = PermissionService.canAny(user, [
    'employees.financials.view', 'employees.payroll.view',
    'employees.payroll.manage', 'employees.payroll.approve',
  ]);
  const exportPermission = ['employees.view', 'hr.dashboard.view']
    .find((perm) => ExportService.canExport(perm)) ?? null;
  const [data, setData] = useState<FactoryHrDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ title: string; rows: HrDetailRow[] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await buildFactoryHrDashboardData(canViewFinancials));
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل لوحة الموارد البشرية.');
    } finally {
      setLoading(false);
    }
  }, [canViewFinancials]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (refreshToken === undefined) return;
    if (initialRef.current) { initialRef.current = false; return; }
    load();
  }, [refreshToken, load]);

  const openDetail = (key: string, title: string) => {
    if (!data) return;
    const source = key === 'contracts' ? data.detailContracts
      : key === 'vacancies' ? data.detailJobs
      : data.detailEmployees[key] ?? [];
    setDetail({ title, rows: source });
  };

  const exportExcel = () => {
    if (!data || !exportPermission) return;
    const k = data.kpis;
    exportToExcel({
      title: 'لوحة تحكم الموارد البشرية - المصانع',
      subtitle: `حتى تاريخ ${data.today}`,
      fileName: `hr-dashboard-${data.today}`,
      permission: exportPermission,
      columns: [{ key: 'label', label: 'المؤشر' }, { key: 'value', label: 'القيمة' }],
      rows: [
        { label: 'إجمالي العاملين', value: k.totalWorkers },
        { label: 'العمالة النشطة', value: k.activeWorkers },
        { label: 'الحضور اليوم', value: k.todayPresent },
        { label: 'الغياب اليوم', value: k.todayAbsent },
        { label: 'التأخير اليوم', value: k.todayLate },
        { label: 'في إجازة', value: k.onLeave },
        { label: 'العمل الإضافي اليوم (دقيقة)', value: k.overtimeTodayMinutes },
        { label: 'العمل الإضافي هذا الشهر (دقيقة)', value: k.overtimeMonthMinutes },
        { label: 'شواغر الوظائف', value: k.openVacancies },
        { label: 'إجمالي الرواتب الشهرية', value: k.totalMonthlySalary ?? '' },
        { label: 'عقود تنتهي خلال 30 يومًا', value: k.expiringContracts },
      ],
      kpis: [
        { label: 'إجمالي العاملين', value: fmt(k.totalWorkers) },
        { label: 'الحضور اليوم', value: `${fmt(k.todayPresent)} / الغياب ${fmt(k.todayAbsent)} / التأخير ${fmt(k.todayLate)}` },
        { label: 'في إجازة', value: fmt(k.onLeave) },
        { label: 'العمل الإضافي اليوم', value: fmtHours(k.overtimeTodayMinutes) },
        { label: 'شواغر الوظائف', value: fmt(k.openVacancies) },
        { label: 'عقود تنتهي خلال 30 يوم', value: fmt(k.expiringContracts) },
        ...(k.totalMonthlySalary != null ? [{ label: 'إجمالي الرواتب الشهرية', value: fmtMoney(k.totalMonthlySalary) }] : []),
      ],
      sheets: [
        {
          name: 'التنبيهات',
          columns: [{ key: 'title', label: 'التنبيه' }, { key: 'detail', label: 'التفاصيل' }, { key: 'count', label: 'العدد' }],
          rows: data.alerts.map(a => ({ title: a.title, detail: a.detail, count: a.count })),
        },
        {
          name: 'العاملون حسب القسم',
          columns: [{ key: 'name', label: 'القسم' }, { key: 'count', label: 'العاملون' }],
          rows: data.byDepartment.map(r => ({ ...r })),
        },
        {
          name: 'العاملون حسب نوع الوظيفة',
          columns: [{ key: 'name', label: 'نوع الوظيفة' }, { key: 'count', label: 'العاملون' }],
          rows: data.byJobTitle.map(r => ({ ...r })),
        },
        {
          name: 'العمالة حسب المصنع وخط الإنتاج',
          columns: [{ key: 'name', label: 'المصنع / خط الإنتاج' }, { key: 'count', label: 'العاملون' }],
          rows: [
            ...data.byFactory.map(r => ({ name: `مصنع: ${r.name}`, count: r.count })),
            ...data.byProductionLine.map(r => ({ name: `خط: ${r.name}`, count: r.count })),
          ].map(r => ({ ...r })),
        },
        {
          name: 'الحضور والغياب الشهري',
          columns: [{ key: 'label', label: 'الشهر' }, { key: 'present', label: 'الحاضرون' }, { key: 'absent', label: 'الغائبون' }, { key: 'rate', label: 'معدل الحضور %' }],
          rows: data.monthlyAttendance.map(r => ({ ...r })),
        },
        {
          name: 'دوران العمالة',
          columns: [{ key: 'month', label: 'الشهر' }, { key: 'hires', label: 'تعيينات' }, { key: 'terms', label: 'إنهاءات' }, { key: 'rate', label: 'معدل الدوران %' }],
          rows: data.turnover.map(r => ({ ...r })),
        },
        ...(data.payrollByDepartment.length ? [{
          name: 'تكلفة الرواتب حسب الإدارة',
          columns: [{ key: 'name', label: 'الإدارة' }, { key: 'gross', label: 'الإجمالي' }, { key: 'net', label: 'الصافي' }, { key: 'employees', label: 'العاملون' }],
          rows: data.payrollByDepartment.map(r => ({ ...r })),
        }] : []),
        {
          name: 'العمل الإضافي حسب القسم',
          columns: [{ key: 'name', label: 'القسم' }, { key: 'minutes', label: 'الدقائق' }, { key: 'employees', label: 'العاملون' }],
          rows: data.overtimeByDepartment.map(r => ({ ...r })),
        },
        {
          name: 'المطلوب مقابل الموجود',
          columns: [{ key: 'name', label: 'القسم' }, { key: 'planned', label: 'المخطط' }, { key: 'actual', label: 'الفعلي' }],
          rows: data.headcountComparison.map(r => ({ ...r })),
        },
      ],
    });
  };

  const headerActions = (compact: boolean) => (
    <div className={`flex flex-wrap items-center gap-2 ${compact ? '' : ''}`}>
      {exportPermission && (
        <button onClick={exportExcel} className="text-xs font-bold px-3 py-2 rounded-lg flex items-center gap-1.5 transition border text-primary bg-accent-soft hover:bg-accent-soft border-accent-border" title="تصدير Excel">
          <FileSpreadsheet className="w-3.5 h-3.5" /> <span className={compact ? 'hidden xl:inline' : ''}>تصدير Excel</span>
        </button>
      )}
      <button onClick={load} className="p-2 hover:bg-surface-sunken rounded-lg transition" title="تحديث البيانات">
        <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-end gap-2 px-4 pt-3 flex-shrink-0">
          {headerActions(true)}
        </div>
      ) : (
        <div className="bg-surface px-6 pt-4 flex-shrink-0">
          <PageHeader
            icon={<HardHat className="h-5 w-5" />}
            title="لوحة الموارد البشرية"
            description="مؤشرات العمالة والحضور والرواتب والتشغيل — مخصصة لإدارة المصانع"
            actions={headerActions(false)}
          />
        </div>
      )}

      {error && (
        <div className="mx-6 mt-3 px-4 py-3 bg-danger-soft border border-danger-border rounded-xl text-danger text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-success" />
        </div>
      ) : data ? (
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* KPIs — كل بطاقة تفتح قائمة التفاصيل */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <KpiCard label="إجمالي العاملين" value={fmt(data.kpis.totalWorkers)} sub="إجمالي القوى العاملة" icon={Users} tone="default"
              onClick={() => openDetail('total', 'إجمالي العاملين')} />
            <KpiCard label="العمالة النشطة" value={fmt(data.kpis.activeWorkers)} sub="على رأس العمل" icon={UserCheck} tone="success"
              onClick={() => openDetail('active', 'العمالة النشطة')} />
            <KpiCard label="الحضور اليوم" value={fmt(data.kpis.todayPresent)} sub={`${fmt(data.kpis.todayAbsent)} غائب • ${fmt(data.kpis.todayLate)} متأخر`} icon={CheckCircle2} tone="default"
              onClick={() => openDetail('present', 'حضور اليوم')} />
            <KpiCard label="الغياب اليوم" value={fmt(data.kpis.todayAbsent)} sub="حالات الغياب المسجلة" icon={UserX} tone="danger"
              onClick={() => openDetail('absent', 'غياب اليوم')} />
            <KpiCard label="التأخير" value={fmt(data.kpis.todayLate)} sub="حالات التأخير اليوم" icon={Clock} tone="warning"
              onClick={() => openDetail('late', 'التأخير اليوم')} />
            <KpiCard label="الإجازات" value={fmt(data.kpis.onLeave)} sub="موظفون في إجازة" icon={Calendar} tone="warning"
              onClick={() => openDetail('onLeave', 'الموظفون في إجازة')} />
            <KpiCard label="العمل الإضافي" value={fmtHours(data.kpis.overtimeTodayMinutes)} sub={`اليوم • ${fmtHours(data.kpis.overtimeMonthMinutes)} هذا الشهر`} icon={Award} tone="default"
              onClick={() => openDetail('overtime', 'العمل الإضافي اليوم')} />
            <KpiCard label="شواغر الوظائف" value={fmt(data.kpis.openVacancies)} sub="وظائف مطلوب تعيينها" icon={UserPlus} tone="default"
              onClick={() => openDetail('vacancies', 'شواغر الوظائف')} />
            {data.kpis.totalMonthlySalary != null && (
              <KpiCard label="إجمالي الرواتب" value={fmtMoney(data.kpis.totalMonthlySalary)} sub="تكلفة الرواتب الشهرية" icon={Wallet} tone="success"
                onClick={() => openDetail('payroll', 'تفاصيل الرواتب الشهرية')} />
            )}
            <KpiCard label="العقود المنتهية" value={fmt(data.kpis.expiringContracts)} sub="تنتهي خلال 30 يومًا" icon={FileSignature} tone={data.kpis.expiringContracts > 0 ? 'danger' : 'default'}
              onClick={() => openDetail('contracts', 'العقود التي تقترب من الانتهاء')} />
          </div>

          {/* التنبيهات */}
          {data.alerts.length > 0 && (
            <div className="bg-surface rounded-2xl border border-line p-5">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle className="w-4 h-4 text-warning" />
                <h3 className="text-sm font-black text-ink">التنبيهات</h3>
                <span className="text-xs bg-warning-soft text-warning border border-warning-border px-2 py-0.5 rounded-full font-bold">{data.alerts.length}</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {data.alerts.map(alert => {
                  const Icon = ALERT_ICONS[alert.kind] ?? AlertTriangle;
                  const tone = ALERT_TONES[alert.kind] ?? 'border-line bg-surface-muted text-ink';
                  return (
                    <button
                      key={alert.id}
                      onClick={() => navigate(alert.to)}
                      className={`flex items-center gap-3 p-3 rounded-xl border text-right hover:shadow-sm transition ${tone}`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-black">{alert.title}</p>
                        <p className="text-[11px] opacity-80 truncate">{alert.detail}</p>
                      </div>
                      <span className="text-sm font-black shrink-0">{alert.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* الرسوم البيانية */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard title="توزيع العاملين حسب الإدارة والقسم" icon={Building2}>
              <NamedCountChart data={data.byDepartment} color="bg-primary" />
            </ChartCard>
            <ChartCard title="توزيع العاملين حسب نوع الوظيفة" icon={Users}>
              <NamedCountChart data={data.byJobTitle} color="bg-success" />
            </ChartCard>
            <ChartCard title="العمالة حسب المصنع وخط الإنتاج" icon={Factory}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] font-bold text-muted mb-2">حسب المصنع (الفرع)</p>
                  <NamedCountChart data={data.byFactory} color="bg-primary" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-muted mb-2">حسب خط الإنتاج</p>
                  {data.byProductionLine.length === 0 ? (
                    <p className="text-xs text-muted text-center py-6">لا توجد خطوط إنتاج أو حركات عمالة هذا الشهر</p>
                  ) : (
                    <NamedCountChart data={data.byProductionLine} color="bg-warning" />
                  )}
                </div>
              </div>
            </ChartCard>
            <ChartCard title="معدل الحضور والغياب شهريًا" icon={LineChartIcon}>
              {data.monthlyAttendance.every(m => m.present + m.absent === 0) ? (
                <p className="text-xs text-muted text-center py-6">لا توجد بيانات حضور للشهور الأخيرة</p>
              ) : (
                <ResponsiveContainer width="100%" height={220} minWidth={0} initialDimension={{ width: 600, height: 220 }}>
                  <BarChart data={data.monthlyAttendance} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="present" name="الحاضرون" fill="#16a34a" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="absent" name="الغائبون" fill="#dc2626" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
              <div className="flex gap-4 mt-2 text-[11px] text-muted">
                {data.monthlyAttendance.slice(-3).map(m => (
                  <span key={m.label}>معدل حضور {m.label}: <b className="text-ink">{m.rate}%</b></span>
                ))}
              </div>
            </ChartCard>
            <ChartCard title="معدل دوران العمالة" icon={RefreshCw}>
              {data.turnover.every(t => t.hires + t.terms === 0) ? (
                <p className="text-xs text-muted text-center py-6">لا توجد حركات تعيين أو إنهاء مؤخراً</p>
              ) : (
                <ResponsiveContainer width="100%" height={220} minWidth={0} initialDimension={{ width: 600, height: 220 }}>
                  <BarChart data={data.turnover} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="hires" name="تعيينات" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="terms" name="إنهاءات" fill="#d97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
            {data.payrollByDepartment.length > 0 && (
              <ChartCard title="تكلفة الرواتب حسب الإدارة" icon={Wallet}>
                <ResponsiveContainer width="100%" height={220} minWidth={0} initialDimension={{ width: 600, height: 220 }}>
                  <BarChart data={data.payrollByDepartment} layout="vertical" margin={{ top: 5, right: 20, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => fmt(v)} />
                    <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: any) => fmtMoney(Number(v))} />
                    <Bar dataKey="gross" name="إجمالي الرواتب" fill="#16a34a" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            )}
            <ChartCard title="ساعات العمل الإضافي حسب القسم" icon={Award}>
              {data.overtimeByDepartment.length === 0 ? (
                <p className="text-xs text-muted text-center py-6">لا توجد ساعات إضافية هذا الشهر</p>
              ) : (
                <div className="space-y-2.5 max-h-56 overflow-y-auto">
                  {data.overtimeByDepartment.map(d => {
                    const max = Math.max(...data.overtimeByDepartment.map(x => x.minutes), 1);
                    return (
                      <div key={d.name} className="flex items-center gap-3">
                        <span className="text-xs text-ink-secondary w-28 shrink-0 font-medium truncate">{d.name}</span>
                        <div className="flex-1 bg-surface-sunken rounded-full h-3.5 overflow-hidden">
                          <div className="h-full rounded-full bg-warning transition-all duration-700" style={{ width: `${Math.max((d.minutes / max) * 100, 4)}%` }} />
                        </div>
                        <span className="text-xs font-black text-ink w-20 text-left">{fmtHours(d.minutes)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </ChartCard>
            <ChartCard title="العمالة المطلوبة مقابل الموجودة" icon={ListChecks}>
              {data.headcountComparison.length === 0 ? (
                <p className="text-xs text-muted text-center py-6">لا توجد خطط قوى عاملة معتمدة لهذا الشهر</p>
              ) : (
                <ResponsiveContainer width="100%" height={220} minWidth={0} initialDimension={{ width: 600, height: 220 }}>
                  <BarChart data={data.headcountComparison} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={50} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="planned" name="المخطط" fill="#7c3aed" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="actual" name="الفعلي" fill="#0891b2" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </div>
      ) : null}

      {detail && <DetailModal title={detail.title} rows={detail.rows} onClose={() => setDetail(null)} />}
    </div>
  );
};

