import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Search, RefreshCw, Save, Lock, CheckCircle2, XCircle, Link2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { centralPlatformClient } from '../../../services/domains/platform/CentralPlatformClient';
import { getCentralDataSourceState } from '../../../hooks/platform/useCentralDataSource';
import { PlatformStaffService } from '../../../services/domains/platform/PlatformStaffService';
import { PLATFORM_PERMISSION_SECTIONS } from '../../../services/domains/platform/platformPermissionCatalog';
import type { PlatformStaff } from '../../../services/domains/platform/platformTypes';

interface HubPermissionsPanelProps {
  staff: PlatformStaff[];
  onChanged: () => void;
  notify: (message: string) => void;
}

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'مالك المنصة',
  PLATFORM_ADMIN: 'مدير منصة',
  SUPPORT_AGENT: 'دعم فني',
  OPERATIONS_ENGINEER: 'هندسة وعمليات',
  BILLING_SPECIALIST: 'فواتير واشتراكات',
  LICENSE_MANAGER: 'إدارة التراخيص',
};

/** Inline permission editor for platform staff, embedded in the unified users hub. */
export const UserHubPermissionsPanel: React.FC<HubPermissionsPanelProps> = ({ staff, onChanged, notify }) => {
  const ds = useMemo(() => getCentralDataSourceState(), []);
  const [selectedId, setSelectedId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [granted, setGranted] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = staff.find((s) => s.id === selectedId) || null;

  useEffect(() => {
    if (!selectedId && staff.length > 0) setSelectedId(staff[0].id);
  }, [staff, selectedId]);

  useEffect(() => {
    if (!target) { setGranted([]); return; }
    setGranted(target.permissionsOverride ? [...target.permissionsOverride] : []);
  }, [target]);

  const filteredStaff = staff.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${s.fullName} ${s.email} ${s.role}`.toLowerCase().includes(q);
  });

  const handleLoad = async () => {
    if (!target) return;
    setLoading(true);
    setError(null);
    try {
      if (ds.active) {
        const detail = await centralPlatformClient.getStaffUserDetail(target.id);
        const perms = (detail as any)?.staff?.permissionsOverride ?? (detail as any)?.permissionsOverride ?? [];
        setGranted(Array.isArray(perms) ? perms.map(String) : []);
      } else {
        setGranted(target.permissionsOverride ? [...target.permissionsOverride] : []);
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل صلاحيات المستخدم');
    } finally {
      setLoading(false);
    }
  };

  const toggle = (code: string) => {
    setGranted((prev) => prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]);
  };

  const handleSave = async () => {
    if (!target) return;
    setSaving(true);
    setError(null);
    try {
      if (ds.active) {
        await centralPlatformClient.updateAdminControlStaff(target.id, { permissions: granted });
      } else {
        new PlatformStaffService().updatePlatformStaff(target.id, {
          permissionsOverride: granted,
        } as any);
      }
      notify(`تم حفظ صلاحيات ${target.fullName} (${granted.length} صلاحية)`);
      onChanged();
    } catch (err: any) {
      setError(err?.message || 'فشل حفظ الصلاحيات');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-primary/60 p-3">
        <div>
          <h3 className="text-sm font-black text-ink">صلاحيات فريق المنصة (RBAC)</h3>
          <p className="mt-0.5 text-[11px] text-muted">
            منح أو سحب صلاحيات دقيقة لكل موظف — تُطبّق مباشرة على {ds.active ? 'الخادم المركزي' : 'البيانات المحلية'}.
          </p>
        </div>
        <Link
          to="/platform/user-platform-permissions"
          className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-[11px] font-bold text-accent hover:bg-accent/20"
        >
          <Link2 className="h-3.5 w-3.5" />
          صفحة الصفحات والصلاحيات
        </Link>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs font-bold text-danger">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        {/* Staff picker */}
        <div className="rounded-xl border border-line-strong bg-primary/70 p-3">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في الفريق..."
              className="w-full rounded-lg border border-line-strong bg-primary/80 py-2 pr-8 pl-2 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>
          <div className="max-h-[420px] space-y-1 overflow-y-auto">
            {filteredStaff.length === 0 && (
              <p className="py-4 text-center text-[11px] text-muted">لا يوجد موظفون</p>
            )}
            {filteredStaff.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedId(s.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-right text-xs transition ${
                  selectedId === s.id ? 'bg-accent/20 text-accent' : 'hover:bg-primary'
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-bold">{s.fullName || s.email}</span>
                  <span className="block truncate text-[10px] text-muted">{ROLE_LABELS[s.role] || s.role}</span>
                </span>
                {s.permissionsOverride && s.permissionsOverride.length > 0 && (
                  <span className="shrink-0 rounded-full bg-success/15 px-1.5 py-0.5 text-[9px] font-bold text-success">
                    {s.permissionsOverride.length}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Permissions matrix */}
        <div className="rounded-xl border border-line-strong bg-primary/70 p-4">
          {!target ? (
            <div className="flex h-full min-h-[200px] items-center justify-center text-xs text-muted">
              اختر موظفاً لعرض صلاحياته
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div>
                  <h4 className="text-sm font-black text-ink">{target.fullName}</h4>
                  <p className="text-[11px] text-muted" dir="ltr">{target.email}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-accent/15 px-2.5 py-1 text-[10px] font-bold text-accent">
                    {ROLE_LABELS[target.role] || target.role}
                  </span>
                  <span className="rounded-full bg-primary px-2.5 py-1 text-[10px] font-bold text-ink">
                    {granted.length} صلاحية ممنوحة
                  </span>
                  <button
                    type="button"
                    onClick={handleLoad}
                    disabled={loading}
                    className="inline-flex items-center gap-1 rounded-lg border border-line-strong px-2.5 py-1.5 text-[11px] font-bold text-muted hover:text-ink disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                    تحميل
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[11px] font-bold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    حفظ
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {PLATFORM_PERMISSION_SECTIONS.map((section) => {
                  const allChecked = section.permissions.every((p) => granted.includes(p.code));
                  const someChecked = section.permissions.some((p) => granted.includes(p.code));
                  return (
                    <div key={section.module} className="rounded-lg border border-line bg-primary/50 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                          <span className="text-xs font-black text-ink">{section.title}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const codes = section.permissions.map((p) => p.code);
                            setGranted((prev) =>
                              allChecked
                                ? prev.filter((c) => !codes.includes(c))
                                : Array.from(new Set([...prev, ...codes])),
                            );
                          }}
                          className={`text-[10px] font-bold ${someChecked ? 'text-accent' : 'text-muted'} hover:opacity-80`}
                        >
                          {allChecked ? 'إلغاء الكل' : 'تحديد الكل'}
                        </button>
                      </div>
                      <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                        {section.permissions.map((p) => {
                          const checked = granted.includes(p.code);
                          return (
                            <label
                              key={p.code}
                              className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[11px] transition ${
                                checked ? 'bg-success/10 text-success' : 'text-muted hover:bg-primary'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggle(p.code)}
                                className="h-3.5 w-3.5 accent-current"
                              />
                              <span className="min-w-0 flex-1 truncate">{p.name}</span>
                              {p.special && <Lock className="h-3 w-3 shrink-0 opacity-60" />}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {granted.length > 0 && (
                <div className="mt-4 flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-[11px] font-bold text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  سيتم الاحتفاظ بـ {granted.length} صلاحية مخصصة لهذا الموظف بعد الحفظ.
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default UserHubPermissionsPanel;
