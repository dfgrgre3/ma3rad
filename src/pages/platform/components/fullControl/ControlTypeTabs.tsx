import React from 'react';
import { MousePointerClick, Type, FormInput, List, Table, Palette } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';
import type { ControlType } from './controlTypes';

interface Props {
  activeControlType: ControlType;
  setActiveControlType: (type: ControlType) => void;
  activePage: PageControlConfig;
}

const TABS: Array<{ type: ControlType; label: string; icon?: React.ReactNode }> = [
  { type: 'buttons', label: 'الأزرار', icon: <MousePointerClick className="h-3.5 w-3.5 ml-1" /> },
  { type: 'texts', label: 'النصوص', icon: <Type className="h-3.5 w-3.5 ml-1" /> },
  { type: 'inputs', label: 'حقول الإدخال', icon: <FormInput className="h-3.5 w-3.5 ml-1" /> },
  { type: 'dropdowns', label: 'القوائم المنسدلة', icon: <List className="h-3.5 w-3.5 ml-1" /> },
  { type: 'tables', label: 'الجداول', icon: <Table className="h-3.5 w-3.5 ml-1" /> },
  { type: 'styles', label: 'التنسيق', icon: <Palette className="h-3.5 w-3.5 ml-1" /> },
  { type: 'links', label: 'روابط' },
  { type: 'images', label: 'صور' },
  { type: 'videos', label: 'فيديو' },
  { type: 'containers', label: 'حاويات' },
  { type: 'sections', label: 'أقسام' },
  { type: 'banners', label: 'إشعارات' },
];

export const ControlTypeTabs: React.FC<Props> = ({ activeControlType, setActiveControlType, activePage }) => (
  <div className="flex flex-wrap gap-2 border-b border-line pb-3">
    {TABS.map((tab) => (
      <Button
        key={tab.type}
        variant={activeControlType === tab.type ? 'primary' : 'secondary'}
        size="sm"
        onClick={() => setActiveControlType(tab.type)}
      >
        {tab.icon}
        {tab.label} ({activePage[tab.type]?.length ?? 0})
      </Button>
    ))}
  </div>
);
