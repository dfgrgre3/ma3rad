import React from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { FacilityActiveBody } from './FacilityActiveBody';
import { tabs } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const FacilityMainPanel: React.FC<Props> = ({ ctx }) => {
  const { activeTab, activeTabInfo, assets, canManage, contracts, loading, locations, openForm, safetyRecords, search, setActiveTab, setSearch, workOrders } = ctx;
  return (
    <>
      <section className="overflow-hidden border border-line bg-surface">
        <div className="flex flex-col gap-3 border-b border-line px-4 pt-3 md:flex-row md:items-center md:justify-between">
          <nav className="flex gap-1 overflow-x-auto" aria-label="أقسام إدارة المنشأة">{tabs.map(({ key, label, icon: Icon }) => <button key={key} onClick={() => { setActiveTab(key); setSearch(''); }} className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-3 text-sm font-bold transition ${activeTab === key ? 'border-success text-success' : 'border-transparent text-muted hover:text-ink'}`}><Icon size={16} />{label}</button>)}</nav>
          <label className="mb-2 flex h-9 min-w-[220px] items-center gap-2 border border-line px-3 text-muted md:mb-0"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="بحث في السجلات" className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted" /></label>
        </div>
        {loading ? <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted"><RefreshCw className="animate-spin" size={17} /> جارٍ تحميل البيانات</div>
          : (activeTab === 'locations' && !locations.length || activeTab === 'assets' && !assets.length || activeTab === 'machines' && !assets.some((i) => i.isMachine && !i.archivedAt) || activeTab === 'maintenance' && !workOrders.length || activeTab === 'contracts' && !contracts.length || activeTab === 'safety' && !safetyRecords.length)
            ? <div className="py-16 text-center"><div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center bg-surface-sunken text-muted"><activeTabInfo.icon size={22} /></div><h2 className="font-bold text-ink">لا توجد سجلات في هذا القسم</h2><p className="mt-1 text-sm text-muted">ابدأ بإضافة أول سجل ليظهر هنا.</p>{canManage && <button onClick={() => openForm(activeTab)} className="mt-4 inline-flex items-center gap-2 border border-success px-3 py-2 text-sm font-bold text-success hover:bg-success-soft"><Plus size={16} /> إضافة سجل</button>}</div>
            : <FacilityActiveBody ctx={ctx} />}
      </section>
    </>
  );
};
