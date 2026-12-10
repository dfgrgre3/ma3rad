import React, { useMemo, useState } from 'react';
import type { ActivityRow } from '../../../types/products/productDetailPage';
import { diffProductActivity, formatProductActivityDetails, labelActivityAction } from './activityDetails';

interface ActivityTabProps {
  activity: ActivityRow[];
  canViewCosts: boolean;
  canViewPricing: boolean;
}

const PAGE_SIZE = 20;

export const ActivityTab: React.FC<ActivityTabProps> = ({ activity, canViewCosts, canViewPricing }) => {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const visibility = useMemo(() => ({ canViewCosts, canViewPricing }), [canViewCosts, canViewPricing]);

  const actions = useMemo(() => Array.from(new Set(activity.map((a) => labelActivityAction(a.action)))), [activity]);
  const users = useMemo(() => Array.from(new Set(activity.map((a) => a.user).filter(Boolean))), [activity]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activity
      .filter((a) => !actionFilter || labelActivityAction(a.action) === actionFilter)
      .filter((a) => !userFilter || a.user === userFilter)
      .map((a) => ({
        a,
        changes: diffProductActivity(a.oldDetails, a.details, visibility),
        oldDetails: formatProductActivityDetails(a.oldDetails, visibility),
        newDetails: formatProductActivityDetails(a.details, visibility),
      }))
      .filter(({ a, changes }) => !q || [a.action, labelActivityAction(a.action), a.user, ...changes.flatMap((c) => [c.field, c.before, c.after])]
        .some((s) => (s ?? '').toLowerCase().includes(q)));
  }, [activity, actionFilter, userFilter, search, visibility]);

  const selectCls = 'rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink';

  return (
    <div className="bg-surface rounded-xl border border-line overflow-hidden">
      <div className="p-4 border-b border-line flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-ink me-auto">سجل النشاط <span className="text-muted font-normal">({rows.length}/{activity.length})</span></h3>
        <input value={search} onChange={(e) => { setSearch(e.target.value); setVisible(PAGE_SIZE); }} placeholder="بحث في النشاط..." className={`${selectCls} w-44`} />
        <select value={actionFilter} onChange={(e) => { setActionFilter(e.target.value); setVisible(PAGE_SIZE); }} className={selectCls}>
          <option value="">كل العمليات</option>
          {actions.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <select value={userFilter} onChange={(e) => { setUserFilter(e.target.value); setVisible(PAGE_SIZE); }} className={selectCls}>
          <option value="">كل المستخدمين</option>
          {users.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </div>
      {rows.length === 0 ? <div className="text-center text-muted py-12 text-sm">لا توجد سجلات</div> : (
        <ul className="divide-y divide-line-strong">
          {rows.slice(0, visible).map(({ a, changes, oldDetails, newDetails }) => (
            <li key={a.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-bold text-ink">{labelActivityAction(a.action)}</div>
                  <div className="text-[11px] text-muted mt-0.5">{a.user || '—'}</div>
                </div>
                <span className="text-[10px] font-mono text-muted shrink-0">{a.at ? new Date(a.at).toLocaleString('ar-EG') : ''}</span>
              </div>
              {changes.length > 0 && (
                <table className="mt-2 w-full text-[11px]">
                  <thead><tr className="text-muted text-start"><th className="text-start font-bold py-1">الحقل</th><th className="text-start font-bold">من</th><th className="text-start font-bold">إلى</th></tr></thead>
                  <tbody>
                    {changes.map((c) => (
                      <tr key={c.field} className="border-t border-line">
                        <td className="py-1 font-bold text-ink">{c.field}</td>
                        <td className="text-danger break-all" dir="auto">{c.before}</td>
                        <td className="text-success break-all" dir="auto">{c.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {(oldDetails || newDetails) && (
                <details className="mt-2 rounded-lg border border-line bg-surface-muted px-3 py-2">
                  <summary className="cursor-pointer text-[11px] font-bold text-primary">البيانات الكاملة</summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {oldDetails && <section><h4 className="mb-1 text-[10px] font-bold text-muted">القيم السابقة</h4><pre dir="auto" className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-surface p-2 text-[10px] text-ink">{oldDetails}</pre></section>}
                    {newDetails && <section><h4 className="mb-1 text-[10px] font-bold text-muted">القيم الجديدة</h4><pre dir="auto" className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-surface p-2 text-[10px] text-ink">{newDetails}</pre></section>}
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows.length > visible && (
        <div className="p-3 border-t border-line text-center">
          <button type="button" onClick={() => setVisible((v) => v + PAGE_SIZE)} className="text-xs font-bold text-primary">عرض المزيد ({rows.length - visible})</button>
        </div>
      )}
    </div>
  );
};
