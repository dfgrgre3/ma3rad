import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowUpDown,
  Boxes,
  Building2,
  ChevronDown,
  ChevronUp,
  Download,
  Factory,
  Gauge,
  Info,
  Package,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Timer,
  TrendingUp,
  UserCheck,
  Wallet,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, StatCard } from '../../../components/ui/Card';
import { FilterToolbar } from '../../../components/ui/FilterToolbar';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { EmptyState, LoadingState } from '../../../components/ui/StateViews';
import { useToast } from '../../../components/ui/Toast';
import { FactoryLineChart } from '../../../components/factories/FactoryLineChart';
import {
  clockNow,
  dateRangeFromDays,
  fmtInt,
  fmtPct,
  normalizeDateRange,
  safe,
  shortDate,
} from '../../../components/factories/factoryFormat';
import { ExportService } from '../../../services/shared/ExportService';
import { exportToExcel } from '../../../utils/export/export';
import { SiteService } from '../../../services/domains/organization/SiteService';
import {
  FactoryOperationsService,
  type FactoryAlert,
  type FactoryAlertCategory,
  type FactoryAlertSeverity,
  type FactoryOpsScope,
  type FactoryPlantSummary,
  type FactoryTotals,
  type FactoryTrendPoint,
} from '../../../services/domains/operations/FactoryOperationsService';
import { localDateString } from '../../../utils/shared/date';
import { useAutoRefresh } from '../../restaurant/shared/useAutoRefresh';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import {
  FactoryIncidentService,
  type CrisisBoard,
  type FactoryIncident,
  type IncidentImpact,
  type IncidentStatus,
  type IncidentTimelineEvent,
  type MachineConnectivityRow,
  type SlaMetrics,
} from '../../../services/domains/operations/FactoryIncidentService';

const ACTIVE_INCIDENT_STATUSES: IncidentStatus[] = ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'];

const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  OPEN: 'مفتوح', ACKNOWLEDGED: 'مُقر', IN_PROGRESS: 'قيد المعالجة', RESOLVED: 'محلول', CLOSED: 'مغلق',
};

const minsLabel = (minutes: number | null): string => {
  if (minutes === null) return '—';
  if (Math.abs(minutes) >= 60) return `${Math.round(minutes / 6) / 10} ساعة`;
  return `${Math.round(minutes)} دقيقة`;
};

/* ------------------------------------------------------------------ */
/*  ثوابت العرض                                                        */
/* ------------------------------------------------------------------ */

const DAY_OPTIONS = [7, 30, 90] as const;
type DayOption = (typeof DAY_OPTIONS)[number];

const SEVERITY_META: Record<
  FactoryAlertSeverity,
  { label: string; order: number; badge: string; icon: React.ReactNode }
> = {
  CRITICAL: {
    label: 'حرج',
    order: 0,
    badge: 'border-danger-border bg-danger-soft text-danger',
    icon: <AlertOctagon className="h-3.5 w-3.5" />,
  },
  WARNING: {
    label: 'تحذير',
    order: 1,
    badge: 'border-warning-border bg-warning-soft text-warning',
    icon: <AlertTriangle className="h-3.5 w-3.5" />,
  },
  INFO: {
    label: 'معلومات',
    order: 2,
    badge: 'border-accent-border bg-accent-soft text-accent-text',
    icon: <Info className="h-3.5 w-3.5" />,
  },
};

const SEVERITY_ORDER: FactoryAlertSeverity[] = ['CRITICAL', 'WARNING', 'INFO'];

const CATEGORY_LABEL: Record<FactoryAlertCategory, string> = {
  ORDERS: 'الأوامر',
  MATERIALS: 'المواد',
  QUALITY: 'الجودة',
  MAINTENANCE: 'الصيانة',
  HSE: 'السلامة',
  CAPACITY: 'الطاقة الإنتاجية',
  DOWNTIME: 'التوقفات',
};

const categoryLabel = (category: string): string =>
  CATEGORY_LABEL[category as FactoryAlertCategory] ?? category;

/* ------------------------------------------------------------------ */
/*  أدوات مساعدة                                                       */
/* ------------------------------------------------------------------ */

/** صف المصنع يعتبر متعثرًا إذا تجاوزت مؤشراته حدودًا تشغيلية منطقية. */
function rowTone(row: FactoryPlantSummary): string {
  const critical =
    row.lateOrders > 0 ||
    row.openBreakdowns > 0 ||
    (row.oeePercent != null && row.oeePercent < 55) ||
    (row.utilizationPercent != null && row.utilizationPercent < 40);
  if (critical) return 'bg-danger-soft/40';
  const warn =
    row.shortages > 0 ||
    row.overdueMaintenance > 0 ||
    row.qcHolds > 0 ||
    row.openHseIncidents > 0 ||
    (row.utilizationPercent != null && row.utilizationPercent < 65);
  if (warn) return 'bg-warning-soft/40';
  return '';
}

function plantStatus(row: FactoryPlantSummary): { label: string; cls: string } {
  if (!row.isActive) return { label: 'متوقف', cls: 'bg-surface-sunken text-muted border-line' };
  if (row.lateOrders > 0 || row.openBreakdowns > 0) {
    return { label: 'متعثر', cls: 'bg-danger-soft text-danger border-danger-border' };
  }
  if (row.shortages > 0 || row.overdueMaintenance > 0) {
    return { label: 'تحت المتابعة', cls: 'bg-warning-soft text-warning border-warning-border' };
  }
  return { label: 'يعمل', cls: 'bg-success-soft text-success border-success-border' };
}

/* ------------------------------------------------------------------ */
/*  الصفحة                                                             */
/* ------------------------------------------------------------------ */

type SortKey =
  | 'name'
  | 'isActive'
  | 'openOrders'
  | 'lateOrders'
  | 'producedQty'
  | 'oeePercent'
  | 'utilizationPercent'
  | 'downtimeMinutes'
  | 'shortages'
  | 'maintenanceDue'
  | 'qcHolds'
  | 'openHseIncidents';

export const FactoryCommandCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const svc = useMemo(() => new FactoryOperationsService(), []);
  const siteService = useMemo(() => new SiteService(), []);
  const incidentService = useMemo(() => new FactoryIncidentService(), []);
  const canManageIncidents = PermissionService.can(AuthService.getCurrentUser(), 'ui.branches.factory_command_center.manage');
  const [searchParams] = useSearchParams();

  const [days, setDays] = useState<DayOption>(() => {
    const parsed = Number(searchParams.get('days'));
    return parsed === 7 || parsed === 30 || parsed === 90 ? parsed : 30;
  });
  const [rangeMode, setRangeMode] = useState<'preset' | 'custom'>(() =>
    searchParams.get('from') || searchParams.get('to') ? 'custom' : 'preset',
  );
  const initialRange = useMemo(() => dateRangeFromDays(30), []);
  const [fromDate, setFromDate] = useState(() => searchParams.get('from') ?? initialRange.from);
  const [toDate, setToDate] = useState(() => searchParams.get('to') ?? initialRange.to);
  const [companyId, setCompanyId] = useState(() => searchParams.get('company') ?? '');
  const [searchText, setSearchText] = useState('');

  const [summaries, setSummaries] = useState<FactoryPlantSummary[]>([]);
  const [totals, setTotals] = useState<FactoryTotals | null>(null);
  const [alerts, setAlerts] = useState<FactoryAlert[]>([]);
  const [trend, setTrend] = useState<FactoryTrendPoint[]>([]);
  const [companies, setCompanies] = useState<Array<{ id: string; name: string }>>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string>('');

  const [sortKey, setSortKey] = useState<SortKey>('lateOrders');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  /* ----- Incident board, SLA, connectivity and crisis mode ----- */
  const [incidents, setIncidents] = useState<FactoryIncident[]>([]);
  const [sla, setSla] = useState<SlaMetrics | null>(null);
  const [connectivity, setConnectivity] = useState<{ rows: MachineConnectivityRow[]; offline: number; stale: number } | null>(null);
  const [crisisBoard, setCrisisBoard] = useState<CrisisBoard | null>(null);
  const [crisisMode, setCrisisMode] = useState(false);
  const [incidentFilter, setIncidentFilter] = useState<{ severity: '' | FactoryAlertSeverity; category: string; owner: string; minAge: '' | '1' | '4' | '24'; search: string }>({
    severity: '', category: '', owner: '', minAge: '', search: '',
  });
  const [selectedIncident, setSelectedIncident] = useState<FactoryIncident | null>(null);
  const [incidentEvents, setIncidentEvents] = useState<IncidentTimelineEvent[]>([]);
  const [incidentImpact, setIncidentImpact] = useState<IncidentImpact | null>(null);
  const [incidentAction, setIncidentAction] = useState<{ incident: FactoryIncident; mode: 'ack' | 'assign' | 'contain' | 'recover' | 'resolve'; assignedTo: string; team: string; notes: string } | null>(null);
  const [incidentSaving, setIncidentSaving] = useState(false);

  const scope = useMemo<FactoryOpsScope>(() => {
    const base: FactoryOpsScope = { companyId: companyId || undefined };
    if (rangeMode === 'custom') {
      const range = normalizeDateRange(fromDate, toDate);
      if (range) return { ...base, from: range.from, to: range.to };
    }
    return { ...base, days };
  }, [days, rangeMode, fromDate, toDate, companyId]);

  /** نص النافذة الزمنية الفعلي للعرض في العناوين. */
  const rangeLabel = useMemo(() => {
    if (rangeMode === 'custom') {
      const range = normalizeDateRange(fromDate, toDate);
      return range ? shortDate(range.from) + ' – ' + shortDate(range.to) : String(days) + ' يومًا';
    }
    return String(days) + ' يومًا';
  }, [rangeMode, fromDate, toDate, days]);

  /* ----- الشركات من الشجرة التنظيمية (اختياري للفلترة) ----- */
  useEffect(() => {
    try {
      const tree = siteService.getOrganizationTree() ?? [];
      const map = new Map<string, string>();
      for (const company of tree) {
        if (company?.id) map.set(company.id, company.name || company.code || company.id);
      }
      setCompanies(Array.from(map, ([id, name]) => ({ id, name })));
    } catch {
      setCompanies([]);
    }
  }, [siteService]);

  /* ----- تحميل البيانات ----- */
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    try {
      const rawSummaries = safe(() => svc.getPlantSummaries(scope), [] as FactoryPlantSummary[]);
      const plants = (Array.isArray(rawSummaries) ? rawSummaries : []).filter(
        (row): row is FactoryPlantSummary => Boolean(row && row.siteId),
      );
      setSummaries(plants);

      const nextTotals = safe(() => svc.getTotals(plants), null as FactoryTotals | null);
      setTotals(nextTotals);

      const rawAlerts = safe(() => svc.getAlerts(plants), [] as FactoryAlert[]);
      setAlerts((Array.isArray(rawAlerts) ? rawAlerts : []).filter((a): a is FactoryAlert => Boolean(a)));

      const rawTrend = safe(() => svc.getTrend(scope), [] as FactoryTrendPoint[]);
      setTrend((Array.isArray(rawTrend) ? rawTrend : []).filter((p): p is FactoryTrendPoint => Boolean(p)));

      setUpdatedAt(clockNow());
    } catch (e) {
      setSummaries([]);
      setAlerts([]);
      setTrend([]);
      setTotals(null);
      setError(e instanceof Error ? e.message : 'تعذر تحميل بيانات مركز قيادة المصانع.');
    } finally {
      setLoading(false);
    }
  }, [svc, scope]);

  useEffect(() => {
    load();
  }, [load]);

  /* ----- تحديث تلقائي اختياري (مراقبة مستمرة للمصانع الضخمة) ----- */
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(load, 60_000, false);

  /* ----- Incident board: sync alerts into persisted incidents, SLA, connectivity, crisis ----- */
  const loadIncidents = useCallback(() => {
    try {
      incidentService.syncFromAlerts(scope);
      setIncidents(incidentService.listIncidents({
        status: 'ACTIVE',
        siteId: searchParams.get('site') || undefined,
        severity: incidentFilter.severity || undefined,
        category: incidentFilter.category || undefined,
        assignedTo: incidentFilter.owner.trim() || undefined,
        minAgeHours: incidentFilter.minAge ? Number(incidentFilter.minAge) : undefined,
        search: incidentFilter.search.trim() || undefined,
      }));
      setSla(incidentService.getSlaMetrics(scope));
      setConnectivity(incidentService.getMachineConnectivity(scope));
      setCrisisBoard(incidentService.getCrisisBoard(scope));
    } catch (e) {
      toast.error('تعذر تحميل لوحة الحوادث', e instanceof Error ? e.message : String(e));
    }
  }, [incidentService, scope, incidentFilter, searchParams, toast]);

  useEffect(() => { loadIncidents(); }, [loadIncidents]);

  const openIncident = useCallback((incident: FactoryIncident) => {
    setSelectedIncident(incident);
    try { setIncidentEvents(incidentService.getTimeline(incident.id)); } catch { setIncidentEvents([]); }
    try { setIncidentImpact(incidentService.getImpact(incident)); } catch { setIncidentImpact(null); }
  }, [incidentService]);

  const submitIncidentAction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!incidentAction) return;
    setIncidentSaving(true);
    try {
      const { incident, mode, assignedTo, team, notes } = incidentAction;
      if (mode === 'ack') incidentService.acknowledge(incident.id, { assignedTo, assignedTeam: team, notes });
      else if (mode === 'assign') incidentService.assign(incident.id, { assignedTo, assignedTeam: team, notes });
      else if (mode === 'contain') incidentService.startContainment(incident.id, notes);
      else if (mode === 'recover') incidentService.recordRecovery(incident.id, notes);
      else incidentService.resolve(incident.id, notes);
      toast.success('تم تنفيذ الإجراء على الحادث');
      setIncidentAction(null);
      loadIncidents();
      if (selectedIncident?.id === incident.id) {
        const refreshed = incidentService.getIncident(incident.id);
        if (refreshed) openIncident(refreshed);
      }
    } catch (e) {
      toast.error('تعذر تنفيذ الإجراء', e instanceof Error ? e.message : String(e));
    } finally {
      setIncidentSaving(false);
    }
  };

  const incidentActionModal = (mode: 'ack' | 'assign' | 'contain' | 'recover' | 'resolve', incident: FactoryIncident, presetTeam = '') =>
    setIncidentAction({ incident, mode, assignedTo: incident.assignedTo ?? '', team: presetTeam || incident.assignedTeam || '', notes: '' });

  /* ----- الشركات المتاحة للفلترة (من الشجرة أو من الملخصات) ----- */
  const companyOptions = useMemo(() => {
    if (companies.length > 0) return companies;
    const map = new Map<string, string>();
    for (const row of summaries) {
      if (row.companyId) map.set(row.companyId, row.companyName || row.companyId);
    }
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) =>
      a.name.localeCompare(b.name, 'ar'),
    );
  }, [companies, summaries]);

  /* ----- البحث النصي عن مصنع ----- */
  const visiblePlants = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return summaries;
    return summaries.filter((row) =>
      [row.name, row.code, row.city, row.companyName, row.branchName]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(term)),
    );
  }, [summaries, searchText]);

  const sortedPlants = useMemo(() => {
    const rows = visiblePlants.slice();
    rows.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      const aText = typeof av === 'string' ? av : null;
      const bText = typeof bv === 'string' ? bv : null;
      if (aText !== null || bText !== null) {
        const cmp = (aText ?? '').localeCompare(bText ?? '', 'ar');
        return sortDir === 'asc' ? cmp : -cmp;
      }
      const aNum = typeof av === 'number' ? av : typeof av === 'boolean' ? (av ? 1 : 0) : null;
      const bNum = typeof bv === 'number' ? bv : typeof bv === 'boolean' ? (bv ? 1 : 0) : null;
      if (aNum === null && bNum === null) return 0;
      if (aNum === null) return 1;
      if (bNum === null) return -1;
      return sortDir === 'asc' ? aNum - bNum : bNum - aNum;
    });
    return rows;
  }, [visiblePlants, sortKey, sortDir]);

  const toggleSort = useCallback(
    (key: SortKey) => {
      if (key === sortKey) {
        setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
        return;
      }
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    },
    [sortKey, sortDir],
  );

  /* ----- تنبيهات مطابقة للمصانع الظاهرة عند البحث ----- */
  const visibleAlerts = useMemo(() => {
    if (!searchText.trim()) return alerts;
    const ids = new Set(visiblePlants.map((row) => row.siteId));
    return alerts.filter((alert) => ids.has(alert.siteId));
  }, [alerts, visiblePlants, searchText]);

  const alertsBySeverity = useMemo(() => {
    const groups: Record<FactoryAlertSeverity, FactoryAlert[]> = {
      CRITICAL: [],
      WARNING: [],
      INFO: [],
    };
    for (const alert of visibleAlerts) {
      const bucket = groups[alert.severity] ?? groups.INFO;
      bucket.push(alert);
    }
    for (const severity of SEVERITY_ORDER) {
      groups[severity].sort((a, b) => (b.count || 0) - (a.count || 0));
    }
    return groups;
  }, [visibleAlerts]);

  const trendDates = useMemo(() => trend.map((point) => point.date), [trend]);
  const producedSeries = useMemo(() => trend.map((point) => Number(point.producedQty) || 0), [trend]);
  const downtimeSeries = useMemo(() => trend.map((point) => Number(point.downtimeMinutes) || 0), [trend]);

  /* ----- تصدير CSV ----- */
  const exportCsv = useCallback(() => {
    try {
      const csv = svc.exportSummaryCsv(sortedPlants);
      if (typeof csv !== 'string' || !csv.trim()) {
        toast.info('لا توجد بيانات للتصدير في النطاق المحدد.');
        return;
      }
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'factory-command-center-' + localDateString() + '.csv';
      link.click();
      URL.revokeObjectURL(url);
      toast.success('تم تصدير ملخص المصانع بصيغة CSV.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر تصدير الملف.');
    }
  }, [svc, sortedPlants, toast]);

  /* ----- تصدير Excel متعدد الأوراق ----- */
  const exportExcel = useCallback(() => {
    try {
      const permission = 'ui.branches.factory_command_center.export_excel';
      if (!ExportService.canExport(permission)) {
        toast.error('لا تملك صلاحية تصدير مركز قيادة المصانع.');
        return;
      }
      exportToExcel({
        title: 'مركز قيادة المصانع',
        subtitle: 'ملخص أداء المصانع · المدى: ' + rangeLabel,
        permission,
        fileName: 'factory-command-center-' + localDateString(),
        kpis: totals
          ? [
              { label: 'مصانع نشطة', value: totals.activePlants, hint: 'من أصل ' + totals.plants },
              { label: 'أوامر مفتوحة', value: totals.openOrders },
              { label: 'أوامر متأخرة', value: totals.lateOrders },
              { label: 'الكمية المنتَجة', value: totals.producedQty },
              { label: 'دقائق التوقف', value: totals.downtimeMinutes },
              { label: 'نواقص المواد', value: totals.shortages },
              { label: 'استخدام الطاقة', value: fmtPct(totals.utilizationPercent) },
              { label: 'OEE', value: fmtPct(totals.oeePercent) },
            ]
          : [],
        columns: [
          { key: 'name', label: 'المصنع' },
          { key: 'code', label: 'الكود' },
          { key: 'status', label: 'الحالة' },
          { key: 'openOrders', label: 'أوامر مفتوحة' },
          { key: 'lateOrders', label: 'أوامر متأخرة' },
          { key: 'producedQty', label: 'الكمية المنتَجة' },
          { key: 'yieldPercent', label: 'العائد %' },
          { key: 'downtimeMinutes', label: 'دقائق التوقف' },
          { key: 'shortages', label: 'نواقص المواد' },
          { key: 'utilizationPercent', label: 'الاستفادة %' },
          { key: 'oeePercent', label: 'OEE %' },
          { key: 'qcHolds', label: 'حجوزات الجودة' },
          { key: 'openHseIncidents', label: 'حوادث السلامة' },
        ],
        rows: sortedPlants.map((row) => ({
          name: row.name,
          code: row.code || '',
          status: plantStatus(row).label,
          openOrders: row.openOrders,
          lateOrders: row.lateOrders,
          producedQty: row.producedQty,
          yieldPercent: row.yieldPercent ?? '',
          downtimeMinutes: row.downtimeMinutes,
          shortages: row.shortages,
          utilizationPercent: row.utilizationPercent ?? '',
          oeePercent: row.oeePercent ?? '',
          qcHolds: row.qcHolds,
          openHseIncidents: row.openHseIncidents,
        })),
        sheets: [
          {
            name: 'التنبيهات',
            columns: [
              { key: 'severity', label: 'الخطورة' },
              { key: 'category', label: 'الفئة' },
              { key: 'site', label: 'المصنع' },
              { key: 'title', label: 'العنوان' },
              { key: 'detail', label: 'التفاصيل' },
              { key: 'count', label: 'العدد' },
            ],
            rows: alerts.map((alert) => ({
              severity: SEVERITY_META[alert.severity]?.label ?? alert.severity,
              category: categoryLabel(alert.category),
              site: alert.siteName,
              title: alert.title,
              detail: alert.detail,
              count: alert.count,
            })),
          },
          {
            name: 'الاتجاهات',
            columns: [
              { key: 'date', label: 'التاريخ' },
              { key: 'producedQty', label: 'الكمية المنتَجة' },
              { key: 'completedOrders', label: 'أوامر مكتملة' },
              { key: 'downtimeMinutes', label: 'دقائق التوقف' },
              { key: 'scrapQty', label: 'الهالك' },
            ],
            rows: trend.map((point) => ({
              date: point.date,
              producedQty: point.producedQty,
              completedOrders: point.completedOrders,
              downtimeMinutes: point.downtimeMinutes,
              scrapQty: point.scrapQty,
            })),
          },
          {
            name: 'الحوادث',
            columns: [
              { key: 'severity', label: 'الخطورة' }, { key: 'title', label: 'العنوان' },
              { key: 'site', label: 'المصنع' }, { key: 'category', label: 'النوع' },
              { key: 'status', label: 'الحالة' }, { key: 'assignee', label: 'المسؤول' },
              { key: 'occurrences', label: 'التكرار' }, { key: 'slaDueAt', label: 'SLA حتى' },
              { key: 'escalated', label: 'مصعّد' },
            ],
            rows: incidents.map((inc) => ({
              severity: SEVERITY_META[inc.severity]?.label ?? inc.severity, title: inc.title,
              site: inc.siteName ?? '', category: categoryLabel(inc.category),
              status: INCIDENT_STATUS_LABEL[inc.status], assignee: inc.assignedTo || inc.assignedTeam || '',
              occurrences: inc.occurrences, slaDueAt: inc.slaDueAt ?? '', escalated: inc.escalatedAt ? 'نعم' : 'لا',
            })),
          },
          {
            name: 'اتصال الماكينات',
            columns: [
              { key: 'name', label: 'الماكينة' }, { key: 'line', label: 'الخط' },
              { key: 'status', label: 'الحالة' }, { key: 'lastSeenAt', label: 'آخر ظهور' },
              { key: 'minutesSince', label: 'منذ (دقيقة)' }, { key: 'telemetryDelay', label: 'تأخر القياسات (دقيقة)' },
            ],
            rows: (connectivity?.rows ?? []).map((row) => ({
              name: row.name + (row.code ? ` (${row.code})` : ''), line: row.lineName ?? '',
              status: row.machineStatus ?? '', lastSeenAt: row.lastSeenAt ?? '',
              minutesSince: row.minutesSince ?? '', telemetryDelay: row.telemetryDelayMinutes ?? '',
            })),
          },
        ],
      });
      toast.success('تم تصدير تقرير المصانع بصيغة Excel.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر تصدير تقرير Excel.');
    }
  }, [totals, rangeLabel, sortedPlants, alerts, trend, incidents, connectivity, toast]);

  /* ----- أعمدة جدول المقارنة ----- */
  const sortHeader = (label: React.ReactNode, key: SortKey) => (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        toggleSort(key);
      }}
      className="inline-flex items-center gap-1 font-bold text-ink-secondary transition-colors hover:text-primary"
      title={'ترتيب حسب ' + String(label)}
    >
      <span>{label}</span>
      {sortKey === key ? (
        sortDir === 'asc' ? (
          <ChevronUp className="h-3 w-3" />
        ) : (
          <ChevronDown className="h-3 w-3" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-40" />
      )}
    </button>
  );

  const columns = useMemo<DataTableColumn<FactoryPlantSummary>[]>(() => {
    const num = (value: React.ReactNode, tone?: string) => (
      <span className={'tabular-nums font-bold ' + (tone ?? 'text-ink')}>{value}</span>
    );
    return [
      {
        key: 'name',
        header: sortHeader('المصنع', 'name'),
        width: 240,
        render: (row) => (
          <div className="min-w-0">
            <p className="truncate text-xs font-black text-ink">{row.name}</p>
            <p className="truncate font-mono text-[10px] text-muted">
              {row.code}
              {row.city ? ' · ' + row.city : ''}
              {row.companyName ? ' · ' + row.companyName : ''}
            </p>
          </div>
        ),
      },
      {
        key: 'status',
        header: sortHeader('الحالة', 'isActive'),
        width: 110,
        render: (row) => {
          const meta = plantStatus(row);
          return (
            <span
              className={
                'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ' + meta.cls
              }
            >
              {meta.label}
            </span>
          );
        },
      },
      {
        key: 'openOrders',
        header: sortHeader('أوامر مفتوحة', 'openOrders'),
        width: 96,
        render: (row) => num(fmtInt(row.openOrders)),
      },
      {
        key: 'lateOrders',
        header: sortHeader('متأخرة', 'lateOrders'),
        width: 84,
        render: (row) =>
          num(fmtInt(row.lateOrders), row.lateOrders > 0 ? 'text-danger' : 'text-ink'),
      },
      {
        key: 'producedQty',
        header: sortHeader('منتَج', 'producedQty'),
        width: 96,
        render: (row) => num(fmtInt(row.producedQty)),
      },
      {
        key: 'oeePercent',
        header: sortHeader('OEE%', 'oeePercent'),
        width: 84,
        render: (row) =>
          num(
            fmtPct(row.oeePercent),
            row.oeePercent == null
              ? 'text-muted'
              : row.oeePercent < 55
                ? 'text-danger'
                : row.oeePercent < 70
                  ? 'text-warning'
                  : 'text-success',
          ),
      },
      {
        key: 'utilizationPercent',
        header: sortHeader('استخدام%', 'utilizationPercent'),
        width: 96,
        render: (row) =>
          num(
            fmtPct(row.utilizationPercent),
            row.utilizationPercent == null
              ? 'text-muted'
              : row.utilizationPercent < 40
                ? 'text-danger'
                : row.utilizationPercent < 65
                  ? 'text-warning'
                  : 'text-success',
          ),
      },
      {
        key: 'downtimeMinutes',
        header: sortHeader('توقف (د)', 'downtimeMinutes'),
        width: 96,
        render: (row) =>
          num(fmtInt(row.downtimeMinutes), row.downtimeMinutes > 0 ? 'text-warning' : 'text-ink'),
      },
      {
        key: 'shortages',
        header: sortHeader('نواقص', 'shortages'),
        width: 80,
        render: (row) => num(fmtInt(row.shortages), row.shortages > 0 ? 'text-danger' : 'text-ink'),
      },
      {
        key: 'maintenanceDue',
        header: sortHeader('صيانة مستحقة', 'maintenanceDue'),
        width: 104,
        render: (row) =>
          num(
            fmtInt(row.maintenanceDue),
            row.overdueMaintenance > 0
              ? 'text-danger'
              : row.maintenanceDue > 0
                ? 'text-warning'
                : 'text-ink',
          ),
      },
      {
        key: 'qcHolds',
        header: sortHeader('جودة محتجزة', 'qcHolds'),
        width: 100,
        render: (row) => num(fmtInt(row.qcHolds), row.qcHolds > 0 ? 'text-warning' : 'text-ink'),
      },
      {
        key: 'hse',
        header: sortHeader('HSE', 'openHseIncidents'),
        width: 76,
        render: (row) =>
          num(fmtInt(row.openHseIncidents), row.openHseIncidents > 0 ? 'text-danger' : 'text-ink'),
      },
    ];
    // sortHeader يتغيّر مع حالة الترتيب، لذا نعتمده في الاعتماديات ضمنيًا.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortKey, sortDir, toggleSort]);

  const lateTone: 'default' | 'warning' | 'danger' =
    totals && totals.lateOrders >= Math.max(5, Math.ceil(totals.openOrders * 0.1))
      ? 'danger'
      : totals && totals.lateOrders > 0
        ? 'warning'
        : 'default';

  const shortageTone: 'default' | 'warning' | 'danger' =
    totals && totals.shortages >= 5 ? 'danger' : totals && totals.shortages > 0 ? 'warning' : 'default';

  const downtimeTone: 'default' | 'warning' | 'danger' =
    totals && totals.downtimeMinutes >= 1200
      ? 'danger'
      : totals && totals.downtimeMinutes > 0
        ? 'warning'
        : 'default';

  const oeeTone: 'default' | 'success' | 'warning' | 'danger' =
    totals?.oeePercent == null
      ? 'default'
      : totals.oeePercent < 55
        ? 'danger'
        : totals.oeePercent < 70
          ? 'warning'
          : 'success';

  const utilizationTone: 'default' | 'success' | 'warning' | 'danger' =
    totals?.utilizationPercent == null
      ? 'default'
      : totals.utilizationPercent < 40
        ? 'danger'
        : totals.utilizationPercent < 65
          ? 'warning'
          : 'success';

  const hasAnyData = summaries.length > 0;
  const showEmpty = !loading && !error && !hasAnyData;
  const showNoResults = !loading && !error && hasAnyData && visiblePlants.length === 0;

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Factory className="h-5 w-5" />}
        eyebrow="التشغيل · المصانع"
        title="مركز قيادة المصانع"
        description="شاشة موحّدة لكل المصانع: إنتاج وتوقفات وجودة وصيانة وسلامة وتكاليف، مع مقارنة مباشرة بين المواقع وتنبيهات تشغيلية وتصدير تقارير ونافذة زمنية مخصصة."
        meta={
          <span className="text-[11px] text-muted">
            {updatedAt ? 'آخر تحديث ' + updatedAt : 'لم يتم التحديث بعد'}
            {totals ? ' · ' + fmtInt(totals.plants) + ' مصنع في النطاق' : ''}
          </span>
        }
        actions={
          <>
            <Button
              variant="primary"
              size="sm"
              onClick={load}
              disabled={loading}
              leadingIcon={<RefreshCw className={'h-3.5 w-3.5 ' + (loading ? 'animate-spin' : '')} />}
            >
              تحديث
            </Button>
            <Button
              variant={autoRefresh ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setAutoRefresh((value) => !value)}
              aria-pressed={autoRefresh}
              title="تحديث تلقائي كل دقيقة أثناء فتح الصفحة"
            >
              تلقائي {autoRefresh ? 'مفعّل' : 'متوقف'}
            </Button>
            <Button
              variant={crisisMode ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setCrisisMode((value) => !value)}
              aria-pressed={crisisMode}
              leadingIcon={<Siren className="h-3.5 w-3.5" />}
            >
              وضع الأزمات {crisisMode ? 'مفعّل' : ''}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={exportExcel}
              disabled={loading || !hasAnyData}
              leadingIcon={<Download className="h-3.5 w-3.5" />}
            >
              تصدير Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={exportCsv}
              disabled={loading || !hasAnyData}
              leadingIcon={<Download className="h-3.5 w-3.5" />}
            >
              تصدير CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/factories')}
              leadingIcon={<Building2 className="h-3.5 w-3.5" />}
            >
              إدارة المصانع
            </Button>
          </>
        }
      />

      {/* الفلاتر */}
      <FilterToolbar ariaLabel="فلاتر مركز قيادة المصانع" className="flex flex-wrap items-end gap-3 border p-3">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-bold text-ink-secondary">المدى الزمني</span>
          <div className="inline-flex overflow-hidden rounded-xl border border-line bg-surface-sunken">
            <button
              type="button"
              onClick={() => setRangeMode('preset')}
              aria-pressed={rangeMode === 'preset'}
              className={
                'min-h-8 px-3 text-[11px] font-bold transition-colors ' +
                (rangeMode === 'preset' ? 'bg-primary text-white' : 'text-ink-secondary hover:bg-surface')
              }
            >
              جاهز
            </button>
            <button
              type="button"
              onClick={() => setRangeMode('custom')}
              aria-pressed={rangeMode === 'custom'}
              className={
                'min-h-8 px-3 text-[11px] font-bold transition-colors ' +
                (rangeMode === 'custom' ? 'bg-primary text-white' : 'text-ink-secondary hover:bg-surface')
              }
            >
              مخصص
            </button>
          </div>
        </div>

        {rangeMode === 'preset' ? (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-ink-secondary">المدة</span>
            <div className="inline-flex overflow-hidden rounded-xl border border-line bg-surface-sunken">
              {DAY_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setDays(option)}
                  aria-pressed={days === option}
                  className={
                    'min-h-8 px-3 text-[11px] font-bold transition-colors ' +
                    (days === option
                      ? 'bg-primary text-white'
                      : 'text-ink-secondary hover:bg-surface')
                  }
                >
                  {option} يومًا
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <label className="flex min-w-[160px] flex-col gap-1">
              <span className="text-[11px] font-bold text-ink-secondary">من تاريخ</span>
              <input
                type="date"
                value={fromDate}
                onChange={(event) => setFromDate(event.target.value)}
                className="ui-input min-h-8 w-full text-xs font-semibold"
                aria-label="من تاريخ"
              />
            </label>
            <label className="flex min-w-[160px] flex-col gap-1">
              <span className="text-[11px] font-bold text-ink-secondary">إلى تاريخ</span>
              <input
                type="date"
                value={toDate}
                onChange={(event) => setToDate(event.target.value)}
                className="ui-input min-h-8 w-full text-xs font-semibold"
                aria-label="إلى تاريخ"
              />
            </label>
          </>
        )}

        <label className="flex min-w-[200px] flex-col gap-1">
          <span className="text-[11px] font-bold text-ink-secondary">الشركة</span>
          <select
            value={companyId}
            onChange={(event) => setCompanyId(event.target.value)}
            className="ui-input min-h-8 w-full text-xs font-semibold"
          >
            <option value="">كل الشركات</option>
            {companyOptions.map((company) => (
              <option key={company.id} value={company.id}>
                {company.name}
              </option>
            ))}
          </select>
        </label>

        <div className="flex min-w-[220px] flex-1 flex-col gap-1">
          <span className="text-[11px] font-bold text-ink-secondary">بحث عن مصنع</span>
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="اسم المصنع، الكود، المدينة أو الشركة..."
              className="ui-input min-h-8 w-full ps-9 text-xs"
              aria-label="بحث عن مصنع"
            />
          </div>
        </div>

        <div className="ms-auto flex items-center gap-2 pb-1 text-[11px] text-muted">
          <Factory className="h-3.5 w-3.5" />
          <span>
            {fmtInt(visiblePlants.length)} من {fmtInt(summaries.length)} مصنع
          </span>
        </div>
      </FilterToolbar>

      {error && (
        <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">
          {error}
        </div>
      )}

      {loading && <LoadingState label="جارٍ تحميل مؤشرات المصانع..." />}

      {showEmpty && (
        <Card>
          <EmptyState
            icon={Factory}
            title="لا توجد مصانع مسجّلة في النطاق المحدد"
            description="أضف مصنعًا (موقعًا من نوع PLANT) أو وسّع المدى الزمني/الشركة من شريط الفلاتر لعرض مؤشرات مركز القيادة."
          />
        </Card>
      )}

      {!loading && hasAnyData && (
        <>
          {/* مؤشرات الأداء */}
          <section aria-label="المؤشرات الرئيسية" className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
            <StatCard
              label="مصانع نشطة"
              value={fmtInt(totals?.activePlants)}
              hint={'من أصل ' + fmtInt(totals?.plants) + ' مصنع'}
              icon={<Factory className="h-3.5 w-3.5" />}
              tone="default"
            />
            <StatCard
              label="أوامر مفتوحة"
              value={fmtInt(totals?.openOrders)}
              hint="أوامر إنتاج غير مكتملة"
              icon={<Package className="h-3.5 w-3.5" />}
              tone="default"
            />
            <StatCard
              label="أوامر متأخرة"
              value={fmtInt(totals?.lateOrders)}
              hint="تجاوزت تاريخ الاستحقاق"
              icon={<AlertTriangle className="h-3.5 w-3.5" />}
              tone={lateTone}
            />
            <StatCard
              label="الكمية المنتَجة"
              value={fmtInt(totals?.producedQty)}
              hint="وحدات في النطاق الزمني"
              icon={<TrendingUp className="h-3.5 w-3.5" />}
              tone="default"
            />
            <StatCard
              label="دقائق التوقف"
              value={fmtInt(totals?.downtimeMinutes)}
              hint={totals ? fmtInt(totals.openBreakdowns) + ' أعطال مفتوحة' : undefined}
              icon={<Timer className="h-3.5 w-3.5" />}
              tone={downtimeTone}
            />
            <StatCard
              label="نواقص المواد"
              value={fmtInt(totals?.shortages)}
              hint="بنود مواد بحالة نقص"
              icon={<Boxes className="h-3.5 w-3.5" />}
              tone={shortageTone}
            />
            <StatCard
              label="استخدام الطاقة"
              value={fmtPct(totals?.utilizationPercent)}
              hint="المجدول مقابل المتاح"
              icon={<Gauge className="h-3.5 w-3.5" />}
              tone={utilizationTone}
            />
            <StatCard
              label="OEE"
              value={fmtPct(totals?.oeePercent)}
              hint="الفعالية الكلية للمعدات"
              icon={<Activity className="h-3.5 w-3.5" />}
              tone={oeeTone}
            />
            <StatCard
              label="أعطال مفتوحة"
              value={fmtInt(totals?.openBreakdowns)}
              hint={totals ? fmtInt(totals.maintenanceDue) + ' صيانة مستحقة' : undefined}
              icon={<Wrench className="h-3.5 w-3.5" />}
              tone={(totals?.openBreakdowns ?? 0) > 0 ? 'warning' : 'default'}
            />
            <StatCard
              label="حجوزات الجودة"
              value={fmtInt(totals?.qcHolds)}
              hint="إنتاج ممنوع من التحرير"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              tone={(totals?.qcHolds ?? 0) > 0 ? 'danger' : 'default'}
            />
            <StatCard
              label="حوادث السلامة"
              value={fmtInt(totals?.openHseIncidents)}
              hint="حوادث مفتوحة"
              icon={<ShieldAlert className="h-3.5 w-3.5" />}
              tone={(totals?.openHseIncidents ?? 0) > 0 ? 'danger' : 'default'}
            />
            <StatCard
              label="قيمة العمل قيد التنفيذ"
              value={fmtInt(totals?.wipValue)}
              hint={totals ? fmtInt(totals.completedCost) + ' تكلفة مكتملة' : undefined}
              icon={<Wallet className="h-3.5 w-3.5" />}
              tone="default"
            />
          </section>

          {/* الاتجاهات */}
          <section className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <Card padding="sm">
              <CardHeader
                title="اتجاه الإنتاج"
                description={trend.length > 0 ? 'الكمية المنتجة خلال ' + rangeLabel : undefined}
                icon={<TrendingUp className="h-4 w-4" />}
                actions={
                  <span className="text-[11px] font-bold text-ink-secondary">
                    {fmtInt(producedSeries.reduce((sum, value) => sum + value, 0))} وحدة
                  </span>
                }
              />
              {trend.length > 0 ? (
                <FactoryLineChart
                  values={producedSeries}
                  dates={trendDates}
                  strokeVar="var(--cerami-primary)"
                  fillVar="var(--cerami-primary)"
                  ariaLabel="اتجاه الكمية المنتجة"
                  unit="وحدة"
                />
              ) : (
                <p className="p-3 text-xs text-muted">لا توجد نقاط اتجاه إنتاج في هذا النطاق.</p>
              )}
            </Card>

            <Card padding="sm">
              <CardHeader
                title="اتجاه التوقفات"
                description={trend.length > 0 ? 'دقائق التوقف خلال ' + rangeLabel : undefined}
                icon={<Timer className="h-4 w-4" />}
                actions={
                  <span className="text-[11px] font-bold text-warning">
                    {fmtInt(downtimeSeries.reduce((sum, value) => sum + value, 0))} دقيقة
                  </span>
                }
              />
              {trend.length > 0 ? (
                <FactoryLineChart
                  values={downtimeSeries}
                  dates={trendDates}
                  strokeVar="var(--cerami-warning)"
                  fillVar="var(--cerami-warning)"
                  ariaLabel="اتجاه دقائق التوقف"
                  unit="دقيقة"
                />
              ) : (
                <p className="p-3 text-xs text-muted">لا توجد نقاط توقف في هذا النطاق.</p>
              )}
            </Card>
          </section>

          {/* جدول المقارنة */}
          <Card padding="sm" aria-label="مقارنة المصانع">
            <CardHeader
              title="مقارنة المصانع"
              description="اضغط على رأس العمود للترتيب، وعلى أي صف لفتح ملف المصنع."
              icon={<Factory className="h-4 w-4" />}
              actions={
                <span className="text-[11px] text-muted">
                  {fmtInt(sortedPlants.length)} صف
                  {searchText.trim() ? ' (تصفية نشطة)' : ''}
                </span>
              }
            />
            {showNoResults ? (
              <EmptyState
                icon={Search}
                title="لا يوجد مصنع مطابق للبحث"
                description={'لم يُعثر على مصنع يطابق «' + searchText.trim() + '». جرّب كلمة أخرى أو امسح البحث.'}
              />
            ) : (
              <DataTable<FactoryPlantSummary>
                ariaLabel="مقارنة المصانع"
                rows={sortedPlants}
                columns={columns}
                rowKey={(row) => row.siteId}
                dense
                stickyHeader
                minWidth={1180}
                rowClassName={(row) => 'cursor-pointer ' + rowTone(row)}
                onRowClick={(row) => navigate('/factories/' + row.siteId)}
                emptyTitle="لا توجد مصانع"
                emptyDescription="لم تُرجع الخدمة أي ملخص مصنع في النطاق المحدد."
              />
            )}
          </Card>

          {/* التنبيهات */}
          <section aria-label="تنبيهات التشغيل" className="grid grid-cols-1 gap-3 xl:grid-cols-3">
            {SEVERITY_ORDER.map((severity) => {
              const meta = SEVERITY_META[severity];
              const group = alertsBySeverity[severity] ?? [];
              return (
                <Card key={severity} padding="sm">
                  <CardHeader
                    title={
                      <span className="inline-flex items-center gap-1.5">
                        {meta.icon}
                        {meta.label}
                      </span>
                    }
                    description={group.length > 0 ? fmtInt(group.length) + ' تنبيه' : undefined}
                    actions={
                      <span
                        className={'rounded-full border px-2 py-0.5 text-[11px] font-bold ' + meta.badge}
                      >
                        {fmtInt(group.length)}
                      </span>
                    }
                  />
                  {group.length === 0 ? (
                    <p className="px-1 py-3 text-center text-[11px] text-muted">
                      لا توجد تنبيهات في هذه الخطة.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {group.map((alert) => (
                        <li key={alert.id}>
                          <Link
                            to={alert.href || '/factories'}
                            className="block rounded-xl border border-line bg-surface p-2.5 transition-colors hover:border-primary hover:bg-surface-sunken"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-black text-ink">{alert.title}</span>
                              <span className="shrink-0 rounded-full bg-surface-sunken px-1.5 py-0.5 text-[10px] font-bold text-ink-secondary tabular-nums">
                                {fmtInt(alert.count)}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">
                              {alert.detail}
                            </p>
                            <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted">
                              <span className="inline-flex min-w-0 items-center gap-1">
                                <Factory className="h-3 w-3 shrink-0" />
                                <span className="truncate">{alert.siteName}</span>
                              </span>
                              <span className="shrink-0">
                                {categoryLabel(alert.category)}
                                {alert.date ? ' · ' + shortDate(alert.date) : ''}
                              </span>
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              );
            })}
          </section>

          {/* وضع الأزمات */}
          {crisisMode && crisisBoard && (
            <section aria-label="وضع الأزمات" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <Card padding="sm" className="border-danger-border">
                <CardHeader title="المصانع المتأثرة" icon={<Factory className="h-4 w-4 text-danger" />} description={`${crisisBoard.affectedPlants.length} مصنع · ${crisisBoard.criticalIncidents.length} حادث حرج`} />
                {crisisBoard.affectedPlants.length === 0 ? <p className="p-2 text-xs text-muted">لا مصانع متأثرة حاليًا.</p> : (
                  <ul className="space-y-1">
                    {crisisBoard.affectedPlants.map((p) => (
                      <li key={p.siteId} className="flex items-center justify-between rounded-lg border border-line px-2 py-1.5 text-[11px]">
                        <span className="font-bold text-ink">{p.name}</span>
                        <span className={p.critical > 0 ? 'font-black text-danger' : 'text-warning'}>{p.critical > 0 ? `${p.critical} حرج` : ''} · {p.total}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card padding="sm" className="border-danger-border">
                <CardHeader title="الحوادث الحرجة" icon={<AlertOctagon className="h-4 w-4 text-danger" />} description={`${crisisBoard.unassigned} بدون مسؤول · ${crisisBoard.escalated} مصعّد`} />
                {crisisBoard.criticalIncidents.length === 0 ? <p className="p-2 text-xs text-muted">لا حوادث حرجة نشطة.</p> : (
                  <ul className="space-y-1">
                    {crisisBoard.criticalIncidents.slice(0, 8).map((inc) => (
                      <li key={inc.id} className="rounded-lg border border-line px-2 py-1.5 text-[11px]">
                        <button type="button" onClick={() => openIncident(inc)} className="block w-full text-right font-bold text-ink hover:text-primary">{inc.title}</button>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-muted">
                          <span>{inc.siteName} · {inc.assignedTo || inc.assignedTeam || 'غير مسند'}</span>
                          {canManageIncidents && <button type="button" onClick={() => incidentActionModal('assign', inc)} className="font-bold text-primary hover:underline">إسناد</button>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card padding="sm">
                <CardHeader title="الاحتواء الجاري" icon={<Wrench className="h-4 w-4 text-warning" />} description={`${crisisBoard.containment.length} حادث قيد المعالجة`} />
                {crisisBoard.containment.length === 0 ? <p className="p-2 text-xs text-muted">لا إجراءات احتواء جارية.</p> : (
                  <ul className="space-y-1">
                    {crisisBoard.containment.slice(0, 8).map((inc) => (
                      <li key={inc.id} className="rounded-lg border border-line px-2 py-1.5 text-[11px]">
                        <button type="button" onClick={() => openIncident(inc)} className="block w-full text-right font-bold text-ink hover:text-primary">{inc.title}</button>
                        <p className="mt-0.5 line-clamp-2 text-[10px] text-muted">{inc.containedNotes}</p>
                        {canManageIncidents && <button type="button" onClick={() => incidentActionModal('recover', inc)} className="mt-1 text-[10px] font-bold text-success hover:underline">تسجيل تعافٍ</button>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card padding="sm">
                <CardHeader title="التعافي والإغلاق" icon={<ShieldCheck className="h-4 w-4 text-success" />} description={`${crisisBoard.recovery.length} جاهز للحل`} />
                {crisisBoard.recovery.length === 0 ? <p className="p-2 text-xs text-muted">لا حوادث في مرحلة التعافي.</p> : (
                  <ul className="space-y-1">
                    {crisisBoard.recovery.slice(0, 8).map((inc) => (
                      <li key={inc.id} className="rounded-lg border border-line px-2 py-1.5 text-[11px]">
                        <button type="button" onClick={() => openIncident(inc)} className="block w-full text-right font-bold text-ink hover:text-primary">{inc.title}</button>
                        <p className="mt-0.5 line-clamp-2 text-[10px] text-muted">{inc.recoveredNotes}</p>
                        {canManageIncidents && <button type="button" onClick={() => incidentActionModal('resolve', inc)} className="mt-1 text-[10px] font-bold text-primary hover:underline">حل وإغلاق مبدئي</button>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </section>
          )}

          {/* لوحة الحوادث وSLA */}
          <Card padding="sm" aria-label="لوحة الحوادث">
            <CardHeader
              title={<span className="inline-flex items-center gap-1.5"><Siren className="h-4 w-4 text-danger" /> لوحة الحوادث وSLA</span>}
              description={`${incidents.length} حادث نشط · متوسط الاستجابة ${minsLabel(sla?.avgResponseMinutes ?? null)} · متوسط الإغلاق ${minsLabel(sla?.avgCloseMinutes ?? null)}`}
              actions={sla ? (
                <span className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                  <span className="rounded-full bg-danger-soft px-2 py-0.5 text-danger">متأخر SLA: {sla.overdue}</span>
                  <span className="rounded-full bg-warning-soft px-2 py-0.5 text-warning">مصعّد: {sla.escalated}</span>
                  <span className="rounded-full bg-success-soft px-2 py-0.5 text-success">محلول: {sla.resolved}</span>
                </span>
              ) : undefined}
            />
            <div className="mb-2 flex flex-wrap items-end gap-2 border-b border-line pb-2">
              <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-secondary">الخطورة
                <select value={incidentFilter.severity} onChange={(e) => setIncidentFilter({ ...incidentFilter, severity: e.target.value as any })} className="ui-input min-h-8 text-xs">
                  <option value="">الكل</option>
                  {SEVERITY_ORDER.map((s) => <option key={s} value={s}>{SEVERITY_META[s].label}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-secondary">النوع
                <select value={incidentFilter.category} onChange={(e) => setIncidentFilter({ ...incidentFilter, category: e.target.value })} className="ui-input min-h-8 text-xs">
                  <option value="">الكل</option>
                  {Object.entries(CATEGORY_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-secondary">المدة
                <select value={incidentFilter.minAge} onChange={(e) => setIncidentFilter({ ...incidentFilter, minAge: e.target.value as any })} className="ui-input min-h-8 text-xs">
                  <option value="">الكل</option>
                  <option value="1">أكثر من ساعة</option>
                  <option value="4">أكثر من 4 ساعات</option>
                  <option value="24">أكثر من يوم</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-bold text-ink-secondary">المسؤول
                <input value={incidentFilter.owner} onChange={(e) => setIncidentFilter({ ...incidentFilter, owner: e.target.value })} placeholder="اسم الشخص/الفريق" className="ui-input min-h-8 w-36 text-xs" />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-[11px] font-bold text-ink-secondary">بحث
                <input value={incidentFilter.search} onChange={(e) => setIncidentFilter({ ...incidentFilter, search: e.target.value })} placeholder="عنوان، تفاصيل، مصنع..." className="ui-input min-h-8 w-full text-xs" />
              </label>
            </div>
            {incidents.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">لا توجد حوادث نشطة مطابقة للفلاتر. تُنشأ الحوادث تلقائيًا من تنبيهات المصانع.</p>
            ) : (
              <ul className="divide-y divide-line">
                {incidents.map((inc) => {
                  const left = inc.slaDueAt ? Math.round((Date.parse(inc.slaDueAt) - Date.now()) / 60_000) : null;
                  return (
                    <li key={inc.id} className="flex flex-wrap items-center gap-2 py-2">
                      <span className={'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ' + SEVERITY_META[inc.severity].badge}>
                        {SEVERITY_META[inc.severity].icon}{SEVERITY_META[inc.severity].label}
                      </span>
                      <button type="button" onClick={() => openIncident(inc)} className="min-w-0 flex-1 text-right">
                        <span className="block truncate text-xs font-black text-ink hover:text-primary">{inc.title}</span>
                        <span className="block truncate text-[10px] text-muted">
                          {inc.siteName} · {categoryLabel(inc.category)} · تكرار {fmtInt(inc.occurrences)} · {INCIDENT_STATUS_LABEL[inc.status]}
                          {inc.assignedTo ? ` · مسؤول: ${inc.assignedTo}` : inc.assignedTeam ? ` · فريق: ${inc.assignedTeam}` : ' · غير مسند'}
                        </span>
                      </button>
                      <span className={'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ' + (left === null ? 'bg-surface-sunken text-muted' : left < 0 ? 'bg-danger-soft text-danger' : left < 30 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success')}>
                        {left === null ? 'SLA —' : left < 0 ? `متأخر ${minsLabel(-left)}` : `متبقٍ ${minsLabel(left)}`}
                      </span>
                      {inc.escalatedAt && <span className="shrink-0 rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">مصعّد</span>}
                      {canManageIncidents && (
                        <span className="flex shrink-0 items-center gap-1">
                          {inc.status === 'OPEN' && <button type="button" onClick={() => incidentActionModal('ack', inc)} className="rounded border border-line px-1.5 py-0.5 text-[10px] font-bold text-primary hover:border-primary">إقرار</button>}
                          <button type="button" onClick={() => incidentActionModal('assign', inc)} className="rounded border border-line px-1.5 py-0.5 text-[10px] font-bold hover:border-primary">إسناد</button>
                          {inc.status !== 'OPEN' && <button type="button" onClick={() => incidentActionModal('contain', inc)} className="rounded border border-line px-1.5 py-0.5 text-[10px] font-bold text-warning hover:border-warning">احتواء</button>}
                          <button type="button" onClick={() => incidentActionModal('resolve', inc)} className="rounded border border-line px-1.5 py-0.5 text-[10px] font-bold text-success hover:border-success">حل</button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* اتصال الماكينات وتأخر القياسات */}
          <Card padding="sm" aria-label="اتصال الماكينات">
            <CardHeader
              title={<span className="inline-flex items-center gap-1.5"><WifiOff className="h-4 w-4 text-warning" /> اتصال الماكينات وتأخر القياسات</span>}
              description={connectivity ? `${connectivity.rows.length} ماكينة متصلة بكنترولر · ${connectivity.offline} منقطعة · ${connectivity.stale} بلا إشارة حديثة` : undefined}
            />
            {!connectivity || connectivity.rows.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">لا ماكينات مرتبطة بكنترولر (PLC/SCADA/IoT) في هذا النطاق.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-[11px]">
                  <thead className="border-b border-line bg-surface-muted text-ink-secondary">
                    <tr>{['الماكينة', 'الخط', 'الحالة', 'آخر ظهور', 'منذ', 'تأخر القياسات'].map((h) => <th key={h} className="px-2 py-1.5 font-bold">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {connectivity.rows.map((row) => (
                      <tr key={row.workCenterId} className={row.stale ? 'bg-danger-soft/30' : ''}>
                        <td className="px-2 py-1.5 font-bold text-ink">{row.name}{row.code ? ` (${row.code})` : ''}</td>
                        <td className="px-2 py-1.5 text-muted">{row.lineName ?? '—'}</td>
                        <td className="px-2 py-1.5">{row.machineStatus ?? '—'}</td>
                        <td className="px-2 py-1.5 text-muted">{row.lastSeenAt ? row.lastSeenAt.slice(0, 16).replace('T', ' ') : 'لم تُسجل'}</td>
                        <td className={`px-2 py-1.5 font-bold ${row.stale ? 'text-danger' : 'text-muted'}`}>{row.minutesSince === null ? '—' : minsLabel(row.minutesSince)}</td>
                        <td className={`px-2 py-1.5 ${row.telemetryDelayMinutes !== null && row.telemetryDelayMinutes > 60 ? 'font-bold text-warning' : 'text-muted'}`}>{row.telemetryDelayMinutes === null ? '—' : minsLabel(row.telemetryDelayMinutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Incident drawer: impact + timeline */}
      {selectedIncident && (
        <div className="fixed inset-0 z-50 flex justify-end bg-primary/45 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelectedIncident(null); }}>
          <aside className="h-full w-full max-w-xl space-y-3 overflow-y-auto bg-surface p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-ink">{selectedIncident.title}</h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  {selectedIncident.siteName} · {categoryLabel(selectedIncident.category)} · {INCIDENT_STATUS_LABEL[selectedIncident.status]} · تكرار {fmtInt(selectedIncident.occurrences)}
                </p>
                <p className="text-[10px] text-muted">أول ظهور: {selectedIncident.firstSeenAt.slice(0, 16).replace('T', ' ')} · آخر ظهور: {selectedIncident.lastSeenAt.slice(0, 16).replace('T', ' ')} · SLA: {selectedIncident.slaMinutes} دقيقة</p>
              </div>
              <button type="button" onClick={() => setSelectedIncident(null)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken" aria-label="إغلاق">✕</button>
            </div>
            <p className="rounded-xl border border-line bg-surface-muted/50 p-2 text-[11px] text-ink-secondary">{selectedIncident.detail}</p>
            <div className="flex flex-wrap gap-1">
              {selectedIncident.href && <Link to={selectedIncident.href} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:border-primary">فتح الشاشة المرتبطة</Link>}
              {canManageIncidents && ACTIVE_INCIDENT_STATUSES.includes(selectedIncident.status) && (
                <>
                  <button type="button" onClick={() => incidentActionModal('ack', selectedIncident)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:border-primary">إقرار / إسناد</button>
                  <button type="button" onClick={() => incidentActionModal('contain', selectedIncident)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-warning hover:border-warning">تسجيل احتواء</button>
                  <button type="button" onClick={() => incidentActionModal('recover', selectedIncident)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-success hover:border-success">تسجيل تعافٍ</button>
                  <button type="button" onClick={() => incidentActionModal('resolve', selectedIncident)} className="rounded border border-line px-2 py-1 text-[10px] font-bold hover:border-primary">حل</button>
                </>
              )}
            </div>

            {incidentImpact && (
              <section className="rounded-xl border border-line p-2">
                <h3 className="mb-1 text-xs font-black text-ink">الأثر على الإنتاج والتسليم والتكلفة</h3>
                <p className="text-[11px] text-ink-secondary">
                  الخط: <b>{incidentImpact.lineName ?? '—'}</b> · الماكينات: {incidentImpact.machineNames.join('، ') || '—'} ·
                  أوامر متأثرة: <b>{incidentImpact.affectedOrders.length}</b> · كمية مخططة: <b>{fmtInt(incidentImpact.plannedQty)}</b> ·
                  متأخرة: <b className={incidentImpact.lateOrders > 0 ? 'text-danger' : ''}>{incidentImpact.lateOrders}</b> ·
                  تعرض تكلفة: <b>{fmtInt(incidentImpact.costExposure)}</b> ·
                  خطر التسليم: <b className={incidentImpact.deliveryRisk === 'HIGH' ? 'text-danger' : incidentImpact.deliveryRisk === 'MEDIUM' ? 'text-warning' : 'text-success'}>{incidentImpact.deliveryRisk}</b>
                </p>
                {incidentImpact.affectedOrders.length > 0 && (
                  <ul className="mt-1 max-h-32 overflow-y-auto text-[10px]">
                    {incidentImpact.affectedOrders.slice(0, 12).map((o) => (
                      <li key={o.id} className="flex items-center justify-between border-b border-line py-0.5">
                        <button type="button" onClick={() => navigate(`/manufacturing/orders/${o.id}`)} className="font-mono font-bold text-primary hover:underline">{o.orderNumber}</button>
                        <span className="text-muted">{o.productName ?? '—'} · {fmtInt(o.quantity)} · {o.dueDate ?? 'بلا استحقاق'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <section className="rounded-xl border border-line p-2">
              <h3 className="mb-1 text-xs font-black text-ink">الخط الزمني للحادث</h3>
              {incidentEvents.length === 0 ? <p className="text-[11px] text-muted">لا أحداث مسجلة.</p> : (
                <ol className="space-y-1.5">
                  {incidentEvents.map((event) => (
                    <li key={event.id} className="flex gap-2 text-[11px]">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      <span>
                        <b className="text-ink">{event.kind}</b> · {event.actorName ?? 'النظام'}
                        {event.notes ? <span className="block text-muted">{event.notes}</span> : null}
                        <span className="block text-[9px] text-muted">{event.createdAt.slice(0, 16).replace('T', ' ')}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </aside>
        </div>
      )}

      {/* Incident action modal */}
      {incidentAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-3 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) setIncidentAction(null); }}>
          <form onSubmit={submitIncidentAction} className="w-full max-w-md space-y-3 rounded-2xl bg-surface p-5 shadow-2xl">
            <h2 className="text-sm font-black">
              {incidentAction.mode === 'ack' ? 'إقرار الحادث وإسناده' : incidentAction.mode === 'assign' ? 'إسناد الحادث' : incidentAction.mode === 'contain' ? 'تسجيل إجراء احتواء' : incidentAction.mode === 'recover' ? 'تسجيل التعافي' : 'حل الحادث'}
              <span className="block truncate text-[11px] font-normal text-muted">{incidentAction.incident.title}</span>
            </h2>
            {(incidentAction.mode === 'ack' || incidentAction.mode === 'assign') && (
              <>
                <label className="block"><span className="mb-1 block text-xs font-bold">الشخص المسؤول</span>
                  <input value={incidentAction.assignedTo} onChange={(e) => setIncidentAction({ ...incidentAction, assignedTo: e.target.value })} className="ui-input w-full text-xs" placeholder="اسم المسؤول" /></label>
                <label className="block"><span className="mb-1 block text-xs font-bold">الفريق</span>
                  <input value={incidentAction.team} onChange={(e) => setIncidentAction({ ...incidentAction, team: e.target.value })} className="ui-input w-full text-xs" placeholder="مثال: فريق الصيانة أ" list="factory-teams" />
                  <datalist id="factory-teams">{(crisisBoard?.maintenanceTeams ?? []).map((t) => <option key={t.id} value={t.name} />)}</datalist></label>
              </>
            )}
            <label className="block"><span className="mb-1 block text-xs font-bold">{incidentAction.mode === 'contain' || incidentAction.mode === 'recover' ? 'الإجراء المتّخذ *' : 'ملاحظات'}</span>
              <textarea rows={3} required={incidentAction.mode === 'contain' || incidentAction.mode === 'recover'} value={incidentAction.notes} onChange={(e) => setIncidentAction({ ...incidentAction, notes: e.target.value })} className="ui-input w-full text-xs" /></label>
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => setIncidentAction(null)}>إلغاء</Button>
              <Button type="submit" variant="primary" size="sm" disabled={incidentSaving} leadingIcon={incidentSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserCheck className="h-3.5 w-3.5" />}>تنفيذ</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default FactoryCommandCenterPage;
