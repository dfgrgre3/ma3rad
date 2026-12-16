import React from 'react';
import { Button } from '../../../../components/ui/Button';

export type FullControlTab = 'PAGES' | 'UPDATES' | 'COMMANDS' | 'CLOUD_ORDERS' | 'TEMPLATES' | 'CHANGELOG';

const TABS: Array<{ id: FullControlTab; label: string }> = [
  { id: 'PAGES', label: 'الصفحات والعناصر' },
  { id: 'UPDATES', label: 'التحكم في التحديثات لكل عميل' },
  { id: 'COMMANDS', label: 'أوامر فورية للعملاء' },
  { id: 'CLOUD_ORDERS', label: 'الطلب السحابي' },
  { id: 'TEMPLATES', label: 'القوالب' },
  { id: 'CHANGELOG', label: 'سجل التغييرات' },
];

interface Props {
  activeTab: FullControlTab;
  onChange: (tab: FullControlTab) => void;
}

export const FullControlPageHeaderTabs: React.FC<Props> = ({ activeTab, onChange }) => (
  <div className="flex gap-2">
    {TABS.map((tab) => (
      <Button
        key={tab.id}
        variant={activeTab === tab.id ? 'primary' : 'secondary'}
        size="sm"
        onClick={() => onChange(tab.id)}
      >
        {tab.label}
      </Button>
    ))}
  </div>
);
