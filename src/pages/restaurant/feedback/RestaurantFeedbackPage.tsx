import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Star, MessageSquareReply, Flag, RefreshCw, Plus } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantEngagementService } from '../../../services/domains/restaurant/RestaurantEngagementService';
import type { RestaurantFeedback, RestaurantComplaintCategory, RestaurantComplaintStatus, RestaurantCompensationType, RestaurantRecoveryStats } from '../../../services/domains/restaurant/types';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { createRoutedRestaurantEngagementService } from '../../../services/domains/restaurant/restaurantCrmLanOps';

const Stars = ({ rating }: { rating: number }) => (
  <span className="text-warning">{'★'.repeat(rating)}{'☆'.repeat(5 - rating)}</span>
);

const CATEGORIES: Record<RestaurantComplaintCategory, string> = {
  FOOD_QUALITY: 'جودة الطعام', SERVICE: 'الخدمة', DELAY: 'التأخير', CLEANLINESS: 'النظافة',
  WRONG_ORDER: 'طلب خاطئ', PRICE: 'السعر', OTHER: 'أخرى',
};
const STATUSES: Record<RestaurantComplaintStatus, string> = { OPEN: 'مفتوحة', IN_PROGRESS: 'قيد المعالجة', RESOLVED: 'تم الحل', CLOSED: 'مغلقة' };
const COMP_TYPES: Record<RestaurantCompensationType, string> = { POINTS: 'نقاط ولاء', COUPON: 'كوبون خصم', REFUND: 'استرداد مبلغ', COMP_ITEM: 'صنف مجاني' };

const SUB_RATINGS = [
  ['foodRating', 'الطعام'], ['serviceRating', 'الخدمة'], ['speedRating', 'سرعة التحضير'], ['cleanlinessRating', 'النظافة'],
] as const;
type SubKey = typeof SUB_RATINGS[number][0];
const EMPTY_SUB: Record<SubKey, number> = { foodRating: 0, serviceRating: 0, speedRating: 0, cleanlinessRating: 0 };

type StatusFilter = 'ALL' | 'COMPLAINTS' | 'UNANSWERED';

export const RestaurantFeedbackPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const service = useMemo(() => createRoutedRestaurantEngagementService(), []);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<RestaurantFeedback[]>([]);
  const [replyTo, setReplyTo] = useState<RestaurantFeedback | null>(null);
  const [replyText, setReplyText] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [stars, setStars] = useState(0);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [newRating, setNewRating] = useState(5);
  const [newCustomer, setNewCustomer] = useState('');
  const [newComment, setNewComment] = useState('');
  const [newComplaint, setNewComplaint] = useState(false);
  const [newCategory, setNewCategory] = useState<RestaurantComplaintCategory>('OTHER');
  const [newSub, setNewSub] = useState<Record<SubKey, number>>({ ...EMPTY_SUB });
  const [newAssignee, setNewAssignee] = useState('');
  const [newEmployee, setNewEmployee] = useState('');
  const [staff, setStaff] = useState<Array<{ id: string; name: string }>>([]);
  const [stats, setStats] = useState<RestaurantRecoveryStats | null>(null);
  const [analytics, setAnalytics] = useState<ReturnType<RestaurantEngagementService['getFeedbackAnalytics']> | null>(null);
  const [compFor, setCompFor] = useState<RestaurantFeedback | null>(null);
  const [compType, setCompType] = useState<RestaurantCompensationType>('POINTS');
  const [compValue, setCompValue] = useState('');
  const [compNote, setCompNote] = useState('');

  const load = () => {
    try { setItems(service.getFeedback()); setStats(service.getRecoveryStats()); setError(null); try { setStaff(service.getComplaintStaff()); } catch { /* اختياري */ } try { setAnalytics(service.getFeedbackAnalytics()); } catch { setAnalytics(null); } }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل التقييمات.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(load, 60000, false);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((f) => {
      if (filter === 'COMPLAINTS' && !f.isComplaint) return false;
      if (filter === 'UNANSWERED' && f.response) return false;
      if (stars && f.rating !== stars) return false;
      const day = f.createdAt.slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (q && !`${f.customerName ?? ''} ${f.comment ?? ''} ${f.orderNumber ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, stars, search, from, to]);

  const distribution = useMemo(() => {
    const counts = [0, 0, 0, 0, 0, 0];
    items.forEach((f) => { counts[Math.min(5, Math.max(1, f.rating))] += 1; });
    return counts;
  }, [items]);
  const complaintsCount = items.filter((f) => f.isComplaint).length;
  const unansweredCount = items.filter((f) => !f.response).length;
  const avg = items.length ? (items.reduce((s, f) => s + f.rating, 0) / items.length).toFixed(1) : '—';
  const subAvg = SUB_RATINGS.map(([k, label]) => {
    const vals = items.map((f) => f[k]).filter((v): v is number => typeof v === 'number' && v > 0);
    return { label, avg: vals.length ? (vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1) : '—', count: vals.length };
  });
  const hasFilters = !!(stars || search || from || to || filter !== 'ALL');

  const submitNew = async () => {
    try {
      await service.saveFeedback({
        rating: newRating,
        customerName: newCustomer.trim() || undefined,
        comment: newComment.trim() || undefined,
        isComplaint: newComplaint,
        category: newComplaint ? newCategory : undefined,
        foodRating: newSub.foodRating || undefined, serviceRating: newSub.serviceRating || undefined,
        speedRating: newSub.speedRating || undefined, cleanlinessRating: newSub.cleanlinessRating || undefined,
        assignedTo: newComplaint ? newAssignee.trim() || undefined : undefined,
        employeeId: newComplaint ? newEmployee.trim() || undefined : undefined,
      });
      toast.success('تم تسجيل التقييم.');
      setNewOpen(false);
      setNewCustomer(''); setNewComment(''); setNewComplaint(false); setNewRating(5); setNewSub({ ...EMPTY_SUB }); setNewAssignee(''); setNewEmployee('');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل تسجيل التقييم.'); }
  };

  const act = async (fn: () => void | Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error(e instanceof Error ? e.message : 'تعذر تنفيذ العملية.'); }
  };
  const submitComp = async () => {
    if (!compFor) return;
    act(async () => {
      const coupon = await service.grantCompensation(compFor.id, { type: compType, value: Number(compValue), note: compNote });
      if (coupon) toast.success('تم إنشاء الكوبون', coupon);
      setCompFor(null); setCompValue(''); setCompNote('');
    }, 'تم صرف التعويض.');
  };

  const submitReply = async () => {
    if (!replyTo || !replyText.trim()) return;
    try {
      await service.respondToFeedback(replyTo.id, replyText.trim());
      toast.success('تم إرسال الرد.');
      setReplyTo(null);
      setReplyText('');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل إرسال الرد.'); }
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title="تقييمات العملاء"
        description="آراء العملاء على الطلبات — متوسط التقييم والملاحظات والشكاوى"
        icon={<Star className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-warning-soft px-3 py-1 text-xs font-extrabold text-warning">المتوسط: {avg} ★</span>
            <select className="rounded-lg border px-2 py-1 text-xs" value={filter} onChange={(e) => setFilter(e.target.value as StatusFilter)}>
              <option value="ALL">الكل</option>
              <option value="COMPLAINTS">الشكاوى فقط</option>
              <option value="UNANSWERED">بدون رد</option>
            </select>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="تقييمات العملاء"
              fileName="restaurant-feedback"
              kpis={[{ label: 'المتوسط', value: avg }, { label: 'الشكاوى', value: complaintsCount }, { label: 'بدون رد', value: unansweredCount }]}
              columns={[
                { key: 'date', label: 'التاريخ' }, { key: 'customer', label: 'العميل' }, { key: 'order', label: 'الطلب' },
                { key: 'rating', label: 'التقييم', type: 'number' }, { key: 'complaint', label: 'شكوى' },
                { key: 'comment', label: 'التعليق' }, { key: 'response', label: 'الرد' },
              ]}
              rows={shown.map((f) => ({
                date: new Date(f.createdAt).toLocaleString('ar-EG'), customer: f.customerName ?? 'عميل', order: f.orderNumber ?? '',
                rating: f.rating, complaint: f.isComplaint ? 'نعم' : 'لا', comment: f.comment ?? '', response: f.response ?? '',
              }))}
            />
            <Button size="sm" variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setNewOpen(true)}>تسجيل تقييم</Button>
            <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4" /></Button>
          </div>
        }
      />
      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

      <Card>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1">
            {[5, 4, 3, 2, 1].map((n) => {
              const pct = items.length ? Math.round((distribution[n] / items.length) * 100) : 0;
              return (
                <button key={n} type="button" onClick={() => setStars(stars === n ? 0 : n)}
                  className={`flex w-full items-center gap-2 rounded px-1 text-xs ${stars === n ? 'bg-warning-soft' : ''}`}>
                  <span className="w-8 text-warning">{n} ★</span>
                  <span className="h-2 flex-1 overflow-hidden rounded bg-muted/40"><span className="block h-full bg-warning" style={{ width: `${pct}%` }} /></span>
                  <span className="w-16 text-end text-muted">{distribution[n]} ({pct}%)</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-muted/30 p-2"><div className="text-lg font-extrabold">{items.length}</div>إجمالي التقييمات</div>
            <div className="rounded-lg bg-danger-soft p-2"><div className="text-lg font-extrabold text-danger">{complaintsCount}</div>شكاوى</div>
            <div className="rounded-lg bg-warning-soft p-2"><div className="text-lg font-extrabold text-warning">{unansweredCount}</div>بدون رد</div>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs md:grid-cols-4">
          {subAvg.map((s) => (
            <div key={s.label} className="rounded-lg bg-muted/30 p-2"><div className="text-lg font-extrabold">{s.avg} ★</div>رضا عن {s.label} ({s.count})</div>
          ))}
        </div>
        {stats && (
          <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs md:grid-cols-4">
            <div className="rounded-lg bg-muted/30 p-2"><div className="text-lg font-extrabold">{stats.open}</div>شكاوى مفتوحة</div>
            <div className="rounded-lg bg-muted/30 p-2"><div className="text-lg font-extrabold">{stats.avgResolutionHours} س</div>متوسط زمن الحل</div>
            <div className="rounded-lg bg-success-soft p-2"><div className="text-lg font-extrabold text-success">{stats.recoveredPct}%</div>استرداد الرضا ({stats.followUps} متابعة)</div>
            <div className="rounded-lg bg-muted/30 p-2"><div className="text-lg font-extrabold">{stats.byCategory[0] ? (CATEGORIES[stats.byCategory[0].category as RestaurantComplaintCategory] ?? 'غير محدد') : '—'}</div>أكثر سبب شكاوى</div>
          </div>
        )}
        {analytics && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className={analytics.slaBreached ? 'font-bold text-danger' : ''}>تجاوز SLA: {analytics.slaBreached}</span>
            {analytics.byChannel.slice(0, 4).map((c) => <span key={c.key} className="rounded-full bg-muted/40 px-2 py-0.5">{c.key}: {c.count}</span>)}
            {analytics.byItem.slice(0, 4).map((c) => <span key={c.key} className="rounded-full bg-muted/40 px-2 py-0.5">صنف {c.key}: {c.count}</span>)}
            <Button size="sm" variant="secondary" onClick={() => act(async () => { const n = await service.escalateBreaching(); toast.success(`صُعّدت ${n} شكوى متجاوزة`); }, 'تم التصعيد.')}>تصعيد المتجاوزة للـSLA</Button>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <input className="rounded-lg border px-2 py-1" placeholder="بحث: عميل / تعليق / رقم طلب" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="flex items-center gap-1">من <input type="date" className="rounded-lg border px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="flex items-center gap-1">إلى <input type="date" className="rounded-lg border px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          {hasFilters && <Button size="sm" variant="ghost" onClick={() => { setStars(0); setSearch(''); setFrom(''); setTo(''); setFilter('ALL'); }}>مسح الفلاتر</Button>}
          <span className="text-muted">النتائج: {shown.length}</span>
        </div>
      </Card>

      <div className="grid gap-3">
        {shown.map((f) => (
          <Card key={f.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Stars rating={f.rating} />
                  <span className="text-xs font-extrabold">{f.customerName ?? 'عميل'}</span>
                  {f.orderNumber && (
                    f.orderId
                      ? <button type="button" className="text-[10px] text-primary underline" onClick={() => navigate(`/restaurant/orders?order=${f.orderId}`)}>طلب #{f.orderNumber}</button>
                      : <span className="text-[10px] text-muted">طلب #{f.orderNumber}</span>
                  )}
                  {f.isComplaint && <span className="flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger"><Flag className="h-3 w-3" />شكوى</span>}
                  {f.isComplaint && <span className="rounded-full bg-muted/40 px-2 py-0.5 text-[10px]">{f.priority} · {f.severity}{f.slaDueAt ? ` · SLA ${new Date(f.slaDueAt).toLocaleString('ar-EG')}` : ''}{f.sourceChannel ? ` · ${f.sourceChannel}` : ''}</span>}
                  {f.slaBreached && <span className="rounded-full bg-danger px-2 py-0.5 text-[10px] font-bold text-white">⛔ تجاوز SLA{f.escalatedAt ? ' (مصعّدة)' : ''}</span>}
                  {f.rootCause && <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] text-success" title={f.rootCause}>سبب جذري موثق</span>}
                  <span className="text-[10px] text-muted">{new Date(f.createdAt).toLocaleString('ar-EG')}</span>
                </div>
                {SUB_RATINGS.some(([k]) => f[k]) && (
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-muted">
                    {SUB_RATINGS.map(([k, label]) => f[k] ? <span key={k}>{label}: <Stars rating={f[k]!} /></span> : null)}
                  </div>
                )}
                {f.comment && <p className="mt-2 text-sm text-foreground/90">{f.comment}</p>}
                {f.isComplaint && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <select className="rounded-lg border px-2 py-1" value={f.status}
                      onChange={(e) => act(async () => {
                        const st = e.target.value as RestaurantComplaintStatus;
                        let rootCause = f.rootCause ?? undefined;
                        if ((st === 'RESOLVED' || st === 'CLOSED') && !rootCause) {
                          const entered = window.prompt('سبب الجذر وإجراء المعالجة الموثق (إلزامي قبل الإغلاق/الحل):');
                          if (!entered?.trim()) throw new Error('أدخل سبب الجذر أولًا.');
                          rootCause = entered.trim();
                        }
                        if (st === 'CLOSED' && f.followUpRating == null) throw new Error('لا إغلاق نهائي قبل قياس رضا العميل بعد المعالجة (سجّل تقييم المتابعة) — أو أبقِها «تم الحل».');
                        await service.updateComplaint(f.id, { status: st, rootCause });
                      }, 'تم تحديث الحالة.')}>
                      {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <select className="rounded-lg border px-2 py-1" value={f.category ?? ''}
                      onChange={(e) => e.target.value && act(async () => await service.updateComplaint(f.id, { category: e.target.value as RestaurantComplaintCategory }), 'تم تحديث السبب.')}>
                      <option value="">السبب…</option>
                      {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <label className="flex items-center gap-1">المسؤول:
                      <select className="w-32 rounded-lg border px-2 py-1" value={f.assignedTo ?? ''}
                        onChange={(e) => act(async () => await service.updateComplaint(f.id, { assignedTo: e.target.value }), 'تم تعيين المسؤول.')}>
                        <option value="">غير معيّن</option>
                        {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        {f.assignedTo && !staff.some((s) => s.id === f.assignedTo) && <option value={f.assignedTo}>{f.assignedTo}</option>}
                      </select>
                    </label>
                    <label className="flex items-center gap-1">الموظف المعني:
                      <select className="w-32 rounded-lg border px-2 py-1" value={f.employeeId ?? ''}
                        onChange={(e) => act(async () => await service.updateComplaint(f.id, { employeeId: e.target.value }), 'تم ربط الموظف.')}>
                        <option value="">غير محدد</option>
                        {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        {f.employeeId && !staff.some((s) => s.id === f.employeeId) && <option value={f.employeeId}>{f.employeeId}</option>}
                      </select>
                    </label>
                    {f.compensationType
                      ? <span className="rounded-full bg-success-soft px-2 py-0.5 font-bold text-success">تعويض: {COMP_TYPES[f.compensationType]} {f.compensationValue}{f.compensationNote ? ` — ${f.compensationNote}` : ''}</span>
                      : f.status !== 'CLOSED' && <>
                          <Button size="sm" variant="secondary" disabled={!f.customerId} title={f.customerId ? undefined : 'الشكوى غير مرتبطة بعميل'} onClick={() => { setCompFor(f); setCompType('POINTS'); }}>إضافة نقاط</Button>
                          <Button size="sm" variant="secondary" onClick={() => { setCompFor(f); setCompType('COUPON'); }}>إصدار كوبون</Button>
                          <Button size="sm" variant="ghost" onClick={() => { setCompFor(f); setCompType('REFUND'); }}>تعويض آخر</Button>
                        </>}
                    {(f.status === 'RESOLVED' || f.status === 'CLOSED') && (f.followUpRating
                      ? <span className="text-muted">تقييم بعد الحل: <Stars rating={f.followUpRating} /></span>
                      : <span className="flex items-center gap-1 text-muted">تقييم العميل بعد الحل:
                          {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className="text-lg text-muted/50 hover:text-warning" onClick={() => act(async () => await service.recordFollowUp(f.id, n), 'تم تسجيل التقييم.')}>★</button>)}
                        </span>)}
                  </div>
                )}
                {f.response && (
                  <p className="mt-2 rounded-lg bg-muted/40 p-2 text-xs text-muted">
                    <span className="font-bold">رد الإدارة: </span>{f.response}
                  </p>
                )}
              </div>
              {!f.response && (
                <Button size="sm" variant="secondary" leadingIcon={<MessageSquareReply size={13} />} onClick={() => { setReplyTo(f); setReplyText(''); }}>رد</Button>
              )}
            </div>
          </Card>
        ))}
        {shown.length === 0 && <Card><p className="py-8 text-center text-sm font-bold text-muted">{hasFilters ? 'لا نتائج مطابقة للفلاتر.' : 'لا توجد تقييمات بعد.'}</p></Card>}
      </div>

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="تسجيل تقييم / شكوى" size="sm"
        footer={<><Button variant="secondary" onClick={() => setNewOpen(false)}>إلغاء</Button><Button onClick={submitNew}>حفظ</Button></>}>
        <div className="space-y-3">
          <FormField label="التقييم" required>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setNewRating(n)}
                  className={`text-2xl ${n <= newRating ? 'text-warning' : 'text-muted/40'}`}>★</button>
              ))}
            </div>
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            {SUB_RATINGS.map(([k, label]) => (
              <FormField key={k} label={`تقييم ${label}`}>
                <div className="flex gap-0.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" onClick={() => setNewSub({ ...newSub, [k]: newSub[k] === n ? 0 : n })}
                      className={`text-lg ${n <= newSub[k] ? 'text-warning' : 'text-muted/40'}`}>★</button>
                  ))}
                </div>
              </FormField>
            ))}
          </div>
          <FormField label="اسم العميل">
            <input className="w-full rounded-lg border px-2 py-1.5" value={newCustomer} onChange={(e) => setNewCustomer(e.target.value)} placeholder="عميل هاتفي / صالة…" />
          </FormField>
          <FormField label="التعليق">
            <textarea className="w-full rounded-lg border px-2 py-1.5" rows={3} value={newComment} onChange={(e) => setNewComment(e.target.value)} />
          </FormField>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={newComplaint} onChange={(e) => setNewComplaint(e.target.checked)} />
            تسجيل كشكوى
          </label>
          {newComplaint && (
            <FormField label="سبب الشكوى">
              <select className="w-full rounded-lg border px-2 py-1.5" value={newCategory} onChange={(e) => setNewCategory(e.target.value as RestaurantComplaintCategory)}>
                {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </FormField>
          )}
          {newComplaint && (
            <div className="grid grid-cols-2 gap-2">
              <FormField label="المسؤول عن المعالجة"><select className="w-full rounded-lg border px-2 py-1.5" value={newAssignee} onChange={(e) => setNewAssignee(e.target.value)}><option value="">—</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormField>
              <FormField label="الموظف المعني بالشكوى"><select className="w-full rounded-lg border px-2 py-1.5" value={newEmployee} onChange={(e) => setNewEmployee(e.target.value)}><option value="">—</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormField>
            </div>
          )}
        </div>
      </Modal>

      <Modal open={!!compFor} onClose={() => setCompFor(null)} title="صرف تعويض للعميل" size="sm"
        footer={<><Button variant="secondary" onClick={() => setCompFor(null)}>إلغاء</Button><Button onClick={submitComp}>صرف</Button></>}>
        <div className="space-y-3">
          <FormField label="نوع التعويض">
            <select className="w-full rounded-lg border px-2 py-1.5" value={compType} onChange={(e) => setCompType(e.target.value as RestaurantCompensationType)}>
              {Object.entries(COMP_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </FormField>
          <FormField label={compType === 'POINTS' ? 'عدد النقاط' : 'القيمة'} required>
            <input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={compValue} onChange={(e) => setCompValue(e.target.value)} />
          </FormField>
          {compType === 'POINTS' && !compFor?.customerId && <p className="text-xs text-danger">الشكوى غير مرتبطة بعميل محدد، لا يمكن منح نقاط.</p>}
          {(compType === 'REFUND' || compType === 'COMP_ITEM') && <p className="text-xs text-muted">يُسجَّل فقط في الشكوى وسجل التدقيق، ويُنفَّذ الاسترداد أو الصنف المجاني يدويًا من الكاشير.</p>}
          <FormField label="ملاحظة"><textarea className="w-full rounded-lg border px-2 py-1.5" rows={2} value={compNote} onChange={(e) => setCompNote(e.target.value)} /></FormField>
        </div>
      </Modal>

      <Modal open={!!replyTo} onClose={() => setReplyTo(null)} title="الرد على التقييم" size="sm"
        footer={<><Button variant="secondary" onClick={() => setReplyTo(null)}>إلغاء</Button><Button onClick={submitReply}>إرسال الرد</Button></>}>
        <FormField label="نص الرد" required>
          <textarea className="w-full rounded-lg border px-2 py-1.5" rows={3} value={replyText} onChange={(e) => setReplyText(e.target.value)} />
        </FormField>
      </Modal>
    </div>
  );
};

export default RestaurantFeedbackPage;
