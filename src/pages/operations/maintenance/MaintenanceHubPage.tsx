import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, Search, Wrench } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import {
  MaintenanceHubService,
  type EquipmentCategory,
  type EquipmentItem,
  type MaintenanceOrder,
  type MaintenanceType,
} from '../../../services/domains/operations/MaintenanceHubService';

const CAT_LABEL: Record<EquipmentCategory, string> = {
  FACTORY_MACHINE: 'ماكينة مصنع',
  FLEET_VEHICLE: 'مركبة أسطول',
  PROJECT_EQUIPMENT: 'معدة مشروع',
};

const fmt = (n: number) =>
  new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(Math.round(n)) + ' ج';

export const MaintenanceHubPage: React.FC = () => {
  const service = useMemo(() => new MaintenanceHubService(), []);
  const [tab, setTab] = useState<'orders' | 'equipment'>('orders');
  const [search, setSearch] = useState('');
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [orders, setOrders] = useState<MaintenanceOrder[]>([]);

  useEffect(() => {
    try {
      setEquipment(service.getEquipment());
      setOrders(service.getOrders());
    } catch {
      setEquipment([]);
      setOrders([]);
    }
  }, [service]);

  const [eqForm, setEqForm] = useState({
    name: '',
    category: 'FACTORY_MACHINE' as EquipmentCategory,
    location: '',
    manufacturer: '',
    model: '',
    warrantyUntil: '',
  });

  const [ordForm, setOrdForm] = useState({
    equipmentName: '',
    type: 'PREVENTIVE' as MaintenanceType,
    description: '',
    cost: '',
  });

  const addEquipment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eqForm.name.trim()) return;
    const created = service.addEquipment({
      name: eqForm.name.trim(),
      category: eqForm.category,
      location: eqForm.location.trim() || '—',
      manufacturer: eqForm.manufacturer.trim() || '—',
      model: eqForm.model.trim() || '—',
      warrantyUntil: eqForm.warrantyUntil || '—',
    });
    setEquipment((prev) => [created, ...prev]);
    setEqForm({
      name: '',
      category: 'FACTORY_MACHINE',
      location: '',
      manufacturer: '',
      model: '',
      warrantyUntil: '',
    });
  };

  const addOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ordForm.equipmentName.trim() || !ordForm.description.trim()) return;
    const created = service.addOrder({
      equipmentName: ordForm.equipmentName.trim(),
      type: ordForm.type,
      description: ordForm.description.trim(),
      cost: Number(ordForm.cost) || 0,
    });
    setOrders((prev) => [created, ...prev]);
    setOrdForm({ equipmentName: '', type: 'PREVENTIVE', description: '', cost: '' });
  };

  const openOrders = orders.filter((o) => o.status !== 'COMPLETED').length;
  const totalCost = orders.reduce((s, o) => s + o.cost, 0);
  const downEq = equipment.filter((e) => e.status === 'DOWN').length;

  const filteredOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          !search.trim() ||
          o.orderNumber.toLowerCase().includes(search.toLowerCase()) ||
          o.equipmentName.toLowerCase().includes(search.toLowerCase())
      ),
    [orders, search]
  );

  const filteredEquipment = useMemo(
    () =>
      equipment.filter(
        (e) =>
          !search.trim() ||
          e.code.toLowerCase().includes(search.toLowerCase()) ||
          e.name.toLowerCase().includes(search.toLowerCase())
      ),
    [equipment, search]
  );

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Wrench className="h-5 w-5" />}
        eyebrow="الصيانة والأصول"
        title="مركز الصيانة المستقل (Maintenance Hub)"
        description="إدارة ملفات المعدات والماكينات والأسطول وأوامر الصيانة الوقائية والتصحيحية."
      />

      {/* KPIs */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">إجمالي المعدات</div>
          <div className="mt-1 text-2xl font-black text-ink">{equipment.length}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>أوامر صيانة مفتوحة</span>
            <AlertTriangle className="h-4 w-4 text-warning" />
          </div>
          <div className="mt-1 text-2xl font-black text-warning">{openOrders}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">معدات متوقفة</div>
          <div className="mt-1 text-2xl font-black text-danger">{downEq}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>إجمالي تكلفة الصيانة</span>
            <CheckCircle2 className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-1 text-xl font-black text-primary">{fmt(totalCost)}</div>
        </div>
      </section>

      {/* Tabs & Search */}
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`rounded-[2px] px-3 py-1.5 text-xs font-bold ${
              tab === 'orders' ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'
            }`}
          >
            أوامر الصيانة ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('equipment')}
            className={`rounded-[2px] px-3 py-1.5 text-xs font-bold ${
              tab === 'equipment' ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'
            }`}
          >
            ملفات المعدات ({equipment.length})
          </button>
        </div>

        <div className="relative">
          <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث..."
            className="min-h-8 rounded-[2px] border border-line bg-surface-muted pr-8 pl-3 text-xs focus:border-primary focus:outline-none"
          />
        </div>
      </section>

      {tab === 'orders' ? (
        <>
          <form onSubmit={addOrder} className="grid grid-cols-1 gap-2 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-5">
            <input
              type="text"
              required
              placeholder="اسم المعدة / الماكينة"
              value={ordForm.equipmentName}
              onChange={(e) => setOrdForm((f) => ({ ...f, equipmentName: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <select
              value={ordForm.type}
              onChange={(e) => setOrdForm((f) => ({ ...f, type: e.target.value as MaintenanceType }))}
              className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs"
            >
              <option value="PREVENTIVE">صيانة وقائية مجدولة</option>
              <option value="CORRECTIVE">صيانة تصحيحية (عطل)</option>
            </select>
            <input
              type="text"
              required
              placeholder="وصف العطل / الصيانة"
              value={ordForm.description}
              onChange={(e) => setOrdForm((f) => ({ ...f, description: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2"
            />
            <div className="flex gap-1.5">
              <input
                type="number"
                min={0}
                placeholder="التكلفة"
                value={ordForm.cost}
                onChange={(e) => setOrdForm((f) => ({ ...f, cost: e.target.value }))}
                className="min-w-0 flex-1 rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                أمر
              </button>
            </div>
          </form>

          <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                <tr>
                  <th className="px-3 py-2 font-bold">رقم الأمر</th>
                  <th className="px-3 py-2 font-bold">المعدة</th>
                  <th className="px-3 py-2 font-bold">النوع</th>
                  <th className="px-3 py-2 font-bold">الوصف</th>
                  <th className="px-3 py-2 font-bold">التكلفة</th>
                  <th className="px-3 py-2 font-bold">التاريخ</th>
                  <th className="px-3 py-2 font-bold">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-muted">
                      لا توجد أوامر صيانة مسجلة.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-surface-muted/40">
                      <td className="px-3 py-2.5 font-mono font-bold text-primary">{o.orderNumber}</td>
                      <td className="px-3 py-2.5 font-bold">{o.equipmentName}</td>
                      <td className="px-3 py-2.5">
                        {o.type === 'PREVENTIVE' ? 'وقائية' : 'تصحيحية'}
                      </td>
                      <td className="px-3 py-2.5">{o.description}</td>
                      <td className="px-3 py-2.5 font-bold">{fmt(o.cost)}</td>
                      <td className="px-3 py-2.5 font-mono text-muted">{o.date}</td>
                      <td className="px-3 py-2.5">
                        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">
                          {o.status === 'OPEN' ? 'مفتوح' : o.status === 'IN_PROGRESS' ? 'قيد التنفيذ' : 'مكتمل'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <>
          <form onSubmit={addEquipment} className="grid grid-cols-1 gap-2 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-6">
            <input
              type="text"
              required
              placeholder="اسم المعدة"
              value={eqForm.name}
              onChange={(e) => setEqForm((f) => ({ ...f, name: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <select
              value={eqForm.category}
              onChange={(e) => setEqForm((f) => ({ ...f, category: e.target.value as EquipmentCategory }))}
              className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs"
            >
              {Object.entries(CAT_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <input
              type="text"
              placeholder="الموقع / المصنع"
              value={eqForm.location}
              onChange={(e) => setEqForm((f) => ({ ...f, location: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              placeholder="الشركة المصنعة"
              value={eqForm.manufacturer}
              onChange={(e) => setEqForm((f) => ({ ...f, manufacturer: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              placeholder="الموديل"
              value={eqForm.model}
              onChange={(e) => setEqForm((f) => ({ ...f, model: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              إضافة معدة
            </button>
          </form>

          <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                <tr>
                  <th className="px-3 py-2 font-bold">الكود</th>
                  <th className="px-3 py-2 font-bold">المعدة</th>
                  <th className="px-3 py-2 font-bold">التصنيف</th>
                  <th className="px-3 py-2 font-bold">الموقع</th>
                  <th className="px-3 py-2 font-bold">المصنع / الموديل</th>
                  <th className="px-3 py-2 font-bold">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredEquipment.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-muted">
                      لا توجد معدات مسجلة.
                    </td>
                  </tr>
                ) : (
                  filteredEquipment.map((eq) => (
                    <tr key={eq.id} className="hover:bg-surface-muted/40">
                      <td className="px-3 py-2.5 font-mono font-bold text-primary">{eq.code}</td>
                      <td className="px-3 py-2.5 font-bold">{eq.name}</td>
                      <td className="px-3 py-2.5">{CAT_LABEL[eq.category]}</td>
                      <td className="px-3 py-2.5">{eq.location}</td>
                      <td className="px-3 py-2.5">{eq.manufacturer} · {eq.model}</td>
                      <td className="px-3 py-2.5">
                        <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">
                          تعمل
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
};
export default MaintenanceHubPage;
