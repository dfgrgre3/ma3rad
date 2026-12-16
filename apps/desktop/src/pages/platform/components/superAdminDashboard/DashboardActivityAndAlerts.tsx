import React from 'react';
import {
  Banknote,
  BarChart2,
  Bell,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  FileClock,
  KeyRound,
  PieChart,
  ReceiptText,
  ScrollText,
  Server,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { EmptyState, formatDateTime, formatMoney } from '../PlatformUI';
import { AlertCard, DrillDownLink, Panel } from '../Charts';
import { PAYMENT_METHOD_LABELS } from '../../platformLabels';

interface DashboardActivityAndAlertsProps {
  auditItems: Array<{
    id: string;
    severity?: string | null;
    action: string;
    actorName?: string | null;
    entityType?: string | null;
    createdAt: string;
  }>;
  auditSeverityDot: Record<string, string>;
  recentPayments?: Array<{
    id: string;
    tenantName?: string | null;
    method: string;
    invoiceNumber?: string | null;
    reference?: string | null;
    amount: number;
    paidAt: string;
  }>;
  alerts: any[];
  go: (path: string) => void;
}

export const DashboardActivityAndAlerts: React.FC<DashboardActivityAndAlertsProps> = ({
  auditItems,
  auditSeverityDot,
  recentPayments,
  alerts,
  go,
}) => {
  return (
    <>
      <Panel
        title="أحدث أحداث التدقيق"
        subtitle="آخر الإجراءات على مستوى المنصة"
        icon={<FileClock className="h-4 w-4" />}
        iconClass="bg-surface-sunken text-ink-secondary"
        action={
          <DrillDownLink label="سجل التدقيق" href="/platform/audit" icon={<ExternalLink className="h-3.5 w-3.5" />} />
        }
      >
        {auditItems.length === 0 ? (
          <EmptyState icon={<ScrollText className="h-5 w-5" />} title="لا توجد أحداث حديثة" />
        ) : (
          <ul className="divide-y divide-line-strong">
            {auditItems.slice(0, 10).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-2 py-2.5 hover:bg-surface-muted">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${auditSeverityDot[String(a.severity ?? 'INFO').toUpperCase()] ?? 'bg-line-strong'}`} />
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-bold text-ink">{a.action}</p>
                    <p className="text-[10px] text-muted">
                      {a.actorName || 'النظام'}{a.entityType ? ` · ${a.entityType}` : ''}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-[10px] text-muted">{formatDateTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title="أحدث المدفوعات"
        subtitle="آخر المبالغ المحصلة من العملاء"
        icon={<Banknote className="h-4 w-4" />}
        iconClass="bg-success-soft text-success"
        action={
          <DrillDownLink label="الفوترة" href="/platform/billing" icon={<ExternalLink className="h-3.5 w-3.5" />} />
        }
      >
        {Array.isArray(recentPayments) && recentPayments.length > 0 ? (
          <ul className="divide-y divide-line-strong">
            {recentPayments.slice(0, 8).map((payment) => (
              <li key={payment.id} className="flex items-center justify-between gap-3 px-2 py-3 hover:bg-surface-muted">
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-bold text-ink">{payment.tenantName || '—'}</p>
                  <p className="text-[10.5px] text-muted">
                    {PAYMENT_METHOD_LABELS[payment.method] ?? payment.method}
                    {payment.invoiceNumber ? ` · فاتورة ${payment.invoiceNumber}` : ''}
                    {payment.reference ? ` · مرجع ${payment.reference}` : ''}
                  </p>
                </div>
                <div className="shrink-0 text-left">
                  <p className="text-[13px] font-black text-success">{formatMoney(payment.amount)}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{formatDateTime(payment.paidAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<ReceiptText className="h-5 w-5" />} title="لا توجد مدفوعات حديثة" />
        )}
      </Panel>

      <Panel
        title="التنبيهات"
        subtitle={`${alerts.length} تنبيه يحتاج متابعة — مع إمكانية فتح العنصر مباشرة`}
        icon={<Bell className="h-4 w-4" />}
        iconClass="bg-danger-soft text-danger"
        action={
          <DrillDownLink label="مركز الطوارئ" href="/platform/emergency" icon={<ExternalLink className="h-3.5 w-3.5" />} count={alerts.length} />
        }
      >
        {alerts.length === 0 ? (
          <div className="flex items-center gap-2 px-4 py-5 text-[12px] font-semibold text-success">
            <CheckCircle2 className="h-4 w-4" /> كل التراخيص والاشتراكات والأنظمة في وضع سليم.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {alerts.map((alert) => (
              <AlertCard
                key={alert.id}
                alert={alert}
                onAction={alert.suggestedActions?.length
                  ? (_alertId, _action) => {
                      if (alert.link) go(alert.link);
                    }
                  : undefined}
              />
            ))}
          </div>
        )}
      </Panel>

      <Panel
        title="التقارير والروابط السريعة"
        subtitle="التحليلات، المقارنة بين الفترات، والتصدير"
        icon={<PieChart className="h-4 w-4" />}
        iconClass="bg-accent-soft text-primary"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <DrillDownLink label="التحليلات والتقارير" href="/platform/analytics" icon={<BarChart2 className="h-4 w-4" />} />
          <DrillDownLink label="العملاء" href="/platform/tenants" icon={<Users className="h-4 w-4" />} />
          <DrillDownLink label="الاشتراكات" href="/platform/subscriptions" icon={<CalendarClock className="h-4 w-4" />} />
          <DrillDownLink label="التراخيص" href="/platform/licenses" icon={<KeyRound className="h-4 w-4" />} />
          <DrillDownLink label="الأجهزة والمزامنة" href="/platform/devices" icon={<Server className="h-4 w-4" />} />
          <DrillDownLink label="مركز الطوارئ" href="/platform/emergency" icon={<ShieldAlert className="h-4 w-4" />} />
          <DrillDownLink label="سجل التدقيق" href="/platform/audit" icon={<ScrollText className="h-4 w-4" />} />
          <DrillDownLink label="إعدادات المنصة" href="/platform/settings" icon={<Bell className="h-4 w-4" />} />
        </div>
      </Panel>
    </>
  );
};
