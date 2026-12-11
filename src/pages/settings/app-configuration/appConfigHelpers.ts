import React from 'react';
import { Boxes, History, LayoutList, Settings2, SlidersHorizontal, Sparkles, Type } from 'lucide-react';
import { type AppConfigDomain, type AppConfigEntry } from '../../../config/appConfiguration';
import { NAV_GROUPS } from '../../../config/navigation';

export const inputCls =
  'w-full rounded-xl border border-line bg-surface-muted px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/30 ';

export const labelCls = 'mb-1 block text-[11px] font-bold text-ink-secondary ';

export type TabId = 'overview' | 'pages' | 'sections' | 'fields' | 'texts' | 'policies' | 'history';

export const TABS: Array<{ id: TabId; label: string; icon: React.ElementType }> = [
  { id: 'overview', label: 'نظرة عامة', icon: Sparkles },
  { id: 'pages', label: 'الصفحات', icon: LayoutList },
  { id: 'sections', label: 'الأقسام', icon: Boxes },
  { id: 'fields', label: 'الحقول', icon: SlidersHorizontal },
  { id: 'texts', label: 'النصوص', icon: Type },
  { id: 'policies', label: 'السياسات والترقيم', icon: Settings2 },
  { id: 'history', label: 'السجل والإصدارات', icon: History },
];

export const NAV_LABELS = new Map(NAV_GROUPS.flatMap((group) => group.items.map((item) => [item.to, item.label])));

export function defaultEntry(domain: AppConfigDomain, key: string): AppConfigEntry {
  return { domain, key, enabled: true, label: '', value: '', props: {} };
}

export function entryKey(domain: AppConfigDomain, key: string): string {
  return `${domain}:${key}`;
}

export function newRuleId(): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14);
  return `rule_${random}`;
}
