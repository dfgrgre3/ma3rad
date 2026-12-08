import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { createRoutedCmmsService } from '../../../services/domains/operations/cmmsLanOps';
import { CmmsDashboardTab } from './tabs/CmmsDashboardTab';
import { AssetsTab } from './tabs/AssetsTab';
import { PmTab } from './tabs/PmTab';
import { BreakdownsTab } from './tabs/BreakdownsTab';
import { WorkOrdersTab } from './tabs/WorkOrdersTab';
import { PartsTab } from './tabs/PartsTab';
import { UtilitiesTab } from './tabs/UtilitiesTab';
import { LegacyTab } from './tabs/LegacyTab';
import { FailureAnalysisTab } from './tabs/FailureAnalysisTab';

export type CmmsTabId =
  | 'dashboard' | 'assets' | 'pm' | 'breakdowns'
  | 'workorders' | 'parts' | 'utilities' | 'failures' | 'legacy';

const TABS: Array<{ id: CmmsTabId; label: string }> = [
  { id: 'dashboard', label: 'لوحة الصيانة' },
  { id: 'assets', label: 'سجل المعدات' },
  { id: 'pm', label: 'الصيانة الوقائية' },
  { id: 'breakdowns', label: 'بلاغات الأعطال' },
  { id: 'workorders', label: 'أوامر الصيانة' },
  { id: 'parts', label: 'قطع الغيار' },
  { id: 'utilities', label: 'الاستهلاك والمرافق' },
  { id: 'failures', label: 'تحليل الأعطال' },
  { id: 'legacy', label: 'السجلات الحالية' },
];

export const MaintenanceHubPage: React.FC = () => {
  const service = useMemo(() => createRoutedCmmsService(), []);
  const [searchParams] = useSearchParams();
  const initialTab = TABS.some((t) => t.id === searchParams.get('tab'))
    ? (searchParams.get('tab') as CmmsTabId)
    : 'dashboard';
  const [tab, setTab] = useState<CmmsTabId>(initialTab);
  const [refreshKey, setRefreshKey] = useState(0);
  const reload = () => setRefreshKey((k) => k + 1);

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Wrench className="h-5 w-5" />}
        eyebrow="الصيانة وإدارة المعدات CMMS"
        title="نظام صيانة المعدات"
        description="منع توقف المصنع المفاجئ وتحديد تكلفة الصيانة لكل ماكينة: لوحة مؤشرات، سجل معدات، صيانة وقائية، بلاغات أعطال، أوامر عمل، قطع غيار، ومرافق."
      />

      <section className="flex flex-wrap gap-1.5 rounded-[2px] border border-line bg-surface p-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-[2px] px-3 py-1.5 text-xs font-bold transition-colors ${
              tab === t.id ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary hover:bg-line'
            }`}
          >
            {t.label}
          </button>
        ))}
      </section>

      {tab === 'dashboard' && <CmmsDashboardTab service={service} refreshKey={refreshKey} onChanged={reload} onNavigate={setTab} />}
      {tab === 'assets' && <AssetsTab service={service} refreshKey={refreshKey} onChanged={reload} onNavigate={setTab} />}
      {tab === 'pm' && <PmTab service={service} refreshKey={refreshKey} onChanged={reload} onNavigate={setTab} />}
      {tab === 'breakdowns' && <BreakdownsTab service={service} refreshKey={refreshKey} onChanged={reload} onNavigate={setTab} />}
      {tab === 'workorders' && <WorkOrdersTab service={service} refreshKey={refreshKey} onChanged={reload} onNavigate={setTab} />}
      {tab === 'parts' && <PartsTab service={service} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'utilities' && <UtilitiesTab service={service} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'failures' && <FailureAnalysisTab service={service} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'legacy' && <LegacyTab />}
    </div>
  );
};

export default MaintenanceHubPage;
