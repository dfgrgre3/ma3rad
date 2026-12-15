import React, { useMemo } from 'react';
import { Siren } from 'lucide-react';
import { Card } from '../../../../components/ui/Card';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

type Severity = 'CRITICAL' | 'WARNING' | 'OPPORTUNITY' | 'INFO';

interface Decision {
  key: string;
  severity: Severity;
  what: string;
  why: string;
  owner?: string;
  actionLabel: string;
  actionPath: string;
}

const RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, OPPORTUNITY: 2, INFO: 3 };
const TONE: Record<Severity, string> = {
  CRITICAL: 'border-danger-border bg-danger-soft text-danger',
  WARNING: 'border-warning-border bg-warning-soft text-warning',
  OPPORTUNITY: 'border-success-border bg-success-soft text-success',
  INFO: 'border-border bg-surface-muted',
};
const LABEL: Record<Severity, string> = { CRITICAL: 'تدخل فوري', WARNING: 'يحتاج متابعة', OPPORTUNITY: 'فرصة', INFO: 'معلومة' };

/**
 * Decision queue: every entry answers the three completion questions —
 * what is happening (title), why (detail with the numbers behind it), and
 * the required action (owner + the screen where it is handled).
 */
export const DashboardDecisionsSection: React.FC<Props> = ({ ctx }) => {
  const { alerts, insights, navigate } = ctx;
  const decisions = useMemo<Decision[]>(() => {
    const merged: Decision[] = [
      ...alerts.map((a) => ({
        key: `alert-${a.id}`, severity: a.severity as Severity,
        what: a.title, why: a.detail, owner: a.owner,
        actionLabel: a.actionLabel, actionPath: a.actionPath,
      })),
      ...insights.map((i) => ({
        key: `insight-${i.id}`, severity: i.severity,
        what: i.title,
        why: i.metric ? `${i.detail} (${i.metric})` : i.detail,
        actionLabel: i.actionLabel ?? 'فتح التفاصيل',
        actionPath: i.actionPath ?? '/restaurant/reports',
      })),
    ];
    const seen = new Set<string>();
    return merged
      .filter((d) => {
        const fingerprint = `${d.actionPath}|${d.what}`;
        if (seen.has(fingerprint)) return false;
        seen.add(fingerprint);
        return true;
      })
      .sort((a, b) => RANK[a.severity] - RANK[b.severity])
      .slice(0, 6);
  }, [alerts, insights]);

  const urgent = decisions.filter((d) => d.severity === 'CRITICAL').length;

  return (
    <Card className="p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><Siren className="h-4 w-4" />مركز القرارات</h3>
        <span className="text-[10px] text-muted">
          {decisions.length === 0 ? 'لا قرارات مفتوحة الآن' : `${decisions.length} قرار بأولوية ${urgent > 0 ? `${urgent} فوري` : 'عادية'} — ماذا يحدث؟ لماذا؟ وما الإجراء؟`}
        </span>
      </div>
      {decisions.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted">لا توجد مشاكل تحتاج تدخلاً فورياً في هذه الفترة — التشغيل ضمن الحدود الطبيعية.</p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {decisions.map((d) => (
            <div key={d.key} className={`rounded-xl border p-3 ${TONE[d.severity]}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-bold">{d.what}</div>
                <span className="shrink-0 rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold">{LABEL[d.severity]}</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-5"><b>لماذا؟</b> {d.why}</p>
              <p className="mt-1 text-[11px] leading-5">
                <b>الإجراء:</b> {d.owner ? `المسؤول: ${d.owner} — ` : ''}
                <button type="button" className="font-bold underline" onClick={() => navigate(d.actionPath)}>{d.actionLabel}</button>
              </p>
            </div>
          ))}
        </div>
      )}
      <div className="mt-2 flex gap-2 text-[11px] font-bold">
        <button type="button" className="underline" onClick={() => navigate('/restaurant/alerts')}>مركز التنبيهات الكامل</button>
        <button type="button" className="underline" onClick={() => navigate('/restaurant/intelligence')}>الذكاء المالي والتوقعات</button>
      </div>
    </Card>
  );
};
