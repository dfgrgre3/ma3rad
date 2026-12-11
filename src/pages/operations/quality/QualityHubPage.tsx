import React, { useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { createRoutedQmsService, createRoutedQmsLabService, createRoutedQmsAuditService, createRoutedQualityHubService, type RoutedQmsService, type RoutedQmsLabService, type RoutedQmsAuditService, type RoutedQualityHubService } from '../../../services/domains/operations/qmsLanOps';
import { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
import { createRoutedManufacturingService, type RoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { DashboardTab } from './tabs/DashboardTab';
import { PlansTab } from './tabs/PlansTab';
import { IncomingTab } from './tabs/IncomingTab';
import { InProcessTab } from './tabs/InProcessTab';
import { FinalTab } from './tabs/FinalTab';
import { NcTab } from './tabs/NcTab';
import { CapaTab } from './tabs/CapaTab';
import { InstrumentsTab } from './tabs/InstrumentsTab';
import { TraceTab } from './tabs/TraceTab';
import { LabTab } from './tabs/LabTab';
import { AuditsTab } from './tabs/AuditsTab';
import { SpcTab } from './tabs/SpcTab';

export type QmsTabId =
  | 'dashboard' | 'plans' | 'incoming' | 'inprocess' | 'final'
  | 'nc' | 'capa' | 'instruments' | 'trace' | 'lab' | 'audits' | 'spc';

const TABS: Array<{ id: QmsTabId; label: string }> = [
  { id: 'dashboard', label: 'لوحة الجودة' },
  { id: 'plans', label: 'خطط الفحص' },
  { id: 'incoming', label: 'فحص الخامات الواردة' },
  { id: 'inprocess', label: 'فحص أثناء التصنيع' },
  { id: 'final', label: 'الفحص النهائي' },
  { id: 'nc', label: 'حالات عدم المطابقة' },
  { id: 'capa', label: 'الإجراءات التصحيحية CAPA' },
  { id: 'instruments', label: 'أجهزة القياس والمعايرة' },
  { id: 'trace', label: 'تتبع المنتج' },
  { id: 'lab', label: 'المعمل والاختبارات' },
  { id: 'audits', label: 'التدقيق الداخلي' },
  { id: 'spc', label: 'الرقابة الإحصائية SPC' },
];

export interface QmsServices {
  qms: RoutedQmsService;
  legacy: RoutedQualityHubService;
  lab: RoutedQmsLabService;
  audit: RoutedQmsAuditService;
  mfg: RoutedManufacturingService | null;
}

export const QualityHubPage: React.FC = () => {
  const services = useMemo<QmsServices>(() => ({
    qms: createRoutedQmsService(),
    legacy: createRoutedQualityHubService(),
    lab: createRoutedQmsLabService(),
    audit: createRoutedQmsAuditService(),
    mfg: (() => { try { return createRoutedManufacturingService(); } catch { return null; } })(),
  }), []);
  const [tab, setTab] = useState<QmsTabId>('dashboard');
  const [refreshKey, setRefreshKey] = useState(0);
  const reload = () => setRefreshKey((k) => k + 1);

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<ClipboardCheck className="h-5 w-5" />}
        eyebrow="إدارة الجودة الشاملة QMS"
        title="نظام إدارة الجودة"
        description="جودة مرتبطة بكل خطوة تصنيع: خطط الفحص، فحص الوارد وأثناء الإنتاج والنهائي، عدم المطابقة، CAPA، المعايرة، والتتبع الكامل."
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

      {tab === 'dashboard' && <DashboardTab services={services} refreshKey={refreshKey} onChanged={reload} onNavigate={setTab} />}
      {tab === 'plans' && <PlansTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'incoming' && <IncomingTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'inprocess' && <InProcessTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'final' && <FinalTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'nc' && <NcTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'capa' && <CapaTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'instruments' && <InstrumentsTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'trace' && <TraceTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'lab' && <LabTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'audits' && <AuditsTab services={services} refreshKey={refreshKey} onChanged={reload} />}
      {tab === 'spc' && <SpcTab services={services} refreshKey={refreshKey} onChanged={reload} />}
    </div>
  );
};

export default QualityHubPage;
