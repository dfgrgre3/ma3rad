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

const DISMISS_KEY = 'ceramisys.dashboard.gettingStarted.dismissed';

type StepStatus = 'done' | 'todo' | 'unavailable';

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
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [steps, setSteps] = useState<GettingStartedStep[] | null>(null);

  const loadSteps = useCallback(async () => {
    const check = async (
      targets: string[],
      probe: () => Promise<boolean>,
    ): Promise<GettingStartedStep | null> => {
      const to = targets.find((path) => canAccess(path) && !isActivityPathHidden(path, businessType));
      if (!to) return null;
      try {
        const done = await probe();
        return { id: to, label: '', detail: '', icon: Package, targets: [to], status: done ? 'done' : 'todo' };
      } catch {
        return null;
      }
    };

    const [products, customers, sales] = await Promise.all([
      check(['/products'], async () => (await new ProductService().getProductStatsAsync()).totalProducts > 0),
      check(['/customers'], async () => (await new CustomerService().getCustomersPage('', 1, 1)).totalItems > 0),
      check(['/pos', '/sales'], async () => (await new SalesService().getStatsAsync()).count > 0),
    ]);

    const meta: Record<string, { label: string; detail: string; icon: GettingStartedStep['icon'] }> = {
      '/products': { label: 'أضف أول منتج أو خدمة', detail: 'الأصناف التي ستبيعها أو تقدمها', icon: Package },
      '/customers': { label: 'أضف أول عميل', detail: 'حتى تتمكن من إصدار الفواتير وإدارة الذمم', icon: Users },
      '/pos': { label: 'سجّل أول فاتورة بيع', detail: 'من نقطة البيع مباشرة وبضعة نقرات', icon: ReceiptText },
      '/sales': { label: 'سجّل أول فاتورة بيع', detail: 'من شاشة فواتير المبيعات', icon: ReceiptText },
    };

    const resolved = [products, customers, sales]
      .filter((step): step is GettingStartedStep => step !== null)
      .map((step) => ({ ...step, ...meta[step.targets[0]] }));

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
      aria-label="خطوات البدء السريع"
      className="relative overflow-hidden rounded-xl border border-[#c7e0f4] bg-[#f4faff] p-3.5 dark:border-[#2d4a63] dark:bg-[#1d2a36]"
    >
      <div className="absolute inset-y-0 right-0 w-1 bg-[#0078d4]" aria-hidden="true" />
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-extrabold text-[#1b1b1b] dark:text-[#f0f0f0]">
          <Rocket className="h-4 w-4 text-[#0078d4]" aria-hidden="true" />
          خطوات البدء السريع
          <span className="rounded-full bg-[#0078d4]/10 px-2 py-0.5 text-[10px] font-bold text-[#0078d4]">
            أنجزت {doneCount} من {steps.length}
          </span>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="إخفاء خطوات البدء"
          className="rounded-md p-1 text-[#767676] transition hover:bg-black/5 hover:text-[#1b1b1b] dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {steps.map((step) => {
          const Icon = step.icon;
          const isDone = step.status === 'done';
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
                  {step.label}
                </span>
                <span className="block truncate text-[10px] text-[#767676] dark:text-[#a6a6a6]">{step.detail}</span>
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
