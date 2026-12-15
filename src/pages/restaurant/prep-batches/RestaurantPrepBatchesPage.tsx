import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Play, Pause, CheckCircle2, Trash2, Printer, Plus, Ban, MapPin, FlaskConical, Thermometer, ShieldAlert, Undo2, ScanBarcode } from 'lucide-react';
import QRCode from 'qrcode';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { ProductService } from '../../../services/domains/products/ProductService';
import type { PrepBatch, PrepItem, PrepStatus, PrepSummary } from '../../../services/domains/restaurant/RestaurantPrepService';
import { createRoutedRestaurantPrepService } from '../../../services/domains/restaurant/restaurantPrepLanOps';
import { localDateString } from '../../../utils/shared/date';

const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
const STATUS_LABEL: Record<PrepStatus, string> = { PLANNED: 'مخططة', IN_PROGRESS: 'جارية', PAUSED: 'موقوفة', COMPLETED: 'مكتملة', CANCELLED: 'ملغاة' };
const dt = (v: string | null) => (v ? new Date(v).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

type Dialog =
  | { kind: 'plan' }
  | { kind: 'recipe' }
  | { kind: 'complete'; batch: PrepBatch }
  | { kind: 'waste'; batch: PrepBatch }
  | { kind: 'storage'; batch: PrepBatch }
  | { kind: 'cancel'; batch: PrepBatch }
  | { kind: 'temp'; batch: PrepBatch }
  | { kind: 'recall'; batch: PrepBatch }
  | { kind: 'trace'; batch: PrepBatch };

export const RestaurantPrepBatchesPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('restaurant.kitchen.manage');
  const service = useMemo(() => createRoutedRestaurantPrepService(), []);
  const productService = useMemo(() => new ProductService(), []);
  const [date, setDate] = useState(localDateString());
  const [status, setStatus] = useState<PrepStatus | ''>('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [batches, setBatches] = useState<PrepBatch[]>([]);
  const [items, setItems] = useState<PrepItem[]>([]);
  const [summary, setSummary] = useState<PrepSummary | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [recipeLines, setRecipeLines] = useState<Array<{ componentProductId: string; quantity: string; unit: string; wastePercent: string }>>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [allItems, setAllItems] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setBatches(service.getBatches({ date: date || undefined, status: status || undefined }));
      setSummary(service.getSummary(date || undefined));
      setItems(service.getPrepItems(allItems));
    } catch (e) { toast.error('تعذر تحميل التحضير', e instanceof Error ? e.message : undefined); }
    finally { setLoading(false); }
  }, [service, date, status, allItems, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    try { setProducts(productService.getProductOptions()); } catch { setProducts([]); }
  }, [productService]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); setDialog(null); load(); }
    catch (e) { toast.error('تعذر تنفيذ العملية', e instanceof Error ? e.message : undefined); }
    finally { setBusy(false); }
  };
  const f = (k: string) => form[k] ?? '';
  const setF = (k: string, v: string) => setForm((p) => ({ ...p, [k]: v }));
  const openDialog = (d: Dialog, initial: Record<string, string> = {}) => { setForm(initial); setDialog(d); };

  const openRecipe = (item?: PrepItem) => {
    setRecipeLines(item?.components.length
      ? item.components.map((c) => ({ componentProductId: c.productId, quantity: String(c.quantity), unit: c.unit ?? '', wastePercent: String(c.wastePercent) }))
      : [{ componentProductId: '', quantity: '', unit: '', wastePercent: '0' }]);
    openDialog({ kind: 'recipe' }, { productId: item?.productId ?? '' });
  };

  const printLabel = async (b: PrepBatch) => {
    const qr = await QRCode.toDataURL(`PREP|${b.batchNo}|${b.productName}|exp=${b.expiresAt ?? ''}|loc=${b.storageLocation ?? ''}`, { width: 220, margin: 1 }).catch(() => '');
    const w = window.open('', '_blank', 'width=420,height=520');
    if (!w) { toast.error('تعذر فتح نافذة الطباعة'); return; }
    w.document.write(`<html dir="rtl"><head><title>بطاقة صلاحية</title><style>body{font-family:Tahoma,Arial;padding:16px;border:2px solid #000;margin:8px}h2{margin:0 0 8px}td{padding:3px 6px;font-size:14px}</style></head><body>
      <h2>${esc(b.productName)}</h2><table>
      <tr><td>رقم الدفعة</td><td><b>${esc(b.batchNo)}</b></td></tr>
      <tr><td>الكمية</td><td>${nf.format(b.producedQty)} ${esc(b.unit ?? '')}</td></tr>
      <tr><td>تاريخ الإنتاج</td><td>${esc(dt(b.producedAt))}</td></tr>
      <tr><td>تاريخ الصلاحية</td><td><b>${esc(dt(b.expiresAt))}</b></td></tr>
      <tr><td>مكان التخزين</td><td>${esc(b.storageLocation ?? '—')}</td></tr>
      <tr><td>المسؤول</td><td>${esc(b.preparedBy ?? '—')}</td></tr><tr><td>الوصفة</td><td>${esc(b.bomVersion ? 'إصدار ' + b.bomVersion : '—')}</td></tr><tr><td>الحرارة</td><td>${b.storageTempC == null ? '—' : b.storageTempC + ' °C'}</td></tr></table>${qr ? `<div style="text-align:center;margin-top:8px"><img src="${qr}" width="140"><div style="font-size:11px">${esc(b.batchNo)}</div></div>` : ''}
      <script>window.onload=function(){window.print()}</script></body></html>`);
    w.document.close();
    service.markLabelPrinted(b.id).then(load).catch(() => undefined);
  };

  const expired = (b: PrepBatch) => b.status === 'COMPLETED' && b.expiresAt != null && Date.parse(b.expiresAt) < Date.now();

  return (
    <div className="space-y-4">
      <PageHeader title="التحضير المسبق والإنتاج اليومي" description="دفعات تحضير نصف مصنّعة مبنية على أوامر الإنتاج والمخزون: خصم الخامات، إدخال المنتج للمخزن، رقم الدفعة والصلاحية وبطاقة الطباعة." />
      <div className="grid gap-3 sm:grid-cols-5">
        <StatCard label="مخططة" value={String(summary?.planned ?? 0)} tone="default" />
        <StatCard label="جارية/موقوفة" value={String(summary?.inProgress ?? 0)} tone="warning" />
        <StatCard label="مكتملة" value={String(summary?.completed ?? 0)} tone="success" />
        <StatCard label="فاقد التحضير" value={nf.format(summary?.wasteQty ?? 0)} tone={summary?.wasteQty ? 'danger' : 'default'} />
        <StatCard label="تنتهي خلال 24 ساعة" value={String(summary?.expiringSoon ?? 0)} tone={summary?.expiringSoon ? 'warning' : 'default'} />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input type="date" className={`${inputCls} max-w-[11rem]`} value={date} onChange={(e) => setDate(e.target.value)} aria-label="تاريخ الخطة" />
          <select className={`${inputCls} max-w-[10rem]`} value={status} onChange={(e) => setStatus(e.target.value as PrepStatus | '')} aria-label="الحالة">
            <option value="">كل الحالات</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <Button size="sm" variant="ghost" onClick={() => setDate('')}>كل التواريخ</Button>
          {canManage && (
            <span className="ms-auto flex gap-2">
              <Button size="sm" variant="secondary" leadingIcon={<FlaskConical size={14} />} onClick={() => openRecipe()}>وصفة تحضير</Button>
              <Button size="sm" variant="primary" leadingIcon={<Plus size={14} />} onClick={() => openDialog({ kind: 'plan' }, { planDate: date || localDateString() })}>أمر تحضير</Button>
            </span>
          )}
        </div>
        {loading ? <LoadingState /> : batches.length === 0 ? <p className="p-6 text-center text-sm text-muted">لا توجد دفعات تحضير لهذه المعايير.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-right text-xs text-muted">
                <th className="p-1.5">الدفعة</th><th>الصنف / الوصفة والخامات (FEFO)</th><th>مطلوب</th><th>منتج</th><th>فاقد فعلي</th><th>المسؤول</th><th>الإنتاج</th><th>الصلاحية</th><th>التخزين / الحرارة</th><th>تكلفة الوحدة</th><th>متاح</th><th>الحالة</th><th />
              </tr></thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.id} className="border-t align-top">
                    <td className="p-1.5 font-mono text-xs">{b.batchNo}<div className="text-muted">{b.orderNumber ?? ''}{b.bomVersion ? ` • وصفة v${b.bomVersion}` : ''}</div>{b.isBlocked && <div className="font-bold text-danger">⛔ محظورة{b.holdStatus === 'RECALLED' ? ' (Recall)' : b.holdStatus === 'HELD' ? ' (محجوزة)' : ' (منتهية)'}</div>}</td>
                    <td className="font-semibold">{b.productName}
                      {b.materials.length > 0 && <div className="text-[11px] font-normal text-muted">{b.materials.map((m) => `${m.productName} ${nf.format(m.consumedQty)}/${nf.format(m.plannedQty)}`).join(' · ')}</div>}
                      {b.materialLots.length > 0 && <div className="text-[10px] font-normal text-muted">تشغيلات خام FEFO: {b.materialLots.map((l) => `${l.materialProductName ?? ''} ${l.lotNumber ?? 'بدون رقم'} (${l.expiryDate ?? '—'}) ×${nf.format(l.allocatedQty)}`).join(' · ')}</div>}
                    </td>
                    <td>{nf.format(b.plannedQty)} {b.unit}</td>
                    <td>{b.status === 'COMPLETED' ? nf.format(b.producedQty) : '—'}</td>
                    <td className={b.wasteQty ? 'text-danger' : ''} title={b.wasteReason ?? ''}>{b.wasteQty ? nf.format(b.wasteQty) : '—'}</td>
                    <td>{b.preparedBy ?? '—'}</td>
                    <td className="text-xs">{dt(b.producedAt)}</td>
                    <td className={`text-xs ${expired(b) ? 'font-bold text-danger' : ''}`}>{dt(b.expiresAt)}{expired(b) ? ' (منتهية)' : ''}</td>
                    <td className="text-xs">{b.storageLocation ?? '—'}{b.storageTempC != null ? <div>{nf.format(b.storageTempC)} °C</div> : null}</td>
                    <td className="text-xs">{b.actualUnitCost == null ? '—' : nf.format(b.actualUnitCost)}</td>
                    <td>{b.availableAfter == null ? '—' : nf.format(b.availableAfter)}</td>
                    <td>{STATUS_LABEL[b.status]}</td>
                    <td className="whitespace-nowrap">
                      {canManage && (<>
                        {(b.status === 'PLANNED' || b.status === 'PAUSED') && <Button size="sm" variant="ghost" iconOnly title={b.status === 'PAUSED' ? 'استئناف' : 'بدء إنتاج'} leadingIcon={<Play size={14} />} onClick={() => run(() => service.start(b.id), 'تم بدء التحضير')} />}
                        {b.status === 'IN_PROGRESS' && <Button size="sm" variant="ghost" iconOnly title="إيقاف" leadingIcon={<Pause size={14} />} onClick={() => run(() => service.stop(b.id), 'تم إيقاف الدفعة')} />}
                        {(b.status === 'IN_PROGRESS' || b.status === 'PAUSED') && <Button size="sm" variant="ghost" iconOnly title="تسجيل فاقد" leadingIcon={<Trash2 size={14} />} onClick={() => openDialog({ kind: 'waste', batch: b })} />}
                        {b.status === 'IN_PROGRESS' && <Button size="sm" variant="ghost" iconOnly title="إكمال" leadingIcon={<CheckCircle2 size={14} />} onClick={() => openDialog({ kind: 'complete', batch: b }, { produced: String(Math.max(0, b.plannedQty - b.wasteQty)), storage: b.storageLocation ?? '' })} />}
                        {b.status !== 'CANCELLED' && <Button size="sm" variant="ghost" iconOnly title="نقل لمكان التخزين" leadingIcon={<MapPin size={14} />} onClick={() => openDialog({ kind: 'storage', batch: b }, { storage: b.storageLocation ?? '' })} />}
                        <Button size="sm" variant="ghost" iconOnly title="درجة حرارة التخزين" leadingIcon={<Thermometer size={14} />} onClick={() => openDialog({ kind: 'temp', batch: b }, { temp: b.storageTempC == null ? '' : String(b.storageTempC) })} />
                        {b.holdStatus === 'AVAILABLE' ? <Button size="sm" variant="ghost" iconOnly title="حجز الدفعة" leadingIcon={<ShieldAlert size={14} />} onClick={() => run(() => service.setHold(b.id, true), 'تم حجز الدفعة')} /> : <Button size="sm" variant="ghost" iconOnly title="فك الحجز" disabled={b.holdStatus === 'RECALLED'} leadingIcon={<ShieldAlert size={14} />} onClick={() => run(() => service.setHold(b.id, false), 'تم فك حجز الدفعة')} />}
                        {b.holdStatus !== 'RECALLED' && <Button size="sm" variant="ghost" iconOnly title="استرجاع غذائي Recall" leadingIcon={<Undo2 size={14} />} onClick={() => openDialog({ kind: 'recall', batch: b })} />}
                        {b.status !== 'COMPLETED' && b.status !== 'CANCELLED' && <Button size="sm" variant="ghost" iconOnly title="إلغاء" leadingIcon={<Ban size={14} />} onClick={() => openDialog({ kind: 'cancel', batch: b })} />}
                      </>)}
                      <Button size="sm" variant="ghost" iconOnly title="تتبع الدفعة" leadingIcon={<ScanBarcode size={14} />} onClick={() => openDialog({ kind: 'trace', batch: b })} />
                      {b.status === 'COMPLETED' && <Button size="sm" variant="ghost" iconOnly title="طباعة ملصق QR" leadingIcon={<Printer size={14} />} onClick={() => printLabel(b)} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-4">
        <div className="mb-2 flex items-center gap-3">
          <h3 className="font-semibold">الأصناف نصف المصنّعة ووصفات التحضير</h3>
          <label className="ms-auto flex items-center gap-1 text-xs"><input type="checkbox" checked={allItems} onChange={(e) => setAllItems(e.target.checked)} /> عرض كل الأصناف</label>
        </div>
        {items.length === 0 ? <p className="text-sm text-muted">لا توجد أصناف نصف مصنّعة. عرّف صنفًا بتصنيف «نصف مصنّع» من الأصناف أو فعّل «عرض كل الأصناف».</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الصنف</th><th>الوصفة</th><th>تكلفة الوحدة</th><th>المتاح</th><th /></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.productId} className="border-t">
                  <td className="p-1.5 font-semibold">{i.name}</td>
                  <td className="text-xs">{i.bomId ? `${i.components.length} مكون` : <span className="text-warning">بلا وصفة</span>}</td>
                  <td>{i.bomId ? nf.format(i.unitCost) : '—'}</td>
                  <td>{nf.format(i.onHand)} {i.unit}</td>
                  <td>{canManage && <Button size="sm" variant="ghost" onClick={() => openRecipe(i)}>{i.bomId ? 'تعديل الوصفة' : 'إنشاء وصفة'}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={dialog?.kind === 'plan'} onClose={() => setDialog(null)} title="أمر تحضير" size="md"
        footer={<><Button variant="secondary" onClick={() => setDialog(null)}>إلغاء</Button>
          <Button variant="primary" loading={busy} onClick={() => run(() => service.createPlan({
            productId: f('productId'), quantity: Number(f('quantity')), planDate: f('planDate') || undefined, preparedBy: f('preparedBy'),
            shelfLifeHours: f('shelf') === '' ? null : Number(f('shelf')), storageLocation: f('storage'), notes: f('notes'),
          }), 'تم إنشاء أمر التحضير')}>إنشاء وإصدار</Button></>}>
        <div className="space-y-3">
          <FormField label="الصنف المراد تحضيره">
            <select className={inputCls} value={f('productId')} onChange={(e) => setF('productId', e.target.value)}>
              <option value="">— اختر —</option>
              {items.filter((i) => i.bomId).map((i) => <option key={i.productId} value={i.productId}>{i.name}</option>)}
            </select>
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="الكمية"><input type="number" min={0} className={inputCls} value={f('quantity')} onChange={(e) => setF('quantity', e.target.value)} /></FormField>
            <FormField label="تاريخ الإنتاج"><input type="date" className={inputCls} value={f('planDate')} onChange={(e) => setF('planDate', e.target.value)} /></FormField>
            <FormField label="مسؤول التحضير"><input className={inputCls} value={f('preparedBy')} onChange={(e) => setF('preparedBy', e.target.value)} /></FormField>
            <FormField label="مدة الصلاحية (ساعات)"><input type="number" min={0} className={inputCls} value={f('shelf')} onChange={(e) => setF('shelf', e.target.value)} /></FormField>
          </div>
          <FormField label="مكان التخزين"><input className={inputCls} value={f('storage')} onChange={(e) => setF('storage', e.target.value)} placeholder="ثلاجة 2 — رف علوي" /></FormField>
          <FormField label="ملاحظات"><input className={inputCls} value={f('notes')} onChange={(e) => setF('notes', e.target.value)} /></FormField>
          <p className="text-xs text-muted">يُحجز الخام عند الإصدار ويُخصم من المخزون عند الإكمال، ويدخل المنتج النهائي المخزن برقم دفعة.</p>
        </div>
      </Modal>

      <Modal open={dialog?.kind === 'recipe'} onClose={() => setDialog(null)} title="وصفة التحضير" size="lg"
        footer={<><Button variant="secondary" onClick={() => setDialog(null)}>إلغاء</Button>
          <Button variant="primary" loading={busy} onClick={() => run(() => service.savePrepRecipe({
            productId: f('productId'),
            items: recipeLines.filter((l) => l.componentProductId).map((l) => ({ componentProductId: l.componentProductId, quantity: Number(l.quantity), unit: l.unit || undefined, wastePercent: Number(l.wastePercent) || 0 })),
          }), 'تم حفظ وصفة التحضير')}>حفظ وتفعيل</Button></>}>
        <div className="space-y-3">
          <FormField label="الصنف الناتج (لكل وحدة منتجة)">
            <select className={inputCls} value={f('productId')} onChange={(e) => setF('productId', e.target.value)}>
              <option value="">— اختر —</option>
              {items.map((i) => <option key={i.productId} value={i.productId}>{i.name}</option>)}
            </select>
          </FormField>
          {recipeLines.map((l, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2">
              <select className={`${inputCls} col-span-5`} value={l.componentProductId} onChange={(e) => setRecipeLines((p) => p.map((x, i) => (i === idx ? { ...x, componentProductId: e.target.value } : x)))}>
                <option value="">— مكون —</option>
                {products.filter((p) => p.id !== f('productId')).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input type="number" min={0} className={`${inputCls} col-span-2`} placeholder="الكمية" value={l.quantity} onChange={(e) => setRecipeLines((p) => p.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))} />
              <input className={`${inputCls} col-span-2`} placeholder="الوحدة" value={l.unit} onChange={(e) => setRecipeLines((p) => p.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))} />
              <input type="number" min={0} className={`${inputCls} col-span-2`} placeholder="هالك %" value={l.wastePercent} onChange={(e) => setRecipeLines((p) => p.map((x, i) => (i === idx ? { ...x, wastePercent: e.target.value } : x)))} />
              <Button size="sm" variant="ghost" iconOnly title="حذف مكون" leadingIcon={<Trash2 size={14} />} onClick={() => setRecipeLines((p) => p.filter((_, i) => i !== idx))} />
            </div>
          ))}
          <Button size="sm" variant="secondary" leadingIcon={<Plus size={14} />} onClick={() => setRecipeLines((p) => [...p, { componentProductId: '', quantity: '', unit: '', wastePercent: '0' }])}>إضافة مكون</Button>
          <p className="text-xs text-muted">الوصفة تُحفظ كقائمة مواد (BOM) في التصنيع؛ لا يمكن تعديلها وعليها دفعات مفتوحة.</p>
        </div>
      </Modal>

      <Modal open={dialog?.kind === 'complete'} onClose={() => setDialog(null)} title={`إكمال التحضير — ${dialog?.kind === 'complete' ? dialog.batch.productName : ''}`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setDialog(null)}>إلغاء</Button>
          <Button variant="primary" loading={busy} onClick={() => dialog?.kind === 'complete' && run(() => service.complete(dialog.batch.id, Number(f('produced')), f('storage') || undefined), 'تم إكمال التحضير وتحويله للمخزن')}>إكمال</Button></>}>
        <div className="space-y-3">
          <FormField label="الكمية السليمة المنتجة"><input type="number" min={0} className={inputCls} value={f('produced')} onChange={(e) => setF('produced', e.target.value)} /></FormField>
          <FormField label="مكان التخزين"><input className={inputCls} value={f('storage')} onChange={(e) => setF('storage', e.target.value)} /></FormField>
        </div>
      </Modal>

      <Modal open={dialog?.kind === 'waste'} onClose={() => setDialog(null)} title="تسجيل فاقد تحضير" size="sm"
        footer={<><Button variant="secondary" onClick={() => setDialog(null)}>إلغاء</Button>
          <Button variant="primary" loading={busy} onClick={() => dialog?.kind === 'waste' && run(() => service.recordWaste(dialog.batch.id, Number(f('qty')), f('reason')), 'تم تسجيل الفاقد')}>تسجيل</Button></>}>
        <div className="space-y-3">
          <FormField label="كمية الفاقد"><input type="number" min={0} className={inputCls} value={f('qty')} onChange={(e) => setF('qty', e.target.value)} /></FormField>
          <FormField label="السبب"><input className={inputCls} value={f('reason')} onChange={(e) => setF('reason', e.target.value)} /></FormField>
        </div>
      </Modal>

      <Modal open={dialog?.kind === 'storage'} onClose={() => setDialog(null)} title="نقل لمكان التخزين" size="sm"
        footer={<><Button variant="secondary" onClick={() => setDialog(null)}>إلغاء</Button>
          <Button variant="primary" loading={busy} onClick={() => dialog?.kind === 'storage' && run(() => service.setStorageLocation(dialog.batch.id, f('storage')), 'تم تحديث مكان التخزين')}>حفظ</Button></>}>
        <FormField label="مكان التخزين"><input className={inputCls} value={f('storage')} onChange={(e) => setF('storage', e.target.value)} /></FormField>
      </Modal>

      <Modal open={dialog?.kind === 'cancel'} onClose={() => setDialog(null)} title="إلغاء دفعة التحضير" size="sm"
        footer={<><Button variant="secondary" onClick={() => setDialog(null)}>رجوع</Button>
          <Button variant="danger" loading={busy} onClick={() => dialog?.kind === 'cancel' && run(() => service.cancel(dialog.batch.id, f('reason') || undefined), 'تم إلغاء الدفعة')}>تأكيد الإلغاء</Button></>}>
        <FormField label="سبب الإلغاء"><input className={inputCls} value={f('reason')} onChange={(e) => setF('reason', e.target.value)} /></FormField>
      </Modal>

      <Modal open={dialog?.kind === 'temp'} onClose={() => setDialog(null)} title="درجة حرارة التخزين" size="sm"
        footer={<><Button variant="secondary" onClick={() => setDialog(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={() => dialog?.kind === 'temp' && run(() => service.recordStorageTemp(dialog.batch.id, Number(f('temp'))), 'تم تسجيل الحرارة')}>حفظ</Button></>}>
        <FormField label="درجة الحرارة (°C)"><input type="number" step="0.1" className={inputCls} value={f('temp')} onChange={(e) => setF('temp', e.target.value)} /></FormField>
      </Modal>

      <Modal open={dialog?.kind === 'recall'} onClose={() => setDialog(null)} title="استرجاع غذائي Recall للدفعة" size="sm"
        footer={<><Button variant="secondary" onClick={() => setDialog(null)}>رجوع</Button><Button variant="danger" loading={busy} onClick={() => dialog?.kind === 'recall' && run(() => service.recall(dialog.batch.id, f('reason')), 'تم استرجاع الدفعة ومنع استخدامها')}>تأكيد الاسترجاع</Button></>}>
        <FormField label="سبب الاسترجاع (إلزامي)"><input className={inputCls} value={f('reason')} onChange={(e) => setF('reason', e.target.value)} /></FormField>
        <p className="text-xs text-danger mt-2">سيتم منع استخدام الدفعة نهائيًا وتوثيقها في سجل التدقيق.</p>
      </Modal>

      <Modal open={dialog?.kind === 'trace'} onClose={() => setDialog(null)} title={dialog?.kind === 'trace' ? `تتبع ${dialog.batch.batchNo}` : ''} size="lg">
        {dialog?.kind === 'trace' && (
          <div className="space-y-2 text-sm">
            <p><b>{dialog.batch.productName}</b> • وصفة v{dialog.batch.bomVersion ?? '—'} • مسؤول: {dialog.batch.preparedBy ?? '—'} • حالة: {STATUS_LABEL[dialog.batch.status]} • حجز: {dialog.batch.holdStatus}</p>
            <p>إنتاج: {dt(dialog.batch.producedAt)} • صلاحية: {dt(dialog.batch.expiresAt)} • تخزين: {dialog.batch.storageLocation ?? '—'} • حرارة: {dialog.batch.storageTempC ?? '—'} °C</p>
            <p>مخطط {nf.format(dialog.batch.plannedQty)} • منتج {nf.format(dialog.batch.producedQty)} • فاقد فعلي {nf.format(dialog.batch.actualLossQty)} ({nf.format(dialog.batch.actualLossPct)}%) • تكلفة الدفعة {nf.format(dialog.batch.batchCost)} • تكلفة الوحدة {dialog.batch.actualUnitCost == null ? '—' : nf.format(dialog.batch.actualUnitCost)}</p>
            <h4 className="font-semibold">المواد الخام وتشغيلاتها (FEFO)</h4>
            {dialog.batch.materials.length === 0 ? <p className="text-muted">لا مواد مسجلة.</p> : dialog.batch.materials.map((m, i) => <p key={i}>• {m.productName}: مستهلك {nf.format(m.consumedQty)} / مخطط {nf.format(m.plannedQty)}</p>)}
            {dialog.batch.materialLots.map((l, i) => <p key={i} className="text-xs text-muted ms-3">↳ تشغيلة {l.lotNumber ?? 'بدون رقم'} — صلاحية {l.expiryDate ?? '—'} — مخصص {nf.format(l.allocatedQty)}</p>)}
            {dialog.batch.holdStatus === 'RECALLED' && <p className="text-danger font-semibold">Recall: {dialog.batch.recallReason} ({dt(dialog.batch.recallAt)}) بواسطة {dialog.batch.recalledBy}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
};
