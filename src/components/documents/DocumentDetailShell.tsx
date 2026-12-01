import React, { useMemo, useState, type ReactNode } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { StatusBadge } from '../../config/statusColors';

export type DocumentActionTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral';

export interface DocumentShellAction {
  id: string;
  label: string;
  icon?: LucideIcon;
  tone?: DocumentActionTone;
  onClick: () => void;
  /** Defaults to true — actions are hidden unless the caller marks them visible. */
  visible?: boolean;
  confirmMessage?: string;
  disabled?: boolean;
  title?: string;
}

export interface DocumentShellTab {
  key: string;
  label: string;
  icon?: LucideIcon;
  content: ReactNode;
  badge?: ReactNode;
}

export interface DocumentDetailShellProps {
  /** e.g. "طلب ORD-1042" */
  title: string;
  subtitle?: ReactNode;
  status?: string | null;
  statusLabel?: string;
  /** Contextual action bar — each action decides its own visibility. */
  actions?: DocumentShellAction[];
  tabs: DocumentShellTab[];
  defaultTab?: string;
  /** Extra header content (e.g. OperationalFieldsSummary). */
  headerExtra?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  loading?: boolean;
  error?: string | null;
}

const ACTION_TONES: Record<DocumentActionTone, string> = {
  primary: 'bg-primary hover:bg-primary text-white',
  success: 'bg-success hover:bg-success text-white',
  warning: 'bg-warning-soft hover:bg-warning-soft text-warning border border-warning-border',
  danger: 'bg-danger hover:bg-danger text-white',
  neutral: 'bg-surface-sunken hover:bg-surface-sunken text-ink',
};

/**
 * Universal document detail page shell (spec: صفحة تفاصيل المستند).
 * Renders header + status + contextual actions + tabbed sections so every
 * document type (sales order, purchase order, production order, ...) shares
 * one layout instead of bespoke modals.
 */
export const DocumentDetailShell: React.FC<DocumentDetailShellProps> = ({
  title,
  subtitle,
  status,
  statusLabel,
  actions = [],
  tabs,
  defaultTab,
  headerExtra,
  onBack,
  backLabel = 'رجوع',
  loading = false,
  error = null,
}) => {
  const [activeTab, setActiveTab] = useState(defaultTab || tabs[0]?.key || '');
  const visibleActions = useMemo(
    () => actions.filter((action) => action.visible !== false),
    [actions]
  );
  const active = tabs.find((tab) => tab.key === activeTab) || tabs[0];

  const runAction = (action: DocumentShellAction) => {
    if (action.disabled) return;
    if (action.confirmMessage && !window.confirm(action.confirmMessage)) return;
    action.onClick();
  };

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center bg-surface-muted">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <div className="bg-surface border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {onBack && (
                <button
                  onClick={onBack}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-surface-sunken hover:bg-surface-sunken text-ink text-xs font-bold"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  {backLabel}
                </button>
              )}
              <h1 className="text-lg font-black text-ink truncate">{title}</h1>
              <StatusBadge status={status} label={statusLabel} />
            </div>
            {subtitle && <div className="text-[11px] text-muted mt-1">{subtitle}</div>}
          </div>
          {headerExtra}
        </div>

        {/* Contextual actions — only rendered when at least one is visible */}
        {visibleActions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-line">
            {visibleActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  onClick={() => runAction(action)}
                  disabled={action.disabled}
                  title={action.title}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition disabled:opacity-50 disabled:cursor-not-allowed ${ACTION_TONES[action.tone || 'neutral']}`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5" />}
                  {action.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="mx-4 mt-3 px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="bg-surface border-b border-line px-4 flex gap-1 overflow-x-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = active?.key === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition ${
                isActive
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {Icon && <Icon className="w-3.5 h-3.5" />}
              {tab.label}
              {tab.badge}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto p-4">{active?.content}</div>
    </div>
  );
};

export default DocumentDetailShell;
