import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BadgeCheck,
  Bell,
  CheckSquare,
  ClipboardList,
  ExternalLink,
  ListTodo,
  RefreshCw,
  UserRound,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { ApprovalService, type PendingApprovalTask } from '../../../services/domains/approvals/ApprovalService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { NotificationService, type Notification } from '../../../services/domains/notifications/NotificationService';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { localDateString } from '../../../utils/shared/date';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';
import { isActivityPathHidden } from '../../../config/activityPageVisibility';
import { getActivityTaskSections } from './activityTaskSources';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';

interface ProjectTaskRow {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
}

type TaskKind = 'approval' | 'projectTask' | 'notification' | 'activity';

interface TaskItem {
  key: string;
  kind: TaskKind;
  title: string;
  subtitle: string;
  meta: string;
  link: string;
  tone: 'danger' | 'warning' | 'primary' | 'muted';
  badge?: string;
}

const APPROVAL_TYPE_LABEL: Record<string, string> = {
  DISCOUNT: 'خصم استثنائي',
  PRICE_CHANGE: 'تعديل سعر',
  PRICE_OVERRIDE: 'بيع تحت الحد الأدنى',
  SALES_RETURN: 'مرتجع بيع',
  PURCHASE_RETURN: 'مرتجع شراء',
  STOCK_ADJUSTMENT: 'تسوية مخزنية',
  PURCHASE_ORDER: 'أمر شراء',
  EXPENSE: 'مصروف',
  SUPPLIER_PAYMENT: 'دفعة مورد',
  INVOICE_VOID: 'إلغاء فاتورة',
  DATA_DELETE: 'حذف بيانات',
  CREDIT_LIMIT: 'تجاوز حد الائتمان',
  LEAVE: 'إجازة',
  OTHER: 'أخرى',
};

const TASK_STATUS: Record<string, { label: string; cls: string }> = {
  TODO: { label: 'لم تبدأ', cls: 'bg-surface-sunken text-ink-secondary' },
  IN_PROGRESS: { label: 'قيد التنفيذ', cls: 'bg-accent-soft text-primary' },
  BLOCKED: { label: 'معطلة', cls: 'bg-danger-soft text-danger' },
};

const notificationLink = (n: Notification): string => {
  switch (n.referenceType) {
    case 'APPROVAL_REQUEST': return '/approvals';
    case 'PRODUCTION_ORDER': return n.referenceId ? `/manufacturing/orders/${n.referenceId}` : '/manufacturing/orders';
    case 'SALES_INVOICE': return n.referenceId ? `/sales/invoices/${n.referenceId}` : '/sales';
    case 'CUSTOMER': return n.referenceId ? `/customers/${n.referenceId}` : '/customers';
    case 'CMMS_BREAKDOWN':
    case 'CMMS_PM_PLAN': return '/operations/maintenance';
    case 'QMS_BATCH_HOLD':
    case 'QMS_INSPECTION': return '/operations/quality';
    default: return '/notifications';
  }
};

export const MyTasksPage: React.FC = () => {
  const navigate = useNavigate();
  const db = useMemo(() => DatabaseManager.getInstance(), []);
  const approvalService = useMemo(() => new ApprovalService(), []);
  const notificationService = useMemo(() => new NotificationService(), []);
  const user = AuthService.getCurrentUser();
  const el = useActivityElements('/dashboard/my-tasks');
  const showProjectTasks = el['project-tasks']?.visible !== false;
  const businessType = getEffectiveBusinessType();
  const approvalLabel = (type: string) => el[`approval-${type}`]?.label ?? APPROVAL_TYPE_LABEL[type] ?? 'طلب اعتماد';
  const safeLink = (link: string) => (isActivityPathHidden(link, businessType) ? '/notifications' : link);

  const [items, setItems] = useState<TaskItem[]>([]);
  const [counts, setCounts] = useState({ approvals: 0, tasks: 0, notifications: 0 });
  const [activityCounts, setActivityCounts] = useState<Record<string, number>>({});
  const activitySections = useMemo(() => getActivityTaskSections(businessType), [businessType]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canApprove = PermissionService.can(user, 'ui.approvals.inbox.approve');
  const canViewInbox = PermissionService.can(user, 'ui.approvals.inbox.view');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const today = localDateString();

    try {
      const names = new Set<string>();
      if (user?.fullName) names.add(user.fullName);
      if (user?.id) {
        try {
          const employees = await db.queryAsync<{ name: string }>(
            'SELECT name FROM employees WHERE user_id = ?',
            [user.id],
          );
          for (const emp of employees) {
            if (emp.name) names.add(emp.name);
          }
        } catch {
          // جدول employees قد لا يحتوي user_id في بعض البيئات — نكتفي بالاسم الكامل
        }
      }

      const nameList = [...names];
      const taskRowsPromise = showProjectTasks && nameList.length > 0
        ? db.queryAsync<ProjectTaskRow>(
          `SELECT t.id, t.project_id AS projectId, p.name AS projectName, t.title,
                  t.status, t.priority, t.due_date AS dueDate
           FROM project_tasks t
           JOIN projects p ON p.id = t.project_id
           WHERE t.assignee_name IN (${nameList.map(() => '?').join(',')})
             AND t.status NOT IN ('DONE', 'CANCELLED')
           ORDER BY CASE WHEN t.due_date IS NOT NULL AND t.due_date < ? THEN 0 ELSE 1 END,
                    t.due_date ASC, t.created_at DESC
           LIMIT 30`,
          [...nameList, today],
        )
        : Promise.resolve([] as ProjectTaskRow[]);

      const [pending, taskRows, activityRows, unread] = await Promise.all([
        canViewInbox
          ? approvalService.getPendingTaskRequests()
          : Promise.resolve([] as PendingApprovalTask[]),
        taskRowsPromise,
        Promise.all(activitySections.map((section) => section.load({ db, today, userNames: nameList }))),
        user?.id ? notificationService.getNotificationsAsync(user.id, true) : Promise.resolve([] as Notification[]),
      ]);

      const actionable = canApprove ? pending.filter((request) => request.requestedBy !== user?.id) : [];
      const mine = pending.filter((request) => request.requestedBy === user?.id);
      const next: TaskItem[] = [];
      for (const request of [...actionable, ...mine].slice(0, 30)) {
        next.push({
          key: `ap-${request.id}`,
          kind: 'approval',
          title: request.title,
          subtitle: `${approvalLabel(request.requestType)} · ${request.requestNumber}${request.requestedBy === user?.id ? ' · طلبك' : ''}`,
          meta: request.createdAt ? request.createdAt.replace('T', ' ').slice(0, 16) : '',
          link: '/approvals',
          tone: request.priority === 'URGENT' || request.priority === 'HIGH' ? 'danger' : 'warning',
        });
      }

      for (const t of taskRows) {
        const st = TASK_STATUS[t.status] || TASK_STATUS.TODO;
        next.push({
          key: `pt-${t.id}`,
          kind: 'projectTask',
          title: t.title,
          subtitle: `${t.projectName} · ${st.label}`,
          meta: t.dueDate ? `الاستحقاق: ${t.dueDate}` : '',
          link: `/projects/${t.projectId}`,
          tone: t.dueDate && t.dueDate < today ? 'danger' : 'primary',
        });
      }

      const nextActivityCounts: Record<string, number> = {};
      for (const [index, section] of activitySections.entries()) {
        const rows = activityRows[index];
        nextActivityCounts[section.label] = rows.length;
        for (const row of rows) next.push({ ...row, kind: 'activity', link: safeLink(row.link) });
      }

      for (const n of unread.slice(0, 15)) {
        next.push({
          key: `nt-${n.id}`,
          kind: 'notification',
          title: n.title,
          subtitle: n.message,
          meta: n.createdAt ? n.createdAt.replace('T', ' ').slice(0, 16) : '',
          link: safeLink(notificationLink(n)),
          tone: n.type.startsWith('OPS_') ? 'warning' : 'muted',
        });
      }

      setItems(next);
      setCounts({
        approvals: actionable.length + mine.length,
        tasks: taskRows.length,
        notifications: unread.slice(0, 15).length,
      });
      setActivityCounts(nextActivityCounts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل مهامك.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approvalService, notificationService, db, canApprove, canViewInbox, user, showProjectTasks, businessType, activitySections]);

  useEffect(() => {
    load();
  }, [load]);

  const kindMeta: Record<TaskKind, { label: string; icon: React.ReactNode; cls: string }> = {
    approval: {
      label: 'اعتماد',
      icon: <BadgeCheck className="h-3.5 w-3.5" />,
      cls: 'bg-warning-soft text-warning border-warning-border',
    },
    projectTask: {
      label: 'مهمة مشروع',
      icon: <ClipboardList className="h-3.5 w-3.5" />,
      cls: 'bg-accent-soft text-primary border-accent-border',
    },
    activity: {
      label: 'تشغيل',
      icon: <ListTodo className="h-3.5 w-3.5" />,
      cls: 'bg-success-soft text-success border-success-border',
    },
    notification: {
      label: 'تنبيه',
      icon: <Bell className="h-3.5 w-3.5" />,
      cls: 'bg-surface-sunken text-ink-secondary border-line',
    },
  };

  const toneCls = (tone: TaskItem['tone']) =>
    tone === 'danger'
      ? 'text-danger'
      : tone === 'warning'
        ? 'text-warning'
        : tone === 'primary'
          ? 'text-primary'
          : 'text-ink';

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<ListTodo className="h-5 w-5" />}
        eyebrow="مهامي"
        title="المهام المطلوبة مني"
        description={el.description?.label ?? (showProjectTasks
          ? 'كل ما ينتظر إجراءك في مكان واحد: موافقات، مهام مشاريع مسندة إليك، وتنبيهات غير مقروءة تتطلب متابعة.'
          : 'كل ما ينتظر إجراءك في مكان واحد: موافقات وتنبيهات غير مقروءة تتطلب متابعة.')}
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={load}
            disabled={loading}
            leadingIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
          >
            تحديث
          </Button>
        }
      />

      {/* Summary chips */}
      <section className={`grid gap-3 ${'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'}`}>
        {(
          [
            ['موافقات', counts.approvals, CheckSquare, '/approvals'],
            ...activitySections.map((sec) => [sec.label, activityCounts[sec.label] ?? 0, ListTodo, sec.link] as const),
            ...(showProjectTasks ? [['مهام مشاريع', counts.tasks, ClipboardList, '/projects'] as const] : []),
            ['تنبيهات غير مقروءة', counts.notifications, Bell, '/notifications'],
          ] as const
        ).map(([label, value, Icon, link]) => (
          <button
            key={label}
            type="button"
            onClick={() => navigate(link)}
            className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5 text-right transition hover:border-primary/50 hover:bg-surface-muted"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-muted">
              <Icon className="h-3.5 w-3.5" /> {label}
            </span>
            <span className={`text-sm font-black ${value > 0 ? 'text-primary' : 'text-ink'}`}>{value}</span>
          </button>
        ))}
      </section>

      {error && (
        <div className="rounded-[2px] border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">
          {error}
        </div>
      )}

      {/* Task list */}
      <section className="rounded-[2px] border border-line bg-surface">
        <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 className="text-xs font-extrabold text-ink">قائمة الانتظار</h2>
          <span className="text-[11px] text-muted">{items.length} عنصر</span>
        </header>
        <div className="divide-y divide-line">
          {loading && items.length === 0 ? (
            <div className="space-y-3 px-4 py-4" aria-label="جارٍ تحميل المهام" aria-busy="true">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-3" aria-hidden="true">
                  <span className="h-5 w-16 shrink-0 animate-pulse rounded bg-surface-sunken" />
                  <span className="min-w-0 flex-1 space-y-2">
                    <span className="block h-3 w-2/5 animate-pulse rounded bg-surface-sunken" />
                    <span className="block h-2.5 w-3/5 animate-pulse rounded bg-surface-sunken" />
                  </span>
                </div>
              ))}
            </div>
          ) : items.length === 0 && !loading ? (
            <div className="flex flex-col items-center gap-2 py-12 text-muted">
              <UserRound className="h-8 w-8" />
              <p className="text-sm font-bold">لا توجد مهام أو موافقات معلقة عليك حاليًا.</p>
            </div>
          ) : (
            items.map((item) => {
              const km = kindMeta[item.kind];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigate(item.link)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-right transition hover:bg-surface-muted"
                >
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[10px] font-bold ${km.cls}`}>
                    {km.icon}
                    {item.badge ?? km.label}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-bold ${toneCls(item.tone)}`}>
                      {item.title}
                    </span>
                    <span className="block truncate text-[11px] text-muted">{item.subtitle}</span>
                  </span>
                  <span className="hidden shrink-0 text-[10px] text-muted sm:block">{item.meta}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted" />
                </button>
              );
            })
          )}
        </div>
      </section>

      {loading && (
        <div className="flex items-center justify-center py-4 text-muted">
          <RefreshCw className="h-4 w-4 animate-spin" />
        </div>
      )}
    </div>
  );
};

export default MyTasksPage;
