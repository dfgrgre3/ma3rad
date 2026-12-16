import React from 'react';
import { Building2, Eye, Rocket, Save } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { getActivityRows } from '../../../../config/activityCatalog';
import { getCentralDataSourceState } from '../../../../hooks/platform/useCentralDataSource';
import type { PlatformTenant } from '../../../../services/domains/platform/platformTypes';
import type { FullScanProgress } from '../../../../services/domains/platform/FullCatalogScannerService';

interface Props {
  tenants: PlatformTenant[];
  scopeTenantId: string;
  scopeDirty: boolean;
  scanning: boolean;
  scanProgress: FullScanProgress | null;
  canUndo: boolean;
  canRedo: boolean;
  showLivePreview: boolean;
  showVersions: boolean;
  onScopeChange: (nextScope: string) => void;
  onResetScope: () => void | Promise<void>;
  onFullScan: () => void | Promise<void>;
  onDiscover: () => void | Promise<void>;
  onSave: () => void | Promise<void>;
  onUndo: () => void;
  onRedo: () => void;
  onToggleLivePreview: () => void;
  onToggleVersions: () => void;
}

export const ScopeToolbar: React.FC<Props> = ({
  tenants,
  scopeTenantId,
  scopeDirty,
  scanning,
  scanProgress,
  canUndo,
  canRedo,
  showLivePreview,
  showVersions,
  onScopeChange,
  onResetScope,
  onFullScan,
  onDiscover,
  onSave,
  onUndo,
  onRedo,
  onToggleLivePreview,
  onToggleVersions,
}) => (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <Building2 className="h-4 w-4 text-primary" />
              <span className="text-xs font-bold text-ink">نطاق التطبيق:</span>
              <select
                value={scopeTenantId}
                onChange={(e) => onScopeChange(e.target.value)}
                className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs font-semibold text-ink focus:outline-none"
              >
                <option value="GLOBAL">عام — جميع المشتركين (Global)</option>
                <optgroup label="نشاط تجاري">
                  {getActivityRows().map((activity) => (
                    <option key={activity.id} value={`activity:${activity.id}`}>
                      نشاط: {activity.label} ({activity.id})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="عملاء محددون">
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    عميل محدد: {t.name} ({t.code})
                  </option>
                ))}
                </optgroup>
              </select>
            </div>
            <div className="max-w-md text-[11px] leading-5 text-muted">
              أولوية التطبيق: الإعداد العام ← نشاط النشاط التجاري ← تجاوز العميل المحدد.
              {scopeDirty ? ' لديك تغييرات غير محفوظة مركزيًا في النطاق الحالي.' : ''}
            </div>
            <div className="flex flex-wrap gap-2">
              {scopeTenantId !== 'GLOBAL' && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={onResetScope}
                >
                  إعادة ضبط النطاق
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<Rocket className="h-3.5 w-3.5" />}
                disabled={scanning}
                onClick={onFullScan}
              >
                {scanning && scanProgress?.phase === 'page'
                  ? `جارٍ المسح ${scanProgress.current}/${scanProgress.total}...`
                  : 'مسح شامل لكل الصفحات'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<Eye className="h-3.5 w-3.5" />}
                onClick={onDiscover}
              >
                اكتشاف تلقائي لكل الأزرار والنصوص
              </Button>
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<Save className="h-3.5 w-3.5" />}
                onClick={onSave}
              >
                حفظ كافة التعديلات
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!canUndo}
                onClick={onUndo}
                title="تراجع (Ctrl+Z)"
              >
                تراجع
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!canRedo}
                onClick={onRedo}
                title="إعادة (Ctrl+Y)"
              >
                إعادة
              </Button>
              <Button
                variant={showLivePreview ? 'primary' : 'secondary'}
                size="sm"
                onClick={onToggleLivePreview}
                title="معاينة حية للتغييرات"
              >
                معاينة حية
              </Button>
              {getCentralDataSourceState().active && (
                <Button
                  variant={showVersions ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={onToggleVersions}
                  title="سجل الإصدارات المركزي والاستعادة"
                >
                  الإصدارات
                </Button>
              )}
            </div>
          </div>
);
