import React, { useEffect, useMemo, useState } from 'react';
import { Users, Plus, Pencil, EyeOff, Eye, RefreshCw, Send, PlusCircle, MinusCircle, MessageCircle, History } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import {
  RestaurantCrmService, type CrmCustomerRow, type CrmCustomerDetail, type ContactChannel, type LoyaltyReward,
} from '../../../services/domains/restaurant/RestaurantCrmService';
import { RestaurantEngagementService } from '../../../services/domains/restaurant/RestaurantEngagementService';
import { ConfirmModal } from '../shared/ConfirmModal';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { createRoutedRestaurantCrmService, createRoutedRestaurantEngagementService } from '../../../services/domains/restaurant/restaurantCrmLanOps';

type DetailTab = 'info' | 'orders' | 'invoices' | 'favorites' | 'loyalty' | 'coupons' | 'feedback' | 'contacts';
const TABS: Array<[DetailTab, string]> = [
  ['info', 'البيانات'], ['orders', 'الطلبات'], ['invoices', 'الفواتير'],
  ['favorites', 'المفضلات'], ['loyalty', 'الولاء والرصيد'], ['coupons', 'الكوبونات المستخدمة'], ['feedback', 'الشكاوى والتقييمات'], ['contacts', 'سجل التواصل'],
];
const CHANNEL_LABEL: Record<ContactChannel, string> = { CALL: 'اتصال', WHATSAPP: 'واتساب', SMS: 'رسالة نصية', EMAIL: 'بريد إلكتروني', VISIT: 'زيارة' };
const MODE_LABEL: Record<string, string> = { DINE_IN: 'صالة', TAKEAWAY: 'سفري', DELIVERY: 'توصيل', COUNTER: 'كاونتر' };
const STATUS_LABEL: Record<string, string> = { OPEN: 'مفتوح', BILLED: 'مدفوع', CANCELLED: 'ملغي' };
const fmt = (v: number) => v.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString('ar-EG') : '—');

type CustomerForm = { id?: string; name: string; phone: string; email: string; address: string; city: string; notes: string };
const EMPTY_FORM: CustomerForm = { name: '', phone: '', email: '', address: '', city: '', notes: '' };
type MessageForm = { customerId: string; name: string; phone: string; email: string; channel: ContactChannel; subject: string; message: string };
type PointsForm = { customerId: string; name: string; points: number; type: 'EARN' | 'REDEEM'; notes: string };

const inputCls = 'w-full rounded-lg border px-2 py-1.5';

export const RestaurantCustomersPage: React.FC = () => {
  const toast = useToast();
  const crm = useMemo(() => createRoutedRestaurantCrmService(), []);
  const engagement = useMemo(() => createRoutedRestaurantEngagementService(), []);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CrmCustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<CustomerForm | null>(null);
  const [msg, setMsg] = useState<MessageForm | null>(null);
  const [pointsForm, setPointsForm] = useState<PointsForm | null>(null);
  const [toggleTarget, setToggleTarget] = useState<CrmCustomerRow | null>(null);
  const [detail, setDetail] = useState<CrmCustomerDetail | null>(null);
  const [tab, setTab] = useState<DetailTab>('info');
  const [rewardsList, setRewardsList] = useState<LoyaltyReward[]>([]);
  const [rewardTarget, setRewardTarget] = useState<LoyaltyReward | null>(null);
  const [profileForm, setProfileForm] = useState<{ allergies: string; foodPreferences: string } | null>(null);
  const [duplicates, setDuplicates] = useState<Array<{ key: string; basis: string; customers: Array<{ id: string; name: string; ordersCount: number; totalSpent: number }> }>>([]);

  const load = () => {
    try { setRows(crm.getCustomers(search || undefined, showHidden)); setError(null); } catch { /* handled below */ }
    try { setDuplicates(crm.getDuplicateCustomers()); } catch { setDuplicates([]); }
    try { setRows(crm.getCustomers(search || undefined, showHidden)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل العملاء.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [search, showHidden]);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(load, 60000, false);

  const openDetail = (customerId: string, nextTab: DetailTab = 'info') => {
    try { setDetail(crm.getCustomerDetail(customerId)); setRewardsList(crm.getRewards().filter((r) => r.isActive)); setTab(nextTab); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'تعذر فتح العميل.'); }
  };
  const saveProfile = async () => {
    if (!detail || !profileForm) return;
    try {
      await crm.saveCustomerProfile(detail.customer.id, profileForm);
      toast.success('تم حفظ الحساسية والتفضيلات.');
      setProfileForm(null); refreshDetail();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الحفظ.'); }
  };

  const quickWhatsapp = async (name: string, id: string, phone: string) => {
    const digits = phone.replace(/[^\d]/g, '');
    if (!digits) { toast.error('لا يوجد رقم هاتف لهذا العميل.'); return; }
    try {
      await crm.logContact(id, 'WHATSAPP', 'واتساب', `فتح محادثة واتساب مع ${name}`);
      window.open(`https://wa.me/${digits}`, '_blank');
      refreshDetail();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل.'); }
  };

  const refreshDetail = () => { if (detail) openDetail(detail.customer.id, tab); };

  const saveCustomer = async () => {
    if (!form) return;
    try {
      if (form.id) await crm.updateCustomer(form.id, form); else await crm.createCustomer(form);
      toast.success(form.id ? 'تم تحديث العميل.' : 'تمت إضافة العميل.');
      setForm(null); load(); refreshDetail();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الحفظ.'); }
  };

  const applyToggle = async () => {
    if (!toggleTarget) return;
    try {
      await crm.setCustomerActive(toggleTarget.id, !toggleTarget.isActive);
      toast.success(toggleTarget.isActive ? 'تم إخفاء العميل.' : 'تم إظهار العميل.');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل.'); }
    finally { setToggleTarget(null); }
  };

  const applyPoints = async () => {
    if (!pointsForm) return;
    try {
      await engagement.adjustPoints(pointsForm.customerId, Math.abs(pointsForm.points), pointsForm.type, pointsForm.notes || undefined);
      toast.success(pointsForm.type === 'EARN' ? 'تمت إضافة النقاط.' : 'تم خصم النقاط.');
      setPointsForm(null); load(); refreshDetail();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل تحديث النقاط.'); }
  };

  const redeemReward = async () => {
    if (!rewardTarget || !detail) return;
    try {
      await engagement.redeemReward(detail.customer.id, rewardTarget.id);
      toast.success(`تم استبدال "${rewardTarget.name}".`);
      load(); refreshDetail();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الاستبدال.'); }
    finally { setRewardTarget(null); }
  };

  const sendMessage = async () => {
    if (!msg) return;
    try {
      await crm.logContact(msg.customerId, msg.channel, msg.subject, msg.message);
      const phone = msg.phone.replace(/[^\d]/g, '');
      if (msg.channel === 'WHATSAPP' && phone) window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg.message)}`, '_blank');
      else if (msg.channel === 'SMS' && msg.phone) window.open(`sms:${msg.phone}?body=${encodeURIComponent(msg.message)}`);
      else if (msg.channel === 'EMAIL' && msg.email) window.open(`mailto:${msg.email}?subject=${encodeURIComponent(msg.subject)}&body=${encodeURIComponent(msg.message)}`);
      toast.success('تم تسجيل التواصل.');
      setMsg(null); refreshDetail();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الإرسال.'); }
  };

  const openMessage = (name: string, id: string, phone: string, email: string) =>
    setMsg({ customerId: id, name, phone, email, channel: phone ? 'WHATSAPP' : 'CALL', subject: '', message: '' });

  const totalSpent = rows.reduce((s, r) => s + r.totalSpent, 0);
  const totalOrders = rows.reduce((s, r) => s + r.ordersCount, 0);

  const columns: DataTableColumn<CrmCustomerRow>[] = [
    { key: 'name', header: 'اسم العميل', render: (r) => <button className="font-bold text-primary hover:underline" onClick={() => openDetail(r.id)}>{r.name}{!r.isActive && ' (مخفي)'}</button> },
    { key: 'phone', header: 'الهاتف', render: (r) => r.phone || '—' },
    { key: 'email', header: 'البريد الإلكتروني', render: (r) => r.email || '—' },
    { key: 'orders', header: 'عدد الطلبات', align: 'end', render: (r) => r.ordersCount },
    { key: 'total', header: 'إجمالي المشتريات', align: 'end', render: (r) => fmt(r.totalSpent) },
    { key: 'avg', header: 'متوسط الفاتورة', align: 'end', render: (r) => fmt(r.avgInvoice) },
    { key: 'points', header: 'نقاط الولاء', align: 'end', render: (r) => <span className="font-extrabold text-primary">{r.loyaltyPoints}</span> },
    { key: 'last', header: 'آخر طلب', render: (r) => fmtDate(r.lastOrderAt) },
    { key: 'seg', header: 'الشريحة/المخاطر', render: (r) => <span className="text-xs">{({ VIP: 'VIP', REGULAR: 'منتظم', NEW: 'جديد', AT_RISK: 'معرّض للغياب', DORMANT: 'خامل' } as const)[r.segment]}{r.churnRisk === 'HIGH' ? <span className="block font-bold text-danger">خطر فقدان مرتفع</span> : r.churnRisk === 'MEDIUM' ? <span className="block text-warning">خطر متوسط</span> : null}<span className="block text-muted">كل {r.avgVisitIntervalDays ?? '—'} يوم • منذ {r.daysSinceLastOrder ?? '—'} يوم</span></span> },
    { key: 'consent', header: 'موافقة تسويق', render: (r) => <span className="text-xs">{r.marketingOptIn === true ? 'موافق ✓' : r.marketingOptIn === false ? 'مرفوض ✗' : 'غير محددة'}</span> },
    {
      key: 'actions', header: '', render: (r) => (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="secondary" onClick={() => openDetail(r.id, 'orders')}>الطلبات</Button>
          <Button size="sm" variant="secondary" onClick={() => openDetail(r.id, 'invoices')}>الفواتير</Button>
          <Button size="sm" variant="ghost" title="إضافة نقاط" onClick={() => setPointsForm({ customerId: r.id, name: r.name, points: 0, type: 'EARN', notes: '' })}><PlusCircle className="h-3.5 w-3.5 text-success" /></Button>
          <Button size="sm" variant="ghost" title="خصم نقاط" onClick={() => setPointsForm({ customerId: r.id, name: r.name, points: 0, type: 'REDEEM', notes: '' })}><MinusCircle className="h-3.5 w-3.5 text-warning" /></Button>
          <Button size="sm" variant="ghost" title="إرسال رسالة" onClick={() => openMessage(r.name, r.id, r.phone, r.email)}><Send className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant="ghost" title="واتساب" disabled={!r.phone} onClick={() => quickWhatsapp(r.name, r.id, r.phone)}><MessageCircle className="h-3.5 w-3.5 text-success" /></Button>
          <Button size="sm" variant="ghost" title="سجل التواصل" onClick={() => openDetail(r.id, 'contacts')}><History className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant="ghost" title="تعديل" onClick={() => {
            try { const c = crm.getCustomerDetail(r.id).customer; setForm({ id: c.id, name: c.name, phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '', city: c.city ?? '', notes: c.notes ?? '' }); }
            catch (e) { toast.error(e instanceof Error ? e.message : 'فشل.'); }
          }}><Pencil className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant="ghost" title={r.isActive ? 'إخفاء' : 'إظهار'} onClick={() => setToggleTarget(r)}>{r.isActive ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</Button>
        </div>
      ),
    },
  ];

  if (loading && !rows.length) return <LoadingState />;

  const c = detail?.customer;
  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title="عملاء المطعم (CRM)"
        description="قاعدة العملاء: الطلبات والمشتريات والولاء وسجل التواصل"
        icon={<Users className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث بالاسم أو الهاتف أو البريد" value={search} onChange={(e) => setSearch(e.target.value)} />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />المخفيون</label>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="عملاء المطعم" fileName="restaurant-customers"
              kpis={[{ label: 'العملاء', value: rows.length }, { label: 'الطلبات', value: totalOrders }, { label: 'إجمالي المشتريات', value: fmt(totalSpent) }]}
              columns={[{ key: 'name', label: 'العميل' }, { key: 'phone', label: 'الهاتف' }, { key: 'email', label: 'البريد' },
                { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'إجمالي المشتريات', type: 'number' },
                { key: 'avg', label: 'متوسط الفاتورة', type: 'number' }, { key: 'points', label: 'النقاط', type: 'number' }, { key: 'last', label: 'آخر طلب' }]}
              rows={rows.map((r) => ({ name: r.name, phone: r.phone, email: r.email, orders: r.ordersCount, total: r.totalSpent.toFixed(2), avg: r.avgInvoice.toFixed(2), points: r.loyaltyPoints, last: fmtDate(r.lastOrderAt) }))}
            />
            <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4" /></Button>
            <Button size="sm" leadingIcon={<Plus size={14} />} onClick={() => setForm({ ...EMPTY_FORM })}>إضافة عميل</Button>
          </div>
        }
      />
      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><div className="text-[11px] text-muted">العملاء</div><div className="text-xl font-extrabold">{rows.length}</div></Card>
        <Card><div className="text-[11px] text-muted">إجمالي الطلبات</div><div className="text-xl font-extrabold">{totalOrders}</div></Card>
        <Card><div className="text-[11px] text-muted">إجمالي المشتريات</div><div className="text-xl font-extrabold text-primary">{fmt(totalSpent)}</div></Card>
        <Card><div className="text-[11px] text-muted">متوسط الفاتورة</div><div className="text-xl font-extrabold">{fmt(totalOrders ? totalSpent / totalOrders : 0)}</div></Card>
      </div>

      {duplicates.length > 0 && (
        <Card className="border-warning">
          <div className="mb-2 text-sm font-bold text-warning">عملاء مكررون محتملون ({duplicates.length} مجموعة — بنفس الهاتف/البريد)</div>
          {duplicates.slice(0, 10).map((g) => {
            const primary = [...g.customers].sort((a, b) => b.totalSpent - a.totalSpent)[0];
            return (
              <div key={`${g.basis}|${g.key}`} className="flex flex-wrap items-center gap-2 border-t py-1.5 text-sm">
                <span className="text-xs text-muted">{g.basis === 'phone' ? 'هاتف' : 'بريد'}: {g.key}</span>
                {g.customers.map((cu) => <span key={cu.id} className={cu.id === primary.id ? 'font-bold' : ''}>{cu.name} ({cu.ordersCount} طلب • {fmt(cu.totalSpent)}){cu.id === primary.id ? ' ★ الأساسي' : ''}</span>)}
                <Button size="sm" variant="secondary" onClick={async () => {
                  if (!window.confirm(`دمج ${g.customers.length - 1} حساب في العميل الأساسي «${primary.name}»؟ ستُنقل الطلبات والنقاط والسجل إليه ويُعطَّل المكرر.`)) return;
                  try { for (const cu of g.customers) if (cu.id !== primary.id) await crm.mergeCustomers(primary.id, cu.id); toast.success('تم الدمج في سجل موحّد'); load(); }
                  catch (e: any) { toast.error('تعذر الدمج', e?.message); }
                }}>دمج في الأساسي</Button>
              </div>
            );
          })}
        </Card>
      )}

      <Card><DataTable ariaLabel="عملاء المطعم" columns={columns} rows={rows} rowKey={(r) => r.id} emptyTitle="لا يوجد عملاء" /></Card>

      {/* Customer details */}
      <Modal open={!!detail} onClose={() => setDetail(null)} title={c ? `العميل: ${c.name}` : ''} size="xl"
        footer={c && <>
          <Button variant="secondary" onClick={() => openMessage(c.name, c.id, c.phone ?? '', c.email ?? '')} leadingIcon={<Send size={14} />}>إرسال رسالة</Button>
          <Button onClick={() => setDetail(null)}>إغلاق</Button>
        </>}>
        {detail && c && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1 border-b pb-2">
              {TABS.map(([k, label]) => (
                <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-3 py-1 text-xs font-bold ${tab === k ? 'bg-primary text-white' : 'bg-muted/20'}`}>{label}</button>
              ))}
            </div>
            {tab === 'info' && (
              <div className="space-y-3 text-sm">
                <div className="grid gap-2 md:grid-cols-2">
                  <div><span className="text-muted">الاسم: </span>{c.name}</div>
                  <div><span className="text-muted">الهاتف: </span>{c.phone || '—'}{c.phone2 ? ` / ${c.phone2}` : ''}</div>
                  <div><span className="text-muted">البريد: </span>{c.email || '—'}</div>
                  <div><span className="text-muted">العنوان: </span>{[c.address, c.city].filter(Boolean).join('، ') || '—'}</div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <Card><div className="text-[11px] text-muted">إجمالي المشتريات</div><div className="font-extrabold text-primary">{fmt(detail.totalSpent)}</div></Card>
                  <Card><div className="text-[11px] text-muted">متوسط الفاتورة</div><div className="font-extrabold">{fmt(detail.avgInvoice)}</div></Card>
                  <Card><div className="text-[11px] text-muted">نقاط الولاء</div><div className="font-extrabold">{detail.loyaltyPoints}</div></Card>
                </div>
                <div className="rounded-lg border border-danger-border bg-danger-soft/40 p-2">
                  <div className="mb-1 flex items-center justify-between text-xs font-bold text-danger">
                    <span>الحساسية الغذائية المعلنة</span>
                    <Button size="sm" variant="ghost" onClick={() => setProfileForm({ ...detail.profile })}>تعديل</Button>
                  </div>
                  <div className="text-xs">{detail.profile.allergies || 'لم يُعلن عن حساسية.'}</div>
                </div>
                <div className="rounded-lg bg-muted/10 p-2">
                  <div className="mb-1 text-xs font-bold text-muted">تفضيلات الطعام</div>
                  <div className="text-xs">{detail.profile.foodPreferences || 'لا توجد تفضيلات مسجلة.'}</div>
                </div>
                <div><div className="mb-1 text-xs font-bold text-muted">الملاحظات</div><div className="rounded-lg bg-muted/10 p-2 text-xs">{c.notes || 'لا توجد ملاحظات.'}</div></div>
                {(() => { const row = rows.find((x) => x.id === c.id); return row ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-xs">
                    <span>الشريحة: <b>{row.segment}</b> • خطر الفقدان: <b className={row.churnRisk === 'HIGH' ? 'text-danger' : ''}>{row.churnRisk}</b> • تكرار الزيارة كل {row.avgVisitIntervalDays ?? '—'} يوم</span>
                    <span className="ms-auto flex items-center gap-2">موافقة تسويق:
                      <Button size="sm" variant="secondary" onClick={async () => { try { await crm.setMarketingConsent(c.id, !(row.marketingOptIn === true)); load(); openDetail(c.id, 'info'); } catch (e: any) { toast.error(e?.message); } }}>{row.marketingOptIn === true ? 'موافق ✓ (إلغاء)' : 'غير موافق/غير محدد (تفعيل)'}</Button>
                    </span>
                  </div>) : null; })()}
              </div>
            )}
            {tab === 'orders' && (
              <DataTable ariaLabel="طلبات العميل" rowKey={(o) => o.id} rows={detail.orders} emptyTitle="لا توجد طلبات" columns={[
                { key: 'n', header: 'رقم الطلب', render: (o) => o.orderNumber },
                { key: 'm', header: 'النوع', render: (o) => MODE_LABEL[o.serviceMode] ?? o.serviceMode },
                { key: 's', header: 'الحالة', render: (o) => STATUS_LABEL[o.status] ?? o.status },
                { key: 't', header: 'الإجمالي', align: 'end', render: (o) => fmt(o.total) },
                { key: 'd', header: 'التاريخ', render: (o) => new Date(o.createdAt).toLocaleString('ar-EG') },
              ]} />
            )}
            {tab === 'invoices' && (
              <DataTable ariaLabel="فواتير العميل" rowKey={(i) => i.id} rows={detail.invoices} emptyTitle="لا توجد فواتير" columns={[
                { key: 'n', header: 'رقم الفاتورة', render: (i) => i.invoiceNumber },
                { key: 'd', header: 'التاريخ', render: (i) => fmtDate(i.date) },
                { key: 's', header: 'السداد', render: (i) => i.paymentStatus },
                { key: 't', header: 'الإجمالي', align: 'end', render: (i) => fmt(i.total) },
              ]} />
            )}
            {tab === 'favorites' && (
              <DataTable ariaLabel="المفضلات" rowKey={(f) => f.name} rows={detail.favorites} emptyTitle="لا توجد أصناف مفضلة بعد" columns={[
                { key: 'n', header: 'الصنف', render: (f) => f.name },
                { key: 'q', header: 'مرات الطلب (كمية)', align: 'end', render: (f) => f.quantity },
              ]} />
            )}
            {tab === 'loyalty' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Card><div className="text-[11px] text-muted">نقاط الولاء</div><div className="text-xl font-extrabold text-primary">{detail.loyaltyPoints}</div></Card>
                  <Card><div className="text-[11px] text-muted">الرصيد (حساب آجل)</div><div className="text-xl font-extrabold">{fmt(Number(c.currentBalance || 0))}</div><div className="text-[10px] text-muted">حد الائتمان: {fmt(Number(c.creditLimit || 0))}</div></Card>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => setPointsForm({ customerId: c.id, name: c.name, points: 0, type: 'EARN', notes: '' })}>إضافة نقاط</Button>
                  <Button size="sm" variant="secondary" onClick={() => setPointsForm({ customerId: c.id, name: c.name, points: 0, type: 'REDEEM', notes: '' })}>خصم نقاط</Button>
                </div>
                <div>
                  <div className="mb-1 text-xs font-bold text-muted">استبدال مكافأة</div>
                  <DataTable ariaLabel="المكافآت المتاحة" rowKey={(r) => r.id} rows={rewardsList} emptyTitle="لا توجد مكافآت مفعّلة" columns={[
                    { key: 'n', header: 'المكافأة', render: (r) => r.name },
                    { key: 'c', header: 'التكلفة', align: 'end', render: (r) => r.pointsCost },
                    { key: 'a', header: '', render: (r) => <Button size="sm" disabled={detail.loyaltyPoints < r.pointsCost} onClick={() => setRewardTarget(r)}>استبدال</Button> },
                  ]} />
                </div>
              </div>
            )}
            {tab === 'coupons' && (
              <DataTable ariaLabel="الكوبونات المستخدمة" rowKey={(x) => `${x.code}-${x.createdAt}`} rows={detail.couponUses} emptyTitle="لم يستخدم أي كوبون" columns={[
                { key: 'c', header: 'الكوبون', render: (x) => <span className="font-mono font-bold">{x.code}</span> },
                { key: 'd', header: 'قيمة الخصم', align: 'end', render: (x) => fmt(x.discount) },
                { key: 't', header: 'التاريخ', render: (x) => new Date(x.createdAt).toLocaleString('ar-EG') },
              ]} />
            )}
            {tab === 'feedback' && (
              <DataTable ariaLabel="شكاوى وتقييمات العميل" rowKey={(x) => x.id} rows={detail.feedback} emptyTitle="لا توجد تقييمات أو شكاوى" columns={[
                { key: 'r', header: 'التقييم', render: (x) => `${'★'.repeat(x.rating)}${'☆'.repeat(5 - x.rating)}` },
                { key: 'sub', header: 'طعام/خدمة/سرعة/نظافة', render: (x) => [x.foodRating, x.serviceRating, x.speedRating, x.cleanlinessRating].map((v) => v ?? '—').join(' / ') },
                { key: 'k', header: 'النوع', render: (x) => (x.isComplaint ? `شكوى (${x.status})` : 'تقييم') },
                { key: 'm', header: 'التعليق', render: (x) => x.comment ?? '—' },
                { key: 'd', header: 'التاريخ', render: (x) => new Date(x.createdAt).toLocaleString('ar-EG') },
              ]} />
            )}
            {tab === 'contacts' && (
              <DataTable ariaLabel="سجل التواصل" rowKey={(x) => x.id} rows={detail.contacts} emptyTitle="لا يوجد سجل تواصل" columns={[
                { key: 'c', header: 'القناة', render: (x) => CHANNEL_LABEL[x.channel] },
                { key: 's', header: 'الموضوع', render: (x) => x.subject ?? '—' },
                { key: 'm', header: 'الرسالة', render: (x) => x.message ?? '—' },
                { key: 'd', header: 'التاريخ', render: (x) => new Date(x.createdAt).toLocaleString('ar-EG') },
              ]} />
            )}
          </div>
        )}
      </Modal>

      {/* Add / edit */}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'تعديل عميل' : 'إضافة عميل'} size="md"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button onClick={saveCustomer}>حفظ</Button></>}>
        {form && (
          <div className="grid gap-3 md:grid-cols-2">
            <FormField label="الاسم" required><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></FormField>
            <FormField label="الهاتف" required><input className={inputCls} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></FormField>
            <FormField label="البريد الإلكتروني"><input type="email" className={inputCls} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></FormField>
            <FormField label="المدينة"><input className={inputCls} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></FormField>
            <div className="md:col-span-2"><FormField label="العنوان"><input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></FormField></div>
            <div className="md:col-span-2"><FormField label="ملاحظات"><textarea className={inputCls} rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormField></div>
          </div>
        )}
      </Modal>

      {/* Message */}
      <Modal open={!!msg} onClose={() => setMsg(null)} title={msg ? `رسالة إلى ${msg.name}` : ''} size="md"
        footer={<><Button variant="secondary" onClick={() => setMsg(null)}>إلغاء</Button><Button onClick={sendMessage} leadingIcon={<Send size={14} />}>إرسال وتسجيل</Button></>}>
        {msg && (
          <div className="space-y-3">
            <FormField label="القناة">
              <select className={inputCls} value={msg.channel} onChange={(e) => setMsg({ ...msg, channel: e.target.value as ContactChannel })}>
                {(Object.keys(CHANNEL_LABEL) as ContactChannel[]).map((k) => <option key={k} value={k}>{CHANNEL_LABEL[k]}</option>)}
              </select>
            </FormField>
            <FormField label="الموضوع"><input className={inputCls} value={msg.subject} onChange={(e) => setMsg({ ...msg, subject: e.target.value })} /></FormField>
            <FormField label="نص الرسالة / ملخص التواصل"><textarea className={inputCls} rows={4} value={msg.message} onChange={(e) => setMsg({ ...msg, message: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>

      {/* Points */}
      <Modal open={!!pointsForm} onClose={() => setPointsForm(null)} title={pointsForm ? `${pointsForm.type === 'EARN' ? 'إضافة' : 'خصم'} نقاط — ${pointsForm.name}` : ''} size="sm"
        footer={<><Button variant="secondary" onClick={() => setPointsForm(null)}>إلغاء</Button><Button onClick={applyPoints}>تطبيق</Button></>}>
        {pointsForm && (
          <div className="space-y-3">
            <FormField label="عدد النقاط" required><input type="number" min={1} className={inputCls} value={pointsForm.points} onChange={(e) => setPointsForm({ ...pointsForm, points: Number(e.target.value) })} /></FormField>
            <FormField label="ملاحظات"><input className={inputCls} value={pointsForm.notes} onChange={(e) => setPointsForm({ ...pointsForm, notes: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!profileForm} onClose={() => setProfileForm(null)} title="الحساسية والتفضيلات" size="md"
        footer={<><Button variant="secondary" onClick={() => setProfileForm(null)}>إلغاء</Button><Button onClick={saveProfile}>حفظ</Button></>}>
        {profileForm && (
          <div className="space-y-3">
            <FormField label="الحساسية الغذائية المعلنة" hint="مثال: مكسرات، لاكتوز، جلوتين"><textarea className={inputCls} rows={3} value={profileForm.allergies} onChange={(e) => setProfileForm({ ...profileForm, allergies: e.target.value })} /></FormField>
            <FormField label="تفضيلات الطعام"><textarea className={inputCls} rows={3} value={profileForm.foodPreferences} onChange={(e) => setProfileForm({ ...profileForm, foodPreferences: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>

      <ConfirmModal open={!!rewardTarget} title="استبدال مكافأة"
        message={rewardTarget ? `سيُخصم ${rewardTarget.pointsCost} نقطة من رصيد العميل مقابل "${rewardTarget.name}".` : ''}
        confirmLabel="استبدال" onConfirm={redeemReward} onClose={() => setRewardTarget(null)} />

      <ConfirmModal open={!!toggleTarget} title={toggleTarget?.isActive ? 'إخفاء العميل' : 'إظهار العميل'}
        message={toggleTarget?.isActive ? 'سيُخفى العميل من القوائم مع الاحتفاظ بسجل طلباته وفواتيره.' : 'سيظهر العميل مجددًا في القوائم.'}
        confirmLabel="تأكيد" onConfirm={applyToggle} onClose={() => setToggleTarget(null)} />
    </div>
  );
};

export default RestaurantCustomersPage;
