import React from 'react';
import { useMemo, useState, useEffect } from 'react';
import { DASHBOARD_WIDGETS, loadLayoutStore, parseLayoutStore, newLayoutId, saveLayoutStore, saveRoleTemplate, type DashboardLayout, type DashboardLayoutStore, type DashboardWidgetId } from './dashboardLayout';
import { useToast } from '../../../components/ui/Toast';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { RestaurantDashboardLayoutService } from '../../../services/domains/restaurant/RestaurantDashboardLayoutService';
import { safe } from './dashboardHelpers';

interface Options {
  currentUser: ReturnType<typeof AuthService.getCurrentUser>;
  can: (code: string) => boolean;
  toast: ReturnType<typeof useToast>;
  layoutService: RestaurantDashboardLayoutService;
}

/** Per-user dashboard layout (order / hidden widgets) with DB + local-cache persistence. */
export function useDashboardLayout({ currentUser, can, toast, layoutService }: Options) {
  const initialLayouts = useMemo(() => loadLayoutStore(currentUser), [currentUser]);
  const [layoutStore, setLayoutStore] = useState<DashboardLayoutStore>(initialLayouts.store);
  const [layoutFromRole, setLayoutFromRole] = useState(initialLayouts.fromRole);
  const [activeLayoutId, setActiveLayoutId] = useState(initialLayouts.store.defaultId);

  // The database copy wins over the local cache so a layout follows the user to other devices.
  useEffect(() => {
    const stored = safe(() => layoutService.getLayouts()).value;
    if (!stored) return;
    const own = parseLayoutStore(stored.user);
    const role = own ? null : parseLayoutStore(stored.role);
    const next = own ?? role;
    if (!next) return;
    setLayoutStore(next);
    setLayoutFromRole(!own);
    setActiveLayoutId(next.defaultId);
  }, [layoutService]);

  const allowedWidgetIds = useMemo(
    () => new Set<DashboardWidgetId>(DASHBOARD_WIDGETS.filter((w) => w.anyOf.some((code) => can(code))).map((w) => w.id)),
    [can],
  );
  const activeLayout = layoutStore.layouts.find((l) => l.id === activeLayoutId) ?? layoutStore.layouts[0];
  const persistStore = (next: DashboardLayoutStore) => {
    setLayoutStore(next);
    setLayoutFromRole(false);
    saveLayoutStore(currentUser, next);
    try { layoutService.saveUserLayouts(JSON.stringify(next)); } catch { /* local cache still holds it */ }
  };
  const updateLayout = (layout: DashboardLayout) =>
    persistStore({ ...layoutStore, layouts: layoutStore.layouts.map((l) => (l.id === layout.id ? layout : l)) });
  const createLayout = () => {
    const id = newLayoutId();
    persistStore({
      ...layoutStore,
      layouts: [...layoutStore.layouts, { ...activeLayout, id, name: `تخطيط ${layoutStore.layouts.length + 1}` }],
    });
    setActiveLayoutId(id);
  };
  const deleteLayout = (id: string) => {
    if (layoutStore.layouts.length <= 1) return;
    const layouts = layoutStore.layouts.filter((l) => l.id !== id);
    const defaultId = layoutStore.defaultId === id ? layouts[0].id : layoutStore.defaultId;
    persistStore({ layouts, defaultId });
    if (activeLayoutId === id) setActiveLayoutId(defaultId);
  };
  const saveRole = () => {
    try {
      layoutService.saveRoleLayouts(JSON.stringify(layoutStore));
      saveRoleTemplate(currentUser, layoutStore);
      toast.success('تم حفظ التخطيط كافتراضي لدور المستخدم');
    } catch (e) {
      toast.error('تعذر حفظ تخطيط الدور', e instanceof Error ? e.message : String(e));
    }
  };

  return { activeLayout, activeLayoutId, allowedWidgetIds, createLayout, deleteLayout, layoutFromRole, layoutStore, persistStore, saveRole, setActiveLayoutId, updateLayout };
}
