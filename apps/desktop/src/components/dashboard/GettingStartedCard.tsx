import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Package, ReceiptText, Rocket, Users, X } from 'lucide-react';
import { useDashboardRefresh } from '../../contexts/DashboardRefreshContext';
import { useRouteAccess } from '../../hooks/domains/auth/useRouteAccess';
import { isActivityPathHidden } from '../../config/activityPageVisibility';
import { getEffectiveBusinessType } from '../../services/domains/config/BusinessTypeService';
import { ProductService } from '../../services/domains/products/ProductService';
import { CustomerService } from '../../services/domains/customers/CustomerService';
import { SalesService } from '../../services/domains/sales/SalesService';
import { SupplierService } from '../../services/domains/suppliers/SupplierService';
import { ManufacturingService } from '../../services/domains/manufacturing/ManufacturingService';
import { RestaurantService } from '../../services/domains/restaurant/RestaurantService';
import { useActivityElements } from '../../hooks/domains/config/useActivityUi';
import { useBusinessProfileMeta } from '../../hooks/domains/config/useBusinessTerm';

const DISMISS_KEY = 'ceramisys.dashboard.gettingStarted.dismissed';

interface StepMeta {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  detail: string;
  labelKey: string;
  detailKey: string;
  customLabel?: (name: string) => string;
  customDetail?: (name: string) => string;
}

const STEP_META: Record<string, StepMeta> = {
  '/products': {
    icon: Package,
    label: 'أضف أول منتج أو خدمة',
    detail: 'الأصناف التي ستبيعها أو تقدمها',
    labelKey: 'getting-step-products',
    detailKey: 'getting-step-products-detail',
    customLabel: (name) => `أضف أول صنف أو خدمة في ${name}`,
    customDetail: (name) => `الأصناف والخدمات التي سيقدمها ${name}`,
  },
  '/customers': {
    icon: Users,
    label: 'أضف أول عميل',
    detail: 'حتى تتمكن من إصدار الفواتير وإدارة الذمم',
    labelKey: 'getting-step-customers',
    detailKey: 'getting-step-customers-detail',
    customLabel: (name) => `أضف أول عميل في ${name}`,
    customDetail: (name) => `حتى تتمكن من إصدار فواتير ${name} ومتابعة التحصيل`,
  },
  '/pos': {
    icon: ReceiptText,
    label: 'سجّل أول فاتورة بيع',
    detail: 'من نقطة البيع مباشرة وبضعة نقرات',
    labelKey: 'getting-step-pos',
    detailKey: 'getting-step-pos-detail',
    customLabel: (name) => `سجّل أول عملية بيع في ${name}`,
    customDetail: (name) => `من شاشة البيع أو الكاشير في ${name} مباشرة`,
  },
  '/sales': {
    icon: ReceiptText,
    label: 'سجّل أول فاتورة بيع',
    detail: 'من شاشة فواتير المبيعات',
    labelKey: 'getting-step-sales',
    detailKey: 'getting-step-sales-detail',
    customLabel: (name) => `سجّل أول فاتورة بيع في ${name}`,
    customDetail: (name) => `من شاشة فواتير مبيعات ${name}`,
  },
  '/suppliers': {
    icon: Package,
    label: 'أضف أول مورد',
    detail: 'لتوريد المشتريات من الموردين',
    labelKey: 'getting-step-suppliers',
    detailKey: 'getting-step-suppliers-detail',
    customLabel: (name) => `أضف أول مورد في ${name}`,
    customDetail: (name) => `لتوريد مشتريات ${name} من الموردين`,
  },
  '/manufacturing': {
    icon: ReceiptText,
    label: 'أنشئ أول أمر إنتاج',
    detail: 'من شاشة أوامر الإنتاج',
    labelKey: 'getting-step-production',
    detailKey: 'getting-step-production-detail',
    customLabel: (name) => `أنشئ أول أمر إنتاج في ${name}`,
    customDetail: (name) => `من شاشة الإنتاج في ${name}`,
  },
  '/restaurant': {
    icon: ReceiptText,
    label: 'سجّل أول طلب مطعم',
    detail: 'من كاشير المطعم أو طلب جديد',
    labelKey: 'getting-step-restaurant',
    detailKey: 'getting-step-restaurant-detail',
    customLabel: (name) => `سجّل أول طلب في ${name}`,
    customDetail: (name) => `من كاشير ${name} أو طلب جديد`,
  },
};

type StepStatus = 'done' | 'todo' | 'unavailable';

/** فحص «تمت الخطوة» لكل نوع خطوة — يعزل فشل الصلاحية عن باقي الخطوات. */
const STEP_PROBES: Record<string, () => Promise<boolean>> = {
  products: async () => (await new ProductService().getProductStatsAsync()).totalProducts > 0,
  customers: async () => (await new CustomerService().getCustomersPage('', 1, 1)).totalItems > 0,
  sales: async () => (await new SalesService().getStatsAsync()).count > 0,
  suppliers: async () => (await new SupplierService().getAllSuppliersAsync()).length > 0,
  production: async () => new ManufacturingService().getProductionOrders().length > 0,
  restaurant: async () => new RestaurantService().getOrders({ status: 'ALL', limit: 1 }).length > 0,
};

interface StepPlan {
  targets: string[];
  probe: string;
}

/**
 * خطوات البدء حسب النشاط: كل نشاط يعرض ثلاث خطوات تناسب تشغيله —
 * المعرض: منتج + عميل + بيع، المصنع: خامات + مورد + أمر إنتاج،
 * المطعم: صنف منيو + ضيف + طلب، وغيره: المسار الافتراضي.
 */
const ACTIVITY_STEP_PLANS: Record<string, StepPlan[]> = {
  manufacturing: [
    { targets: ['/products'], probe: 'products' },
    { targets: ['/suppliers'], probe: 'suppliers' },
    { targets: ['/manufacturing'], probe: 'production' },
  ],
  restaurant: [
    { targets: ['/products'], probe: 'products' },
    { targets: ['/customers'], probe: 'customers' },
    { targets: ['/restaurant'], probe: 'restaurant' },
  ],
};

const DEFAULT_STEP_PLANS: StepPlan[] = [
  { targets: ['/products'], probe: 'products' },
  { targets: ['/customers'], probe: 'customers' },
  { targets: ['/pos', '/sales'], probe: 'sales' },
];

interface GettingStartedStep {
  id: string;
  label: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  /** First accessible target wins; the step is hidden when none is reachable. */
  targets: string[];
  status: StepStatus;
}

/**
 * بطاقة «خطوات البدء السريع»: تظهر فقط للمستخدم الجديد الذي لم يستكمل
 * الأساسيات (منتج + عميل + أول فاتورة)، وتختفي تلقائيًا عند اكتمالها أو
 * عند إغلاقها يدويًا. كل فحص معزول بـ try/catch حتى لا يكسر صلاحية ناقصة
 * باقي المؤشرات.
 */
export const GettingStartedCard: React.FC = () => {
  const refreshToken = useDashboardRefresh()?.refreshToken;
  const canAccess = useRouteAccess();
  const businessType = getEffectiveBusinessType();
  const ui = useActivityElements('/dashboard');
  const profileMeta = useBusinessProfileMeta();
  const isCustom = profileMeta.businessType === 'custom';
  const activityName = profileMeta.label;
  const t = (id: string, fallback: string, customText?: (name: string) => string) =>
    isCustom && customText ? customText(activityName) : ui[id]?.label ?? fallback;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [steps, setSteps] = useState<GettingStartedStep[] | null>(null);

  const loadSteps = useCallback(async () => {
    const plans = ACTIVITY_STEP_PLANS[businessType] ?? DEFAULT_STEP_PLANS;
    const check = async (plan: StepPlan): Promise<GettingStartedStep | null> => {
      const to = plan.targets.find((path) => canAccess(path) && !isActivityPathHidden(path, businessType));
      const probe = STEP_PROBES[plan.probe];
      if (!to || !probe) return null;
      try {
        const done = await probe();
        return { id: to, label: '', detail: '', icon: STEP_META[to]?.icon ?? Package, targets: [to], status: done ? 'done' : 'todo' };
      } catch {
        return null;
      }
    };

    const resolved = (await Promise.all(plans.map(check)))
      .filter((step): step is GettingStartedStep => step !== null);

    setSteps(resolved);
  }, [canAccess, businessType]);

  useEffect(() => {
    void loadSteps();
  }, [refreshToken, loadSteps]);

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // التخزين غير متاح — الإخفاء يبقى للجلسة الحالية فقط.
    }
  };

  if (dismissed || !steps) return null;

  const todoSteps = steps.filter((step) => step.status === 'todo');
  const doneCount = steps.length - todoSteps.length;
  if (steps.length === 0 || todoSteps.length === 0) return null;

  return (
    <section
      aria-label={t('getting-started-aria', 'خطوات البدء السريع', (name) => `خطوات بدء ${name}`)}
      className="relative overflow-hidden rounded-xl border border-[#c7e0f4] bg-[#f4faff] p-3.5 dark:border-[#2d4a63] dark:bg-[#1d2a36]"
    >
      <div className="absolute inset-y-0 right-0 w-1 bg-[#0078d4]" aria-hidden="true" />
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">
          <Rocket className="h-4 w-4 text-[#0078d4]" aria-hidden="true" />
          {t('getting-started-title', 'خطوات البدء السريع', (name) => `خطوات بدء ${name}`)}
          <span className="rounded-full bg-[#0078d4]/10 px-2 py-0.5 text-[10px] font-bold text-[#0078d4]">
            {t('getting-started-progress', 'أنجزت {done} من {total}').replace('{done}', String(doneCount)).replace('{total}', String(steps.length))}
          </span>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('getting-started-dismiss', 'إخفاء خطوات البدء', (name) => `إخفاء خطوات بدء ${name}`)}
          className="rounded-md p-1 text-[#767676] transition hover:bg-black/5 hover:text-[#1b1b1b] dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {steps.map((step) => {
          const Icon = step.icon;
          const isDone = step.status === 'done';
          const meta = STEP_META[step.targets[0]];
          const stepLabel = meta
            ? t(meta.labelKey, meta.label, meta.customLabel)
            : step.label;
          const stepDetail = meta
            ? t(meta.detailKey, meta.detail, meta.customDetail)
            : step.detail;
          const inner = (
            <>
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                  isDone ? 'bg-[#dff6e3] text-[#107c10] dark:bg-[#1e3d24] dark:text-[#6cc36c]' : 'bg-[#0078d4]/10 text-[#0078d4]'
                }`}
              >
                {isDone ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Icon className="h-4 w-4" aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[12px] font-bold ${isDone ? 'text-[#767676] line-through dark:text-[#a6a6a6]' : 'text-[#1b1b1b] dark:text-[#f0f0f0]'}`}>
                  {stepLabel}
                </span>
                <span className="block truncate text-[10px] text-[#767676] dark:text-[#a6a6a6]">{stepDetail}</span>
              </span>
            </>
          );
          const className = `flex items-center gap-2.5 rounded-lg border px-3 py-2.5 transition ${
            isDone
              ? 'border-[#d9d9d9] bg-surface/60 dark:border-[#3d3d3d] dark:bg-[#252525]'
              : 'border-[#bcd8f0] bg-surface hover:border-[#0078d4] dark:border-[#33506b] dark:bg-[#242e38] dark:hover:border-[#0078d4]'
          }`;
          return isDone ? (
            <div key={step.id} className={className}>{inner}</div>
          ) : (
            <Link key={step.id} to={step.targets[0]} className={className}>{inner}</Link>
          );
        })}
      </div>
    </section>
  );
};

export default GettingStartedCard;
