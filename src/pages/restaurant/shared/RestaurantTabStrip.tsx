import React from 'react';
import { NavLink } from 'react-router-dom';
import { ROUTE_PERMISSIONS } from '../../../config/routePermissions';
import { usePermission } from '../../../hooks/domains/auth/usePermission';

/** Restaurant pages that share one sidebar entry (the first tab) and are reached through this strip. */
export const RESTAURANT_TAB_GROUPS = {
  promotions: [
    { to: '/restaurant/coupons', label: 'الكوبونات' },
    { to: '/restaurant/gift-cards', label: 'بطاقات الهدايا' },
  ],
  analytics: [
    { to: '/restaurant/reports', label: 'التقارير' },
    { to: '/restaurant/orders-analysis', label: 'تحليل الطلبات' },
    { to: '/restaurant/menu-engineering', label: 'ربحية المنيو' },
    { to: '/restaurant/item-360', label: 'بطاقة الصنف' },
    { to: '/restaurant/branch-comparison', label: 'مقارنة الفروع' },
    { to: '/restaurant/scheduled-reports', label: 'التقارير المجدولة' },
  ],
  delivery: [
    { to: '/restaurant/delivery', label: 'طلبات التوصيل' },
    { to: '/restaurant/delivery/dispatch', label: 'السائقون' },
    { to: '/restaurant/integrations', label: 'التكاملات (API)' },
  ],
  settings: [
    { to: '/restaurant/settings', label: 'الإعدادات' },
    { to: '/restaurant/settings/stock-policy', label: 'سياسة المخزون' },
  ],
} as const;

export type RestaurantTabGroup = keyof typeof RESTAURANT_TAB_GROUPS;

export const RestaurantTabStrip: React.FC<{ group: RestaurantTabGroup }> = ({ group }) => {
  const can = usePermission();
  const tabs = RESTAURANT_TAB_GROUPS[group].filter((tab) => {
    const rule = ROUTE_PERMISSIONS.find((r) => r.path === tab.to);
    if (!rule) return true;
    return (rule.all ?? []).every(can) && (!rule.any?.length || rule.any.some(can));
  });
  if (tabs.length < 2) return null;
  return (
    <nav className="mb-3 flex flex-wrap gap-1.5" aria-label="أقسام مرتبطة">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end
          className={({ isActive }) =>
            `rounded-xl border px-3 py-1.5 text-xs font-bold transition ${isActive ? 'border-primary bg-primary/10 text-primary' : 'border-line text-ink-secondary hover:border-primary'}`}
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
};
