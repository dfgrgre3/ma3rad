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

export type ReportFormat = 'PDF' | 'EXCEL' | 'CSV';
export interface ReportSchedule {
  id: string; reportKey: string; title: string; frequency: ReportFrequency; nextRunDate: string;
  lastRunAt: string | null; isActive: boolean;
  branchIds: string[]; recipients: string[]; emails: string[]; formats: ReportFormat[];
  runTime: string | null; timezone: string | null; templateId: string | null;
  retentionDays: number; canViewSensitive: boolean;
}
export interface ReportTemplate { id: string; name: string; titleTemplate: string | null; columns: string[]; formats: ReportFormat[] }
export interface ReportDelivery {
  id: string; runId: string; scheduleId: string | null; recipientRef: string; channel: 'IN_APP' | 'EMAIL';
  format: string; status: 'PENDING' | 'SENT' | 'FAILED'; attempts: number; lastError: string | null; sentAt: string | null; createdAt: string;
}
export interface ReportArtifact { id: string; runId: string; recipientRef: string | null; format: string; fileName: string; masked: boolean; createdAt: string }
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

  private mapSchedule(r: any): ReportSchedule {
    const parse = (v: unknown, dflt: unknown) => { try { return v ? JSON.parse(String(v)) : dflt; } catch { return dflt; } };
    return { id: r.id, reportKey: r.reportKey, title: r.title, frequency: r.frequency, nextRunDate: r.nextRunDate, lastRunAt: r.lastRunAt, isActive: Number(r.isActive) === 1,
      branchIds: parse(r.branchIdsJson, []), recipients: parse(r.recipientsJson, []), emails: parse(r.emailsJson, []),
      formats: parse(r.formatsJson, ['EXCEL']), runTime: r.runTime ?? null, timezone: r.timezone ?? null,
      templateId: r.templateId ?? null, retentionDays: Number(r.retentionDays ?? 90), canViewSensitive: Number(r.canViewSensitive ?? 1) === 1 };
  }
  private scheduleSelect() {
    return `id, report_key AS reportKey, title, frequency, next_run_date AS nextRunDate, last_run_at AS lastRunAt, is_active AS isActive,
      branch_ids_json AS branchIdsJson, recipients_json AS recipientsJson, emails_json AS emailsJson, formats_json AS formatsJson,
      run_time AS runTime, timezone AS timezone, template_id AS templateId, retention_days AS retentionDays, can_view_sensitive AS canViewSensitive`;
  }

  public getSchedules(): ReportSchedule[] {
    const actor = this.requirePermission('restaurant.reports.view');
    return this.db.query<any>(
      `SELECT ${this.scheduleSelect()} FROM restaurant_report_schedules WHERE branch_id = ? ORDER BY created_at DESC`, [this.branchOf(actor)]
    ).map((r) => this.mapSchedule(r));
  }

  public getBranches(): { id: string; name: string }[] {
    const actor = this.requirePermission('restaurant.reports.view');
    return this.branchAccess.getSelectableBranches(actor).map((b) => ({ id: b.id, name: b.name }));
  }
  public getAssignableRecipients(): { id: string; fullName: string }[] {
    this.requirePermission('restaurant.reports.view');
    return this.db.query(`SELECT id, full_name AS fullName FROM users WHERE is_active = 1 ORDER BY full_name`);
  }

  // Templates
  public saveTemplate(input: { id?: string; name: string; titleTemplate?: string; columns?: string[]; formats?: ReportFormat[] }): ReportTemplate {
    const actor = this.requirePermission('restaurant.settings.manage');
    if (!input.name?.trim()) throw new Error('اسم القالب مطلوب.');
    const branch = this.branchOf(actor);
    const id = input.id ?? `rrt_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    if (input.id) {
      this.db.run(`UPDATE restaurant_report_templates SET name=?, title_template=?, columns_json=?, formats_json=? WHERE id=? AND branch_id=?`,
        [input.name.trim(), input.titleTemplate || null, JSON.stringify(input.columns ?? []), JSON.stringify(input.formats ?? ['EXCEL']), id, branch]);
    } else {
      this.db.run(`INSERT INTO restaurant_report_templates (id, branch_id, name, title_template, columns_json, formats_json, created_by) VALUES (?,?,?,?,?,?,?)`,
        [id, branch, input.name.trim(), input.titleTemplate || null, JSON.stringify(input.columns ?? []), JSON.stringify(input.formats ?? ['EXCEL']), actor.id]);
    }
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حفظ قالب تقرير مجدول', module: 'RESTAURANT', recordId: id, newValues: JSON.stringify({ name: input.name }), source: 'RESTAURANT' });
    return this.getTemplates().find((t) => t.id === id)!;
  }
  public getTemplates(): ReportTemplate[] {
    const actor = this.requirePermission('restaurant.reports.view');
    return this.db.query<any>(`SELECT id, name, title_template AS titleTemplate, columns_json AS columnsJson, formats_json AS formatsJson FROM restaurant_report_templates WHERE branch_id = ? ORDER BY name`, [this.branchOf(actor)])
      .map((r: any) => ({ id: r.id, name: r.name, titleTemplate: r.titleTemplate, columns: JSON.parse(r.columnsJson || '[]'), formats: JSON.parse(r.formatsJson || '["EXCEL"]') }));
  }

  public saveSchedule(input: { reportKey: string; frequency: ReportFrequency; branchIds?: string[]; recipients?: string[]; emails?: string[]; formats?: ReportFormat[]; runTime?: string | null; timezone?: string | null; templateId?: string | null; retentionDays?: number; canViewSensitive?: boolean }): string {
    const actor = this.requirePermission('restaurant.settings.manage');
    const def = SCHEDULABLE_REPORTS[input.reportKey];
    if (!def) throw new Error('نوع التقرير غير معروف.');
    if (!['DAILY', 'WEEKLY', 'MONTHLY'].includes(input.frequency)) throw new Error('التكرار غير صالح.');
    if (input.runTime && !/^\d{2}:\d{2}$/.test(input.runTime)) throw new Error('وقت التشغيل بصيغة HH:MM.');
    const formats = (input.formats ?? ['EXCEL']).filter((f) => ['PDF', 'EXCEL', 'CSV'].includes(f));
    if (!formats.length) throw new Error('اختر تنسيقًا واحدًا على الأقل.');
    if (input.timezone) { try { new Intl.DateTimeFormat('en-US', { timeZone: input.timezone }); } catch { throw new Error('المنطقة الزمنية غير صالحة.'); } }
    for (const uid of input.recipients ?? []) {
      if (!this.db.query(`SELECT id FROM users WHERE id=? AND is_active=1`, [uid]).length) throw new Error(`المستلم غير موجود أو غير نشط: ${uid}`);
    }
    for (const em of input.emails ?? []) if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) throw new Error(`بريد غير صالح: ${em}`);
    const branch = this.branchOf(actor);
    const dup = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_report_schedules WHERE branch_id = ? AND report_key = ? AND frequency = ? AND is_active = 1`, [branch, input.reportKey, input.frequency])[0];
    if (dup) throw new Error('هذه الجدولة موجودة بالفعل.');
    const id = `rrs_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_report_schedules (id, branch_id, report_key, title, frequency, next_run_date, branch_ids_json, recipients_json, emails_json, formats_json, run_time, timezone, template_id, retention_days, can_view_sensitive, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, branch, input.reportKey, def.label, input.frequency, nextRunDate(input.frequency, new Date()),
        JSON.stringify(input.branchIds ?? []), JSON.stringify(input.recipients ?? []), JSON.stringify(input.emails ?? []), JSON.stringify(formats),
        input.runTime || null, input.timezone || null, input.templateId || null, Math.max(1, Math.round(input.retentionDays ?? 90)), input.canViewSensitive === false ? 0 : 1, actor.id]);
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

  private applyTemplate(table: ReportTable, schedule: ReportSchedule | null, from: string, to: string, branch: string): { title: string; table: ReportTable } {
    let finalTitle = schedule?.title ?? '';
    let out = table;
    if (schedule?.templateId) {
      try {
        const t = this.db.query<any>(`SELECT name, title_template AS titleTemplate, columns_json AS columnsJson FROM restaurant_report_templates WHERE id=? AND branch_id=?`, [schedule.templateId, branch])[0];
        if (t) {
          const cols: string[] = JSON.parse(t.columnsJson || '[]');
          if (cols.length) {
            const wanted = table.columns.filter((c) => cols.includes(c.key));
            if (wanted.length) out = { columns: wanted, rows: table.rows };
          }
          if (t.titleTemplate) finalTitle = String(t.titleTemplate).replaceAll('{from}', from).replaceAll('{to}', to).replaceAll('{branch}', branch);
        }
      } catch { /* template optional */ }
    }
    return { title: finalTitle, table: out };
  }

  private generate(scheduleId: string | null, reportKey: string, title: string, freq: ReportFrequency, actor: { id: string; fullName?: string }, branch: string, schedule?: ReportSchedule | null): string {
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
    const rawTable = def.build(from, to);
    const sched = schedule ?? (scheduleId ? this.mapSchedule(this.db.query<any>(`SELECT ${this.scheduleSelect()} FROM restaurant_report_schedules WHERE id=?`, [scheduleId])[0]) : null);
    const { title: finalTitle, table } = this.applyTemplate(rawTable, sched, from, to, branch);
    const id = `rrr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_report_runs (id, schedule_id, branch_id, report_key, title, period_from, period_to, columns_json, rows_json, generated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, scheduleId, branch, reportKey, finalTitle || title, from, to, JSON.stringify(table.columns), JSON.stringify(table.rows), actor.id]);
    if (sched) this.deliverRun(id, sched, table, actor as any);
    return id;
  }

  private static readonly SENSITIVE_KEYS = new Set(['total', 'revenue', 'fees', 'avg', 'amount', 'total_amount']);
  private recipientMasked(schedule: ReportSchedule, recipientRef: string, actorId: string): boolean {
    if (!schedule.canViewSensitive) return true;
    if (recipientRef === actorId) return false;
    try {
      const u = this.db.query<any>(`SELECT role_id AS roleId, role FROM users WHERE id=?`, [recipientRef])[0];
      if (!u) return true;
      if (String(u.role ?? '').toLowerCase().includes('admin')) return false;
      const rolePerm = this.db.query<any>(`SELECT permission FROM role_permissions WHERE role_id=? AND permission='finance.profit.view'`, [u.roleId])[0];
      return !rolePerm;
    } catch { return true; }
  }
  private maskRows(table: ReportTable): ReportTable {
    return { columns: table.columns, rows: table.rows.map((row) => Object.fromEntries(table.columns.map((c) => [c.key, RestaurantScheduledReportService.SENSITIVE_KEYS.has(c.key) ? '•••' : row[c.key]]))) };
  }
  private toCsv(table: ReportTable): string {
    const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return '\uFEFF' + [table.columns.map((c) => esc(c.label)).join(','), ...table.rows.map((r) => table.columns.map((c) => esc(r[c.key])).join(','))].join('\n');
  }

  /** Deliver a produced run to its recipients with a proof log. IN_APP is delivered (snapshot); EMAIL is queued for the mail transport. */
  private deliverRun(runId: string, schedule: ReportSchedule, table: ReportTable, actor: { id: string }): void {
    const recipients: { ref: string; channel: 'IN_APP' | 'EMAIL' }[] = [
      ...schedule.recipients.map((r) => ({ ref: r, channel: 'IN_APP' as const })),
      ...schedule.emails.map((e) => ({ ref: e, channel: 'EMAIL' as const })),
    ];
    if (!recipients.length) return;
    for (const rec of recipients) {
      const masked = rec.channel === 'IN_APP' ? this.recipientMasked(schedule, rec.ref, actor.id) : true;
      const effective = masked ? this.maskRows(table) : table;
      for (const format of schedule.formats.length ? schedule.formats : ['EXCEL'] as ReportFormat[]) {
        const did = `rrd_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        const isSent = rec.channel === 'IN_APP';
        this.db.run(`INSERT INTO restaurant_report_deliveries (id, run_id, schedule_id, recipient_ref, channel, format, status, attempts, last_error, sent_at)
          VALUES (?,?,?,?,?,?,?,?,?,?)`,
          [did, runId, schedule.id, rec.ref, rec.channel, format, isSent ? 'SENT' : 'PENDING', 1,
            isSent ? null : 'بانتظار خادم البريد (SMTP) — لم يُهيأ ناقل بريد في هذه البيئة', isSent ? new Date().toISOString() : null]);
        if (format === 'CSV') {
          this.db.run(`INSERT INTO restaurant_report_artifacts (id, run_id, recipient_ref, format, file_name, content_text, masked) VALUES (?,?,?,?,?,?,?)`,
            [`rra_${uuidv4().replace(/-/g, '').slice(0, 12)}`, runId, rec.ref, 'CSV', `${schedule.reportKey}-${runId}.csv`, this.toCsv(effective), masked ? 1 : 0]);
        }
      }
    }
  }

  public getDeliveries(runId?: string): ReportDelivery[] {
    this.requirePermission('restaurant.reports.view');
    return this.db.query<any>(`SELECT id, run_id AS runId, schedule_id AS scheduleId, recipient_ref AS recipientRef, channel, format, status, attempts, last_error AS lastError, sent_at AS sentAt, created_at AS createdAt
      FROM restaurant_report_deliveries ${runId ? 'WHERE run_id=?' : ''} ORDER BY created_at DESC LIMIT 200`, runId ? [runId] : [])
      .map((r: any) => ({ ...r, attempts: Number(r.attempts) }));
  }

  /** Retry undelivered attempts (in-app succeeds; email re-queues until SMTP transport exists). */
  public retryFailedDeliveries(): number {
    const actor = this.requirePermission('restaurant.reports.view');
    const rows = this.db.query<any>(`SELECT id, channel FROM restaurant_report_deliveries WHERE status IN ('PENDING','FAILED')`);
    for (const r of rows) {
      if (r.channel === 'IN_APP') this.db.run(`UPDATE restaurant_report_deliveries SET status='SENT', attempts=attempts+1, sent_at=?, last_error=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?`, [new Date().toISOString(), r.id]);
      else this.db.run(`UPDATE restaurant_report_deliveries SET status='PENDING', attempts=attempts+1, last_error='إعادة محاولة: ما زال بانتظار خادم البريد (SMTP)', updated_at=CURRENT_TIMESTAMP WHERE id=?`, [r.id]);
    }
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'إعادة محاولة تسليم تقارير مجدولة', module: 'RESTAURANT', recordId: 'retry-deliveries', newValues: JSON.stringify({ count: rows.length }), source: 'RESTAURANT' });
    return rows.length;
  }

  public getArtifacts(runId: string): ReportArtifact[] {
    this.requirePermission('restaurant.reports.view');
    return this.db.query<any>(`SELECT id, run_id AS runId, recipient_ref AS recipientRef, format, file_name AS fileName, masked, created_at AS createdAt FROM restaurant_report_artifacts WHERE run_id=? ORDER BY created_at DESC`, [runId])
      .map((r: any) => ({ ...r, masked: Number(r.masked) === 1 }));
  }
  public getArtifactContent(id: string): string {
    this.requirePermission('restaurant.reports.view');
    const r = this.db.query<any>(`SELECT content_text AS c FROM restaurant_report_artifacts WHERE id=?`, [id])[0];
    if (!r) throw new Error('النسخة غير موجودة.');
    return String(r.c);
  }

  /** Purge runs (and their deliveries/artifacts) older than the schedule retention. */
  public purgeExpiredRuns(): number {
    const actor = this.requirePermission('restaurant.settings.manage');
    const branch = this.branchOf(actor);
    const schedules = this.db.query<any>(`SELECT id, retention_days AS retentionDays FROM restaurant_report_schedules WHERE branch_id=?`, [branch]);
    let deleted = 0;
    for (const s of schedules) {
      const days = Math.max(1, Number(s.retentionDays ?? 90));
      const old = this.db.query<any>(`SELECT id FROM restaurant_report_runs WHERE schedule_id=? AND date(generated_at) < date('now', ?)`, [s.id, `-${days} day`]);
      for (const r of old) {
        this.db.run(`DELETE FROM restaurant_report_deliveries WHERE run_id=?`, [r.id]);
        this.db.run(`DELETE FROM restaurant_report_artifacts WHERE run_id=?`, [r.id]);
        this.db.run(`DELETE FROM restaurant_report_runs WHERE id=?`, [r.id]);
        deleted++;
      }
    }
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حذف نسخ تقارير منتهية الاحتفاظ', module: 'RESTAURANT', recordId: 'purge-runs', newValues: JSON.stringify({ deleted }), source: 'RESTAURANT' });
    return deleted;
  }

  private isDueNow(s: ReportSchedule, now = new Date()): boolean {
    if (!s.isActive) return false;
    let dateStr = localDateString(now); let timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (s.timezone) {
      try {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: s.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
        const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
        dateStr = `${g('year')}-${g('month')}-${g('day')}`; timeStr = `${g('hour')}:${g('minute')}`;
      } catch { /* fall back to device local */ }
    }
    if (dateStr < s.nextRunDate) return false;
    if (dateStr > s.nextRunDate) return true;
    return !s.runTime || timeStr >= s.runTime;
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
    try { this.purgeExpiredRuns(); } catch { /* retention best-effort */ }
    const due = this.db.query<any>(
      `SELECT ${this.scheduleSelect()} FROM restaurant_report_schedules
       WHERE branch_id = ? AND is_active = 1`, [branch])
      .map((r: any) => this.mapSchedule(r)).filter((s) => this.isDueNow(s, today));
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
            [claimToken, new Date().toISOString(), s.id, branch, '2999-12-31',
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
