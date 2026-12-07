import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Layers } from 'lucide-react';
import {
  RESTAURANT_LAYERS,
  getRestaurantWorkspaceHomeForRole,
  readRestaurantWorkspaceFilter,
  writeRestaurantWorkspaceFilter,
  type RestaurantWorkspaceFilter,
} from '../../../config/restaurantOperatingModels';

const OPTIONS: Array<{ id: RestaurantWorkspaceFilter; label: string }> = [
  { id: 'ALL', label: 'الكل' },
  ...RESTAURANT_LAYERS.map((layer) => ({ id: layer.id as RestaurantWorkspaceFilter, label: layer.label })),
];

/**
 * Filters the restaurant sidebar by workspace layer. Purely a per-device
 * preference (localStorage): it hides menu entries, never blocks a route.
 */
interface RestaurantWorkspaceSwitcherProps {
  className?: string;
  modelId: string;
  role: string;
  availablePaths: string[];
}

export const RestaurantWorkspaceSwitcher: React.FC<RestaurantWorkspaceSwitcherProps> = ({
  className = '',
  modelId,
  role,
  availablePaths,
}) => {
  const [selected, setSelected] = useState<RestaurantWorkspaceFilter>(() => readRestaurantWorkspaceFilter());
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (selected !== 'ALL' && !getRestaurantWorkspaceHomeForRole(modelId, role, selected, availablePaths)) {
      setSelected('ALL');
      writeRestaurantWorkspaceFilter('ALL');
    }
  }, [availablePaths, modelId, role, selected]);

  const choose = (id: RestaurantWorkspaceFilter) => {
    const target = id === 'ALL'
      ? null
      : getRestaurantWorkspaceHomeForRole(modelId, role, id, availablePaths);
    if (id !== 'ALL' && !target) return;
    setSelected(id);
    writeRestaurantWorkspaceFilter(id);
    if (target && target !== location.pathname) navigate(target);
  };

  return (
    <div className={`flex flex-wrap items-center gap-1 rounded-full border bg-white p-1 text-[11px] ${className}`}>
      <span className="px-2 text-[var(--cerami-muted)]" title="مساحة العمل"><Layers size={13} /></span>
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => choose(option.id)}
          disabled={option.id !== 'ALL' && !getRestaurantWorkspaceHomeForRole(modelId, role, option.id, availablePaths)}
          aria-pressed={selected === option.id}
          className={`rounded-full px-2.5 py-1 font-bold transition ${selected === option.id
            ? 'bg-[var(--cerami-primary)] text-white'
            : 'text-[var(--cerami-muted)] hover:bg-surface-muted'} disabled:cursor-not-allowed disabled:opacity-40`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
};
