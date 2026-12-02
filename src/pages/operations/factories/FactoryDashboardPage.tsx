import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Factory,
  Gauge,
  Loader2,
  Package,
  RefreshCw,
  TrendingDown,
  Warehouse,
  Wrench,
  Wifi,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { SiteService } from '../../../services/domains/organization/SiteService';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { localDateString } from '../../../utils/shared/date';
import type { OrgSite } from '../../../types';

const ORDER_STATUS: Record<string, { label: string; cls: string }> = {
  PLANNED: { label: 'مخطط', cls: 'bg-surface-sunken text-ink-secondary' },
  RELEASED: { label: 'مُفرج', cls: 'bg-accent-soft text-primary' },
  IN_PROGRESS: { label: 'قيد التنفيذ', cls: 'bg-warning-soft text-warning' },
  COMPLETED: { label: 'مكتمل', cls: 'bg-success-soft text-success' },
  CANCELLED: { label: 'ملغي', cls: 'bg-danger-soft text-danger' },
};

const PRIORITY_CLS: Record<string, string> = {
  URGENT: 'text-danger',
  HIGH: 'text-warning',
  MEDIUM: 'text-primary',
  LOW: 'text-muted',
};

interface FactoryKpis {
  openOrders: number;
  inProgress: number;
  lateOrders: number;
  completedThisMonth: number;
  downtimeMinutesToday: number;
  downtimeEventsToday: number;
  openBreakdowns: number;
  shortageMaterials: number;
  shiftsToday: number;
  openShifts: number;
  warehouses: number;
  activeProjects: number;
}

const ALL_SITES = '__ALL__';

interface SiteComparisonRow {
  site: OrgSite;
  kpis: FactoryKpis;
}

interface OrderRow {
  id: string;
  orderNumber: string;
  productName: string | null;
  quantity: number;
  status: string;
  priority: string;
  dueDate: string | null;
}

interface CenterDowntime {
  workCenterId: string;
  name: string;
  minutes: number;
  events: number;
}

const KpiCard: React.FC<{
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  subtitle?: string;
  tone?: 'default' | 'warning' | 'danger' | 'success';
}> = ({ label, value, icon, subtitle, tone = 'default' }) => {
  const toneCls =
    tone === 'danger'
      ? 'text-danger'
      : tone === 'warning'
        ? 'text-warning'
        : tone === 'success'
          ? 'text-success'
          : 'text-ink';
  return (
    <div className="rounded-[2px] border border-line bg-surface p-3">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{label}</span>
        {icon}
      </div>
      <div className={`mt-1.5 text-2xl font-black ${toneCls}`}>{value}</div>
      {subtitle && <div className="mt-0.5 text-[11px] text-muted">{subtitle}</div>}
    </div>
  );
};

export const FactoryDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const siteService = useMemo(() => new SiteService(), []);
  const db = useMemo(() => DatabaseManager.getInstance(), []);
  const [searchParams] = useSearchParams();

  const [plants, setPlants] = useState<OrgSite[]>([]);
  const [siteId, setSiteId] = useState(() => searchParams.get('site') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kpis, setKpis] = useState<FactoryKpis | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [centerDowntime, setCenterDowntime] = useState<CenterDowntime[]>([]);
  const [siteInfo, setSiteInfo] = useState<OrgSite | null>(null);
  const [comparison, setComparison] = useState<SiteComparisonRow[]>([]);

  const today = localDateString();
  const monthPrefix = today.slice(0, 7);

  const loadPlants = useCallback(() => {
    try {
      const list = siteService.getSites({ siteType: 'PLANT', includeInactive: false });
      setPlants(list);
      setSiteId((current) => current || list[0]?.id || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل قائمة المصانع.');
    }
  }, [siteService]);

  useEffect(() => {
    loadPlants();
  }, [loadPlants]);

  /** KPI bundle for one plant — shared by the single-plant view and the
   *  all-plants comparison table. */
  const computeSiteKpis = useCallback((site: OrgSite): FactoryKpis => {
    // نطاق الموقع: site_id مباشر، أو فرع الموقع للسجلات القديمة بلا site_id.
    const orderScope = site.branchId
      ? '(o.site_id = ? OR (o.site_id IS NULL AND o.branch_id = ?))'
      : 'o.site_id = ?';
    const orderParams = site.branchId ? [site.id, site.branchId] : [site.id];
    const wcScope = site.branchId
      ? '(wc.site_id = ? OR (wc.site_id IS NULL AND wc.branch_id = ?))'
      : 'wc.site_id = ?';
    const wcParams = site.branchId ? [site.id, site.branchId] : [site.id];

      const orderStats = db.query<{ status: string; n: number; late: number }>(
        `SELECT o.status AS status, COUNT(*) AS n,
                SUM(CASE WHEN o.due_date IS NOT NULL AND o.due_date < ? AND o.status NOT IN ('COMPLETED','CANCELLED') THEN 1 ELSE 0 END) AS late
         FROM production_orders o
         WHERE ${orderScope}
         GROUP BY o.status`,
        [today, ...orderParams]
      );
      let openOrders = 0;
      let inProgress = 0;
      let lateOrders = 0;
      let completedThisMonth = 0;
      for (const row of orderStats) {
        const n = Number(row.n) || 0;
        if (row.status === 'IN_PROGRESS') inProgress = n;
        if (!['COMPLETED', 'CANCELLED'].includes(row.status)) {
          openOrders += n;
          lateOrders += Number(row.late) || 0;
        }
        if (row.status === 'COMPLETED') {
          const done = db.query<{ n: number }>(
            `SELECT COUNT(*) AS n FROM production_orders o
             WHERE ${orderScope} AND o.status = 'COMPLETED'
               AND substr(COALESCE(o.completed_at, o.updated_at), 1, 7) = ?`,
            [...orderParams, monthPrefix]
          )[0];
          completedThisMonth = Number(done?.n) || 0;
        }
      }

      const downtime = db.query<{ minutes: number; events: number }>(
        `SELECT COALESCE(SUM(d.minutes), 0) AS minutes, COUNT(*) AS events
         FROM manufacturing_downtime d
         JOIN work_centers wc ON wc.id = d.work_center_id
         WHERE substr(COALESCE(d.started_at, d.created_at), 1, 10) = ? AND ${wcScope}`,
        [today, ...wcParams]
      )[0];

      const breakdowns = db.query<{ n: number }>(
        `SELECT COUNT(*) AS n
         FROM cmms_breakdowns b
         JOIN work_centers wc ON wc.id = b.work_center_id
         WHERE b.status IN ('OPEN','ASSIGNED','IN_PROGRESS')
           AND ${wcScope}`,
        wcParams
      )[0];

      const shortages = db.query<{ n: number }>(
        `SELECT COUNT(*) AS n
         FROM production_order_materials m
         JOIN production_orders o ON o.id = m.order_id
         WHERE m.status = 'SHORTAGE' AND ${orderScope}`,
        orderParams
      )[0];

      let shiftsToday = 0;
      let openShifts = 0;
      if (site.branchId) {
        const shifts = db.query<{ n: number; open: number }>(
          `SELECT COUNT(*) AS n,
                  SUM(CASE WHEN status IN ('PLANNED','OPEN','HANDOVER_PENDING') THEN 1 ELSE 0 END) AS open
           FROM operation_shifts WHERE branch_id = ? AND business_date = ?`,
          [site.branchId, today]
        )[0];
        shiftsToday = Number(shifts?.n) || 0;
        openShifts = Number(shifts?.open) || 0;
      }

      const warehouses = db.query<{ n: number }>(
        site.branchId
          ? `SELECT COUNT(*) AS n FROM warehouses w
             WHERE (w.site_id = ? OR (w.site_id IS NULL AND w.branch_id = ?))`
          : `SELECT COUNT(*) AS n FROM warehouses w WHERE w.site_id = ?`,
        site.branchId ? [site.id, site.branchId] : [site.id]
      )[0];

      const projects = db.query<{ n: number }>(
        site.branchId
          ? `SELECT COUNT(*) AS n FROM projects p
             WHERE (p.site_id = ? OR (p.site_id IS NULL AND p.branch_id = ?))
               AND COALESCE(p.status, 'ACTIVE') NOT IN ('COMPLETED','CANCELLED','CLOSED')`
          : `SELECT COUNT(*) AS n FROM projects p
             WHERE p.site_id = ? AND COALESCE(p.status, 'ACTIVE') NOT IN ('COMPLETED','CANCELLED','CLOSED')`,
        site.branchId ? [site.id, site.branchId] : [site.id]
      )[0];

      return {
        openOrders,
        inProgress,
        lateOrders,
        completedThisMonth,
        downtimeMinutesToday: Number(downtime?.minutes) || 0,
        downtimeEventsToday: Number(downtime?.events) || 0,
        openBreakdowns: Number(breakdowns?.n) || 0,
        shortageMaterials: Number(shortages?.n) || 0,
        shiftsToday,
        openShifts,
        warehouses: Number(warehouses?.n) || 0,
        activeProjects: Number(projects?.n) || 0,
      };
  }, [db, today, monthPrefix]);

  const loadDashboard = useCallback(() => {
    if (!siteId) {
      setKpis(null);
      setOrders([]);
      setCenterDowntime([]);
      setSiteInfo(null);
      setComparison([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // وضع المقارنة: مؤشرات كل المصانع جنبًا إلى جنب.
      if (siteId === ALL_SITES) {
        setKpis(null);
        setOrders([]);
        setCenterDowntime([]);
        setSiteInfo(null);
        setComparison(plants.map((p) => ({ site: p, kpis: computeSiteKpis(p) })));
        return;
      }
      setComparison([]);

      const site = plants.find((p) => p.id === siteId) || null;
      setSiteInfo(site);
      if (!site) throw new Error('المصنع المحدد غير موجود.');

      // نطاق الموقع: site_id مباشر، أو فرع الموقع للسجلات القديمة بلا site_id.
      const orderScope = site.branchId
        ? '(o.site_id = ? OR (o.site_id IS NULL AND o.branch_id = ?))'
        : 'o.site_id = ?';
      const orderParams = site.branchId ? [siteId, site.branchId] : [siteId];
      const wcScope = site.branchId
        ? '(wc.site_id = ? OR (wc.site_id IS NULL AND wc.branch_id = ?))'
        : 'wc.site_id = ?';
      const wcParams = site.branchId ? [siteId, site.branchId] : [siteId];

      setKpis(computeSiteKpis(site));

      setOrders(
        db.query<OrderRow>(
          `SELECT o.id, o.order_number AS orderNumber, p.name AS productName,
                  o.quantity, o.status, o.priority, o.due_date AS dueDate
           FROM production_orders o
           LEFT JOIN products p ON p.id = o.product_id
           WHERE ${orderScope} AND o.status NOT IN ('COMPLETED','CANCELLED')
           ORDER BY CASE WHEN o.due_date IS NOT NULL AND o.due_date < ? THEN 0 ELSE 1 END,
                    o.due_date ASC, o.created_at DESC
           LIMIT 15`,
          [today, ...orderParams]
        )
      );

      setCenterDowntime(
        db.query<CenterDowntime>(
          `SELECT wc.id AS workCenterId, wc.name,
                  COALESCE(SUM(d.minutes), 0) AS minutes, COUNT(*) AS events
           FROM work_centers wc
           LEFT JOIN manufacturing_downtime d
             ON d.work_center_id = wc.id
            AND substr(COALESCE(d.started_at, d.created_at), 1, 10) = ?
           WHERE ${wcScope}
           GROUP BY wc.id, wc.name
           HAVING events > 0
           ORDER BY minutes DESC
           LIMIT 10`,
          [today, ...wcParams]
        )
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل مؤشرات المصنع.');
    } finally {
      setLoading(false);
    }
  }, [siteId, plants, db, today, monthPrefix, computeSiteKpis]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Factory className="h-5 w-5" />}
        eyebrow="إدارة المصنع"
        title="لوحة تحكم المصنع"
        description="مؤشرات المصنع المحدد: أوامر الإنتاج، خطوط العمل والتوقفات، الورديات، والتنبيهات التشغيلية — لحظيًا من بيانات النظام."
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-success-border bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success">
            <Wifi className="h-3.5 w-3.5" />
            مباشر
          </span>
        }
      />

      {/* Factory selector */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-3">
          <Factory className="h-4 w-4 text-primary" />
          <label htmlFor="factory-select" className="text-xs font-bold text-ink-secondary">
            المصنع:
          </label>
          <select
            id="factory-select"
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            className="min-h-8 rounded-[2px] border border-line bg-surface px-2.5 text-xs font-semibold text-ink focus:border-primary focus:outline-none"
          >
            {plants.length === 0 && <option value="">لا توجد مصانع مسجلة</option>}
            {plants.length > 1 && <option value={ALL_SITES}>مقارنة كل المصانع</option>}
            {plants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.code ? ` (${p.code})` : ''}
                {p.companyName ? ` — ${p.companyName}` : ''}
              </option>
            ))}
          </select>
          {siteInfo && (
            <span className="text-[11px] text-muted">
              {siteInfo.city ? `${siteInfo.city} · ` : ''}
              {siteInfo.branchName ? `الفرع: ${siteInfo.branchName}` : ''}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate('/factories')}>
            إدارة المصانع
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={loadDashboard}
            disabled={loading || !siteId}
            leadingIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
          >
            تحديث
          </Button>
        </div>
      </section>

      {error && (
        <div className="rounded-[2px] border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">
          {error}
        </div>
      )}

      {plants.length === 0 && !loading && (
        <div className="rounded-[2px] border border-line bg-surface p-8 text-center text-sm text-muted">
          لا توجد مصانع (مواقع من نوع PLANT) مسجلة بعد. أضف مصنعًا من صفحة «المصانع» لعرض لوحته هنا.
        </div>
      )}

      {comparison.length > 0 && (
        <section className="rounded-[2px] border border-line bg-surface">
          <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <h2 className="text-xs font-extrabold text-ink">مقارنة المصانع — المؤشرات التشغيلية</h2>
            <span className="text-[11px] text-muted">اضغط على مصنع لعرض لوحته التفصيلية</span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                <tr>
                  <th className="px-3 py-2 font-bold">المصنع</th>
                  <th className="px-3 py-2 font-bold">أوامر مفتوحة</th>
                  <th className="px-3 py-2 font-bold">قيد التنفيذ</th>
                  <th className="px-3 py-2 font-bold">متأخرة</th>
                  <th className="px-3 py-2 font-bold">مكتملة الشهر</th>
                  <th className="px-3 py-2 font-bold">توقفات اليوم</th>
                  <th className="px-3 py-2 font-bold">صيانة مفتوحة</th>
                  <th className="px-3 py-2 font-bold">نقص خامات</th>
                  <th className="px-3 py-2 font-bold">ورديات اليوم</th>
                  <th className="px-3 py-2 font-bold">مخازن</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {comparison.map(({ site, kpis: k }) => (
                  <tr
                    key={site.id}
                    onClick={() => setSiteId(site.id)}
                    className="cursor-pointer hover:bg-surface-muted/60"
                  >
                    <td className="px-3 py-2">
                      <span className="font-bold text-primary hover:underline">{site.name}</span>
                      {site.code && <span className="mr-1 text-[10px] text-muted">({site.code})</span>}
                    </td>
                    <td className="px-3 py-2 font-semibold">{k.openOrders}</td>
                    <td className="px-3 py-2">{k.inProgress}</td>
                    <td className={`px-3 py-2 font-bold ${k.lateOrders > 0 ? 'text-danger' : 'text-muted'}`}>{k.lateOrders}</td>
                    <td className="px-3 py-2 text-success">{k.completedThisMonth}</td>
                    <td className={`px-3 py-2 ${k.downtimeMinutesToday > 0 ? 'text-warning' : 'text-muted'}`}>{k.downtimeMinutesToday} د</td>
                    <td className={`px-3 py-2 ${k.openBreakdowns > 0 ? 'text-warning' : 'text-muted'}`}>{k.openBreakdowns}</td>
                    <td className={`px-3 py-2 font-bold ${k.shortageMaterials > 0 ? 'text-danger' : 'text-muted'}`}>{k.shortageMaterials}</td>
                    <td className="px-3 py-2">{k.shiftsToday} <span className="text-[10px] text-muted">({k.openShifts} مفتوحة)</span></td>
                    <td className="px-3 py-2">{k.warehouses}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {kpis && (
        <>
          {/* Production KPIs */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard
              label="أوامر مفتوحة"
              value={kpis.openOrders}
              icon={<Package className="h-4 w-4 text-primary" />}
              subtitle={`${kpis.inProgress} قيد التنفيذ`}
            />
            <KpiCard
              label="أوامر متأخرة"
              value={kpis.lateOrders}
              icon={<TrendingDown className="h-4 w-4 text-danger" />}
              tone={kpis.lateOrders > 0 ? 'danger' : 'default'}
              subtitle="تجاوزت تاريخ الاستحقاق"
            />
            <KpiCard
              label="مكتملة هذا الشهر"
              value={kpis.completedThisMonth}
              icon={<CheckCircle2 className="h-4 w-4 text-success" />}
              tone="success"
            />
            <KpiCard
              label="توقفات اليوم"
              value={`${kpis.downtimeMinutesToday} د`}
              icon={<Gauge className="h-4 w-4 text-warning" />}
              tone={kpis.downtimeMinutesToday > 0 ? 'warning' : 'default'}
              subtitle={`${kpis.downtimeEventsToday} حدث توقف`}
            />
            <KpiCard
              label="بلاغات صيانة مفتوحة"
              value={kpis.openBreakdowns}
              icon={<Wrench className="h-4 w-4 text-warning" />}
              tone={kpis.openBreakdowns > 0 ? 'warning' : 'default'}
            />
            <KpiCard
              label="نقص خامات"
              value={kpis.shortageMaterials}
              icon={<AlertTriangle className="h-4 w-4 text-danger" />}
              tone={kpis.shortageMaterials > 0 ? 'danger' : 'default'}
              subtitle="مواد بحالة نقص في الأوامر"
            />
          </section>

          {/* Structure + shifts strip */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => navigate('/operations/shifts')}
              className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5 text-right transition hover:border-primary/50 hover:bg-surface-muted"
            >
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-muted">
                <CalendarClock className="h-3.5 w-3.5" /> ورديات اليوم
              </span>
              <span className={`text-sm font-black ${kpis.openShifts > 0 ? 'text-primary' : 'text-ink'}`}>
                {kpis.shiftsToday} ({kpis.openShifts} مفتوحة)
              </span>
            </button>
            <div className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-muted">
                <Warehouse className="h-3.5 w-3.5" /> مخازن المصنع
              </span>
              <span className="text-sm font-black text-ink">{kpis.warehouses}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/projects${siteInfo?.companyId ? `?company=${siteInfo.companyId}` : ''}`)}
              className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5 text-right transition hover:border-primary/50 hover:bg-surface-muted"
            >
              <span className="text-[11px] font-bold text-muted">مشاريع نشطة</span>
              <span className="text-sm font-black text-ink">{kpis.activeProjects}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(`/manufacturing/lines`)}
              className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5 text-right transition hover:border-primary/50 hover:bg-surface-muted"
            >
              <span className="text-[11px] font-bold text-muted">مراقبة خطوط الإنتاج</span>
              <span className="text-sm font-black text-primary">عرض</span>
            </button>
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Open orders */}
            <section className="rounded-[2px] border border-line bg-surface lg:col-span-2">
              <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h2 className="text-xs font-extrabold text-ink">أوامر الإنتاج المفتوحة</h2>
                <button
                  type="button"
                  onClick={() => navigate(`/manufacturing/orders`)}
                  className="text-[11px] font-bold text-primary hover:underline"
                >
                  كل الأوامر
                </button>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                    <tr>
                      <th className="px-3 py-2 font-bold">رقم الأمر</th>
                      <th className="px-3 py-2 font-bold">المنتج</th>
                      <th className="px-3 py-2 font-bold">الكمية</th>
                      <th className="px-3 py-2 font-bold">الحالة</th>
                      <th className="px-3 py-2 font-bold">الأولوية</th>
                      <th className="px-3 py-2 font-bold">الاستحقاق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {orders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-8 text-center text-muted">
                          لا توجد أوامر إنتاج مفتوحة لهذا المصنع.
                        </td>
                      </tr>
                    ) : (
                      orders.map((o) => {
                        const st = ORDER_STATUS[o.status] || ORDER_STATUS.PLANNED;
                        const isLate = o.dueDate && o.dueDate < today;
                        return (
                          <tr key={o.id} className="hover:bg-surface-muted/50">
                            <td className="px-3 py-2 font-mono font-bold">
                              <button
                                type="button"
                                onClick={() => navigate(`/manufacturing/orders/${o.id}`)}
                                className="text-primary hover:underline"
                              >
                                {o.orderNumber}
                              </button>
                            </td>
                            <td className="px-3 py-2 text-ink-secondary">{o.productName || '—'}</td>
                            <td className="px-3 py-2 font-semibold">{o.quantity}</td>
                            <td className="px-3 py-2">
                              <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${st.cls}`}>
                                {st.label}
                              </span>
                            </td>
                            <td className={`px-3 py-2 text-[11px] font-bold ${PRIORITY_CLS[o.priority] || 'text-muted'}`}>
                              {o.priority}
                            </td>
                            <td className={`px-3 py-2 font-semibold ${isLate ? 'text-danger' : 'text-muted'}`}>
                              {o.dueDate || '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Downtime by work center */}
            <section className="rounded-[2px] border border-line bg-surface">
              <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h2 className="text-xs font-extrabold text-ink">التوقفات حسب مركز العمل — اليوم</h2>
                <Gauge className="h-4 w-4 text-warning" />
              </header>
              <div className="divide-y divide-line">
                {centerDowntime.length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted">لا توجد توقفات مسجلة اليوم.</p>
                ) : (
                  centerDowntime.map((c) => (
                    <div key={c.workCenterId} className="flex items-center justify-between px-4 py-2.5">
                      <span className="text-xs font-bold text-ink">{c.name}</span>
                      <span className="text-[11px] font-semibold text-muted">
                        {c.minutes} د · {c.events} حدث
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      )}

      {loading && plants.length > 0 && (
        <div className="flex items-center justify-center py-6 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}
    </div>
  );
};

export default FactoryDashboardPage;
