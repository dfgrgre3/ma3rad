import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Power, QrCode, Copy, RefreshCw, Printer, Trash2, History, Ban } from 'lucide-react';
import { SettingsService } from '../../../services/domains/config/SettingsService';
import QRCode from 'qrcode';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import type { RestaurantSection, RestaurantTable, RestaurantTableHistory, RestaurantTableShape } from '../../../services/domains/restaurant/types';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { ConfirmModal } from '../shared/ConfirmModal';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { loadTableRules, saveTableRule, type TableRule } from '../../../services/domains/restaurant/restaurantFloorRules';

interface TableForm {
  id?: string; tableNumber: number; label: string; capacity: number;
  sectionId: string; shape: RestaurantTableShape; isActive: boolean;
  rule: TableRule;
}
interface SectionForm { id?: string; name: string; color: string; sortOrder: number; isActive: boolean }

const emptyTable: TableForm = { tableNumber: 1, label: '', capacity: 2, sectionId: '', shape: 'SQUARE', isActive: true, rule: {} };
const emptySection: SectionForm = { name: '', color: '#3b82f6', sortOrder: 0, isActive: true };

export const RestaurantTablesPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => new RestaurantService(), []);
  const [loading, setLoading] = useState(true);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [sections, setSections] = useState<RestaurantSection[]>([]);
  const [tableModal, setTableModal] = useState<TableForm | null>(null);
  const [sectionModal, setSectionModal] = useState<SectionForm | null>(null);
  const [deleteSectionTarget, setDeleteSectionTarget] = useState<RestaurantSection | null>(null);
  const [qrTable, setQrTable] = useState<RestaurantTable | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrServerOn, setQrServerOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [tableSearch, setTableSearch] = useState('');
  const [tableSection, setTableSection] = useState('ALL');
  const [qrUsage, setQrUsage] = useState<{ qrOrders: number; lastQrOrderAt: string | null } | null>(null);
  const [revokeConfirm, setRevokeConfirm] = useState(false);
  const [historyTable, setHistoryTable] = useState<RestaurantTable | null>(null);
  const [history, setHistory] = useState<RestaurantTableHistory | null>(null);
  const brandName = (() => { try { return SettingsService.getValue('showroomName') || 'المطعم'; } catch { return 'المطعم'; } })();
  const [rules, setRules] = useState(() => loadTableRules());

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      setTables(service.getTables());
      setSections(service.getSections());
    } catch (e: any) {
      toast.error('تعذر تحميل الطاولات', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const stats = useMemo(() => ({
    total: tables.length,
    occupied: tables.filter((t) => t.occupied).length,
    cleaning: tables.filter((t) => t.needsCleaning).length,
    inactive: tables.filter((t) => !t.isActive).length,
  }), [tables]);

  const openQr = async (t: RestaurantTable) => {
    try {
      const token = await routeRestaurant(service, 'ensureTableQrToken', t.id);
      try {
        const hist = service.getTableHistory(t.id, 1);
        setQrUsage({ qrOrders: hist.summary.qrOrders, lastQrOrderAt: hist.summary.lastQrOrderAt });
      } catch { setQrUsage(null); }
      const { getQrBaseUrl } = await import('../../../services/domains/restaurant/QrMenuBridge');
      const qrBase = await getQrBaseUrl();
      const url = `${qrBase.base}/m/${token}`;
      const dataUrl = await QRCode.toDataURL(url, { width: 320, margin: 1 });
      setQrUrl(url);
      setQrDataUrl(dataUrl);
      setQrServerOn(qrBase.running);
      setQrTable(t);
    } catch (e: any) {
      toast.error('تعذر إنشاء رمز QR', e?.message);
    }
  };

  const revokeQr = async () => {
    if (!qrTable) return;
    try {
      await routeRestaurant(service, 'revokeTableQrToken', qrTable.id);
      toast.success('تم إلغاء رمز QR — الأكواد المطبوعة لم تعد تعمل');
      setRevokeConfirm(false);
      setQrTable(null);
      load();
    } catch (e: any) { toast.error('تعذر إلغاء الرمز', e?.message); }
  };

  const openHistory = (t: RestaurantTable) => {
    try {
      setHistory(service.getTableHistory(t.id, 30));
      setHistoryTable(t);
    } catch (e: any) { toast.error('تعذر تحميل سجل الطاولة', e?.message); }
  };

  const regenerateQr = async () => {
    if (!qrTable) return;
    try {
      await routeRestaurant(service, 'regenerateTableQrToken', qrTable.id);
      toast.success('تم تجديد الرمز — الرمز القديم لم يعد يعمل');
      await openQr(service.getTables().find((t) => t.id === qrTable.id) ?? qrTable);
    } catch (e: any) { toast.error('تعذر تجديد الرمز', e?.message); }
  };

  const printQr = () => {
    if (!qrDataUrl || !qrTable) return;
    const win = window.open('', '_blank', 'width=360,height=480');
    if (!win) return;
    win.document.write(`<html dir="rtl"><head><title>QR</title><style>body{font-family:Tahoma;text-align:center;padding:24px}img{width:280px}h2{font-size:18px}.brand{font-size:20px;font-weight:bold}small{color:#666}</style></head><body><div class="brand">${brandName}</div><h2>امسح الرمز لطلب من القائمة</h2><img src="${qrDataUrl}"><p style="font-size:12px;word-break:break-all">${qrUrl}</p><p><b>${qrTable.label ?? `طاولة ${qrTable.tableNumber}`}</b></p>${qrTable.sectionName ? `<small>${qrTable.sectionName}</small>` : ''}<script>window.onload=function(){window.print();}</script></body></html>`);
    win.document.close();
  };

  /** يطبع أكواد QR لكل الطاولات النشطة المعروضة (حسب القسم/البحث) في ورقة واحدة قابلة للقص. */
  const printAllQr = async () => {
    const targets = shownTables.filter((t) => t.isActive);
    if (!targets.length) { toast.error('لا توجد طاولات نشطة للطباعة'); return; }
    setBusy(true);
    try {
      const { getQrBaseUrl } = await import('../../../services/domains/restaurant/QrMenuBridge');
      const qrBase = await getQrBaseUrl();
      const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
      const cards: string[] = [];
      for (const t of targets) {
        const token = await routeRestaurant(service, 'ensureTableQrToken', t.id);
        const img = await QRCode.toDataURL(`${qrBase.base}/m/${token}`, { width: 300, margin: 1 });
        cards.push(`<div class="card"><div class="brand">${esc(brandName)}</div><h3>${esc(t.label ?? `طاولة ${t.tableNumber}`)}</h3><img src="${img}"><p>امسح الرمز لطلب من القائمة</p>${t.sectionName ? `<small>${esc(t.sectionName)}</small>` : ''}</div>`);
      }
      const win = window.open('', '_blank', 'width=900,height=700');
      if (!win) { toast.error('تعذر فتح نافذة الطباعة'); return; }
      win.document.write(`<html dir="rtl"><head><title>أكواد QR للطاولات</title><style>
        body{font-family:Tahoma;margin:12px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
        .card{border:1px dashed #888;border-radius:8px;padding:10px;text-align:center;break-inside:avoid}
        .card .brand{font-size:13px;font-weight:bold;color:#444}
        .card h3{margin:0 0 6px;font-size:16px}.card img{width:100%;max-width:180px}.card p{margin:6px 0 0;font-size:12px}small{color:#666}
        </style></head><body><div class="grid">${cards.join('')}</div><script>window.onload=function(){window.print();}</script></body></html>`);
      win.document.close();
      if (qrBase.running === false) toast.warning('سيرفر QR متوقف', 'فعّله من إعدادات المطعم قبل توزيع الأكواد على الطاولات.');
    } catch (e: any) { toast.error('تعذر إنشاء الأكواد', e?.message); }
    finally { setBusy(false); }
  };

  const copyQrUrl = async () => {
    try { await navigator.clipboard.writeText(qrUrl); toast.success('تم نسخ الرابط'); }
    catch { toast.error('تعذر النسخ'); }
  };

  const saveTable = async () => {
    if (!tableModal) return;
    setBusy(true);
    try {
      const saved = await routeRestaurant(service, 'saveTable', {
        id: tableModal.id, tableNumber: tableModal.tableNumber, label: tableModal.label || undefined,
        capacity: tableModal.capacity, sectionId: tableModal.sectionId || null,
        shape: tableModal.shape, isActive: tableModal.isActive,
      });
      const rule = tableModal.rule;
      if (rule.minCapacity && rule.minCapacity > tableModal.capacity) throw new Error('الحد الأدنى للضيوف أكبر من السعة.');
      if (rule.maxCapacity && rule.maxCapacity < tableModal.capacity) throw new Error('السعة القصوى المرنة يجب ألا تقل عن السعة الأساسية.');
      await saveTableRule((saved as { id?: string } | undefined)?.id ?? tableModal.id!, rule);
      setRules(loadTableRules());
      toast.success('تم حفظ الطاولة');
      setTableModal(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const saveSection = async () => {
    if (!sectionModal) return;
    setBusy(true);
    try {
      await routeRestaurant(service, 'saveSection', sectionModal);
      toast.success('تم حفظ القسم');
      setSectionModal(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const doDeleteSection = async () => {
    if (!deleteSectionTarget) return;
    try {
      await routeRestaurant(service, 'deleteSection', deleteSectionTarget.id);
      toast.success('تم حذف القسم');
      setDeleteSectionTarget(null); load();
    } catch (e: any) { toast.error('تعذر حذف القسم', e?.message); }
  };

  const columns: DataTableColumn<RestaurantTable>[] = [
    { key: 'num', header: 'رقم الطاولة', render: (t) => <span className="font-bold">{t.tableNumber}</span> },
    { key: 'label', header: 'الاسم', render: (t) => t.label ?? '—' },
    { key: 'section', header: 'القسم', render: (t) => t.sectionName ?? '—' },
    { key: 'capacity', header: 'السعة', render: (t) => {
      const r = rules[t.id];
      return <>{t.capacity}{r?.maxCapacity && r.maxCapacity > t.capacity ? <span className="text-xs text-[var(--cerami-muted)]"> (حتى {r.maxCapacity})</span> : null}</>;
    } },
    { key: 'rules', header: 'القواعد', render: (t) => {
      const r = rules[t.id];
      if (!r) return '—';
      const tags = [
        r.eventsOnly ? 'مناسبات' : '', r.mergeable === false ? 'غير قابلة للدمج' : r.mergeGroup ? `دمج: ${r.mergeGroup}` : '',
        r.serviceFrom ? `${r.serviceFrom}–${r.serviceTo}` : '', r.minCapacity ? `حد أدنى ${r.minCapacity}` : '',
        r.maxStayMinutes ? `جلوس حتى ${r.maxStayMinutes} د` : '',
      ].filter(Boolean);
      return tags.length ? <span className="text-xs">{tags.join(' · ')}</span> : '—';
    } },
    { key: 'shape', header: 'الشكل', render: (t) => <>{t.shape === 'ROUND' ? 'دائري' : t.shape === 'RECTANGLE' ? 'مستطيل' : 'مربع'}<span className="block text-[10px] text-[var(--cerami-muted)]">{t.posX != null && t.posY != null ? 'على الخريطة' : 'موقع افتراضي على الخريطة'}</span></> },
    { key: 'status', header: 'الحالة', render: (t) => (
      <span className={`rounded-full px-2 py-0.5 text-xs ${!t.isActive ? 'bg-surface-muted' : t.occupied ? 'bg-danger-soft text-danger' : t.needsCleaning ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>
        {!t.isActive ? 'موقوفة' : t.occupied ? 'مشغولة' : t.needsCleaning ? 'للتنظيف' : 'فارغة'}
      </span>
    )},
    {
      key: 'actions', header: '', render: (t) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={14} />}
            onClick={() => setTableModal({ id: t.id, tableNumber: t.tableNumber, label: t.label ?? '', capacity: t.capacity, sectionId: t.sectionId ?? '', shape: t.shape, isActive: t.isActive, rule: { ...(rules[t.id] ?? {}) } })} />
          <Button size="sm" variant="ghost" iconOnly title={t.isActive ? 'إيقاف' : 'تفعيل'}
            leadingIcon={<Power size={14} className={t.isActive ? 'text-success' : 'text-muted'} />}
            onClick={async () => { try { await routeRestaurant(service, 'setTableActive', t.id, !t.isActive); load(); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title="QR طلب ذاتي" leadingIcon={<QrCode size={14} />} onClick={() => openQr(t)} />
          <Button size="sm" variant="ghost" iconOnly title="سجل إشغال الطاولة ودورانها" leadingIcon={<History size={14} />} onClick={() => openHistory(t)} />
        </div>
      ),
    },
  ];

  const shownTables = tables.filter((t) => {
    if (tableSection !== 'ALL' && t.sectionId !== tableSection) return false;
    const q = tableSearch.trim().toLowerCase();
    return !q || `${t.tableNumber} ${t.label ?? ''}`.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="الطاولات والأقسام" description="إدارة أقسام الصالة والطاولات"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث برقم الطاولة" value={tableSearch} onChange={(e) => setTableSearch(e.target.value)} />
            <select className="rounded-lg border px-2 py-1 text-xs" value={tableSection} onChange={(e) => setTableSection(e.target.value)}>
              <option value="ALL">كل الأقسام</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="الطاولات" fileName="restaurant-tables"
              columns={[{ key: 'num', label: 'الرقم', type: 'number' }, { key: 'label', label: 'الاسم' }, { key: 'section', label: 'القسم' },
                { key: 'capacity', label: 'السعة', type: 'number' }, { key: 'waiter', label: 'النادل' }, { key: 'status', label: 'الحالة' }]}
              rows={shownTables.map((t) => ({ num: t.tableNumber, label: t.label ?? '', section: t.sectionName ?? '', capacity: t.capacity, waiter: t.waiterName ?? '',
                status: !t.isActive ? 'موقوفة' : t.occupied ? 'مشغولة' : t.needsCleaning ? 'للتنظيف' : 'فارغة' }))}
            />
            <Button variant="secondary" leadingIcon={<QrCode size={16} />} loading={busy} onClick={printAllQr}>طباعة كل أكواد QR</Button>
            <Button variant="secondary" leadingIcon={<Plus size={16} />} onClick={() => setSectionModal({ ...emptySection })}>قسم جديد</Button>
            <Button variant="primary" leadingIcon={<Plus size={16} />} onClick={() => setTableModal({ ...emptyTable })}>طاولة جديدة</Button>
          </div>
        } />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['إجمالي الطاولات', stats.total], ['مشغولة', stats.occupied], ['للتنظيف', stats.cleaning], ['موقوفة', stats.inactive]].map(([l, v]) => (
          <Card key={l as string} className="p-3 text-center"><div className="text-2xl font-bold">{v}</div><div className="text-xs text-[var(--cerami-muted)]">{l}</div></Card>
        ))}
      </div>

      {sections.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 text-sm font-bold">الأقسام</h3>
          <div className="flex flex-wrap gap-2">
            {sections.map((s) => {
              const count = tables.filter((t) => t.sectionId === s.id && t.isActive).length;
              return (
                <div key={s.id} className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm">
                  <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: s.color ?? '#3b82f6' }} />
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-xs text-[var(--cerami-muted)]">({count} طاولة)</span>
                  <Button size="sm" variant="ghost" iconOnly title="تعديل القسم" leadingIcon={<Pencil size={13} />}
                    onClick={() => setSectionModal({ id: s.id, name: s.name, color: s.color ?? '#3b82f6', sortOrder: s.sortOrder, isActive: s.isActive })} />
                  <Button size="sm" variant="ghost" iconOnly title="حذف القسم" leadingIcon={<Trash2 size={13} className="text-danger" />}
                    onClick={() => setDeleteSectionTarget(s)} />
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Card className="p-4">
        {loading ? <LoadingState /> : (
          <DataTable ariaLabel="طاولات المطعم" columns={columns} rows={shownTables} rowKey={(t) => t.id}
            emptyTitle="لا توجد طاولات" emptyDescription="أضف أول طاولة للبدء" />
        )}
      </Card>

      <Modal open={!!tableModal} onClose={() => setTableModal(null)} title={tableModal?.id ? 'تعديل طاولة' : 'طاولة جديدة'} size="md"
        footer={<><Button variant="secondary" onClick={() => setTableModal(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveTable}>حفظ</Button></>}>
        {tableModal && (
          <div className="grid grid-cols-2 gap-3">
            <FormField label="رقم الطاولة" required><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={tableModal.tableNumber} onChange={(e) => setTableModal({ ...tableModal, tableNumber: Number(e.target.value) })} /></FormField>
            <FormField label="اسم/وصف"><input className="w-full rounded-lg border px-2 py-1.5" value={tableModal.label} onChange={(e) => setTableModal({ ...tableModal, label: e.target.value })} placeholder="VIP، تراس…" /></FormField>
            <FormField label="السعة"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={tableModal.capacity} onChange={(e) => setTableModal({ ...tableModal, capacity: Number(e.target.value) })} /></FormField>
            <FormField label="القسم">
              <select className="w-full rounded-lg border px-2 py-1.5" value={tableModal.sectionId} onChange={(e) => setTableModal({ ...tableModal, sectionId: e.target.value })}>
                <option value="">بدون قسم</option>
                {sections.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </FormField>
            <FormField label="الشكل">
              <select className="w-full rounded-lg border px-2 py-1.5" value={tableModal.shape} onChange={(e) => setTableModal({ ...tableModal, shape: e.target.value as RestaurantTableShape })}>
                <option value="SQUARE">مربع</option><option value="ROUND">دائري</option><option value="RECTANGLE">مستطيل</option>
              </select>
            </FormField>
            <FormField label="الحالة">
              <select className="w-full rounded-lg border px-2 py-1.5" value={tableModal.isActive ? '1' : '0'} onChange={(e) => setTableModal({ ...tableModal, isActive: e.target.value === '1' })}>
                <option value="1">نشطة</option><option value="0">موقوفة</option>
              </select>
            </FormField>
            <div className="col-span-2 mt-1 border-t pt-2 text-xs font-bold">قواعد الحجز والدمج والسعة المرنة</div>
            <FormField label="الحد الأدنى للضيوف"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={tableModal.rule.minCapacity ?? ''} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, minCapacity: Number(e.target.value) || undefined } })} /></FormField>
            <FormField label="السعة القصوى (بكراسي إضافية)"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={tableModal.rule.maxCapacity ?? ''} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, maxCapacity: Number(e.target.value) || undefined } })} /></FormField>
            <FormField label="مجموعة الدمج" hint="الطاولات في نفس المجموعة فقط يمكن دمجها"><input className="w-full rounded-lg border px-2 py-1.5" value={tableModal.rule.mergeGroup ?? ''} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, mergeGroup: e.target.value } })} placeholder="مثال: تراس" /></FormField>
            <div className="flex flex-col justify-end gap-1 pb-1 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={tableModal.rule.mergeable !== false} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, mergeable: e.target.checked } })} /> قابلة للدمج</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!tableModal.rule.eventsOnly} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, eventsOnly: e.target.checked } })} /> محجوزة للمناسبات فقط</label>
            </div>
            <FormField label="بداية وقت الخدمة"><input type="time" className="w-full rounded-lg border px-2 py-1.5" value={tableModal.rule.serviceFrom ?? ''} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, serviceFrom: e.target.value } })} /></FormField>
            <FormField label="نهاية وقت الخدمة"><input type="time" className="w-full rounded-lg border px-2 py-1.5" value={tableModal.rule.serviceTo ?? ''} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, serviceTo: e.target.value } })} /></FormField>
            <FormField label="أقصى مدة جلوس (دقيقة)" hint="تتجاوز تنبيه الصالة العام لهذه الطاولة"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={tableModal.rule.maxStayMinutes ?? ''} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, maxStayMinutes: Number(e.target.value) || undefined } })} /></FormField>
            <FormField label="مهلة التنظيف (دقيقة)" hint="تجاوزها يظهر تنبيهاً في تفاصيل الطاولة"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={tableModal.rule.cleaningSlaMinutes ?? ''} onChange={(e) => setTableModal({ ...tableModal, rule: { ...tableModal.rule, cleaningSlaMinutes: Number(e.target.value) || undefined } })} /></FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!sectionModal} onClose={() => setSectionModal(null)} title={sectionModal?.id ? 'تعديل قسم' : 'قسم جديد'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setSectionModal(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveSection}>حفظ</Button></>}>
        {sectionModal && (
          <div className="space-y-3">
            <FormField label="اسم القسم" required><input className="w-full rounded-lg border px-2 py-1.5" value={sectionModal.name} onChange={(e) => setSectionModal({ ...sectionModal, name: e.target.value })} /></FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="اللون"><input type="color" className="h-9 w-full rounded border" value={sectionModal.color} onChange={(e) => setSectionModal({ ...sectionModal, color: e.target.value })} /></FormField>
              <FormField label="الترتيب"><input type="number" className="w-full rounded-lg border px-2 py-1.5" value={sectionModal.sortOrder} onChange={(e) => setSectionModal({ ...sectionModal, sortOrder: Number(e.target.value) })} /></FormField>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!deleteSectionTarget}
        title="حذف القسم"
        message={deleteSectionTarget ? `سيتم حذف قسم «${deleteSectionTarget.name}». لا يمكن حذف قسم مرتبط بطاولات نشطة.` : ''}
        confirmLabel="حذف"
        danger
        onClose={() => setDeleteSectionTarget(null)}
        onConfirm={doDeleteSection}
      />

      <Modal open={!!qrTable} onClose={() => setQrTable(null)} title={qrTable ? `QR الطلب الذاتي — ${qrTable.label ?? `طاولة ${qrTable.tableNumber}`}` : ''} size="sm"
        footer={<>
          <Button variant="secondary" leadingIcon={<RefreshCw size={14} />} onClick={regenerateQr}>تجديد الرمز</Button>
          <Button variant="secondary" leadingIcon={<Ban size={14} />} onClick={() => setRevokeConfirm(true)}>إلغاء الرمز</Button>
          <Button variant="secondary" leadingIcon={<Copy size={14} />} onClick={copyQrUrl}>نسخ الرابط</Button>
          <Button variant="secondary" leadingIcon={<Printer size={14} />} onClick={printQr}>طباعة</Button>
          <Button variant="primary" onClick={() => setQrTable(null)}>إغلاق</Button>
        </>}>
        {qrTable && (
          <div className="space-y-3 text-center">
            {qrServerOn === false && (
              <div className="rounded-lg border border-warning-border bg-warning-soft p-2 text-xs text-warning">
                سيرفر QR غير مفعّل — فعّله من «إعدادات المطعم ← الطلب الذاتي عبر QR» ثم أعد فتح هذا المودال.
              </div>
            )}
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="QR" className="mx-auto rounded-lg border" width={220} height={220} />
            ) : (
              <div className="py-8 text-sm text-[var(--cerami-muted)]">جارٍ توليد الرمز…</div>
            )}
            <div className="break-all rounded-lg bg-[var(--cerami-surface-2)] p-2 text-xs" dir="ltr">{qrUrl}</div>
            <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
              <span className={`rounded-full px-2 py-0.5 font-bold ${qrTable.isActive ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                {qrTable.isActive ? 'الرمز نشط' : 'الطاولة موقوفة — الرمز لا يعمل'}
              </span>
              {qrUsage && (
                <span className="rounded-full bg-surface-muted px-2 py-0.5 font-bold">
                  استُخدم في {qrUsage.qrOrders} طلب QR{qrUsage.lastQrOrderAt ? ` · آخر استخدام ${new Date(qrUsage.lastQrOrderAt).toLocaleString('ar-EG')}` : ''}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--cerami-muted)]">يمسح الضيف الرمز من موبايله (نفس شبكة الواي فاي) لفتح المنيو والطلب بنفسه. الرمز مرتبط بهذه الطاولة وهذا الفرع فقط.</p>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={revokeConfirm}
        title="إلغاء رمز QR"
        message="ستتوقف الأكواد المطبوعة الحالية عن العمل فوراً حتى يُفتح QR الطاولة مجدداً (إصدار جديد). متابعة؟"
        confirmLabel="إلغاء الرمز"
        danger
        onClose={() => setRevokeConfirm(false)}
        onConfirm={revokeQr}
      />

      <Modal open={!!historyTable} onClose={() => setHistoryTable(null)} title={`سجل إشغال ${historyTable?.label ?? (historyTable ? `طاولة ${historyTable.tableNumber}` : '')}`} size="lg">
        {history ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5 text-xs font-bold">
              <span className="rounded-full bg-surface-muted px-2 py-0.5">إجمالي الطلبات: {history.summary.totalOrders}</span>
              <span className="rounded-full bg-success-soft px-2 py-0.5 text-success">مفوترة: {history.summary.billedCount}</span>
              <span className="rounded-full bg-danger-soft px-2 py-0.5 text-danger">ملغاة: {history.summary.cancelledCount}</span>
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-accent-text">طلبات QR: {history.summary.qrOrders}</span>
              <span className="rounded-full bg-surface-muted px-2 py-0.5">اليوم: {history.summary.todayOrders}</span>
              <span className="rounded-full bg-surface-muted px-2 py-0.5">متوسط الجلوس (مفوتر): {history.summary.avgDwellMin == null ? '—' : `${history.summary.avgDwellMin} د`}</span>
            </div>
            <DataTable<RestaurantTableHistory['orders'][number]>
              ariaLabel="سجل إشغال الطاولة"
              columns={[
                { key: 'num', header: 'الطلب', render: (o) => <span className="font-mono font-semibold">{o.orderNumber}</span> },
                { key: 'channel', header: 'القناة', render: (o) => o.channel === 'QR' || o.channel === 'EXTERNAL' ? 'QR' : 'POS' },
                { key: 'seated', header: 'الجلوس', render: (o) => new Date(o.seatedAt).toLocaleString('ar-EG') },
                { key: 'dwell', header: 'المدة', render: (o) => `${o.dwellMin} د` },
                { key: 'guests', header: 'الضيوف', render: (o) => o.guestCount },
                { key: 'waiter', header: 'النادل', render: (o) => o.waiterName ?? '—' },
                { key: 'total', header: 'الإجمالي', render: (o) => o.total.toLocaleString('ar-EG') },
                { key: 'status', header: 'الحالة', render: (o) => o.status === 'BILLED' ? 'مفوتر' : o.status === 'CANCELLED' ? 'ملغى' : 'مفتوح' },
              ]}
              rows={history.orders}
              rowKey={(o) => o.orderId}
              emptyTitle="لا طلبات مسجلة"
              emptyDescription="لم تُسجل أي طلبات على هذه الطاولة بعد."
            />
          </div>
        ) : <p className="text-center text-sm text-muted">جارٍ التحميل…</p>}
      </Modal>
    </div>
  );
};
