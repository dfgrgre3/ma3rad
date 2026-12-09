import React, { useCallback, useEffect, useState } from 'react';
import { customerRelationsDomain } from '../../../services/domains/lan/routedDomains';
import { CustomerRelationsService, type ComplaintSeverity, type ComplaintStatus, type CustomerComplaint, type CustomerContact } from '../../../services/domains/customers/CustomerRelationsService';
import { PricingService } from '../../../services/domains/sales/PricingService';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { useToast } from '../../../components/ui/Toast';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';

const STATUS_LABEL: Record<ComplaintStatus, string> = { OPEN: 'مفتوحة', IN_PROGRESS: 'قيد المعالجة', RESOLVED: 'تم الحل', CLOSED: 'مغلقة' };
const SEVERITY_LABEL: Record<ComplaintSeverity, string> = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية' };
const inputCls = 'w-full rounded-lg border border-line px-2 py-1.5 text-xs';

interface Props { customerId: string; canEdit: boolean; }

export const CustomerRelationsPanel: React.FC<Props> = ({ customerId, canEdit }) => {
  const toast = useToast();
  const c = useSalesActivityCopy().common;
  const [service] = useState(() => customerRelationsDomain.create());
  const [contacts, setContacts] = useState<CustomerContact[]>([]);
  const [complaints, setComplaints] = useState<CustomerComplaint[]>([]);
  const [salesRepId, setSalesRepId] = useState('');
  const [priceListId, setPriceListId] = useState('');
  const [reps, setReps] = useState<Array<{ id: string; name: string }>>([]);
  const [priceLists, setPriceLists] = useState<Array<{ id: string; name: string }>>([]);
  const [contactForm, setContactForm] = useState({ name: '', jobTitle: '', phone: '', email: '', isPrimary: false });
  const [complaintForm, setComplaintForm] = useState({ subject: '', details: '', severity: 'MEDIUM' as ComplaintSeverity });

  const load = useCallback(() => {
    try {
      setContacts(service.getContacts(customerId));
      setComplaints(service.getComplaints(customerId));
      const a = service.getAssignment(customerId);
      setSalesRepId(a.salesRepId || '');
      setPriceListId(a.priceListId || '');
    } catch (e: any) { toast.error(e?.message || 'تعذر تحميل بيانات العميل.'); }
    try { setReps(EmployeeService.getSalesReps().map((r: any) => ({ id: r.id, name: r.name }))); } catch { setReps([]); }
    try { setPriceLists(new PricingService().getPriceLists().map((p: any) => ({ id: p.id, name: p.name }))); } catch { setPriceLists([]); }
  }, [customerId, service, toast]);

  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => unknown, ok: string) => {
    try { await fn(); toast.success(ok); load(); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية.'); }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-3 text-sm font-black">مسؤول المبيعات وقائمة الأسعار</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          <select disabled={!canEdit} value={salesRepId} onChange={(e) => setSalesRepId(e.target.value)} className={inputCls} aria-label="مسؤول المبيعات">
            <option value="">بدون مسؤول مبيعات</option>
            {reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select disabled={!canEdit} value={priceListId} onChange={(e) => setPriceListId(e.target.value)} className={inputCls} aria-label="قائمة الأسعار">
            <option value="">قائمة الأسعار الافتراضية</option>
            {priceLists.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {canEdit && (
            <button className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white"
              onClick={() => run(() => service.setAssignment(customerId, { salesRepId: salesRepId || null, priceListId: priceListId || null }), 'تم حفظ التعيين.')}>
              {c.saveLabel}
            </button>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-3 text-sm font-black">جهات الاتصال</h3>
        {contacts.length === 0 ? <p className="text-xs text-muted">لا توجد جهات اتصال.</p> : (
          <ul className="mb-3 divide-y divide-line text-xs">
            {contacts.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  <b>{c.name}</b>{c.isPrimary && <span className="mr-1 rounded-full bg-success-soft px-2 py-0.5 text-[10px] text-success">رئيسية</span>}
                  <span className="block text-muted">{[c.jobTitle, c.phone, c.email].filter(Boolean).join(' · ')}</span>
                </span>
                {canEdit && <button className="rounded bg-danger-soft px-2 py-1 text-danger" onClick={() => run(() => service.deleteContact(c.id), 'تم حذف جهة الاتصال.')}>حذف</button>}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form className="grid gap-2 sm:grid-cols-5" onSubmit={(e) => {
            e.preventDefault();
            run(async () => { await service.addContact(customerId, contactForm); setContactForm({ name: '', jobTitle: '', phone: '', email: '', isPrimary: false }); }, 'تمت إضافة جهة الاتصال.');
          }}>
            <input required placeholder="الاسم" value={contactForm.name} onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })} className={inputCls} />
            <input placeholder="الوظيفة" value={contactForm.jobTitle} onChange={(e) => setContactForm({ ...contactForm, jobTitle: e.target.value })} className={inputCls} />
            <input placeholder={c.phoneLabel} value={contactForm.phone} onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })} className={inputCls} />
            <input type="email" placeholder="البريد" value={contactForm.email} onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })} className={inputCls} />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={contactForm.isPrimary} onChange={(e) => setContactForm({ ...contactForm, isPrimary: e.target.checked })} /> رئيسية</label>
            <button type="submit" className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white sm:col-span-5">إضافة جهة اتصال</button>
          </form>
        )}
      </section>

      <section className="rounded-xl border border-line bg-surface p-4">
        <h3 className="mb-3 text-sm font-black">الشكاوى</h3>
        {complaints.length === 0 ? <p className="text-xs text-muted">لا توجد شكاوى.</p> : (
          <ul className="mb-3 divide-y divide-line text-xs">
            {complaints.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  <b>{c.subject}</b> <span className="text-muted">({SEVERITY_LABEL[c.severity]})</span>
                  {c.details && <span className="block text-muted">{c.details}</span>}
                  <span className="block text-[10px] text-muted">{String(c.createdAt).slice(0, 10)}</span>
                </span>
                <select disabled={!canEdit} value={c.status} className="rounded border border-line px-1 py-1"
                  onChange={(e) => run(() => service.updateComplaintStatus(c.id, e.target.value as ComplaintStatus), 'تم تحديث حالة الشكوى.')}>
                  {(Object.keys(STATUS_LABEL) as ComplaintStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                </select>
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form className="grid gap-2 sm:grid-cols-4" onSubmit={(e) => {
            e.preventDefault();
            run(async () => { await service.addComplaint(customerId, complaintForm); setComplaintForm({ subject: '', details: '', severity: 'MEDIUM' }); }, 'تم تسجيل الشكوى.');
          }}>
            <input required placeholder="موضوع الشكوى" value={complaintForm.subject} onChange={(e) => setComplaintForm({ ...complaintForm, subject: e.target.value })} className={inputCls} />
            <input placeholder="التفاصيل" value={complaintForm.details} onChange={(e) => setComplaintForm({ ...complaintForm, details: e.target.value })} className={inputCls} />
            <select value={complaintForm.severity} onChange={(e) => setComplaintForm({ ...complaintForm, severity: e.target.value as ComplaintSeverity })} className={inputCls}>
              {(Object.keys(SEVERITY_LABEL) as ComplaintSeverity[]).map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}
            </select>
            <button type="submit" className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">تسجيل شكوى</button>
          </form>
        )}
      </section>
    </div>
  );
};
