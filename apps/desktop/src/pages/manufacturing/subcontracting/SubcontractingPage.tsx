import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { nextSubmitKey, resetSubmitKey } from '../../../utils/manufacturing/submitKey';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  Factory,
  FileText,
  Package,
  PackageMinus,
  Printer,
  Plus,
  RefreshCw,
  Search,
  Send,
  Timer,
  Truck,
  Warehouse,
  XCircle,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, StatCard } from '../../../components/ui/Card';
import { Modal } from '../../../components/ui/Modal';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FilterToolbar } from '../../../components/ui/FilterToolbar';
import { FormField } from '../../../components/ui/FormField';
import { EmptyState, ErrorState, LoadingState } from '../../../components/ui/StateViews';
import { useToast } from '../../../components/ui/Toast';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { SiteService } from '../../../services/domains/organization/SiteService';
import { OperationsService } from '../../../services/domains/operations/OperationsService';
import { csvCell } from '../../../utils/export/csv';
import { formatMoney } from '../../../utils/money';
import { localDateString } from '../../../utils/shared/date';
import { printSubcontractDocument } from '../../../utils/manufacturing/printProductionDocs';

/* ------------------------------------------------------------------ */
/*  أنواع العرض (حقول الخدمة قد تكون اختيارية)                          */
/* ------------------------------------------------------------------ */

interface SubcontractRow {
  id: string;
  contractNumber?: string;
  productId?: string;
  productName?: string | null;
  supplierId?: string;
  supplierName?: string | null;
  productionOrderId?: string | null;
  orderNumber?: string | null;
  siteId?: string | null;
  quantitySent?: number;
  quantityReceived?: number;
  quantityRejected?: number;
  unitCost?: number;
  totalCost?: number;
  status?: string;
  sentDate?: string | null;
  expectedReturnDate?: string | null;
  receivedDate?: string | null;
  isOverdue?: boolean;
  notes?: string | null;
  /** رقم فاتورة صرف مواد العقد (إن وُجدت). */
  materialIssueNumber?: string | null;
  /** حالة فاتورة الصرف: DRAFT/PENDING/APPROVED/POSTED/CANCELLED. */
  materialIssueStatus?: string | null;
  materialIssueApprovalStatus?: string | null;
}

interface WarehouseOption {
  id: string;
  name: string;
  code?: string;
  isDefault?: boolean;
}

interface SubcontractMaterialRow {
  id: string;
  productId?: string;
  productName?: string | null;
  quantitySent?: number;
  quantityReturned?: number;
  unit?: string | null;
  note?: string | null;
}

interface SubcontractDetail extends SubcontractRow {
  materials?: SubcontractMaterialRow[];
}

interface ConfirmationRequest {
  title: string;
  description: string;
  confirmLabel: string;
  action: () => Promise<void>;
}

interface AnalyticsStatusBucket {
  status?: string;
  /** الاسم في الخدمة الحالية، و`count` وارد في العقود القديمة. */
  contracts?: number;
  count?: number;
  totalCost?: number;
}

interface AnalyticsSupplierStat {
  supplierId?: string;
  supplierName?: string | null;
  contracts?: number;
  quantityRejected?: number;
  rejectedQty?: number;
  rejectedCost?: number;
}

interface SubcontractAnalyticsView {
  statuses?: AnalyticsStatusBucket[];
  byStatus?: AnalyticsStatusBucket[];
  pendingValue?: number;
  averageReturnDays?: number | null;
  suppliers?: AnalyticsSupplierStat[];
  topSuppliers?: AnalyticsSupplierStat[];
  totalContracts?: number;
  totalCost?: number;
  returnSampleSize?: number;
}

const DEFAULT_ANALYTICS: SubcontractAnalyticsView = {
  statuses: [],
  pendingValue: 0,
  averageReturnDays: null,
  suppliers: [],
};

const bucketCount = (bucket: AnalyticsStatusBucket): number =>
  Number(bucket.contracts ?? bucket.count ?? 0);

const supplierRejected = (supplier: AnalyticsSupplierStat): number =>
  Number(supplier.quantityRejected ?? supplier.rejectedQty ?? 0);

/* ------------------------------------------------------------------ */
/*  ثوابت الحالة                                                       */
/* ------------------------------------------------------------------ */

const STATUS_FILTERS = ['DRAFT', 'SENT', 'PARTIAL', 'RECEIVED', 'CLOSED', 'CANCELLED'] as const;

const STATUS_META: Record<string, { label: string; cls: string; icon: React.ReactNode }> = {
  DRAFT: {
    label: 'مسودة',
    cls: 'border-line bg-surface-sunken text-ink-secondary',
    icon: <FileText className="h-3 w-3" />,
  },
  SENT: {
    label: 'مُرسل للمورّد',
    cls: 'border-accent-border bg-accent-soft text-primary',
    icon: <Send className="h-3 w-3" />,
  },
  PARTIAL: {
    label: 'استلام جزئي',
    cls: 'border-warning-border bg-warning-soft text-warning',
    icon: <Truck className="h-3 w-3" />,
  },
  RECEIVED: {
    label: 'مستلم',
    cls: 'border-success-border bg-success-soft text-success',
    icon: <CheckCircle2 className="h-3 w-3" />,
  },
  CLOSED: {
    label: 'مغلق',
    cls: 'border-line bg-surface-sunken text-muted',
    icon: <ClipboardList className="h-3 w-3" />,
  },
  CANCELLED: {
    label: 'ملغى',
    cls: 'border-danger-border bg-danger-soft text-danger',
    icon: <Ban className="h-3 w-3" />,
  },
};

const statusMeta = (status?: string | null) =>
  STATUS_META[String(status ?? '').toUpperCase()] ?? {
    label: status ? String(status) : '—',
    cls: 'border-line bg-surface-sunken text-ink-secondary',
    icon: null,
  };

const statusLabel = (status?: string | null) => statusMeta(status).label;

/* ------------------------------------------------------------------ */
/*  حالات فاتورة صرف مواد العقد                                        */
/* ------------------------------------------------------------------ */

const MATERIAL_ISSUE_META: Record<string, { label: string; cls: string; icon: React.ReactNode }> = {
  DRAFT: {
    label: 'مسودة',
    cls: 'border-line bg-surface-sunken text-ink-secondary',
    icon: <FileText className="h-3 w-3" />,
  },
  PENDING: {
    label: 'بانتظار الاعتماد',
    cls: 'border-warning-border bg-warning-soft text-warning',
    icon: <Timer className="h-3 w-3" />,
  },
  APPROVED: {
    label: 'معتمدة',
    cls: 'border-accent-border bg-accent-soft text-primary',
    icon: <ClipboardList className="h-3 w-3" />,
  },
  POSTED: {
    label: 'تم الترحيل',
    cls: 'border-success-border bg-success-soft text-success',
    icon: <CheckCircle2 className="h-3 w-3" />,
  },
  CANCELLED: {
    label: 'ملغاة',
    cls: 'border-danger-border bg-danger-soft text-danger',
    icon: <Ban className="h-3 w-3" />,
  },
};

const materialIssueMeta = (status?: string | null) =>
  MATERIAL_ISSUE_META[String(status ?? '').toUpperCase()] ?? {
    label: status ? String(status) : 'بدون حالة',
    cls: 'border-line bg-surface-sunken text-ink-secondary',
    icon: null,
  };

/**
 * الحالة المعروضة لإذن الصرف تدمج حالتين من مصدرين: material_issues.status
 * (DRAFT/POSTED/CANCELLED) و material_issues.approval_status
 * (PENDING/APPROVED/REJECTED). الاعتماد لا يغيّر status، لذا بلا هذا الدمج
 * يظل الإذن المعتمد ظاهرًا «مسودة».
 */
const materialIssueDisplayMeta = (row: { materialIssueStatus?: string | null; materialIssueApprovalStatus?: string | null }) => {
  const status = String(row.materialIssueStatus ?? '').toUpperCase();
  const approval = String(row.materialIssueApprovalStatus ?? '').toUpperCase();
  if (status === 'POSTED' || status === 'CANCELLED') return materialIssueMeta(status);
  if (approval === 'APPROVED') return materialIssueMeta('APPROVED');
  if (approval === 'PENDING') return materialIssueMeta('PENDING');
  if (approval === 'REJECTED') return materialIssueMeta('CANCELLED');
  return materialIssueMeta(status || 'DRAFT');
};

const hasMaterialIssue = (row: SubcontractRow): boolean => Boolean(row.materialIssueNumber);

/** يُسمح بإنشاء الصرف للعقود المرسلة/الجزئية التي لا فاتورة صرف لها بعد. */
const canCreateMaterialIssue = (row: SubcontractRow): boolean => {
  const status = String(row.status ?? '').toUpperCase();
  return (status === 'SENT' || status === 'PARTIAL') && !hasMaterialIssue(row);
};

/** الإذن ما زال قابلًا للحركة (لم يُرحَّل ولم يُلغَ). */
const isOpenMaterialIssue = (row: SubcontractRow): boolean => {
  const status = String(row.materialIssueStatus ?? '').toUpperCase();
  return Boolean(row.materialIssueNumber) && status !== 'POSTED' && status !== 'CANCELLED';
};

/** «اعتماد الصرف» متاح فقط عندما يكون الإذن بانتظار الاعتماد فعليًا. */
const canApproveMaterialIssue = (row: SubcontractRow): boolean => {
  const approval = String(row.materialIssueApprovalStatus ?? '').toUpperCase();
  return isOpenMaterialIssue(row) && approval === 'PENDING';
};

/** «ترحيل الصرف» متاح فقط بعد اعتماد الإذن (postIssue يشترط approval_status = APPROVED). */
const canPostMaterialIssue = (row: SubcontractRow): boolean =>
  isOpenMaterialIssue(row) && String(row.materialIssueApprovalStatus ?? '').toUpperCase() === 'APPROVED';

/** الإذن لم يُعتمد بعد — تُعرض ملاحظة بجانب الأزرار. */
const materialIssueNeedsApproval = (row: SubcontractRow): boolean => {
  const approval = String(row.materialIssueApprovalStatus ?? '').toUpperCase();
  return isOpenMaterialIssue(row) && approval !== 'APPROVED';
};

/* ------------------------------------------------------------------ */
/*  تنسيق الأرقام والتواريخ                                            */
/* ------------------------------------------------------------------ */

const nfDec = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 3 });
const nfInt = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 });

const fmtQty = (value: number | null | undefined): string =>
  value == null || !Number.isFinite(Number(value)) ? '—' : nfDec.format(Number(value));

/** المبالغ في الخدمة بالوحدات الصغرى (قرش) — تُعرض بالجنيه. */
const minorToMajor = (value: number | null | undefined): number => (Number(value) || 0) / 100;
const fmtMoney = (value: number | null | undefined): string => formatMoney(minorToMajor(value));
const fmtMoneyInt = (value: number | null | undefined): string =>
  nfInt.format(Math.round(minorToMajor(value)));

const shortDate = (value?: string | null): string => {
  if (!value) return '—';
  const raw = String(value).length > 10 ? String(value).slice(0, 10) : String(value);
  const parts = raw.split('-');
  return parts.length === 3 ? parts[2] + '/' + parts[1] + '/' + parts[0] : raw;
};

const isOverdueRow = (row: SubcontractRow): boolean => {
  if (typeof row.isOverdue === 'boolean') return row.isOverdue;
  if (!row.expectedReturnDate) return false;
  const status = String(row.status ?? '').toUpperCase();
  if (status === 'RECEIVED' || status === 'CLOSED' || status === 'CANCELLED') return false;
  const due = new Date(String(row.expectedReturnDate).slice(0, 10));
  if (Number.isNaN(due.getTime())) return false;
  const today = new Date(localDateString() + 'T00:00:00');
  return due.getTime() < today.getTime();
};

const errorText = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message) return error.message;
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
};

/* ------------------------------------------------------------------ */
/*  الصفحة                                                             */
/* ------------------------------------------------------------------ */

interface MaterialDraft {
  key: string;
  productId: string;
  productName: string;
  quantitySent: string;
  unit: string;
}

const emptyContractForm = () => ({
  productId: '',
  productName: '',
  supplierId: '',
  productionOrderId: '',
  quantitySent: '',
  unitCost: '',
  expectedReturnDate: '',
  siteId: '',
  notes: '',
});

const miniButton = 'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition-colors disabled:opacity-50';

export const SubcontractingPage: React.FC = () => {
  const toast = useToast();
  const svc = useMemo(() => createRoutedManufacturingService(), []);
  const supplierService = useMemo(() => new SupplierService(), []);
  const siteService = useMemo(() => new SiteService(), []);
  const warehouseService = useMemo(() => new OperationsService(), []);

  /* ----- الفلاتر ----- */
  const [statusFilter, setStatusFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [siteFilter, setSiteFilter] = useState('');
  const [searchText, setSearchText] = useState('');
  const [supplierSort, setSupplierSort] = useState<'onTime' | 'defects' | 'cost' | 'contracts'>('onTime');

  /* ----- البيانات ----- */
  const [rows, setRows] = useState<SubcontractRow[]>([]);
  const [analytics, setAnalytics] = useState<SubcontractAnalyticsView>(DEFAULT_ANALYTICS);
  const [supplierOptions, setSupplierOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [siteOptions, setSiteOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [orderOptions, setOrderOptions] = useState<Array<{ id: string; label: string }>>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  /* ----- مودال عقد جديد ----- */
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(emptyContractForm);
  const [materials, setMaterials] = useState<MaterialDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const createContractKeyRef = React.useRef('');
  const [formError, setFormError] = useState('');

  /* ----- مودال الاستلام ----- */
  const [receiptTarget, setReceiptTarget] = useState<SubcontractRow | null>(null);
  const [receiptForm, setReceiptForm] = useState({
    quantityReceived: '',
    quantityRejected: '',
    receivedDate: '',
    notes: '',
    lotRef: '',
    qualityResult: '',
    quantityRework: '',
    inspectionNotes: '',
  });
  const [receiptError, setReceiptError] = useState('');
  const [receiptSaving, setReceiptSaving] = useState(false);

  /* ----- مودال صرف مواد العقد ----- */
  const [issueTarget, setIssueTarget] = useState<SubcontractRow | null>(null);
  const [issueWarehouseId, setIssueWarehouseId] = useState('');
  const [issueWarehouses, setIssueWarehouses] = useState<WarehouseOption[]>([]);
  const [issueWarehouseError, setIssueWarehouseError] = useState('');
  const [issueError, setIssueError] = useState('');
  const [issueSaving, setIssueSaving] = useState(false);

  /* ----- مودال التفاصيل ----- */
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SubcontractDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationRequest | null>(null);
  const [confirmationBusy, setConfirmationBusy] = useState(false);

  /* ----- القوائم المرجعية ----- */
  useEffect(() => {
    try {
      const suppliers = supplierService.getSupplierOptions() ?? [];
      setSupplierOptions(
        (Array.isArray(suppliers) ? suppliers : []).map((supplier) => ({
          id: String(supplier.id),
          name: String(supplier.name ?? supplier.id),
        })),
      );
    } catch {
      setSupplierOptions([]);
    }
  }, [supplierService]);

  useEffect(() => {
    try {
      const sites = siteService.getSites({ siteType: 'PLANT' }) ?? [];
      setSiteOptions(
        (Array.isArray(sites) ? sites : []).map((site) => ({
          id: String(site.id),
          name: String(site.name ?? site.id),
        })),
      );
    } catch {
      setSiteOptions([]);
    }
  }, [siteService]);

  useEffect(() => {
    try {
      const raw: unknown = svc.getProductionOrders(undefined, undefined);
      const list = (Array.isArray(raw) ? raw : []) as Array<Record<string, unknown>>;
      setOrderOptions(
        list
          .filter((order) => String(order?.status ?? '').toUpperCase() === 'IN_PROGRESS')
          .map((order) => ({
            id: String(order.id),
            label:
              String(order.orderNumber ?? order.id) +
              (order.productName ? ' · ' + String(order.productName) : ''),
          })),
      );
    } catch {
      setOrderOptions([]);
    }
  }, [svc]);

  /* ----- التحميل ----- */
  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const list = await Promise.resolve(
          svc.getSubcontracts({
            status: statusFilter || undefined,
            supplierId: supplierFilter || undefined,
            siteId: siteFilter || undefined,
            limit: 500,
          }),
        );
        const safeList: SubcontractRow[] = Array.isArray(list) ? list : [];
        setRows(safeList.filter((row) => Boolean(row && row.id)));

        try {
          const rawAnalytics: unknown = await Promise.resolve(
            svc.getSubcontractAnalytics({ siteId: siteFilter || undefined }) as unknown,
          );
          setAnalytics((rawAnalytics as SubcontractAnalyticsView) ?? DEFAULT_ANALYTICS);
        } catch {
          setAnalytics(DEFAULT_ANALYTICS);
        }
      } catch (e) {
        setRows([]);
        setAnalytics(DEFAULT_ANALYTICS);
        setError(errorText(e, 'تعذر تحميل عقود التشغيل الخارجي.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [svc, statusFilter, supplierFilter, siteFilter],
  );

  useEffect(() => {
    load();
  }, [load]);

  /* ----- التصفية النصية ----- */
  const visibleRows = useMemo(() => {
    const term = searchText.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) =>
      [row.contractNumber, row.productName, row.supplierName, row.orderNumber, row.notes]
        .filter((field) => field != null && field !== '')
        .some((field) => String(field).toLowerCase().includes(term)),
    );
  }, [rows, searchText]);

  const overdueCount = useMemo(() => rows.filter(isOverdueRow).length, [rows]);
  const openCount = useMemo(
    () =>
      rows.filter((row) => {
        const status = String(row.status ?? '').toUpperCase();
        return status === 'DRAFT' || status === 'SENT' || status === 'PARTIAL';
      }).length,
    [rows],
  );

  const byStatus = useMemo(() => {
    const list = analytics.statuses ?? analytics.byStatus ?? [];
    return [...list]
      .filter((item) => item && (item.status || bucketCount(item) > 0))
      .sort((a, b) => bucketCount(b) - bucketCount(a));
  }, [analytics]);

  const topSuppliers = useMemo(
    () =>
      [...(analytics.suppliers ?? analytics.topSuppliers ?? [])]
        .filter((item) => item && item.supplierId)
        .sort((a, b) => Number(b.contracts ?? 0) - Number(a.contracts ?? 0))
        .slice(0, 5),
    [analytics],
  );

  const supplierName = (id?: string, fallback?: string | null): string =>
    fallback || supplierOptions.find((option) => option.id === id)?.name || (id ? id : '—');

  /* ----- لوحة أداء المورّدين: الالتزام والعيوب والتكلفة من العقود الفعلية ----- */
  interface SupplierPerformance {
    supplierId: string; name: string; contracts: number;
    sent: number; received: number; rejected: number;
    defectRatePercent: number | null;
    onTime: number; late: number; overdue: number;
    onTimePercent: number | null;
    avgReturnDays: number | null;
    avgUnitCost: number | null;
    openValue: number; totalValue: number;
  }
  const supplierPerformance = useMemo<SupplierPerformance[]>(() => {
    const map = new Map<string, SupplierPerformance & { returnDaysSum: number; returnDaysCount: number; costWeighted: number; receivedWeight: number }>();
    for (const row of rows) {
      const key = row.supplierId ?? 'unknown';
      if (!map.has(key)) {
        map.set(key, {
          supplierId: key, name: supplierName(row.supplierId, row.supplierName), contracts: 0,
          sent: 0, received: 0, rejected: 0, defectRatePercent: null,
          onTime: 0, late: 0, overdue: 0, onTimePercent: null, avgReturnDays: null,
          avgUnitCost: null, openValue: 0, totalValue: 0,
          returnDaysSum: 0, returnDaysCount: 0, costWeighted: 0, receivedWeight: 0,
        });
      }
      const stat = map.get(key)!;
      const received = Number(row.quantityReceived) || 0;
      stat.contracts += 1;
      stat.sent += Number(row.quantitySent) || 0;
      stat.received += received;
      stat.rejected += Number(row.quantityRejected) || 0;
      stat.totalValue += Number(row.totalCost) || 0;
      const status = String(row.status ?? '').toUpperCase();
      if (status === 'DRAFT' || status === 'SENT' || status === 'PARTIAL') stat.openValue += Number(row.totalCost) || 0;
      if (isOverdueRow(row)) stat.overdue += 1;
      if (row.receivedDate && row.expectedReturnDate) {
        if (String(row.receivedDate).slice(0, 10) <= String(row.expectedReturnDate).slice(0, 10)) stat.onTime += 1;
        else stat.late += 1;
      }
      if (row.sentDate && row.receivedDate) {
        const d = (Date.parse(String(row.receivedDate).slice(0, 10)) - Date.parse(String(row.sentDate).slice(0, 10))) / 86_400_000;
        if (Number.isFinite(d) && d >= 0) { stat.returnDaysSum += d; stat.returnDaysCount += 1; }
      }
      if (received > 0) { stat.costWeighted += (Number(row.unitCost) || 0) * received; stat.receivedWeight += received; }
    }
    return [...map.values()].map((stat) => ({
      supplierId: stat.supplierId, name: stat.name, contracts: stat.contracts,
      sent: stat.sent, received: stat.received, rejected: stat.rejected,
      defectRatePercent: stat.sent > 0 ? Math.round((stat.rejected / stat.sent) * 10000) / 100 : null,
      onTime: stat.onTime, late: stat.late, overdue: stat.overdue,
      onTimePercent: stat.onTime + stat.late > 0 ? Math.round((stat.onTime / (stat.onTime + stat.late)) * 1000) / 10 : null,
      avgReturnDays: stat.returnDaysCount > 0 ? Math.round((stat.returnDaysSum / stat.returnDaysCount) * 10) / 10 : null,
      avgUnitCost: stat.receivedWeight > 0 ? stat.costWeighted / stat.receivedWeight : null,
      openValue: stat.openValue, totalValue: stat.totalValue,
    })).sort((a, b) => {
      if (supplierSort === 'defects') return (b.defectRatePercent ?? -1) - (a.defectRatePercent ?? -1);
      if (supplierSort === 'cost') return (b.avgUnitCost ?? -1) - (a.avgUnitCost ?? -1);
      if (supplierSort === 'contracts') return b.contracts - a.contracts;
      return (b.onTimePercent ?? -1) - (a.onTimePercent ?? -1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, supplierOptions, supplierSort]);

  /* ----- حوكمة الموردين وأسعار العمليات ----- */
  const [govTab, setGovTab] = useState<'suppliers' | 'rates'>('suppliers');
  const [subSuppliers, setSubSuppliers] = useState<any[]>([]);
  const [rateRows, setRateRows] = useState<any[]>([]);
  const [supplierForm, setSupplierForm] = useState({ supplierId: '', qualification: 'PENDING', capabilities: '', monthlyCapacity: '', leadTimeDays: '', notes: '' });
  const [rateForm, setRateForm] = useState({ supplierId: '', operationName: '', unit: '', rate: '', notes: '' });
  const [govBusy, setGovBusy] = useState(false);
  const [invoiceForm, setInvoiceForm] = useState({ id: '', invoiceNumber: '', invoiceAmount: '', note: '' });
  const [operationOptions, setOperationOptions] = useState<any[]>([]);
  const [settlement, setSettlement] = useState<any>(null);
  const [evaluations, setEvaluations] = useState<any[]>([]);
  const [evalBusy, setEvalBusy] = useState(false);

  const latestEvaluation = (supplierId?: string | null) =>
    supplierId ? evaluations.find((row: any) => row.supplierId === supplierId) ?? null : null;

  const loadGov = () => {
    try { setSubSuppliers(svc.getSubcontractSuppliers() as any[]); } catch { setSubSuppliers([]); }
    try { setRateRows(svc.getSubcontractRates() as any[]); } catch { setRateRows([]); }
  };

  useEffect(() => {
    try { setSubSuppliers(svc.getSubcontractSuppliers() as any[]); } catch { setSubSuppliers([]); }
    try { setRateRows(svc.getSubcontractRates() as any[]); } catch { setRateRows([]); }
    try { setOperationOptions(svc.getSubcontractableOperations() as any[]); } catch { setOperationOptions([]); }
    try { setEvaluations(svc.getSupplierEvaluations(undefined, 200) as any[]); } catch { setEvaluations([]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svc]);

  const saveSupplier = async () => {
    setGovBusy(true);
    try {
      await Promise.resolve(svc.saveSubcontractSupplier({
        supplierId: supplierForm.supplierId,
        qualification: supplierForm.qualification as any,
        capabilities: supplierForm.capabilities || undefined,
        monthlyCapacity: supplierForm.monthlyCapacity ? Number(supplierForm.monthlyCapacity) : null,
        leadTimeDays: supplierForm.leadTimeDays ? Number(supplierForm.leadTimeDays) : null,
        notes: supplierForm.notes || undefined,
      }));
      toast.success('تم تحديث تأهيل المورد.');
      setSupplierForm({ supplierId: '', qualification: 'PENDING', capabilities: '', monthlyCapacity: '', leadTimeDays: '', notes: '' });
      loadGov();
    } catch (e) { toast.error(errorText(e, 'تعذر حفظ تأهيل المورد.')); }
    finally { setGovBusy(false); }
  };

  const saveRate = async () => {
    setGovBusy(true);
    try {
      await Promise.resolve(svc.saveSubcontractRate({
        supplierId: rateForm.supplierId, operationName: rateForm.operationName,
        unit: rateForm.unit || undefined, rate: Number(rateForm.rate) || 0, notes: rateForm.notes || undefined,
      }));
      toast.success('تم حفظ سعر العملية.');
      setRateForm({ supplierId: '', operationName: '', unit: '', rate: '', notes: '' });
      loadGov();
    } catch (e) { toast.error(errorText(e, 'تعذر حفظ سعر العملية.')); }
    finally { setGovBusy(false); }
  };

  const matchInvoice = async (contractId: string) => {
    setGovBusy(true);
    try {
      await Promise.resolve(svc.matchSupplierInvoice(contractId, {
        invoiceNumber: invoiceForm.invoiceNumber, invoiceAmount: Number(invoiceForm.invoiceAmount), note: invoiceForm.note || undefined,
      }));
      toast.success('تمت مطابقة فاتورة المورد مع الخدمة.');
      setInvoiceForm({ id: '', invoiceNumber: '', invoiceAmount: '', note: '' });
      await load(true);
    } catch (e) { toast.error(errorText(e, 'تعذر مطابقة الفاتورة.')); }
    finally { setGovBusy(false); }
  };

  const runEvaluation = async () => {
    setEvalBusy(true);
    try {
      await Promise.resolve(svc.evaluateSuppliers());
      setEvaluations(svc.getSupplierEvaluations(undefined, 200) as any[]);
      toast.success('تم تقييم الموردين وحفظ النتائج.');
    } catch (e) { toast.error(errorText(e, 'تعذر تقييم الموردين.')); }
    finally { setEvalBusy(false); }
  };

  const returnMaterials = async () => {
    if (!detail) return;
    if (!window.confirm('إرجاع كل المواد المتبقية تحت عهدة المورّد إلى المخزن؟ سيُنشأ سند إرجاع من فاتورة الصرف الأصلية.')) return;
    try {
      await Promise.resolve(svc.returnSubcontractMaterials(detail.id));
      toast.success('تم إرجاع المواد المتبقية إلى المخزن.');
      const refreshed = await Promise.resolve(svc.getSubcontract(detail.id));
      setDetail(refreshed ?? null);
      setSettlement(svc.getSubcontractSettlement(detail.id));
      await load(true);
    } catch (e) { toast.error(errorText(e, 'تعذر إرجاع المواد.')); }
  };

  /* ----- تنفيذ إجراء + إعادة تحميل ----- */
  const runAction = async (
    action: () => unknown,
    successMessage: string,
    failureMessage: string,
  ): Promise<boolean> => {
    try {
      await Promise.resolve(action());
      toast.success(successMessage);
      await load(true);
      return true;
    } catch (e) {
      toast.error(errorText(e, failureMessage));
      return false;
    }
  };

  const sendContract = async (row: SubcontractRow) => {
    await runAction(
      () => svc.sendSubcontract(row.id, { sentDate: localDateString() }),
      'تم إرسال العقد إلى المورّد.',
      'تعذر إرسال العقد.',
    );
  };

  const closeContract = async (row: SubcontractRow) => {
    setConfirmation({
      title: 'إغلاق عقد التشغيل',
      description: `هل تريد إغلاق العقد ${row.contractNumber ?? ''}؟`,
      confirmLabel: 'إغلاق العقد',
      action: async () => {
        await runAction(() => svc.closeSubcontract(row.id), 'تم إغلاق العقد.', 'تعذر إغلاق العقد.');
      },
    });
  };

  const cancelContract = async (row: SubcontractRow) => {
    setConfirmation({
      title: 'إلغاء عقد التشغيل',
      description: `هل تريد إلغاء العقد ${row.contractNumber ?? ''}؟`,
      confirmLabel: 'إلغاء العقد',
      action: async () => {
        await runAction(() => svc.cancelSubcontract(row.id), 'تم إلغاء العقد.', 'تعذر إلغاء العقد.');
      },
    });
  };

  /* ----- استلام ----- */
  const openReceipt = (row: SubcontractRow) => {
    const remaining = Math.max(
      0,
      (Number(row.quantitySent) || 0) -
        (Number(row.quantityReceived) || 0) -
        (Number(row.quantityRejected) || 0),
    );
    setReceiptTarget(row);
    setReceiptForm({
      quantityReceived: remaining > 0 ? String(remaining) : '',
      quantityRejected: '',
      receivedDate: localDateString(),
      notes: '',
      lotRef: '',
      qualityResult: '',
      quantityRework: '',
      inspectionNotes: '',
    });
    setReceiptError('');
  };

  const receiptRemaining = receiptTarget
    ? Math.max(
        0,
        (Number(receiptTarget.quantitySent) || 0) -
          (Number(receiptTarget.quantityReceived) || 0) -
          (Number(receiptTarget.quantityRejected) || 0),
      )
    : 0;

  const receiptReceived = Number(receiptForm.quantityReceived) || 0;
  const receiptRejected = Number(receiptForm.quantityRejected) || 0;

  const receiptValidation = ((): string | null => {
    if (!receiptTarget) return null;
    if (receiptReceived <= 0) {
      return 'الكمية المستلمة يجب أن تكون أكبر من صفر.';
    }
    if (receiptReceived < 0 || receiptRejected < 0) return 'لا يمكن إدخال كمية سالبة.';
    if (receiptReceived > receiptRemaining || receiptRejected > receiptRemaining) {
      return 'الكمية تتجاوز المتبقي من الكمية المرسلة (' + fmtQty(receiptRemaining) + ').';
    }
    if (receiptReceived + receiptRejected > receiptRemaining) {
      return 'مجموع المستلم والمرفوض يتجاوز المتبقي (' + fmtQty(receiptRemaining) + ').';
    }
    return null;
  })();

  const submitReceipt = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!receiptTarget) return;
    const validation = receiptValidation;
    if (validation) {
      setReceiptError(validation);
      return;
    }
    setReceiptSaving(true);
    setReceiptError('');
    const ok = await runAction(
      () =>
        svc.recordSubcontractReceipt(receiptTarget.id, {
          quantityReceived: receiptReceived,
          quantityRejected: receiptRejected > 0 ? receiptRejected : undefined,
          receivedDate: receiptForm.receivedDate || localDateString(),
          notes: receiptForm.notes.trim() || undefined,
          lotRef: receiptForm.lotRef.trim() || undefined,
          qualityResult: (receiptForm.qualityResult || undefined) as any,
          quantityRework: receiptForm.quantityRework ? Number(receiptForm.quantityRework) : undefined,
          inspectionNotes: receiptForm.inspectionNotes.trim() || undefined,
        }),
      'تم تسجيل استلام الكمية من المورّد.',
      'تعذر تسجيل الاستلام.',
    );
    setReceiptSaving(false);
    if (ok) setReceiptTarget(null);
  };

  /* ----- تفاصيل ----- */
  const openDetail = async (id: string) => {
    setDetailId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const contract = await Promise.resolve(svc.getSubcontract(id));
      setDetail(contract ?? null);
      try { setSettlement(svc.getSubcontractSettlement(id)); } catch { setSettlement(null); }
      if (!contract) setDetailError('لم يتم العثور على هذا العقد.');
    } catch (e) {
      setDetailError(errorText(e, 'تعذر تحميل تفاصيل العقد.'));
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setDetailId(null);
    setDetail(null);
    setDetailError(null);
  };

  /* ----- صرف مواد العقد (فاتورة صرف مخزنية) ----- */
  const openIssue = (row: SubcontractRow) => {
    setIssueTarget(row);
    setIssueError('');
    setIssueWarehouseError('');
    setIssueWarehouseId('');
    setIssueWarehouses([]);
    try {
      const list = warehouseService.getWarehouses() ?? [];
      const options: WarehouseOption[] = (Array.isArray(list) ? list : []).map((warehouse) => ({
        id: String(warehouse.id),
        name: String(warehouse.name ?? warehouse.id),
        code: warehouse.code ? String(warehouse.code) : '',
        isDefault: Boolean(warehouse.isDefault),
      }));
      setIssueWarehouses(options);
      const preferred = options.find((option) => option.isDefault) ?? options[0];
      setIssueWarehouseId(preferred ? preferred.id : '');
      if (options.length === 0) {
        setIssueWarehouseError('لا توجد مخازن متاحة للصرف — تحقق من إعداد المخازن وصلاحياتك.');
      }
    } catch (e) {
      setIssueWarehouses([]);
      setIssueWarehouseError(errorText(e, 'تعذر تحميل قائمة المخازن.'));
    }
  };

  const closeIssue = () => {
    if (issueSaving) return;
    setIssueTarget(null);
    setIssueError('');
    setIssueWarehouseError('');
  };

  const submitIssue = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!issueTarget) return;
    const warehouseId = issueWarehouseId;
    if (!warehouseId) {
      setIssueError('اختر المخزن الذي ستُصرف منه المواد.');
      return;
    }
    setIssueSaving(true);
    setIssueError('');
    try {
      const created = await Promise.resolve(
        svc.createMaterialIssueForSubcontract(issueTarget.id, { warehouseId }),
      );
      const issueNumber = created?.materialIssueNumber ?? '';
      toast.success(
        issueNumber
          ? 'تم إنشاء فاتورة صرف المواد رقم ' + issueNumber + ' — رحّلها لتطبيق المخزون والتكلفة.'
          : 'تم إنشاء فاتورة صرف مواد العقد.',
      );
      setIssueTarget(null);
      await load(true);
    } catch (e) {
      const message = errorText(e, 'تعذر إنشاء فاتورة صرف المواد.');
      setIssueError(message);
      toast.error(message);
    } finally {
      setIssueSaving(false);
    }
  };

  const approveIssue = async (row: SubcontractRow) => {
    const issueNumber = row.materialIssueNumber ?? '';
    setConfirmation({
      title: 'اعتماد إذن صرف المواد',
      confirmLabel: 'اعتماد الإذن',
      description:
        'اعتماد إذن صرف المواد' +
        (issueNumber ? ' رقم ' + issueNumber : '') +
        ' للعقد ' +
        (row.contractNumber ?? '') +
        '؟ الاعتماد شرط لترحيل الإذن لاحقًا، ولا يجوز لمنشئ الإذن اعتماده بنفسه.',
      action: async () => {
        try {
          await Promise.resolve(svc.approveSubcontractMaterialIssue(row.id));
          toast.success('تم اعتماد إذن صرف المواد — يمكنك ترحيله الآن.');
          await load(true);
        } catch (e) {
          toast.error(errorText(e, 'تعذر اعتماد إذن صرف المواد.'));
        }
      },
    });
  };

  const postIssue = async (row: SubcontractRow) => {
    const issueNumber = row.materialIssueNumber ?? '';
    setConfirmation({
      title: 'ترحيل فاتورة صرف المواد',
      confirmLabel: 'ترحيل الصرف',
      description:
        'ترحيل فاتورة صرف المواد' +
        (issueNumber ? ' رقم ' + issueNumber : '') +
        ' للعقد ' +
        (row.contractNumber ?? '') +
        '؟ سيؤدي الترحيل إلى خصم المواد من المخزون، وتحميل تكلفتها على العقد/أمر الإنتاج، وإنشاء القيود المحاسبية. لا يمكن التراجع بعد الترحيل.',
      action: async () => {
        try {
          await Promise.resolve(svc.postSubcontractMaterialIssue(row.id));
          toast.success('تم ترحيل فاتورة صرف المواد وتحميل تكلفتها على العقد.');
          await load(true);
        } catch (e) {
          toast.error(errorText(e, 'تعذر ترحيل فاتورة صرف المواد.'));
        }
      },
    });
  };

  const confirmPendingAction = async () => {
    if (!confirmation || confirmationBusy) return;
    setConfirmationBusy(true);
    try {
      await confirmation.action();
      setConfirmation(null);
    } finally {
      setConfirmationBusy(false);
    }
  };

  /* ----- إنشاء عقد ----- */
  const openCreate = () => {
    setForm({ ...emptyContractForm(), siteId: siteFilter || '' });
    setMaterials([]);
    setFormError('');
    setCreateOpen(true);
  };

  const addMaterialRow = () =>
    setMaterials((current) => [
      ...current,
      { key: String(Date.now()) + '-' + String(current.length), productId: '', productName: '', quantitySent: '', unit: '' },
    ]);

  const updateMaterialRow = (key: string, patch: Partial<MaterialDraft>) =>
    setMaterials((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const removeMaterialRow = (key: string) =>
    setMaterials((current) => current.filter((row) => row.key !== key));

  const submitCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.productId) {
      setFormError('اختر المنتج/البند الذي سيُنفَّذ عند المورّد.');
      return;
    }
    if (!form.supplierId) {
      setFormError('اختر المورّد الخارجي.');
      return;
    }
    const quantity = Number(form.quantitySent);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setFormError('أدخل كمية مرسلة أكبر من صفر.');
      return;
    }
    const unitCostMajor = Number(form.unitCost);
    if (!Number.isFinite(unitCostMajor) || unitCostMajor < 0) {
      setFormError('أدخل سعر وحدة صحيحًا (بالجنيه).');
      return;
    }
    const materialRows = materials.filter(
      (row) => row.productId && Number(row.quantitySent) > 0,
    );
    if (materials.some((row) => row.productId && !(Number(row.quantitySent) > 0))) {
      setFormError('كل بند مواد له كمية صفرية — أدخل كمية صحيحة أو احذف الصف.');
      return;
    }

    setSaving(true);
    setFormError('');
    const ok = await runAction(
      () =>
        svc.createSubcontract({
          idempotencyKey: nextSubmitKey(createContractKeyRef),
          productId: form.productId,
          supplierId: form.supplierId,
          quantitySent: quantity,
          unitCost: Math.round(unitCostMajor * 100),
          siteId: form.siteId || undefined,
          productionOrderId: form.productionOrderId || undefined,
          expectedReturnDate: form.expectedReturnDate || undefined,
          notes: form.notes.trim() || undefined,
          materials: materialRows.length
            ? materialRows.map((row) => ({
                productId: row.productId,
                quantitySent: Number(row.quantitySent),
                unit: row.unit.trim() || undefined,
              }))
            : undefined,
        }),
      'تم إنشاء عقد التشغيل الخارجي.',
      'تعذر إنشاء عقد التشغيل.',
    );
    setSaving(false);
    if (ok) {
      setCreateOpen(false);
      setForm(emptyContractForm());
      setMaterials([]);
      resetSubmitKey(createContractKeyRef);
    }
  };

  /* ----- تصدير CSV ----- */
  const exportCsv = () => {
    try {
      if (visibleRows.length === 0) {
        toast.info('لا توجد بيانات للتصدير.');
        return;
      }
      const header = [
        'رقم العقد',
        'المنتج',
        'المورّد',
        'أمر الإنتاج',
        'الكمية المرسلة',
        'الكمية المستلمة',
        'الكمية المرفوضة',
        'سعر الوحدة (ج.م)',
        'الإجمالي (ج.م)',
        'الحالة',
        'تاريخ الإرسال',
        'الإرجاع المتوقع',
        'متأخر',
      ];
      const lines = visibleRows.map((row) => [
        row.contractNumber ?? '',
        row.productName ?? '',
        supplierName(row.supplierId, row.supplierName),
        row.orderNumber ?? '',
        Number(row.quantitySent) || 0,
        Number(row.quantityReceived) || 0,
        Number(row.quantityRejected) || 0,
        minorToMajor(row.unitCost),
        minorToMajor(row.totalCost),
        statusLabel(row.status),
        row.sentDate ?? '',
        row.expectedReturnDate ?? '',
        isOverdueRow(row) ? 'نعم' : 'لا',
      ]);
      const csv =
        '\uFEFF' +
        [header, ...lines].map((line) => line.map((cell) => csvCell(cell)).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'subcontracting-' + localDateString() + '.csv';
      link.click();
      URL.revokeObjectURL(url);
      toast.success('تم تصدير عقود التشغيل بصيغة CSV.');
    } catch (e) {
      toast.error(errorText(e, 'تعذر تصدير الملف.'));
    }
  };

  /* ----- أعمدة الجدول ----- */
  const columns = useMemo<DataTableColumn<SubcontractRow>[]>(
    () => [
      {
        key: 'contractNumber',
        header: 'رقم العقد',
        width: 130,
        render: (row) => (
          <div className="min-w-0">
            <span className="font-mono text-xs font-bold text-ink">{row.contractNumber ?? row.id}</span>
            {isOverdueRow(row) && (
              <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold text-danger">
                <AlertTriangle className="h-3 w-3" /> متأخر
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'product',
        header: 'المنتج',
        width: 170,
        render: (row) => (
          <span className="text-xs text-ink" title={row.productName ?? row.productId}>
            {row.productName ?? row.productId ?? '—'}
          </span>
        ),
      },
      {
        key: 'supplier',
        header: 'المورّد',
        width: 150,
        render: (row) => (
          <span className="text-xs text-ink-secondary">{supplierName(row.supplierId, row.supplierName)}</span>
        ),
      },
      {
        key: 'order',
        header: 'أمر الإنتاج',
        width: 120,
        hideBelow: 'lg',
        render: (row) =>
          row.orderNumber ? (
            <span className="font-mono text-[11px] text-ink-secondary">{row.orderNumber}</span>
          ) : (
            <span className="text-muted">—</span>
          ),
      },
      {
        key: 'qtySent',
        header: 'مرسل',
        width: 80,
        align: 'end',
        render: (row) => <span className="tabular-nums font-bold text-ink">{fmtQty(row.quantitySent)}</span>,
      },
      {
        key: 'qtyReceived',
        header: 'مستلم',
        width: 80,
        align: 'end',
        render: (row) => (
          <span className="tabular-nums font-bold text-success">{fmtQty(row.quantityReceived)}</span>
        ),
      },
      {
        key: 'qtyRejected',
        header: 'مرفوض',
        width: 80,
        align: 'end',
        render: (row) => {
          const rejected = Number(row.quantityRejected) || 0;
          return (
            <span className={'tabular-nums font-bold ' + (rejected > 0 ? 'text-danger' : 'text-muted')}>
              {fmtQty(rejected)}
            </span>
          );
        },
      },
      {
        key: 'unitCost',
        header: 'سعر الوحدة',
        width: 100,
        align: 'end',
        hideBelow: 'md',
        render: (row) => <span className="tabular-nums text-xs text-ink-secondary">{fmtMoney(row.unitCost)}</span>,
      },
      {
        key: 'totalCost',
        header: 'الإجمالي',
        width: 110,
        align: 'end',
        render: (row) => <span className="tabular-nums text-xs font-black text-ink">{fmtMoney(row.totalCost)}</span>,
      },
      {
        key: 'status',
        header: 'الحالة',
        width: 130,
        render: (row) => {
          const meta = statusMeta(row.status);
          return (
            <span className={'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ' + meta.cls}>
              {meta.icon}
              {meta.label}
            </span>
          );
        },
      },
      {
        key: 'materialIssue',
        header: 'فاتورة الصرف',
        width: 150,
        render: (row) => {
          if (!row.materialIssueNumber) {
            return <span className="text-muted">—</span>;
          }
          const meta = materialIssueDisplayMeta(row);
          return (
            <div className="min-w-0">
              <span
                className="block truncate font-mono text-[11px] font-bold text-ink"
                title={row.materialIssueNumber}
              >
                {row.materialIssueNumber}
              </span>
              <span
                className={'mt-0.5 inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold ' + meta.cls}
              >
                {meta.icon}
                {meta.label}
              </span>
            </div>
          );
        },
      },
      {
        key: 'sentDate',
        header: 'تاريخ الإرسال',
        width: 100,
        hideBelow: 'lg',
        render: (row) => <span className="text-[11px] text-ink-secondary">{shortDate(row.sentDate)}</span>,
      },
      {
        key: 'expected',
        header: 'الإرجاع المتوقع',
        width: 110,
        render: (row) => (
          <span className={'text-[11px] ' + (isOverdueRow(row) ? 'font-bold text-danger' : 'text-ink-secondary')}>
            {shortDate(row.expectedReturnDate)}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'إجراءات',
        width: 280,
        render: (row) => {
          const status = String(row.status ?? '').toUpperCase();
          return (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                className={miniButton + ' border-line bg-surface text-ink-secondary'}
                onClick={() => printSubcontractDocument(row)}
                title="طباعة أمر التشغيل الخارجي"
              >
                <Printer className="h-3 w-3" /> طباعة
              </button>
              {status === 'DRAFT' && (
                <button
                  type="button"
                  className={miniButton + ' border-accent-border bg-accent-soft text-primary hover:bg-accent-border'}
                  onClick={() => sendContract(row)}
                >
                  <Send className="h-3 w-3" /> إرسال
                </button>
              )}
              {canCreateMaterialIssue(row) && (
                <button
                  type="button"
                  className={miniButton + ' border-accent-border bg-accent-soft text-primary hover:bg-accent-border'}
                  onClick={() => openIssue(row)}
                >
                  <PackageMinus className="h-3 w-3" /> صرف المواد
                </button>
              )}
              {canApproveMaterialIssue(row) && (
                <button
                  type="button"
                  className={miniButton + ' border-accent-border bg-accent-soft text-primary hover:bg-accent-border'}
                  onClick={() => approveIssue(row)}
                >
                  <ClipboardList className="h-3 w-3" /> اعتماد الصرف
                </button>
              )}
              {canPostMaterialIssue(row) && (
                <button
                  type="button"
                  className={miniButton + ' border-warning-border bg-warning-soft text-warning hover:bg-warning-border'}
                  onClick={() => postIssue(row)}
                  title="يلزم اعتماد إذن الصرف أولًا (لا يعتمده منشئه)"
                >
                  <CheckCircle2 className="h-3 w-3" /> ترحيل الصرف
                </button>
              )}
              {materialIssueNeedsApproval(row) && (
                <span className="w-full text-[10px] font-bold text-muted">
                  يلزم اعتماد إذن الصرف أولًا (لا يعتمده منشئه)
                </span>
              )}
              {(status === 'SENT' || status === 'PARTIAL') && (
                <button
                  type="button"
                  className={miniButton + ' border-success-border bg-success-soft text-success hover:bg-success-border'}
                  onClick={() => openReceipt(row)}
                >
                  <Truck className="h-3 w-3" /> استلام
                </button>
              )}
              {status === 'RECEIVED' && (
                <button
                  type="button"
                  className={miniButton + ' border-line bg-surface-sunken text-ink-secondary hover:bg-accent-soft'}
                  onClick={() => closeContract(row)}
                >
                  <CheckCircle2 className="h-3 w-3" /> إغلاق
                </button>
              )}
              {(status === 'DRAFT' || status === 'SENT' || status === 'PARTIAL') && (
                <button
                  type="button"
                  className={miniButton + ' border-danger-border bg-danger-soft text-danger hover:bg-danger-border'}
                  onClick={() => cancelContract(row)}
                >
                  <XCircle className="h-3 w-3" /> إلغاء
                </button>
              )}
              <button
                type="button"
                className={miniButton + ' border-line bg-surface text-ink-secondary hover:border-primary hover:text-primary'}
                onClick={() => openDetail(row.id)}
              >
                <Eye className="h-3 w-3" /> تفاصيل
              </button>
            </div>
          );
        },
      },
    ],
    // supplierName/actions تعتمد على حالة الصفحة الحالية والقوائم وإعادة التحميل.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [supplierOptions, rows, load],
  );

  const hasRows = rows.length > 0;

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Factory className="h-5 w-5" />}
        eyebrow="التصنيع · التشغيل الخارجي"
        title="التشغيل الخارجي"
        description="تشغيل عمليات ومنتجات عند مورّدين خارجيين ومتابعتها حتى الاستلام: إرسال العقد، تسجيل الكميات المستلمة والمرفوضة، وإغلاق العقد بعد استكمال الكميات."
        actions={
          <>
            <Button
              variant="primary"
              size="sm"
              onClick={openCreate}
              leadingIcon={<Plus className="h-3.5 w-3.5" />}
            >
              عقد تشغيل جديد
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => load(true)}
              disabled={loading || refreshing}
              leadingIcon={<RefreshCw className={'h-3.5 w-3.5 ' + (refreshing ? 'animate-spin' : '')} />}
            >
              تحديث
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={exportCsv}
              disabled={loading || !visibleRows.length}
              leadingIcon={<Download className="h-3.5 w-3.5" />}
            >
              تصدير CSV
            </Button>
          </>
        }
      />

      {/* ملخص */}
      <section aria-label="ملخص التشغيل الخارجي" className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <StatCard
          label="عقود مفتوحة"
          value={nfInt.format(openCount)}
          hint="مسودة أو مرسلة أو استلام جزئي"
          icon={<ClipboardList className="h-3.5 w-3.5" />}
        />
        <StatCard
          label="القيمة المعلّقة"
          value={fmtMoneyInt(analytics.pendingValue) + ' ج.م'}
          hint="قيمة العقود غير المكتملة عند المورّدين"
          icon={<Package className="h-3.5 w-3.5" />}
        />
        <StatCard
          label="متوسط أيام الإرجاع"
          value={
            analytics.averageReturnDays == null
              ? '—'
              : nfDec.format(Number(analytics.averageReturnDays)) + ' يوم'
          }
          hint={
            analytics.returnSampleSize
              ? 'من الإرسال حتى الاستلام · عينة ' + nfInt.format(Number(analytics.returnSampleSize)) + ' عقد'
              : 'من الإرسال حتى الاستلام'
          }
          icon={<Timer className="h-3.5 w-3.5" />}
        />
        <StatCard
          label="عقود متأخرة"
          value={nfInt.format(overdueCount)}
          hint="تجاوزت تاريخ الإرجاع المتوقع"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
          tone={overdueCount > 0 ? 'danger' : 'success'}
        />
      </section>

      <section className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card padding="sm">
          <CardHeader
            title="العقود بالحالة"
            description="عدد العقود وقيمتها لكل حالة"
            icon={<ClipboardList className="h-4 w-4" />}
          />
          {byStatus.length === 0 ? (
            <p className="px-1 py-3 text-center text-[11px] text-muted">لا توجد بيانات حالة بعد.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {byStatus.map((item) => {
                const meta = statusMeta(item.status);
                return (
                  <li
                    key={String(item.status)}
                    className={'flex min-w-[130px] flex-1 items-center justify-between gap-2 rounded-xl border px-2.5 py-2 ' + meta.cls}
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold">
                      {meta.icon}
                      {meta.label}
                    </span>
                    <span className="text-end">
                      <span className="block text-xs font-black tabular-nums">{nfInt.format(bucketCount(item))}</span>
                      <span className="block text-[10px] opacity-80 tabular-nums">{fmtMoneyInt(item.totalCost)} ج.م</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card padding="sm">
          <CardHeader
            title="أبرز المورّدين"
            description="الأكثر عقودًا خارجية"
            icon={<Truck className="h-4 w-4" />}
          />
          {topSuppliers.length === 0 ? (
            <p className="px-1 py-3 text-center text-[11px] text-muted">لا توجد عقود مرتبطة بمورّدين بعد.</p>
          ) : (
            <ul className="space-y-1.5">
              {topSuppliers.map((item) => (
                <li
                  key={String(item.supplierId)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5"
                >
                  <span className="truncate text-xs font-bold text-ink">
                    {supplierName(item.supplierId, item.supplierName)}
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums">
                    <span className="rounded-full bg-surface-sunken px-1.5 py-0.5 font-bold text-ink-secondary">
                      {nfInt.format(Number(item.contracts) || 0)} عقد
                    </span>
                    <span className={supplierRejected(item) > 0 ? 'font-bold text-danger' : 'text-muted'}>
                      مرفوض {fmtQty(supplierRejected(item))}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      {/* لوحة أداء المورّدين Supplier Performance */}
      <Card padding="sm">
        <CardHeader
          title="أداء المورّدين (Supplier Performance)"
          description="مقارنة المورّدين حسب الالتزام بالمواعيد ومعدل العيوب وتكلفة الوحدة — محسوبة من العقود والاستلامات الفعلية"
          icon={<Truck className="h-4 w-4" />}
          actions={
            <div className="flex items-center gap-1">
            <select
              value={supplierSort}
              onChange={(event) => setSupplierSort(event.target.value as typeof supplierSort)}
              className="ui-input min-h-8 text-xs font-semibold"
              aria-label="ترتيب أداء المورّدين"
            >
              <option value="onTime">الأعلى التزامًا</option>
              <option value="defects">الأعلى عيوبًا</option>
              <option value="cost">الأعلى تكلفة/وحدة</option>
              <option value="contracts">الأكثر عقودًا</option>
            </select>
            <button type="button" disabled={evalBusy} onClick={() => void runEvaluation()} className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">
              {evalBusy ? 'جارٍ التقييم…' : 'تقييم الآن'}
            </button>
            </div>
          }
        />
        {supplierPerformance.length === 0 ? (
          <p className="px-1 py-3 text-center text-[11px] text-muted">لا توجد عقود لتقييم المورّدين بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-[11px]">
              <thead className="border-b border-line bg-surface-sunken text-ink-secondary">
                <tr>
                  {['المورّد', 'عقود', 'مرسل', 'مستلم', 'مرفوض', 'معدل العيوب', 'في الموعد', 'متأخر', 'متوسط أيام الإرجاع', 'تكلفة/وحدة', 'قيمة مفتوحة', 'آخر تقييم'].map((h) => (
                    <th key={h} className="whitespace-nowrap px-2 py-1.5 font-bold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {supplierPerformance.map((supplier) => (
                  <tr key={supplier.supplierId} className="hover:bg-surface-sunken/40">
                    <td className="px-2 py-1.5 font-bold text-ink">{supplier.name}</td>
                    <td className="px-2 py-1.5">{nfInt.format(supplier.contracts)}</td>
                    <td className="px-2 py-1.5 tabular-nums">{fmtQty(supplier.sent)}</td>
                    <td className="px-2 py-1.5 tabular-nums text-success">{fmtQty(supplier.received)}</td>
                    <td className={`px-2 py-1.5 tabular-nums ${supplier.rejected > 0 ? 'font-bold text-danger' : 'text-muted'}`}>{fmtQty(supplier.rejected)}</td>
                    <td className={`px-2 py-1.5 font-bold ${(supplier.defectRatePercent ?? 0) > 5 ? 'text-danger' : (supplier.defectRatePercent ?? 0) > 0 ? 'text-warning' : 'text-success'}`}>
                      {supplier.defectRatePercent === null ? '—' : supplier.defectRatePercent.toFixed(1) + '%'}
                    </td>
                    <td className={`px-2 py-1.5 font-bold ${supplier.onTimePercent === null ? 'text-muted' : supplier.onTimePercent >= 90 ? 'text-success' : supplier.onTimePercent >= 70 ? 'text-warning' : 'text-danger'}`}>
                      {supplier.onTimePercent === null ? '—' : supplier.onTimePercent.toFixed(0) + '%'}
                    </td>
                    <td className={`px-2 py-1.5 ${supplier.overdue > 0 ? 'font-bold text-danger' : 'text-muted'}`}>{supplier.overdue} متأخر الآن · {supplier.late} سابقًا</td>
                    <td className="px-2 py-1.5">{supplier.avgReturnDays === null ? '—' : supplier.avgReturnDays + ' يوم'}</td>
                    <td className="px-2 py-1.5 tabular-nums">{supplier.avgUnitCost === null ? '—' : fmtMoney(supplier.avgUnitCost)}</td>
                    <td className="px-2 py-1.5 tabular-nums text-ink-secondary">{fmtMoney(supplier.openValue)}</td>
                    <td className="px-2 py-1.5">
                      {(() => { const evaluation = latestEvaluation(supplier.supplierId); return evaluation ? (
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${evaluation.grade === 'A' ? 'bg-success-soft text-success' : evaluation.grade === 'B' ? 'bg-accent-soft text-primary' : evaluation.grade === 'C' ? 'bg-warning-soft text-warning' : 'bg-danger-soft text-danger'}`}>
                          {evaluation.grade} · {Math.round(evaluation.score)}
                        </span>
                      ) : <span className="text-muted">—</span>; })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* حوكمة الموردين وأسعار العمليات */}
      <Card padding="sm">
        <CardHeader
          title="موردون مؤهلون وأسعار العمليات"
          description="تأهيل الموردين وقدراتهم وزمن توريدهم، وقائمة العمليات القابلة للتعهيد بأسعارها"
          icon={<Truck className="h-4 w-4" />}
          actions={
            <div className="flex gap-1">
              {([['suppliers', 'الموردون'], ['rates', 'أسعار العمليات']] as const).map(([key, label]) => (
                <button key={key} type="button" onClick={() => setGovTab(key)}
                  className={`rounded px-2.5 py-1 text-[11px] font-bold ${govTab === key ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{label}</button>
              ))}
            </div>
          }
        />
        {govTab === 'suppliers' ? (
          <div className="space-y-2">
            <div className="grid gap-2 md:grid-cols-7">
              <select value={supplierForm.supplierId} onChange={(e) => setSupplierForm({ ...supplierForm, supplierId: e.target.value })} className="ui-input min-h-8 text-xs">
                <option value="">المورد</option>
                {supplierOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <select value={supplierForm.qualification} onChange={(e) => setSupplierForm({ ...supplierForm, qualification: e.target.value })} className="ui-input min-h-8 text-xs">
                <option value="PENDING">قيد التقييم</option><option value="QUALIFIED">مؤهل</option>
                <option value="SUSPENDED">موقوف</option><option value="DISQUALIFIED">غير مؤهل</option>
              </select>
              <input value={supplierForm.capabilities} onChange={(e) => setSupplierForm({ ...supplierForm, capabilities: e.target.value })} placeholder="القدرات (عمليات/مواد)" className="ui-input min-h-8 text-xs" />
              <input type="number" min="0" value={supplierForm.monthlyCapacity} onChange={(e) => setSupplierForm({ ...supplierForm, monthlyCapacity: e.target.value })} placeholder="طاقة شهرية" className="ui-input min-h-8 text-xs" />
              <input type="number" min="0" max="365" value={supplierForm.leadTimeDays} onChange={(e) => setSupplierForm({ ...supplierForm, leadTimeDays: e.target.value })} placeholder="زمن التوريد (يوم)" className="ui-input min-h-8 text-xs" />
              <input value={supplierForm.notes} onChange={(e) => setSupplierForm({ ...supplierForm, notes: e.target.value })} placeholder="ملاحظات" className="ui-input min-h-8 text-xs" />
              <button type="button" disabled={govBusy || !supplierForm.supplierId} onClick={saveSupplier} className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">حفظ التأهيل</button>
            </div>
            <DataTable ariaLabel="الموردون المؤهلون للتعهيد" rows={subSuppliers} rowKey={(row: any) => row.id} dense
              columns={[
                { key: 'name', header: 'المورد', render: (row: any) => <span className="font-bold">{row.supplierName ?? row.supplierId}</span> },
                { key: 'qual', header: 'التأهيل', render: (row: any) => <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.qualification === 'QUALIFIED' ? 'bg-success-soft text-success' : row.qualification === 'SUSPENDED' ? 'bg-warning-soft text-warning' : row.qualification === 'DISQUALIFIED' ? 'bg-danger-soft text-danger' : 'bg-surface-sunken text-muted'}`}>{row.qualification}</span> },
                { key: 'capabilities', header: 'القدرات', render: (row: any) => row.capabilities ?? '—' },
                { key: 'capacity', header: 'طاقة/شهر', render: (row: any) => row.monthlyCapacity ?? '—' },
                { key: 'lead', header: 'توريد (يوم)', render: (row: any) => row.leadTimeDays ?? '—' },
                { key: 'contracts', header: 'عقود', render: (row: any) => row.contracts ?? 0 },
                { key: 'rates', header: 'أسعار', render: (row: any) => row.rates ?? 0 },
              ]}
              emptyTitle="لا موردون مسجلون بعد." />
          </div>
        ) : (
          <div className="space-y-2">
            <div className="grid gap-2 md:grid-cols-6">
              <select value={rateForm.supplierId} onChange={(e) => setRateForm({ ...rateForm, supplierId: e.target.value })} className="ui-input min-h-8 text-xs">
                <option value="">المورد</option>
                {supplierOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <input value={rateForm.operationName} onChange={(e) => setRateForm({ ...rateForm, operationName: e.target.value })} placeholder="اسم العملية القابلة للتعهيد" list="subcontract-operation-options" className="ui-input min-h-8 text-xs" />
              <datalist id="subcontract-operation-options">
                {operationOptions.map((option: any, index: number) => <option key={index} value={option.operationName}>{option.workCenterName ?? ''}</option>)}
              </datalist>
              <input value={rateForm.unit} onChange={(e) => setRateForm({ ...rateForm, unit: e.target.value })} placeholder="الوحدة" className="ui-input min-h-8 text-xs" />
              <input type="number" min="0" value={rateForm.rate} onChange={(e) => setRateForm({ ...rateForm, rate: e.target.value })} placeholder="سعر التشغيل" className="ui-input min-h-8 text-xs" />
              <input value={rateForm.notes} onChange={(e) => setRateForm({ ...rateForm, notes: e.target.value })} placeholder="ملاحظات" className="ui-input min-h-8 text-xs" />
              <button type="button" disabled={govBusy || !rateForm.supplierId || !rateForm.operationName} onClick={saveRate} className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">حفظ السعر</button>
            </div>
            <DataTable ariaLabel="أسعار عمليات التعهيد" rows={rateRows} rowKey={(row: any) => row.id} dense
              columns={[
                { key: 'supplier', header: 'المورد', render: (row: any) => <span className="font-bold">{row.supplierName ?? row.supplierId}</span> },
                { key: 'op', header: 'العملية', render: (row: any) => row.operationName },
                { key: 'unit', header: 'الوحدة', render: (row: any) => row.unit ?? '—' },
                { key: 'rate', header: 'السعر', render: (row: any) => <span className="tabular-nums font-bold">{row.rate}</span> },
                { key: 'active', header: 'الحالة', render: (row: any) => row.isActive ? 'نشط' : 'معطل' },
                { key: 'action', header: '', render: (row: any) => row.isActive ? <button type="button" onClick={async () => { try { await Promise.resolve(svc.deactivateSubcontractRate(row.id)); loadGov(); toast.success('تم التعطيل'); } catch (e) { toast.error(errorText(e, 'تعذر التعطيل')); } }} className="text-[10px] font-bold text-danger hover:underline">تعطيل</button> : '—' },
              ]}
              emptyTitle="لا أسعار مسجلة بعد." />
          </div>
        )}
      </Card>

      {/* الفلاتر */}
      <FilterToolbar ariaLabel="فلاتر عقود التشغيل الخارجي" className="flex flex-wrap items-end gap-3 border p-3">
        <FormField label="الحالة" className="min-w-[150px]">
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="ui-input min-h-8 w-full text-xs font-semibold"
          >
            <option value="">كل الحالات</option>
            {STATUS_FILTERS.map((status) => (
              <option key={status} value={status}>
                {STATUS_META[status].label}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="المورّد" className="min-w-[180px]">
          <select
            value={supplierFilter}
            onChange={(event) => setSupplierFilter(event.target.value)}
            className="ui-input min-h-8 w-full text-xs font-semibold"
          >
            <option value="">كل المورّدين</option>
            {supplierOptions.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="المصنع" className="min-w-[160px]">
          <select
            value={siteFilter}
            onChange={(event) => setSiteFilter(event.target.value)}
            className="ui-input min-h-8 w-full text-xs font-semibold"
          >
            <option value="">كل المصانع</option>
            {siteOptions.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
              </option>
            ))}
          </select>
        </FormField>

        <div className="flex min-w-[220px] flex-1 flex-col gap-1">
          <span className="text-[11px] font-bold text-ink-secondary">بحث</span>
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="رقم العقد، المنتج، المورّد أو أمر الإنتاج..."
              className="ui-input min-h-8 w-full ps-9 text-xs"
              aria-label="بحث في عقود التشغيل"
            />
          </div>
        </div>

        <div className="ms-auto pb-1 text-[11px] text-muted">
          {nfInt.format(visibleRows.length)} من {nfInt.format(rows.length)} عقد
        </div>
      </FilterToolbar>

      {/* الجدول */}
      <Card padding="sm" aria-label="عقود التشغيل الخارجي">
        <CardHeader
          title="عقود التشغيل"
          description="متابعة الكميات المرسلة والمستلمة والمرفوضة لكل مورّد."
          icon={<ClipboardList className="h-4 w-4" />}
          actions={
            <span className="text-[11px] text-muted">
              {nfInt.format(visibleRows.length)} صف
              {searchText.trim() ? ' (تصفية نشطة)' : ''}
            </span>
          }
        />
        {loading ? (
          <LoadingState label="جارٍ تحميل عقود التشغيل الخارجي..." />
        ) : error ? (
          <ErrorState message={error} onRetry={() => load()} />
        ) : !hasRows ? (
          <EmptyState
            icon={Factory}
            title="لا توجد عقود تشغيل خارجي"
            description="ابدأ بإنشاء عقد تشغيل جديد لإرسال منتج أو عملية إلى مورّد خارجي ومتابعتها حتى الاستلام."
            action={{ label: 'عقد تشغيل جديد', onClick: openCreate }}
          />
        ) : visibleRows.length === 0 ? (
          <EmptyState
            icon={Search}
            title="لا توجد عقود مطابقة"
            description="جرّب تعديل كلمة البحث أو إعادة ضبط الفلاتر."
            action={{
              label: 'مسح الفلاتر',
              onClick: () => {
                setSearchText('');
                setStatusFilter('');
                setSupplierFilter('');
                setSiteFilter('');
              },
            }}
          />
        ) : (
          <DataTable<SubcontractRow>
            ariaLabel="عقود التشغيل الخارجي"
            rows={visibleRows}
            columns={columns}
            rowKey={(row) => row.id}
            dense
            stickyHeader
            minWidth={1440}
            rowClassName={(row) => (isOverdueRow(row) ? 'bg-danger-soft/40' : '')}
            emptyTitle="لا توجد عقود تشغيل"
          />
        )}
      </Card>

      {/* مودال عقد جديد */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        size="lg"
        busy={saving}
        title="عقد تشغيل خارجي جديد"
        description="حدّد المنتج أو العملية التي سينفّذها المورّد، والكمية المرسلة وسعر الوحدة المتوقع."
        icon={<Plus className="h-4 w-4" />}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={saving}>
              إلغاء
            </Button>
            <Button variant="primary" onClick={submitCreate} loading={saving}>
              حفظ العقد
            </Button>
          </>
        }
      >
        <form onSubmit={submitCreate} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField label="المنتج / البند" required>
              <ProductPicker
                required
                value={form.productId}
                selectedLabel={form.productName}
                placeholder="اختر المنتج"
                ariaLabel="استعراض أصناف عقد التشغيل"
                onChange={(productId, product) =>
                  setForm({ ...form, productId, productName: product?.name ?? '' })
                }
              />
            </FormField>

            <FormField label="المورّد الخارجي" required>
              <select
                required
                value={form.supplierId}
                onChange={(event) => setForm({ ...form, supplierId: event.target.value })}
                className="ui-input min-h-8 w-full text-xs font-semibold"
              >
                <option value="">اختر المورّد</option>
                {supplierOptions.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="أمر الإنتاج" hint="اختياري — الأوامر قيد التنفيذ فقط">
              <select
                value={form.productionOrderId}
                onChange={(event) => setForm({ ...form, productionOrderId: event.target.value })}
                className="ui-input min-h-8 w-full text-xs font-semibold"
              >
                <option value="">بدون أمر إنتاج</option>
                {orderOptions.map((order) => (
                  <option key={order.id} value={order.id}>
                    {order.label}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="المصنع" hint="الموقع التنظيمي الذي يتبع له العقد">
              <select
                value={form.siteId}
                onChange={(event) => setForm({ ...form, siteId: event.target.value })}
                className="ui-input min-h-8 w-full text-xs font-semibold"
              >
                <option value="">بدون مصنع محدد</option>
                {siteOptions.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label="الكمية المرسلة" required>
              <input
                required
                type="number"
                min="0.001"
                step="0.001"
                value={form.quantitySent}
                onChange={(event) => setForm({ ...form, quantitySent: event.target.value })}
                placeholder="0"
                className="ui-input min-h-8 w-full text-xs tabular-nums"
              />
            </FormField>

            <FormField label="سعر الوحدة (ج.م)" required hint="يُدخل بالجنيه، ويُخزَّن بالوحدات الصغرى">
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={form.unitCost}
                onChange={(event) => setForm({ ...form, unitCost: event.target.value })}
                placeholder="0.00"
                className="ui-input min-h-8 w-full text-xs tabular-nums"
              />
            </FormField>

            <FormField label="تاريخ الإرجاع المتوقع">
              <input
                type="date"
                value={form.expectedReturnDate}
                onChange={(event) => setForm({ ...form, expectedReturnDate: event.target.value })}
                className="ui-input min-h-8 w-full text-xs"
              />
            </FormField>

            <FormField label="ملاحظات">
              <input
                type="text"
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
                placeholder="شروط التشغيل، جودة مطلوبة..."
                className="ui-input min-h-8 w-full text-xs"
              />
            </FormField>
          </div>

          <div className="rounded-xl border border-line bg-surface-muted p-2.5">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-black text-ink-secondary">بنود مواد مرسلة للمورّد (اختياري)</span>
              <Button size="sm" variant="ghost" onClick={addMaterialRow} leadingIcon={<Plus className="h-3 w-3" />}>
                إضافة بند
              </Button>
            </div>
            {materials.length === 0 ? (
              <p className="py-1 text-[11px] text-muted">
                يمكنك إرسال مواد خام مع العقد لتتبع المرتجع منها لاحقًا.
              </p>
            ) : (
              <div className="space-y-1.5">
                {materials.map((row) => (
                  <div key={row.key} className="grid grid-cols-1 gap-1.5 md:grid-cols-[1fr_100px_90px_32px]">
                    <ProductPicker
                      value={row.productId}
                      selectedLabel={row.productName}
                      placeholder="المادة"
                      ariaLabel="استعراض أصناف بنود المواد"
                      onChange={(productId, product) =>
                        updateMaterialRow(row.key, { productId, productName: product?.name ?? '' })
                      }
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      value={row.quantitySent}
                      onChange={(event) => updateMaterialRow(row.key, { quantitySent: event.target.value })}
                      placeholder="الكمية"
                      aria-label="كمية المادة المرسلة"
                      className="ui-input min-h-8 w-full text-xs tabular-nums"
                    />
                    <input
                      type="text"
                      value={row.unit}
                      onChange={(event) => updateMaterialRow(row.key, { unit: event.target.value })}
                      placeholder="الوحدة"
                      aria-label="وحدة المادة"
                      className="ui-input min-h-8 w-full text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => removeMaterialRow(row.key)}
                      title="حذف البند"
                      aria-label="حذف البند"
                      className="min-h-8 rounded-lg border border-line text-danger hover:bg-danger-soft"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {formError && (
            <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-2.5 py-1.5 text-[11px] font-bold text-danger">
              {formError}
            </p>
          )}
        </form>
      </Modal>

      {/* مودال الاستلام */}
      <Modal
        open={Boolean(receiptTarget)}
        onClose={() => setReceiptTarget(null)}
        size="md"
        busy={receiptSaving}
        title="تسجيل استلام من المورّد"
        description={
          receiptTarget
            ? 'العقد ' +
              (receiptTarget.contractNumber ?? '') +
              ' · مرسل ' +
              fmtQty(receiptTarget.quantitySent) +
              ' · متبقٍ ' +
              fmtQty(receiptRemaining)
            : undefined
        }
        icon={<Truck className="h-4 w-4" />}
        footer={
          <>
            <Button variant="ghost" onClick={() => setReceiptTarget(null)} disabled={receiptSaving}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              onClick={submitReceipt}
              loading={receiptSaving}
              disabled={Boolean(receiptValidation)}
            >
              تسجيل الاستلام
            </Button>
          </>
        }
      >
        <form onSubmit={submitReceipt} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <FormField label="الكمية المستلمة" required>
              <input
                required
                type="number"
                min="0"
                step="0.001"
                value={receiptForm.quantityReceived}
                onChange={(event) => {
                  setReceiptForm({ ...receiptForm, quantityReceived: event.target.value });
                  setReceiptError('');
                }}
                className="ui-input min-h-8 w-full text-xs tabular-nums"
              />
            </FormField>
            <FormField label="الكمية المرفوضة" hint="تُخصم من الكمية المقبولة">
              <input
                type="number"
                min="0"
                step="0.001"
                value={receiptForm.quantityRejected}
                onChange={(event) => {
                  setReceiptForm({ ...receiptForm, quantityRejected: event.target.value });
                  setReceiptError('');
                }}
                className="ui-input min-h-8 w-full text-xs tabular-nums"
              />
            </FormField>
            <FormField label="تاريخ الاستلام">
              <input
                type="date"
                value={receiptForm.receivedDate}
                onChange={(event) => setReceiptForm({ ...receiptForm, receivedDate: event.target.value })}
                className="ui-input min-h-8 w-full text-xs"
              />
            </FormField>
            <FormField label="Lot / الدفعة المستلمة">
              <input
                type="text"
                value={receiptForm.lotRef}
                onChange={(event) => setReceiptForm({ ...receiptForm, lotRef: event.target.value })}
                placeholder="رقم الدفعة/اللوط للتتبع"
                className="ui-input min-h-8 w-full text-xs"
              />
            </FormField>
            <FormField label="نتيجة فحص الجودة">
              <select
                value={receiptForm.qualityResult}
                onChange={(event) => setReceiptForm({ ...receiptForm, qualityResult: event.target.value })}
                className="ui-input min-h-8 w-full text-xs"
              >
                <option value="">بدون فحص</option>
                <option value="PASS">مقبول</option>
                <option value="CONDITIONAL">مقبول بشروط</option>
                <option value="FAIL">مرفوض</option>
              </select>
            </FormField>
            <FormField label="كمية إعادة التشغيل لدى المورّد">
              <input
                type="number"
                min="0"
                step="0.001"
                value={receiptForm.quantityRework}
                onChange={(event) => setReceiptForm({ ...receiptForm, quantityRework: event.target.value })}
                className="ui-input min-h-8 w-full text-xs tabular-nums"
              />
            </FormField>
            <FormField label="ملاحظات الفحص" hint="إلزامية عند الرفض">
              <input
                type="text"
                value={receiptForm.inspectionNotes}
                onChange={(event) => setReceiptForm({ ...receiptForm, inspectionNotes: event.target.value })}
                className="ui-input min-h-8 w-full text-xs"
              />
            </FormField>
            <FormField label="ملاحظات">
              <input
                type="text"
                value={receiptForm.notes}
                onChange={(event) => setReceiptForm({ ...receiptForm, notes: event.target.value })}
                placeholder="حالة الكميات، ملاحظات الفحص..."
                className="ui-input min-h-8 w-full text-xs"
              />
            </FormField>
          </div>

          <p className="text-[11px] text-muted">
            لا يمكن أن يتجاوز مجموع المستلم والمرفوض المتبقي من الكمية المرسلة ({fmtQty(receiptRemaining)}).
          </p>

          {(receiptError || receiptValidation) && (
            <p role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-2.5 py-1.5 text-[11px] font-bold text-danger">
              {receiptError || receiptValidation}
            </p>
          )}
        </form>
      </Modal>

      {/* مودال التفاصيل */}
      <Modal
        open={Boolean(detailId)}
        onClose={closeDetail}
        size="lg"
        title="تفاصيل عقد التشغيل"
        description={detail?.contractNumber ? 'العقد ' + detail.contractNumber : undefined}
        icon={<Eye className="h-4 w-4" />}
        footer={
          <Button variant="secondary" onClick={closeDetail}>
            إغلاق
          </Button>
        }
      >
        {detailLoading ? (
          <LoadingState label="جارٍ تحميل التفاصيل..." compact />
        ) : detailError ? (
          <ErrorState message={detailError} onRetry={() => (detailId ? openDetail(detailId) : undefined)} />
        ) : !detail ? (
          <EmptyState title="لا توجد تفاصيل" description="لم تُرجع الخدمة بيانات لهذا العقد." />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ' + statusMeta(detail.status).cls}>
                {statusMeta(detail.status).icon}
                {statusLabel(detail.status)}
              </span>
              {isOverdueRow(detail) && (
                <span className="inline-flex items-center gap-1 rounded-full border border-danger-border bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
                  <AlertTriangle className="h-3 w-3" /> متأخر عن الموعد
                </span>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-2 text-[11px] md:grid-cols-4">
              <div className="rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">المنتج</dt>
                <dd className="mt-0.5 font-bold text-ink">{detail.productName ?? detail.productId ?? '—'}</dd>
              </div>
              <div className="rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">المورّد</dt>
                <dd className="mt-0.5 font-bold text-ink">{supplierName(detail.supplierId, detail.supplierName)}</dd>
              </div>
              <div className="rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">أمر الإنتاج</dt>
                <dd className="mt-0.5 font-mono font-bold text-ink">{detail.orderNumber ?? '—'}</dd>
              </div>
              <div className="rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">الإجمالي</dt>
                <dd className="mt-0.5 font-bold tabular-nums text-ink">{fmtMoney(detail.totalCost)}</dd>
              </div>
              <div className="col-span-2 rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">فاتورة صرف المواد</dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  {detail.materialIssueNumber ? (
                    <>
                      <span className="font-mono font-bold text-ink">{detail.materialIssueNumber}</span>
                      <span
                        className={
                          'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold ' +
                          materialIssueDisplayMeta(detail).cls
                        }
                      >
                        {materialIssueDisplayMeta(detail).icon}
                        {materialIssueDisplayMeta(detail).label}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted">لا توجد فاتورة صرف بعد — تُنشأ من إجراء «صرف المواد».</span>
                  )}
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">مرسل / مستلم / مرفوض</dt>
                <dd className="mt-0.5 font-bold tabular-nums text-ink">
                  {fmtQty(detail.quantitySent)} / {fmtQty(detail.quantityReceived)} / {fmtQty(detail.quantityRejected)}
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">سعر الوحدة</dt>
                <dd className="mt-0.5 font-bold tabular-nums text-ink">{fmtMoney(detail.unitCost)}</dd>
              </div>
              <div className="rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">تاريخ الإرسال</dt>
                <dd className="mt-0.5 font-bold text-ink">{shortDate(detail.sentDate)}</dd>
              </div>
              <div className="rounded-lg border border-line bg-surface p-2">
                <dt className="text-muted">الإرجاع المتوقع</dt>
                <dd className="mt-0.5 font-bold text-ink">{shortDate(detail.expectedReturnDate)}</dd>
              </div>
            </dl>

            {detail.notes && (
              <p className="rounded-lg border border-line bg-surface-sunken p-2 text-[11px] text-ink-secondary">
                {detail.notes}
              </p>
            )}

            {(String(detail.status) === 'RECEIVED' || String(detail.status) === 'CLOSED') && (
              <div className="rounded-lg border border-line p-2 text-xs">
                <p className="mb-1 font-bold">مطابقة فاتورة المورد</p>
                <p className="mb-1 text-[11px] text-muted">
                  قيمة الخدمة: {fmtMoney((Number(detail.unitCost) || 0) * (Number(detail.quantityReceived) || 0))}
                  {' · '}الدفعة: {(detail as any).lotRef ?? (detail as any).lot_ref ?? '—'}
                  {' · '}الفحص: {(detail as any).qualityResult ?? (detail as any).quality_result ?? '—'}
                  {' · '}إعادة تشغيل: {(detail as any).quantityRework ?? (detail as any).quantity_rework ?? 0}
                  {(detail as any).supplierInvoiceNumber || (detail as any).supplier_invoice_number
                    ? ` · فاتورة ${(detail as any).supplierInvoiceNumber ?? (detail as any).supplier_invoice_number}: ${fmtMoney((detail as any).supplierInvoiceAmount ?? (detail as any).supplier_invoice_amount)} (${(detail as any).invoiceMatchStatus ?? (detail as any).invoice_match_status ?? '—'})`
                    : ' · لا فاتورة مسجلة'}
                </p>
                <div className="flex flex-wrap gap-1">
                  <input value={invoiceForm.invoiceNumber} onChange={(e) => setInvoiceForm({ ...invoiceForm, invoiceNumber: e.target.value })} placeholder="رقم فاتورة المورد" className="rounded border border-line px-1.5 py-1 text-[11px]" />
                  <input type="number" min="0" value={invoiceForm.invoiceAmount} onChange={(e) => setInvoiceForm({ ...invoiceForm, invoiceAmount: e.target.value })} placeholder="قيمة الفاتورة" className="w-28 rounded border border-line px-1.5 py-1 text-[11px]" />
                  <input value={invoiceForm.note} onChange={(e) => setInvoiceForm({ ...invoiceForm, note: e.target.value })} placeholder="مبرر الفرق (عند الانحراف)" className="min-w-[160px] flex-1 rounded border border-line px-1.5 py-1 text-[11px]" />
                  <button type="button" disabled={govBusy || !invoiceForm.invoiceNumber || !invoiceForm.invoiceAmount} onClick={() => matchInvoice(detail.id)} className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">مطابقة</button>
                </div>
              </div>
            )}

            {settlement && (
              <div className="rounded-lg border border-line p-2 text-xs">
                <p className="mb-1 font-bold">تسوية العقد ومطابقة الأرصدة</p>
                <div className="grid grid-cols-2 gap-1 text-[11px] sm:grid-cols-4">
                  {([
                    ['قيمة الخدمة', fmtMoney(settlement.serviceValue)],
                    ['الفاتورة', fmtMoney(settlement.invoiceAmount)],
                    ['فرق الفاتورة', fmtMoney(settlement.invoiceDifference)],
                    ['حالة المطابقة', settlement.invoiceMatchStatus ?? '—'],
                    ['المنتج / اللوط', `${settlement.productName ?? '—'} · ${settlement.lotRef ?? '—'}`],
                    ['فحص الجودة', settlement.qualityResult ?? '—'],
                    ['عهدة مواد', fmtQty(settlement.outstandingMaterials)],
                    ['قيمة العهدة', fmtQty(settlement.outstandingValue)],
                  ] as Array<[string, any]>).map(([label, value]) => (
                    <div key={label} className="rounded border border-line bg-surface px-1.5 py-1">
                      <span className="block text-[9px] text-muted">{label}</span><b>{value}</b>
                    </div>
                  ))}
                </div>
                {settlement.hasOpenCustody && (
                  <div className="mt-1 flex items-center justify-between gap-2 rounded bg-warning-soft px-2 py-1">
                    <span className="text-[10px] font-bold text-warning">توجد مواد تحت عهدة المورّد — تُرجَع للمخزن قبل إغلاق التسوية.</span>
                    <button type="button" onClick={() => void returnMaterials()} className="rounded bg-warning px-2 py-0.5 text-[10px] font-bold text-white">إرجاع المواد</button>
                  </div>
                )}
                {String(settlement.invoiceMatchStatus ?? '').toUpperCase() === 'VARIANCE' && (
                  <p className="mt-1 rounded bg-danger-soft px-2 py-1 text-[10px] font-bold text-danger">فاتورة المورد لا تطابق قيمة الخدمة — راجع الفرق ({fmtMoney(settlement.invoiceDifference)}) قبل الإغلاق.</p>
                )}
                {!settlement.hasOpenCustody && String(detail.status).toUpperCase() === 'RECEIVED' && (
                  <div className="mt-1 flex justify-end">
                    <button type="button" onClick={() => closeContract(detail)} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white">إغلاق التسوية</button>
                  </div>
                )}
              </div>
            )}

            <div>
              <h3 className="mb-1.5 text-xs font-black text-ink-secondary">مواد مرسلة مع العقد</h3>
              <DataTable<SubcontractMaterialRow>
                ariaLabel="مواد عقد التشغيل"
                rows={detail.materials ?? []}
                rowKey={(row) => row.id}
                dense
                emptyTitle="لا توجد مواد مرتبطة بالعقد"
                columns={[
                  {
                    key: 'product',
                    header: 'المادة',
                    render: (row) => row.productName ?? row.productId,
                  },
                  {
                    key: 'sent',
                    header: 'مرسل',
                    align: 'end',
                    width: 90,
                    render: (row) => <span className="tabular-nums">{fmtQty(row.quantitySent)}</span>,
                  },
                  {
                    key: 'returned',
                    header: 'مرتجع',
                    align: 'end',
                    width: 90,
                    render: (row) => <span className="tabular-nums">{fmtQty(row.quantityReturned)}</span>,
                  },
                  {
                    key: 'unit',
                    header: 'الوحدة',
                    width: 80,
                    render: (row) => row.unit ?? '—',
                  },
                  {
                    key: 'custody',
                    header: 'العهدة لدى المورّد',
                    align: 'end',
                    width: 120,
                    render: (row) => {
                      const custody = Math.max(0, (Number(row.quantitySent) || 0) - (Number(row.quantityReturned) || 0));
                      return <span className={custody > 0 ? 'font-bold text-warning tabular-nums' : 'text-success tabular-nums'}>{fmtQty(custody)}</span>;
                    },
                  },
                  {
                    key: 'note',
                    header: 'ملاحظة',
                    render: (row) => row.note ?? '—',
                  },
                ]}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* مودال صرف مواد العقد */}
      <Modal
        open={Boolean(issueTarget)}
        onClose={closeIssue}
        size="md"
        busy={issueSaving}
        title="صرف مواد العقد من المخزن"
        description={
          issueTarget
            ? 'العقد ' +
              (issueTarget.contractNumber ?? '') +
              ' · ' +
              (issueTarget.productName ?? issueTarget.productId ?? '')
            : undefined
        }
        icon={<Warehouse className="h-4 w-4" />}
        footer={
          <>
            <Button variant="ghost" onClick={closeIssue} disabled={issueSaving}>
              إلغاء
            </Button>
            <Button
              variant="primary"
              onClick={submitIssue}
              loading={issueSaving}
              disabled={!issueWarehouseId || Boolean(issueWarehouseError)}
            >
              إنشاء فاتورة الصرف
            </Button>
          </>
        }
      >
        <form onSubmit={submitIssue} className="space-y-3">
          <FormField label="المخزن الذي ستُصرف منه المواد" required>
            <select
              required
              value={issueWarehouseId}
              onChange={(event) => {
                setIssueWarehouseId(event.target.value);
                setIssueError('');
              }}
              className="ui-input min-h-8 w-full text-xs font-semibold"
              aria-label="مخزن صرف مواد العقد"
            >
              <option value="">اختر المخزن</option>
              {issueWarehouses.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name}
                  {warehouse.code ? ' · ' + warehouse.code : ''}
                  {warehouse.isDefault ? ' (افتراضي)' : ''}
                </option>
              ))}
            </select>
          </FormField>

          <p className="rounded-lg border border-line bg-surface-muted p-2 text-[11px] text-ink-secondary">
            ستُنشأ فاتورة صرف مخزنية ببنود مواد العقد (أو منتج العقد بكمية الإرسال عند عدم وجود بنود مواد).
            تُنشأ كمسودة ولا تؤثر على المخزون أو التكلفة حتى ترحيلها من الجدول عبر «ترحيل الصرف».
          </p>

          {issueWarehouseError && (
            <p
              role="alert"
              className="rounded-lg border border-danger-border bg-danger-soft px-2.5 py-1.5 text-[11px] font-bold text-danger"
            >
              {issueWarehouseError}
            </p>
          )}

          {issueError && (
            <p
              role="alert"
              className="rounded-lg border border-danger-border bg-danger-soft px-2.5 py-1.5 text-[11px] font-bold text-danger"
            >
              {issueError}
            </p>
          )}
        </form>
      </Modal>
      <Modal
        open={!!confirmation}
        onClose={() => { if (!confirmationBusy) setConfirmation(null); }}
        title={confirmation?.title || 'تأكيد الإجراء'}
        busy={confirmationBusy}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmation(null)} disabled={confirmationBusy}>إلغاء</Button>
            <Button variant="primary" onClick={confirmPendingAction} loading={confirmationBusy}>
              {confirmation?.confirmLabel || 'تأكيد'}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-ink-secondary">{confirmation?.description}</p>
      </Modal>
    </div>
  );
};

export default SubcontractingPage;
