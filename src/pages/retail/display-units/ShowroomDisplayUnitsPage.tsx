import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { showroomDisplayDomain } from '../../../services/domains/lan/routedDomains';
import { LayoutGrid, Pencil, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, CardHeader, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { ProductService } from '../../../services/domains/products/ProductService';
import {
  ShowroomDisplayService,
  UNIT_STATUS_LABEL,
  UNIT_TYPE_LABEL,
  type DisplayUnit,
  type DisplayUnitStatus,
  type DisplayUnitType,
  type ShowroomDisplayStats,
  type ShowroomZone,
} from '../../../services/domains/retail/ShowroomDisplayService';

const STATUS_CLS: Record<DisplayUnitStatus, string> = {
  ACTIVE: 'bg-success-soft text-success',
  EMPTY: 'bg-warning-soft text-warning',
  MAINTENANCE: 'bg-accent-soft text-primary',
  RETIRED: 'bg-surface-sunken text-ink-secondary',
};

const inputCls = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm';

interface ZoneForm { id?: string; name: string; code: string; floor: string; areaM2: string; notes: string }
interface UnitForm {
  id?: string; zoneId: string; name: string; code: string; unitType: DisplayUnitType; productId: string;
  quantityOnDisplay: string; capacity: string; status: DisplayUnitStatus; notes: string;
}

const emptyZone: ZoneForm = { name: '', code: '', floor: '', areaM2: '', notes: '' };
const emptyUnit = (zoneId = ''): UnitForm => ({
  zoneId, name: '', code: '', unitType: 'STAND', productId: '', quantityOnDisplay: '', capacity: '', status: 'ACTIVE', notes: '',
});

export const ShowroomDisplayUnitsPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canView = can('sales.view');
  const canEdit = can('sales.create');
  const service = useMemo(() => showroomDisplayDomain.create(), []);

  const [zones, setZones] = useState<ShowroomZone[]>([]);
  const [units, setUnits] = useState<DisplayUnit[]>([]);
  const [stats, setStats] = useState<ShowroomDisplayStats | null>(null);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [zoneFilter, setZoneFilter] = useState('');
  const [zoneForm, setZoneForm] = useState<ZoneForm | null>(null);
  const [unitForm, setUnitForm] = useState<UnitForm | null>(null);

  const load = useCallback(() => {
    try {
      setZones(service.listZones());
      setUnits(service.listUnits());
      setStats(service.getStats());
    } catch (e: any) {
      toast.error(e?.message || 'تعذر تحميل بيانات الصالة.');
    }
  }, [service, toast]);

  useEffect(() => {
    if (!canView) return;
    load();
    try {
      setProducts(new ProductService().getAllProducts().map((p: any) => ({ id: p.id, name: p.name })));
    } catch { /* product picker is optional */ }
  }, [canView, load]);

  const run = async (fn: () => unknown, ok: string) => {
    try { await fn(); toast.success(ok); load(); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية.'); }
  };

  const saveZone = () => {
    if (!zoneForm) return;
    run(async () => {
      await service.saveZone({ name: zoneForm.name, code: zoneForm.code, floor: zoneForm.floor, areaM2: Number(zoneForm.areaM2), notes: zoneForm.notes }, zoneForm.id);
      setZoneForm(null);
    }, 'تم حفظ المنطقة.');
  };

  const saveUnit = () => {
    if (!unitForm) return;
    run(async () => {
      await service.saveUnit({
        zoneId: unitForm.zoneId, name: unitForm.name, code: unitForm.code, unitType: unitForm.unitType,
        productId: unitForm.productId || null, quantityOnDisplay: Number(unitForm.quantityOnDisplay),
        capacity: Number(unitForm.capacity), status: unitForm.status, notes: unitForm.notes,
      }, unitForm.id);
      setUnitForm(null);
    }, 'تم حفظ وحدة العرض.');
  };

  if (!canView) {
    return (
      <div className="space-y-4">
        <PageHeader title="وحدات العرض ومناطق الصالة" />
        <Card><p className="py-10 text-center text-sm text-muted">لا تملك صلاحية عرض هذه الصفحة.</p></Card>
      </div>
    );
  }

  const visibleUnits = zoneFilter ? units.filter((u) => u.zoneId === zoneFilter) : units;

  return (
    <div className="space-y-4">
      <PageHeader
        title="وحدات العرض ومناطق الصالة"
        description="تقسيم صالة المعرض إلى مناطق، وتتبّع كل ستاند أو رف أو فاترينة والصنف المعروض عليه."
        icon={<LayoutGrid size={22} />}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="المناطق" value={stats?.zones ?? 0} />
        <StatCard label="المساحة (م²)" value={stats?.totalAreaM2 ?? 0} />
        <StatCard label="وحدات قيد العرض" value={stats?.occupied ?? 0} tone="default" />
        <StatCard label="وحدات فارغة" value={stats?.empty ?? 0} tone={stats?.empty ? 'warning' : 'default'} />
        <StatCard label="في الصيانة" value={stats?.maintenance ?? 0} />
      </div>

      <Card>
        <CardHeader
          title="مناطق الصالة"
          actions={canEdit ? <Button size="sm" onClick={() => setZoneForm({ ...emptyZone })}><Plus size={14} /> منطقة جديدة</Button> : undefined}
        />
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {zones.length === 0 && <p className="col-span-full py-6 text-center text-sm text-muted">لم تُسجَّل مناطق بعد.</p>}
          {zones.map((z) => (
            <div key={z.id} className={`rounded-lg border p-3 ${zoneFilter === z.id ? 'border-[var(--color-primary,#0f766e)]' : 'border-line'}`}>
              <button type="button" className="w-full text-start" onClick={() => setZoneFilter(zoneFilter === z.id ? '' : z.id)}>
                <p className="font-bold text-ink">{z.name} <span className="text-[11px] font-normal text-muted">{z.code}</span></p>
                <p className="text-xs text-muted">{z.floor || 'بدون دور'} · {z.areaM2} م² · {z.unitCount} وحدة</p>
              </button>
              {canEdit && (
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setZoneForm({ id: z.id, name: z.name, code: z.code, floor: z.floor, areaM2: String(z.areaM2 || ''), notes: z.notes })}><Pencil size={13} /></Button>
                  <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('حذف هذه المنطقة؟')) run(() => service.deleteZone(z.id), 'تم حذف المنطقة.'); }}><Trash2 size={13} /></Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader
          title={zoneFilter ? `وحدات العرض — ${zones.find((z) => z.id === zoneFilter)?.name ?? ''}` : 'وحدات العرض'}
          actions={canEdit ? (
            <Button size="sm" disabled={zones.length === 0} onClick={() => setUnitForm(emptyUnit(zoneFilter || zones[0]?.id))}>
              <Plus size={14} /> وحدة جديدة
            </Button>
          ) : undefined}
        />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                {['الكود', 'الوحدة', 'المنطقة', 'النوع', 'الصنف المعروض', 'الكمية / السعة', 'الحالة', ''].map((h) => (
                  <th key={h} className="py-2 pe-3 text-start font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleUnits.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-muted">لا توجد وحدات عرض.</td></tr>}
              {visibleUnits.map((u) => (
                <tr key={u.id} className="border-b border-line">
                  <td className="py-2 pe-3">{u.code}</td>
                  <td className="py-2 pe-3 font-medium">{u.name}</td>
                  <td className="py-2 pe-3">{u.zoneName}</td>
                  <td className="py-2 pe-3">{UNIT_TYPE_LABEL[u.unitType]}</td>
                  <td className="py-2 pe-3">{u.productName || '—'}</td>
                  <td className="py-2 pe-3">{u.quantityOnDisplay}{u.capacity ? ` / ${u.capacity}` : ''}</td>
                  <td className="py-2 pe-3"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_CLS[u.status]}`}>{UNIT_STATUS_LABEL[u.status]}</span></td>
                  <td className="py-2">
                    {canEdit && (
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setUnitForm({
                          id: u.id, zoneId: u.zoneId, name: u.name, code: u.code, unitType: u.unitType, productId: u.productId ?? '',
                          quantityOnDisplay: String(u.quantityOnDisplay || ''), capacity: String(u.capacity || ''), status: u.status, notes: u.notes,
                        })}><Pencil size={13} /></Button>
                        <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('حذف وحدة العرض؟')) run(() => service.deleteUnit(u.id), 'تم حذف الوحدة.'); }}><Trash2 size={13} /></Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={!!zoneForm}
        onClose={() => setZoneForm(null)}
        title={zoneForm?.id ? 'تعديل منطقة' : 'منطقة جديدة'}
        footer={<><Button variant="secondary" onClick={() => setZoneForm(null)}>إلغاء</Button><Button onClick={saveZone}>حفظ</Button></>}
      >
        {zoneForm && (
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="اسم المنطقة" required><input className={inputCls} value={zoneForm.name} onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })} /></FormField>
            <FormField label="الكود"><input className={inputCls} value={zoneForm.code} placeholder="تلقائي" onChange={(e) => setZoneForm({ ...zoneForm, code: e.target.value })} /></FormField>
            <FormField label="الدور"><input className={inputCls} value={zoneForm.floor} onChange={(e) => setZoneForm({ ...zoneForm, floor: e.target.value })} /></FormField>
            <FormField label="المساحة (م²)"><input type="number" min={0} className={inputCls} value={zoneForm.areaM2} onChange={(e) => setZoneForm({ ...zoneForm, areaM2: e.target.value })} /></FormField>
            <FormField label="ملاحظات" className="sm:col-span-2"><textarea className={inputCls} value={zoneForm.notes} onChange={(e) => setZoneForm({ ...zoneForm, notes: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>

      <Modal
        open={!!unitForm}
        onClose={() => setUnitForm(null)}
        title={unitForm?.id ? 'تعديل وحدة عرض' : 'وحدة عرض جديدة'}
        footer={<><Button variant="secondary" onClick={() => setUnitForm(null)}>إلغاء</Button><Button onClick={saveUnit}>حفظ</Button></>}
      >
        {unitForm && (
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="اسم الوحدة" required><input className={inputCls} value={unitForm.name} onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })} /></FormField>
            <FormField label="الكود"><input className={inputCls} value={unitForm.code} placeholder="تلقائي" onChange={(e) => setUnitForm({ ...unitForm, code: e.target.value })} /></FormField>
            <FormField label="المنطقة" required>
              <select className={inputCls} value={unitForm.zoneId} onChange={(e) => setUnitForm({ ...unitForm, zoneId: e.target.value })}>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
            </FormField>
            <FormField label="النوع">
              <select className={inputCls} value={unitForm.unitType} onChange={(e) => setUnitForm({ ...unitForm, unitType: e.target.value as DisplayUnitType })}>
                {Object.entries(UNIT_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </FormField>
            <FormField label="الصنف المعروض" className="sm:col-span-2">
              <select className={inputCls} value={unitForm.productId} onChange={(e) => setUnitForm({ ...unitForm, productId: e.target.value })}>
                <option value="">— بدون —</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </FormField>
            <FormField label="الكمية المعروضة"><input type="number" min={0} className={inputCls} value={unitForm.quantityOnDisplay} onChange={(e) => setUnitForm({ ...unitForm, quantityOnDisplay: e.target.value })} /></FormField>
            <FormField label="السعة"><input type="number" min={0} className={inputCls} value={unitForm.capacity} onChange={(e) => setUnitForm({ ...unitForm, capacity: e.target.value })} /></FormField>
            <FormField label="الحالة">
              <select className={inputCls} value={unitForm.status} onChange={(e) => setUnitForm({ ...unitForm, status: e.target.value as DisplayUnitStatus })}>
                {Object.entries(UNIT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </FormField>
            <FormField label="ملاحظات"><input className={inputCls} value={unitForm.notes} onChange={(e) => setUnitForm({ ...unitForm, notes: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default ShowroomDisplayUnitsPage;
