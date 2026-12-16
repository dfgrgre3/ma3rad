import React from 'react';
import { LayoutGrid } from 'lucide-react';
import { EmptyState, Toggle } from '../PlatformUI';
import type { TenantPage } from '../../../../config/tenantPageCatalog';
import type { CatalogModule } from '../../PlatformPlanWizardPage/shared';

interface PlanWizardStep1ModulesProps {
  selectedPlanName: string;
  modules: CatalogModule[];
  moduleDraft: Set<string>;
  pagesByModuleCode: Map<string, TenantPage[]>;
  hiddenPages: Set<string>;
  onModuleChange: (code: string, enabled: boolean) => void;
}

export const PlanWizardStep1Modules: React.FC<PlanWizardStep1ModulesProps> = ({
  selectedPlanName,
  modules,
  moduleDraft,
  pagesByModuleCode,
  hiddenPages,
  onModuleChange,
}) => (
  <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-3 shadow-sm">
      <p className="text-[12px] font-semibold text-ink-secondary">
        الباقة الحالية: <span className="font-black text-ink">{selectedPlanName}</span> — فعّل الوحدات التي تشملها الباقة، وكل وحدة تعرض صفحاتها داخل تطبيق العميل.
      </p>
      <span className="shrink-0 rounded-full bg-success-soft px-2.5 py-1 text-[10.5px] font-bold text-success">
        {moduleDraft.size}/{modules.length} وحدة مفعّلة
      </span>
    </div>
    {modules.length === 0 ? (
      <EmptyState icon={<LayoutGrid className="h-5 w-5" />} title="لا توجد وحدات معرفة" />
    ) : (
      <div className="grid gap-2 sm:grid-cols-2">
        {modules.map((module) => {
          const checked = moduleDraft.has(module.code);
          const ownedPages = pagesByModuleCode.get(module.code) ?? [];
          return (
            <details
              key={module.id || module.code}
              className={`group rounded-xl border transition ${checked ? 'border-success-border bg-success-soft/30' : 'border-line bg-surface opacity-80'}`}
            >
              <summary className="flex cursor-pointer list-none items-start justify-between gap-2 p-3 [&::-webkit-details-marker]:hidden">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-bold text-ink">
                    {module.name}
                    <span className="font-mono text-[9.5px] font-normal text-muted" dir="ltr">{module.code}</span>
                    {!module.isEnabled && <span className="rounded-full bg-danger-soft px-1.5 py-0.5 text-[9px] font-bold text-danger">الوحدة معطلة globally</span>}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-muted">{module.description || 'بدون وصف'}</p>
                  <p className="mt-1 text-[10px] font-semibold text-muted">
                    {ownedPages.length > 0 ? `${ownedPages.length} صفحة في التطبيق` : 'لا صفحات مرتبطة'}
                  </p>
                </div>
                <span onClick={(event) => event.stopPropagation()}>
                  <Toggle checked={checked} onChange={(enabled) => onModuleChange(module.code, enabled)} label={module.name} />
                </span>
              </summary>
              {ownedPages.length > 0 && (
                <div className="border-t border-line px-3 py-2">
                  <p className="mb-1.5 text-[10px] font-bold text-muted">صفحات هذه الوحدة في موقع المستخدمين:</p>
                  <div className="flex flex-wrap gap-1">
                    {ownedPages.map((page) => (
                      <span
                        key={page.path}
                        title={page.path}
                        className={`rounded-full px-2 py-0.5 text-[9.5px] font-semibold ${
                          hiddenPages.has(page.path) ? 'bg-danger-soft text-danger line-through' : 'bg-surface-sunken text-ink-secondary'
                        }`}
                      >
                        {page.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </details>
          );
        })}
      </div>
    )}
  </div>
);
