import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Factory,
  RefreshCw,
  Truck,
  Wrench,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { localDateString } from '../../../utils/shared/date';

type EventKind = 'shift' | 'production' | 'maintenance' | 'delivery';

interface CalEvent {
  id: string;
  kind: EventKind;
  date: string;
  title: string;
  subtitle: string;
  time?: string;
  link: string;
}

const KIND_META: Record<EventKind, { label: string; icon: React.ReactNode; dot: string; chip: string }> = {
  shift: {
    label: 'وردية',
    icon: <Clock3 className="h-3 w-3" />,
    dot: 'bg-primary',
    chip: 'bg-accent-soft text-primary border-accent-border',
  },
  production: {
    label: 'أمر إنتاج',
    icon: <Factory className="h-3 w-3" />,
    dot: 'bg-warning',
    chip: 'bg-warning-soft text-warning border-warning-border',
  },
  maintenance: {
    label: 'صيانة',
    icon: <Wrench className="h-3 w-3" />,
    dot: 'bg-danger',
    chip: 'bg-danger-soft text-danger border-danger-border',
  },
  delivery: {
    label: 'تسليم',
    icon: <Truck className="h-3 w-3" />,
    dot: 'bg-success',
    chip: 'bg-success-soft text-success border-success-border',
  },
};

const WEEKDAYS = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

const pad = (n: number) => String(n).padStart(2, '0');

const monthRange = (year: number, month: number) => {
  const from = `${year}-${pad(month + 1)}-01`;
  const last = new Date(year, month + 1, 0).getDate();
  return { from, to: `${year}-${pad(month + 1)}-${pad(last)}` };
};

/** تقويم شهري يبدأ السبت — نفس نمط العرض المعتمد في التقويم المالي. */
const buildMonthGrid = (year: number, month: number): Array<Array<{ date: string; inMonth: boolean } | null>> => {
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 1) % 7; // السبت=0
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<{ date: string; inMonth: boolean } | null> = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ date: `${year}-${pad(month + 1)}-${pad(d)}`, inMonth: true });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<{ date: string; inMonth: boolean } | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
};

export const OperationsCalendarPage: React.FC = () => {
  const navigate = useNavigate();
  const db = useMemo(() => DatabaseManager.getInstance(), []);

  const now = new Date();
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [selected, setSelected] = useState(localDateString());
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { from, to } = useMemo(
    () => monthRange(cursor.year, cursor.month),
    [cursor]
  );
  const weeks = useMemo(() => buildMonthGrid(cursor.year, cursor.month), [cursor]);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    try {
      const next: CalEvent[] = [];

      // ورديات التشغيل
      for (const r of db.query<any>(
        `SELECT os.business_date AS date, d.name AS shiftName, os.status,
                os.scheduled_start AS start, os.scheduled_end AS end, b.name AS branchName
         FROM operation_shifts os
         JOIN attendance_shifts d ON d.id = os.definition_id
         LEFT JOIN branches b ON b.id = os.branch_id
         WHERE os.business_date BETWEEN ? AND ?
         ORDER BY os.business_date, os.scheduled_start`,
        [from, to]
      )) {
        next.push({
          id: `shift-${r.date}-${r.shiftName}-${r.branchName || ''}`,
          kind: 'shift',
          date: r.date,
          title: `${r.shiftName}${r.branchName ? ` — ${r.branchName}` : ''}`,
          subtitle: `وردية ${r.status === 'CLOSED' ? 'مغلقة' : r.status === 'OPEN' ? 'مفتوحة' : r.status === 'MISSED' ? 'فائتة' : 'مخططة'}`,
          time: `${(r.start || '').slice(0, 5)} - ${(r.end || '').slice(0, 5)}`,
          link: '/operations/shifts',
        });
      }

      // أوامر إنتاج مستحقة التسليم
      for (const r of db.query<any>(
        `SELECT o.due_date AS date, o.order_number AS orderNumber, p.name AS productName, o.status
         FROM production_orders o
         LEFT JOIN products p ON p.id = o.product_id
         WHERE o.due_date BETWEEN ? AND ? AND o.status NOT IN ('COMPLETED', 'CANCELLED')
         ORDER BY o.due_date`,
        [from, to]
      )) {
        next.push({
          id: `po-${r.orderNumber}-${r.date}`,
          kind: 'production',
          date: r.date,
          title: `أمر ${r.orderNumber}`,
          subtitle: r.productName || 'أمر إنتاج',
          link: `/manufacturing/orders`,
        });
      }

      // خطط صيانة وقائية مستحقة
      for (const r of db.query<any>(
        `SELECT p.next_due_date AS date, p.name, a.name AS assetName, wc.name AS machineName
         FROM cmms_pm_plans p
         LEFT JOIN cmms_assets a ON a.id = p.asset_id
         LEFT JOIN work_centers wc ON wc.id = p.work_center_id
         WHERE p.status = 'ACTIVE' AND p.next_due_date BETWEEN ? AND ?
         ORDER BY p.next_due_date`,
        [from, to]
      )) {
        next.push({
          id: `pm-${r.date}-${r.name}`,
          kind: 'maintenance',
          date: r.date,
          title: r.name,
          subtitle: `صيانة وقائية — ${r.assetName || r.machineName || 'معدة'}`,
          link: '/operations/maintenance',
        });
      }

      // تسليمات مجدولة
      for (const r of db.query<any>(
        `SELECT COALESCE(substr(d.scheduled_at, 1, 10), d.date) AS date,
                d.delivery_number AS deliveryNumber, c.name AS customerName, d.status
         FROM deliveries d
         LEFT JOIN customers c ON c.id = d.customer_id
         WHERE d.status IN ('PENDING', 'SCHEDULED', 'IN_TRANSIT')
           AND COALESCE(substr(d.scheduled_at, 1, 10), d.date) BETWEEN ? AND ?
         ORDER BY 1`,
        [from, to]
      )) {
        if (!r.date) continue;
        next.push({
          id: `dl-${r.deliveryNumber}-${r.date}`,
          kind: 'delivery',
          date: r.date,
          title: `تسليم ${r.deliveryNumber}`,
          subtitle: r.customerName || 'تسليم مجدول',
          link: '/deliveries',
        });
      }

      next.sort((a, b) => a.date.localeCompare(b.date));
      setEvents(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل التقويم التشغيلي.');
    } finally {
      setLoading(false);
    }
  }, [db, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const byDate = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of events) {
      const list = map.get(e.date) || [];
      list.push(e);
      map.set(e.date, list);
    }
    return map;
  }, [events]);

  const selectedEvents = byDate.get(selected) || [];
  const todayStr = localDateString();

  const shiftMonth = (delta: number) => {
    setCursor((c) => {
      const d = new Date(c.year, c.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleDateString('ar-EG', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<CalendarDays className="h-5 w-5" />}
        eyebrow="العمليات"
        title="التقويم والأحداث التشغيلية"
        description="ورديات التشغيل، مواعيد تسليم أوامر الإنتاج، خطط الصيانة الوقائية، والتسليمات المجدولة — في تقويم شهري واحد."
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

      {/* Legend */}
      <section className="flex flex-wrap items-center gap-2">
        {(Object.keys(KIND_META) as EventKind[]).map((k) => (
          <span
            key={k}
            className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[10px] font-bold ${KIND_META[k].chip}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${KIND_META[k].dot}`} />
            {KIND_META[k].label}
          </span>
        ))}
        <span className="mr-auto text-[11px] text-muted">إجمالي الأحداث هذا الشهر: {events.length}</span>
      </section>

      {error && (
        <div className="rounded-[2px] border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Month grid */}
        <section className="rounded-[2px] border border-line bg-surface lg:col-span-2">
          <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="rounded-[2px] border border-line p-1.5 text-ink-secondary hover:bg-surface-muted"
              aria-label="الشهر السابق"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <h2 className="text-sm font-extrabold text-ink">{monthLabel}</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const n = new Date();
                  setCursor({ year: n.getFullYear(), month: n.getMonth() });
                  setSelected(localDateString());
                }}
                className="rounded-[2px] border border-line px-2 py-1 text-[11px] font-bold text-primary hover:bg-surface-muted"
              >
                اليوم
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="rounded-[2px] border border-line p-1.5 text-ink-secondary hover:bg-surface-muted"
                aria-label="الشهر التالي"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          </header>

          <div className="grid grid-cols-7 border-b border-line text-center text-[11px] font-bold text-muted">
            {WEEKDAYS.map((d) => (
              <div key={d} className="border-l border-line px-1 py-2 last:border-l-0">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {weeks.flat().map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} className="min-h-[72px] border-b border-l border-line bg-surface-muted/40" />;
              }
              const dayEvents = byDate.get(cell.date) || [];
              const isToday = cell.date === todayStr;
              const isSelected = cell.date === selected;
              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => setSelected(cell.date)}
                  className={`flex min-h-[72px] flex-col items-start gap-1 border-b border-l border-line p-1.5 text-right transition ${
                    isSelected ? 'bg-accent-soft' : 'hover:bg-surface-muted'
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                      isToday
                        ? 'bg-primary text-white'
                        : cell.date < todayStr
                          ? 'text-muted'
                          : 'text-ink'
                    }`}
                  >
                    {Number(cell.date.slice(8))}
                  </span>
                  <span className="flex flex-wrap gap-0.5">
                    {dayEvents.slice(0, 4).map((e) => (
                      <span
                        key={e.id}
                        className={`h-1.5 w-1.5 rounded-full ${KIND_META[e.kind].dot}`}
                        title={e.title}
                      />
                    ))}
                    {dayEvents.length > 4 && (
                      <span className="text-[9px] font-bold text-muted">+{dayEvents.length - 4}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Selected day events */}
        <section className="rounded-[2px] border border-line bg-surface">
          <header className="border-b border-line px-4 py-2.5">
            <h2 className="text-xs font-extrabold text-ink">
              أحداث {selected}
            </h2>
          </header>
          <div className="divide-y divide-line">
            {selectedEvents.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted">لا توجد أحداث تشغيلية في هذا اليوم.</p>
            ) : (
              selectedEvents.map((e) => {
                const km = KIND_META[e.kind];
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => navigate(e.link)}
                    className="flex w-full items-start gap-2.5 px-4 py-3 text-right transition hover:bg-surface-muted"
                  >
                    <span className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-[2px] border px-1.5 py-0.5 text-[9px] font-bold ${km.chip}`}>
                      {km.icon}
                      {km.label}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-ink">{e.title}</span>
                      <span className="block truncate text-[11px] text-muted">{e.subtitle}</span>
                      {e.time && <span className="block text-[10px] text-muted">{e.time}</span>}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-4 text-muted">
          <RefreshCw className="h-4 w-4 animate-spin" />
        </div>
      )}
    </div>
  );
};

export default OperationsCalendarPage;
