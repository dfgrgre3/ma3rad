import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, CalendarClock, CheckCircle2, Clock3, Download, Factory, Gauge, Loader2,
  Package, Pencil, Printer, RefreshCw, TrendingDown, Wrench, Warehouse, Wifi, Zap,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { SiteService } from '../../../services/domains/organization/SiteService';
import { FactoryKpiService, KPI_DEFINITIONS, type FactoryDashboardData, type FactoryKpiTarget } from '../../../services/domains/operations/FactoryKpiService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { ToastContext, type ToastApi } from '../../../components/ui/Toast_part01';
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

interface OrderRow { id: string; orderNumber: string; productName: string | null; quantity: number; status: string; priority: string; dueDate: string | null }

const ALL_SITES = '__ALL__';
const inputClass = 'w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-primary';

/** KPI card with target, deviation, owner, last update and data source. */
const KpiCard: React.FC<{
  label: string; value: React.ReactNode; unit?: string; icon: React.ReactNode;
  target?: FactoryKpiTarget | null; source?: string; updatedAt?: string;
  tone?: 'default' | 'warning' | 'danger' | 'success';
}> = ({ label, value, unit, icon, target, source, updatedAt, tone = 'default' }) => {
  const toneCls = tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : 'text-ink';
  const numeric = typeof value === 'number' ? value : null;
  const dev = target && numeric !== null ? Math.round((numeric - target.targetValue) * 100) / 100 : null;
  const good = target && dev !== null ? (target.direction === 'HIGHER_IS_BETTER' ? dev >= 0 : dev <= 0) : null;
  return (
    <div className="rounded-[2px] border border-line bg-surface p-3" title={source ? `المصدر: ${source}` : undefined}>
      <div className="flex items-center justify-between text-xs text-muted"><span>{label}</span>{icon}</div>
      <div className={`mt-1 text-xl font-black ${toneCls}`}>{value}{unit && numeric !== null ? <span className="text-[11px] font-bold text-muted"> {unit}</span> : null}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted">
        <span>المستهدف: {target ? target.targetValue : '—'}</span>
        {dev !== null && (
          <span className={`font-bold ${good ? 'text-success' : 'text-danger'}`}>الانحراف: {dev > 0 ? '+' : ''}{dev}</span>
        )}
      </div>
      {target?.owner && <div className="mt-0.5 text-[10px] text-muted">المالك: {target.owner}</div>}
      {updatedAt && <div className="mt-0.5 text-[10px] text-muted">آخر تحديث: {updatedAt.slice(0, 16).replace('T', ' ')}</div>}
    </div>
  );
};

export const FactoryDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const toastCtx = useContext(ToastContext);
  // The page must render (and still export/report) even outside a ToastProvider (tests, print views).
  const toast: ToastApi = toastCtx ?? { show: () => {}, success: () => {}, error: () => {}, warning: () => {}, info: () => {} };
  const siteService = useMemo(() => new SiteService(), []);
  const kpiService = useMemo(() => new FactoryKpiService(), []);
  const db = useMemo(() => DatabaseManager.getInstance(), []);
  const currentUser = AuthService.getCurrentUser();
  const canEditTargets = PermissionService.can(currentUser, 'ui.branches.factories.update');  const canExport = PermissionService.can(currentUser, 'ui.branches.factories.print');
  const [searchParams] = useSearchParams();

  const [plants, setPlants] = useState<OrgSite[]>([]);
  const [siteId, setSiteId] = useState(() => searchParams.get('site') || '');
  const [periodDays, setPeriodDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<FactoryDashboardData | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [tab, setTab] = useState<'plants' | 'lines' | 'departments' | 'shifts' | 'products'>('plants');
  const [drillLine, setDrillLine] = useState<{ id: string; name: string } | null>(null);
  const [targetModal, setTargetModal] = useState<{ kpiKey: string; targetValue: string; owner: string; scope: 'GLOBAL' | 'SITE' } | null>(null);
  const [savingTarget, setSavingTarget] = useState(false);

  const today = localDateString();

  const loadPlants = useCallback(() => {
    try {
      const list = siteService.getSites({ siteType: 'PLANT', includeInactive: false });
      setPlants(list);
      setSiteId((current) => current || list[0]?.id || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل قائمة المصانع.');
    }
  }, [siteService]);

  useEffect(() => { loadPlants(); }, [loadPlants]);

  const site = useMemo(() => plants.find((p) => p.id === siteId) || null, [plants, siteId]);
  const monthPrefix = today.slice(0, 7);

  interface FactoryKpis { openOrders: number; inProgress: number; lateOrders: number; completedThisMonth: number; downtimeMinutesToday: number; downtimeEventsToday: number; openBreakdowns: number; shortageMaterials: number; shiftsToday: number; openShifts: number; warehouses: number; activeProjects: number }
  const [comparison, setComparison] = useState<Array<{ site: OrgSite; kpis: FactoryKpis }>>([]);

  /** KPI bundle for one plant in comparison mode — one production-order aggregate per plant. */
  const computeSiteKpis = useCallback((siteRow: OrgSite): FactoryKpis => {
    const orderScope = siteRow.branchId ? '(o.site_id = ? OR (o.site_id IS NULL AND o.branch_id = ?))' : 'o.site_id = ?';
    const orderParams = siteRow.branchId ? [siteRow.id, siteRow.branchId] : [siteRow.id];
    const wcScope = siteRow.branchId ? '(wc.site_id = ? OR (wc.site_id IS NULL AND wc.branch_id = ?))' : 'wc.site_id = ?';
    const wcParams = siteRow.branchId ? [siteRow.id, siteRow.branchId] : [siteRow.id];
    const orderStats = db.query<any>(
      `SELECT SUM(CASE WHEN o.status NOT IN ('COMPLETED','CANCELLED') THEN 1 ELSE 0 END) AS openOrders,
              SUM(CASE WHEN o.status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS inProgress,
              SUM(CASE WHEN o.due_date IS NOT NULL AND o.due_date < ? AND o.status NOT IN ('COMPLETED','CANCELLED') THEN 1 ELSE 0 END) AS lateOrders,
              SUM(CASE WHEN o.status = 'COMPLETED' AND substr(COALESCE(o.completed_at, o.updated_at), 1, 7) = ? THEN 1 ELSE 0 END) AS completedThisMonth
       FROM production_orders o WHERE ${orderScope}`,
      [today, monthPrefix, ...orderParams],
    )[0];
    const downtime = db.query<{ minutes: number; events: number }>(
      `SELECT COALESCE(SUM(d.minutes), 0) AS minutes, COUNT(*) AS events
       FROM manufacturing_downtime d JOIN work_centers wc ON wc.id = d.work_center_id
       WHERE substr(COALESCE(d.started_at, d.created_at), 1, 10) = ? AND ${wcScope}`, [today, ...wcParams],
    )[0];
    const breakdowns = db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM cmms_breakdowns b JOIN work_centers wc ON wc.id = b.work_center_id
       WHERE b.status IN ('OPEN','ASSIGNED','IN_PROGRESS') AND ${wcScope}`, wcParams,
    )[0];
    const shortages = db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM production_order_materials m JOIN production_orders o ON o.id = m.order_id
       WHERE m.status = 'SHORTAGE' AND ${orderScope}`, orderParams,
    )[0];
    const shifts = siteRow.branchId
      ? db.query<{ n: number; open: number }>(
          `SELECT COUNT(*) AS n, SUM(CASE WHEN status IN ('PLANNED','OPEN','HANDOVER_PENDING') THEN 1 ELSE 0 END) AS open
           FROM operation_shifts WHERE branch_id = ? AND business_date = ?`, [siteRow.branchId, today],
        )[0]
      : null;
    const warehouses = db.query<{ n: number }>(
      siteRow.branchId
        ? `SELECT COUNT(*) AS n FROM warehouses w WHERE (w.site_id = ? OR (w.site_id IS NULL AND w.branch_id = ?))`
        : `SELECT COUNT(*) AS n FROM warehouses w WHERE w.site_id = ?`,
      siteRow.branchId ? [siteRow.id, siteRow.branchId] : [siteRow.id],
    )[0];
    const projects = db.query<{ n: number }>(
      siteRow.branchId
        ? `SELECT COUNT(*) AS n FROM projects p WHERE (p.site_id = ? OR (p.site_id IS NULL AND p.branch_id = ?)) AND COALESCE(p.status, 'ACTIVE') NOT IN ('COMPLETED','CANCELLED','CLOSED')`
        : `SELECT COUNT(*) AS n FROM projects p WHERE p.site_id = ? AND COALESCE(p.status, 'ACTIVE') NOT IN ('COMPLETED','CANCELLED','CLOSED')`,
      siteRow.branchId ? [siteRow.id, siteRow.branchId] : [siteRow.id],
    )[0];
    return {
      openOrders: Number(orderStats?.openOrders) || 0, inProgress: Number(orderStats?.inProgress) || 0,
      lateOrders: Number(orderStats?.lateOrders) || 0, completedThisMonth: Number(orderStats?.completedThisMonth) || 0,
      downtimeMinutesToday: Number(downtime?.minutes) || 0, downtimeEventsToday: Number(downtime?.events) || 0,
      openBreakdowns: Number(breakdowns?.n) || 0, shortageMaterials: Number(shortages?.n) || 0,
      shiftsToday: Number(shifts?.n) || 0, openShifts: Number(shifts?.open) || 0,
      warehouses: Number(warehouses?.n) || 0, activeProjects: Number(projects?.n) || 0,
    };
  }, [db, today, monthPrefix]);

  const loadOrders = useCallback((lineId?: string | null) => {
    if (!site) { setOrders([]); return; }
    const orderScope = site.branchId
      ? '(o.site_id = ? OR (o.site_id IS NULL AND o.branch_id = ?))'
      : 'o.site_id = ?';
    const params: any[] = site.branchId ? [today, site.id, site.branchId] : [today, site.id];
    let lineClause = '';
    if (lineId) {
      lineClause = ` AND EXISTS (SELECT 1 FROM production_order_operations op JOIN work_centers w ON w.id = op.work_center_id
                                  WHERE op.order_id = o.id AND w.production_line_id = ?)`;
      params.push(lineId);
    }
    try {
      setOrders(db.query<OrderRow>(
        `SELECT o.id, o.order_number AS orderNumber, p.name AS productName,
                o.quantity, o.status, o.priority, o.due_date AS dueDate
         FROM production_orders o LEFT JOIN products p ON p.id = o.product_id
         WHERE ${orderScope} AND o.status NOT IN ('COMPLETED','CANCELLED')${lineClause}
         ORDER BY CASE WHEN o.due_date IS NOT NULL AND o.due_date < ? THEN 0 ELSE 1 END, o.due_date ASC, o.created_at DESC
         LIMIT 15`,
        params,
      ));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل أوامر الإنتاج.');
    }
  }, [site, db, today]);

  useEffect(() => { loadOrders(drillLine?.id ?? null); }, [loadOrders, drillLine]);

  const loadDashboard = useCallback(() => {
    setLoading(true);
    setError(null);
    try {
      // وضع المقارنة: جدول مؤشرات كل المصانع جنبًا إلى جنب (استعلام واحد لكل مصنع).
      if (siteId === ALL_SITES) {
        setData(null);
        setComparison(plants.map((p) => ({ site: p, kpis: computeSiteKpis(p) })));
        return;
      }
      setComparison([]);
      const scope = siteId ? { days: periodDays, siteIds: [siteId] } : { days: periodDays };
      const result = kpiService.getDashboard(scope);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل مؤشرات المصانع.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [kpiService, siteId, periodDays, plants, computeSiteKpis]);

  useEffect(() => { loadDashboard(); }, [loadDashboard]);

  const targetFor = (kpiKey: string) => {
    if (!data) return null;
    return kpiService.resolveTarget(data.targets, kpiKey, siteId && siteId !== ALL_SITES ? siteId : undefined);
  };

  const valueFor = (kpiKey: string): number | null => {
    if (!data) return null;
    const k = data.kpis;
    const map: Record<string, number | null> = {
      oee: k.oee.oee, availability: k.oee.availability, performance: k.oee.performance, quality: k.oee.quality,
      planAttainment: k.planAttainmentPercent, onTimeDelivery: k.onTimeDeliveryPercent,
      laborEfficiency: k.laborEfficiencyPercent, equipmentEfficiency: k.equipmentEfficiencyPercent,
      defectRate: k.defectRatePercent, scrapQty: k.scrapQty, reworkOrders: k.reworkOrders,
      unitCost: k.unitCost, wipValue: k.wipValue, energyPerUnit: k.energyPerUnit,
      lateOrders: k.lateOrders, shortages: k.shortages,
      mtbf: k.maintenance.mtbfHours, mttr: k.maintenance.mttrHours,
    };
    return map[kpiKey] ?? null;
  };


  const exportCsv = () => {
    if (!data || !canExport) return;
    try {
      const csv = kpiService.exportDashboardCsv(data);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `factory-dashboard-${today}.csv`;
      a.click(); URL.revokeObjectURL(url);
      toast.success('تم تصدير المؤشرات');
    } catch (e) { toast.error('تعذر التصدير', e instanceof Error ? e.message : String(e)); }
  };

  const printReport = () => {
    if (!data || !canExport) return;
    try {
      const html = kpiService.buildPeriodicReportHtml(data);
      const win = window.open('', '_blank');
      if (!win) throw new Error('المتصفح منع فتح نافذة التقرير.');
      win.document.write(html); win.document.close(); win.focus(); win.print();
    } catch (e) { toast.error('تعذر إعداد التقرير', e instanceof Error ? e.message : String(e)); }
  };

  const saveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetModal) return;
    setSavingTarget(true);
    try {
      await Promise.resolve(kpiService.saveTarget({
        kpiKey: targetModal.kpiKey,
        scopeType: targetModal.scope,
        scopeId: targetModal.scope === 'SITE' ? (siteId === ALL_SITES ? '' : siteId) : '',
        targetValue: Number(targetModal.targetValue),
        owner: targetModal.owner,
      }));
      toast.success('تم حفظ المستهدف');
      setTargetModal(null);
      loadDashboard();
    } catch (err) {
      toast.error('تعذر حفظ المستهدف', err instanceof Error ? err.message : String(err));
    } finally { setSavingTarget(false); }
  };

  const k = data?.kpis;
  const targetButton = (kpiKey: string) => canEditTargets ? (
    <button type="button" onClick={() => {
      const t = targetFor(kpiKey);
      setTargetModal({ kpiKey, targetValue: t ? String(t.targetValue) : '', owner: t?.owner ?? '', scope: t?.scopeType ?? (siteId && siteId !== ALL_SITES ? 'SITE' : 'GLOBAL') });
    }} className="text-[10px] text-primary hover:underline"><Pencil className="inline h-2.5 w-2.5" /> مستهدف</button>
  ) : null;

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Factory className="h-5 w-5" />}
        eyebrow="إدارة المصنع"
        title="لوحة مؤشرات المصانع"
        description="OEE بتفصيله، الإنتاج المخطط مقابل الفعلي، الجودة والهالك، التكاليف، الطاقة، التسليم، الصيانة، والمقارنات — مع مستهدفات KPI وانحرافاتها."
        actions={
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-success-border bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success">
              <Wifi className="h-3.5 w-3.5" /> مباشر
            </span>
            {canExport && <Button variant="secondary" size="sm" onClick={exportCsv} leadingIcon={<Download className="h-3.5 w-3.5" />}>تصدير CSV</Button>}
            {canExport && <Button variant="secondary" size="sm" onClick={printReport} leadingIcon={<Printer className="h-3.5 w-3.5" />}>التقرير الدوري</Button>}
          </div>
        }
      />

      {/* Factory + period selector */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-3">
          <Factory className="h-4 w-4 text-primary" />
          <label htmlFor="factory-select" className="text-xs font-bold text-ink-secondary">المصنع:</label>
          <select id="factory-select" value={siteId} onChange={(e) => { setSiteId(e.target.value); setDrillLine(null); }}
            className="min-h-8 rounded-[2px] border border-line bg-surface px-2.5 text-xs font-semibold text-ink focus:border-primary focus:outline-none">
            {plants.length === 0 && <option value="">لا توجد مصانع مسجلة</option>}
            {plants.length > 1 && <option value={ALL_SITES}>مقارنة كل المصانع</option>}
            {plants.map((p) => <option key={p.id} value={p.id}>{p.name}{p.code ? ` (${p.code})` : ''}</option>)}
          </select>
          <div className="flex items-center gap-1 rounded-[2px] border border-line bg-surface-muted p-0.5">
            {[7, 30, 90].map((d) => (
              <button key={d} type="button" onClick={() => setPeriodDays(d)}
                className={`rounded-[2px] px-2.5 py-1 text-xs font-bold transition ${periodDays === d ? 'bg-primary text-white' : 'text-ink-secondary hover:bg-surface'}`}>
                {d} يوم
              </button>
            ))}
          </div>
          {site && <span className="text-[11px] text-muted">{site.city ? `${site.city} · ` : ''}{site.branchName ? `الفرع: ${site.branchName}` : ''}</span>}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate('/factories')}>إدارة المصانع</Button>
          <Button variant="primary" size="sm" onClick={loadDashboard} disabled={loading}
            leadingIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}>تحديث</Button>
        </div>
      </section>

      {error && <div className="rounded-[2px] border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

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
                {comparison.map(({ site: rowSite, kpis: kp }) => (
                  <tr key={rowSite.id} onClick={() => setSiteId(rowSite.id)} className="cursor-pointer hover:bg-surface-muted/60">
                    <td className="px-3 py-2">
                      <span className="font-bold text-primary hover:underline">{rowSite.name}</span>
                      {rowSite.code && <span className="mr-1 text-[10px] text-muted">({rowSite.code})</span>}
                    </td>
                    <td className="px-3 py-2 font-semibold">{kp.openOrders}</td>
                    <td className="px-3 py-2">{kp.inProgress}</td>
                    <td className={`px-3 py-2 font-bold ${kp.lateOrders > 0 ? 'text-danger' : 'text-muted'}`}>{kp.lateOrders}</td>
                    <td className="px-3 py-2 text-success">{kp.completedThisMonth}</td>
                    <td className={`px-3 py-2 ${kp.downtimeMinutesToday > 0 ? 'text-warning' : 'text-muted'}`}>{kp.downtimeMinutesToday} د</td>
                    <td className={`px-3 py-2 ${kp.openBreakdowns > 0 ? 'text-warning' : 'text-muted'}`}>{kp.openBreakdowns}</td>
                    <td className={`px-3 py-2 font-bold ${kp.shortageMaterials > 0 ? 'text-danger' : 'text-muted'}`}>{kp.shortageMaterials}</td>
                    <td className="px-3 py-2">{kp.shiftsToday} <span className="text-[10px] text-muted">({kp.openShifts} مفتوحة)</span></td>
                    <td className="px-3 py-2">{kp.warehouses}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {plants.length === 0 && !loading && (
        <div className="rounded-[2px] border border-line bg-surface p-8 text-center text-sm text-muted">
          لا توجد مصانع (مواقع من نوع PLANT) مسجلة بعد. أضف مصنعًا من صفحة «المصانع» لعرض لوحته هنا.
        </div>
      )}

      {loading && <div className="flex items-center justify-center py-8 text-muted"><Loader2 className="h-5 w-5 animate-spin" /></div>}

      {!loading && data && k && (
        <>
          <p className="text-[11px] text-muted">
            الفترة: {data.period.from} ← {data.period.to} ({data.period.days} يومًا) · آخر تحديث: {data.meta.lastUpdated.slice(0, 16).replace('T', ' ')} ·
            المصدر: قاعدة بيانات النظام المحلية (production_orders, production_order_operations, manufacturing_downtime, cmms_breakdowns, facility_utility_readings)
          </p>

          {/* OEE with A/P/Q */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <KpiCard label="OEE" value={k.oee.oee} unit="%" icon={<Gauge className="h-4 w-4 text-primary" />} target={targetFor('oee')} source={data.meta.sources.oee} updatedAt={data.meta.lastUpdated} />
            <KpiCard label="Availability" value={k.oee.availability} unit="%" icon={<Clock3 className="h-4 w-4 text-primary" />} target={targetFor('availability')} source={data.meta.sources.oee} />
            <KpiCard label="Performance" value={k.oee.performance} unit="%" icon={<Gauge className="h-4 w-4 text-warning" />} target={targetFor('performance')} source={data.meta.sources.oee} />
            <KpiCard label="Quality" value={k.oee.quality} unit="%" icon={<CheckCircle2 className="h-4 w-4 text-success" />} target={targetFor('quality')} source={data.meta.sources.oee} />
          </section>

          {/* Production, plan, labor/equipment */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard label="الإنتاج المخطط" value={k.plannedQty} icon={<Package className="h-4 w-4 text-primary" />} source={data.meta.sources.production} updatedAt={data.meta.lastUpdated} />
            <KpiCard label="الإنتاج الفعلي" value={k.producedQty} icon={<Package className="h-4 w-4 text-success" />} source={data.meta.sources.production} />
            <KpiCard label="تنفيذ خطة الإنتاج" value={k.planAttainmentPercent} unit="%" icon={<TrendingDown className="h-4 w-4 text-primary" />} target={targetFor('planAttainment')} source={data.meta.sources.production} />
            <KpiCard label="كفاءة العمالة" value={k.laborEfficiencyPercent} unit="%" icon={<CalendarClock className="h-4 w-4 text-primary" />} target={targetFor('laborEfficiency')} source={data.meta.sources.production} />
            <KpiCard label="كفاءة المعدات" value={k.equipmentEfficiencyPercent} unit="%" icon={<Gauge className="h-4 w-4 text-warning" />} target={targetFor('equipmentEfficiency')} source={data.meta.sources.oee} />
            <KpiCard label="الالتزام بالتسليم" value={k.onTimeDeliveryPercent} unit="%" icon={<CheckCircle2 className="h-4 w-4 text-success" />} target={targetFor('onTimeDelivery')} source={data.meta.sources.delivery} />
          </section>

          {/* Downtime / quality / cost / energy */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <KpiCard label="توقفات مخططة" value={k.downtimePlannedMinutes} unit="دقيقة" icon={<Gauge className="h-4 w-4 text-warning" />} source={data.meta.sources.downtime} />
            <KpiCard label="توقفات غير مخططة" value={k.downtimeUnplannedMinutes} unit="دقيقة" tone={k.downtimeUnplannedMinutes > 0 ? 'warning' : 'default'} icon={<AlertTriangle className="h-4 w-4 text-danger" />} source={data.meta.sources.downtime} />
            <KpiCard label="معدل العيوب" value={k.defectRatePercent} unit="%" icon={<AlertTriangle className="h-4 w-4 text-danger" />} target={targetFor('defectRate')} source={data.meta.sources.oee} />
            <KpiCard label="الهالك" value={k.scrapQty} icon={<TrendingDown className="h-4 w-4 text-danger" />} target={targetFor('scrapQty')} source={data.meta.sources.oee} />
            <KpiCard label="إعادة التشغيل" value={k.reworkOrders} icon={<RefreshCw className="h-4 w-4 text-warning" />} target={targetFor('reworkOrders')} source={data.meta.sources.production} />
            <KpiCard label="تكلفة الوحدة المنتجة" value={k.unitCost} icon={<Package className="h-4 w-4 text-primary" />} target={targetFor('unitCost')} source={data.meta.sources.cost} />
            <KpiCard label="قيمة WIP" value={k.wipValue} icon={<Warehouse className="h-4 w-4 text-primary" />} target={targetFor('wipValue')} source={data.meta.sources.cost} />
            <KpiCard label="استهلاك الطاقة/وحدة" value={k.energyPerUnit} icon={<Zap className="h-4 w-4 text-warning" />} target={targetFor('energyPerUnit')} source={data.meta.sources.energy} />
            <KpiCard label="أوامر متأخرة" value={k.lateOrders} tone={k.lateOrders > 0 ? 'danger' : 'default'} icon={<TrendingDown className="h-4 w-4 text-danger" />} target={targetFor('lateOrders')} source={data.meta.sources.delivery} />
            <KpiCard label="نواقص الخامات" value={k.shortages} tone={k.shortages > 0 ? 'danger' : 'default'} icon={<AlertTriangle className="h-4 w-4 text-danger" />} target={targetFor('shortages')} source={data.meta.sources.alerts} />
          </section>

          {/* Maintenance + alerts */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-[2px] border border-line bg-surface p-3 lg:col-span-2">
              <h2 className="mb-2 flex items-center gap-1 text-xs font-extrabold text-ink"><Wrench className="h-3.5 w-3.5 text-warning" /> مؤشرات الصيانة — المصدر: {data.meta.sources.maintenance}</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <KpiCard label="MTBF" value={k.maintenance.mtbfHours} unit="ساعة" icon={<Wrench className="h-4 w-4 text-primary" />} target={targetFor('mtbf')} source={data.meta.sources.maintenance} />
                <KpiCard label="MTTR" value={k.maintenance.mttrHours} unit="ساعة" icon={<Clock3 className="h-4 w-4 text-warning" />} target={targetFor('mttr')} source={data.meta.sources.maintenance} />
                <KpiCard label="أعطال (الفترة)" value={k.maintenance.breakdowns} icon={<AlertTriangle className="h-4 w-4 text-danger" />} source={data.meta.sources.maintenance} />
                <KpiCard label="أعطال مفتوحة" value={k.openBreakdowns} tone={k.openBreakdowns > 0 ? 'warning' : 'default'} icon={<Wrench className="h-4 w-4 text-warning" />} source={data.meta.sources.maintenance} />
              </div>
            </div>
            <div className="rounded-[2px] border border-line bg-surface">
              <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
                <h2 className="text-xs font-extrabold text-ink">تنبيهات الجودة والسلامة والمخزون</h2>
                <span className="text-[11px] text-muted">{data.alerts.length}</span>
              </header>
              <div className="max-h-64 divide-y divide-line overflow-y-auto">
                {data.alerts.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted">لا توجد تنبيهات في الفترة.</p>
                ) : data.alerts.slice(0, 20).map((a) => (
                  <button key={a.id} type="button" onClick={() => navigate(a.href)}
                    className="flex w-full items-start justify-between gap-2 px-4 py-2 text-right hover:bg-surface-muted/60">
                    <span>
                      <span className={`mb-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${a.severity === 'CRITICAL' ? 'bg-danger-soft text-danger' : a.severity === 'WARNING' ? 'bg-warning-soft text-warning' : 'bg-surface-sunken text-muted'}`}>{a.severity}</span>
                      <span className="block text-xs font-bold text-ink">{a.title}</span>
                      <span className="block text-[10px] text-muted">{a.siteName} · {a.category}</span>
                    </span>
                    <span className="text-xs font-black text-ink">{a.count}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Comparison tabs */}
          <section className="rounded-[2px] border border-line bg-surface">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <h2 className="text-xs font-extrabold text-ink">المقارنات</h2>
              <div className="flex flex-wrap items-center gap-1">
                {([['plants', 'المصانع'], ['lines', 'الخطوط'], ['departments', 'الأقسام'], ['shifts', 'الورديات'], ['products', 'المنتجات']] as const).map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setTab(key)}
                    className={`rounded-[2px] px-2.5 py-1 text-[11px] font-bold ${tab === key ? 'bg-primary text-white' : 'text-ink-secondary hover:bg-surface-muted'}`}>{label}</button>
                ))}
              </div>
            </header>
            <div className="overflow-x-auto">
              {tab === 'plants' && (
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr>
                    {['المصنع', 'مخطط', 'فعلي', 'التنفيذ', 'OEE', 'متأخرة', 'نواقص', 'توقفات', 'WIP', 'تكلفة'].map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.plants.map((p) => (
                      <tr key={p.siteId} onClick={() => { setSiteId(p.siteId); setDrillLine(null); }} className="cursor-pointer hover:bg-surface-muted/60">
                        <td className="px-3 py-2 font-bold text-primary">{p.name}{p.code ? <span className="mr-1 text-[10px] text-muted">({p.code})</span> : null}</td>
                        <td className="px-3 py-2">{p.plannedQty}</td>
                        <td className="px-3 py-2">{p.producedQty}</td>
                        <td className="px-3 py-2">{p.plannedQty > 0 ? Math.round((p.producedQty / p.plannedQty) * 100) : '—'}%</td>
                        <td className="px-3 py-2 font-bold">{p.oeePercent ?? '—'}</td>
                        <td className={`px-3 py-2 ${p.lateOrders > 0 ? 'font-bold text-danger' : 'text-muted'}`}>{p.lateOrders}</td>
                        <td className={`px-3 py-2 ${p.shortages > 0 ? 'font-bold text-danger' : 'text-muted'}`}>{p.shortages}</td>
                        <td className="px-3 py-2">{p.downtimeMinutes} د</td>
                        <td className="px-3 py-2">{p.wipValue}</td>
                        <td className="px-3 py-2">{p.completedCost}</td>
                      </tr>
                    ))}
                    {data.plants.length === 0 && <tr><td colSpan={10} className="px-3 py-8 text-center text-muted">لا توجد بيانات مصانع في الفترة.</td></tr>}
                  </tbody>
                </table>
              )}
              {tab === 'lines' && (
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr>
                    {['خط الإنتاج', 'مراكز العمل', 'دقائق مخططة', 'دقائق فعلية', 'الاستخدام', 'توقفات', 'أوامر'].map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.lines.map((l) => (
                      <tr key={l.id} onClick={() => { setDrillLine({ id: l.id, name: l.name }); setTab('plants'); }} className="cursor-pointer hover:bg-surface-muted/60">
                        <td className="px-3 py-2 font-bold text-primary">{l.name}{l.code ? <span className="mr-1 text-[10px] text-muted">({l.code})</span> : null}</td>
                        <td className="px-3 py-2">{l.workCenters}</td>
                        <td className="px-3 py-2">{l.plannedMinutes}</td>
                        <td className="px-3 py-2">{l.actualMinutes}</td>
                        <td className="px-3 py-2">{l.utilizationPercent ?? '—'}%</td>
                        <td className="px-3 py-2">{l.downtimeMinutes} د</td>
                        <td className="px-3 py-2">{l.orders}</td>
                      </tr>
                    ))}
                    {data.lines.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد خطوط إنتاج مرتبطة بهذه المصانع.</td></tr>}
                  </tbody>
                </table>
              )}
              {tab === 'departments' && (
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr>
                    {['القسم', 'الكود', 'الموظفون', 'مراكز التكلفة', 'أوامر مفتوحة'].map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.departments.map((d) => (
                      <tr key={d.id}><td className="px-3 py-2 font-bold">{d.name}</td><td className="px-3 py-2 font-mono text-[10px] text-muted">{d.code ?? '—'}</td>
                        <td className="px-3 py-2">{d.headcount}</td><td className="px-3 py-2">{d.costCenters}</td><td className="px-3 py-2">{d.openOrders}</td></tr>
                    ))}
                    {data.departments.length === 0 && <tr><td colSpan={5} className="px-3 py-8 text-center text-muted">لا توجد أقسام مرتبطة.</td></tr>}
                  </tbody>
                </table>
              )}
              {tab === 'shifts' && (
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr>
                    {['الوردية', 'دقائق مخططة', 'دقائق فعلية', 'توقفات', 'عمليات'].map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.shifts.map((s) => (
                      <tr key={s.shiftName}><td className="px-3 py-2 font-bold">{s.shiftName}</td><td className="px-3 py-2">{s.plannedMinutes}</td>
                        <td className="px-3 py-2">{s.actualMinutes}</td><td className="px-3 py-2">{s.downtimeMinutes} د</td><td className="px-3 py-2">{s.orders}</td></tr>
                    ))}
                    {data.shifts.length === 0 && <tr><td colSpan={5} className="px-3 py-8 text-center text-muted">لا توجد ورديات تشغيل معرّفة للفترة.</td></tr>}
                  </tbody>
                </table>
              )}
              {tab === 'products' && (
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr>
                    {['المنتج', 'أوامر', 'مخطط', 'مكتمل', 'متأخرة', 'تكلفة الوحدة'].map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.products.map((p) => (
                      <tr key={p.productId}><td className="px-3 py-2 font-bold">{p.productName}</td><td className="px-3 py-2">{p.orders}</td>
                        <td className="px-3 py-2">{p.plannedQty}</td><td className="px-3 py-2">{p.completedQty}</td>
                        <td className={`px-3 py-2 ${p.lateOrders > 0 ? 'font-bold text-danger' : 'text-muted'}`}>{p.lateOrders}</td>
                        <td className="px-3 py-2">{p.unitCost ?? '—'}</td></tr>
                    ))}
                    {data.products.length === 0 && <tr><td colSpan={6} className="px-3 py-8 text-center text-muted">لا توجد أوامر إنتاج في الفترة.</td></tr>}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          {/* Drill-down: open orders of the selected plant / line */}
          <section className="rounded-[2px] border border-line bg-surface">
            <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <h2 className="text-xs font-extrabold text-ink">
                أوامر الإنتاج المفتوحة{drillLine ? ` — الخط: ${drillLine.name}` : site ? ` — ${site.name}` : ''}
              </h2>
              <div className="flex items-center gap-2">
                {drillLine && <button type="button" onClick={() => setDrillLine(null)} className="text-[11px] font-bold text-primary hover:underline">إلغاء تصفية الخط</button>}
                <button type="button" onClick={() => navigate('/manufacturing/orders')} className="text-[11px] font-bold text-primary hover:underline">كل الأوامر</button>
              </div>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr>
                  {['رقم الأمر', 'المنتج', 'الكمية', 'الحالة', 'الأولوية', 'الاستحقاق'].map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {orders.length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-8 text-center text-muted">لا توجد أوامر إنتاج مفتوحة.</td></tr>
                  ) : orders.map((o) => {
                    const st = ORDER_STATUS[o.status] || ORDER_STATUS.PLANNED;
                    const isLate = o.dueDate && o.dueDate < today;
                    return (
                      <tr key={o.id} className="hover:bg-surface-muted/50">
                        <td className="px-3 py-2 font-mono font-bold">
                          <button type="button" onClick={() => navigate(`/manufacturing/orders/${o.id}`)} className="text-primary hover:underline">{o.orderNumber}</button>
                        </td>
                        <td className="px-3 py-2 text-ink-secondary">{o.productName || '—'}</td>
                        <td className="px-3 py-2 font-semibold">{o.quantity}</td>
                        <td className="px-3 py-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${st.cls}`}>{st.label}</span></td>
                        <td className="px-3 py-2 text-[11px] font-bold text-muted">{o.priority}</td>
                        <td className={`px-3 py-2 font-semibold ${isLate ? 'text-danger' : 'text-muted'}`}>{o.dueDate || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Targets & deviation strip for every KPI */}
          <section className="rounded-[2px] border border-line bg-surface p-3">
            <header className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-extrabold text-ink">المستهدفات والانحرافات لكل مؤشر</h2>
              <span className="text-[10px] text-muted">المستهدف الفعّال: الخاص بالمصنع إن وُجد وإلا العام · مالك المؤشر يظهر بجواره</span>
            </header>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {KPI_DEFINITIONS.map((def) => {
                const t = targetFor(def.key);
                const v = valueFor(def.key);
                const dev = t && v !== null ? Math.round((v - t.targetValue) * 100) / 100 : null;
                const good = t && dev !== null ? (t.direction === 'HIGHER_IS_BETTER' ? dev >= 0 : dev <= 0) : null;
                return (
                  <div key={def.key} className="rounded-lg border border-line bg-surface-muted/40 px-2 py-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-ink">{def.label}</span>
                      {targetButton(def.key)}
                    </div>
                    <div className="mt-0.5 text-muted">
                      القيمة: <b className="text-ink">{v ?? '—'}</b> · المستهدف: <b className="text-ink">{t?.targetValue ?? '—'}</b>
                      {dev !== null && <span className={`font-bold ${good ? 'text-success' : 'text-danger'}`}> · {dev > 0 ? '+' : ''}{dev}</span>}
                    </div>
                    {t?.owner && <div className="text-[10px] text-muted">المالك: {t.owner}</div>}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Per-plant OEE breakdown */}
          {data.plants.length > 1 && (
            <section className="rounded-[2px] border border-line bg-surface">
              <header className="border-b border-line px-4 py-2.5"><h2 className="text-xs font-extrabold text-ink">OEE لكل مصنع (A × P × Q)</h2></header>
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr>
                    {['المصنع', 'Availability', 'Performance', 'Quality', 'OEE'].map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.oeeByPlant.map((o) => {
                      const plant = data.plants.find((p) => p.siteId === o.siteId);
                      return (
                        <tr key={o.siteId} className="cursor-pointer hover:bg-surface-muted/60" onClick={() => setSiteId(o.siteId)}>
                          <td className="px-3 py-2 font-bold text-primary">{plant?.name ?? o.siteId}</td>
                          <td className="px-3 py-2">{o.availability ?? '—'}%</td>
                          <td className="px-3 py-2">{o.performance ?? '—'}%</td>
                          <td className="px-3 py-2">{o.quality ?? '—'}%</td>
                          <td className="px-3 py-2 font-black">{o.oee ?? '—'}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {/* Target modal */}
      {targetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-3 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) setTargetModal(null); }}>
          <form onSubmit={saveTarget} className="w-full max-w-md space-y-3 rounded-2xl bg-surface p-5 shadow-2xl">
            <h2 className="text-base font-black">مستهدف KPI — {KPI_DEFINITIONS.find((d) => d.key === targetModal.kpiKey)?.label}</h2>
            <label className="block"><span className="mb-1 block text-xs font-bold">القيمة المستهدفة *</span>
              <input required type="number" step="any" value={targetModal.targetValue} onChange={(e) => setTargetModal({ ...targetModal, targetValue: e.target.value })} className={inputClass} /></label>
            <label className="block"><span className="mb-1 block text-xs font-bold">مالك المؤشر</span>
              <input value={targetModal.owner} onChange={(e) => setTargetModal({ ...targetModal, owner: e.target.value })} className={inputClass} placeholder="اسم المسؤول عن المؤشر" /></label>
            <label className="block"><span className="mb-1 block text-xs font-bold">النطاق</span>
              <select value={targetModal.scope} onChange={(e) => setTargetModal({ ...targetModal, scope: e.target.value as 'GLOBAL' | 'SITE' })} className={inputClass}>
                <option value="GLOBAL">عام (كل المصانع)</option>
                <option value="SITE" disabled={!siteId || siteId === ALL_SITES}>خاص بالمصنع المحدد{site ? ` — ${site.name}` : ''}</option>
              </select></label>
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => setTargetModal(null)}>إلغاء</Button>
              <Button type="submit" variant="primary" size="sm" disabled={savingTarget} leadingIcon={savingTarget ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}>حفظ</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default FactoryDashboardPage;
