import React from "react";
import { dt } from "./constants";
import { fmt } from "./constants";
import type { SummaryState } from "./types";

type Props = {
  summary: SummaryState;
  showInstallments: boolean;
  showPromises: boolean;
  onNavigate: (path: string) => void;
};

const AGING_LABELS = ["غير مستحق بعد", "1–30 يوم", "31–60 يوم", "61–90 يوم", "أكثر من 90 يوم"];
const AGING_TONE = ["bg-success", "bg-warning", "bg-warning", "bg-danger", "bg-danger"];

/**
 * Collection insights: invoice aging for every activity, plus the credit tools
 * the activity actually runs (installment arrears, payment promises).
 */
export const DebtInsights: React.FC<Props> = ({ summary, showInstallments, showPromises, onNavigate }) => {
  const total = summary.aging.reduce((a, b) => a + b, 0);
  if (total <= 0 && !summary.overdueInstallmentCount && !summary.brokenPromises && !summary.dueFollowups) return null;
  return (
    <div className="space-y-2 border-b border-line bg-surface-muted px-4 pb-4">
      {total > 0 && (
        <div className="rounded-xl border bg-surface p-3">
          <div className="mb-2 text-[11px] font-bold text-ink">{dt('aging-title', 'أعمار ديون العملاء (حسب تاريخ الاستحقاق)')}</div>
          <div className="flex h-2.5 overflow-hidden rounded bg-surface-muted">
            {summary.aging.map((v, i) => (
              <div key={i} className={AGING_TONE[i]} style={{ width: `${(v / total) * 100}%` }} title={`${AGING_LABELS[i]}: ${fmt(v)}`} />
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {summary.aging.map((v, i) => (
              <div key={i} className="text-[10px] text-muted">
                <span className={`ml-1 inline-block h-2 w-2 rounded-full ${AGING_TONE[i]}`} />
                {AGING_LABELS[i]}
                <strong className="block text-xs text-ink">{fmt(v)}</strong>
                <span>{Math.round((v / total) * 100)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {(showInstallments || showPromises) && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {showInstallments && (
            <button onClick={() => onNavigate("/finance/installments")} className="rounded-xl border bg-surface p-3 text-right hover:border-danger">
              <div className="text-[10px] text-muted">{dt('installments-late', 'أقساط متأخرة')} · {summary.overdueInstallmentCount} {dt('unit-installment', 'قسط')}</div>
              <strong className="text-lg text-danger">{fmt(summary.overdueInstallmentAmount)}</strong>
            </button>
          )}
          {showPromises && (
            <>
              <div className="rounded-xl border bg-surface p-3 text-right">
                <div className="text-[10px] text-muted">وعود سداد تحتاج متابعة اليوم</div>
                <strong className="text-lg text-warning">{summary.dueFollowups}</strong>
              </div>
              <div className="rounded-xl border bg-surface p-3 text-right">
                <div className="text-[10px] text-muted">وعود سداد أُخلِفت</div>
                <strong className="text-lg text-danger">{summary.brokenPromises}</strong>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
