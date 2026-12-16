import React, { useState } from 'react';
import { Clock, CalendarDays, Users } from 'lucide-react';
import { ShiftDefinitionsTab } from './ShiftDefinitionsTab';
import { ShiftScheduleTab } from './ShiftScheduleTab';
import { ShiftLaborRequirementsTab } from './ShiftLaborRequirementsTab';

type ShiftTabKey = 'definitions' | 'schedule' | 'labor';

export const ShiftManagementPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ShiftTabKey>('definitions');

  const tabs: Array<{ key: ShiftTabKey; label: string; icon: React.ReactNode }> = [
    { key: 'definitions', label: '8.1 تعريف الورديات (القوالب)', icon: <Clock className="w-4 h-4" /> },
    { key: 'schedule', label: '8.2 جدول الورديات والتوزيع', icon: <CalendarDays className="w-4 h-4" /> },
    { key: 'labor', label: '8.3 احتياجات العمالة للورديات', icon: <Users className="w-4 h-4" /> },
  ];

  return (
    <div className="p-6 space-y-6" dir="rtl">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-ink">إدارة الورديات وجداول العمل (Shift Management)</h1>
        <p className="text-sm text-muted">
          فصل قوالب الورديات وقواعدها عن جداول التوزيع اليومية، وربطها باحتياجات العمالة لخطوط الإنتاج.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeTab === tab.key
                ? 'bg-primary text-white shadow-sm'
                : 'bg-white text-ink-secondary border border-line hover:bg-surface-muted'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'definitions' && <ShiftDefinitionsTab />}
      {activeTab === 'schedule' && <ShiftScheduleTab />}
      {activeTab === 'labor' && <ShiftLaborRequirementsTab />}
    </div>
  );
};

