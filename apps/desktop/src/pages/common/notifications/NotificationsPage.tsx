import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { UpdateNotificationPreferencesDTO } from '../../../types';
import {
  Bell, BellOff, Check, CheckCheck, Trash2,
  AlertTriangle, Package, DollarSign, Clock, Settings, UserRoundX, ExternalLink, RefreshCw, Loader2, UserRound,
  ClipboardCheck, ShieldCheck, Wrench, Factory, CreditCard, CalendarClock, BellRing
} from 'lucide-react';
import { NotificationService, Notification, NotificationType } from '../../../services/domains/notifications/NotificationService';
import { createRoutedNotificationService } from '../../../services/domains/notifications/notificationLanOps';
import { HrAlertsService } from '../../../services/domains/hr/HrAlertsService';
import { OpsAlertsService } from '../../../services/domains/notifications/OpsAlertsService';
import { PayrollNotificationSettingsService, PayrollNotificationSettings } from '../../../services/domains/hr/PayrollNotificationSettingsService';
import { NotificationPreferencesService } from '../../../services/domains/notifications/NotificationPreferencesService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { DataTable } from '../../../components/ui/DataTable';

import { useToast } from '../../../components/ui/Toast';
export const NotificationsPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState<'all' | 'unread' | 'hr' | 'inventory' | 'ops'>('all');
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignableUsers, setAssignableUsers] = useState<{ id: string; name: string; role: string }[]>([]);
  const [hrChecking, setHrChecking] = useState(false);
  const [opsChecking, setOpsChecking] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [preferences, setPreferences] = useState<UpdateNotificationPreferencesDTO>({});
  const [preferencesSaved, setPreferencesSaved] = useState(false);
  const [payrollSettingsOpen, setPayrollSettingsOpen] = useState(false);
  const [payrollSettings, setPayrollSettings] = useState<PayrollNotificationSettings[]>([]);
  const [payrollLoading, setPayrollLoading] = useState(false);
  const [payrollSaving, setPayrollSaving] = useState<string | null>(null);

  const notificationService = useMemo(() => new NotificationService(), []);
  const routedNotifications = useMemo(() => createRoutedNotificationService(), []);
  const can = usePermission();
  const canManageNotifications = can('notifications.manage');
  const canCheckStock = can('inventory.view');
  const canViewCustomers = can('customers.view');
  const canViewHrAlerts = can('hr.contracts.view') || can('hr.documents.view') || can('hr.leave.view') || can('employees.payroll.view') || can('employees.view');
  const canViewPayrollSettings = can('employees.payroll.view') || can('employees.payroll.manage') || can('employees.payroll.approve') || can('employees.view');
  const canManagePayroll = can('employees.payroll.manage');
  const preferencesService = useMemo(() => new NotificationPreferencesService(), []);
  const preferenceOptions: Array<{ key: keyof UpdateNotificationPreferencesDTO; label: string }> = [
    { key: 'lowStockAlerts', label: 'تنبيهات المخزون المنخفض والنافد' },
    { key: 'paymentDueAlerts', label: 'تنبيهات الدفعات المستحقة' },
    { key: 'systemAlerts', label: 'التنبيهات العامة وأحداث النظام' },
    { key: 'emailEnabled', label: 'تفضيل قناة البريد الإلكتروني' },
    { key: 'pushEnabled', label: 'تفضيل إشعارات Push' },
  ];

  const loadData = useCallback(() => {
    try {
      const userId = AuthService.requireAuth().id;
      const notifs = notificationService.getNotifications(userId, filter === 'unread');
      const count = notificationService.getUnreadCount(userId);
      const visible = filter === 'hr'
        ? notifs.filter((n) => n.type.startsWith('HR_'))
        : filter === 'inventory'
          ? notifs.filter((n) => n.type === 'LOW_STOCK' || n.type === 'STOCK_ALERT')
          : filter === 'ops'
            ? notifs.filter((n) => n.type.startsWith('OPS_'))
            : notifs;
      setNotifications(visible);
      setUnreadCount(count);
    } catch (e) {
      console.error(e);
    }
  }, [filter, notificationService]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    try {
      setPreferences({ ...preferencesService.getDefaultPreferences(), ...preferencesService.getPreferences() });
    } catch (error) {
      console.error(error);
    }
  }, [preferencesService]);

  const savePreferences = () => {
    try {
      setPreferences(preferencesService.updatePreferences(preferences));
      setPreferencesSaved(true);
      window.setTimeout(() => setPreferencesSaved(false), 2500);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const handleMarkAsRead = async (id: string) => {
    await routedNotifications.markAsRead(id);
    loadData();
  };

  const handleMarkAllAsRead = async () => {
    await routedNotifications.markAllAsRead();
    loadData();
  };

  const handleDelete = async (id: string) => {
    await routedNotifications.deleteNotification(id);
    loadData();
  };

  const handleDeleteAll = async () => {
    if (confirm('هل أنت متأكد من حذف جميع الإشعارات؟')) {
      await routedNotifications.deleteAllNotifications();
      loadData();
    }
  };

  const handleCheckLowStock = () => {
    if (!canCheckStock) return;
    notificationService.checkLowStockAlerts();
    loadData();
  };

  const handleRunHrChecks = () => {
    if (!canViewHrAlerts || hrChecking) return;
    setHrChecking(true);
    try {
      const result = new HrAlertsService().runHrAlerts();
      loadData();
      if (result.created > 0) {
        toast.success(`تم إنشاء ${result.created} تنبيه جديد للموارد البشرية`, result.details.join('\n'));
      } else {
        toast.info('لا توجد تنبيهات جديدة للموارد البشرية في الوقت الحالي');
      }
    } catch (e) {
      toast.error('تعذر تشغيل فحص تنبيهات الموارد البشرية', e instanceof Error ? e.message : String(e));
    } finally {
      setHrChecking(false);
    }
  };

  const handleRunOpsChecks = () => {
    if (opsChecking) return;
    setOpsChecking(true);
    try {
      const result = new OpsAlertsService().runOpsAlerts();
      loadData();
      if (result.created > 0) {
        toast.success(`تم إنشاء ${result.created} تنبيه تشغيلي جديد`, result.details.join('\n'));
      } else {
        toast.info('لا توجد تنبيهات تشغيلية جديدة في الوقت الحالي');
      }
    } catch (e) {
      toast.error('تعذر تشغيل فحص التنبيهات التشغيلية', e instanceof Error ? e.message : String(e));
    } finally {
      setOpsChecking(false);
    }
  };

  const loadPayrollSettings = useCallback(() => {
    if (!canViewPayrollSettings) return;
    setPayrollLoading(true);
    try {
      setPayrollSettings(PayrollNotificationSettingsService.getAllSettings());
    } catch (e) {
      toast.error('تعذر تحميل إعدادات إشعارات الرواتب', e instanceof Error ? e.message : String(e));
    } finally {
      setPayrollLoading(false);
    }
  }, [canViewPayrollSettings, toast]);

  useEffect(() => {
    if (payrollSettingsOpen) loadPayrollSettings();
  }, [payrollSettingsOpen, loadPayrollSettings]);

  const savePayrollSetting = (branchId: string, updates: Partial<PayrollNotificationSettings>) => {
    if (!canManagePayroll || payrollSaving) return;
    setPayrollSaving(branchId);
    try {
      PayrollNotificationSettingsService.upsertSettings({ branchId, ...updates });
      setPayrollSettings((prev) => prev.map((s) => (s.branchId === branchId ? { ...s, ...updates } : s)));
      toast.success('تم حفظ إعدادات إشعارات الرواتب');
    } catch (e) {
      toast.error('تعذر حفظ إعدادات إشعارات الرواتب', e instanceof Error ? e.message : String(e));
      loadPayrollSettings();
    } finally {
      setPayrollSaving(null);
    }
  };

  const handleNavigateToCustomer = async (notif: Notification) => {
    if (!notif.isRead) await routedNotifications.markAsRead(notif.id);
    navigate(`/customers/${notif.referenceId}`);
  };

  const handleSnooze = async (id: string) => {
    await routedNotifications.snoozeNotification(id, 24);
    toast.success('تم تأجيل التذكير لمدة 24 ساعة');
    loadData();
  };

  const handleResolve = async (id: string) => {
    await routedNotifications.resolveNotification(id);
    toast.success('تم إغلاق التنبيه');
    loadData();
  };

  const openAssign = (id: string) => {
    if (assignableUsers.length === 0) {
      try {
        setAssignableUsers(notificationService.listAssignableUsers());
      } catch (e) {
        toast.error('تعذر تحميل المستخدمين', e instanceof Error ? e.message : String(e));
        return;
      }
    }
    setAssigningId(id);
    setAssignUserId('');
  };

  const handleAssign = async (notif: Notification) => {
    const user = assignableUsers.find((u) => u.id === assignUserId);
    if (!user) return;
    await routedNotifications.assignNotification(notif.id, user.id, user.name);
    toast.success(`تم إسناد التنبيه إلى ${user.name}`);
    setAssigningId(null);
    loadData();
  };

  const SOURCE_ROUTES: Record<string, (id?: string) => string | null> = {
    APPROVAL_REQUEST: () => '/approvals',
    APPROVAL: () => '/approvals',
    SALES_INVOICE: () => '/sales/cycle',
    CUSTOMER: (id) => (id ? `/customers/${id}` : '/customers'),
    PRODUCT: (id) => (id ? `/products/${id}` : '/products'),
    PRODUCTION_ORDER: () => '/manufacturing',
    CMMS_BREAKDOWN: () => '/operations/maintenance',
    CMMS_PM_PLAN: () => '/operations/maintenance',
    QMS_BATCH_HOLD: () => '/operations/quality',
    QMS_INSPECTION: () => '/operations/quality',
    INSTALLMENT: () => '/finance/installments',
    CHEQUE: () => '/finance/cheques',
    FINANCIAL_CALENDAR_EVENT: () => '/finance/calendar',
  };

  const sourceRoute = (notif: Notification): string | null => {
    const builder = notif.referenceType ? SOURCE_ROUTES[notif.referenceType] : undefined;
    return builder ? builder(notif.referenceId) : null;
  };

  const handleOpenSource = async (notif: Notification) => {
    const route = sourceRoute(notif);
    if (!route) return;
    if (!notif.isRead) await routedNotifications.markAsRead(notif.id);
    navigate(route);
  };

  const HR_TYPE_LABELS: Record<string, string> = {
    HR_CONTRACT_EXPIRY: 'انتهاء عقد',
    HR_PROBATION_END: 'انتهاء فترة اختبار',
    HR_DOCUMENT_EXPIRY: 'انتهاء مستند',
    HR_LEAVE_BALANCE: 'رصيد إجازات',
    HR_LOAN_DUE: 'قسط قرض',
    HR_PAYROLL_DUE: 'صرف رواتب قريب',
    HR_PAYROLL_OVERDUE: 'صرف رواتب متأخر',
  };

  const OPS_TYPE_LABELS: Record<string, string> = {
    OPS_PO_APPROVAL: 'اعتماد شراء',
    OPS_QC_HOLD: 'فحص جودة',
    OPS_MATERIAL_SHORTAGE: 'نقص خامات',
    OPS_MACHINE_DOWN: 'ماكينة متوقفة',
    OPS_QC_REQUIRED: 'فحص مطلوب',
    OPS_ORDER_LATE: 'إنتاج متأخر',
    OPS_INVOICE_DUE: 'فاتورة مستحقة',
    OPS_CREDIT_LIMIT: 'حد ائتماني',
    OPS_MAINTENANCE_DUE: 'صيانة مستحقة',
  };

  const getTypeIcon = (type: NotificationType) => {
    if (type.startsWith('HR_')) {
      return <UserRound className="w-4 h-4 text-warning" />;
    }
    if (type.startsWith('OPS_')) {
      switch (type) {
        case 'OPS_PO_APPROVAL': return <ClipboardCheck className="w-4 h-4 text-primary" />;
        case 'OPS_QC_HOLD':
        case 'OPS_QC_REQUIRED': return <ShieldCheck className="w-4 h-4 text-warning" />;
        case 'OPS_MATERIAL_SHORTAGE': return <Package className="w-4 h-4 text-danger" />;
        case 'OPS_MACHINE_DOWN': return <Wrench className="w-4 h-4 text-danger" />;
        case 'OPS_ORDER_LATE': return <Factory className="w-4 h-4 text-danger" />;
        case 'OPS_INVOICE_DUE': return <DollarSign className="w-4 h-4 text-primary" />;
        case 'OPS_CREDIT_LIMIT': return <CreditCard className="w-4 h-4 text-warning" />;
        case 'OPS_MAINTENANCE_DUE': return <CalendarClock className="w-4 h-4 text-primary" />;
        default: return <BellRing className="w-4 h-4 text-primary" />;
      }
    }
    switch (type) {
      case 'LOW_STOCK':
        return <AlertTriangle className="w-4 h-4 text-warning" />;
      case 'STOCK_ALERT':
        return <Package className="w-4 h-4 text-danger" />;
      case 'PAYMENT_DUE':
        return <DollarSign className="w-4 h-4 text-primary" />;
      case 'SHIFT_REMINDER':
        return <Clock className="w-4 h-4 text-primary" />;
      case 'INVOICE_CREATED':
        return <Check className="w-4 h-4 text-success" />;
      case 'EXPENSE_RECORDED':
        return <DollarSign className="w-4 h-4 text-danger" />;
      case 'INCOMPLETE_CUSTOMER':
        return <UserRoundX className="w-4 h-4 text-warning" />;
      default:
        return <Bell className="w-4 h-4 text-muted" />;
    }
  };

  const getTypeColor = (type: NotificationType) => {
    if (type === 'HR_CONTRACT_EXPIRY' || type === 'HR_PAYROLL_OVERDUE') {
      return 'border-danger bg-danger-soft/50';
    }
    if (type.startsWith('HR_')) {
      return 'border-warning bg-warning-soft/50';
    }
    if (type.startsWith('OPS_')) {
      if (type === 'OPS_MACHINE_DOWN' || type === 'OPS_ORDER_LATE' || type === 'OPS_MATERIAL_SHORTAGE' || type === 'OPS_QC_HOLD') {
        return 'border-danger bg-danger-soft/50';
      }
      return 'border-primary bg-accent-soft/50';
    }
    switch (type) {
      case 'LOW_STOCK':
        return 'border-warning bg-warning-soft/50';
      case 'STOCK_ALERT':
        return 'border-danger bg-danger-soft/50';
      case 'PAYMENT_DUE':
        return 'border-primary bg-accent-soft/50';
      case 'SHIFT_REMINDER':
        return 'border-primary bg-accent-soft/50';
      case 'INVOICE_CREATED':
        return 'border-success bg-success-soft/50';
      case 'EXPENSE_RECORDED':
        return 'border-danger bg-danger-soft/50';
      case 'INCOMPLETE_CUSTOMER':
        return 'border-warning bg-warning-soft/50';
      default:
        return 'border-line-strong bg-surface-sunken';
    }
  };

  return (
    <div className="erp-page">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-ink flex items-center gap-3">
            الإشعارات والتنبيهات
            {unreadCount > 0 && (
              <span className="px-2.5 py-0.5 bg-danger text-white text-xs font-black rounded-full">
                {unreadCount}
              </span>
            )}
          </h2>
          <p className="text-xs text-muted">تنبيهات المخزون المنخفض والمستحقات والأحداث المهمة</p>
        </div>
        <div className="flex gap-2">
          {canCheckStock && (
          <button
            onClick={handleCheckLowStock}
            className="px-4 py-2 bg-warning hover:bg-warning text-white font-bold rounded-xl flex items-center gap-2 text-sm transition"
          >
            <AlertTriangle className="w-4 h-4" />
            فحص المخزون
          </button>
          )}
          {canViewHrAlerts && (
          <button
            onClick={handleRunHrChecks}
            disabled={hrChecking}
            className="px-4 py-2 bg-warning hover:bg-warning text-white font-bold rounded-xl flex items-center gap-2 text-sm transition disabled:opacity-50"
          >
            {hrChecking ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            فحص تنبيهات الموارد البشرية
          </button>
          )}
          <button
            onClick={handleRunOpsChecks}
            disabled={opsChecking}
            className="px-4 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl flex items-center gap-2 text-sm transition disabled:opacity-50"
          >
            {opsChecking ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellRing className="w-4 h-4" />}
            فحص التنبيهات التشغيلية
          </button>
          {unreadCount > 0 && (
            <button
              onClick={handleMarkAllAsRead}
              className="px-4 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl flex items-center gap-2 text-sm transition"
            >
              <CheckCheck className="w-4 h-4" />
              قراءة الكل
            </button>
          )}
          <button
            type="button"
            onClick={() => setPreferencesOpen((open) => !open)}
            className="px-4 py-2 border border-line bg-surface hover:bg-surface-muted text-ink font-bold rounded-xl flex items-center gap-2 text-sm transition"
            aria-expanded={preferencesOpen}
          >
            <Settings className="w-4 h-4" /> تفضيلات الإشعارات
          </button>
          {canViewPayrollSettings && (
          <button
            type="button"
            onClick={() => setPayrollSettingsOpen((open) => !open)}
            className="px-4 py-2 border border-line bg-surface hover:bg-surface-muted text-ink font-bold rounded-xl flex items-center gap-2 text-sm transition"
            aria-expanded={payrollSettingsOpen}
          >
            <Clock className="w-4 h-4" /> إعدادات تنبيهات الرواتب
          </button>
          )}
        </div>
      </div>

      {preferencesOpen && (
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm" aria-label="تفضيلات الإشعارات الشخصية">
          <div className="mb-4">
            <h3 className="text-sm font-black text-ink">تفضيلات حسابك</h3>
            <p className="mt-1 text-xs leading-5 text-muted">تتحكم أنواع التنبيهات في ظهورها داخل التطبيق. خيارات البريد وPush محفوظة كتفضيلات، لكن قنوات الإرسال غير مفعلة حاليًا.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {preferenceOptions.map(({ key, label }) => (
              <label key={key} className="flex items-center gap-3 rounded-xl border border-line bg-surface-muted px-3 py-2.5 text-xs font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={Boolean(preferences[key])}
                  onChange={(event) => setPreferences((current) => ({ ...current, [key]: event.target.checked }))}
                  className="h-4 w-4 accent-primary"
                />
                {label}
              </label>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-end gap-3">
            {preferencesSaved && <span className="text-xs font-bold text-success">تم حفظ التفضيلات</span>}
            <button type="button" onClick={savePreferences} className="rounded-xl bg-primary px-4 py-2 text-xs font-black text-white hover:bg-primary">حفظ التفضيلات</button>
          </div>
        </section>
      )}

      {payrollSettingsOpen && canViewPayrollSettings && (
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm" aria-label="إعدادات تنبيهات الرواتب">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-black text-ink">إعدادات تنبيهات الرواتب لكل فرع</h3>
              <p className="mt-1 text-xs leading-5 text-muted">
                التحكم في إشعارات استحقاق وتأخر صرف الرواتب.
                {!canManagePayroll && ' عرض فقط — التعديل يتطلب صلاحية إدارة الرواتب.'}
              </p>
            </div>
            <button type="button" onClick={loadPayrollSettings} disabled={payrollLoading} className="px-3 py-2 rounded-lg border border-line bg-surface hover:bg-surface-muted text-ink font-medium text-xs transition disabled:opacity-50 flex items-center gap-1.5">
              {payrollLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} تحديث
            </button>
          </div>
          {payrollLoading ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="w-6 h-6 animate-spin text-success" />
            </div>
          ) : payrollSettings.length === 0 ? (
            <p className="text-xs text-muted text-center py-8">لا توجد فروع مُعدة — تأكد من وجود فروع نشطة وصلاحية عرض الرواتب.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-line">
              <DataTable
                ariaLabel="إعدادات تنبيهات الرواتب لكل فرع"
                rows={payrollSettings}
                rowKey={(s: PayrollNotificationSettings) => s.branchId}
                minWidth={900}
                tableClassName="text-sm"
                rowClassName={(s: PayrollNotificationSettings) => `hover:bg-surface-muted/70 ${!s.enabled ? 'bg-surface-muted' : ''}`}
                columns={[
                  { key: 'branch', header: 'الفرع', render: (s: PayrollNotificationSettings) => <span className="font-bold text-ink">{s.branchName}</span> },
                  {
                    key: 'enabled', header: 'الحالة',
                    render: (s: PayrollNotificationSettings) => (
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input type="checkbox" checked={s.enabled} onChange={() => savePayrollSetting(s.branchId, { enabled: !s.enabled })} disabled={!canManagePayroll || payrollSaving === s.branchId} className="h-4 w-4 rounded border-line-strong text-primary focus:ring-primary" />
                        <span className="text-xs font-medium">{s.enabled ? 'مُفعّلة' : 'مُعطّلة'}</span>
                      </label>
                    ),
                  },
                  {
                    key: 'notifyDue', header: 'تنبيه مستحق',
                    render: (s: PayrollNotificationSettings) => (
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input type="checkbox" checked={s.enabled && s.notifyDue} onChange={() => savePayrollSetting(s.branchId, { notifyDue: !s.notifyDue })} disabled={!canManagePayroll || !s.enabled || payrollSaving === s.branchId} className="h-4 w-4 rounded border-line-strong text-primary focus:ring-primary" />
                        <span className={`text-xs ${s.enabled && s.notifyDue ? 'text-success' : 'text-muted'}`}>{s.enabled && s.notifyDue ? 'مُفعّلة' : 'مُعطّلة'}</span>
                      </label>
                    ),
                  },
                  {
                    key: 'dueDays', header: 'أيام قبل الاستحقاق',
                    render: (s: PayrollNotificationSettings) => (
                      <input type="number" min="1" max="30" value={s.dueHorizonDays} onChange={(e) => { const days = Math.max(1, Math.min(30, Number(e.target.value) || 1)); savePayrollSetting(s.branchId, { dueHorizonDays: days }); }} disabled={!canManagePayroll || !s.enabled || !s.notifyDue || payrollSaving === s.branchId} className="w-20 rounded-lg border border-line bg-surface px-2 py-1.5 text-center font-mono text-xs disabled:cursor-not-allowed disabled:bg-surface-muted" />
                    ),
                  },
                  {
                    key: 'notifyOverdue', header: 'تنبيه متأخر',
                    render: (s: PayrollNotificationSettings) => (
                      <label className="inline-flex cursor-pointer items-center gap-2">
                        <input type="checkbox" checked={s.enabled && s.notifyOverdue} onChange={() => savePayrollSetting(s.branchId, { notifyOverdue: !s.notifyOverdue })} disabled={!canManagePayroll || !s.enabled || payrollSaving === s.branchId} className="h-4 w-4 rounded border-line-strong text-primary focus:ring-primary" />
                        <span className={`text-xs ${s.enabled && s.notifyOverdue ? 'text-danger' : 'text-muted'}`}>{s.enabled && s.notifyOverdue ? 'مُفعّلة' : 'مُعطّلة'}</span>
                      </label>
                    ),
                  },
                  {
                    key: 'overdueDays', header: 'أيام بعد الاستحقاق',
                    render: (s: PayrollNotificationSettings) => (
                      <input type="number" min="0" max="30" value={s.overdueHorizonDays} onChange={(e) => { const days = Math.max(0, Math.min(30, Number(e.target.value) || 0)); savePayrollSetting(s.branchId, { overdueHorizonDays: days }); }} disabled={!canManagePayroll || !s.enabled || !s.notifyOverdue || payrollSaving === s.branchId} className="w-20 rounded-lg border border-line bg-surface px-2 py-1.5 text-center font-mono text-xs disabled:cursor-not-allowed disabled:bg-surface-muted" />
                    ),
                  },
                  { key: 'by', header: 'آخر تعديل', render: (s: PayrollNotificationSettings) => <span className="font-mono text-[10px] text-muted">{s.updatedByName || '—'}</span> },
                ]}
              />
            </div>
          )}
        </section>
      )}

      {/* Filter Tabs */}
      <div className="flex gap-2 bg-surface-sunken p-1 rounded-xl w-fit">
        <button
          onClick={() => setFilter('all')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
            filter === 'all'
              ? 'bg-surface text-primary shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          جميع الإشعارات
        </button>
        <button
          onClick={() => setFilter('unread')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
            filter === 'unread'
              ? 'bg-surface text-primary shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          غير مقروءة
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.5 bg-danger text-white text-[10px] rounded-full">{unreadCount}</span>
          )}
        </button>
        {canViewHrAlerts && (
        <button
          onClick={() => setFilter('hr')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
            filter === 'hr'
              ? 'bg-surface text-primary shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          تنبيهات الموارد البشرية
        </button>
        )}
        {canCheckStock && (
        <button
          onClick={() => setFilter('inventory')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
            filter === 'inventory'
              ? 'bg-surface text-primary shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          تنبيهات المخزون
        </button>
        )}
        <button
          onClick={() => setFilter('ops')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
            filter === 'ops'
              ? 'bg-surface text-primary shadow-sm'
              : 'text-muted hover:text-ink'
          }`}
        >
          <BellRing className="w-3.5 h-3.5" />
          تنبيهات التشغيل
        </button>
      </div>

      {/* Notifications List */}
      <div className="space-y-2">
        {notifications.length === 0 ? (
          <div className="bg-surface p-12 rounded-2xl border border-line text-center">
            <BellOff className="w-12 h-12 text-ink mx-auto mb-3" />
            <div className="text-sm font-bold text-muted">لا توجد إشعارات</div>
            <div className="text-xs text-muted mt-1">
              {filter === 'unread' ? 'جميع الإشعارات مقروءة' : filter === 'hr' ? 'لا توجد تنبيهات موارد بشرية' : filter === 'inventory' ? 'لا توجد تنبيهات مخزون' : filter === 'ops' ? 'لا توجد تنبيهات تشغيل' : 'لم يتم تسجيل أي إشعارات بعد'}
            </div>
          </div>
        ) : (
          notifications.map(notif => (
            <div
              key={notif.id}
              className={`bg-surface rounded-2xl border border-line shadow-sm overflow-hidden border-r-4 ${
 notif.isRead ? 'border-line' : getTypeColor(notif.type)
 }`}
            >
              <div className="p-4 flex items-start gap-4">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  !notif.isRead ? 'bg-surface-sunken' : 'bg-surface-muted'
                }`}>
                  {getTypeIcon(notif.type)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className={`text-sm font-bold ${!notif.isRead ? 'text-ink' : 'text-ink-secondary'}`}>
                      {notif.title}
                    </h4>
                    {!notif.isRead && (
                      <span className="w-2 h-2 rounded-full bg-primary shrink-0"></span>
                    )}
                    {HR_TYPE_LABELS[notif.type] && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-warning-soft text-warning shrink-0">
                        {HR_TYPE_LABELS[notif.type]}
                      </span>
                    )}
                    {OPS_TYPE_LABELS[notif.type] && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-accent-soft text-primary shrink-0">
                        {OPS_TYPE_LABELS[notif.type]}
                      </span>
                    )}
                    {notif.assignedToName && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-surface-sunken text-muted shrink-0">
                        مسندة إلى: {notif.assignedToName}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted mt-1 line-clamp-2">{notif.message}</p>
                  <div className="text-[10px] text-muted mt-2 flex items-center gap-3">
                    <span>{notif.createdAt}</span>
                    {notif.snoozedUntil && new Date(notif.snoozedUntil.replace(' ', 'T')) > new Date() && (
                      <span className="text-warning font-bold">مؤجلة حتى {notif.snoozedUntil}</span>
                    )}
                  </div>
                  {canViewCustomers && notif.type === 'INCOMPLETE_CUSTOMER' && notif.referenceId && (
                    <button
                      onClick={() => handleNavigateToCustomer(notif)}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-warning hover:bg-warning px-3 py-1.5 text-[11px] font-black text-white transition"
                    >
                      <ExternalLink className="w-3 h-3" />
                      إكمال بيانات العميل
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {sourceRoute(notif) && (
                    <button
                      onClick={() => handleOpenSource(notif)}
                      className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-accent-soft transition"
                      title="فتح المصدر"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() => handleSnooze(notif.id)}
                    className="p-1.5 rounded-lg text-muted hover:text-warning hover:bg-warning-soft transition"
                    title="تأجيل التذكير 24 ساعة"
                  >
                    <Clock className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => (assigningId === notif.id ? setAssigningId(null) : openAssign(notif.id))}
                    className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-accent-soft transition"
                    title="إسناد مهمة"
                  >
                    <UserRound className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleResolve(notif.id)}
                    className="p-1.5 rounded-lg text-muted hover:text-success hover:bg-success-soft transition"
                    title="إغلاق"
                  >
                    <CheckCheck className="w-4 h-4" />
                  </button>
                  {!notif.isRead && (
                    <button
                      onClick={() => handleMarkAsRead(notif.id)}
                      className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-accent-soft transition"
                      title="تحديد كمقروء"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  )}
                  {canManageNotifications && (
                    <button
                      onClick={() => handleDelete(notif.id)}
                      className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger-soft transition"
                      title="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              {assigningId === notif.id && (
                <div className="px-4 pb-4 flex items-center gap-2 border-t border-line pt-3">
                  <select
                    value={assignUserId}
                    onChange={(e) => setAssignUserId(e.target.value)}
                    className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink flex-1"
                  >
                    <option value="">اختر المستخدم…</option>
                    {assignableUsers.map((u) => (
                      <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                    ))}
                  </select>
                  <button
                    onClick={() => handleAssign(notif)}
                    disabled={!assignUserId}
                    className="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold disabled:opacity-50"
                  >
                    إسناد
                  </button>
                  <button
                    onClick={() => setAssigningId(null)}
                    className="px-3 py-1.5 rounded-lg border border-line text-xs font-bold text-muted"
                  >
                    إلغاء
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {notifications.length > 0 && canManageNotifications && (
        <div className="flex justify-end">
          <button
            onClick={handleDeleteAll}
            className="px-4 py-2 text-xs font-bold text-danger hover:bg-danger-soft rounded-xl transition"
          >
            حذف جميع الإشعارات
          </button>
        </div>
      )}
    </div>
  );
};

export default NotificationsPage;
