import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { addLocalDays, localDateString } from '../../../utils/shared/date';
import { RestaurantReportsService } from './RestaurantReportsService';
import { RestaurantExtraReportsService } from './RestaurantExtraReportsService';

export type ReportFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export interface ReportColumn { key: string; label: string; type?: 'number' }
export interface ReportTable { columns: ReportColumn[]; rows: Array<Record<string, unknown>> }

export const SCHEDULABLE_REPORTS: Record<string, { label: string; build: (from: string, to: string) => ReportTable }> = {
  top_items: {
    label: 'الأصناف الأكثر مبيعًا',
    build: (f, t) => ({ columns: [{ key: 'name', label: 'الصنف' }, { key: 'qty', label: 'الكمية', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'revenue', label: 'الإيراد', type: 'number' }],
      rows: new RestaurantReportsService().topItems(f, t, 30).map((i) => ({ name: i.productName, qty: i.quantity, orders: i.orders, revenue: i.revenue })) }),
  },
  sales_by_hour: {
    label: 'المبيعات حسب الساعة',
    build: (f, t) => ({ columns: [{ key: 'hour', label: 'الساعة', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
      rows: new RestaurantReportsService().salesByHour(f, t).map((h) => ({ hour: h.hour, orders: h.orders, total: h.total })) }),
  },
  sales_by_waiter: {
    label: 'المبيعات حسب النادل',
    build: (f, t) => ({ columns: [{ key: 'name', label: 'النادل' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
      rows: new RestaurantReportsService().salesByWaiter(f, t).map((w) => ({ name: w.waiterName, orders: w.orders, total: w.total })) }),
  },
  sales_by_branch: {
    label: 'المبيعات حسب الفرع',
    build: (f, t) => ({ columns: [{ key: 'name', label: 'الفرع' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
      rows: new RestaurantReportsService().salesByBranch(f, t).map((b) => ({ name: b.branchName, orders: b.orders, total: b.total })) }),
  },
  kitchen_prep: {
    label: 'أوقات تحضير المطبخ',
    build: (f, t) => ({ columns: [{ key: 'name', label: 'الصنف' }, { key: 'avg', label: 'متوسط التحضير (د)', type: 'number' }, { key: 'count', label: 'المرات', type: 'number' }],
      rows: new RestaurantReportsService().kitchenPrepTimes(f, t).map((p) => ({ name: p.productName, avg: p.avgMinutes, count: p.count })) }),
  },
  customers: {
    label: 'العملاء وإنفاقهم',
    build: (f, t) => ({ columns: [{ key: 'name', label: 'العميل' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإنفاق', type: 'number' }, { key: 'avg', label: 'متوسط الطلب', type: 'number' }],
      rows: new RestaurantExtraReportsService().customerSpend(f, t, 100).customers.map((c) => ({ name: c.name, orders: c.orders, total: c.total, avg: c.avgOrder })) }),
  },
  ingredient_usage: {
    label: 'استهلاك المكوّنات',
    build: (f, t) => ({ columns: [{ key: 'name', label: 'المكوّن' }, { key: 'qty', label: 'الكمية', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }],
      rows: new RestaurantExtraReportsService().ingredientConsumption(f, t).map((u) => ({ name: u.productName, qty: u.quantity, orders: u.orders })) }),
  },
  delivery_drivers: {
    label: 'أداء سائقي التوصيل',
    build: (f, t) => ({ columns: [{ key: 'name', label: 'السائق' }, { key: 'deliveries', label: 'التوصيلات', type: 'number' }, { key: 'avg', label: 'متوسط المدة (د)', type: 'number' }, { key: 'fees', label: 'الرسوم', type: 'number' }],
      rows: new RestaurantExtraReportsService().deliveryReport(f, t).drivers.map((d) => ({ name: d.driverName, deliveries: d.deliveries, avg: d.avgMinutes ?? '', fees: d.feesTotal })) }),
  },
};

export interface ReportSchedule {
  id: string; reportKey: string; title: string; frequency: ReportFrequency; nextRunDate: string;
  lastRunAt: string | null; isActive: boolean;
}
export interface ReportRun {
  id: string; scheduleId: string | null; reportKey: string; title: string; periodFrom: string | null; periodTo: string | null;
  generatedAt: string; generatedByName: string | null; rowCount: number;
}
export interface ReportRunData extends ReportRun { columns: ReportColumn[]; rows: Array<Record<string, unknown>> }

const firstOfMonth = (d: Date, offset: number) => new Date(d.getFullYear(), d.getMonth() + offset, 1);

/** Period covered by a run executed on `today`: the previous day / 7 days / calendar month. */
export function reportPeriod(freq: ReportFrequency, today: Date): { from: string; to: string } {
  if (freq === 'DAILY') { const y = localDateString(addLocalDays(today, -1)); return { from: y, to: y }; }
  if (freq === 'WEEKLY') return { from: localDateString(addLocalDays(today, -7)), to: localDateString(addLocalDays(today, -1)) };
  const start = firstOfMonth(today, -1);
  return { from: localDateString(start), to: localDateString(new Date(today.getFullYear(), today.getMonth(), 0)) };
}

/** Next run date after `today` (a missed schedule yields a single catch-up run, not a backlog). */
export function nextRunDate(freq: ReportFrequency, today: Date): string {
  if (freq === 'DAILY') return localDateString(addLocalDays(today, 1));
  if (freq === 'WEEKLY') return localDateString(addLocalDays(today, 7));
  return localDateString(firstOfMonth(today, 1));
}

/**
 * Scheduled restaurant reports. The desktop app has no mail server, so "delivery" means a stored,
 * immutable snapshot of the report for the period, viewable/exportable later from the schedules page.
 * Due schedules run while the app is open (the host runs them on LAN setups).
 */
export class RestaurantScheduledReportService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }
  private branchOf(actor: Parameters<BranchAccessService['getCurrentBranchId']>[0]): string {
    return this.branchAccess.getCurrentBranchId(actor) ?? '';
  }

  public getCatalog(): Array<{ key: string; label: string }> {
    return Object.entries(SCHEDULABLE_REPORTS).map(([key, v]) => ({ key, label: v.label }));
  }

  public getSchedules(): ReportSchedule[] {
    const actor = this.requirePermission('restaurant.reports.view');
    return this.db.query<any>(
      `SELECT id, report_key AS reportKey, title, frequency, next_run_date AS nextRunDate, last_run_at AS lastRunAt, is_active AS isActive
       FROM restaurant_report_schedules WHERE branch_id = ? ORDER BY created_at DESC`, [this.branchOf(actor)]
    ).map((r) => ({ ...r, isActive: r.isActive === 1 }));
  }

  public saveSchedule(input: { reportKey: string; frequency: ReportFrequency }): string {
    const actor = this.requirePermission('restaurant.settings.manage');
    const def = SCHEDULABLE_REPORTS[input.reportKey];
    if (!def) throw new Error('نوع التقرير غير معروف.');
    if (!['DAILY', 'WEEKLY', 'MONTHLY'].includes(input.frequency)) throw new Error('التكرار غير صالح.');
    const branch = this.branchOf(actor);
    const dup = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_report_schedules WHERE branch_id = ? AND report_key = ? AND frequency = ? AND is_active = 1`, [branch, input.reportKey, input.frequency])[0];
    if (dup) throw new Error('هذه الجدولة موجودة بالفعل.');
    const id = `rrs_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_report_schedules (id, branch_id, report_key, title, frequency, next_run_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, branch, input.reportKey, def.label, input.frequency, nextRunDate(input.frequency, new Date()), actor.id]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'إنشاء جدولة تقرير مطعم', module: 'RESTAURANT', recordId: id, newValues: JSON.stringify(input), source: 'RESTAURANT' });
    return id;
  }

  public setScheduleActive(id: string, active: boolean): void {
    const actor = this.requirePermission('restaurant.settings.manage');
    this.db.run(`UPDATE restaurant_report_schedules SET is_active = ? WHERE id = ? AND branch_id = ?`, [active ? 1 : 0, id, this.branchOf(actor)]);
  }

  public deleteSchedule(id: string): void {
    const actor = this.requirePermission('restaurant.settings.manage');
    this.db.run(`DELETE FROM restaurant_report_schedules WHERE id = ? AND branch_id = ?`, [id, this.branchOf(actor)]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حذف جدولة تقرير مطعم', module: 'RESTAURANT', recordId: id, source: 'RESTAURANT' });
  }

  private generate(scheduleId: string | null, reportKey: string, title: string, freq: ReportFrequency, actor: { id: string }, branch: string): string {
    const def = SCHEDULABLE_REPORTS[reportKey];
    if (!def) throw new Error('نوع التقرير غير معروف.');
    const { from, to } = reportPeriod(freq, new Date());
    if (scheduleId) {
      const existing = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_report_runs
         WHERE schedule_id = ? AND report_key = ? AND period_from = ? AND period_to = ?
         ORDER BY generated_at DESC, rowid DESC LIMIT 1`,
        [scheduleId, reportKey, from, to]
      )[0];
      if (existing) return existing.id;
    }
    const table = def.build(from, to);
    const id = `rrr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_report_runs (id, schedule_id, branch_id, report_key, title, period_from, period_to, columns_json, rows_json, generated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, scheduleId, branch, reportKey, title, from, to, JSON.stringify(table.columns), JSON.stringify(table.rows), actor.id]);
    return id;
  }

  /** Runs the report of one schedule right now (does not move its next date). */
  public runNow(scheduleId: string): string {
    const actor = this.requirePermission('restaurant.reports.view');
    const s = this.db.query<any>(`SELECT report_key AS reportKey, title, frequency FROM restaurant_report_schedules WHERE id = ? AND branch_id = ?`, [scheduleId, this.branchOf(actor)])[0];
    if (!s) throw new Error('الجدولة غير موجودة.');
    return this.generate(scheduleId, s.reportKey, s.title, s.frequency, actor, this.branchOf(actor));
  }

  /** Executes every active schedule whose date has arrived; returns how many reports were produced. */
  public runDue(): number {
    const actor = this.requirePermission('restaurant.reports.view');
    const branch = this.branchOf(actor);
    const today = new Date();
    const todayIso = localDateString(today);
    const due = this.db.query<any>(
      `SELECT id, report_key AS reportKey, title, frequency FROM restaurant_report_schedules
       WHERE branch_id = ? AND is_active = 1 AND next_run_date <= ?`, [branch, todayIso]);
    let produced = 0;
    for (const s of due) {
      try {
        const claimToken = `rrc_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
        const claimed = this.db.executeTransaction(() => {
          this.db.run(
            `UPDATE restaurant_report_schedules
             SET run_claim_token = ?, run_claimed_at = ?
             WHERE id = ? AND branch_id = ? AND is_active = 1
               AND next_run_date <= ?
               AND (run_claimed_at IS NULL OR run_claimed_at < ?)`,
            [claimToken, new Date().toISOString(), s.id, branch, todayIso,
              new Date(Date.now() - 60 * 60 * 1000).toISOString()]
          );
          const owned = this.db.query<{ token: string }>(
            `SELECT run_claim_token AS token FROM restaurant_report_schedules WHERE id = ?`,
            [s.id]
          )[0];
          if (owned?.token !== claimToken) return false;
          const period = reportPeriod(s.frequency, today);
          const existing = this.db.query<{ id: string }>(
            `SELECT id FROM restaurant_report_runs
             WHERE schedule_id = ? AND report_key = ? AND period_from = ? AND period_to = ?
             LIMIT 1`,
            [s.id, s.reportKey, period.from, period.to]
          )[0];
          if (existing) {
            this.db.run(
              `UPDATE restaurant_report_schedules
               SET next_run_date = ?, last_run_at = CURRENT_TIMESTAMP,
                   run_claim_token = NULL, run_claimed_at = NULL
               WHERE id = ? AND is_active = 1`,
              [nextRunDate(s.frequency, today), s.id]
            );
            return false;
          }
          this.generate(s.id, s.reportKey, s.title, s.frequency, actor, branch);
          this.db.run(
            `UPDATE restaurant_report_schedules
             SET next_run_date = ?, last_run_at = CURRENT_TIMESTAMP,
                 run_claim_token = NULL, run_claimed_at = NULL
             WHERE id = ? AND is_active = 1`,
            [nextRunDate(s.frequency, today), s.id]
          );
          return true;
        });
        if (claimed) produced++;
      } catch (error) {
        writeAuditLog({
          userId: actor.id,
          action: 'فشل تشغيل جدولة تقرير مطعم',
          module: 'RESTAURANT',
          recordId: s.id,
          newValues: JSON.stringify({
            reportKey: s.reportKey,
            error: error instanceof Error ? error.message : 'خطأ غير معروف',
          }),
          source: 'RESTAURANT',
        });
      }
    }
    return produced;
  }

  public getRuns(limit = 50): ReportRun[] {
    const actor = this.requirePermission('restaurant.reports.view');
    return this.db.query<any>(
      `SELECT r.id, r.schedule_id AS scheduleId, r.report_key AS reportKey, r.title, r.period_from AS periodFrom, r.period_to AS periodTo,
              r.generated_at AS generatedAt, u.full_name AS generatedByName, json_array_length(r.rows_json) AS rowCount
       FROM restaurant_report_runs r LEFT JOIN users u ON u.id = r.generated_by
       WHERE r.branch_id = ? ORDER BY r.generated_at DESC, r.rowid DESC LIMIT ${Math.min(Math.max(limit, 1), 200)}`, [this.branchOf(actor)]);
  }

  public getRun(id: string): ReportRunData {
    const actor = this.requirePermission('restaurant.reports.view');
    const r = this.db.query<any>(
      `SELECT r.id, r.schedule_id AS scheduleId, r.report_key AS reportKey, r.title, r.period_from AS periodFrom, r.period_to AS periodTo,
              r.generated_at AS generatedAt, u.full_name AS generatedByName, r.columns_json AS columnsJson, r.rows_json AS rowsJson
       FROM restaurant_report_runs r LEFT JOIN users u ON u.id = r.generated_by WHERE r.id = ? AND r.branch_id = ?`, [id, this.branchOf(actor)])[0];
    if (!r) throw new Error('التقرير غير موجود.');
    const rows = JSON.parse(r.rowsJson);
    return { id: r.id, scheduleId: r.scheduleId, reportKey: r.reportKey, title: r.title, periodFrom: r.periodFrom, periodTo: r.periodTo,
      generatedAt: r.generatedAt, generatedByName: r.generatedByName, rowCount: rows.length, columns: JSON.parse(r.columnsJson), rows };
  }
}
