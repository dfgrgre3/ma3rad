import React from 'react';
import type { LeaveCalendarEntry } from '../../../services/domains/hr/LeaveService';
import type { useLeavePageBase } from './useLeavePageBase';
import type { useLeavePagePart2 } from './useLeavePagePart2';

export function useLeavePagePart3(s: ReturnType<typeof useLeavePageBase> & ReturnType<typeof useLeavePagePart2>) {
  const { calendar, calendarPeriod, requestBalance, setCalendarPeriod } = s;
  const [calYear, calMonth] = calendarPeriod.split('-').map(Number);
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  const entriesByDate = calendar.reduce<Record<string, LeaveCalendarEntry[]>>((grouped, entry) => {
    grouped[entry.date] = [...(grouped[entry.date] ?? []), entry];
    return grouped;
  }, {});

  const prevMonth = () => {
    const d = new Date(calYear, calMonth - 2, 1);
    setCalendarPeriod(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const nextMonthNav = () => {
    const d = new Date(calYear, calMonth, 1);
    setCalendarPeriod(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const monthNames = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

  // Balance for modal
  const balanceColor = !requestBalance
    ? ''
    : requestBalance.availableDays > 10
      ? 'bg-success/10 border-success/30 text-success'
      : requestBalance.availableDays >= 5
        ? 'bg-warning/10 border-warning/30 text-warning'
        : 'bg-danger/10 border-danger/30 text-danger';

  return {
    balanceColor,
    calMonth,
    calYear,
    daysInMonth,
    entriesByDate,
    monthNames,
    nextMonthNav,
    prevMonth,
  };
}
