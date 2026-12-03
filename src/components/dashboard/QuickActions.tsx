import React from 'react';
import { Link } from 'react-router-dom';
import { resolveDashboardLayout } from '../../config/activityDashboardLayout';
import { getEffectiveBusinessType } from '../../services/domains/config/BusinessTypeService';
import { useDashboardPrefs } from '../../hooks/domains/dashboard/useDashboardPrefs';
import { useActivityPathHidden } from '../../hooks/domains/config/useActivityUi';
import { useRouteAccess } from '../../hooks/domains/auth/useRouteAccess';
import { useActivityElements } from '../../hooks/domains/config/useActivityUi';
import type { QuickActionItem } from '../../types/dashboard/components';

const QuickActionLink: React.FC<{ action: QuickActionItem }> = ({ action }) => {
  const hidden = useActivityPathHidden(action.to);
  const canAccess = useRouteAccess();
  if (hidden || !canAccess(action.to)) return null;
  const { to, label, detail, icon: Icon } = action;
  return (
    <Link
      to={to}
      className="flex min-h-[72px] min-w-0 items-center gap-2.5 rounded-[2px] border border-[#d9d9d9] bg-surface px-3 py-2 hover:border-[#0078d4] hover:bg-[#f2f8fd] dark:border-[#3d3d3d] dark:bg-[#2b2b2b] dark:hover:border-[#0078d4] dark:hover:bg-[#333f47] sm:gap-3 sm:px-3.5"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center sm:h-10 sm:w-10">
        <Icon className="h-4 w-4 shrink-0 text-[#0078d4]" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[11px] font-bold leading-5 text-[#1b1b1b] dark:text-[#f0f0f0] sm:text-[12px]">{label}</span>
        <span className="block truncate text-[10px] leading-4 text-[#767676] dark:text-[#a6a6a6]">{detail}</span>
      </span>
    </Link>
  );
};

export const QuickActions: React.FC = () => {
  const businessType = getEffectiveBusinessType();
  const prefs = useDashboardPrefs();
  const actions = resolveDashboardLayout(businessType, prefs).quickActions;
  const ui = useActivityElements('/dashboard');
  if (actions.length === 0) return null;
  return (
    <section aria-label={ui['quick-actions-aria']?.label ?? 'اختصارات سريعة'} className="grid min-w-0 grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-4 sm:gap-3">
      {actions.map((action) => (
        <QuickActionLink key={action.to} action={action} />
      ))}
    </section>
  );
};
