import React from 'react';
import { Copy, Layers3, Pencil, Plus, Star } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { EmptyState, StatusBadge, formatMoney } from '../PlatformUI';
import type { CatalogPlan } from '../../PlatformPlanWizardPage/shared';

interface PlanWizardStep0SelectPlanProps {
  plans: CatalogPlan[];
  selectedPlan: CatalogPlan | null;
  selectedPlanId: string | null;
  canManage: boolean;
  canManagePlans: boolean;
  onSelectPlan: (plan: CatalogPlan) => void | Promise<void>;
  onOpenCopy: () => void;
  onOpenCreatePlan: () => void;
  onOpenEditPlan: (plan: CatalogPlan) => void;
}

export const PlanWizardStep0SelectPlan: React.FC<PlanWizardStep0SelectPlanProps> = ({
  plans,
  selectedPlan,
  selectedPlanId,
  canManage,
  canManagePlans,
  onSelectPlan,
  onOpenCopy,
  onOpenCreatePlan,
  onOpenEditPlan,
}) => (
  <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-3 shadow-sm">
      <p className="text-[12px] font-semibold text-ink-secondary">
        اختر الباقة التي تريد بناء صفحاتها ومميزاتها — الخطوات التالية تعدّل محتواها فقط، لا أسعارها.
      </p>
      <div className="flex items-center gap-2">
        {canManage && selectedPlan && (
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<Copy className="h-3.5 w-3.5" />}
            onClick={onOpenCopy}
          >
            نسخ من باقة أخرى
          </Button>
        )}
        {canManagePlans && (
          <Button variant="primary" size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={onOpenCreatePlan}>
            خطة جديدة
          </Button>
        )}
      </div>
    </div>

    {plans.length === 0 ? (
      <div className="rounded-xl border border-line bg-surface shadow-sm">
        <EmptyState icon={<Layers3 className="h-5 w-5" />} title="لا توجد خطط" description="أنشئ خطة اشتراك أولاً من زر «خطة جديدة»." />
      </div>
    ) : (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {plans.map((plan) => {
          const active = plan.id === selectedPlanId;
          return (
            <div
              key={plan.id}
              role="button"
              tabIndex={0}
              onClick={() => void onSelectPlan(plan)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  void onSelectPlan(plan);
                }
              }}
              className={`cursor-pointer rounded-xl border p-4 text-right shadow-sm transition ${
                active ? 'border-success bg-success-soft/50 ring-1 ring-success' : 'border-line bg-surface hover:border-line-strong'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-[13px] font-black text-ink">
                    {plan.name}
                    {plan.isDefault && <Star className="h-3.5 w-3.5 shrink-0 fill-warning text-warning" />}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted" dir="ltr">{plan.code}</p>
                </div>
                <div className="flex items-center gap-1">
                  <StatusBadge value={plan.isActive ? 'ACTIVE' : 'CANCELLED'} label={plan.isActive ? 'نشطة' : 'معطلة'} />
                  {canManagePlans && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenEditPlan(plan);
                      }}
                      className="rounded p-1 text-muted hover:bg-accent-soft hover:text-primary"
                      title="تعديل بيانات الخطة"
                      aria-label={`تعديل ${plan.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-2 text-[16px] font-black text-ink">{formatMoney(plan.price, plan.currency)}</p>
              <p className="mt-2 flex flex-wrap gap-1 text-[10px] font-semibold text-muted">
                <span className="rounded-full bg-surface-sunken px-2 py-0.5">{plan.includedModules.length} وحدة</span>
                <span className="rounded-full bg-surface-sunken px-2 py-0.5">{plan.features.length} ميزة</span>
                <span className="rounded-full bg-surface-sunken px-2 py-0.5">{plan.subscriberCount} مشترك</span>
              </p>
            </div>
          );
        })}
      </div>
    )}
  </div>
);
