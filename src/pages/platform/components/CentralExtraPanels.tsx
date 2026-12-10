// Central-only panels for admin endpoints that previously had no UI:
// emergency incident log, system health metrics, analytics summary and the
// admin-control action log. Each panel renders nothing unless the central
// data source is active.
import React, { useCallback, useEffect, useState } from 'react';
import { centralPlatformClient } from '../../../services/domains/platform/CentralPlatformClient';
import { getCentralDataSourceState } from '../../../hooks/platform/useCentralDataSource';
import { canPlatform } from '../../../hooks/platform/usePlatformPermission';
import type {
  CentralActivitySettingRow,
  CentralAppConfigRow,
  CentralCustomizationRow,
  CentralIntegrationAdapter,
  CentralAdminAction,
  CentralAnalyticsSummary,
  CentralEmergencyEvent,
  CentralHealthMetric,
} from '../../../services/domains/platform/PlatformAdminApiClient/adminExtras';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { StatusBadge, formatDateTime, inputClass } from './PlatformUI';

const cardClass = 'rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3';

function useCentralActive(): boolean {
  return getCentralDataSourceState().active;
}

interface LoadState<T> {
  data: T;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

function useCentralLoad<T>(loader: () => Promise<T>, initial: T): LoadState<T> {
  const [data, setData] = useState<T>(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    // Local data source: these panels render nothing, so never hit the server.
    if (!getCentralDataSourceState().active) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setData(await loader());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل البيانات.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, loading, error, reload: () => void load() };
}

const PanelStatus: React.FC<{ loading: boolean; error: string | null; empty: boolean; emptyText: string }> = ({
  loading,
  error,
  empty,
  emptyText,
}) => {
  if (loading) return <div className="text-xs text-muted">جاري التحميل...</div>;
  if (error) return <div className="text-xs font-semibold text-danger">{error}</div>;
  if (empty) return <div className="text-xs text-muted">{emptyText}</div>;
  return null;
};

const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/** سجل حوادث الطوارئ — /admin/emergency/events */
export const EmergencyIncidentLogPanel: React.FC = () => {
  const active = useCentralActive();
  const toast = useToast();
  const canManage = canPlatform('emergency');
  const state = useCentralLoad<CentralEmergencyEvent[]>(() => centralPlatformClient.listEmergencyEvents(), []);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('MEDIUM');
  const [busy, setBusy] = useState(false);

  if (!active) return null;

  const create = async () => {
    if (!title.trim()) {
      toast.warning('عنوان الحادث مطلوب.');
      return;
    }
    setBusy(true);
    try {
      await centralPlatformClient.createEmergencyEvent({
        title: title.trim(),
        description: description.trim() || undefined,
        severity,
      });
      setTitle('');
      setDescription('');
      toast.success('تم تسجيل الحادث.');
      state.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تسجيل الحادث.');
    } finally {
      setBusy(false);
    }
  };

  const resolve = async (id: string) => {
    try {
      await centralPlatformClient.updateEmergencyEvent(id, { status: 'RESOLVED' });
      toast.success('تم إغلاق الحادث.');
      state.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر إغلاق الحادث.');
    }
  };

  return (
    <section className={cardClass}>
      <h3 className="text-sm font-bold text-ink">سجل حوادث الطوارئ</h3>
      {canManage && (
        <div className="grid gap-2 md:grid-cols-[1fr_2fr_auto_auto]">
          <input className={inputClass} placeholder="عنوان الحادث" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className={inputClass} placeholder="وصف (اختياري)" value={description} onChange={(e) => setDescription(e.target.value)} />
          <select className={inputClass} value={severity} onChange={(e) => setSeverity(e.target.value)}>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <Button size="sm" disabled={busy} onClick={create}>تسجيل حادث</Button>
        </div>
      )}
      <PanelStatus loading={state.loading} error={state.error} empty={state.data.length === 0} emptyText="لا توجد حوادث مسجلة." />
      <div className="space-y-2">
        {state.data.map((ev) => (
          <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-ink">{ev.title}</div>
              {ev.description && <div className="text-[11px] text-muted">{ev.description}</div>}
              <div className="text-[11px] text-muted">
                {formatDateTime(ev.created_at)}
                {ev.resolved_at ? ` — أُغلق ${formatDateTime(ev.resolved_at)}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge value={ev.severity} />
              <StatusBadge value={ev.status} />
              {canManage && ev.status !== 'RESOLVED' && (
                <Button size="sm" variant="secondary" onClick={() => resolve(ev.id)}>إغلاق</Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

/** مقاييس صحة النظام (آخر ساعة) — /admin/system-health */
export const SystemHealthMetricsPanel: React.FC = () => {
  const active = useCentralActive();
  const state = useCentralLoad<CentralHealthMetric[]>(() => centralPlatformClient.getSystemHealthMetrics(), []);
  if (!active) return null;
  return (
    <section className={cardClass}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">مقاييس صحة السيرفر المركزي (آخر ساعة)</h3>
        <Button size="sm" variant="secondary" onClick={state.reload}>تحديث</Button>
      </div>
      <PanelStatus loading={state.loading} error={state.error} empty={state.data.length === 0} emptyText="لا توجد مقاييس مسجلة في آخر ساعة." />
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {state.data.map((m) => (
          <div key={m.metric_name} className="rounded-lg border border-line bg-surface-sunken p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink">{m.metric_name}</span>
              <StatusBadge value={m.status} />
            </div>
            <div className="mt-1 text-lg font-extrabold text-ink">
              {m.metric_value}
              {m.metric_unit ? <span className="ms-1 text-xs font-semibold text-muted">{m.metric_unit}</span> : null}
            </div>
            <div className="text-[11px] text-muted">{formatDateTime(m.recorded_at)}</div>
          </div>
        ))}
      </div>
    </section>
  );
};

/** ملخص أحداث التحليلات — /admin/analytics/summary */
export const AnalyticsSummaryPanel: React.FC = () => {
  const active = useCentralActive();
  const state = useCentralLoad<CentralAnalyticsSummary>(
    () => centralPlatformClient.getAnalyticsSummary(),
    { eventTypes: [], tenantActivity: [], dailyEvents: [] },
  );
  if (!active) return null;
  const { eventTypes, tenantActivity, dailyEvents } = state.data;
  const maxDaily = Math.max(1, ...dailyEvents.map((d) => d.count));
  const total = dailyEvents.reduce((sum, d) => sum + d.count, 0);
  return (
    <section className={cardClass}>
      <h3 className="text-sm font-bold text-ink">ملخص أحداث المنصة (آخر 30 يومًا)</h3>
      <PanelStatus
        loading={state.loading}
        error={state.error}
        empty={eventTypes.length === 0 && tenantActivity.length === 0 && dailyEvents.length === 0}
        emptyText="لا توجد أحداث تحليلية مسجلة بعد."
      />
      {dailyEvents.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] text-muted">إجمالي الأحداث: {total}</div>
          <div className="flex h-24 items-end gap-0.5">
            {dailyEvents.map((d) => (
              <div
                key={d.date}
                title={`${d.date}: ${d.count}`}
                className="flex-1 rounded-t bg-primary/70"
                style={{ height: `${Math.max(4, (d.count / maxDaily) * 100)}%` }}
              />
            ))}
          </div>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-bold text-ink">حسب نوع الحدث</div>
          {eventTypes.map((e) => (
            <div key={e.event_type} className="flex justify-between border-b border-line py-1 text-xs">
              <span>{e.event_type}</span>
              <span className="font-bold">{e.count}</span>
            </div>
          ))}
        </div>
        <div>
          <div className="mb-1 text-xs font-bold text-ink">أنشط المنشآت</div>
          {tenantActivity.map((t) => (
            <div key={t.tenant_id} className="flex justify-between border-b border-line py-1 text-xs">
              <span className="font-mono">{t.tenant_id}</span>
              <span className="font-bold">{t.count}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

/** سجل إجراءات الإدارة — /admin/admin-control/actions */
export const AdminActionsLogPanel: React.FC = () => {
  const active = useCentralActive();
  const state = useCentralLoad<CentralAdminAction[]>(() => centralPlatformClient.listAdminActions(), []);
  if (!active) return null;
  return (
    <section className={cardClass}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">سجل إجراءات الإدارة (آخر 100)</h3>
        <Button size="sm" variant="secondary" onClick={state.reload}>تحديث</Button>
      </div>
      <PanelStatus loading={state.loading} error={state.error} empty={state.data.length === 0} emptyText="لا توجد إجراءات مسجلة." />
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <tbody>
            {state.data.map((a) => (
              <tr key={a.id} className="border-b border-line">
                <td className="py-1.5 font-bold text-ink">{a.action_type}</td>
                <td className="py-1.5 text-muted">
                  {[a.target_type, a.target_id].filter(Boolean).join(' / ') || '—'}
                </td>
                <td className="py-1.5"><StatusBadge value={a.status} /></td>
                <td className="py-1.5 text-muted">{formatDateTime(a.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

/** إعدادات التطبيق العامة — /admin/app-config */
export const GlobalAppConfigPanel: React.FC = () => {
  const active = useCentralActive();
  const toast = useToast();
  const canEdit = canPlatform('app-configuration');
  const state = useCentralLoad<CentralAppConfigRow[]>(() => centralPlatformClient.listGlobalAppConfig(), []);
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [description, setDescription] = useState('');
  if (!active) return null;

  const save = async (input: { configKey: string; configValue: string; description?: string; isActive?: boolean }) => {
    try {
      await centralPlatformClient.saveGlobalAppConfig(input);
      toast.success('تم حفظ الإعداد.');
      setKey('');
      setValue('');
      setDescription('');
      state.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الإعداد.');
    }
  };

  return (
    <section className={cardClass}>
      <h3 className="text-sm font-bold text-ink">إعدادات التطبيق العامة (مركزي)</h3>
      {canEdit && (
        <div className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
          <input className={inputClass} placeholder="المفتاح" value={key} onChange={(e) => setKey(e.target.value)} />
          <input className={inputClass} placeholder="القيمة" value={value} onChange={(e) => setValue(e.target.value)} />
          <input className={inputClass} placeholder="وصف (اختياري)" value={description} onChange={(e) => setDescription(e.target.value)} />
          <Button
            size="sm"
            disabled={!key.trim() || !value.trim()}
            onClick={() => save({ configKey: key.trim(), configValue: value, description: description.trim() || undefined })}
          >
            حفظ
          </Button>
        </div>
      )}
      <PanelStatus loading={state.loading} error={state.error} empty={state.data.length === 0} emptyText="لا توجد إعدادات عامة." />
      <div className="space-y-1">
        {state.data.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-1.5 text-xs">
            <div className="min-w-0">
              <span className="font-mono font-bold text-ink">{c.config_key}</span>
              <span className="ms-2 text-muted">{c.config_value}</span>
              {c.description && <div className="text-[11px] text-muted">{c.description}</div>}
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge value={c.is_active ? 'ACTIVE' : 'INACTIVE'} />
              {canEdit && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => save({
                    configKey: c.config_key,
                    configValue: c.config_value,
                    description: c.description || undefined,
                    isActive: !c.is_active,
                  })}
                >
                  {c.is_active ? 'تعطيل' : 'تفعيل'}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

/** إعدادات الأنشطة التجارية — /admin/activity-settings */
export const ActivitySettingsCentralPanel: React.FC = () => {
  const active = useCentralActive();
  const toast = useToast();
  const canEdit = canPlatform('activity');
  const state = useCentralLoad<CentralActivitySettingRow[]>(() => centralPlatformClient.listActivitySettings(), []);
  const [newType, setNewType] = useState('');
  if (!active) return null;

  const save = async (activityType: string, isEnabled: boolean, settingsJson?: string | null) => {
    try {
      let settings: Record<string, unknown> | undefined;
      if (settingsJson) {
        try {
          settings = JSON.parse(settingsJson) as Record<string, unknown>;
        } catch {
          settings = undefined;
        }
      }
      await centralPlatformClient.saveActivitySetting({ activityType, isEnabled, settings });
      toast.success('تم حفظ إعداد النشاط.');
      setNewType('');
      state.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ إعداد النشاط.');
    }
  };

  return (
    <section className={cardClass}>
      <h3 className="text-sm font-bold text-ink">إعدادات الأنشطة (مركزي)</h3>
      {canEdit && (
        <div className="flex gap-2">
          <input className={inputClass} placeholder="نوع النشاط الجديد" value={newType} onChange={(e) => setNewType(e.target.value)} />
          <Button size="sm" disabled={!newType.trim()} onClick={() => save(newType.trim(), true)}>إضافة</Button>
        </div>
      )}
      <PanelStatus loading={state.loading} error={state.error} empty={state.data.length === 0} emptyText="لا توجد أنشطة مسجلة." />
      <div className="space-y-1">
        {state.data.map((a) => (
          <div key={a.id} className="flex items-center justify-between border-b border-line py-1.5 text-xs">
            <span className="font-bold text-ink">{a.activity_type}</span>
            <div className="flex items-center gap-2">
              <StatusBadge value={a.is_enabled ? 'ACTIVE' : 'INACTIVE'} />
              {canEdit && (
                <Button size="sm" variant="secondary" onClick={() => save(a.activity_type, !a.is_enabled, a.settings)}>
                  {a.is_enabled ? 'تعطيل' : 'تفعيل'}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

/** التخصيص العام + النتيجة الفعلية — /admin/customization(+/effective) */
export const GlobalCustomizationPanel: React.FC = () => {
  const active = useCentralActive();
  const toast = useToast();
  const canEdit = canPlatform('customization');
  const state = useCentralLoad<CentralCustomizationRow[]>(() => centralPlatformClient.listGlobalCustomization(), []);
  const [effective, setEffective] = useState<unknown>(null);
  const [showEffective, setShowEffective] = useState(false);
  const [pageKey, setPageKey] = useState('');
  const [elementKey, setElementKey] = useState('');
  if (!active) return null;

  const save = async (input: { pageKey: string; elementKey: string; isVisible: boolean; customLabel?: string; customOrder?: number }) => {
    try {
      await centralPlatformClient.saveGlobalCustomization({ tenantId: null, ...input });
      toast.success('تم حفظ التخصيص.');
      state.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ التخصيص.');
    }
  };

  const toggleEffective = async () => {
    if (showEffective) {
      setShowEffective(false);
      return;
    }
    try {
      setEffective(await centralPlatformClient.getEffectiveCustomization());
      setShowEffective(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر جلب التخصيص الفعلي.');
    }
  };

  return (
    <section className={cardClass}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">التخصيص العام لعناصر الواجهة (مركزي)</h3>
        <Button size="sm" variant="secondary" onClick={toggleEffective}>
          {showEffective ? 'إخفاء الفعلي' : 'عرض التخصيص الفعلي'}
        </Button>
      </div>
      {showEffective && (
        <pre dir="ltr" className="max-h-64 overflow-auto rounded-lg bg-surface-sunken p-3 text-[11px] text-ink">
          {JSON.stringify(effective, null, 2)}
        </pre>
      )}
      {canEdit && (
        <div className="grid gap-2 md:grid-cols-[1fr_1fr_auto]">
          <input className={inputClass} placeholder="مفتاح الصفحة (pageKey)" value={pageKey} onChange={(e) => setPageKey(e.target.value)} />
          <input className={inputClass} placeholder="مفتاح العنصر (elementKey)" value={elementKey} onChange={(e) => setElementKey(e.target.value)} />
          <Button
            size="sm"
            disabled={!pageKey.trim() || !elementKey.trim()}
            onClick={() => save({ pageKey: pageKey.trim(), elementKey: elementKey.trim(), isVisible: true })}
          >
            إضافة عنصر
          </Button>
        </div>
      )}
      <PanelStatus loading={state.loading} error={state.error} empty={state.data.length === 0} emptyText="لا توجد تخصيصات مسجلة." />
      <div className="space-y-1">
        {state.data.map((c) => (
          <div key={c.id} className="flex items-center justify-between border-b border-line py-1.5 text-xs">
            <div className="min-w-0">
              <span className="font-mono font-bold text-ink">{c.page_key} / {c.element_key}</span>
              {c.custom_label && <span className="ms-2 text-muted">{c.custom_label}</span>}
              {c.tenant_id && <span className="ms-2 text-[11px] text-muted">({c.tenant_id})</span>}
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge value={c.is_visible ? 'ACTIVE' : 'INACTIVE'} label={c.is_visible ? 'ظاهر' : 'مخفي'} />
              {canEdit && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await centralPlatformClient.saveGlobalCustomization({
                        tenantId: c.tenant_id ?? null,
                        pageKey: c.page_key,
                        elementKey: c.element_key,
                        isVisible: !c.is_visible,
                        customLabel: c.custom_label || undefined,
                        customOrder: c.custom_order ?? undefined,
                      });
                      state.reload();
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'تعذر التحديث.');
                    }
                  }}
                >
                  {c.is_visible ? 'إخفاء' : 'إظهار'}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

/** محوّلات التكامل المسجلة — /admin/integrations/adapters */
export const IntegrationAdaptersPanel: React.FC = () => {
  const active = useCentralActive();
  const state = useCentralLoad<CentralIntegrationAdapter[]>(() => centralPlatformClient.listIntegrationAdapters(), []);
  if (!active) return null;
  return (
    <section className={cardClass}>
      <h3 className="text-sm font-bold text-ink">محوّلات التكامل المتاحة</h3>
      <PanelStatus loading={state.loading} error={state.error} empty={state.data.length === 0} emptyText="لا توجد محوّلات مسجلة." />
      <div className="grid gap-2 sm:grid-cols-3">
        {state.data.map((a) => (
          <div key={a.type} className="rounded-lg border border-line bg-surface-sunken p-3">
            <div className="text-xs font-bold text-ink">{a.labelAr || a.labelEn || a.type}</div>
            <div className="font-mono text-[11px] text-muted">{a.type}</div>
          </div>
        ))}
      </div>
    </section>
  );
};
