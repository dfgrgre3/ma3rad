import React, { useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../../services/domains/lan/LanClientService';
import { ShieldCheck, ChevronDown, ChevronLeft } from 'lucide-react';
import { AuthService } from '../../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../../services/domains/auth/PermissionService';
import type { PermissionScope } from '../../../../services/domains/auth/permissions/userPermissionService';
import { CompanyService } from '../../../../services/domains/organization/CompanyService';
import { SiteService } from '../../../../services/domains/organization/SiteService';
import { ProjectService } from '../../../../services/domains/projects/ProjectService';
import { ManufacturingService } from '../../../../services/domains/manufacturing/ManufacturingService';
import { useToast } from '../../../../components/ui/Toast';
import type { Role, User } from '../../../../types';

export const PermissionOverrides: React.FC<{
  user: User;
  roles: Role[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ user, roles, onClose, onSaved }) => {
  const toast = useToast();
  const [overrides, setOverrides] = useState<Record<string, { effect: 'GRANT' | 'DENY'; scope: PermissionScope }>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [scopeOptions, setScopeOptions] = useState<{ companies: { id: string; name: string }[]; sites: { id: string; name: string }[]; projects: { id: string; name: string }[]; assets: { id: string; name: string }[] }>({ companies: [], sites: [], projects: [], assets: [] });
  const rolePerms = useMemo(() => new Set(PermissionService.getRolePermissions(user.role)), [user.role]);
  const modules = useMemo(() => PermissionService.getModules(), []);
  const catalog = useMemo(() => PermissionService.getCatalog(), []);
  const currentRole = roles.find((r) => r.code === user.role);

  useEffect(() => {
    const rows = PermissionService.getUserOverrides(user.id);
    const map: Record<string, { effect: 'GRANT' | 'DENY'; scope: PermissionScope }> = {};
    for (const row of rows) {
      // صف واحد معروض لكل كود — عند وجود عدة نطاقات لنفس الكود يُعتمد أولها
      // وأي حفظ يستبدل كل الصفوف (replaceUserOverrideScopes).
      if (!map[row.code]) {
        map[row.code] = {
          effect: row.effect === 'DENY' ? 'DENY' : 'GRANT',
          scope: { companyId: row.companyId || undefined, siteId: row.siteId || undefined, projectId: row.projectId || undefined, assetId: row.assetId || undefined },
        };
      }
    }
    setOverrides(map);
    // قوائم النطاق اختيارية — تُحمَّل بأقصى تساهل فلا يكسر غياب صلاحية ما الصفحة.
    try {
      setScopeOptions({
        companies: new CompanyService().getAllCompanies(false).map((c) => ({ id: c.id, name: c.name })),
        sites: new SiteService().getSites({ includeInactive: false }).map((s) => ({ id: s.id, name: s.name })),
        projects: new ProjectService().getProjects().map((p) => ({ id: p.id, name: p.name ?? p.code ?? p.id })),
        assets: new ManufacturingService().getMachineAssets().map((a) => ({ id: a.assetId, name: `${a.code} — ${a.name}` })),
      });
    } catch {
      /* قوائم فارغة — تبقى خانات «الكل» فقط */
    }
  }, [user.id]);

  const persistOverride = async (code: string, effect: 'INHERIT' | 'GRANT' | 'DENY', scope?: PermissionScope) => {
    const current = overrides[code];
    const resolvedScope = scope ?? current?.scope ?? {};
    setBusy(true);
    try {
      await routeCall('permissions.replaceUserOverrideScopes', PermissionService, 'replaceUserOverrideScopes', [
        user.id,
        code,
        effect === 'INHERIT' ? [] : [{ effect, scope: resolvedScope }],
        AuthService.getCurrentUser(),
      ]);
      setOverrides((prev) => {
        const next = { ...prev };
        if (effect === 'INHERIT') delete next[code];
        else next[code] = { effect, scope: resolvedScope };
        return next;
      });
      onSaved();
    } catch (error: any) {
      toast.error('تعذر تعديل الصلاحية', error?.message);
    } finally {
      setBusy(false);
    }
  };

  const setEffect = (code: string, effect: 'INHERIT' | 'GRANT' | 'DENY') => persistOverride(code, effect);

  const setScopeDim = (code: string, dim: keyof PermissionScope, value: string) => {
    const current = overrides[code];
    if (!current) return;
    persistOverride(code, current.effect, { ...current.scope, [dim]: value || undefined });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl">
        <div className="flex items-start justify-between border-b border-line p-5">
          <div>
            <h3 className="flex items-center gap-2 text-base font-extrabold text-ink ">
              <ShieldCheck className="h-5 w-5 text-primary" /> صلاحيات: {user.fullName}
            </h3>
            <p className="mt-1 text-xs text-muted ">
              الدور الحالي: <b>{currentRole?.name || user.role}</b> — التخصيص هنا يتجاوز صلاحيات الدور.
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg px-2 py-1 text-muted hover:bg-surface-sunken dark:hover:bg-primary">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-2">
          {modules.map((module) => {
            const perms = catalog.filter((p) => p.module === module);
            const counts = perms.reduce(
              (acc, p) => {
                const effect = overrides[p.code]?.effect;
                if (effect === 'GRANT') acc.grant += 1;
                if (effect === 'DENY') acc.deny += 1;
                return acc;
              },
              { grant: 0, deny: 0 }
            );
            const open = expanded[module] ?? false;
            return (
              <div key={module} className="rounded-xl border border-line overflow-hidden">
                <button
                  onClick={() => setExpanded((prev) => ({ ...prev, [module]: !open }))}
                  className="flex w-full items-center gap-2 bg-surface-muted dark:bg-primary/70 px-4 py-2.5 text-right text-xs font-extrabold text-ink "
                >
                  {open ? <ChevronDown className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                  <span className="flex-1">{module}</span>
                  {counts.grant > 0 && <span className="rounded bg-success/10 px-1.5 py-0.5 text-[10px] font-bold text-success">+{counts.grant}</span>}
                  {counts.deny > 0 && <span className="rounded bg-danger/10 px-1.5 py-0.5 text-[10px] font-bold text-danger">-{counts.deny}</span>}
                </button>
                {open && (
                  <div className="divide-y divide-line-strong dark:divide-primary">
                    {perms.map((perm) => {
                      const override = overrides[perm.code];
                      const roleHas = rolePerms.has(perm.code);
                      const effect = override?.effect;
                      const scope = override?.scope ?? {};
                      const scopeSelect = (
                        dim: keyof PermissionScope,
                        label: string,
                        options: { id: string; name: string }[]
                      ) => (
                        <select
                          disabled={busy}
                          value={scope[dim] ?? ''}
                          onChange={(e) => setScopeDim(perm.code, dim, e.target.value)}
                          title={label}
                          className="rounded-lg border border-line bg-surface-muted px-1.5 py-1 text-[10px] font-bold text-ink-secondary max-w-[110px]"
                        >
                          <option value="">{label}: الكل</option>
                          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                        </select>
                      );
                      return (
                        <div key={perm.code} className="flex flex-wrap items-center gap-2 px-4 py-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-ink ">{perm.name}</div>
                            <div className="font-mono text-[10px] text-muted">
                              {perm.code} {roleHas ? '• ممنوحة للدور' : '• غير ممنوحة للدور'}
                            </div>
                          </div>
                          {effect && (
                            <div className="flex items-center gap-1">
                              {scopeSelect('companyId', 'شركة', scopeOptions.companies)}
                              {scopeSelect('siteId', 'موقع', scopeOptions.sites)}
                              {scopeSelect('projectId', 'مشروع', scopeOptions.projects)}
                              {scopeSelect('assetId', 'أصل', scopeOptions.assets)}
                            </div>
                          )}
                          <select
                            disabled={busy}
                            value={effect || 'INHERIT'}
                            onChange={(e) => setEffect(perm.code, e.target.value as 'INHERIT' | 'GRANT' | 'DENY')}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${
                              effect === 'GRANT'
                                ? 'border-success bg-success-soft text-success'
                                : effect === 'DENY'
                                  ? 'border-danger bg-danger-soft text-danger'
                                  : 'border-line bg-surface-muted text-ink-secondary '
                            }`}
                          >
                            <option value="INHERIT">حسب الدور</option>
                            <option value="GRANT">منح صريح</option>
                            <option value="DENY">منع صريح</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-line p-4">
          <button
            onClick={async () => {
              if (!window.confirm('مسح كل التخصيصات وإرجاع المستخدم لصلاحيات دوره؟')) return;
              try {
                await routeCall('permissions.clearUserOverrides', PermissionService, 'clearUserOverrides', [user.id, AuthService.getCurrentUser()]);
                setOverrides({});
                onSaved();
                toast.success('تم مسح التخصيصات.');
              } catch (error: any) {
                toast.error('تعذر المسح', error?.message);
              }
            }}
            className="rounded-xl border border-danger-border px-4 py-2 text-xs font-bold text-danger hover:bg-danger-soft dark:border-danger/30 dark:hover:bg-danger/10"
          >
            مسح التخصيصات
          </button>
          <button onClick={onClose} className="rounded-xl bg-surface-sunken px-5 py-2 text-xs font-bold text-ink ">إغلاق</button>
        </div>
      </div>
    </div>
  );
};
