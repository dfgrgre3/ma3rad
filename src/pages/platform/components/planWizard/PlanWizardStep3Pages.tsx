import React from 'react';
import { Settings2 } from 'lucide-react';
import type { TenantPage, TenantPageGroup } from '../../../../config/tenantPageCatalog';
import { expandPermissionCodes, permissionsForPagePath } from '../access/pageAccessRules';
import type { TenantFeatureConfigDraft } from '../access/featureConfigDraft';

interface PlanWizardStep3PagesProps {
  planName: string;
  allPages: TenantPage[];
  pageGroups: TenantPageGroup[];
  featureConfig: TenantFeatureConfigDraft;
  draftLoaded: boolean;
  canManage: boolean;
  centralActive: boolean;
  onFeatureConfigChange: (updater: (current: TenantFeatureConfigDraft) => TenantFeatureConfigDraft) => void;
  onOpenPagePermissions: (page: TenantPage) => void;
}

export const PlanWizardStep3Pages: React.FC<PlanWizardStep3PagesProps> = ({
  planName,
  allPages,
  pageGroups,
  featureConfig,
  draftLoaded,
  canManage,
  centralActive,
  onFeatureConfigChange,
  onOpenPagePermissions,
}) => {
  const hiddenCount = featureConfig.hiddenMenus.size;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-4 py-3 shadow-sm">
        <p className="text-[12px] font-semibold text-ink-secondary">
          كل صفحات موقع المستخدمين ({allPages.length}) — بدّل أي صفحة لإخفائها عن مشتركي باقة{' '}
          <span className="font-black text-ink">{planName}</span>، أي صفحة لضبط صلاحياتها الدقيقة.
        </p>
        <div className="flex items-center gap-2 text-[10.5px] font-bold">
          <span className="rounded-full bg-success-soft px-2.5 py-1 text-success">{allPages.length - hiddenCount} ظاهرة</span>
          <span className="rounded-full bg-danger-soft px-2.5 py-1 text-danger">{hiddenCount} مخفية</span>
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => onFeatureConfigChange((current) => ({ ...current, hiddenMenus: new Set() }))}
              className="rounded-full bg-surface-sunken px-2.5 py-1 text-ink-secondary hover:bg-surface-sunken"
            >
              إظهار الكل
            </button>
          )}
        </div>
      </div>

      {!draftLoaded ? (
        <div className="rounded-xl border border-line bg-surface py-10 text-center text-sm font-semibold text-muted">جارٍ تحميل إعدادات الصفحات...</div>
      ) : (
        pageGroups.map((group) => (
          <div key={group.id} className="rounded-xl border border-line bg-surface shadow-sm">
            <div className="flex items-center justify-between border-b border-line bg-surface-muted px-4 py-2">
              <p className="text-[12px] font-black text-ink">{group.label}</p>
              <span className="text-[10px] font-semibold text-muted">
                {group.pages.filter((page) => featureConfig.hiddenMenus.has(page.path)).length}/{group.pages.length} مخفية
              </span>
            </div>
            <div className="grid gap-1 p-2 sm:grid-cols-2 xl:grid-cols-3">
              {group.pages.map((page) => {
                const hidden = featureConfig.hiddenMenus.has(page.path);
                const hasPerms =
                  featureConfig.featurePerms.has(page.path) ||
                  permissionsForPagePath(page.path).some((permission) =>
                    expandPermissionCodes(permission.code).some((code) => featureConfig.disabledPermissions.has(code))
                  );
                return (
                  <div
                    key={page.path}
                    className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 transition ${
                      hidden ? 'border-danger-border bg-danger-soft/40' : 'border-line hover:bg-surface-muted'
                    }`}
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className={`block truncate text-[11.5px] font-semibold ${hidden ? 'text-danger line-through' : 'text-ink'}`}>
                          {page.label}
                        </span>
                        <span className="block truncate font-mono text-[9.5px] text-muted" dir="ltr">{page.path}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={!hidden}
                        disabled={!canManage}
                        onChange={(event) =>
                          onFeatureConfigChange((current) => {
                            const hiddenMenus = new Set(current.hiddenMenus);
                            if (event.target.checked) hiddenMenus.delete(page.path);
                            else hiddenMenus.add(page.path);
                            return { ...current, hiddenMenus };
                          })
                        }
                        className="h-3.5 w-3.5 shrink-0 accent-success disabled:opacity-40"
                        aria-label={`إظهار ${page.label}`}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => onOpenPagePermissions(page)}
                      disabled={!canManage}
                      className={`shrink-0 rounded p-1 transition disabled:opacity-40 ${
                        hasPerms ? 'bg-accent-soft text-primary' : 'text-muted hover:bg-accent-soft hover:text-primary'
                      }`}
                      title="صلاحيات الصفحة الدقيقة"
                      aria-label={`صلاحيات ${page.label}`}
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
      <p className="text-[11px] font-semibold text-muted">
        ملاحظة: إخفاء الصفحات يُطبَّق عبر إعدادات الخطة في التكوين الموقّع الذي تستهلكه تطبيقات العملاء — الصفحات المخفية لا تظهر في القوائم ولا يمكن فتحها مباشرة. زر الترس يفتح صلاحيات الصفحة الدقيقة (عرض فقط / تعديل / حذف / تصدير / صلاحيات معطلة).{' '}
        {!centralActive && 'في الوضع المحلي تُحفظ الإعدادات محلياً ولا تُفرض على تطبيقات العملاء — الإلزام الفعلي يتم عبر السيرفر المركزي.'}
      </p>
    </div>
  );
};
