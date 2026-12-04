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
import type { RestaurantFeedback } from '../../../services/domains/restaurant/types';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';

const Stars = ({ rating }: { rating: number }) => (
  <span className="text-warning">{'★'.repeat(rating)}{'☆'.repeat(5 - rating)}</span>
);

type StatusFilter = 'ALL' | 'COMPLAINTS' | 'UNANSWERED';

export const RestaurantFeedbackPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const service = useMemo(() => new RestaurantEngagementService(), []);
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

  const load = () => {
    try { setItems(service.getFeedback()); setError(null); }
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
  const hasFilters = !!(stars || search || from || to || filter !== 'ALL');

  const submitNew = () => {
    try {
      service.saveFeedback({
        rating: newRating,
        customerName: newCustomer.trim() || undefined,
        comment: newComment.trim() || undefined,
        isComplaint: newComplaint,
      });
      toast.success('تم تسجيل التقييم.');
      setNewOpen(false);
      setNewCustomer(''); setNewComment(''); setNewComplaint(false); setNewRating(5);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل تسجيل التقييم.'); }
  };

  const submitReply = () => {
    if (!replyTo || !replyText.trim()) return;
    try {
      service.respondToFeedback(replyTo.id, replyText.trim());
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
                  <span className="text-[10px] text-muted">{new Date(f.createdAt).toLocaleString('ar-EG')}</span>
                </div>
                {f.comment && <p className="mt-2 text-sm text-foreground/90">{f.comment}</p>}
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
