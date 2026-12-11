import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { LeavePageContext } from '../useLeavePage';
import { typeLabels, currentDate } from '../leaveHelpers';

interface Props {
  ctx: LeavePageContext;
}

export const LeaveCalendarTab: React.FC<Props> = ({ ctx }) => {
  const { activeTab, calMonth, calYear, calendar, calendarPeriod, daysInMonth, entriesByDate, monthNames, nextMonthNav, prevMonth } = ctx;
  return (
    <>
        {/* TAB: Calendar */}
        {activeTab === 'calendar' && (
          <div className="bg-surface rounded-2xl border border-line p-5">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <button type="button" onClick={prevMonth} className="p-1.5 rounded-lg border border-line hover:bg-surface-muted">
                  <ChevronRight className="w-4 h-4" />
                </button>
                <h2 className="font-black text-ink text-sm">
                  {monthNames[calMonth - 1]} {calYear}
                </h2>
                <button type="button" onClick={nextMonthNav} className="p-1.5 rounded-lg border border-line hover:bg-surface-muted">
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-muted">
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-success inline-block" /> معتمد</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-warning inline-block" /> معلق</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-danger inline-block" /> غياب</span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {['أحد','اثن','ثلا','أرب','خمي','جمع','سبت'].map((d) => (
                <div key={d} className="text-center text-[10px] font-black text-muted py-1">{d}</div>
              ))}
              {/* Offset for first day */}
              {Array.from({ length: (new Date(calYear, calMonth - 1, 1).getDay()) }).map((_, i) => (
                <div key={`offset-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const day = idx + 1;
                const dateStr = `${calendarPeriod}-${String(day).padStart(2, '0')}`;
                const dayEntries = entriesByDate[dateStr] || [];
                const isToday = dateStr === currentDate;
                return (
                  <div
                    key={dateStr}
                    className={`min-h-14 rounded-xl border p-1.5 text-right transition ${
                      isToday
                        ? 'border-primary bg-primary/5'
                        : dayEntries.length > 0
                          ? 'border-warning/40 bg-warning/5'
                          : 'border-line bg-surface hover:bg-surface-muted'
                    }`}
                  >
                    <span className={`text-[11px] font-black ${isToday ? 'text-primary' : 'text-muted'}`}>{day}</span>
                    <div className="mt-1 space-y-0.5">
                      {dayEntries.slice(0, 3).map((e, i) => (
                        <div
                          key={i}
                          title={`${e.employeeName} — ${e.leaveType ? typeLabels[e.leaveType] : 'غياب'}`}
                          className={`w-full h-1.5 rounded-full ${
                            e.status === 'APPROVED' ? 'bg-success' : e.status === 'ABSENT' ? 'bg-danger' : 'bg-warning'
                          }`}
                        />
                      ))}
                      {dayEntries.length > 3 && (
                        <span className="text-[9px] text-muted font-bold">+{dayEntries.length - 3}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {Object.keys(entriesByDate).length > 0 && (
              <div className="mt-4 border-t border-line pt-4 space-y-1.5 max-h-48 overflow-y-auto">
                <p className="text-xs font-bold text-muted mb-2">الغياب والإجازات المسجلة هذا الشهر</p>
                {Object.entries(entriesByDate).sort(([a], [b]) => a.localeCompare(b)).map(([date, entries]) => (
                  <div key={date} className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-mono text-muted w-24 shrink-0">{date}</span>
                    {entries.map((e, i) => (
                      <span
                        key={i}
                        className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                          e.status === 'APPROVED' ? 'bg-success-soft text-success' : e.status === 'ABSENT' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'
                        }`}
                      >
                        {e.employeeName} · {e.leaveType ? typeLabels[e.leaveType] : 'غياب'}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
    </>
  );
};
