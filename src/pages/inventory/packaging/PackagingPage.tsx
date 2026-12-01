import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, Package, Plus, Printer } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { LabelCard, LabelPrintArea } from '../../../components/labels/LabelCard';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
import { PickingService } from '../../../services/domains/inventory/PickingService';
import {
  LABEL_FIELDS, PackagingService, type LabelField, type LabelPayload, type LabelTemplate, type LoadUnit,
  type LoadUnitTree, type PrintRecord, type UnitSource, type UnitStatus, type UnitType,
} from '../../../services/domains/inventory/PackagingService';

const STATUS: Record<UnitStatus, { label: string; cls: string }> = {
  OPEN: { label: 'مفتوحة', cls: 'bg-warning-soft text-warning' },
  SEALED: { label: 'مختومة', cls: 'bg-success-soft text-success' },
  SHIPPED: { label: 'مشحونة', cls: 'bg-info-soft text-info' },
  DISSOLVED: { label: 'ملغاة', cls: 'bg-danger-soft text-danger' },
};
const UNIT_LABEL: Record<UnitType, string> = { CARTON: 'كرتونة', BOX: 'علبة', BAG: 'كيس', DRUM: 'برميل', CRATE: 'صندوق', PALLET: 'بالتة', OTHER: 'أخرى' };
const FIELD_LABEL: Record<LabelField, string> = {
  product: 'الصنف', sku: 'الكود', gtin: 'GTIN', qty: 'الكمية', lot: 'التشغيلة', productionDate: 'تاريخ الإنتاج', expiryDate: 'تاريخ الانتهاء',
  weight: 'الوزن', unitType: 'نوع العبوة', warehouse: 'المخزن', source: 'المصدر', parent: 'الحاوية الأم', createdAt: 'تاريخ الإنشاء', contents: 'المحتويات',
};
const emptyForm = {
  unitType: 'CARTON' as UnitType, warehouseId: '', productId: '', productLabel: '', qty: '', lotRef: '', productionDate: '', expiryDate: '',
  netWeightKg: '', tareWeightKg: '', sourceType: 'MANUAL' as UnitSource, sourceId: '', notes: '',
};

export const PackagingPage: React.FC = () => {
  const service = useMemo(() => new PackagingService(), []);
  const toast = useToast();
  const can = usePermission();
  const canManage = can('inventory.issue') || can('manufacturing.orders.execute');
  const canAdmin = can('inventory.adjust') || can('manufacturing.manage');
  const [tab, setTab] = useState<'units' | 'templates' | 'log'>('units');
  const [units, setUnits] = useState<LoadUnit[]>([]);
  const [templates, setTemplates] = useState<LabelTemplate[]>([]);
  const [log, setLog] = useState<PrintRecord[]>([]);
  const [settings, setSettings] = useState({ companyPrefix: '', isDefaultPrefix: true });
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [orders, setOrders] = useState<Array<{ id: string; label: string }>>([]);
  const [lists, setLists] = useState<Array<{ id: string; label: string }>>([]);
  const [filter, setFilter] = useState<'' | UnitStatus>('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [active, setActive] = useState<LoadUnitTree | null>(null);
  const [reason, setReason] = useState('');
  const [parentId, setParentId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [copies, setCopies] = useState('1');
  const [preview, setPreview] = useState<LabelPayload | null>(null);
  const [printing, setPrinting] = useState<{ payload: LabelPayload; copies: number } | null>(null);
  const [prefix, setPrefix] = useState('');
  const [tplForm, setTplForm] = useState({ code: '', name: '', widthMm: '100', heightMm: '150', barcodeKind: 'SSCC' as 'SSCC' | 'UNIT_CODE', fields: ['product', 'qty', 'lot'] as LabelField[] });

  const refresh = useCallback(() => {
    try {
      service.ensureDefaultTemplates();
      setUnits(service.getUnits({ status: filter || undefined, search }));
      setTemplates(service.getTemplates());
      setLog(service.getPrintLog());
      setSettings(service.getSettings());
    } catch (e: any) { toast.error(e?.message || 'تعذر تحميل البيانات'); }
  }, [service, toast, filter, search]);
  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    try { setWarehouses(can('inventory.view') ? new InventoryService().getAllWarehouses().map((w: any) => ({ id: w.id, name: w.name })) : []); } catch { setWarehouses([]); }
    try {
      setOrders(new ManufacturingService().getProductionOrders().filter((o) => o.status !== 'CANCELLED' && (o.producedQty || 0) > 0)
        .map((o) => ({ id: o.id, label: `${o.orderNumber} — ${o.productName || ''} (منتَج ${o.producedQty})` })));
    } catch { setOrders([]); }
    try {
      setLists(new PickingService().getPickLists().filter((l) => l.status !== 'CANCELLED' && l.status !== 'OPEN').map((l) => ({ id: l.id, label: `${l.code} — أمر ${l.orderNumber}` })));
    } catch { setLists([]); }
  }, [can]);

  const run = (fn: () => void, ok?: string) => {
    try { fn(); refresh(); if (ok) toast.success(ok); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };
  const open = (id: string) => {
    try { const u = service.getUnit(id); setActive(u); setReason(''); setParentId(''); setPreview(null); } catch (e: any) { toast.error(e?.message || 'تعذر فتح الوحدة'); }
  };
  const act = (fn: () => LoadUnitTree, ok: string) => run(() => { const u = fn(); setActive(service.getUnit(u.id === active?.id ? u.id : active!.id)); }, ok);

  const containers = units.filter((u) => u.status === 'OPEN' && !u.productId && u.qty === 0 && u.id !== active?.id && u.warehouseId === active?.warehouseId);

  const previewLabel = () => {
    if (!active) return;
    try { setPreview(service.getLabel(active.id, templateId || undefined)); } catch (e: any) { toast.error(e?.message || 'تعذر توليد الملصق'); }
  };
  const doPrint = () => {
    if (!active) return;
    try {
      const { label } = service.recordPrint(active.id, { templateId: templateId || undefined, copies: Number(copies), reason });
      setPrinting({ payload: label, copies: Number(copies) });
      setTimeout(() => { window.print(); setPrinting(null); }, 100);
      setActive(service.getUnit(active.id)); setReason(''); refresh();
    } catch (e: any) { toast.error(e?.message || 'تعذرت الطباعة'); }
  };

  const unitsTab = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['', 'OPEN', 'SEALED', 'SHIPPED', 'DISSOLVED'] as const).map((s) => (
            <button key={s} onClick={() => setFilter(s)} className={`rounded px-3 py-1.5 text-xs font-bold ${filter === s ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{s ? STATUS[s].label : 'الكل'}</button>
          ))}
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث: كود / SSCC / تشغيلة / صنف" className="w-56 rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
        </div>
        {canManage && <button onClick={() => { setForm({ ...emptyForm, warehouseId: warehouses[0]?.id || '' }); setShowForm(true); }} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />وحدة تحميل جديدة</button>}
      </div>
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">الكود</th><th className="px-3 py-2">SSCC</th><th className="px-3 py-2">النوع</th><th className="px-3 py-2">المحتوى</th><th className="px-3 py-2">التشغيلة</th><th className="px-3 py-2">الوزن</th><th className="px-3 py-2">ضمن</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2">طباعات</th><th className="px-3 py-2"></th></tr></thead>
          <tbody className="divide-y divide-line">
            {units.length === 0 ? <tr><td colSpan={10} className="px-3 py-8 text-center text-muted">لا توجد وحدات تحميل.</td></tr> : units.map((u) => (
              <tr key={u.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{u.code}</td>
                <td className="px-3 py-2 font-mono text-[11px]">{u.sscc}</td>
                <td className="px-3 py-2">{UNIT_LABEL[u.unitType]}</td>
                <td className="px-3 py-2">{u.isContainer ? `${u.childCount} وحدة` : u.productName ? `${u.productName} × ${u.qty}` : '—'}</td>
                <td className="px-3 py-2 font-mono">{u.lotRef || '—'}</td>
                <td className="px-3 py-2">{u.grossWeightKg || '—'}</td>
                <td className="px-3 py-2 font-mono">{u.parentCode || '—'}</td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS[u.status].cls}`}>{STATUS[u.status].label}</span></td>
                <td className="px-3 py-2 text-center">{u.printCount}</td>
                <td className="px-3 py-2"><button onClick={() => open(u.id)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">فتح</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );

  const templatesTab = (
    <div className="space-y-3">
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">الكود</th><th className="px-3 py-2">الإصدار</th><th className="px-3 py-2">الاسم</th><th className="px-3 py-2">المقاس</th><th className="px-3 py-2">الباركود</th><th className="px-3 py-2">الحقول</th></tr></thead>
          <tbody className="divide-y divide-line">
            {templates.map((t) => (
              <tr key={t.id}>
                <td className="px-3 py-2 font-mono font-bold">{t.code}</td><td className="px-3 py-2">v{t.version}</td><td className="px-3 py-2">{t.name}</td>
                <td className="px-3 py-2">{t.widthMm}×{t.heightMm} مم</td><td className="px-3 py-2">{t.barcodeKind === 'SSCC' ? 'GS1-128 SSCC' : 'Code128 كود داخلي'}</td>
                <td className="px-3 py-2 text-muted">{t.fields.map((f) => FIELD_LABEL[f]).join('، ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {canAdmin && (
        <form onSubmit={(e) => { e.preventDefault(); run(() => service.createTemplate({ ...tplForm, widthMm: Number(tplForm.widthMm), heightMm: Number(tplForm.heightMm) }), 'تم إنشاء القالب'); }} className="space-y-2 rounded-[2px] border border-line bg-surface p-3">
          <h4 className="text-xs font-bold">قالب جديد (التعديل لاحقًا يتم بإصدار جديد؛ الإصدارات القديمة تبقى في سجل الطباعة)</h4>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <input required placeholder="كود (LU-A5)" value={tplForm.code} onChange={(e) => setTplForm((f) => ({ ...f, code: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
            <input required placeholder="الاسم" value={tplForm.name} onChange={(e) => setTplForm((f) => ({ ...f, name: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
            <input type="number" min="20" max="300" value={tplForm.widthMm} onChange={(e) => setTplForm((f) => ({ ...f, widthMm: e.target.value }))} title="العرض مم" className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
            <input type="number" min="20" max="400" value={tplForm.heightMm} onChange={(e) => setTplForm((f) => ({ ...f, heightMm: e.target.value }))} title="الارتفاع مم" className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
            <select value={tplForm.barcodeKind} onChange={(e) => setTplForm((f) => ({ ...f, barcodeKind: e.target.value as 'SSCC' | 'UNIT_CODE' }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs"><option value="SSCC">GS1-128 SSCC</option><option value="UNIT_CODE">كود داخلي</option></select>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {LABEL_FIELDS.map((f) => (
              <label key={f} className={`cursor-pointer rounded border px-2 py-1 text-[11px] ${tplForm.fields.includes(f) ? 'border-primary bg-accent-soft font-bold' : 'border-line'}`}>
                <input type="checkbox" className="hidden" checked={tplForm.fields.includes(f)} onChange={() => setTplForm((t) => ({ ...t, fields: t.fields.includes(f) ? t.fields.filter((x) => x !== f) : [...t.fields, f] }))} />{FIELD_LABEL[f]}
              </label>
            ))}
          </div>
          <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white">إنشاء القالب</button>
        </form>
      )}
    </div>
  );

  const logTab = (
    <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
      <table className="w-full text-right text-xs">
        <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">الوقت</th><th className="px-3 py-2">الوحدة</th><th className="px-3 py-2">القالب</th><th className="px-3 py-2">الطبعة</th><th className="px-3 py-2">النسخ</th><th className="px-3 py-2">السبب</th><th className="px-3 py-2">بواسطة</th></tr></thead>
        <tbody className="divide-y divide-line">
          {log.length === 0 ? <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد طباعات.</td></tr> : log.map((p) => (
            <tr key={p.id}>
              <td className="px-3 py-2 font-mono">{p.printedAt.slice(0, 16).replace('T', ' ')}</td><td className="px-3 py-2 font-mono font-bold text-primary">{p.unitCode}</td>
              <td className="px-3 py-2">{p.templateCode} v{p.templateVersion}</td>
              <td className="px-3 py-2">{p.isReprint ? <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning">إعادة #{p.printNo}</span> : 'أولى'}</td>
              <td className="px-3 py-2">{p.copies}</td><td className="px-3 py-2">{p.reason || '—'}</td><td className="px-3 py-2">{p.printedBy || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );

  const TreeNode: React.FC<{ node: LoadUnitTree; depth: number }> = ({ node, depth }) => (
    <li>
      <div className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1 text-xs" style={{ marginInlineStart: depth * 16 }}>
        <span className="font-mono font-bold text-primary">{node.code}</span><span>{UNIT_LABEL[node.unitType]}</span>
        <span className="text-muted">{node.productName ? `${node.productName} × ${node.qty}` : ''}</span>
        <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${STATUS[node.status].cls}`}>{STATUS[node.status].label}</span>
        {depth > 0 && canManage && active && <button onClick={() => act(() => service.unpack(node.id), 'تم التفكيك')} className="mr-auto rounded border border-warning px-1.5 py-0.5 text-[10px] text-warning">فك</button>}
      </div>
      {node.children.length > 0 && <ul className="mt-1 space-y-1">{node.children.map((c) => <TreeNode key={c.id} node={c} depth={depth + 1} />)}</ul>}
    </li>
  );

  return (
    <div className="erp-page space-y-4">
      {printing && <LabelPrintArea payload={printing.payload} copies={printing.copies} />}
      <PageHeader
        icon={<Boxes className="h-5 w-5" />}
        eyebrow="المخازن WMS"
        title="التعبئة والملصقات"
        description="وحدات تحميل (كراتين/بالتات) بترقيم GS1 SSCC وباركود GS1-128 حقيقي، تجميع وتفكيك، قوالب ملصقات بإصدارات، وسجل طباعة مع سبب لإعادة الطباعة. لا يحرّك المخزون."
      />
      <div className="no-print space-y-4">
        {settings.isDefaultPrefix && (
          <div className="rounded border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning">
            الترقيم الحالي يستخدم بادئة داخلية ({settings.companyPrefix}) لا تصلح للتبادل مع شركاء خارجيين. سجّل بادئة شركتك من GS1 قبل الطباعة للعملاء.
          </div>
        )}
        {canAdmin && (
          <form onSubmit={(e) => { e.preventDefault(); run(() => { service.setCompanyPrefix(prefix); setPrefix(''); }, 'تم حفظ البادئة (تسري على الوحدات الجديدة)'); }} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted">بادئة GS1 الحالية: <b className="font-mono">{settings.companyPrefix}</b></span>
            <input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="بادئة جديدة (7–10 أرقام)" className="w-48 rounded border border-line bg-surface-muted px-2 py-1" />
            <button type="submit" disabled={!prefix} className="rounded border border-primary px-3 py-1 font-bold text-primary disabled:opacity-40">تعيين</button>
          </form>
        )}
        <div className="flex gap-1.5">
          {([['units', 'وحدات التحميل'], ['templates', 'قوالب الملصقات'], ['log', 'سجل الطباعة']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded px-3 py-1.5 text-xs font-bold ${tab === k ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{l}</button>
          ))}
        </div>
        {tab === 'units' && unitsTab}{tab === 'templates' && templatesTab}{tab === 'log' && logTab}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="وحدة تحميل جديدة" size="lg">
        <form onSubmit={(e) => { e.preventDefault(); run(() => {
          const u = service.createUnit({
            unitType: form.unitType, warehouseId: form.warehouseId, productId: form.productId || undefined, qty: form.qty === '' ? undefined : Number(form.qty),
            lotRef: form.lotRef, productionDate: form.productionDate || undefined, expiryDate: form.expiryDate || undefined,
            netWeightKg: form.netWeightKg === '' ? undefined : Number(form.netWeightKg), tareWeightKg: form.tareWeightKg === '' ? undefined : Number(form.tareWeightKg),
            sourceType: form.sourceType, sourceId: form.sourceId || undefined, notes: form.notes,
          });
          setShowForm(false); setActive(u);
        }, 'تم إنشاء الوحدة'); }} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <select value={form.unitType} onChange={(e) => setForm((f) => ({ ...f, unitType: e.target.value as UnitType }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">{(Object.keys(UNIT_LABEL) as UnitType[]).map((k) => <option key={k} value={k}>{UNIT_LABEL[k]}</option>)}</select>
          <select required value={form.warehouseId} onChange={(e) => setForm((f) => ({ ...f, warehouseId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"><option value="">المخزن</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
          <input placeholder="التشغيلة / Lot" value={form.lotRef} onChange={(e) => setForm((f) => ({ ...f, lotRef: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <div className="sm:col-span-2"><ProductPicker value={form.productId} selectedLabel={form.productLabel} placeholder="الصنف (اتركه فارغًا للبالتة/الحاوية)" onChange={(id, p) => setForm((f) => ({ ...f, productId: id, productLabel: p?.name || '' }))} /></div>
          <input type="number" min="0" step="any" placeholder="الكمية" value={form.qty} onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input type="date" title="تاريخ الإنتاج" value={form.productionDate} onChange={(e) => setForm((f) => ({ ...f, productionDate: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input type="date" title="تاريخ الانتهاء" value={form.expiryDate} onChange={(e) => setForm((f) => ({ ...f, expiryDate: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <div className="grid grid-cols-2 gap-2"><input type="number" min="0" step="any" placeholder="وزن صافي كجم" value={form.netWeightKg} onChange={(e) => setForm((f) => ({ ...f, netWeightKg: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" /><input type="number" min="0" step="any" placeholder="وزن العبوة كجم" value={form.tareWeightKg} onChange={(e) => setForm((f) => ({ ...f, tareWeightKg: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" /></div>
          <select value={form.sourceType} onChange={(e) => setForm((f) => ({ ...f, sourceType: e.target.value as UnitSource, sourceId: '' }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"><option value="MANUAL">بدون مصدر</option><option value="PRODUCTION_ORDER">من أمر إنتاج</option><option value="PICK_LIST">من قائمة التقاط</option></select>
          {form.sourceType !== 'MANUAL' && (
            <select required value={form.sourceId} onChange={(e) => setForm((f) => ({ ...f, sourceId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2"><option value="">اختر المصدر</option>{(form.sourceType === 'PRODUCTION_ORDER' ? orders : lists).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
          )}
          <textarea placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={2} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-3" />
          <div className="flex justify-end gap-2 sm:col-span-3">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white">إنشاء</button>
          </div>
        </form>
      </Modal>

      {active && (
        <Modal open onClose={() => { setActive(null); setPreview(null); }} title={`${active.code} — ${UNIT_LABEL[active.unitType]}`} size="xl">
          <div className="no-print space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS[active.status].cls}`}>{STATUS[active.status].label}</span>
              <span className="font-mono">SSCC {active.sscc}</span>
              {active.gtin && <span className="font-mono">GTIN {active.gtin}</span>}
              <span>الوزن القائم: <b>{active.grossWeightKg}</b> كجم</span>
              {active.sourceRef && <span className="text-muted">المصدر: {active.sourceRef}</span>}
              {active.ancestors.length > 0 && <span className="text-muted">ضمن {active.ancestors.map((a) => a.code).join(' ← ')}</span>}
            </div>
            <ul className="space-y-1"><TreeNode node={active} depth={0} /></ul>
            {active.lotRef || active.productionDate || active.expiryDate ? <p className="text-xs text-muted">تشغيلة {active.lotRef || '—'} • إنتاج {active.productionDate || '—'} • انتهاء {active.expiryDate || '—'}</p> : null}

            {canManage && (
              <div className="flex flex-wrap items-center gap-2">
                {active.status === 'OPEN' && <button onClick={() => act(() => service.seal(active.id), 'تم الختم')} className="rounded bg-success px-3 py-1.5 text-xs font-bold text-white">ختم الوحدة</button>}
                {active.status === 'SEALED' && !active.parentId && <button onClick={() => act(() => service.ship(active.id), 'تم تسجيل الشحن')} className="rounded bg-info px-3 py-1.5 text-xs font-bold text-white">تسجيل شحن</button>}
                {active.status === 'SEALED' && !active.parentId && (
                  <>
                    <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="rounded border border-line bg-surface-muted px-2 py-1 text-xs"><option value="">تجميع داخل حاوية…</option>{containers.map((c) => <option key={c.id} value={c.id}>{c.code} ({UNIT_LABEL[c.unitType]})</option>)}</select>
                    <button disabled={!parentId} onClick={() => act(() => service.pack(active.id, parentId), 'تم التجميع')} className="rounded border border-primary px-3 py-1 text-xs font-bold text-primary disabled:opacity-40">تجميع</button>
                  </>
                )}
                {active.status !== 'SHIPPED' && active.status !== 'DISSOLVED' && (
                  <>
                    <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب (إعادة فتح / إلغاء / إعادة طباعة)" className="min-w-[220px] flex-1 rounded border border-line bg-surface-muted px-2 py-1 text-xs" />
                    {active.status === 'SEALED' && <button onClick={() => act(() => service.reopen(active.id, reason), 'تمت إعادة الفتح')} className="rounded border border-warning px-3 py-1 text-xs font-bold text-warning">إعادة فتح</button>}
                    {!active.parentId && <button onClick={() => act(() => service.dissolve(active.id, reason), 'تم الإلغاء')} className="rounded border border-danger px-3 py-1 text-xs font-bold text-danger">إلغاء الوحدة</button>}
                  </>
                )}
              </div>
            )}

            {(active.status === 'SEALED' || active.status === 'SHIPPED') && canManage && (
              <div className="space-y-2 rounded border border-line p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <select value={templateId} onChange={(e) => { setTemplateId(e.target.value); setPreview(null); }} className="rounded border border-line bg-surface-muted px-2 py-1 text-xs"><option value="">القالب الافتراضي</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.code} v{t.version} ({t.widthMm}×{t.heightMm})</option>)}</select>
                  <input type="number" min="1" max="100" value={copies} onChange={(e) => setCopies(e.target.value)} title="عدد النسخ" className="w-20 rounded border border-line bg-surface-muted px-2 py-1 text-xs" />
                  <button onClick={previewLabel} className="rounded border border-line px-3 py-1 text-xs font-bold">معاينة</button>
                  <button onClick={doPrint} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1 text-xs font-bold text-white"><Printer className="h-3.5 w-3.5" />{active.printCount > 0 ? 'إعادة طباعة' : 'طباعة'}</button>
                  {active.printCount > 0 && <span className="text-[11px] text-warning">سبق طباعتها {active.printCount} مرة — السبب أعلاه إلزامي.</span>}
                </div>
                {preview && <div className="overflow-auto rounded bg-surface-muted p-2"><LabelCard payload={preview} /></div>}
              </div>
            )}
            <p className="text-[11px] text-muted"><Package className="ml-1 inline h-3 w-3" />الباركود مولَّد وفق Code128/GS1-128؛ جرّب القراءة بجهاز المسح الفعلي قبل الاعتماد على ملصق للعملاء.</p>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default PackagingPage;
