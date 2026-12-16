import React from 'react';
import { PauseCircle, Rocket } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { PlatformTenant } from '../../../../services/domains/platform/platformTypes';
import type { TenantUpdatePolicy, UpdateChannel } from '../../../../services/domains/platform/PlatformControlOverridesService';

interface TenantUpdatePolicyCardProps {
  tenant: PlatformTenant;
  policy: TenantUpdatePolicy;
  versionDrafts: Record<string, string>;
  setVersionDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  updateTenantPolicy: (tenant: PlatformTenant, patch: Partial<TenantUpdatePolicy>) => Promise<void> | void;
}

export const TenantUpdatePolicyCard: React.FC<TenantUpdatePolicyCardProps> = ({
  tenant,
  policy,
  versionDrafts,
  setVersionDrafts,
  updateTenantPolicy,
}) => {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-sunken p-3">
      <div className="min-w-0">
        <p className="text-xs font-black text-ink">
          {tenant.name} <span className="font-mono text-[10px] text-muted">({tenant.code})</span>
        </p>
        <p className="text-[11px] text-muted">
          الإصدار المستهدف: <span className="font-mono font-bold text-ink">{policy.targetVersion}</span>
          {policy.forceUpdatePending && (
            <span className="mr-2 rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-bold text-warning">
              تحديث إجباري معلق
            </span>
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={policy.channel}
          onChange={(e) =>
            updateTenantPolicy(tenant, { channel: e.target.value as UpdateChannel })
          }
          className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-bold text-ink"
        >
          <option value="STABLE">مستقر (Stable)</option>
          <option value="BETA">تجريبي (Beta)</option>
          <option value="ALPHA">ألفا (Alpha)</option>
          <option value="PINNED">مثبت (Pinned)</option>
        </select>

        <input
          type="text"
          value={versionDrafts[tenant.id] ?? policy.targetVersion}
          onChange={(e) =>
            setVersionDrafts((prev) => ({ ...prev, [tenant.id]: e.target.value }))
          }
          onBlur={() => {
            const draft = versionDrafts[tenant.id];
            if (draft === undefined) return;
            setVersionDrafts((prev) => {
              const next = { ...prev };
              delete next[tenant.id];
              return next;
            });
            if (draft !== policy.targetVersion) {
              void updateTenantPolicy(tenant, { targetVersion: draft });
            }
          }}
          className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-xs font-bold text-ink"
          placeholder="v2.4.0"
        />
        <input
          type="text"
          value={policy.minVersion ?? ''}
          onChange={(e) =>
            updateTenantPolicy(tenant, { minVersion: e.target.value || undefined })
          }
          className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-xs font-bold text-ink"
          placeholder="الحد الأدنى"
        />
        <input
          type="text"
          value={policy.maxVersion ?? ''}
          onChange={(e) =>
            updateTenantPolicy(tenant, { maxVersion: e.target.value || undefined })
          }
          className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-xs font-bold text-ink"
          placeholder="الحد الأقصى"
        />

        <Button
          variant={policy.freezeUpdates ? 'danger' : 'secondary'}
          size="sm"
          leadingIcon={<PauseCircle className="h-3.5 w-3.5" />}
          onClick={() =>
            updateTenantPolicy(tenant, { freezeUpdates: !policy.freezeUpdates })
          }
        >
          {policy.freezeUpdates ? 'التحديثات مجمدة' : 'تجميد التحديثات'}
        </Button>

        <Button
          variant="primary"
          size="sm"
          leadingIcon={<Rocket className="h-3.5 w-3.5" />}
          onClick={() =>
            updateTenantPolicy(tenant, {
              forceUpdatePending: true,
              freezeUpdates: false,
            })
          }
        >
          فرض تحديث فوري
        </Button>
        {policy.forceUpdatePending && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => updateTenantPolicy(tenant, { forceUpdatePending: false })}
          >
            إنهاء الإجبار
          </Button>
        )}

        <div className="flex items-center gap-2">
          <select
            value={policy.schedule?.type || 'IMMEDIATE'}
            onChange={(e) =>
              updateTenantPolicy(tenant, {
                schedule: {
                  type: e.target.value as 'IMMEDIATE' | 'SCHEDULED' | 'MANUAL' | 'MAINTENANCE_WINDOW',
                  scheduledAt: policy.schedule?.scheduledAt,
                  notifyBefore: policy.schedule?.notifyBefore,
                  autoInstall: policy.schedule?.autoInstall,
                  maintenanceWindowStart: policy.schedule?.maintenanceWindowStart,
                  maintenanceWindowEnd: policy.schedule?.maintenanceWindowEnd,
                },
              })
            }
            className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-bold text-ink"
          >
            <option value="IMMEDIATE">فوري</option>
            <option value="SCHEDULED">مجدول</option>
            <option value="MANUAL">يدوي</option>
            <option value="MAINTENANCE_WINDOW">نافذة صيانة</option>
          </select>
          {policy.schedule?.type === 'SCHEDULED' && (
            <input
              type="datetime-local"
              value={policy.schedule?.scheduledAt || ''}
              onChange={(e) =>
                updateTenantPolicy(tenant, {
                  schedule: {
                    ...policy.schedule,
                    type: 'SCHEDULED',
                    scheduledAt: e.target.value,
                  },
                })
              }
              className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
            />
          )}
        </div>

        <div className="flex items-center gap-2">
          <label className="text-[11px] font-bold text-muted">إشعار قبل:</label>
          <input
            type="number"
            value={policy.schedule?.notifyBefore || 60}
            onChange={(e) =>
              updateTenantPolicy(tenant, {
                schedule: {
                  ...policy.schedule,
                  type: policy.schedule?.type || 'IMMEDIATE',
                  notifyBefore: parseInt(e.target.value) || 60,
                },
              })
            }
            className="w-16 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
            min="0"
            max="1440"
          />
          <span className="text-[11px] text-muted">دقيقة</span>
        </div>

        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
          <input
            type="checkbox"
            checked={policy.schedule?.autoInstall ?? false}
            onChange={(e) =>
              updateTenantPolicy(tenant, {
                schedule: {
                  ...policy.schedule,
                  type: policy.schedule?.type || 'IMMEDIATE',
                  autoInstall: e.target.checked,
                },
              })
            }
            className="rounded border-line"
          />
          تثبيت تلقائي
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <span className="text-[10px] font-black uppercase tracking-wider text-muted">خيارات متقدمة:</span>

        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
          <input
            type="checkbox"
            checked={policy.allowDowngrade ?? false}
            onChange={(e) => updateTenantPolicy(tenant, { allowDowngrade: e.target.checked })}
            className="rounded border-line"
          />
          السماح بالتراجع
        </label>

        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
          <input
            type="checkbox"
            checked={policy.requireApproval ?? false}
            onChange={(e) => updateTenantPolicy(tenant, { requireApproval: e.target.checked })}
            className="rounded border-line"
          />
          يتطلب موافقة
        </label>

        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
          <input
            type="checkbox"
            checked={policy.healthCheckRequired ?? false}
            onChange={(e) => updateTenantPolicy(tenant, { healthCheckRequired: e.target.checked })}
            className="rounded border-line"
          />
          فحص صحة إلزامي
        </label>

        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
          <input
            type="checkbox"
            checked={policy.compatibilityCheckRequired ?? false}
            onChange={(e) => updateTenantPolicy(tenant, { compatibilityCheckRequired: e.target.checked })}
            className="rounded border-line"
          />
          فحص توافق إلزامي
        </label>

        <Button
          variant={policy.maintenanceMode ? 'danger' : 'secondary'}
          size="sm"
          leadingIcon={<PauseCircle className="h-3.5 w-3.5" />}
          onClick={() =>
            updateTenantPolicy(tenant, {
              maintenanceMode: !policy.maintenanceMode,
              maintenanceReason: policy.maintenanceMode ? '' : policy.maintenanceReason,
            })
          }
        >
          {policy.maintenanceMode ? 'إنهاء الصيانة' : 'وضع الصيانة'}
        </Button>

        <div className="flex items-center gap-2">
          <label className="text-[11px] font-bold text-muted">أجهزة غير متصلة:</label>
          <input
            type="number"
            value={policy.maxDevicesOffline ?? 0}
            onChange={(e) => updateTenantPolicy(tenant, { maxDevicesOffline: parseInt(e.target.value) || 0 })}
            className="w-16 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
            min="0"
          />
          <span className="text-[11px] text-muted">فترة سماح (ساعة):</span>
          <input
            type="number"
            value={policy.offlineGracePeriod ?? 24}
            onChange={(e) => updateTenantPolicy(tenant, { offlineGracePeriod: parseInt(e.target.value) || 24 })}
            className="w-16 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
            min="1"
          />
        </div>
      </div>

      {policy.schedule?.type === 'MAINTENANCE_WINDOW' && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft/50 p-2">
          <span className="text-[11px] font-bold text-warning">نافذة الصيانة:</span>
          <input
            type="time"
            value={policy.schedule?.maintenanceWindowStart || '02:00'}
            onChange={(e) =>
              updateTenantPolicy(tenant, {
                schedule: {
                  ...policy.schedule,
                  type: 'MAINTENANCE_WINDOW',
                  maintenanceWindowStart: e.target.value,
                },
              })
            }
            className="rounded border border-line bg-surface px-2 py-1 text-xs"
          />
          <span className="text-[11px] text-muted">إلى</span>
          <input
            type="time"
            value={policy.schedule?.maintenanceWindowEnd || '06:00'}
            onChange={(e) =>
              updateTenantPolicy(tenant, {
                schedule: {
                  ...policy.schedule,
                  type: 'MAINTENANCE_WINDOW',
                  maintenanceWindowEnd: e.target.value,
                },
              })
            }
            className="rounded border border-line bg-surface px-2 py-1 text-xs"
          />
          <input
            type="text"
            value={policy.maintenanceReason || ''}
            onChange={(e) => updateTenantPolicy(tenant, { maintenanceReason: e.target.value })}
            placeholder="سبب الصيانة (اختياري)"
            className="flex-1 rounded border border-line bg-surface px-2 py-1 text-xs"
          />
        </div>
      )}

      {policy.rollbacks && policy.rollbacks.length > 0 && (
        <div className="mt-2 rounded-lg border border-line bg-surface p-2">
          <p className="mb-1 text-[10px] font-black uppercase tracking-wider text-muted">
            سجل التراجع ({policy.rollbacks.length})
          </p>
          {policy.rollbacks.slice(0, 3).map((rb) => (
            <p key={rb.id} className="text-[10px] text-muted">
              {rb.fromVersion} → {rb.toVersion} — {new Date(rb.rolledBackAt).toLocaleDateString('ar-SA')}
              {rb.reason ? ` (${rb.reason})` : ''}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};
