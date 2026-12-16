import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  CheckCheck,
  X,
  Forward,
  ExternalLink,
  History,
  Filter,
  RefreshCw,
  AlertTriangle,
  Calendar,
  UserPlus,
  FileWarning,
  Clock,
  UserX,
  DollarSign,
  GraduationCap,
  ShieldAlert,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { NotificationService, type Notification } from '../../../services/domains/notifications/NotificationService';
import { createRoutedNotificationService } from '../../../services/domains/notifications/notificationLanOps';
import { HrAlertsService } from '../../../services/domains/hr/HrAlertsService';

export type HrEventType =
  | 'LEAVE_REQUEST'
  | 'RECRUITMENT_REQUEST'
  | 'CONTRACT_EXPIRY'
  | 'EMPLOYEE_LATE'
  | 'WORKER_ABSENCE'
  | 'OVERTIME_REQUIRED'
  | 'PAYROLL_READY'
  | 'MISSING_DOCUMENT'
  | 'MANDATORY_TRAINING_EXPIRED'
  | 'WORK_INJURY';

interface HrEventMeta {
  type: HrEventType;
  label: string;
  recipient: string;
  route: string;
  badgeClass: string;
  icon: React.FC<{ className?: string }>;
}

const HR_EVENT_CATALOG: Record<HrEventType, HrEventMeta> = {
  LEAVE_REQUEST: {
    type: 'LEAVE_REQUEST',
    label: 'طلب إجازة جديد',
    recipient: 'المدير المباشر',
    route: '/hr/leave',
    badgeClass: 'bg-primary/10 text-primary border-primary/20',
    icon: Calendar,
  },
  RECRUITMENT_REQUEST: {
    type: 'RECRUITMENT_REQUEST',
    label: 'طلب تعيين',
    recipient: 'HR ومدير المصنع',
    route: '/hr/recruitment',
    badgeClass: 'bg-accent-soft text-primary border-accent-border',
    icon: UserPlus,
  },
  CONTRACT_EXPIRY: {
    type: 'CONTRACT_EXPIRY',
    label: 'انتهاء عقد',
    recipient: 'HR ومدير الإدارة',
    route: '/hr/employee-contracts',
    badgeClass: 'bg-warning-soft text-warning border-warning-border',
    icon: FileWarning,
  },
  EMPLOYEE_LATE: {
    type: 'EMPLOYEE_LATE',
    label: 'تأخير موظف',
    recipient: 'المشرف وHR حسب السياسة',
    route: '/hr/attendance-devices',
    badgeClass: 'bg-warning-soft text-warning border-warning-border',
    icon: Clock,
  },
  WORKER_ABSENCE: {
    type: 'WORKER_ABSENCE',
    label: 'غياب عامل',
    recipient: 'مشرف الوردية',
    route: '/hr/shifts',
    badgeClass: 'bg-danger-soft text-danger border-danger-border',
    icon: UserX,
  },
  OVERTIME_REQUIRED: {
    type: 'OVERTIME_REQUIRED',
    label: 'عمل إضافي مطلوب',
    recipient: 'مدير القسم',
    route: '/hr/overtime',
    badgeClass: 'bg-primary/10 text-primary border-primary/20',
    icon: Clock,
  },
  PAYROLL_READY: {
    type: 'PAYROLL_READY',
    label: 'مسير جاهز للاعتماد',
    recipient: 'مسؤول الرواتب',
    route: '/hr/payslips',
    badgeClass: 'bg-success-soft text-success border-success-border',
    icon: DollarSign,
  },
  MISSING_DOCUMENT: {
    type: 'MISSING_DOCUMENT',
    label: 'مستند ناقص',
    recipient: 'HR والموظف',
    route: '/hr/employee-documents',
    badgeClass: 'bg-warning-soft text-warning border-warning-border',
    icon: FileWarning,
  },
  MANDATORY_TRAINING_EXPIRED: {
    type: 'MANDATORY_TRAINING_EXPIRED',
    label: 'تدريب إلزامي منتهٍ',
    recipient: 'مسؤول التدريب',
    route: '/hr/training',
    badgeClass: 'bg-danger-soft text-danger border-danger-border',
    icon: GraduationCap,
  },
  WORK_INJURY: {
    type: 'WORK_INJURY',
    label: 'إصابة عمل',
    recipient: 'HSE والمسؤولون المختصون',
    route: '/hr/hse',
    badgeClass: 'bg-danger-soft text-danger border-danger-border',
    icon: ShieldAlert,
  },
};

interface HrNotificationItem {
  id: string;
  eventType: HrEventType;
  title: string;
  message: string;
  recipientRole: string;
  referenceType: string;
  referenceId: string;
  createdAt: string;
  isRead: boolean;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'FORWARDED';
  forwardedTo?: string;
  history: Array<{ action: string; by: string; at: string; notes?: string }>;
}

function mapNotificationToHrEvent(n: Notification): HrEventType {
  const t = String(n.type || '').toUpperCase();
  if (t.includes('CONTRACT')) return 'CONTRACT_EXPIRY';
  if (t.includes('DOCUMENT')) return 'MISSING_DOCUMENT';
  if (t.includes('LEAVE')) return 'LEAVE_REQUEST';
  if (t.includes('PAYROLL')) return 'PAYROLL_READY';
  if (t.includes('OVERTIME')) return 'OVERTIME_REQUIRED';
  if (t.includes('TRAINING')) return 'MANDATORY_TRAINING_EXPIRED';
  if (t.includes('INJURY') || t.includes('HSE')) return 'WORK_INJURY';
  if (t.includes('ABSENCE')) return 'WORKER_ABSENCE';
  if (t.includes('LATE')) return 'EMPLOYEE_LATE';
  if (t.includes('RECRUIT')) return 'RECRUITMENT_REQUEST';
  return 'CONTRACT_EXPIRY';
}

const STORAGE_KEY = 'hr_notifications_center_actions_v1';

export const HrNotificationsPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const notificationService = useMemo(() => new NotificationService(), []);
  const routedNotifications = useMemo(() => createRoutedNotificationService(), []);
  const alertsService = useMemo(() => new HrAlertsService(), []);
  const currentUser = AuthService.getCurrentUser();

  const [items, setItems] = useState<HrNotificationItem[]>([]);
  const [typeFilter, setTypeFilter] = useState<'ALL' | HrEventType>('ALL');
  const [readFilter, setReadFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [checking, setChecking] = useState(false);

  const [forwardTarget, setForwardTarget] = useState<HrNotificationItem | null>(null);
  const [forwardToUser, setForwardToUser] = useState('');
  const [forwardNotes, setForwardNotes] = useState('');
  const [historyTarget, setHistoryTarget] = useState<HrNotificationItem | null>(null);

  const loadNotifications = useCallback(() => {
    try {
      const userId = AuthService.requireAuth().id;
      const raw = notificationService.getNotifications(userId, false);
      const hrNotifs = raw.filter((n) => String(n.type).startsWith('HR_'));

      let savedActions: Record<string, Partial<HrNotificationItem>> = {};
      try {
        savedActions = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      } catch {
        savedActions = {};
      }

      const mapped: HrNotificationItem[] = hrNotifs.map((n) => {
        const eventType = mapNotificationToHrEvent(n);
        const meta = HR_EVENT_CATALOG[eventType];
        const extra = savedActions[n.id] || {};
        return {
          id: n.id,
          eventType,
          title: n.title,
          message: n.message,
          recipientRole: meta.recipient,
          referenceType: n.referenceType || eventType,
          referenceId: n.referenceId || n.id,
          createdAt: n.createdAt,
          isRead: Boolean(n.isRead),
          status: extra.status || 'PENDING',
          forwardedTo: extra.forwardedTo,
          history: extra.history || [
            {
              action: 'إنشاء الإشعار وربطه بالسجل الفعلي',
              by: 'النظام',
              at: n.createdAt,
            },
          ],
        };
      });

      setItems(mapped);
    } catch (error) {
      toast.error('تعذر تحميل إشعارات الموارد البشرية', error instanceof Error ? error.message : String(error));
    }
  }, [notificationService, toast]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const persistAction = (id: string, patch: Partial<HrNotificationItem>) => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      saved[id] = { ...(saved[id] || {}), ...patch };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // ignore storage errors
    }
  };

  const handleRunHrAlerts = () => {
    setChecking(true);
    try {
      (alertsService as unknown as { runChecks?: () => void; checkAllAlerts?: () => void }).runChecks?.();
      loadNotifications();
      toast.success('تم تحديث تنبيهات الموارد البشرية');
    } catch (error) {
      toast.error('تعذر فحص التنبيهات', error instanceof Error ? error.message : String(error));
    } finally {
      setChecking(false);
    }
  };

  const handleMarkAsRead = async (item: HrNotificationItem) => {
    await routedNotifications.markAsRead(item.id);
    loadNotifications();
  };

  const handleMarkAllAsRead = async () => {
    await routedNotifications.markAllAsRead();
    loadNotifications();
    toast.success('تم تعليم جميع الإشعارات كمقروءة');
  };

  const handleDecision = async (item: HrNotificationItem, decision: 'APPROVED' | 'REJECTED') => {
    const label = decision === 'APPROVED' ? 'اعتماد' : 'رفض';
    const nextHistory = [
      ...item.history,
      {
        action: label,
        by: currentUser?.fullName || currentUser?.username || 'المستخدم',
        at: new Date().toISOString(),
      },
    ];
    persistAction(item.id, { status: decision, history: nextHistory });
    await routedNotifications.markAsRead(item.id);
    loadNotifications();
    toast.success(`تم ${label} الإشعار بنجاح`);
  };

  const handleForwardSubmit = async () => {
    if (!forwardTarget || !forwardToUser.trim()) {
      toast.error('يرجى تحديد المسؤول المحول إليه');
      return;
    }
    const nextHistory = [
      ...forwardTarget.history,
      {
        action: `تحويل للمسؤول: ${forwardToUser.trim()}`,
        by: currentUser?.fullName || currentUser?.username || 'المستخدم',
        at: new Date().toISOString(),
        notes: forwardNotes.trim() || undefined,
      },
    ];
    persistAction(forwardTarget.id, {
      status: 'FORWARDED',
      forwardedTo: forwardToUser.trim(),
      history: nextHistory,
    });
    await routedNotifications.markAsRead(forwardTarget.id);
    setForwardTarget(null);
    setForwardToUser('');
    setForwardNotes('');
    loadNotifications();
    toast.success('تم تحويل الإشعار للمسؤول بنجاح');
  };

  const handleOpenRequest = async (item: HrNotificationItem) => {
    const meta = HR_EVENT_CATALOG[item.eventType];
    if (!item.isRead) await routedNotifications.markAsRead(item.id);
    navigate(meta.route);
  };

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (readFilter === 'UNREAD' && item.isRead) return false;
      if (typeFilter !== 'ALL' && item.eventType !== typeFilter) return false;
      return true;
    });
  }, [items, readFilter, typeFilter]);

  const unreadCount = useMemo(() => items.filter((i) => !i.isRead).length, [items]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="مركز إشعارات الموارد البشرية"
        description="مركز تنبيهات موحد مرتبط بالسجلات الفعلية لاتخاذ قرارات الاعتماد والرفض والتحويل مباشرة"
        icon={<Bell className="w-5 h-5 text-primary" />}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleRunHrAlerts}
              disabled={checking}
              className="px-3 py-2 rounded-xl bg-surface border border-line text-xs font-semibold text-ink hover:bg-surface-muted flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              فحص التنبيهات الآن
            </button>
            <button
              onClick={handleMarkAllAsRead}
              className="px-3 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:opacity-90 flex items-center gap-1.5"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              تعليم الكل كمقروء
            </button>
          </div>
        }
      />

      {/* شريط التصفية */}
      <div className="bg-surface border border-line rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => {
              setReadFilter('ALL');
              setTypeFilter('ALL');
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
              readFilter === 'ALL' && typeFilter === 'ALL'
                ? 'bg-primary text-white border-primary'
                : 'bg-surface-muted text-ink border-line'
            }`}
          >
            عرض الكل ({items.length})
          </button>
          <button
            onClick={() => setReadFilter('UNREAD')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
              readFilter === 'UNREAD'
                ? 'bg-warning-soft text-warning border-warning-border'
                : 'bg-surface-muted text-ink border-line'
            }`}
          >
            غير مقروء ({unreadCount})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-muted" />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | HrEventType)}
            className="px-3 py-1.5 rounded-xl bg-surface-muted border border-line text-xs text-ink"
          >
            <option value="ALL">تصفية حسب النوع: الكل</option>
            {Object.values(HR_EVENT_CATALOG).map((ev) => (
              <option key={ev.type} value={ev.type}>
                {ev.label} ({ev.recipient})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* قائمة الإشعارات */}
      <div className="space-y-3">
        {visibleItems.length === 0 ? (
          <div className="bg-surface border border-line rounded-2xl p-10 text-center text-muted text-sm">
            <AlertTriangle className="w-8 h-8 mx-auto mb-2 opacity-50" />
            لا توجد إشعارات موارد بشرية مطابقة للتصفية الحالية.
          </div>
        ) : (
          visibleItems.map((item) => {
            const meta = HR_EVENT_CATALOG[item.eventType];
            const Icon = meta.icon;
            return (
              <div
                key={item.id}
                className={`bg-surface border rounded-2xl p-4 transition ${
                  item.isRead ? 'border-line' : 'border-primary/40 bg-primary/5'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-lg border font-semibold ${meta.badgeClass}`}>
                        <Icon className="w-3.5 h-3.5" />
                        {meta.label}
                      </span>
                      <span className="text-[11px] text-muted bg-surface-muted px-2 py-0.5 rounded-lg border border-line">
                        المستلم: {item.recipientRole}
                      </span>
                      <span className="text-[11px] font-mono text-muted">
                        السجل: {item.referenceType} #{item.referenceId.slice(0, 8)}
                      </span>
                      {item.status !== 'PENDING' && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-surface-sunken text-ink border border-line">
                          {item.status === 'APPROVED' && 'معتمد'}
                          {item.status === 'REJECTED' && 'مرفوض'}
                          {item.status === 'FORWARDED' && `محوّل إلى: ${item.forwardedTo}`}
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-ink">{item.title}</h3>
                    <p className="text-xs text-muted">{item.message}</p>
                    <p className="text-[11px] text-muted font-mono">{item.createdAt?.replace('T', ' ').slice(0, 16)}</p>
                  </div>

                  {/* الأزرار المطلوبة */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <button
                      onClick={() => handleOpenRequest(item)}
                      className="px-2.5 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 flex items-center gap-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      فتح الطلب
                    </button>
                    <button
                      onClick={() => handleDecision(item, 'APPROVED')}
                      className="px-2.5 py-1.5 rounded-xl bg-success-soft text-success border border-success-border text-xs font-semibold hover:opacity-90 flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      اعتماد
                    </button>
                    <button
                      onClick={() => handleDecision(item, 'REJECTED')}
                      className="px-2.5 py-1.5 rounded-xl bg-danger-soft text-danger border border-danger-border text-xs font-semibold hover:opacity-90 flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      رفض
                    </button>
                    <button
                      onClick={() => setForwardTarget(item)}
                      className="px-2.5 py-1.5 rounded-xl bg-surface-muted text-ink border border-line text-xs font-semibold hover:bg-surface-sunken flex items-center gap-1"
                    >
                      <Forward className="w-3.5 h-3.5" />
                      تحويل للمسؤول
                    </button>
                    {!item.isRead && (
                      <button
                        onClick={() => handleMarkAsRead(item)}
                        className="px-2.5 py-1.5 rounded-xl bg-surface-muted text-ink border border-line text-xs font-semibold hover:bg-surface-sunken flex items-center gap-1"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        تعليم كمقروء
                      </button>
                    )}
                    <button
                      onClick={() => setHistoryTarget(item)}
                      className="px-2.5 py-1.5 rounded-xl bg-surface-muted text-ink border border-line text-xs font-semibold hover:bg-surface-sunken flex items-center gap-1"
                    >
                      <History className="w-3.5 h-3.5" />
                      فتح سجل الإشعار
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* نافذة تحويل للمسؤول */}
      {forwardTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl p-5 w-full max-w-md space-y-4">
            <h3 className="text-sm font-bold text-ink">تحويل الإشعار للمسؤول</h3>
            <p className="text-xs text-muted">{forwardTarget.title}</p>
            <input
              type="text"
              placeholder="اسم المسؤول أو الدور الوظيفي..."
              value={forwardToUser}
              onChange={(e) => setForwardToUser(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink"
            />
            <textarea
              placeholder="ملاحظات التحويل (اختياري)..."
              value={forwardNotes}
              onChange={(e) => setForwardNotes(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setForwardTarget(null)}
                className="px-3 py-1.5 rounded-xl bg-surface-muted text-xs font-semibold text-ink"
              >
                إلغاء
              </button>
              <button
                onClick={handleForwardSubmit}
                className="px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-semibold"
              >
                تأكيد التحويل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة سجل الإشعار */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl p-5 w-full max-w-lg space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink">سجل الإشعار</h3>
              <button onClick={() => setHistoryTarget(null)} className="text-xs text-muted hover:text-ink">
                إغلاق
              </button>
            </div>
            <div className="text-xs space-y-1 bg-surface-muted p-3 rounded-xl border border-line">
              <p><strong>العنوان:</strong> {historyTarget.title}</p>
              <p><strong>السجل المرتبط:</strong> {historyTarget.referenceType} ({historyTarget.referenceId})</p>
              <p><strong>المستلم الافتراضي:</strong> {historyTarget.recipientRole}</p>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {historyTarget.history.map((h, idx) => (
                <div key={idx} className="text-xs p-2.5 rounded-xl border border-line bg-surface">
                  <div className="flex justify-between font-semibold text-ink">
                    <span>{h.action}</span>
                    <span className="font-mono text-muted">{h.at.replace('T', ' ').slice(0, 16)}</span>
                  </div>
                  <p className="text-muted mt-0.5">بواسطة: {h.by}{h.notes ? ` · ${h.notes}` : ''}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HrNotificationsPage;
