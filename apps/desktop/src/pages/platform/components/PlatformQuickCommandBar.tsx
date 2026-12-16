import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  KeyRound,
  Bell,
  AlertOctagon,
  RefreshCw,
  ScrollText,
  SlidersHorizontal,
  ShieldCheck,
  Users,
  Database,
  LifeBuoy,
  Layers3,
} from 'lucide-react';

interface QuickAction {
  label: string;
  sub: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}

const ACTIONS: QuickAction[] = [
  {
    label: 'إدارة العملاء',
    sub: 'إضافة / تعليق / تحكم',
    to: '/platform/tenants',
    icon: Building2,
    tone: 'bg-primary/10 text-primary border-primary/20 hover:bg-primary/15',
  },
  {
    label: 'إصدار ترخيص',
    sub: 'توليد وتجديد الأكواد',
    to: '/platform/licenses',
    icon: KeyRound,
    tone: 'bg-success/10 text-success border-success/20 hover:bg-success/15',
  },
  {
    label: 'بث إشعار عام',
    sub: 'تنبيه فوري للمشتركين',
    to: '/platform/notifications',
    icon: Bell,
    tone: 'bg-warning/10 text-warning border-warning/20 hover:bg-warning/15',
  },
  {
    label: 'مركز الطوارئ',
    sub: 'وضع الصيانة والحماية',
    to: '/platform/emergency',
    icon: AlertOctagon,
    tone: 'bg-danger/10 text-danger border-danger/20 hover:bg-danger/15',
  },
  {
    label: 'الميزات والتكوين',
    sub: 'التحكم الديناميكي',
    to: '/platform/app-configuration',
    icon: SlidersHorizontal,
    tone: 'bg-accent-soft text-primary border-line hover:border-line-strong',
  },
  {
    label: 'مراقبة المزامنة',
    sub: 'الأجهزة والاتصال',
    to: '/platform/sync',
    icon: RefreshCw,
    tone: 'bg-surface-sunken text-ink border-line hover:border-line-strong',
  },
  {
    label: 'مركز الأمان',
    sub: 'الجلسات والصلاحيات',
    to: '/platform/security-center',
    icon: ShieldCheck,
    tone: 'bg-surface-sunken text-ink border-line hover:border-line-strong',
  },
  {
    label: 'سجل العمليات',
    sub: 'مراقبة الأحداث الحية',
    to: '/platform/audit',
    icon: ScrollText,
    tone: 'bg-surface-sunken text-ink border-line hover:border-line-strong',
  },
  {
    label: 'تحكم المستخدمين',
    sub: 'حسابات منصة العملاء',
    to: '/platform/users-control',
    icon: Users,
    tone: 'bg-accent-soft text-primary border-line hover:border-line-strong',
  },
  {
    label: 'صفحات وصلاحيات المستخدمين',
    sub: 'ما يراه المستخدم',
    to: '/platform/user-platform-permissions',
    icon: ShieldCheck,
    tone: 'bg-accent-soft text-primary border-line hover:border-line-strong',
  },
  {
    label: 'التحكم في الصفحات',
    sub: 'نصوص وأزرار وتحديثات',
    to: '/platform/full-control',
    icon: SlidersHorizontal,
    tone: 'bg-accent-soft text-primary border-line hover:border-line-strong',
  },
  {
    label: 'الخطط والباقات',
    sub: 'الأسعار والحدود',
    to: '/platform/plans',
    icon: Layers3,
    tone: 'bg-surface-sunken text-ink border-line hover:border-line-strong',
  },
  {
    label: 'النسخ الاحتياطي',
    sub: 'استعادة البيانات',
    to: '/platform/backups',
    icon: Database,
    tone: 'bg-surface-sunken text-ink border-line hover:border-line-strong',
  },
  {
    label: 'الدعم الفني',
    sub: 'تذاكر ووصول عن بعد',
    to: '/platform/support',
    icon: LifeBuoy,
    tone: 'bg-surface-sunken text-ink border-line hover:border-line-strong',
  },
];

export const PlatformQuickCommandBar: React.FC = () => {
  const navigate = useNavigate();

  return (
    <section className="rounded-xl border border-line bg-surface p-3.5 shadow-sm">
      <div className="mb-2.5 flex items-center justify-between">
        <h2 className="text-xs font-black uppercase tracking-wider text-muted">
          شريط القيادة السريعة للمالك
        </h2>
        <span className="text-[11px] font-medium text-muted">
          اضغط <kbd className="rounded border border-line bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px]">Ctrl+K</kbd> للبحث الشامل
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {ACTIONS.map((act) => {
          const Icon = act.icon;
          return (
            <button
              key={act.to}
              type="button"
              onClick={() => navigate(act.to)}
              className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-right transition ${act.tone}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="text-xs font-bold leading-tight">{act.label}</span>
              <span className="text-[10px] opacity-75 leading-tight">{act.sub}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
