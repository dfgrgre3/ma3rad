import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  ArrowLeft,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CalendarClock,
  Cpu,
  Database,
  FileText,
  Globe,
  KeyRound,
  Layers3,
  LayoutGrid,
  LifeBuoy,
  Package,
  Palette,
  ReceiptText,
  RefreshCw,
  Rocket,
  ScrollText,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Webhook,
} from 'lucide-react';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PlatformStaffAuthService } from '../../../services/domains/platform/PlatformStaffAuthService';
import {
  PLATFORM_ROUTE_PERMISSION_MAP,
  PlatformAuthorizationService,
} from '../../../services/domains/platform/PlatformAuthorizationService';

interface ControlLink {
  to: string;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface ControlGroup {
  label: string;
  tone: string;
  items: ControlLink[];
}

const GROUPS: ControlGroup[] = [
  {
    label: 'المستخدمون والوصول',
    tone: 'text-primary',
    items: [
      { to: '/platform/users-control', label: 'تحكم المستخدمين', sub: 'حسابات الشركات والفريق', icon: Users },
      { to: '/platform/user-platform-permissions', label: 'صفحات وصلاحيات المستخدمين', sub: 'ما يراه المستخدم', icon: ShieldCheck },
      { to: '/platform/roles', label: 'الأدوار والصلاحيات', sub: 'مصفوفة RBAC', icon: KeyRound },
      { to: '/platform/staff', label: 'فريق المنصة', sub: 'حسابات الإدارة', icon: Users },
      { to: '/platform/security-center', label: 'مركز الأمان', sub: 'الجلسات والدخول', icon: ShieldCheck },
      { to: '/platform/devices', label: 'الأجهزة', sub: 'الأجهزة المرتبطة', icon: Cpu },
    ],
  },
  {
    label: 'العملاء والاشتراكات',
    tone: 'text-success',
    items: [
      { to: '/platform/tenants', label: 'العملاء', sub: 'إضافة وتعليق وتحكم', icon: Building2 },
      { to: '/platform/subscriptions', label: 'الاشتراكات', sub: 'التجديد والتعليق', icon: CalendarClock },
      { to: '/platform/licenses', label: 'التراخيص', sub: 'إصدار وتجديد وإبطال', icon: KeyRound },
      { to: '/platform/billing', label: 'المبيعات والفواتير', sub: 'التحصيل والمدفوعات', icon: ReceiptText },
      { to: '/platform/plans', label: 'خطط الاشتراك', sub: 'الأسعار والحدود', icon: Layers3 },
      { to: '/platform/plan-catalog', label: 'منشئ الخطط والصفحات', sub: 'ربط الخطة بالمزايا', icon: Boxes },
    ],
  },
  {
    label: 'المنتج والتحديثات',
    tone: 'text-warning',
    items: [
      { to: '/platform/product', label: 'المنتج والصفحات والمزايا', sub: 'الوحدات والمميزات', icon: Boxes },
      { to: '/platform/releases', label: 'حزم الإصدارات', sub: 'نشر التحديثات', icon: Package },
      { to: '/platform/full-control', label: 'التحكم في الصفحات والتحديثات', sub: 'نصوص وأزرار وتحديثات', icon: SlidersHorizontal },
      { to: '/platform/app-configuration', label: 'محرك التكوين الديناميكي', sub: 'إعدادات التطبيق', icon: SlidersHorizontal },
      { to: '/platform/customization', label: 'تخصيص الواجهة', sub: 'الهوية البصرية', icon: Palette },
      { to: '/platform/branding', label: 'الهوية والمظهر', sub: 'الشعار والألوان', icon: Palette },
    ],
  },
  {
    label: 'التشغيل والبنية التحتية',
    tone: 'text-ink-secondary',
    items: [
      { to: '/platform/sync', label: 'مراقبة المزامنة', sub: 'الأجهزة والاتصال', icon: RefreshCw },
      { to: '/platform/backups', label: 'النسخ الاحتياطي', sub: 'استعادة البيانات', icon: Database },
      { to: '/platform/system-health', label: 'صحة النظام', sub: 'تشخيص فوري', icon: Settings },
      { to: '/platform/platform-health', label: 'صحة المنصة', sub: 'جميع العملاء', icon: Activity },
      { to: '/platform/operations', label: 'التشغيل والموافقات', sub: 'المهام والموافقات', icon: LayoutGrid },
      { to: '/platform/integrations', label: 'التكاملات و Webhooks', sub: 'الربط الخارجي', icon: Webhook },
      { to: '/platform/notifications', label: 'مركز الإشعارات', sub: 'البث والتسليم', icon: Bell },
      { to: '/platform/policies', label: 'سياسات المنصة', sub: 'الامتثال والاحتفاظ', icon: FileText },
    ],
  },
  {
    label: 'المراقبة والدعم والطوارئ',
    tone: 'text-danger',
    items: [
      { to: '/platform/emergency', label: 'مركز الطوارئ', sub: 'وضع الصيانة والحماية', icon: AlertOctagon },
      { to: '/platform/support', label: 'الدعم الفني', sub: 'تذاكر ووصول عن بعد', icon: LifeBuoy },
      { to: '/platform/customer-portal', label: 'بوابة العملاء', sub: 'تجربة العميل', icon: Globe },
      { to: '/platform/admin-control', label: 'مركز التحكم الإداري', sub: 'إشراف شامل', icon: SlidersHorizontal },
      { to: '/platform/super-admin', label: 'لوحة المالك الشاملة', sub: 'كل المؤشرات', icon: Rocket },
      { to: '/platform/analytics', label: 'التقارير والتحليلات', sub: 'أرقام المنصة', icon: BarChart3 },
      { to: '/platform/audit', label: 'سجل العمليات', sub: 'كل الأحداث', icon: ScrollText },
      { to: '/platform/settings', label: 'إعدادات المنصة', sub: 'الضبط العام', icon: Settings },
    ],
  },
];

/**
 * A permission-aware map of every control surface on the platform, so the
 * owner can reach any screen that changes the user platform from one place.
 */
export const PlatformControlCenterGrid: React.FC = () => {
  const role = AuthService.getCurrentUser()?.role ?? 'SUPER_ADMIN';
  const override = PlatformStaffAuthService.getCurrentPermissionsOverride();

  const visibleGroups = GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!PLATFORM_ROUTE_PERMISSION_MAP[item.to]) return true;
        return PlatformAuthorizationService.canAccessRouteGranular(role, item.to, override);
      }),
    }))
    .filter((group) => group.items.length > 0);

  if (visibleGroups.length === 0) return null;

  return (
    <section className="rounded-xl border border-line bg-surface p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-black text-ink">مركز التحكم الشامل</h3>
          <p className="text-[10.5px] text-muted">
            كل شاشات التحكم في العملاء والمستخدمين والمنتج والتشغيل — من مكان واحد وبصلاحياتك الحالية.
          </p>
        </div>
        <span className="rounded-full border border-line bg-surface-sunken px-2.5 py-1 text-[10px] font-bold text-ink-secondary">
          {visibleGroups.reduce((sum, group) => sum + group.items.length, 0)} شاشة متاحة
        </span>
      </div>

      <div className="space-y-3">
        {visibleGroups.map((group) => (
          <div key={group.label}>
            <p className={`mb-1.5 px-0.5 text-[10.5px] font-black uppercase tracking-wider ${group.tone}`}>{group.label}</p>
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className="group flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 transition hover:border-accent hover:bg-accent-soft/40"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-sunken text-ink-secondary transition group-hover:bg-accent group-hover:text-white">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] font-bold text-ink">{item.label}</span>
                      <span className="block truncate text-[10px] text-muted">{item.sub}</span>
                    </span>
                    <ArrowLeft className="h-3 w-3 shrink-0 text-muted transition group-hover:text-primary" />
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

export default PlatformControlCenterGrid;
