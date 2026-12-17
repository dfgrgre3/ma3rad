import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  BellRing,
  Boxes,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  Cog,
  Factory,
  Gauge,
  GitBranch,
  Layers,
  ListChecks,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  ShieldAlert,
  Timer,
  TrendingDown,
  Users,
  Warehouse,
  Wrench,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { buttonClass } from '../../../components/ui/Button';
import { EmptyState, ErrorState, LoadingState } from '../../../components/ui/StateViews';
import {
  FactoryOperationsService,
  type FactoryAlert,
  type FactoryAlertCategory,
  type FactoryAlertSeverity,
  type FactoryPlantProfile,
  type FactoryPlantSummary,
  type FactoryTrendPoint,
} from '../../../services/domains/operations/FactoryOperationsService';
import { localDateString } from '../../../utils/shared/date';
import { FactoryProfileService, type FactoryProfileExtras } from '../../../services/domains/organization/FactoryProfileService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { AuthService } from '../../../services/domains/auth/AuthService';

/* ------------------------------------------------------------------ *
 *  التنسيقات والأرقام — عربية بالكامل
 * ------------------------------------------------------------------ */

const NF0 = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 });
const NF1 = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 1 });

const toNum = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const fmtNum = (value: unknown): string => {
  const n = toNum(value);
  return n === null ? '—' : NF0.format(n);
};

const fmtDec = (value: unknown): string => {
  const n = toNum(value);
  return n === null ? '—' : NF1.format(n);
};

const fmtPct = (value: unknown): string => {
  const n = toNum(value);
  return n === null ? '—' : `${NF1.format(n)}%`;
};

const fmtMoney = (value: unknown): string => {
  const n = toNum(value);
  return n === null ? '—' : `${NF1.format(n)} ج.م`;
};

const fmtMinutes = (value: unknown): string => {
  const n = toNum(value);
  return n === null ? '—' : `${NF0.format(n)} د`;
};

const datePart = (value: string | null | undefined): string => {
  if (!value) return '';
  const raw = String(value).trim();
  if (!raw) return '';
  const match = raw.match(/^\d{4}-\d{2}-\d{2}/);
  if (match) return match[0];
  const parsed = new Date(raw.replace(' ', 'T'));
  return Number.isNaN(parsed.getTime()) ? raw : localDateString(parsed);
};

const fmtDate = (value: string | null | undefined): string => datePart(value) || '—';

const fmtTime = (value: string | null | undefined): string => {
  if (!value) return '—';
  const raw = String(value).trim();
  const clock = raw.match(/^(\d{1,2}:\d{2})/);
  if (clock) return clock[1];
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw || '—';
  return parsed.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
};

/* ------------------------------------------------------------------ *
 *  خرائط الحالات
 * ------------------------------------------------------------------ */

const ORDER_STATUS: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-sunken text-ink-secondary' },
  PLANNED: { label: 'مخطط', cls: 'bg-surface-sunken text-ink-secondary' },
  RELEASED: { label: 'مُفرج', cls: 'bg-accent-soft text-primary' },
  IN_PROGRESS: { label: 'قيد التنفيذ', cls: 'bg-warning-soft text-warning' },
  ON_HOLD: { label: 'موقوف', cls: 'bg-warning-soft text-warning' },
  COMPLETED: { label: 'مكتمل', cls: 'bg-success-soft text-success' },
  CANCELLED: { label: 'ملغي', cls: 'bg-danger-soft text-danger' },
};

const ORDER_STATUS_FALLBACK = { label: 'غير محدد', cls: 'bg-surface-sunken text-muted' };

const PRIORITY_LABEL: Record<string, string> = {
  URGENT: 'عاجلة',
  HIGH: 'مرتفعة',
  MEDIUM: 'متوسطة',
  LOW: 'منخفضة',
  NORMAL: 'عادية',
};

const PRIORITY_CLS: Record<string, string> = {
  URGENT: 'text-danger',
  HIGH: 'text-warning',
  MEDIUM: 'text-primary',
  LOW: 'text-muted',
  NORMAL: 'text-ink-secondary',
};

const MACHINE_STATUS: Record<string, { label: string; badge: string; dot: string }> = {
  RUNNING: { label: 'تعمل', badge: 'bg-success-soft text-success', dot: 'bg-success' },
  IDLE: { label: 'جاهزة', badge: 'bg-surface-sunken text-ink-secondary', dot: 'bg-muted' },
  STOPPED: { label: 'متوقفة', badge: 'bg-warning-soft text-warning', dot: 'bg-warning' },
  BREAKDOWN: { label: 'عطل', badge: 'bg-danger-soft text-danger', dot: 'bg-danger' },
  MAINTENANCE: { label: 'صيانة', badge: 'bg-accent-soft text-primary', dot: 'bg-primary' },
  OFFLINE: { label: 'منقطع', badge: 'bg-surface-sunken text-muted', dot: 'bg-muted' },
};

const MACHINE_STATUS_UNKNOWN = { label: 'بدون بيانات', badge: 'bg-surface-sunken text-muted', dot: 'bg-muted' };

const SEVERITY_META: Record<FactoryAlertSeverity, { label: string; badge: string; bar: string; icon: React.ReactNode }> = {
  CRITICAL: {
    label: 'حرج',
    badge: 'bg-danger-soft text-danger',
    bar: 'bg-danger',
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
  },
  WARNING: {
    label: 'تحذير',
    badge: 'bg-warning-soft text-warning',
    bar: 'bg-warning',
    icon: <Timer className="h-3.5 w-3.5" />,
  },
  INFO: {
    label: 'معلومة',
    badge: 'bg-accent-soft text-primary',
    bar: 'bg-primary',
    icon: <Activity className="h-3.5 w-3.5" />,
  },
};

const CATEGORY_LABEL: Record<FactoryAlertCategory, string> = {
  ORDERS: 'أوامر الإنتاج',
  MATERIALS: 'الخامات',
  QUALITY: 'الجودة',
  MAINTENANCE: 'الصيانة',
  HSE: 'السلامة والصحة',
  CAPACITY: 'الطاقة الإنتاجية',
  DOWNTIME: 'التوقفات',
};

/* ------------------------------------------------------------------ *
 *  مكوّنات محلية مساعدة
 * ------------------------------------------------------------------ */

const Panel: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, icon, action, children, className = '' }) => (
  <section className={`overflow-hidden rounded-2xl border border-line bg-surface shadow-sm ${className}`}>
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-sunken/60 px-4 py-2.5">
      <div className="flex items-center gap-2">
        {icon}
        <h2 className="text-xs font-extrabold text-ink">{title}</h2>
        {subtitle && <span className="text-[11px] text-muted">{subtitle}</span>}
      </div>
      {action}
    </header>
    <div>{children}</div>
  </section>
);

type Tone = 'default' | 'primary' | 'warning' | 'danger' | 'success';

const TONE_VALUE: Record<Tone, string> = {
  default: 'text-ink',
  primary: 'text-primary',
  warning: 'text-warning',
  danger: 'text-danger',
  success: 'text-success',
};

const KpiTile: React.FC<{
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  subtitle?: string;
  tone?: Tone;
}> = ({ label, value, icon, subtitle, tone = 'default' }) => (
  <div className="rounded-xl border border-line bg-surface p-3 shadow-sm">
    <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
      <span className="font-semibold">{label}</span>
      {icon}
    </div>
    <div className={`mt-1.5 text-xl font-black ${TONE_VALUE[tone]}`}>{value}</div>
    {subtitle && <div className="mt-0.5 text-[10px] text-muted">{subtitle}</div>}
  </div>
);

const MiniStat: React.FC<{ label: string; value: React.ReactNode; icon: React.ReactNode; tone?: Tone }> = ({
  label,
  value,
  icon,
  tone = 'default',
}) => (
  <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 shadow-sm">
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-muted">
      {icon}
      {label}
    </span>
    <span className={`text-sm font-black ${TONE_VALUE[tone]}`}>{value}</span>
  </div>
);

const UtilizationBar: React.FC<{ value: number | null }> = ({ value }) => {
  const n = toNum(value);
  const clamped = n === null ? null : Math.max(0, Math.min(100, n));
  const color = clamped === null ? 'bg-muted' : clamped >= 85 ? 'bg-danger' : clamped >= 65 ? 'bg-warning' : 'bg-success';
  return (
    <div className="flex items-center gap-2" title={clamped === null ? 'لا تتوفر بيانات استخدام' : `الاستخدام ${fmtPct(clamped)}`}>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-sunken" aria-hidden="true">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${clamped ?? 0}%` }} />
      </div>
      <span className={`text-[11px] font-bold ${clamped === null ? 'text-muted' : 'text-ink-secondary'}`}>{fmtPct(n)}</span>
    </div>
  );
};

const TrendChart: React.FC<{ points: FactoryTrendPoint[] }> = ({ points }) => {
  const data = points.slice(-30);
  if (data.length === 0) {
    return (
      <EmptyState
        compact
        title="لا توجد بيانات اتجاه"
        description="لم تُسجَّل حركة إنتاج أو توقفات خلال الفترة المحددة."
        icon={BarChart3}
      />
    );
  }

  const W = 640;
  const H = 190;
  const padTop = 16;
  const padBottom = 26;
  const padX = 12;
  const innerW = W - padX * 2;
  const innerH = H - padTop - padBottom;

  const producedValues = data.map((point) => toNum(point.producedQty) ?? 0);
  const downtimeValues = data.map((point) => toNum(point.downtimeMinutes) ?? 0);
  const maxProduced = Math.max(...producedValues, 1);
  const maxDowntime = Math.max(...downtimeValues, 1);
  const slot = innerW / data.length;
  const barW = Math.max(2, Math.min(18, slot * 0.55));

  const xCenter = (index: number) => padX + slot * index + slot / 2;
  const linePoints = downtimeValues
    .map((value, index) => {
      const x = xCenter(index).toFixed(1);
      const y = (padTop + innerH - (value / maxDowntime) * innerH).toFixed(1);
      return x + ',' + y;
    })
    .join(' ');

  const labelIndexes = Array.from(new Set([0, Math.floor((data.length - 1) / 2), data.length - 1]));

  return (
    <div className="px-3 pb-3 pt-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full text-muted" role="img" aria-label="اتجاه الإنتاج والتوقفات">
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + innerH * ratio;
          return (
            <line
              key={ratio}
              x1={padX}
              x2={W - padX}
              y1={y}
              y2={y}
              stroke="currentColor"
              strokeOpacity={0.18}
              strokeDasharray="4 4"
            />
          );
        })}

        <text x={padX} y={padTop - 5} fontSize="9" fill="currentColor">
          الحد الأقصى للإنتاج: {fmtNum(maxProduced)}
        </text>

        {data.map((point, index) => {
          const value = producedValues[index];
          const height = (value / maxProduced) * innerH;
          return (
            <rect
              key={`bar-${point.date}-${index}`}
              x={xCenter(index) - barW / 2}
              y={padTop + innerH - height}
              width={barW}
              height={Math.max(height, value > 0 ? 1.5 : 0)}
              rx={2}
              style={{ fill: 'var(--cerami-primary)' }}
              fillOpacity={0.75}
            >
              <title>`${fmtDate(point.date)} — منتج ${fmtNum(value)} · أوامر مكتملة ${fmtNum(point.completedOrders)} · توقف ${fmtMinutes(point.downtimeMinutes)}`</title>
            </rect>
          );
        })}

        <polyline
          points={linePoints}
          fill="none"
          strokeWidth={1.6}
          style={{ stroke: 'var(--cerami-warning)' }}
          strokeLinejoin="round"
        />

        {labelIndexes.map((index) => (
          <text
            key={`lbl-${index}`}
            x={xCenter(index)}
            y={H - 8}
            fontSize="9"
            textAnchor="middle"
            fill="currentColor"
          >
            {fmtDate(data[index].date)}
          </text>
        ))}
      </svg>

      <div className="mt-1 flex flex-wrap items-center justify-end gap-3 text-[10px] text-muted">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-primary" /> الكمية المنتَجة
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-0.5 w-3 rounded-full bg-warning" /> دقائق التوقف
        </span>
      </div>
    </div>
  );
};

const AlertRow: React.FC<{ alert: FactoryAlert }> = ({ alert }) => {
  const meta = SEVERITY_META[alert.severity] ?? SEVERITY_META.INFO;
  const count = toNum(alert.count);
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className={`mt-1 inline-flex h-6 w-1 shrink-0 rounded-full ${meta.bar}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.badge}`}>
            {meta.icon}
            {meta.label}
          </span>
          <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-bold text-ink-secondary">
            {CATEGORY_LABEL[alert.category] ?? alert.category}
          </span>
          <p className="text-xs font-extrabold text-ink">{alert.title}</p>
          {count ? (
            <span className="rounded-full bg-surface-sunken px-1.5 py-0.5 text-[10px] font-bold text-muted">
              × {fmtNum(count)}
            </span>
          ) : null}
        </div>
        {alert.detail && <p className="mt-1 text-[11px] leading-5 text-ink-secondary">{alert.detail}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] text-muted">
          {alert.date && <span>{fmtDate(alert.date)}</span>}
          {alert.siteName && <span>المصنع: {alert.siteName}</span>}
          {alert.href && (
            <Link to={alert.href} className="inline-flex items-center gap-1 font-bold text-primary hover:underline">
              فتح التفاصيل
              <ArrowUpRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      </div>
    </li>
  );
};

/* ------------------------------------------------------------------ *
 *  التبويبات
 * ------------------------------------------------------------------ */

type TabKey =
  | 'overview' | 'profile' | 'structure' | 'centers' | 'lines' | 'machines' | 'capacity'
  | 'shifts' | 'workforce' | 'orders' | 'maintenance' | 'materials' | 'utilities'
  | 'safety' | 'costs' | 'history' | 'alerts';

interface TabDef {
  key: TabKey;
  label: string;
  icon: React.ReactNode;
  count?: number;
}

const DAY_OPTIONS = [7, 30, 90];

/* ------------------------------------------------------------------ *
 *  الصفحة
 * ------------------------------------------------------------------ */

export const PlantProfilePage: React.FC = () => {
  const { siteId } = useParams<{ siteId: string }>();
  const navigate = useNavigate();
  const svc = useMemo(() => new FactoryOperationsService(), []);
  const profileSvc = useMemo(() => new FactoryProfileService(), []);

  const [days, setDays] = useState(30);
  const [profile, setProfile] = useState<FactoryPlantProfile | null>(null);
  const [extras, setExtras] = useState<FactoryProfileExtras | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState<TabKey>('overview');

  const reload = () => setReloadKey((key) => key + 1);

  useEffect(() => {
    setTab('overview');
  }, [siteId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    try {
      if (!siteId) {
        setProfile(null);
        return;
      }
      const next = svc.getPlantProfile(siteId, { days });
      if (!cancelled) setProfile(next ?? null);
      let extrasNext: FactoryProfileExtras | null = null;
      try { extrasNext = profileSvc.getProfileExtras(siteId, days); } catch { extrasNext = null; }
      if (!cancelled) setExtras(extrasNext);
    } catch (e) {
      if (!cancelled) {
        setProfile(null);
        setError(e instanceof Error ? e.message : 'تعذر تحميل ملف المصنع.');
      }
    } finally {
      if (!cancelled) setLoading(false);
    }
    return () => {
      cancelled = true;
    };
  }, [svc, siteId, days, reloadKey]);

  const today = localDateString();
  const site = profile?.site ?? null;
  const summary: FactoryPlantSummary | null = profile?.summary ?? null;

  const tabs: TabDef[] = profile
    ? [
        { key: 'overview', label: 'نظرة عامة', icon: <BarChart3 className="h-3.5 w-3.5" /> },
        { key: 'profile', label: 'الملف التعريفي', icon: <Building2 className="h-3.5 w-3.5" /> },
        { key: 'structure', label: 'الهيكل والأصول', icon: <GitBranch className="h-3.5 w-3.5" />, count: extras?.structure?.totals.machines },
        { key: 'centers', label: 'مراكز العمل', icon: <Cog className="h-3.5 w-3.5" />, count: profile.workCenters.length },
        { key: 'lines', label: 'خطوط الإنتاج', icon: <Layers className="h-3.5 w-3.5" />, count: profile.productionLines.length },
        { key: 'machines', label: 'الماكينات', icon: <Wrench className="h-3.5 w-3.5" />, count: profile.machines.length },
        { key: 'capacity', label: 'الطاقة', icon: <Gauge className="h-3.5 w-3.5" />, count: extras?.capacity?.rows.length },
        { key: 'shifts', label: 'الورديات', icon: <CalendarClock className="h-3.5 w-3.5" />, count: profile.shifts.length },
        { key: 'workforce', label: 'الحضور والمهارات', icon: <Users className="h-3.5 w-3.5" /> },
        { key: 'orders', label: 'الأوامر المفتوحة', icon: <ListChecks className="h-3.5 w-3.5" />, count: profile.openOrders.length },
        { key: 'maintenance', label: 'الصيانة', icon: <Wrench className="h-3.5 w-3.5" />, count: extras?.maintenance?.openBreakdowns },
        { key: 'materials', label: 'المواد والنواقص', icon: <Boxes className="h-3.5 w-3.5" />, count: extras?.materials?.shortageRows.length },
        { key: 'utilities', label: 'المرافق والطاقة', icon: <Warehouse className="h-3.5 w-3.5" /> },
        { key: 'safety', label: 'السلامة', icon: <ShieldAlert className="h-3.5 w-3.5" />, count: extras?.safety?.openIncidents },
        { key: 'costs', label: 'التكاليف والإنتاجية', icon: <Package className="h-3.5 w-3.5" /> },
        { key: 'history', label: 'السجل التاريخي', icon: <RefreshCw className="h-3.5 w-3.5" /> },
        { key: 'alerts', label: 'التنبيهات', icon: <BellRing className="h-3.5 w-3.5" />, count: profile.alerts.length },
      ]
    : [];

  /* ---------------- محتوى التبويبات ---------------- */

  const renderOverview = () => {
    if (!profile) return null;
    const shortAlerts = profile.alerts.slice(0, 5);
    return (
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <MiniStat label="مراكز عمل" value={fmtNum(summary?.workCenters ?? profile.workCenters.length)} icon={<Cog className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="خطوط إنتاج" value={fmtNum(summary?.productionLines ?? profile.productionLines.length)} icon={<Layers className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="ماكينات" value={fmtNum(summary?.machines ?? profile.machines.length)} icon={<Wrench className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="مخازن" value={fmtNum(summary?.warehouses)} icon={<Warehouse className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="عاملون" value={fmtNum(summary?.employees)} icon={<Users className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="ورديات معرّفة" value={fmtNum(profile.shifts.length)} icon={<CalendarClock className="h-3.5 w-3.5 text-primary" />} />
        </section>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel
            className="xl:col-span-2"
            title="اتجاه الإنتاج والتوقفات"
            subtitle={`آخر ${days} يومًا`}
            icon={<BarChart3 className="h-4 w-4 text-primary" />}
            action={
              <span className="text-[11px] text-muted">
                منتج {fmtNum(summary?.producedQty)} · مخطط {fmtNum(summary?.plannedQty)}
              </span>
            }
          >
            <TrendChart points={profile.trend} />
          </Panel>

          <Panel
            title="تنبيهات مختصرة"
            subtitle={`${fmtNum(profile.alerts.length)} تنبيهًا`}
            icon={<BellRing className="h-4 w-4 text-warning" />}
            action={
              profile.alerts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setTab('alerts')}
                  className="text-[11px] font-bold text-primary hover:underline"
                >
                  عرض الكل
                </button>
              ) : undefined
            }
          >
            {shortAlerts.length === 0 ? (
              <EmptyState compact title="لا توجد تنبيهات" description="لا توجد تنبيهات تشغيلية لهذا المصنع حاليًا." icon={CheckCircle2} />
            ) : (
              <ul className="divide-y divide-line">
                {shortAlerts.map((alert) => (
                  <AlertRow key={alert.id} alert={alert} />
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <MiniStat
            label="هالك"
            value={fmtNum(summary?.scrapQty)}
            icon={<TrendingDown className="h-3.5 w-3.5 text-danger" />}
            tone={(toNum(summary?.scrapQty) ?? 0) > 0 ? 'danger' : 'default'}
          />
          <MiniStat
            label="إعادة تشغيل"
            value={fmtNum(summary?.reworkOrders)}
            icon={<RefreshCw className="h-3.5 w-3.5 text-warning" />}
            tone={(toNum(summary?.reworkOrders) ?? 0) > 0 ? 'warning' : 'default'}
          />
          <MiniStat
            label="حوادث سلامة مفتوحة"
            value={fmtNum(summary?.openHseIncidents)}
            icon={<ShieldAlert className="h-3.5 w-3.5 text-danger" />}
            tone={(toNum(summary?.openHseIncidents) ?? 0) > 0 ? 'danger' : 'default'}
          />
          <MiniStat
            label="تصاريح على وشك الانتهاء"
            value={fmtNum(summary?.expiringPermits)}
            icon={<CalendarClock className="h-3.5 w-3.5 text-warning" />}
            tone={(toNum(summary?.expiringPermits) ?? 0) > 0 ? 'warning' : 'default'}
          />
          <MiniStat label="تكلفة المكتمل" value={fmtMoney(summary?.completedCost)} icon={<Package className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="قيمة WIP" value={fmtMoney(summary?.wipValue)} icon={<Boxes className="h-3.5 w-3.5 text-primary" />} tone="primary" />
        </section>
      </div>
    );
  };

  const renderCenters = () => {
    if (!profile) return null;
    if (profile.workCenters.length === 0) {
      return (
        <EmptyState
          title="لا توجد مراكز عمل"
          description="لم تُسجَّل مراكز عمل لهذا المصنع بعد. أضفها من إعدادات التصنيع ثم ارجع لهذه الصفحة."
          icon={Cog}
        />
      );
    }
    return (
      <Panel title="مراكز العمل" subtitle={`${fmtNum(profile.workCenters.length)} مركزًا`} icon={<Cog className="h-4 w-4 text-primary" />}>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-sunken text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">المركز</th>
                <th className="px-3 py-2 font-bold">الكود</th>
                <th className="px-3 py-2 font-bold">السعة/يوم</th>
                <th className="px-3 py-2 font-bold">تكلفة/ساعة</th>
                <th className="px-3 py-2 font-bold">دقائق مجدولة</th>
                <th className="px-3 py-2 font-bold">السعة (دقائق)</th>
                <th className="px-3 py-2 font-bold">الاستخدام</th>
                <th className="px-3 py-2 font-bold">توقف</th>
                <th className="px-3 py-2 font-bold">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {profile.workCenters.map((center) => (
                <tr key={center.id} className="hover:bg-surface-sunken/40">
                  <td className="px-3 py-2 font-bold text-ink">{center.name}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-muted">{center.code || '—'}</td>
                  <td className="px-3 py-2 font-semibold text-ink-secondary">{fmtNum(center.capacityPerDay)}</td>
                  <td className="px-3 py-2 text-ink-secondary">{fmtMoney(center.costPerHour)}</td>
                  <td className="px-3 py-2 text-ink-secondary">{fmtMinutes(center.scheduledMinutes)}</td>
                  <td className="px-3 py-2 text-ink-secondary">{fmtMinutes(center.capacityMinutes)}</td>
                  <td className="px-3 py-2">
                    <UtilizationBar value={center.utilizationPercent} />
                  </td>
                  <td className={`px-3 py-2 ${(toNum(center.downtimeMinutes) ?? 0) > 0 ? 'font-bold text-warning' : 'text-muted'}`}>
                    {fmtMinutes(center.downtimeMinutes)}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        center.isActive ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'
                      }`}
                    >
                      {center.isActive ? 'نشط' : 'موقوف'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    );
  };

  const renderLines = () => {
    if (!profile) return null;
    if (profile.productionLines.length === 0) {
      return (
        <EmptyState
          title="لا توجد خطوط إنتاج"
          description="لم تُسجَّل خطوط إنتاج لهذا المصنع بعد. اربط مراكز العمل بخطوط من إعدادات التصنيع."
          icon={Layers}
        />
      );
    }
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {profile.productionLines.map((line) => (
          <article key={line.id} className="rounded-2xl border border-line bg-surface p-3 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-ink">{line.name}</p>
                <p className="font-mono text-[10px] text-muted">{line.code || 'بدون كود'}</p>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  line.isActive ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'
                }`}
              >
                {line.isActive ? 'نشط' : 'موقوف'}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-[11px] text-ink-secondary">
              <span className="inline-flex items-center gap-1">
                <Cog className="h-3 w-3 text-muted" /> مراكز العمل
              </span>
              <span className="font-black text-ink">{fmtNum(line.workCenters)}</span>
            </div>
          </article>
        ))}
      </div>
    );
  };

  const renderMachines = () => {
    if (!profile) return null;
    if (profile.machines.length === 0) {
      return (
        <EmptyState
          title="لا توجد ماكينات"
          description="لا توجد ماكينات أو أصول مرتبطة بمراكز عمل هذا المصنع."
          icon={Wrench}
        />
      );
    }
    return (
      <Panel title="حالة الماكينات" subtitle={`${fmtNum(profile.machines.length)} ماكينة`} icon={<Wrench className="h-4 w-4 text-primary" />}>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-sunken text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">الماكينة</th>
                <th className="px-3 py-2 font-bold">الكود</th>
                <th className="px-3 py-2 font-bold">الحالة</th>
                <th className="px-3 py-2 font-bold">ساعات التشغيل</th>
                <th className="px-3 py-2 font-bold">أعطال مفتوحة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {profile.machines.map((machine) => {
                const meta = (machine.status && MACHINE_STATUS[machine.status]) || MACHINE_STATUS_UNKNOWN;
                const breakdowns = toNum(machine.openBreakdowns) ?? 0;
                return (
                  <tr key={machine.id} className="hover:bg-surface-sunken/40">
                    <td className="px-3 py-2 font-bold text-ink">{machine.name}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-muted">{machine.code || '—'}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.badge}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-semibold text-ink-secondary">{fmtDec(machine.runtimeHours)} س</td>
                    <td className={`px-3 py-2 font-bold ${breakdowns > 0 ? 'text-danger' : 'text-muted'}`}>{fmtNum(breakdowns)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    );
  };

  const renderShifts = () => {
    if (!profile) return null;
    if (profile.shifts.length === 0) {
      return (
        <EmptyState
          title="لا توجد ورديات"
          description="لم تُعرَّف ورديات لهذا المصنع. أضف تعريفات الورديات من شاشة الورديات."
          icon={CalendarClock}
        />
      );
    }
    return (
      <Panel title="ورديات المصنع" subtitle={`${fmtNum(profile.shifts.length)} وردية`} icon={<CalendarClock className="h-4 w-4 text-primary" />}>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-sunken text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">الوردية</th>
                <th className="px-3 py-2 font-bold">البداية</th>
                <th className="px-3 py-2 font-bold">النهاية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {profile.shifts.map((shift) => (
                <tr key={shift.id} className="hover:bg-surface-sunken/40">
                  <td className="px-3 py-2 font-bold text-ink">{shift.name}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-ink-secondary">{fmtTime(shift.startTime)}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-ink-secondary">{fmtTime(shift.endTime)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    );
  };

  const renderOrders = () => {
    if (!profile) return null;
    if (profile.openOrders.length === 0) {
      return (
        <EmptyState
          title="لا توجد أوامر مفتوحة"
          description="لا توجد أوامر إنتاج مفتوحة لهذا المصنع حاليًا."
          icon={CheckCircle2}
        />
      );
    }
    return (
      <Panel
        title="أوامر الإنتاج المفتوحة"
        subtitle={`${fmtNum(profile.openOrders.length)} أمرًا`}
        icon={<ListChecks className="h-4 w-4 text-primary" />}
        action={
          <Link to={`/manufacturing?site=${siteId ?? ''}`} className="text-[11px] font-bold text-primary hover:underline">
            كل أوامر التصنيع
          </Link>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-sunken text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">رقم الأمر</th>
                <th className="px-3 py-2 font-bold">المنتج</th>
                <th className="px-3 py-2 font-bold">الكمية</th>
                <th className="px-3 py-2 font-bold">المنتَج</th>
                <th className="px-3 py-2 font-bold">الحالة</th>
                <th className="px-3 py-2 font-bold">الأولوية</th>
                <th className="px-3 py-2 font-bold">الاستحقاق</th>
                <th className="px-3 py-2 font-bold">مركز العمل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {profile.openOrders.map((order) => {
                const st = ORDER_STATUS[order.status] || ORDER_STATUS_FALLBACK;
                const due = datePart(order.dueDate);
                const isLate = Boolean(due) && due < today;
                return (
                  <tr
                    key={order.id}
                    onClick={() => navigate(`/manufacturing/orders/${order.id}`)}
                    className={`cursor-pointer transition hover:bg-surface-sunken/60 ${isLate ? 'bg-danger-soft/40' : ''}`}
                  >
                    <td className="px-3 py-2 font-mono font-bold">
                      <Link
                        to={`/manufacturing/orders/${order.id}`}
                        onClick={(event) => event.stopPropagation()}
                        className="text-primary hover:underline"
                      >
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-ink-secondary">{order.productName || '—'}</td>
                    <td className="px-3 py-2 font-semibold text-ink">{fmtNum(order.quantity)}</td>
                    <td className="px-3 py-2 text-ink-secondary">{fmtNum(order.producedQty)}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                    </td>
                    <td className={`px-3 py-2 text-[11px] font-bold ${PRIORITY_CLS[order.priority] || 'text-ink-secondary'}`}>
                      {PRIORITY_LABEL[order.priority] || order.priority || '—'}
                    </td>
                    <td className={`px-3 py-2 font-semibold ${isLate ? 'text-danger' : 'text-muted'}`}>
                      {due ? (
                        <span className="inline-flex items-center gap-1">
                          {isLate && <AlertTriangle className="h-3 w-3" />}
                          {due}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2 text-ink-secondary">{order.workCenterName || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    );
  };

  const renderAlerts = () => {
    if (!profile) return null;
    if (profile.alerts.length === 0) {
      return (
        <EmptyState
          title="لا توجد تنبيهات"
          description="لا توجد تنبيهات تشغيلية لهذا المصنع خلال الفترة المحددة — كل المؤشرات داخل الحدود."
          icon={CheckCircle2}
        />
      );
    }
    const weight: Record<FactoryAlertSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
    const ordered = [...profile.alerts].sort((a, b) => (weight[a.severity] ?? 3) - (weight[b.severity] ?? 3));
    return (
      <Panel
        title="كل التنبيهات"
        subtitle={`${fmtNum(ordered.length)} تنبيهًا`}
        icon={<BellRing className="h-4 w-4 text-warning" />}
      >
        <ul className="divide-y divide-line">
          {ordered.map((alert) => (
            <AlertRow key={alert.id} alert={alert} />
          ))}
        </ul>
      </Panel>
    );
  };

  /* ---------------- التبويبات الموسّعة (الملف التعريفي والهيكل والطاقة…) ---------------- */

  const SimpleTable: React.FC<{ headers: string[]; rows: React.ReactNode[][]; empty?: string }> = ({ headers, rows, empty = 'لا توجد بيانات في النطاق المحدد.' }) =>
    rows.length === 0 ? (
      <p className="p-4 text-center text-xs text-muted">{empty}</p>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-sunken text-[11px] text-ink-secondary">
            <tr>{headers.map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row, index) => (
              <tr key={index} className="hover:bg-surface-sunken/40">
                {row.map((cell, cellIndex) => <td key={cellIndex} className="px-3 py-2">{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  const ManagerScopePanel: React.FC = () => {
    const user = AuthService.getCurrentUser();
    const checks: Array<[string, string]> = [
      ['تعديل بيانات المصنع', 'ui.branches.sites.update'],
      ['إدارة إعدادات المصنع (الحالة/التقويم/القوالب/الحذف)', 'ui.branches.factories.manage'],
      ['إدارة الحوادث وSLA (مركز القيادة)', 'ui.branches.factory_command_center.manage'],
      ['إنشاء أوامر إنتاج', 'manufacturing.orders.create'],
      ['عرض شاشات التصنيع', 'manufacturing.view'],
      ['اعتماد الإجازات/الانصراف', 'attendance.approve'],
    ];
    return (
      <Panel title="صلاحياتك على هذا المصنع" subtitle="تُطبَّق داخل نطاق موقعك فقط" icon={<ShieldAlert className="h-4 w-4 text-primary" />}>
        <ul className="grid gap-1 p-3 sm:grid-cols-2">
          {checks.map(([label, key]) => {
            const allowed = PermissionService.can(user, key);
            return (
              <li key={key} className="flex items-center justify-between rounded-lg border border-line px-2 py-1.5 text-[11px]">
                <span className="font-bold text-ink">{label}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${allowed ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'}`}>
                  {allowed ? 'مسموح' : 'غير مسموح'}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-line px-3 py-2 text-[10px] text-muted">الوصول للمصنع نفسه محكوم بنطاق الفرع/الشركة: لا يظهر أو يُدار هنا إلا مصنع داخل حدود صلاحيتك.</p>
      </Panel>
    );
  };

  const renderProfile = () => {
    const identity = extras?.identity;
    if (!identity) return <EmptyState title="تعذر تحميل بيانات المصنع" description="لم تُرجع الخدمة الملف التعريفي." icon={Factory} />;
    const field = (label: string, value: React.ReactNode) => (
      <div key={label}>
        <p className="text-[10px] font-bold text-muted">{label}</p>
        <p className="text-xs font-bold text-ink">{value || '—'}</p>
      </div>
    );
    return (
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="الملف التعريفي والإدارة" icon={<Building2 className="h-4 w-4 text-primary" />}>
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {field('اسم المصنع', identity.name)}
            {field('الكود', identity.code)}
            {field('الحالة', identity.status)}
            {field('الشركة', identity.companyName)}
            {field('الفرع', identity.branchName)}
            {field('مدير المصنع', identity.managerName)}
            {field('الهاتف', identity.phone)}
            {field('المدينة', identity.city)}
            {field('العنوان', identity.address)}
            {field('المنطقة', identity.zone)}
            {field('نوع المصنع', identity.plantType)}
            {field('الموقع الأب', identity.parentSiteName)}
            {field('أيام العمل', identity.workingDays ? identity.workingDays.map((d) => ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][d]).join('، ') : null)}
            {field('السعة اليومية', identity.capacityHoursPerDay !== null ? `${identity.capacityHoursPerDay} ساعة` : null)}
            {field('عدد الورديات/يوم', identity.shiftsPerDay)}
            {field('الربط المحاسبي', identity.accountingLink)}
            {field('مركز التكلفة الافتراضي', identity.defaultCostCenterId)}
            {field('المخزن الافتراضي', identity.defaultWarehouseId)}
          </div>
        </Panel>
        <ManagerScopePanel />
      </div>
    );
  };

  const renderStructure = () => {
    const structure = extras?.structure;
    if (!structure) return <EmptyState title="تعذر تحميل الهيكل" description="لم تُرجع الخدمة شجرة الأصول." icon={GitBranch} />;
    const AssetNode: React.FC<{ name: string; code?: string | null; children?: React.ReactNode }> = ({ name, code, children }) => (
      <li className="border-r border-line pr-3">
        <p className="text-[11px] font-bold text-ink">{name}{code ? <span className="mr-1 font-mono text-[9px] text-muted">({code})</span> : null}</p>
        {children ? <ul className="mt-1 space-y-1">{children}</ul> : null}
      </li>
    );
    return (
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniStat label="أقسام" value={fmtNum(structure.totals.departments)} icon={<GitBranch className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="خطوط إنتاج" value={fmtNum(structure.totals.lines)} icon={<Layers className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="مراكز عمل" value={fmtNum(structure.totals.centers)} icon={<Cog className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="ماكينات/أصول" value={fmtNum(structure.totals.machines)} icon={<Wrench className="h-3.5 w-3.5 text-primary" />} />
        </section>
        <Panel title="شجرة الأصول والمعدات" subtitle={`${structure.factory.name}${structure.factory.zone ? ' · ' + structure.factory.zone : ''}`} icon={<GitBranch className="h-4 w-4 text-primary" />}>
          <ul className="space-y-3 p-4">
            <AssetNode name={structure.company.name}>
              {structure.branch && <AssetNode name={structure.branch.name}>
                {structure.lines.map((line: any) => (
                  <AssetNode key={line.id} name={line.name} code={line.code}>
                    {line.centers.map((center: any) => (
                      <AssetNode key={center.id} name={center.name} code={center.code}>
                        {center.machines.map((m: any) => (
                          <li key={m.id} className="border-r border-line pr-3 text-[10px] text-ink-secondary">{m.name}{m.code ? ` (${m.code})` : ''}</li>
                        ))}
                      </AssetNode>
                    ))}
                  </AssetNode>
                ))}
              </AssetNode>}
            </AssetNode>
          </ul>
          {structure.unlinkedCenters.length > 0 && (
            <div className="border-t border-line p-3">
              <p className="mb-1 text-[11px] font-bold text-warning">مراكز عمل غير مرتبطة بخط ({structure.unlinkedCenters.length})</p>
              <ul className="space-y-1">{structure.unlinkedCenters.map((c: any) => <li key={c.id} className="text-[10px] text-ink-secondary">{c.name}{c.code ? ` (${c.code})` : ''} · ماكينات: {c.machines.length}</li>)}</ul>
            </div>
          )}
        </Panel>
        <div className="grid gap-3 sm:grid-cols-2">
          <Panel title="الأقسام" icon={<GitBranch className="h-4 w-4 text-primary" />}>
            <SimpleTable headers={['القسم', 'الكود', 'المدير']} rows={structure.departments.map((d: any) => [d.name, d.code ?? '—', d.managerName ?? '—'])} />
          </Panel>
          <Panel title="المخازن ومراكز التكلفة" icon={<Warehouse className="h-4 w-4 text-primary" />}>
            <SimpleTable headers={['النوع', 'الاسم', 'الكود']} rows={[
              ...structure.warehouses.map((w: any) => ['مخزن', w.name, w.code ?? '—']),
              ...structure.costCenters.map((c: any) => ['مركز تكلفة', c.name, c.code ?? '—']),
            ]} />
          </Panel>
        </div>
      </div>
    );
  };

  const renderCapacity = () => {
    const capacity = extras?.capacity;
    if (!capacity) return <EmptyState title="تعذر تحميل الطاقة" description="لم تُرجع الخدمة بيانات السعات." icon={Gauge} />;
    return (
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <MiniStat label="السعة المتاحة" value={fmtMinutes(capacity.totals.availableMinutes)} icon={<Gauge className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="المحجوز (المجدول)" value={fmtMinutes(capacity.totals.reservedMinutes)} icon={<Layers className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="الإجمالي المخطط" value={fmtMinutes(capacity.totals.capacityMinutes)} icon={<Cog className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="توقفات" value={fmtMinutes(capacity.totals.downtimeMinutes)} icon={<Timer className="h-3.5 w-3.5 text-warning" />} tone={capacity.totals.downtimeMinutes > 0 ? 'warning' : 'default'} />
          <MiniStat label="الاستخدام" value={fmtPct(capacity.totals.utilizationPercent)} icon={<Activity className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="مراكز فوق الطاقة" value={fmtNum(capacity.totals.overbookedCenters)} icon={<AlertTriangle className="h-3.5 w-3.5 text-danger" />} tone={capacity.totals.overbookedCenters > 0 ? 'danger' : 'default'} />
        </section>
        <Panel title="الطاقة لكل مركز عمل" subtitle={`${capacity.period.from} – ${capacity.period.to}`} icon={<Gauge className="h-4 w-4 text-primary" />}>
          <SimpleTable
            headers={['المركز', 'الكود', 'السعة/يوم', 'السعة المتاحة', 'المحجوز', 'المنفذ', 'توقف', 'الاستخدام']}
            rows={capacity.rows.map((row) => [
              <span className="font-bold text-ink">{row.name}</span>, row.code ?? '—', fmtNum(row.capacityPerDay),
              fmtMinutes(row.availableMinutes), fmtMinutes(row.reservedMinutes), fmtMinutes(row.actualMinutes),
              fmtMinutes(row.downtimeMinutes), <UtilizationBar value={row.utilizationPercent} />,
            ])}
          />
        </Panel>
      </div>
    );
  };

  const renderWorkforce = () => {
    const workforce = extras?.workforce;
    if (!workforce) return <EmptyState title="تعذر تحميل القوى العاملة" icon={Users} />;
    return (
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniStat label="العاملون بالفرع" value={fmtNum(workforce.staffCount)} icon={<Users className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="حاضر اليوم" value={workforce.attendanceToday ? fmtNum(workforce.attendanceToday.present) : '—'} icon={<CheckCircle2 className="h-3.5 w-3.5 text-success" />} />
          <MiniStat label="متأخر" value={workforce.attendanceToday ? fmtNum(workforce.attendanceToday.late) : '—'} icon={<Timer className="h-3.5 w-3.5 text-warning" />} />
          <MiniStat label="غائب" value={workforce.attendanceToday ? fmtNum(workforce.attendanceToday.absent) : '—'} icon={<AlertTriangle className="h-3.5 w-3.5 text-danger" />} />
        </section>
        <Panel title="الورديات والتغطية" icon={<CalendarClock className="h-4 w-4 text-primary" />} subtitle="المعينون الفعليون مقابل الحد الأدنى">
          <SimpleTable headers={['الوردية', 'البداية', 'النهاية', 'المعينون', 'الحد الأدنى', 'التغطية']} rows={workforce.shifts.map((s) => [
            <span className="font-bold text-ink">{s.name}</span>, fmtTime(s.startTime), fmtTime(s.endTime), fmtNum(s.assigned), fmtNum(s.minStaff),
            <span className={s.shortStaffed ? 'font-bold text-danger' : 'text-success'}>{s.shortStaffed ? 'نقص عمالة' : 'مغطاة'}</span>,
          ])} />
        </Panel>
        <Panel title="المهارات المطلوبة والمتاحة" icon={<Users className="h-4 w-4 text-primary" />} subtitle="حاملو المهارة وانتهاء شهاداتها خلال 30 يومًا">
          <SimpleTable headers={['المهارة', 'حاملون', 'شهادات تنتهي قريبًا']} rows={workforce.skills.map((s) => [
            s.name, fmtNum(s.holders), <span className={s.expiring > 0 ? 'font-bold text-warning' : 'text-muted'}>{fmtNum(s.expiring)}</span>,
          ])} />
        </Panel>
      </div>
    );
  };

  const renderMaintenance = () => {
    const maintenance = extras?.maintenance;
    if (!maintenance) return <EmptyState title="تعذر تحميل الصيانة" icon={Wrench} />;
    return (
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniStat label="أعطال مفتوحة" value={fmtNum(maintenance.openBreakdowns)} icon={<AlertTriangle className="h-3.5 w-3.5 text-danger" />} tone={maintenance.openBreakdowns > 0 ? 'danger' : 'default'} />
          <MiniStat label="صيانة وقائية مستحقة" value={fmtNum(maintenance.preventiveDue)} icon={<Wrench className="h-3.5 w-3.5 text-warning" />} tone={maintenance.preventiveDue > 0 ? 'warning' : 'default'} />
          <MiniStat label="MTTR" value={maintenance.mttrHours !== null ? `${fmtDec(maintenance.mttrHours)} س` : '—'} icon={<Timer className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="MTBF" value={maintenance.mtbfHours !== null ? `${fmtDec(maintenance.mtbfHours)} س` : '—'} icon={<Activity className="h-3.5 w-3.5 text-primary" />} />
        </section>
        <Panel title="الأعطال (تصحيحية)" icon={<Wrench className="h-4 w-4 text-primary" />}>
          <SimpleTable headers={['التقرير', 'الماكينة/المركز', 'الخطورة', 'الحالة', 'التاريخ']} rows={maintenance.breakdowns.map((b: any) => [
            <span className="font-mono text-[10px] font-bold">{b.reportNumber}</span>, b.assetName || b.centerName || '—', b.severity, b.status, fmtDate(b.reportedAt),
          ])} />
        </Panel>
        <Panel title="الصيانة الوقائية المستحقة" icon={<CalendarClock className="h-4 w-4 text-warning" />}>
          <SimpleTable headers={['المهمة', 'الخطة', 'الاستحقاق']} rows={maintenance.preventive.map((t: any) => [t.name, t.planName ?? '—', fmtDate(t.nextDueAt)])} />
        </Panel>
      </div>
    );
  };

  const renderMaterials = () => {
    const materials = extras?.materials;
    if (!materials) return <EmptyState title="تعذر تحميل المواد" icon={Boxes} />;
    return (
      <div className="space-y-4">
        <Panel title="نواقص الخامات" subtitle={`${materials.shortageRows.length} نقص · ${materials.pendingRows.length} قيد الانتظار`} icon={<AlertTriangle className="h-4 w-4 text-danger" />}>
          <SimpleTable headers={['الخامة', 'SKU', 'أمر الإنتاج', 'المخطط', 'المستهلك', 'الحالة']} rows={[...materials.shortageRows, ...materials.pendingRows].map((m: any) => [
            m.productName ?? '—', m.sku ?? '—', m.orderNumber ?? '—', fmtNum(m.plannedQty), fmtNum(m.consumedQty),
            <span className={m.status === 'SHORTAGE' ? 'font-bold text-danger' : 'text-muted'}>{m.status}</span>,
          ])} />
        </Panel>
        <Panel title="المتاح في مخازن المصنع" subtitle={`${materials.warehouses.length} مخزن`} icon={<Warehouse className="h-4 w-4 text-primary" />}>
          <SimpleTable headers={['المنتج', 'الكمية', 'الحد الأدنى', 'تحت الحد']} rows={materials.stock.map((s: any) => [
            s.productName, fmtNum(s.qty), fmtNum(s.minStock), <span className={s.belowMin ? 'font-bold text-danger' : 'text-muted'}>{s.belowMin ? 'نعم' : 'لا'}</span>,
          ])} />
        </Panel>
      </div>
    );
  };

  const renderUtilities = () => {
    const utilities = extras?.utilities;
    if (!utilities) return <EmptyState title="تعذر تحميل المرافق" icon={Warehouse} />;
    return (
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniStat label="إجمالي الاستهلاك" value={fmtDec(utilities.totals.consumption)} icon={<Activity className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="إجمالي التكلفة" value={fmtMoney(utilities.totals.cost)} icon={<Package className="h-3.5 w-3.5 text-primary" />} />
        </section>
        <Panel title="عدادات الكهرباء والطاقة والمرافق" icon={<Warehouse className="h-4 w-4 text-primary" />}>
          <SimpleTable headers={['النوع', 'العداد', 'الاسم', 'الاستهلاك', 'التكلفة']} rows={utilities.rows.map((r) => [
            r.utilityType, r.meterCode ?? '—', r.name ?? '—', fmtDec(r.consumption), fmtMoney(r.cost),
          ])} />
        </Panel>
      </div>
    );
  };

  const renderSafety = () => {
    const safety = extras?.safety;
    if (!safety) return <EmptyState title="تعذر تحميل السلامة" icon={ShieldAlert} />;
    return (
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MiniStat label="حوادث مفتوحة" value={fmtNum(safety.openIncidents)} icon={<ShieldAlert className="h-3.5 w-3.5 text-danger" />} tone={safety.openIncidents > 0 ? 'danger' : 'default'} />
          <MiniStat label="تصاريح منتهية" value={fmtNum(safety.expiredPermits)} icon={<AlertTriangle className="h-3.5 w-3.5 text-danger" />} tone={safety.expiredPermits > 0 ? 'danger' : 'default'} />
          <MiniStat label="تصاريح تنتهي قريبًا" value={fmtNum(safety.expiringPermits)} icon={<CalendarClock className="h-3.5 w-3.5 text-warning" />} tone={safety.expiringPermits > 0 ? 'warning' : 'default'} />
          <MiniStat label="إجمالي التصاريح" value={fmtNum(safety.permits.length)} icon={<CheckCircle2 className="h-3.5 w-3.5 text-success" />} />
        </section>
        <Panel title="الحوادث والمخاطر" icon={<ShieldAlert className="h-4 w-4 text-danger" />}>
          <SimpleTable headers={['التاريخ', 'النوع', 'الخطورة', 'الحالة', 'الوصف']} rows={safety.incidents.map((i: any) => [fmtDate(i.incidentDate), i.incidentType, i.severity, i.status, i.description])} />
        </Panel>
        <Panel title="تصاريح العمل" icon={<CheckCircle2 className="h-4 w-4 text-primary" />}>
          <SimpleTable headers={['الرقم', 'النوع', 'العنوان', 'الحالة', 'ينتهي في']} rows={safety.permits.map((p: any) => [p.permitNumber, p.permitType, p.title, p.status, fmtDate(p.validTo)])} />
        </Panel>
      </div>
    );
  };

  const renderCosts = () => {
    const costs = extras?.costs;
    if (!costs) return <EmptyState title="تعذر تحميل التكاليف" icon={Package} />;
    return (
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
          <MiniStat label="أوامر الفترة" value={fmtNum(costs.orders)} icon={<ListChecks className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="مخطط" value={fmtNum(costs.plannedQty)} icon={<Layers className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="مكتمل" value={fmtNum(costs.completedQty)} icon={<CheckCircle2 className="h-3.5 w-3.5 text-success" />} />
          <MiniStat label="تكلفة الإنتاج" value={fmtMoney(costs.completedCost)} icon={<Package className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="تكلفة الوحدة" value={costs.unitCost !== null ? fmtMoney(costs.unitCost) : '—'} icon={<Activity className="h-3.5 w-3.5 text-primary" />} tone="primary" />
          <MiniStat label="ساعات عمل" value={fmtDec(costs.laborHours)} icon={<Timer className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="إنتاجية/عامل" value={fmtDec(costs.productivityPerWorker)} icon={<Users className="h-3.5 w-3.5 text-primary" />} />
          <MiniStat label="تكلفة/ساعة عمل" value={costs.costPerLaborHour !== null ? fmtMoney(costs.costPerLaborHour) : '—'} icon={<Gauge className="h-3.5 w-3.5 text-primary" />} />
        </section>
        <p className="rounded-xl border border-line bg-surface p-3 text-[11px] text-muted">
          الفترة: {costs.period.from} – {costs.period.to} · العمالة بالفرع: {fmtNum(costs.staffCount)} ·
          المصدر: production_orders / production_order_materials × products.cost_price.
        </p>
      </div>
    );
  };

  const renderHistory = () => {
    const history = extras?.history;
    if (!history) return <EmptyState title="تعذر تحميل السجل" icon={RefreshCw} />;
    return (
      <div className="space-y-4">
        <Panel title="الأداء الشهري للمصنع" icon={<BarChart3 className="h-4 w-4 text-primary" />} subtitle="آخر الأشهر من أوامر الإنتاج">
          <SimpleTable headers={['الشهر', 'أوامر', 'مخطط', 'مكتمل', 'توقف (د)', 'نسبة التنفيذ']} rows={history.monthly.map((m) => [
            <span className="font-mono font-bold">{m.month}</span>, fmtNum(m.orders), fmtNum(m.plannedQty), fmtNum(m.completedQty),
            fmtNum(m.downtimeMinutes), fmtPct(m.attainmentPercent),
          ])} />
        </Panel>
        <Panel title="سجل تغييرات إعدادات المصنع" icon={<RefreshCw className="h-4 w-4 text-primary" />} subtitle={`${history.changes.length} تغييرًا`}>
          <SimpleTable headers={['الحقل', 'من', 'إلى', 'بواسطة', 'التاريخ']} rows={history.changes.map((c) => [
            <span className="font-bold">{c.field}</span>, c.oldValue ?? '—', c.newValue ?? '—', c.changedByName ?? c.changedBy ?? '—', c.createdAt,
          ])} />
        </Panel>
      </div>
    );
  };

  const renderTabBody = () => {
    switch (tab) {
      case 'profile':
        return renderProfile();
      case 'structure':
        return renderStructure();
      case 'capacity':
        return renderCapacity();
      case 'workforce':
        return renderWorkforce();
      case 'maintenance':
        return renderMaintenance();
      case 'materials':
        return renderMaterials();
      case 'utilities':
        return renderUtilities();
      case 'safety':
        return renderSafety();
      case 'costs':
        return renderCosts();
      case 'history':
        return renderHistory();
      case 'centers':
        return renderCenters();
      case 'lines':
        return renderLines();
      case 'machines':
        return renderMachines();
      case 'shifts':
        return renderShifts();
      case 'orders':
        return renderOrders();
      case 'alerts':
        return renderAlerts();
      case 'overview':
        return renderOverview();
      default:
        return renderOverview();
    }
  };

  /* ---------------- التصيير ---------------- */

  return (
    <div className="min-h-full bg-surface-sunken p-4 md:p-6">
      <div className="mx-auto max-w-[1600px] space-y-4">
        <PageHeader
          icon={<Factory className="h-6 w-6" />}
          eyebrow="ملف المصنع 360"
          title={site ? site.name : 'ملف المصنع'}
          description="صورة تشغيلية كاملة للمصنع: الطاقة والاستخدام، مراكز العمل والخطوط والماكينات، الورديات، الأوامر المفتوحة والتنبيهات — في شاشة واحدة."
          meta={
            site ? (
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                {site.code && <span className="font-mono">الكود {site.code}</span>}
                {site.city && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" /> {site.city}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    site.isActive ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${site.isActive ? 'bg-success' : 'bg-danger'}`} />
                  {site.isActive ? 'نشط' : 'متوقف'}
                </span>
              </span>
            ) : undefined
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/factories/command-center')}
                className={buttonClass({ variant: 'ghost', size: 'sm' })}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                مركز القيادة
              </button>
              <button
                type="button"
                onClick={() => navigate('/factories')}
                className={buttonClass({ variant: 'secondary', size: 'sm' })}
              >
                المصانع
              </button>
              <button
                type="button"
                onClick={reload}
                disabled={loading || !siteId}
                className={buttonClass({ variant: 'primary', size: 'sm' })}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                تحديث
              </button>
            </div>
          }
        />

        {loading && (
          <div className="rounded-2xl border border-line bg-surface p-10 shadow-sm">
            <LoadingState label="جارٍ تحميل ملف المصنع..." />
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-sm">
            <ErrorState message={error} onRetry={reload} />
          </div>
        )}

        {!loading && !error && !siteId && (
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-sm">
            <EmptyState
              title="لم يتم تحديد مصنع"
              description="افتح صفحة ملف المصنع من مركز قيادة المصانع أو من قائمة المصانع لاختيار مصنع بعينه."
              icon={Factory}
              action={{ label: 'العودة إلى مركز القيادة', onClick: () => navigate('/factories/command-center') }}
            />
          </div>
        )}

        {!loading && !error && siteId && !profile && (
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-sm">
            <EmptyState
              title="المصنع غير موجود"
              description={`لا يوجد مصنع بالمعرّف «${siteId}» في قاعدة البيانات أو أنه محذوف. اختر مصنعًا آخر من القائمة.`}
              icon={Factory}
              action={{ label: 'العودة إلى قائمة المصانع', onClick: () => navigate('/factories') }}
            />
          </div>
        )}

        {!loading && !error && profile && site && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="flex items-start gap-2">
                    <Building2 className="mt-0.5 h-4 w-4 text-muted" />
                    <div>
                      <p className="text-[10px] font-bold text-muted">الشركة</p>
                      <p className="text-xs font-bold text-ink">{site.companyName || '—'}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <GitBranch className="mt-0.5 h-4 w-4 text-muted" />
                    <div>
                      <p className="text-[10px] font-bold text-muted">الفرع</p>
                      <p className="text-xs font-bold text-ink">{site.branchName || '—'}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <Phone className="mt-0.5 h-4 w-4 text-muted" />
                    <div>
                      <p className="text-[10px] font-bold text-muted">الهاتف</p>
                      <p className="text-xs font-bold text-ink" dir="ltr">{site.phone || '—'}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 text-muted" />
                    <div>
                      <p className="text-[10px] font-bold text-muted">العنوان</p>
                      <p className="text-xs font-bold text-ink">{site.address || site.city || '—'}</p>
                    </div>
                  </div>
                  {site.parentSiteId && (
                    <div className="flex items-start gap-2">
                      <Factory className="mt-0.5 h-4 w-4 text-muted" />
                      <div>
                        <p className="text-[10px] font-bold text-muted">الموقع الأب</p>
                        <p className="text-xs font-bold text-ink">{site.parentSiteId}</p>
                      </div>
                    </div>
                  )}
                  {site.siteType && (
                    <div className="flex items-start gap-2">
                      <Boxes className="mt-0.5 h-4 w-4 text-muted" />
                      <div>
                        <p className="text-[10px] font-bold text-muted">نوع الموقع</p>
                        <p className="text-xs font-bold text-ink">{site.siteType}</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="plant-scope-days" className="text-[11px] font-bold text-ink-secondary">
                    النطاق:
                  </label>
                  <select
                    id="plant-scope-days"
                    value={days}
                    onChange={(event) => setDays(Number(event.target.value) || 30)}
                    className="min-h-8 rounded-xl border border-line bg-surface px-2.5 text-xs font-semibold text-ink focus:border-primary focus:outline-none"
                  >
                    {DAY_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        آخر {option} يومًا
                      </option>
                    ))}
                  </select>
                  <Link to={`/manufacturing?site=${site.id}`} className={buttonClass({ variant: 'secondary', size: 'sm' })}>
                    أوامر التصنيع
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link to="/factories/dashboard" className={buttonClass({ variant: 'secondary', size: 'sm' })}>
                    لوحة تحكم المصنع
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </section>

            {summary && (
              <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                <KpiTile
                  label="أوامر مفتوحة"
                  value={fmtNum(summary.openOrders)}
                  icon={<Package className="h-4 w-4 text-primary" />}
                  subtitle={`${fmtNum(summary.inProgressOrders)} قيد التنفيذ`}
                />
                <KpiTile
                  label="أوامر متأخرة"
                  value={fmtNum(summary.lateOrders)}
                  icon={<TrendingDown className="h-4 w-4 text-danger" />}
                  tone={(toNum(summary.lateOrders) ?? 0) > 0 ? 'danger' : 'default'}
                  subtitle="تجاوزت تاريخ الاستحقاق"
                />
                <KpiTile
                  label="الكمية المنتَجة"
                  value={fmtNum(summary.producedQty)}
                  icon={<CheckCircle2 className="h-4 w-4 text-success" />}
                  tone="success"
                  subtitle={`من ${fmtNum(summary.plannedQty)} مخططة`}
                />
                <KpiTile
                  label="مردود (Yield)"
                  value={fmtPct(summary.yieldPercent)}
                  icon={<Gauge className="h-4 w-4 text-primary" />}
                  tone={
                    summary.yieldPercent === null
                      ? 'default'
                      : (toNum(summary.yieldPercent) ?? 0) < 90
                        ? 'warning'
                        : 'success'
                  }
                  subtitle={`هالك ${fmtNum(summary.scrapQty)}`}
                />
                <KpiTile
                  label="OEE"
                  value={fmtPct(summary.oeePercent)}
                  icon={<Activity className="h-4 w-4 text-primary" />}
                  tone={
                    summary.oeePercent === null ? 'default' : (toNum(summary.oeePercent) ?? 0) < 60 ? 'warning' : 'success'
                  }
                  subtitle="الفاعلية الكلية للمعدات"
                />
                <KpiTile
                  label="استخدام الطاقة"
                  value={fmtPct(summary.utilizationPercent)}
                  icon={<Cog className="h-4 w-4 text-primary" />}
                  tone={
                    summary.utilizationPercent === null
                      ? 'default'
                      : (toNum(summary.utilizationPercent) ?? 0) >= 85
                        ? 'danger'
                        : 'default'
                  }
                  subtitle={`مجدول ${fmtMinutes(summary.scheduledMinutes)} / ${fmtMinutes(summary.capacityMinutes)}`}
                />
                <KpiTile
                  label="التوقفات"
                  value={fmtMinutes(summary.downtimeMinutes)}
                  icon={<Timer className="h-4 w-4 text-warning" />}
                  tone={(toNum(summary.downtimeMinutes) ?? 0) > 0 ? 'warning' : 'default'}
                  subtitle={`${fmtNum(summary.downtimeEvents)} حدث توقف`}
                />
                <KpiTile
                  label="نواقص الخامات"
                  value={fmtNum(summary.shortages)}
                  icon={<AlertTriangle className="h-4 w-4 text-danger" />}
                  tone={(toNum(summary.shortages) ?? 0) > 0 ? 'danger' : 'default'}
                  subtitle="مواد بحالة نقص"
                />
                <KpiTile
                  label="جودة محتجزة"
                  value={fmtNum(summary.qcHolds)}
                  icon={<ShieldAlert className="h-4 w-4 text-warning" />}
                  tone={(toNum(summary.qcHolds) ?? 0) > 0 ? 'warning' : 'default'}
                  subtitle="دفعات محتجزة بفحص الجودة"
                />
                <KpiTile
                  label="صيانة مستحقة"
                  value={fmtNum(summary.maintenanceDue)}
                  icon={<Wrench className="h-4 w-4 text-warning" />}
                  tone={
                    (toNum(summary.overdueMaintenance) ?? 0) > 0
                      ? 'danger'
                      : (toNum(summary.maintenanceDue) ?? 0) > 0
                        ? 'warning'
                        : 'default'
                  }
                  subtitle={`متأخرة ${fmtNum(summary.overdueMaintenance)} · أعطال ${fmtNum(summary.openBreakdowns)}`}
                />
                <KpiTile
                  label="قيمة WIP"
                  value={fmtMoney(summary.wipValue)}
                  icon={<Boxes className="h-4 w-4 text-primary" />}
                  tone="primary"
                  subtitle="إنتاج تحت التشغيل"
                />
                <KpiTile
                  label="أوامر إعادة تشغيل"
                  value={fmtNum(summary.reworkOrders)}
                  icon={<RefreshCw className="h-4 w-4 text-warning" />}
                  tone={(toNum(summary.reworkOrders) ?? 0) > 0 ? 'warning' : 'default'}
                  subtitle={`مكتمل ${fmtNum(summary.completedOrders)} أمر`}
                />
              </section>
            )}

            <div className="rounded-2xl border border-line bg-surface p-2 shadow-sm">
              <nav className="flex flex-wrap items-center gap-1" aria-label="تبويبات ملف المصنع">
                {tabs.map((item) => {
                  const active = item.key === tab;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setTab(item.key)}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                        active
                          ? 'bg-primary text-white shadow-sm'
                          : 'text-ink-secondary hover:bg-surface-sunken hover:text-ink'
                      }`}
                    >
                      {item.icon}
                      {item.label}
                      {typeof item.count === 'number' && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${
                            active ? 'bg-white/20 text-white' : 'bg-surface-sunken text-muted'
                          }`}
                        >
                          {fmtNum(item.count)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div>{renderTabBody()}</div>
          </div>
        )}
      </div>
    </div>
  );
};

export default PlantProfilePage;