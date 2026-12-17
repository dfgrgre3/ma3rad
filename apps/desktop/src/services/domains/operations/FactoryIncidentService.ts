import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import {
  FactoryOperationsService,
  type FactoryAlert,
  type FactoryAlertCategory,
  type FactoryAlertSeverity,
  type FactoryOpsScope,
  type FactoryPlantSummary,
} from './FactoryOperationsService';

export type IncidentStatus = 'OPEN' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

export interface FactoryIncident {
  id: string;
  fingerprint: string;
  siteId: string;
  siteName: string | null;
  severity: FactoryAlertSeverity;
  category: FactoryAlertCategory | string;
  title: string;
  detail: string | null;
  href: string | null;
  occurrences: number;
  lastCount: number;
  status: IncidentStatus;
  assignedTo: string | null;
  assignedTeam: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  slaMinutes: number;
  slaDueAt: string | null;
  escalatedAt: string | null;
  containedAt: string | null;
  containedNotes: string | null;
  recoveredAt: string | null;
  recoveredNotes: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  updatedAt: string;
}

export interface IncidentTimelineEvent {
  id: string;
  incidentId: string;
  kind: string;
  actorId: string | null;
  actorName: string | null;
  notes: string | null;
  createdAt: string;
}

export interface IncidentImpact {
  lineName: string | null;
  machineNames: string[];
  affectedOrders: Array<{ id: string; orderNumber: string; productName: string | null; quantity: number; dueDate: string | null; status: string }>;
  plannedQty: number;
  lateOrders: number;
  costExposure: number;
  deliveryRisk: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface MachineConnectivityRow {
  workCenterId: string;
  name: string;
  code: string | null;
  lineName: string | null;
  machineStatus: string | null;
  lastSeenAt: string | null;
  minutesSince: number | null;
  stale: boolean;
  telemetryDelayMinutes: number | null;
}

export interface SlaMetrics {
  open: number;
  acknowledged: number;
  inProgress: number;
  resolved: number;
  escalated: number;
  overdue: number;
  avgResponseMinutes: number | null;
  avgCloseMinutes: number | null;
  bySeverity: Array<{ severity: FactoryAlertSeverity; open: number; overdue: number }>;
  byOwner: Array<{ owner: string; open: number; overdue: number }>;
}

export interface IncidentFilters {
  siteId?: string;
  severity?: FactoryAlertSeverity;
  category?: string;
  status?: IncidentStatus | 'ACTIVE';
  assignedTo?: string;
  minAgeHours?: number;
  search?: string;
}

export interface CrisisBoard {
  affectedPlants: Array<{ siteId: string; name: string; critical: number; total: number }>;
  criticalIncidents: FactoryIncident[];
  unassigned: number;
  escalated: number;
  containment: FactoryIncident[];
  recovery: FactoryIncident[];
  maintenanceTeams: Array<{ id: string; name: string }>;
}

const SEVERITY_RANK: Record<FactoryAlertSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
const DEFAULT_SLA: Record<FactoryAlertSeverity, number> = { CRITICAL: 60, WARNING: 240, INFO: 1440 };
const ACTIVE_STATUSES: IncidentStatus[] = ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'];
const DEDUP_EVENT_WINDOW_MINUTES = 30;

/**
 * Incident lifecycle on top of the live factory alerts:
 * dedup by fingerprint, SLA + escalation, acknowledge/assign, containment and
 * recovery notes, timeline, impact on orders/delivery/cost, machine
 * connectivity and the crisis board.
 */
export class FactoryIncidentService {
  private db = DatabaseManager.getInstance();
  private ops = new FactoryOperationsService();
  private columnCache = new Map<string, Set<string>>();

  private hasColumn(table: string, column: string): boolean {
    let cols = this.columnCache.get(table);
    if (!cols) {
      try { cols = new Set(this.db.query<{ name: string }>(`PRAGMA table_info(${table})`).map((r) => r.name)); }
      catch { cols = new Set(); }
      this.columnCache.set(table, cols);
    }
    return cols.has(column);
  }

  private safeQuery<T>(sql: string, params: any[] = [], label = 'query'): T[] {
    try { return this.db.query<T>(sql, params); }
    catch (e) { console.warn('[FactoryIncidentService] query failed', label, e); return []; }
  }

  private nowIso(): string { return new Date().toISOString(); }
  private num(v: unknown): number { const n = Number(v); return Number.isFinite(n) ? n : 0; }
  private round2(v: number): number { return Math.round(v * 100) / 100; }

  private resolvePeriod(scope: FactoryOpsScope): { from: string; to: string } {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const to = scope.to || iso(new Date());
    if (scope.from) return { from: scope.from, to };
    const days = Math.min(365, Math.max(1, Math.floor(scope.days ?? 30)));
    return { from: iso(new Date(Date.parse(to) - (days - 1) * 86_400_000)), to };
  }

  private settingsInt(key: string, fallback: number): number {
    const row = this.safeQuery<{ value: string }>('SELECT value FROM system_settings WHERE key = ?', [key], 'sla-setting')[0];
    const n = Number(row?.value);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : fallback;
  }

  public getSlaMinutes(severity: FactoryAlertSeverity): number {
    return this.settingsInt(`factory_sla_${severity.toLowerCase()}_minutes`, DEFAULT_SLA[severity]);
  }

  public setSlaMinutes(severity: FactoryAlertSeverity, minutes: number): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.branches.factory_command_center.manage');
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 60 * 24 * 30) throw new Error('مدة SLA غير صالحة (5 دقائق إلى 30 يومًا).');
    this.db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [`factory_sla_${severity.toLowerCase()}_minutes`, String(Math.round(minutes))]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'تعديل SLA مركز القيادة', module: 'ORGANIZATION', recordId: severity, newValues: JSON.stringify({ minutes }) });
  }

  private fingerprint(alert: FactoryAlert): string {
    const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    return `${alert.siteId}|${alert.category}|${norm(alert.title)}`;
  }

  private addEvent(incidentId: string, kind: string, actor: { id: string; fullName: string } | null, notes?: string | null): void {
    this.db.run(
      `INSERT INTO factory_incident_events (id, incident_id, kind, actor_id, actor_name, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [`fie_${uuidv4().replace(/-/g, '').slice(0, 12)}`, incidentId, kind, actor?.id ?? null, actor?.fullName ?? 'النظام', notes?.trim() || null, this.nowIso()],
    );
  }

  private mapIncident(row: any): FactoryIncident {
    return {
      id: row.id, fingerprint: row.fingerprint, siteId: row.site_id, siteName: row.site_name,
      severity: row.severity, category: row.category, title: row.title, detail: row.detail, href: row.href,
      occurrences: this.num(row.occurrences), lastCount: this.num(row.last_count),
      status: row.status, assignedTo: row.assigned_to, assignedTeam: row.assigned_team,
      acknowledgedAt: row.acknowledged_at, acknowledgedBy: row.acknowledged_by,
      slaMinutes: this.num(row.sla_minutes), slaDueAt: row.sla_due_at, escalatedAt: row.escalated_at,
      containedAt: row.contained_at, containedNotes: row.contained_notes,
      recoveredAt: row.recovered_at, recoveredNotes: row.recovered_notes,
      resolvedAt: row.resolved_at, closedAt: row.closed_at,
      firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at, updatedAt: row.updated_at,
    };
  }

  /**
   * Pull live alerts and reconcile them into incidents.
   * Same fingerprint while open → occurrences++ (events are not lost);
   * a timeline event is only appended once per dedup window to avoid spam.
   */
  public syncFromAlerts(scope: FactoryOpsScope = {}): { created: number; updated: number; alerts: number } {
    AuthService.requireAuth();
    const summaries = this.ops.getPlantSummaries({ ...scope, from: this.resolvePeriod(scope).from, to: this.resolvePeriod(scope).to });
    const alerts = this.ops.getAlerts(summaries);
    const now = this.nowIso();
    let created = 0; let updated = 0;
    for (const alert of alerts) {
      const fp = this.fingerprint(alert);
      const existing = this.db.query<any>(
        `SELECT * FROM factory_incidents WHERE fingerprint = ? AND status IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS')`,
        [fp],
      )[0];
      if (existing) {
        const lastSeen = Date.parse(existing.last_seen_at ?? '');
        const shouldLog = !Number.isFinite(lastSeen) || Date.now() - lastSeen > DEDUP_EVENT_WINDOW_MINUTES * 60_000;
        this.db.run(
          `UPDATE factory_incidents SET occurrences = occurrences + 1, last_count = ?,
                  severity = CASE WHEN ? < CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'WARNING' THEN 1 ELSE 2 END THEN ? ELSE severity END,
                  last_seen_at = ?, detail = ?, updated_at = ?
           WHERE id = ?`,
          [alert.count, SEVERITY_RANK[alert.severity], alert.severity, now, alert.detail, now, existing.id],
        );
        if (shouldLog) this.addEvent(existing.id, 'RECURRED', null, `تكرار الحدث (${alert.count})`);
        updated += 1;
      } else {
        const sla = this.getSlaMinutes(alert.severity);
        const due = new Date(Date.now() + sla * 60_000).toISOString();
        const id = `finc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        this.db.run(
          `INSERT INTO factory_incidents (id, fingerprint, site_id, site_name, severity, category, title, detail, href,
                                          occurrences, last_count, status, sla_minutes, sla_due_at, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'OPEN', ?, ?, ?, ?)`,
          [id, fp, alert.siteId, alert.siteName, alert.severity, alert.category, alert.title, alert.detail, alert.href,
            alert.count, sla, due, now, now],
        );
        this.addEvent(id, 'DETECTED', null, `اكتشاف أولي · ${alert.detail}`);
        created += 1;
      }
    }
    this.escalateOverdue();
    return { created, updated, alerts: alerts.length };
  }

  /** Auto-escalation: any active incident past its SLA due time is flagged once. */
  public escalateOverdue(): FactoryIncident[] {
    const now = this.nowIso();
    const overdue = this.safeQuery<any>(
      `SELECT * FROM factory_incidents
       WHERE status IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS')
         AND sla_due_at IS NOT NULL AND sla_due_at < ? AND escalated_at IS NULL`,
      [now], 'overdue',
    );
    for (const row of overdue) {
      this.db.run(`UPDATE factory_incidents SET escalated_at = ?, updated_at = ? WHERE id = ?`, [now, now, row.id]);
      this.addEvent(row.id, 'ESCALATED', null, 'تجاوز زمن SLA — تصعيد تلقائي إلى مدير العمليات');
    }
    return overdue.map((row) => this.mapIncident({ ...row, escalated_at: now }));
  }

  public getIncident(id: string): FactoryIncident | null {
    AuthService.requireAuth();
    const row = this.db.query<any>('SELECT * FROM factory_incidents WHERE id = ?', [id])[0];
    return row ? this.mapIncident(row) : null;
  }

  /** Incidents sorted by severity, then SLA urgency, then age. */
  public listIncidents(filters: IncidentFilters = {}): FactoryIncident[] {
    AuthService.requireAuth();
    const conditions: string[] = [];
    const params: any[] = [];
    if (filters.siteId) { conditions.push('site_id = ?'); params.push(filters.siteId); }
    if (filters.severity) { conditions.push('severity = ?'); params.push(filters.severity); }
    if (filters.category) { conditions.push('category = ?'); params.push(filters.category); }
    if (filters.status === 'ACTIVE') conditions.push(`status IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS')`);
    else if (filters.status) { conditions.push('status = ?'); params.push(filters.status); }
    if (filters.assignedTo) { conditions.push('(assigned_to = ? OR assigned_team = ?)'); params.push(filters.assignedTo, filters.assignedTo); }
    if (filters.minAgeHours && filters.minAgeHours > 0) {
      conditions.push('first_seen_at <= ?');
      params.push(new Date(Date.now() - filters.minAgeHours * 3_600_000).toISOString());
    }
    if (filters.search?.trim()) {
      const term = `%${filters.search.trim()}%`;
      conditions.push('(title LIKE ? OR detail LIKE ? OR site_name LIKE ? OR assigned_to LIKE ?)');
      params.push(term, term, term, term);
    }
    const rows = this.safeQuery<any>(
      `SELECT * FROM factory_incidents ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'WARNING' THEN 1 ELSE 2 END,
                CASE WHEN status IN ('RESOLVED','CLOSED') THEN 1 ELSE 0 END,
                COALESCE(sla_due_at, '9999') ASC, last_seen_at DESC
       LIMIT 500`,
      params, 'incidents',
    );
    return rows.map((row) => this.mapIncident(row));
  }

  private requireManageActor() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.branches.factory_command_center.manage');
    return actor;
  }

  public acknowledge(id: string, input: { assignedTo?: string | null; assignedTeam?: string | null; notes?: string | null } = {}): FactoryIncident {
    const actor = this.requireManageActor();
    const incident = this.getIncident(id);
    if (!incident) throw new Error('الحادث غير موجود.');
    if (!ACTIVE_STATUSES.includes(incident.status)) throw new Error('لا يمكن إقرار حادث منتهٍ — أعد فتحه أولًا.');
    const now = this.nowIso();
    this.db.run(
      `UPDATE factory_incidents SET status = CASE WHEN status = 'OPEN' THEN 'ACKNOWLEDGED' ELSE status END,
              acknowledged_at = COALESCE(acknowledged_at, ?), acknowledged_by = COALESCE(acknowledged_by, ?),
              assigned_to = COALESCE(?, assigned_to), assigned_team = COALESCE(?, assigned_team), updated_at = ?
       WHERE id = ?`,
      [now, actor.fullName, input.assignedTo?.trim() || null, input.assignedTeam?.trim() || null, now, id],
    );
    this.addEvent(id, 'ACKNOWLEDGED', actor, [input.assignedTo ? `إسناد إلى ${input.assignedTo}` : null, input.assignedTeam ? `فريق ${input.assignedTeam}` : null, input.notes].filter(Boolean).join(' · ') || 'تم الإقرار');
    return this.getIncident(id)!;
  }

  public assign(id: string, input: { assignedTo?: string | null; assignedTeam?: string | null; notes?: string | null }): FactoryIncident {
    const actor = this.requireManageActor();
    const incident = this.getIncident(id);
    if (!incident) throw new Error('الحادث غير موجود.');
    if (!input.assignedTo?.trim() && !input.assignedTeam?.trim()) throw new Error('حدد شخصًا أو فريقًا للإسناد.');
    this.db.run(
      `UPDATE factory_incidents SET assigned_to = ?, assigned_team = ?, updated_at = ? WHERE id = ?`,
      [input.assignedTo?.trim() || null, input.assignedTeam?.trim() || null, this.nowIso(), id],
    );
    this.addEvent(id, 'ASSIGNED', actor, [input.assignedTo ? `مسؤول: ${input.assignedTo}` : null, input.assignedTeam ? `فريق: ${input.assignedTeam}` : null, input.notes].filter(Boolean).join(' · '));
    return this.getIncident(id)!;
  }

  public startContainment(id: string, notes: string): FactoryIncident {
    const actor = this.requireManageActor();
    const incident = this.getIncident(id);
    if (!incident) throw new Error('الحادث غير موجود.');
    if (!ACTIVE_STATUSES.includes(incident.status)) throw new Error('لا يمكن بدء احتواء لحادث منتهٍ.');
    if (!notes?.trim()) throw new Error('اكتب إجراء الاحتواء المتّخذ.');
    const now = this.nowIso();
    this.db.run(
      `UPDATE factory_incidents SET status = 'IN_PROGRESS', contained_at = COALESCE(contained_at, ?), contained_notes = ?, updated_at = ? WHERE id = ?`,
      [now, notes.trim(), now, id],
    );
    this.addEvent(id, 'CONTAINED', actor, notes.trim());
    return this.getIncident(id)!;
  }

  public recordRecovery(id: string, notes: string): FactoryIncident {
    const actor = this.requireManageActor();
    const incident = this.getIncident(id);
    if (!incident) throw new Error('الحادث غير موجود.');
    if (!notes?.trim()) throw new Error('اكتب إجراء التعافي المتّخذ.');
    const now = this.nowIso();
    this.db.run(
      `UPDATE factory_incidents SET recovered_at = ?, recovered_notes = ?, updated_at = ? WHERE id = ?`,
      [now, notes.trim(), now, id],
    );
    this.addEvent(id, 'RECOVERED', actor, notes.trim());
    return this.getIncident(id)!;
  }

  public resolve(id: string, notes?: string): FactoryIncident {
    const actor = this.requireManageActor();
    const incident = this.getIncident(id);
    if (!incident) throw new Error('الحادث غير موجود.');
    if (incident.status === 'CLOSED') throw new Error('الحادث مغلق.');
    const now = this.nowIso();
    this.db.run(`UPDATE factory_incidents SET status = 'RESOLVED', resolved_at = COALESCE(resolved_at, ?), updated_at = ? WHERE id = ?`, [now, now, id]);
    this.addEvent(id, 'RESOLVED', actor, notes);
    return this.getIncident(id)!;
  }

  public close(id: string, notes?: string): FactoryIncident {
    const actor = this.requireManageActor();
    const incident = this.getIncident(id);
    if (!incident) throw new Error('الحادث غير موجود.');
    if (incident.status !== 'RESOLVED') throw new Error('لا يُغلق الحادث قبل حله.');
    const now = this.nowIso();
    this.db.run(`UPDATE factory_incidents SET status = 'CLOSED', closed_at = ?, updated_at = ? WHERE id = ?`, [now, now, id]);
    this.addEvent(id, 'CLOSED', actor, notes);
    return this.getIncident(id)!;
  }

  public reopen(id: string, notes?: string): FactoryIncident {
    const actor = this.requireManageActor();
    const incident = this.getIncident(id);
    if (!incident) throw new Error('الحادث غير موجود.');
    if (incident.status !== 'RESOLVED' && incident.status !== 'CLOSED') throw new Error('الحادث مفتوح بالفعل.');
    const now = this.nowIso();
    this.db.run(
      `UPDATE factory_incidents SET status = 'OPEN', resolved_at = NULL, closed_at = NULL, escalated_at = NULL,
              sla_due_at = ?, updated_at = ? WHERE id = ?`,
      [new Date(Date.now() + incident.slaMinutes * 60_000).toISOString(), now, id],
    );
    this.addEvent(id, 'REOPENED', actor, notes);
    return this.getIncident(id)!;
  }

  public getTimeline(incidentId: string): IncidentTimelineEvent[] {
    AuthService.requireAuth();
    return this.safeQuery<any>(
      `SELECT id, incident_id AS incidentId, kind, actor_id AS actorId, actor_name AS actorName, notes, created_at AS createdAt
       FROM factory_incident_events WHERE incident_id = ? ORDER BY created_at, rowid`,
      [incidentId], 'timeline',
    ).map((r) => ({ ...r, notes: r.notes ?? null }));
  }

  public getSlaMetrics(scope: FactoryOpsScope = {}): SlaMetrics {
    AuthService.requireAuth();
    const period = this.resolvePeriod(scope);
    const rows = this.safeQuery<any>(
      `SELECT * FROM factory_incidents WHERE substr(first_seen_at, 1, 10) BETWEEN ? AND ?`,
      [period.from, period.to], 'sla-metrics',
    ).map((row) => this.mapIncident(row));
    const active = rows.filter((r) => ACTIVE_STATUSES.includes(r.status));
    const now = Date.now();
    const overdue = active.filter((r) => r.slaDueAt && Date.parse(r.slaDueAt) < now);
    const responseTimes = rows.filter((r) => r.acknowledgedAt).map((r) => (Date.parse(r.acknowledgedAt!) - Date.parse(r.firstSeenAt)) / 60_000).filter((n) => n >= 0);
    const closeTimes = rows.filter((r) => r.resolvedAt || r.closedAt).map((r) => (Date.parse((r.closedAt ?? r.resolvedAt)!) - Date.parse(r.firstSeenAt)) / 60_000).filter((n) => n >= 0);
    const avg = (arr: number[]) => arr.length ? this.round2(arr.reduce((a, b) => a + b, 0) / arr.length) : null;
    const bySeverity = (['CRITICAL', 'WARNING', 'INFO'] as FactoryAlertSeverity[]).map((severity) => ({
      severity,
      open: active.filter((r) => r.severity === severity).length,
      overdue: overdue.filter((r) => r.severity === severity).length,
    }));
    const owners = new Map<string, { open: number; overdue: number }>();
    for (const row of active) {
      const owner = row.assignedTo || row.assignedTeam || 'غير مسند';
      const bucket = owners.get(owner) ?? { open: 0, overdue: 0 };
      bucket.open += 1;
      if (row.slaDueAt && Date.parse(row.slaDueAt) < now) bucket.overdue += 1;
      owners.set(owner, bucket);
    }
    return {
      open: active.length,
      acknowledged: rows.filter((r) => r.acknowledgedAt).length,
      inProgress: rows.filter((r) => r.status === 'IN_PROGRESS').length,
      resolved: rows.filter((r) => r.status === 'RESOLVED' || r.status === 'CLOSED').length,
      escalated: rows.filter((r) => r.escalatedAt).length,
      overdue: overdue.length,
      avgResponseMinutes: avg(responseTimes),
      avgCloseMinutes: avg(closeTimes),
      bySeverity,
      byOwner: [...owners.entries()].map(([owner, v]) => ({ owner, ...v })).sort((a, b) => b.overdue - a.overdue || b.open - a.open),
    };
  }

  /** Production impact of an incident: affected line/machines/orders, delivery risk and cost exposure. */
  public getImpact(incident: FactoryIncident): IncidentImpact {
    AuthService.requireAuth();
    const site = this.safeQuery<{ branchId: string | null }>('SELECT branch_id AS branchId FROM sites WHERE id = ?', [incident.siteId], 'impact-site')[0];
    if (!site) return { lineName: null, machineNames: [], affectedOrders: [], plannedQty: 0, lateOrders: 0, costExposure: 0, deliveryRisk: 'LOW' };
    const orderScope = site.branchId
      ? { clause: `(o.site_id = ? OR (o.site_id IS NULL AND o.branch_id = ?))`, params: [incident.siteId, site.branchId] }
      : { clause: `o.site_id = ?`, params: [incident.siteId] };

    // Machines/line involved: open breakdowns or stopped machines on this site.
    const wcScope = site.branchId
      ? { clause: `(wc.site_id = ? OR (wc.site_id IS NULL AND wc.branch_id = ?))`, params: [incident.siteId, site.branchId] }
      : { clause: `wc.site_id = ?`, params: [incident.siteId] };
    const machines = this.safeQuery<any>(
      `SELECT a.name, wc.production_line_id AS lineId, pl.name AS lineName
       FROM cmms_assets a JOIN work_centers wc ON wc.id = a.work_center_id
       LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
       WHERE ${wcScope.clause} AND (a.status IN ('MAINTENANCE','OUT_OF_SERVICE')
         OR EXISTS (SELECT 1 FROM cmms_breakdowns b WHERE b.work_center_id = wc.id AND b.status IN ('OPEN','ASSIGNED','IN_PROGRESS')))
       LIMIT 20`,
      wcScope.params, 'impact-machines',
    );
    const lineIds = [...new Set(machines.map((m) => m.lineId).filter(Boolean))];
    const lineClause = lineIds.length
      ? ` AND EXISTS (SELECT 1 FROM production_order_operations op JOIN work_centers w ON w.id = op.work_center_id
                      WHERE op.order_id = o.id AND w.production_line_id IN (${lineIds.map(() => '?').join(', ')}))`
      : '';
    const orders = this.safeQuery<any>(
      `SELECT o.id, o.order_number AS orderNumber, p.name AS productName, o.quantity, o.due_date AS dueDate, o.status
       FROM production_orders o LEFT JOIN products p ON p.id = o.product_id
       WHERE ${orderScope.clause} AND o.status NOT IN ('COMPLETED','CANCELLED')${lineClause}
       ORDER BY o.due_date IS NULL, o.due_date LIMIT 50`,
      [...orderScope.params, ...lineIds], 'impact-orders',
    );
    const today = new Date().toISOString().slice(0, 10);
    const lateOrders = orders.filter((o) => o.dueDate && o.dueDate < today).length;
    const ids = orders.map((o) => o.id);
    const costExposure = ids.length
      ? this.round2(this.num(this.safeQuery<{ v: number }>(
          `SELECT COALESCE(SUM(m.planned_qty * (pr.cost_price / 100.0)), 0) AS v
           FROM production_order_materials m JOIN products pr ON pr.id = m.product_id
           WHERE m.order_id IN (${ids.map(() => '?').join(', ')}) AND m.status != 'CANCELLED'`,
          ids, 'impact-cost',
        )[0]?.v))
      : 0;
    const plannedQty = orders.reduce((t, o) => t + this.num(o.quantity), 0);
    const deliveryRisk: IncidentImpact['deliveryRisk'] =
      lateOrders > 0 || incident.severity === 'CRITICAL' ? 'HIGH' : orders.length > 0 ? 'MEDIUM' : 'LOW';
    return {
      lineName: machines.find((m) => m.lineName)?.lineName ?? null,
      machineNames: machines.map((m) => m.name),
      affectedOrders: orders.map((o) => ({ id: o.id, orderNumber: o.orderNumber, productName: o.productName ?? null, quantity: this.num(o.quantity), dueDate: o.dueDate ?? null, status: o.status })),
      plannedQty,
      lateOrders,
      costExposure,
      deliveryRisk,
    };
  }

  /** Machines whose telemetry stopped arriving (offline or stale readings). */
  public getMachineConnectivity(scope: FactoryOpsScope = {}, staleAfterMinutes = 15): { rows: MachineConnectivityRow[]; offline: number; stale: number } {
    AuthService.requireAuth();
    const summaries: FactoryPlantSummary[] = this.ops.getPlantSummaries(scope);
    const rows: MachineConnectivityRow[] = [];
    const now = Date.now();
    for (const site of summaries) {
      const wcScope = site.branchId
        ? { clause: `(wc.site_id = ? OR (wc.site_id IS NULL AND wc.branch_id = ?))`, params: [site.siteId, site.branchId] }
        : { clause: `wc.site_id = ?`, params: [site.siteId] };
      const hasStates = this.hasColumn('machine_live_states', 'last_seen_at');
      const hasTelemetry = this.hasColumn('machine_telemetry_events', 'received_at');
      const data = this.safeQuery<any>(
        `SELECT wc.id AS workCenterId, wc.name, wc.code, pl.name AS lineName,
                ${hasStates ? `mls.status AS machineStatus, mls.last_seen_at AS lastSeenAt` : `NULL AS machineStatus, NULL AS lastSeenAt`},
                ${hasTelemetry ? `(SELECT MAX(te.received_at) FROM machine_telemetry_events te WHERE te.work_center_id = wc.id) AS lastTelemetryAt` : `NULL AS lastTelemetryAt`}
         FROM work_centers wc
         LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
         ${hasStates ? `LEFT JOIN machine_live_states mls ON mls.work_center_id = wc.id` : ''}
         WHERE ${wcScope.clause} AND wc.is_active = 1 AND wc.controller_ref IS NOT NULL
         ORDER BY pl.name, wc.code
         LIMIT 500`,
        wcScope.params, 'connectivity',
      );
      for (const r of data) {
        const lastSeen = r.lastSeenAt ?? null;
        const minutesSince = lastSeen ? Math.round((now - Date.parse(lastSeen)) / 60_000) : null;
        const telemetryDelay = r.lastTelemetryAt ? Math.round((now - Date.parse(r.lastTelemetryAt)) / 60_000) : null;
        rows.push({
          workCenterId: r.workCenterId, name: r.name, code: r.code ?? null, lineName: r.lineName ?? null,
          machineStatus: r.machineStatus ?? null, lastSeenAt: lastSeen, minutesSince,
          stale: r.machineStatus === 'OFFLINE' || (minutesSince !== null && minutesSince > staleAfterMinutes),
          telemetryDelayMinutes: telemetryDelay,
        });
      }
    }
    return { rows, offline: rows.filter((r) => r.machineStatus === 'OFFLINE').length, stale: rows.filter((r) => r.stale).length };
  }

  /** Crisis mode: affected plants, unassigned critical incidents, teams, containment and recovery in one view. */
  public getCrisisBoard(scope: FactoryOpsScope = {}): CrisisBoard {
    AuthService.requireAuth();
    const summaries = this.ops.getPlantSummaries(scope);
    const active = this.listIncidents({ status: 'ACTIVE' });
    const siteIds = new Set(summaries.map((s) => s.siteId));
    const scoped = active.filter((incident) => siteIds.has(incident.siteId));
    const affected = summaries.map((site) => {
      const own = scoped.filter((i) => i.siteId === site.siteId);
      return { siteId: site.siteId, name: site.name, critical: own.filter((i) => i.severity === 'CRITICAL').length, total: own.length };
    }).filter((s) => s.total > 0).sort((a, b) => b.critical - a.critical || b.total - a.total);
    const teams = this.safeQuery<{ id: string; name: string }>(
      `SELECT e.id, e.full_name AS name FROM employees e
       WHERE e.status != 'SUSPENDED' AND (e.department_id IN (SELECT id FROM departments WHERE name LIKE '%صيانة%' OR name LIKE '%Maintenance%')
         OR e.job_title LIKE '%فني%' OR e.job_title LIKE '%صيانة%' OR e.job_title LIKE '%Technician%')
       ORDER BY e.full_name LIMIT 100`, [], 'crisis-teams',
    );
    return {
      affectedPlants: affected,
      criticalIncidents: scoped.filter((i) => i.severity === 'CRITICAL' && ACTIVE_STATUSES.includes(i.status)),
      unassigned: scoped.filter((i) => !i.assignedTo && !i.assignedTeam).length,
      escalated: scoped.filter((i) => i.escalatedAt).length,
      containment: scoped.filter((i) => i.status === 'IN_PROGRESS'),
      recovery: scoped.filter((i) => i.recoveredAt && i.status !== 'CLOSED'),
      maintenanceTeams: teams,
    };
  }
}
