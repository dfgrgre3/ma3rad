import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Settings2 } from 'lucide-react';
import type { ActivityKpiCard, ActivityKpiGroup, ActivityKpiTone } from '../../../services/domains/dashboard/ActivityDashboardService';
import { useDashboardPrefs } from '../../../hooks/domains/dashboard/useDashboardPrefs';
import { DashboardPreferencesService } from '../../../services/domains/dashboard/DashboardPreferencesService';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/Button';
import { useTheme } from '../../../contexts/useTheme';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';
import { useBusinessProfileMeta } from '../../../hooks/domains/config/useBusinessTerm';

const TONE_VALUE_CLASS: Record<ActivityKpiTone, string> = {
  default: 'text-ink ',
  positive: 'text-success ',
  negative: 'text-danger ',
  warning: 'text-warning ',
};

const KpiCard: React.FC<{ card: ActivityKpiCard; onOpen?: () => void }> = ({ card, onOpen }) => {
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const clickable = Boolean(card.to);
  const handleClick = () => {
    if (card.to) navigate(card.to);
    onOpen?.();
  };
  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={!clickable}
      className={`min-w-0 rounded-xl border px-3 py-2.5 text-right transition ${
        isDark ? 'border-line-strong bg-primary/60' : 'border-line bg-surface'
      } ${clickable ? 'hover:border-primary/50 hover:shadow-sm cursor-pointer' : 'cursor-default'}`}
    >
      <div className="truncate text-[11px] font-semibold text-muted ">{card.label}</div>
      <div className={`mt-0.5 truncate text-lg font-bold ${TONE_VALUE_CLASS[card.tone ?? 'default']}`} dir="ltr">
        {card.value}
      </div>
      {card.hint && <div className="truncate text-[10px] text-muted ">{card.hint}</div>}
    </button>
  );
};

/**
 * Grouped, collapsible KPI board for activity dashboards (used by the
 * manufacturing activity). Card visibility is persisted per user through
 * DashboardPreferencesService (`activityKpiHidden`); group collapse state is
 * session-local.
 */
export const ActivityKpiGroups: React.FC<{ groups: ActivityKpiGroup[] }> = ({ groups }) => {
  const prefs = useDashboardPrefs();
  const ui = useActivityElements('/dashboard/activity');
  const profileMeta = useBusinessProfileMeta();
  const isCustom = profileMeta.businessType === 'custom';
  const activityName = profileMeta.label;
  const t = (id: string, fallback: string, customText?: (name: string) => string) =>
    isCustom && customText ? customText(activityName) : ui[id]?.label ?? fallback;
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const { isDark } = useTheme();

  const hiddenMap = useMemo(() => prefs.activityKpiHidden ?? {}, [prefs.activityKpiHidden]);
  const visibleGroups = useMemo(
    () => groups
      .map((group) => ({
        ...group,
        cards: group.cards.filter((card) => !(hiddenMap[group.id] ?? []).includes(card.id)),
      }))
      .filter((group) => group.cards.length > 0),
    [groups, hiddenMap],
  );

  const saveHidden = (next: Record<string, string[]>) => {
    const current = DashboardPreferencesService.getPreferences();
    const { activityKpiHidden: _removed, ...rest } = current;
    DashboardPreferencesService.savePreferences(
      Object.keys(next).length ? { ...rest, activityKpiHidden: next } : rest,
    );
  };

  const toggleCard = (groupId: string, cardId: string, visible: boolean) => {
    const current = { ...(prefs.activityKpiHidden ?? {}) };
    const hidden = new Set(current[groupId] ?? []);
    if (visible) hidden.delete(cardId); else hidden.add(cardId);
    const next = { ...current };
    if (hidden.size) next[groupId] = [...hidden]; else delete next[groupId];
    saveHidden(next);
  };

  if (visibleGroups.length === 0) {
    return (
      <div className={`rounded-xl border p-4 text-center text-xs font-semibold text-muted ${isDark ? 'border-line-strong bg-primary/60' : 'border-line bg-surface'}`}>
        {t('activity-kpi-empty', 'كل بطاقات المؤشرات مخفية — أعد إظهارها من زر «تخصيص البطاقات».', (name) => `كل بطاقات مؤشرات ${name} مخفية — أعد إظهارها من زر «تخصيص البطاقات».`)}
        <button type="button" onClick={() => setCustomizeOpen(true)} className="mr-2 font-bold text-primary underline">
          {t('activity-kpi-customize', 'تخصيص البطاقات', (name) => `تخصيص بطاقات ${name}`)}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-bold text-muted ">{t('activity-kpi-board-title', 'بطاقات مؤشرات الأداء', (name) => `بطاقات مؤشرات ${name}`)}</div>
        <button
          type="button"
          onClick={() => setCustomizeOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9d9d9] bg-surface px-2.5 py-1 text-[11px] font-bold text-[#4d4d4d] transition hover:border-[#0078d4] hover:text-[#0078d4] dark:border-[#3d3d3d] dark:bg-[#2b2b2b] dark:text-[#c8c8c8]"
        >
          <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
          {t('activity-kpi-customize', 'تخصيص البطاقات', (name) => `تخصيص بطاقات ${name}`)}
        </button>
      </div>

      {visibleGroups.map((group) => {
        const isCollapsed = collapsed[group.id] ?? false;
        return (
          <section
            key={group.id}
            className={`min-w-0 rounded-xl border ${isDark ? 'border-line-strong bg-primary/40' : 'border-line bg-surface-muted/50'}`}
          >
            <button
              type="button"
              onClick={() => setCollapsed((prev) => ({ ...prev, [group.id]: !isCollapsed }))}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-right"
              aria-expanded={!isCollapsed}
            >
              <span className="text-xs font-bold text-ink-secondary ">{group.title}</span>
              <span className="flex items-center gap-2">
                <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-bold text-muted " dir="ltr">
                  {group.cards.length}
                </span>
                <ChevronDown className={`h-4 w-4 text-muted transition-transform ${isCollapsed ? '-rotate-90' : ''}`} aria-hidden="true" />
              </span>
            </button>
            {!isCollapsed && (
              <div className="grid grid-cols-2 gap-2 px-3 pb-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
                {group.cards.map((card) => (
                  <KpiCard key={card.id} card={card} />
                ))}
              </div>
            )}
          </section>
        );
      })}

      <Modal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        title={t('activity-kpi-customize-title', 'تخصيص بطاقات المؤشرات', (name) => `تخصيص بطاقات مؤشرات ${name}`)}
        description={t('activity-kpi-customize-desc', 'اختر البطاقات الظاهرة في كل مجموعة. تُحفظ التفضيلات لحسابك فقط.', (name) => `اختر البطاقات الظاهرة في كل مجموعة لمؤشرات ${name}. تُحفظ التفضيلات لحسابك فقط.`)}
        size="lg"
        footer={
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                const { activityKpiHidden: _removed, ...rest } = DashboardPreferencesService.getPreferences();
                DashboardPreferencesService.savePreferences(rest);
              }}
            >
              {t('activity-kpi-show-all', 'إظهار الكل')}
            </Button>
            <Button variant="primary" onClick={() => setCustomizeOpen(false)}>{t('activity-kpi-done', 'تم')}</Button>
          </div>
        }
      >
        <div className="space-y-4">
          {groups.map((group) => {
            const hidden = new Set(hiddenMap[group.id] ?? []);
            return (
              <div key={group.id}>
                <div className="mb-1.5 text-xs font-bold text-ink-secondary ">{group.title}</div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {group.cards.map((card) => {
                    const visible = !hidden.has(card.id);
                    return (
                      <label
                        key={card.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                          visible
                            ? 'border-line bg-surface text-ink '
                            : 'border-line bg-surface-sunken text-muted line-through opacity-70'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 accent-primary"
                          checked={visible}
                          onChange={(e) => toggleCard(group.id, card.id, e.target.checked)}
                        />
                        <span className="min-w-0 flex-1 truncate">{card.label}</span>
                        {visible && <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />}
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Modal>
    </div>
  );
};

export default ActivityKpiGroups;
