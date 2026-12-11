import React from 'react';
import { Pencil } from 'lucide-react';
interface PlanWizardStep4ReviewProps {
  selectedPlan: any;
  canManagePlans: boolean;
  openEditPlan: (plan: any) => void;
  moduleDraft: Set<string>;
  modules: any[];
  featureDraft: Set<string>;
  features: any[];
  visiblePageCount: number;
  allPagesCount: number;
  hiddenCount: number;
  featureConfig: any;
  renderPreview: () => React.ReactNode;
}

export const PlanWizardStep4Review: React.FC<PlanWizardStep4ReviewProps> = ({
  selectedPlan,
  canManagePlans,
  openEditPlan,
  moduleDraft,
  modules,
  featureDraft,
  features,
  visiblePageCount,
  allPagesCount,
  hiddenCount,
  featureConfig,
  renderPreview,
}) => {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
          <p className="text-[10.5px] font-bold text-muted">الباقة</p>
          <p className="mt-1 text-[14px] font-black text-ink">{selectedPlan.name}</p>
          <p className="font-mono text-[10px] text-muted" dir="ltr">{selectedPlan.code}</p>
          {canManagePlans && (
            <button
              type="button"
              onClick={() => openEditPlan(selectedPlan)}
              className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] font-bold text-primary hover:underline"
            >
              <Pencil className="h-3 w-3" /> تعديل بيانات الخطة
            </button>
          )}
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
          <p className="text-[10.5px] font-bold text-muted">الوحدات المشمولة</p>
          <p className="mt-1 text-[20px] font-black text-success">{moduleDraft.size}</p>
          <p className="text-[10px] text-muted">من أصل {modules.length} وحدة</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
          <p className="text-[10.5px] font-bold text-muted">المميزات المشمولة</p>
          <p className="mt-1 text-[20px] font-black text-primary">{featureDraft.size}</p>
          <p className="text-[10px] text-muted">من أصل {features.length} ميزة</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
          <p className="text-[10.5px] font-bold text-muted">صفحات موقع المستخدمين</p>
          <p className="mt-1 text-[20px] font-black text-ink">{visiblePageCount}<span className="text-[12px] font-bold text-muted"> / {allPagesCount}</span></p>
          <p className="text-[10px] text-danger">{hiddenCount} مخفية عن الباقة</p>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <p className="mb-2 text-[12px] font-black text-ink">الصفحات المخفية عن هذه الباقة ({hiddenCount})</p>
        {hiddenCount === 0 ? (
          <p className="text-[11.5px] text-muted">لا توجد صفحات مخفية يدويًا — لكن المعاينة أدناه تشمل صفحات المميزات والوحدات غير المشمولة.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {[...featureConfig.hiddenMenus].slice(0, 12).map((path) => (
              <span key={path} className="rounded-full bg-danger-soft px-2.5 py-1 font-mono text-[10px] text-danger" dir="ltr">
                {path}
              </span>
            ))}
            {hiddenCount > 12 && (
              <span className="rounded-full bg-surface-sunken px-2.5 py-1 text-[10px] font-bold text-muted">+{hiddenCount - 12}</span>
            )}
          </div>
        )}
        {(featureConfig.disabledPermissions.size > 0 || featureConfig.featurePerms.size > 0) && (
          <p className="mt-2 text-[11px] font-semibold text-muted">
            قيود صلاحيات دقيقة: {featureConfig.disabledPermissions.size} صلاحية معطلة، {featureConfig.featurePerms.size} صفحة بقيود قدرات.
          </p>
        )}
      </div>

      {renderPreview()}
    </div>
  );
};
