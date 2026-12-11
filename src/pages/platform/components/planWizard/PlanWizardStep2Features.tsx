import React from 'react';
import { Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { EmptyState } from '../../../../components/ui/StateViews';
import { Toggle } from '../PlatformUI';
import type { PlatformFeatureFlag, PlatformPlan } from '../../../../services/domains/platform/platformTypes';

interface PlanWizardStep2FeaturesProps {
  selectedPlan: any;
  featureSearch: string;
  setFeatureSearch: (q: string) => void;
  canManage: boolean;
  openFeatureForm: (feature?: any) => void;
  filteredFeatures: any[];
  featureDraft: Set<string>;
  setFeatureDraft: React.Dispatch<React.SetStateAction<Set<string>>>;
  toggleFeatureEnabled: (feature: any) => Promise<void>;
  setDeleteTarget: (feature: any) => void;
  inputClass: string;
}

export const PlanWizardStep2Features: React.FC<PlanWizardStep2FeaturesProps> = ({
  selectedPlan,
  featureSearch,
  setFeatureSearch,
  canManage,
  openFeatureForm,
  filteredFeatures,
  featureDraft,
  setFeatureDraft,
  toggleFeatureEnabled,
  setDeleteTarget,
  inputClass,
}) => {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-3 shadow-sm">
        <p className="text-[12px] font-semibold text-ink-secondary">
          أضف مميزات جديدة أو عدّل صفحاتها، وفعّل ما تشمله باقة <span className="font-black text-ink">{selectedPlan.name}</span>.
        </p>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              className={`${inputClass} w-44 py-1.5 pr-8 text-[11.5px]`}
              placeholder="بحث في المميزات..."
              value={featureSearch}
              onChange={(event) => setFeatureSearch(event.target.value)}
            />
          </div>
          {canManage && (
            <Button variant="primary" size="sm" leadingIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openFeatureForm()}>
              ميزة جديدة
            </Button>
          )}
        </div>
      </div>

      {filteredFeatures.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface shadow-sm">
          <EmptyState icon={Sparkles} title="لا توجد مميزات" description="أنشئ ميزة جديدة لربطها بصفحات محددة من موقع المستخدمين." />
        </div>
      ) : (
        <div className="space-y-2">
          {filteredFeatures.map((feature) => {
            const inPlan = featureDraft.has(feature.code);
            return (
              <article
                key={feature.id}
                className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 shadow-sm transition ${
                  inPlan ? 'border-success-border bg-success-soft/30' : 'border-line bg-surface'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-bold text-ink">
                    {feature.name}
                    <span className="font-mono text-[9.5px] font-normal text-muted" dir="ltr">{feature.code}</span>
                    {feature.category && (
                      <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[9.5px] font-semibold text-muted">{feature.category}</span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-muted">
                    {feature.description || 'بدون وصف'} — تملك {(feature.pagePaths ?? []).length} صفحة
                    {feature.minPlanTier ? ` — حد أدنى: ${feature.minPlanTier}` : ''}
                  </p>
                  {(feature.pagePaths ?? []).length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {(feature.pagePaths ?? []).slice(0, 5).map((path: string) => (
                        <span key={path} className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-[9px] text-primary" dir="ltr">{path}</span>
                      ))}
                      {(feature.pagePaths ?? []).length > 5 && (
                        <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[9px] font-semibold text-muted">+{(feature.pagePaths ?? []).length - 5}</span>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[10.5px] font-bold text-ink-secondary">
                    <input
                      type="checkbox"
                      checked={inPlan}
                      disabled={!canManage}
                      onChange={(event) =>
                        setFeatureDraft((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(feature.code);
                          else next.delete(feature.code);
                          return next;
                        })
                      }
                      className="h-4 w-4 accent-success disabled:opacity-40"
                    />
                    ضمن الخطة
                  </label>
                  <Toggle
                    checked={feature.isEnabled}
                    disabled={!canManage}
                    onChange={() => void toggleFeatureEnabled(feature)}
                    label="مفعّلة"
                  />
                  {canManage && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openFeatureForm(feature)}
                        className="rounded p-1.5 text-muted hover:bg-accent-soft hover:text-primary"
                        title="تعديل الميزة وصفحاتها"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(feature)}
                        className="rounded p-1.5 text-muted hover:bg-danger-soft hover:text-danger"
                        title="حذف الميزة"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
