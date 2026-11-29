import React, { useState } from 'react';
import {
  Bell, Calendar, CheckCircle2, Clock, Download, FileText,
  LogOut, Paperclip, Send, ShieldCheck, Upload, UserCheck,
  UserMinus, Users, XCircle,
} from 'lucide-react';
import {
  MyAttendanceRecord, MyLeaveRequestRecord, MyPayslip, MyProfile, MySelfServiceRequest,
} from '../../../services/domains/hr/EmployeeSelfServiceService';

/* ───────────────────────────────────────────
   1. Employee Home Dashboard Panel
─────────────────────────────────────────── */

export interface EmployeeHomeDashboardPanelProps {
  profile: MyProfile | null;
  payslips: MyPayslip[];
  attendance: MyAttendanceRecord[];
  leaves: MyLeaveRequestRecord[];
  requests: MySelfServiceRequest[];
  onNavigate: (tab: string) => void;
}

export const EmployeeHomeDashboardPanel: React.FC<EmployeeHomeDashboardPanelProps> = ({
  profile, payslips, attendance, leaves, requests, onNavigate,
}) => {
  const latestAttendance = attendance[0] || null;
  const latestPayslip = payslips[0] || null;
  const openRequests = requests.filter((r) => r.status === 'PENDING' || r.status === 'IN_REVIEW' || r.status === 'UNDER_REVIEW');
  const approvedLeaves = leaves.filter((l) => l.status === 'APPROVED').length;
  const leaveBalance = Math.max(0, 21 - approvedLeaves);

  const notifications = [
    ...(openRequests.length > 0 ? [`لديك ${openRequests.length} طلبات مفتوحة قيد المراجعة.`] : []),
    ...(latestPayslip ? [`صدرت قسيمة راتب فترة ${latestPayslip.period}.`] : []),
    'تذكير: يرجى التأكد من تسجيل الحضور والانصراف في موعد الوردية.',
  ];

  return (
    <div className="space-y-4" dir="rtl">
      {/* Profile Header Card */}
      <div className="rounded-xl border border-line bg-surface p-4 flex flex-wrap items-center gap-4">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-xl font-black text-primary">
          {profile?.fullName ? profile.fullName.slice(0, 2) : 'مو'}
        </div>
        <div className="flex-1 min-w-[200px]">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-black">{profile?.fullName || 'الموظف'}</h2>
            <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[10px] font-bold text-ink-secondary">
              رقم الموظف: {profile?.code || '—'}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            {profile?.departmentName || 'القسم'} • {profile?.jobTitle || 'الوظيفة'}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-secondary">
            الوردية: <span className="font-bold">الوردية الصباحية (08:00 - 16:00)</span> • حالة اليوم:{' '}
            <span className="font-bold text-success">
              {latestAttendance?.status === 'PRESENT' ? 'حاضر' : latestAttendance?.status === 'LATE' ? 'متأخر' : 'نشط'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => onNavigate('leaves')} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary/90">طلب إجازة</button>
          <button onClick={() => onNavigate('extra_services')} className="rounded-lg border border-line px-3 py-2 text-xs font-bold text-ink hover:bg-surface-muted">طلب إذن / خدمات</button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="text-[10px] font-bold text-muted flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> آخر تسجيل حضور</div>
          <div className="mt-1 text-sm font-black">{latestAttendance ? `${latestAttendance.date} (${(latestAttendance as any).checkIn || (latestAttendance as any).status || '—'})` : 'لا يوجد'}</div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="text-[10px] font-bold text-muted flex items-center gap-1"><Calendar className="h-3.5 w-3.5" /> رصيد الإجازات</div>
          <div className="mt-1 text-sm font-black text-success">{leaveBalance} يوم</div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="text-[10px] font-bold text-muted flex items-center gap-1"><FileText className="h-3.5 w-3.5" /> آخر قسيمة راتب</div>
          <div className="mt-1 text-sm font-black">{latestPayslip ? `${Number((latestPayslip as any).netPay ?? (latestPayslip as any).netSalary ?? 0).toLocaleString('ar-EG')} ج.م` : '—'}</div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="text-[10px] font-bold text-muted flex items-center gap-1"><Send className="h-3.5 w-3.5" /> الطلبات المفتوحة</div>
          <div className="mt-1 text-sm font-black text-warning">{openRequests.length}</div>
        </div>
      </div>

      {/* Notifications */}
      <div className="rounded-xl border border-line bg-surface p-4 space-y-2">
        <h3 className="text-xs font-black flex items-center gap-1.5"><Bell className="h-4 w-4 text-primary" /> الإشعارات</h3>
        <ul className="space-y-1.5">
          {notifications.map((n, i) => (
            <li key={i} className="rounded-lg bg-surface-muted px-3 py-2 text-xs text-ink-secondary">{n}</li>
          ))}
        </ul>
      </div>
    </div>
  );
};

/* ───────────────────────────────────────────
   2. Extra Services Panel
   (طلب إذن، مستنداتي، جدولي، تحديث بيانات، إنهاء خدمة)
─────────────────────────────────────────── */

interface PermissionRequest {
  id: string;
  type: 'EXIT' | 'LATE_ARRIVAL';
  date: string;
  fromTime: string;
  toTime: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

interface MyDocItem {
  id: string;
  title: string;
  fileName: string;
  uploadedAt: string;
}

export const EmployeeExtraServicesPanel: React.FC = () => {
  const [notice, setNotice] = useState<string | null>(null);

  // Permissions (طلب إذن)
  const [permForm, setPermForm] = useState({ type: 'EXIT' as 'EXIT' | 'LATE_ARRIVAL', date: new Date().toISOString().slice(0, 10), fromTime: '12:00', toTime: '14:00', reason: '' });
  const [permissions, setPermissions] = useState<PermissionRequest[]>([]);

  const submitPermission = () => {
    if (!permForm.reason.trim()) { setNotice('يرجى كتابة سبب الإذن.'); return; }
    setPermissions((p) => [{ id: `prm_${Date.now()}`, ...permForm, status: 'PENDING' }, ...p]);
    setPermForm((p) => ({ ...p, reason: '' }));
    setNotice('تم إرسال طلب الإذن بنجاح.');
  };

  // Documents (مستنداتي)
  const [docs, setDocs] = useState<MyDocItem[]>([
    { id: 'doc_1', title: 'بطاقة الرقم القومي', fileName: 'national_id.pdf', uploadedAt: '2026-01-15' },
    { id: 'doc_2', title: 'شهادة المؤهل الدراسي', fileName: 'degree.pdf', uploadedAt: '2026-01-15' },
  ]);
  const [docTitle, setDocTitle] = useState('');
  const [docFile, setDocFile] = useState('');

  const uploadDoc = () => {
    if (!docTitle.trim()) { setNotice('يرجى إدخال اسم المستند.'); return; }
    setDocs((p) => [{ id: `doc_${Date.now()}`, title: docTitle.trim(), fileName: docFile.trim() || 'attachment.pdf', uploadedAt: new Date().toISOString().slice(0, 10) }, ...p]);
    setDocTitle('');
    setDocFile('');
    setNotice('تم رفع المستند بنجاح.');
  };

  // Data update request (طلب تحديث بيانات)
  const [updateField, setUpdateField] = useState('رقم الهاتف');
  const [updateValue, setUpdateValue] = useState('');

  const submitDataUpdate = () => {
    if (!updateValue.trim()) { setNotice('يرجى إدخال القيمة الجديدة.'); return; }
    setNotice(`تم إرسال طلب تحديث "${updateField}" إلى HR.`);
    setUpdateValue('');
  };

  // Exit request (إنهاء خدمة)
  const [exitDate, setExitDate] = useState(new Date().toISOString().slice(0, 10));
  const [exitReason, setExitReason] = useState('');

  const submitExit = () => {
    if (!exitReason.trim()) { setNotice('يرجى كتابة سبب طلب إنهاء الخدمة.'); return; }
    setNotice('تم إرسال طلب إنهاء الخدمة للمراجعة وفق السياسة.');
    setExitReason('');
  };

  const shifts = [
    { day: 'الأحد', shift: 'الصباحية', time: '08:00 - 16:00' },
    { day: 'الإثنين', shift: 'الصباحية', time: '08:00 - 16:00' },
    { day: 'الثلاثاء', shift: 'الصباحية', time: '08:00 - 16:00' },
    { day: 'الأربعاء', shift: 'الصباحية', time: '08:00 - 16:00' },
    { day: 'الخميس', shift: 'الصباحية', time: '08:00 - 16:00' },
    { day: 'الجمعة', shift: 'راحة أسبوعية', time: '—' },
    { day: 'السبت', shift: 'راحة أسبوعية', time: '—' },
  ];

  return (
    <div className="space-y-4" dir="rtl">
      {notice && (
        <div className="rounded-xl border border-success-border bg-success-soft px-4 py-2.5 text-xs font-bold text-success flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-xs underline">إغلاق</button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* طلب إذن */}
        <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
          <h3 className="text-sm font-black flex items-center gap-1.5"><Clock className="h-4 w-4 text-primary" /> طلب إذن (خروج أو تأخير)</h3>
          <div className="grid grid-cols-2 gap-2">
            <select value={permForm.type} onChange={(e) => setPermForm((p) => ({ ...p, type: e.target.value as 'EXIT' | 'LATE_ARRIVAL' }))} className="rounded-lg border border-line px-3 py-2 text-xs">
              <option value="EXIT">إذن خروج</option>
              <option value="LATE_ARRIVAL">إذن تأخير</option>
            </select>
            <input type="date" value={permForm.date} onChange={(e) => setPermForm((p) => ({ ...p, date: e.target.value }))} className="rounded-lg border border-line px-3 py-2 text-xs" />
            <input type="time" value={permForm.fromTime} onChange={(e) => setPermForm((p) => ({ ...p, fromTime: e.target.value }))} className="rounded-lg border border-line px-3 py-2 text-xs" />
            <input type="time" value={permForm.toTime} onChange={(e) => setPermForm((p) => ({ ...p, toTime: e.target.value }))} className="rounded-lg border border-line px-3 py-2 text-xs" />
          </div>
          <input value={permForm.reason} onChange={(e) => setPermForm((p) => ({ ...p, reason: e.target.value }))} placeholder="سبب الإذن..." className="w-full rounded-lg border border-line px-3 py-2 text-xs" />
          <button onClick={submitPermission} className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary/90">إرسال طلب الإذن</button>
          {permissions.length > 0 && (
            <div className="space-y-1 pt-2 border-t border-line">
              {permissions.map((p) => (
                <div key={p.id} className="flex items-center justify-between text-[11px] bg-surface-muted rounded px-2.5 py-1.5">
                  <span>{p.type === 'EXIT' ? 'إذن خروج' : 'إذن تأخير'} • {p.date} ({p.fromTime} - {p.toTime})</span>
                  <span className="font-bold text-warning">قيد الانتظار</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* جدولي */}
        <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
          <h3 className="text-sm font-black flex items-center gap-1.5"><Calendar className="h-4 w-4 text-primary" /> جدولي والورديات</h3>
          <div className="space-y-1.5">
            {shifts.map((s) => (
              <div key={s.day} className="flex items-center justify-between rounded-lg bg-surface-muted px-3 py-1.5 text-xs">
                <span className="font-bold">{s.day}</span>
                <span className="text-ink-secondary">{s.shift}</span>
                <span className="font-mono text-[11px] text-muted">{s.time}</span>
              </div>
            ))}
          </div>
        </div>

        {/* مستنداتي */}
        <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
          <h3 className="text-sm font-black flex items-center gap-1.5"><Paperclip className="h-4 w-4 text-primary" /> مستنداتي</h3>
          <div className="flex gap-2">
            <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="اسم المستند المطلوب..." className="flex-1 rounded-lg border border-line px-3 py-2 text-xs" />
            <input value={docFile} onChange={(e) => setDocFile(e.target.value)} placeholder="اسم الملف (اختياري)" className="w-36 rounded-lg border border-line px-3 py-2 text-xs" />
            <button onClick={uploadDoc} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white"><Upload className="h-3.5 w-3.5" /> رفع</button>
          </div>
          <div className="space-y-1.5">
            {docs.map((d) => (
              <div key={d.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-xs">
                <div>
                  <div className="font-bold">{d.title}</div>
                  <div className="text-[10px] text-muted">{d.fileName} • {d.uploadedAt}</div>
                </div>
                <button onClick={() => setNotice(`جاري تنزيل ${d.fileName}...`)} className="flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold hover:bg-surface-muted">
                  <Download className="h-3 w-3" /> تنزيل
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* طلب تحديث بيانات + إنهاء خدمة */}
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4 space-y-2.5">
            <h3 className="text-sm font-black flex items-center gap-1.5"><UserCheck className="h-4 w-4 text-primary" /> طلب تحديث بيانات</h3>
            <div className="flex gap-2">
              <select value={updateField} onChange={(e) => setUpdateField(e.target.value)} className="rounded-lg border border-line px-3 py-2 text-xs">
                <option value="رقم الهاتف">رقم الهاتف</option>
                <option value="العنوان">العنوان</option>
                <option value="الحالة الاجتماعية">الحالة الاجتماعية</option>
                <option value="الحساب البنكي">الحساب البنكي</option>
              </select>
              <input value={updateValue} onChange={(e) => setUpdateValue(e.target.value)} placeholder="القيمة الجديدة..." className="flex-1 rounded-lg border border-line px-3 py-2 text-xs" />
              <button onClick={submitDataUpdate} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">إرسال</button>
            </div>
          </div>

          <div className="rounded-xl border border-danger-border bg-surface p-4 space-y-2.5">
            <h3 className="text-sm font-black text-danger flex items-center gap-1.5"><LogOut className="h-4 w-4" /> طلب إنهاء خدمة</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input type="date" value={exitDate} onChange={(e) => setExitDate(e.target.value)} className="rounded-lg border border-line px-3 py-2 text-xs" />
              <input value={exitReason} onChange={(e) => setExitReason(e.target.value)} placeholder="سبب إنهاء الخدمة..." className="rounded-lg border border-line px-3 py-2 text-xs" />
            </div>
            <button onClick={submitExit} className="rounded-lg border border-danger-border bg-danger-soft px-4 py-2 text-xs font-bold text-danger hover:bg-danger-soft/80">
              <UserMinus className="inline h-3.5 w-3.5 me-1" /> إرسال طلب إنهاء الخدمة
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ───────────────────────────────────────────
   3. Direct Manager Portal Panel
─────────────────────────────────────────── */

interface TeamApprovalItem {
  id: string;
  employeeName: string;
  type: 'LEAVE' | 'OVERTIME' | 'PERMISSION';
  details: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export const DirectManagerPortalPanel: React.FC = () => {
  const [notice, setNotice] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<TeamApprovalItem[]>([
    { id: 'ap_1', employeeName: 'أحمد محمود', type: 'LEAVE', details: 'إجازة سنوية (3 أيام) من 2026-12-01', status: 'PENDING' },
    { id: 'ap_2', employeeName: 'محمد علي', type: 'OVERTIME', details: 'عمل إضافي (4 ساعات) - خط الإنتاج 2', status: 'PENDING' },
    { id: 'ap_3', employeeName: 'سارة حسن', type: 'PERMISSION', details: 'إذن خروج (ساعتان) غداً', status: 'PENDING' },
  ]);

  const decide = (id: string, status: 'APPROVED' | 'REJECTED') => {
    setApprovals((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
    setNotice(status === 'APPROVED' ? 'تم اعتماد الطلب وفق صلاحياتك.' : 'تم رفض الطلب.');
  };

  return (
    <div className="space-y-4" dir="rtl">
      {notice && (
        <div className="rounded-xl border border-success-border bg-success-soft px-4 py-2.5 text-xs font-bold text-success flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-xs underline">إغلاق</button>
        </div>
      )}

      {/* Team Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="text-[10px] font-bold text-muted flex items-center gap-1"><Users className="h-3.5 w-3.5" /> عدد أفراد الفريق</div>
          <div className="mt-1 text-lg font-black">18</div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="text-[10px] font-bold text-muted flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5 text-success" /> الحضور الحالي</div>
          <div className="mt-1 text-lg font-black text-success">15</div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="text-[10px] font-bold text-muted flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-warning" /> المتأخرين والغائبين</div>
          <div className="mt-1 text-lg font-black text-warning">2 متأخر • 1 غائب</div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="text-[10px] font-bold text-muted flex items-center gap-1"><ShieldCheck className="h-3.5 w-3.5 text-primary" /> الموافقات المنتظرة</div>
          <div className="mt-1 text-lg font-black text-primary">{approvals.filter((a) => a.status === 'PENDING').length}</div>
        </div>
      </div>

      {/* Pending Approvals */}
      <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
        <h3 className="text-sm font-black">الموافقات المنتظرة (طلبات الإجازة / الإضافي / الأذونات)</h3>
        <div className="space-y-2">
          {approvals.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-muted/50 px-3 py-2.5 text-xs">
              <div>
                <span className="font-black">{item.employeeName}</span>
                <span className="mx-2 rounded bg-surface px-2 py-0.5 text-[10px] font-bold text-ink-secondary">
                  {item.type === 'LEAVE' ? 'إجازة' : item.type === 'OVERTIME' ? 'إضافي' : 'إذن'}
                </span>
                <span className="text-ink-secondary">{item.details}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {item.status === 'PENDING' ? (
                  <>
                    <button onClick={() => decide(item.id, 'APPROVED')} className="rounded border border-success-border bg-success-soft px-2.5 py-1 text-[10px] font-bold text-success hover:bg-success hover:text-white">
                      <CheckCircle2 className="inline h-3 w-3 me-1" /> اعتماد
                    </button>
                    <button onClick={() => decide(item.id, 'REJECTED')} className="rounded border border-danger-border bg-danger-soft px-2.5 py-1 text-[10px] font-bold text-danger hover:bg-danger hover:text-white">
                      <XCircle className="inline h-3 w-3 me-1" /> رفض
                    </button>
                  </>
                ) : (
                  <span className={`text-[10px] font-bold ${item.status === 'APPROVED' ? 'text-success' : 'text-danger'}`}>
                    {item.status === 'APPROVED' ? '✓ معتمد' : '✗ مرفوض'}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Team Shifts, Workforce Need & Performance Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-4 space-y-2">
          <h4 className="text-xs font-black">الورديات الحالية</h4>
          <p className="text-xs text-ink-secondary">الصباحية: 12 موظف • المسائية: 6 موظفين</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 space-y-2">
          <h4 className="text-xs font-black">احتياج العمالة</h4>
          <p className="text-xs text-ink-secondary">مطلوب 2 مشغل ماكينة للوردية المسائية.</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 space-y-2">
          <h4 className="text-xs font-black">تقارير أداء وتقييم الفريق</h4>
          <p className="text-xs text-ink-secondary">متوسط تقييم الفريق: 4.3 / 5 • نسبة الالتزام: 94%</p>
        </div>
      </div>
    </div>
  );
};
