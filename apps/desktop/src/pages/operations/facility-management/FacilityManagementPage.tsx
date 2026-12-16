import React from 'react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { AlertTriangle, Building2, Plus, RefreshCw, X } from 'lucide-react';
import { useFacilityManagement } from './useFacilityManagement';
import { FacilitySummaryCards } from './components/FacilitySummaryCards';
import { FacilityScheduleCards } from './components/FacilityScheduleCards';
import { FacilityLinkedCosts } from './components/FacilityLinkedCosts';
import { FacilityMainPanel } from './components/FacilityMainPanel';
import { FacilityFormModal } from './components/FacilityFormModal';
import { FacilityWorkOrderModal } from './components/FacilityWorkOrderModal';
import { FacilityMachineModal } from './components/FacilityMachineModal';

export const FacilityManagementPage: React.FC = () => {
  const ctx = useFacilityManagement();
  const { activeTab, assets, canManage, contracts, error, load, locations, modalOpen, notice, openForm, setNotice, woDetailId } = ctx;

  return (
    <main className="mx-auto max-w-[1500px] space-y-5 p-4 pb-10 md:p-6">
      <PageHeader
        eyebrow="إدارة المنشأة"
        icon={<Building2 size={17} />}
        title="المرافق والأصول التشغيلية"
        description="المواقع، الأصول، أوامر العمل، العقود، وسجلات السلامة مع دورة حياة كاملة وسجل تغييرات."
        actions={<>
          <button onClick={load} title="تحديث" className="inline-flex h-10 w-10 items-center justify-center rounded border border-line-strong bg-surface text-ink-secondary hover:bg-surface-muted"><RefreshCw size={17} /></button>
          {canManage && <ActivityGate element="new-site"><button onClick={() => openForm(activeTab)} className="inline-flex h-10 items-center gap-2 rounded bg-success px-4 text-sm font-bold text-white hover:bg-success"><Plus size={17} /> إضافة {activeTab === 'locations' ? 'موقع' : activeTab === 'assets' ? 'أصل' : activeTab === 'machines' ? 'ماكينة' : activeTab === 'maintenance' ? 'طلب صيانة' : activeTab === 'contracts' ? 'عقد' : 'سجل سلامة'}</button></ActivityGate>}
        </>}
      />

      {notice && <div className="flex items-center justify-between border border-success-border bg-success-soft px-4 py-2 text-sm text-success"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="إغلاق" className="p-1"><X size={15} /></button></div>}
      {error && !modalOpen && !woDetailId && <div role="alert" className="flex items-center gap-2 border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger"><AlertTriangle size={17} />{error}</div>}

      <FacilitySummaryCards ctx={ctx} />

      <FacilityScheduleCards ctx={ctx} />

      <FacilityLinkedCosts ctx={ctx} />

      <FacilityMainPanel ctx={ctx} />

      <FacilityFormModal ctx={ctx} />

      <FacilityWorkOrderModal ctx={ctx} />

      <FacilityMachineModal ctx={ctx} />
    </main>
  );
};
