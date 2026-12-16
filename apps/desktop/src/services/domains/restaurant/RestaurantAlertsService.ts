import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { RestaurantPrintFailureService } from './RestaurantPrintFailureService';
import { RestaurantSupplierContractService } from './RestaurantSupplierContractService';
import { localDateString } from '../../../utils/shared/date';
import { isActivityPathHidden } from '../../../config/activityPageVisibility';
import { ExpiryService } from '../inventory/ExpiryService';
import { PurchaseRequestService } from '../purchases/PurchaseRequestService';
import { MenuEngineeringService } from './MenuEngineeringService';
import { RestaurantFoodCostService } from './RestaurantFoodCostService';
import { RestaurantDashboardLiveService } from './RestaurantDashboardLiveService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { RestaurantReportsService } from './RestaurantReportsService';
import { RestaurantService } from './RestaurantService';
import { RestaurantHaccpService } from './RestaurantHaccpService';
import { RestaurantEquipmentService } from './RestaurantEquipmentService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import type { RestaurantReportFilters } from './reportFilters';
import { buildConnectivityAlerts, readConnectivityTraces, type ConnectivityTrace } from '../../shared/connectivityTrace';

/** Five levels; WARNING is kept as a legacy alias of MEDIUM for older callers. */
export type AlertSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'WARNING' | 'LOW' | 'INFO';
export type AlertChannel = 'IN_APP' | 'PUSH' | 'EMAIL';

export interface DashboardAlert {
  id: string;
  severity: AlertSeverity;
  title: string;
  detail: string;
  /** Functional owner of the follow-up, not a named person. */
  owner: string;
  actionLabel: string;
  actionPath: string;
  category?: string;
  slaDueAt?: string | null;
}
export interface AlertRule {
  alertKey: string; branchId: string; severity: AlertSeverity | null; enabled: boolean;
  slaMinutes: number | null; escalateAfterMinutes: number | null; escalateTo: string | null;
  channels: AlertChannel[]; cooldownMinutes: number;
}
export interface AlertStats {
  openBySeverity: Record<string, number>;
  avgResolutionMinutes: number | null;
  avgAckMinutes: number | null;
  slaBreaches: number;
  closedCount: number;
  recurring: { alertKey: string; occurrences: number; reopens: number }[];
}

export type AlertLifecycleStatus = 'OPEN' | 'ACKNOWLEDGED' | 'CLOSED';
export interface AlertState {
  alertKey: string;
  status: AlertLifecycleStatus;
  assigneeId: string | null;
  assigneeName: string | null;
  firstSeenAt: string;
  closedAt: string | null;
  closeNote: string | null;
  severity?: string | null;
  acknowledgedAt?: string | null;
  acknowledgedBy?: string | null;
  lastSeenAt?: string | null;
  occurrenceCount?: number;
  escalationLevel?: number;
  escalatedAt?: string | null;
  slaDueAt?: string | null;
  lastNotifiedAt?: string | null;
  notificationCount?: number;
  closeOutcome?: string | null;
}
export interface AlertLogEntry {
  id: string; alertKey: string; action: 'FIRST_SEEN' | 'ACKNOWLEDGE' | 'ASSIGN' | 'CLOSE' | 'REOPEN';
  note: string | null; assigneeName: string | null; actorName: string | null; createdAt: string;
}

export interface AlertScanOptions {
  dateFrom?: string;
  dateTo?: string;
  filters?: RestaurantReportFilters;
  /** Whether the viewer may create purchase requests (changes the stock action). */
  canPurchase?: boolean;
  /** LAN devices as seen by this machine when it is the Host; null/undefined when unavailable. */
  lanDevices?: Array<{ name: string; deviceCode: string; lastSeenAt: string | null; online: boolean }> | null;
  /** Outbound connectivity traces (central/sync). Defaults to the Electron bridge ring. */
  connectivityTraces?: ConnectivityTrace[] | null;
}

export interface AlertScan {
  alerts: DashboardAlert[];
  scannedAt: string;
  /** Sources that could not be read for this user (missing permission or module). */
  unavailable: string[];
}

const SEVERITY_RANK: Record<AlertSeverity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, WARNING: 2, LOW: 3, INFO: 4 };
export const DEFAULT_SLA_MINUTES: Record<AlertSeverity, number> = { CRITICAL: 30, HIGH: 120, MEDIUM: 480, WARNING: 480, LOW: 1440, INFO: 4320 };
export const normalizeSeverity = (s: string): AlertSeverity => (s === 'WARNING' ? 'MEDIUM' : (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'].includes(s) ? s as AlertSeverity : 'MEDIUM'));
const major2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString('ar-EG');

/**
 * Single source of truth for restaurant alerts. The home dashboard and the
 * alerts center both call it, so the two screens can never disagree.
 * Every source is read independently: a missing permission only removes the
 * alerts that depend on it and is reported in `unavailable`.
 */
export class RestaurantAlertsService {
  private service = new RestaurantService();
  private reports = new RestaurantReportsService();
  private live = new RestaurantDashboardLiveService();
  private menu = new MenuEngineeringService();
  private expiry = new ExpiryService();
  private requests = new PurchaseRequestService();
  private recipes = new RestaurantRecipeService();
  private foodCost = new RestaurantFoodCostService();

  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private branchKey(actor: Parameters<BranchAccessService['getCurrentBranchId']>[0]): string {
    return this.branchAccess.getCurrentBranchId(actor) ?? '';
  }

  private logAction(alertKey: string, branch: string, action: AlertLogEntry['action'], actorId: string | null, extra: { note?: string | null; assigneeId?: string | null } = {}): void {
    this.db.run(
      `INSERT INTO restaurant_alert_log (id, alert_key, branch_id, action, note, assignee_id, actor_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [`ral_${uuidv4().replace(/-/g, '').slice(0, 12)}`, alertKey, branch, action, extra.note?.trim() || null, extra.assigneeId ?? null, actorId]
    );
  }

  /**
   * Records the alerts currently firing: first sighting creates an OPEN state, and an alert that was
   * closed on a previous day but still fires is reopened. Returns the state of every given key.
   */
  public syncStates(alertKeys: string[], alerts?: DashboardAlert[]): Record<string, AlertState> {
    const actor = this.requirePermission('restaurant.view');
    const branch = this.branchKey(actor);
    const today = localDateString(new Date());
    const byId = new Map((alerts ?? []).map((a) => [a.id, a]));
    const rules = this.getRulesMap(branch);
    for (const key of alertKeys) {
      const alert = byId.get(key);
      const sev = alert ? normalizeSeverity(String(rules.get(key)?.severity ?? alert.severity)) : null;
      const slaMin = rules.get(key)?.slaMinutes ?? (sev ? DEFAULT_SLA_MINUTES[sev] : null);
      const slaDue = slaMin ? new Date(Date.now() + slaMin * 60000).toISOString() : null;
      const cur = this.db.query<any>(`SELECT status, closed_at AS closedAt FROM restaurant_alert_states WHERE alert_key = ? AND branch_id = ?`, [key, branch])[0];
      if (!cur) {
        this.db.run(`INSERT INTO restaurant_alert_states (alert_key, branch_id, severity, sla_due_at, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`, [key, branch, sev, slaDue]);
        this.logAction(key, branch, 'FIRST_SEEN', null);
      } else if (cur.status === 'CLOSED' && cur.closedAt && String(cur.closedAt).slice(0, 10) < today) {
        this.db.run(`UPDATE restaurant_alert_states SET status = 'OPEN', closed_at = NULL, closed_by = NULL, close_note = NULL, close_outcome = NULL, first_seen_at = CURRENT_TIMESTAMP, last_seen_at = CURRENT_TIMESTAMP, severity = COALESCE(?, severity), sla_due_at = COALESCE(?, sla_due_at), occurrence_count = occurrence_count + 1, escalation_level = 0, escalated_at = NULL WHERE alert_key = ? AND branch_id = ?`, [sev, slaDue, key, branch]);
        this.logAction(key, branch, 'REOPEN', null, { note: 'ما زال الشرط قائمًا بعد الإغلاق' });
      } else if (cur.status !== 'CLOSED') {
        // Same problem still firing: count the occurrence instead of creating a duplicate (dedupe).
        this.db.run(`UPDATE restaurant_alert_states SET last_seen_at = CURRENT_TIMESTAMP, occurrence_count = occurrence_count + 1, severity = COALESCE(?, severity) WHERE alert_key = ? AND branch_id = ?`, [sev, key, branch]);
      }
    }
    return this.getStates();
  }

  public getStates(): Record<string, AlertState> {
    const actor = this.requirePermission('restaurant.view');
    const rows = this.db.query<any>(
      `SELECT s.alert_key AS alertKey, s.status, s.assignee_id AS assigneeId, u.full_name AS assigneeName,
              s.first_seen_at AS firstSeenAt, s.closed_at AS closedAt, s.close_note AS closeNote,
              s.severity, s.acknowledged_at AS acknowledgedAt, s.acknowledged_by AS acknowledgedBy,
              s.last_seen_at AS lastSeenAt, COALESCE(s.occurrence_count,1) AS occurrenceCount,
              COALESCE(s.escalation_level,0) AS escalationLevel, s.escalated_at AS escalatedAt, s.sla_due_at AS slaDueAt,
              s.last_notified_at AS lastNotifiedAt, COALESCE(s.notification_count,0) AS notificationCount, s.close_outcome AS closeOutcome
       FROM restaurant_alert_states s LEFT JOIN users u ON u.id = s.assignee_id WHERE s.branch_id = ?`, [this.branchKey(actor)]);
    return Object.fromEntries(rows.map((r) => [r.alertKey, r as AlertState]));
  }

  private requireState(alertKey: string, branch: string): AlertState {
    const s = this.getStates()[alertKey];
    if (!s) throw new Error('التنبيه غير مسجل بعد؛ حدّث الصفحة.');
    return s;
  }

  public acknowledge(alertKey: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    const s = this.requireState(alertKey, branch);
    if (s.status === 'CLOSED') throw new Error('التنبيه مغلق.');
    this.db.run(`UPDATE restaurant_alert_states SET status = 'ACKNOWLEDGED', acknowledged_at = CURRENT_TIMESTAMP, acknowledged_by = ? WHERE alert_key = ? AND branch_id = ?`, [actor.id, alertKey, branch]);
    this.logAction(alertKey, branch, 'ACKNOWLEDGE', actor.id);
  }

  public assign(alertKey: string, userId: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    const s = this.requireState(alertKey, branch);
    if (s.status === 'CLOSED') throw new Error('التنبيه مغلق.');
    const user = this.db.query<{ id: string }>(`SELECT id FROM users WHERE id = ? AND is_active = 1`, [userId])[0];
    if (!user) throw new Error('المستخدم غير موجود أو غير نشط.');
    this.db.run(`UPDATE restaurant_alert_states SET assignee_id = ?, status = 'ACKNOWLEDGED' WHERE alert_key = ? AND branch_id = ?`, [userId, alertKey, branch]);
    this.logAction(alertKey, branch, 'ASSIGN', actor.id, { assigneeId: userId });
  }

  /** Closing needs a handling note (cause) and documented outcome; the alert returns the next day if the condition still holds. */
  public close(alertKey: string, note: string, outcome?: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    const s = this.requireState(alertKey, branch);
    if (s.status === 'CLOSED') throw new Error('التنبيه مغلق بالفعل.');
    if (!note?.trim()) throw new Error('اكتب سبب التنبيه وما تم لمعالجته.');
    this.db.run(`UPDATE restaurant_alert_states SET status = 'CLOSED', closed_at = CURRENT_TIMESTAMP, closed_by = ?, close_note = ?, close_outcome = ? WHERE alert_key = ? AND branch_id = ?`, [actor.id, note.trim(), outcome?.trim() || null, alertKey, branch]);
    this.logAction(alertKey, branch, 'CLOSE', actor.id, { note });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'إغلاق تنبيه مطعم', module: 'RESTAURANT', recordId: alertKey, newValues: JSON.stringify({ note: note.trim() }), source: 'RESTAURANT' });
  }

  public getLog(alertKey?: string, limit = 100): AlertLogEntry[] {
    const actor = this.requirePermission('restaurant.view');
    const params: unknown[] = [this.branchKey(actor)];
    let extra = '';
    if (alertKey) { extra = ' AND l.alert_key = ?'; params.push(alertKey); }
    return this.db.query<AlertLogEntry>(
      `SELECT l.id, l.alert_key AS alertKey, l.action, l.note, a.full_name AS assigneeName, u.full_name AS actorName, l.created_at AS createdAt
       FROM restaurant_alert_log l LEFT JOIN users u ON u.id = l.actor_id LEFT JOIN users a ON a.id = l.assignee_id
       WHERE l.branch_id = ?${extra} ORDER BY l.created_at DESC, l.rowid DESC LIMIT ${Math.min(Math.max(limit, 1), 500)}`, params);
  }

  public getAssignableUsers(): Array<{ id: string; fullName: string }> {
    this.requirePermission('restaurant.view');
    return this.db.query(`SELECT id, full_name AS fullName FROM users WHERE is_active = 1 ORDER BY full_name`);
  }

  /** SQLite CURRENT_TIMESTAMP is UTC 'YYYY-MM-DD HH:MM:SS' — parse it as UTC, not local time. */
  static dbTime(s: string): number {
    const str = String(s);
    return new Date(str.includes('T') ? str : `${str.replace(' ', 'T')}Z`).getTime();
  }

  // ── Customizable rules, escalation, notifications, stats ────────────────────
  private getRulesMap(branch: string): Map<string, AlertRule> {
    const rows = this.db.query<any>(`SELECT alert_key AS alertKey, branch_id AS branchId, severity, enabled, sla_minutes AS slaMinutes, escalate_after_minutes AS escalateAfterMinutes, escalate_to AS escalateTo, channels_json AS channelsJson, cooldown_minutes AS cooldownMinutes FROM restaurant_alert_rules WHERE branch_id IN (?, '')`, [branch]);
    const map = new Map<string, AlertRule>();
    for (const r of rows) map.set(r.alertKey, { alertKey: r.alertKey, branchId: r.branchId, severity: r.severity ? normalizeSeverity(r.severity) : null, enabled: Number(r.enabled) === 1, slaMinutes: r.slaMinutes === null ? null : Number(r.slaMinutes), escalateAfterMinutes: r.escalateAfterMinutes === null ? null : Number(r.escalateAfterMinutes), escalateTo: r.escalateTo, channels: JSON.parse(r.channelsJson || '["IN_APP"]'), cooldownMinutes: Number(r.cooldownMinutes ?? 60) });
    return map;
  }

  public getRules(): AlertRule[] {
    const actor = this.requirePermission('restaurant.view');
    return [...this.getRulesMap(this.branchKey(actor)).values()];
  }

  public saveRule(input: { alertKey: string; severity?: AlertSeverity | null; enabled?: boolean; slaMinutes?: number | null; escalateAfterMinutes?: number | null; escalateTo?: string | null; channels?: AlertChannel[]; cooldownMinutes?: number }): AlertRule {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    if (!input.alertKey?.trim()) throw new Error('مفتاح التنبيه مطلوب.');
    if (input.slaMinutes != null && input.slaMinutes < 0) throw new Error('مهلة SLA غير صالحة.');
    const channels = (input.channels ?? ['IN_APP']).filter((c) => ['IN_APP', 'PUSH', 'EMAIL'].includes(c));
    this.db.run(`INSERT INTO restaurant_alert_rules (alert_key, branch_id, severity, enabled, sla_minutes, escalate_after_minutes, escalate_to, channels_json, cooldown_minutes, updated_by, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(alert_key) DO UPDATE SET severity=excluded.severity, enabled=excluded.enabled, sla_minutes=excluded.sla_minutes, escalate_after_minutes=excluded.escalate_after_minutes, escalate_to=excluded.escalate_to, channels_json=excluded.channels_json, cooldown_minutes=excluded.cooldown_minutes, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
      [input.alertKey.trim(), branch, input.severity ? normalizeSeverity(input.severity) : null, input.enabled === false ? 0 : 1, input.slaMinutes ?? null, input.escalateAfterMinutes ?? null, input.escalateTo?.trim() || null, JSON.stringify(channels.length ? channels : ['IN_APP']), input.cooldownMinutes ?? 60, actor.id]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'تخصيص قاعدة تنبيه مطعم', module: 'RESTAURANT', recordId: input.alertKey, newValues: JSON.stringify({ severity: input.severity ?? null, slaMinutes: input.slaMinutes ?? null, channels } ), source: 'RESTAURANT' });
    return this.getRules().find((r) => r.alertKey === input.alertKey.trim())!;
  }

  /** Apply rules to scanned alerts: disabled rules suppress, severity overrides, SLA due attached. */
  public applyRules(alerts: DashboardAlert[]): DashboardAlert[] {
    const actor = this.requirePermission('restaurant.view');
    const rules = this.getRulesMap(this.branchKey(actor));
    return alerts.filter((a) => rules.get(a.id)?.enabled !== false).map((a) => {
      const rule = rules.get(a.id);
      const severity = rule?.severity ?? normalizeSeverity(a.severity);
      const slaMin = rule?.slaMinutes ?? DEFAULT_SLA_MINUTES[severity];
      return { ...a, severity, slaDueAt: a.slaDueAt ?? new Date(Date.now() + slaMin * 60000).toISOString() };
    }).sort((x, y) => SEVERITY_RANK[x.severity] - SEVERITY_RANK[y.severity]);
  }

  public escalateAlert(alertKey: string, toUserId?: string, note?: string): void {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    const s = this.requireState(alertKey, branch);
    if (s.status === 'CLOSED') throw new Error('التنبيه مغلق.');
    let target = toUserId || null;
    if (!target) {
      const rule = this.getRulesMap(branch).get(alertKey);
      if (rule?.escalateTo && this.db.query(`SELECT id FROM users WHERE id=? AND is_active=1`, [rule.escalateTo]).length) target = rule.escalateTo;
    }
    if (!target) {
      const mgr = this.db.query<any>(`SELECT u.id FROM users u WHERE u.is_active=1 AND (u.role LIKE '%manager%' OR u.role LIKE '%branch%' OR u.role='admin') ORDER BY u.id LIMIT 1`)[0];
      target = mgr?.id ?? actor.id;
    }
    this.db.run(`UPDATE restaurant_alert_states SET assignee_id=?, status='ACKNOWLEDGED', escalation_level=COALESCE(escalation_level,0)+1, escalated_at=CURRENT_TIMESTAMP WHERE alert_key=? AND branch_id=?`, [target, alertKey, branch]);
    this.logAction(alertKey, branch, 'ASSIGN', actor.id, { assigneeId: target, note: `تصعيد: ${note?.trim() || 'تجاوز مهلة SLA/المعالجة'}` });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'تصعيد تنبيه مطعم', module: 'RESTAURANT', recordId: alertKey, newValues: JSON.stringify({ to: target, note: note ?? null }), source: 'RESTAURANT' });
  }

  /** Escalate every open alert past its SLA/escalation threshold (called on scan/page load). Returns escalated keys. */
  public autoEscalateOverdue(): string[] {
    const actor = this.requirePermission('restaurant.view');
    const branch = this.branchKey(actor);
    const rules = this.getRulesMap(branch);
    const states = this.getStates();
    const done: string[] = [];
    for (const [key, s] of Object.entries(states)) {
      if (s.status === 'CLOSED') continue;
      const rule = rules.get(key);
      const sev = normalizeSeverity(String(s.severity ?? 'MEDIUM'));
      const thresholdMin = rule?.escalateAfterMinutes ?? rule?.slaMinutes ?? DEFAULT_SLA_MINUTES[sev];
      const ref = s.acknowledgedAt ?? s.firstSeenAt;
      if (!ref) continue;
      const ageMin = (Date.now() - RestaurantAlertsService.dbTime(ref)) / 60000;
      if (ageMin >= thresholdMin && (s.escalationLevel ?? 0) < 3) {
        this.escalateAlert(key, rule?.escalateTo && this.db.query(`SELECT id FROM users WHERE id=? AND is_active=1`, [rule.escalateTo]).length ? rule.escalateTo : undefined, `تجاوز تلقائي لمهلة ${thresholdMin} دقيقة`);
        done.push(key);
      }
    }
    void actor;
    return done;
  }

  /** Dispatch notifications per rule channels (in-app recorded; push/email queued for the notification worker). Cooldown prevents spam. */
  public notifyAlert(alertKey: string, channels?: AlertChannel[]): { sent: number; skipped: boolean } {
    const actor = this.requirePermission('restaurant.manage');
    const branch = this.branchKey(actor);
    const s = this.requireState(alertKey, branch);
    if (s.status === 'CLOSED') throw new Error('التنبيه مغلق.');
    const rule = this.getRulesMap(branch).get(alertKey);
    const cooldown = rule?.cooldownMinutes ?? 60;
    if (s.lastNotifiedAt && Date.now() - RestaurantAlertsService.dbTime(s.lastNotifiedAt) < cooldown * 60000) return { sent: 0, skipped: true };
    const list = channels ?? rule?.channels ?? ['IN_APP'];
    let sent = 0;
    for (const ch of list) {
      const status = ch === 'IN_APP' ? 'SENT' : 'PENDING';
      this.db.run(`INSERT INTO restaurant_alert_notifications (id, alert_key, branch_id, channel, recipient, status, created_by) VALUES (?,?,?,?,?,?,?)`,
        [`ran_${uuidv4().replace(/-/g, '').slice(0, 12)}`, alertKey, branch, ch, s.assigneeId ?? actor.id, status, actor.id]);
      if (status === 'SENT') sent++;
    }
    this.db.run(`UPDATE restaurant_alert_states SET last_notified_at=CURRENT_TIMESTAMP, notification_count=COALESCE(notification_count,0)+? WHERE alert_key=? AND branch_id=?`, [list.length, alertKey, branch]);
    return { sent, skipped: false };
  }

  public getAlertStats(): AlertStats {
    this.requirePermission('restaurant.view');
    const branch = this.branchKey(this.requirePermission('restaurant.view'));
    const rows = this.db.query<any>(`SELECT severity, status, first_seen_at AS firstSeenAt, acknowledged_at AS ackAt, closed_at AS closedAt, alert_key AS alertKey, COALESCE(occurrence_count,1) AS occ FROM restaurant_alert_states WHERE branch_id=?`, [branch]);
    const openBySeverity: Record<string, number> = {};
    let resSum = 0, resN = 0, ackSum = 0, ackN = 0, breaches = 0, closed = 0;
    for (const r of rows) {
      if (r.status !== 'CLOSED') {
        const sev = r.severity ? String(r.severity) : 'MEDIUM';
        openBySeverity[sev] = (openBySeverity[sev] ?? 0) + 1;
        const due = this.db.query<any>(`SELECT sla_due_at AS d FROM restaurant_alert_states WHERE alert_key=? AND branch_id=?`, [r.alertKey, branch])[0]?.d;
        if (due && new Date(due).getTime() < Date.now() && new Date(String(r.firstSeenAt).replace(' ', 'T')).getTime() < new Date(due).getTime()) breaches++;
      } else {
        closed++;
        const mins = (new Date(String(r.closedAt).replace(' ', 'T')).getTime() - new Date(String(r.firstSeenAt).replace(' ', 'T')).getTime()) / 60000;
        if (Number.isFinite(mins) && mins >= 0) { resSum += mins; resN++; }
        if (r.ackAt) { const am = (new Date(String(r.ackAt).replace(' ', 'T')).getTime() - new Date(String(r.firstSeenAt).replace(' ', 'T')).getTime()) / 60000; if (Number.isFinite(am) && am >= 0) { ackSum += am; ackN++; } }
      }
    }
    const reopens = new Map<string, number>();
    for (const r of this.db.query<any>(`SELECT alert_key AS k, COUNT(*) AS n FROM restaurant_alert_log WHERE branch_id=? AND action='REOPEN' GROUP BY alert_key`, [branch])) reopens.set(r.k, Number(r.n));
    const recurringMap = new Map<string, { alertKey: string; occurrences: number; reopens: number }>();
    for (const r of rows) recurringMap.set(r.alertKey, { alertKey: r.alertKey, occurrences: Number(r.occ) || 0, reopens: reopens.get(r.alertKey) ?? 0 });
    return { openBySeverity, avgResolutionMinutes: resN ? Math.round(resSum / resN) : null, avgAckMinutes: ackN ? Math.round(ackSum / ackN) : null, slaBreaches: breaches, closedCount: closed,
      recurring: [...recurringMap.values()].filter((x) => x.occurrences > 1 || x.reopens > 0).sort((a, b) => (b.occurrences + b.reopens) - (a.occurrences + a.reopens)) };
  }

  public scan(options: AlertScanOptions = {}): AlertScan {
    const unavailable: string[] = [];
    const read = <T,>(label: string, fn: () => T): T | null => {
      try { return fn(); } catch { unavailable.push(label); return null; }
    };
    const { dateFrom, dateTo, filters } = options;
    const canPurchase = Boolean(options.canPurchase) && !isActivityPathHidden('/purchases/requests');
    const stockAction = canPurchase
      ? { actionLabel: 'إنشاء طلب شراء', actionPath: '/purchases/requests' }
      : { actionLabel: 'فتح المخزون', actionPath: '/inventory' };

    const liveOps = read('التشغيل المباشر', () => this.live.getLiveOps());
    const overview = read('تقارير المطعم', () => this.reports.getDashboard(dateFrom, dateTo, filters));
    const tables = read('الطاولات', () => this.service.getTables().filter((t) => t.isActive));
    const stats = read('إحصاءات الفترة', () => this.live.getPeriodStats(dateFrom, dateTo, filters));
    const menu = read('تحليل المنيو', () => this.menu.analyze(dateFrom, dateTo, filters));
    const lots = read('صلاحية المخزون', () => this.expiry.getLots().filter((l) => l.isExpired || l.isExpiringSoon));
    const pending = read('طلبات الشراء', () => this.requests.getRequests('', 'PENDING').length);
    const counts = read('الجرد', () => this.live.getCountVariances(dateFrom, dateTo));
    const cash = read('الخزينة', () => this.live.getCashVariances(dateFrom, dateTo));
    const foodCost = read('تكلفة الوجبات', () => this.foodCost.getReport(7));
    const contracts = read('عقود الموردين', () => new RestaurantSupplierContractService().getExpiring(30));
    const reservations = read('الحجوزات', () => this.service.getReservations(localDateString(new Date())));
    const syncFailures = read('المزامنة', () => {
      const actor = this.requirePermission('restaurant.view');
      const branch = this.branchAccess.getCurrentBranchId(actor);
      const row = this.db.query<{ n: number; dead: number; lastError: string | null }>(
        `SELECT COUNT(*) AS n, COALESCE(SUM(delivery_status = 'DEAD_LETTER'), 0) AS dead, MAX(last_error) AS lastError
         FROM sync_outbox WHERE delivery_status IN ('FAILED','DEAD_LETTER') AND branch_id = ?`, [branch])[0];
      return row && row.n > 0 ? row : null;
    });
    const printFailures = read('طباعة المطبخ', () => new RestaurantPrintFailureService().getOpen(24));
    const failedDeductions = read('خصم مكونات الوصفات', () => this.recipes.getFailedConsumptions());
    const haccpViolations = read('سلامة الغذاء والحرارة', () => new RestaurantHaccpService().getOpenViolations(50));
    const equipmentEmergencies = read('تعطل المعدات', () => new RestaurantEquipmentService().getWorkOrders().filter((w) => w.type === 'EMERGENCY' && w.status !== 'CLOSED' && w.status !== 'CANCELLED'));

    const list: DashboardAlert[] = [];

    if ((liveOps?.lateOrders ?? 0) > 0) {
      list.push({
        id: 'late-orders', severity: 'CRITICAL', title: 'طلبات متأخرة في المطبخ',
        detail: `${liveOps!.lateOrders} طلب تجاوز ${liveOps!.lateMinutes} دقيقة دون جاهزية.`,
        owner: 'مدير المطبخ', actionLabel: 'فتح شاشة المطبخ', actionPath: '/restaurant/kitchen',
      });
    }

    const lowStock = overview?.lowStock ?? [];
    const out = lowStock.filter((s) => s.available <= 0);
    if (out.length > 0) {
      list.push({
        id: 'out-of-stock', severity: 'CRITICAL', title: 'مواد نفدت من المخزون',
        detail: out.slice(0, 3).map((s) => s.name).join('، ') + (out.length > 3 ? ` و${out.length - 3} أخرى` : ''),
        owner: 'مسؤول المخزون', ...stockAction,
      });
    }
    if (lowStock.length - out.length > 0) {
      list.push({
        id: 'low-stock', severity: 'WARNING', title: 'أصناف وصلت لحد إعادة الطلب',
        detail: `${lowStock.length - out.length} صنف تحت الحد الأدنى للمخزون.`,
        owner: 'مسؤول المخزون', ...stockAction,
      });
    }

    const expired = (lots ?? []).filter((l) => l.isExpired);
    const soon = (lots ?? []).filter((l) => l.isExpiringSoon);
    if (expired.length > 0) {
      list.push({
        id: 'expired-lots', severity: 'CRITICAL', title: 'دفعات منتهية الصلاحية',
        detail: expired.slice(0, 3).map((l) => l.productName).join('، '),
        owner: 'مسؤول المخزون', actionLabel: 'فتح المخزون', actionPath: '/inventory',
      });
    }
    if (soon.length > 0) {
      list.push({
        id: 'expiring-lots', severity: 'WARNING', title: 'دفعات قريبة من انتهاء الصلاحية',
        detail: soon.slice(0, 3).map((l) => `${l.productName} (${l.daysToExpiry} يوم)`).join('، '),
        owner: 'مسؤول المخزون', actionLabel: 'فتح المخزون', actionPath: '/inventory',
      });
    }

    if ((pending ?? 0) > 0) {
      list.push({
        id: 'pending-purchase-requests', severity: 'INFO', title: 'طلبات شراء تنتظر الاعتماد',
        detail: `${pending} طلب شراء معلق.`, owner: 'مدير المشتريات',
        actionLabel: 'مراجعة الطلبات', actionPath: '/purchases/requests',
      });
    }

    // Billed orders whose ingredient deduction failed: stock is overstated until retried.
    if ((failedDeductions ?? []).length > 0) {
      const orders = [...new Set(failedDeductions!.map((f) => f.orderNumber))];
      list.push({
        id: 'failed-recipe-deductions', severity: 'CRITICAL', title: 'خصم مكونات معلّق (المخزون غير دقيق)',
        detail: `${orders.length} طلب فُوتر دون خصم مكوناته: ${orders.slice(0, 3).join('، ')}${orders.length > 3 ? ` و${orders.length - 3} أخرى` : ''}.`,
        owner: 'مسؤول المخزون', actionLabel: 'إعادة معالجة الخصم', actionPath: '/restaurant/recipes',
      });
    }

    const shortages = (counts ?? []).filter((c) => c.varianceValue < 0);
    if (shortages.length > 0) {
      list.push({
        id: 'count-shortage', severity: 'WARNING', title: 'فروق جرد بالنقص',
        detail: shortages.slice(0, 3).map((c) => `${c.countNumber} (${major2(c.varianceValue)})`).join('، '),
        owner: 'مسؤول المخزون', actionLabel: 'مراجعة الجرد', actionPath: '/inventory/counts',
      });
    }

    if ((cash ?? []).length > 0) {
      const net = cash!.reduce((sum, v) => sum + v.difference, 0);
      list.push({
        id: 'cash-variance', severity: 'WARNING', title: 'فرق في إغلاق الخزينة',
        detail: `${cash!.length} وردية أُغلقت بفرق نقدي (الصافي ${major2(net)}).`,
        owner: 'المحاسب / مدير الفرع', actionLabel: 'مراجعة الورديات', actionPath: '/restaurant/shifts',
      });
    }

    const offline = (options.lanDevices ?? []).filter((d) => !d.online);
    if (offline.length > 0) {
      list.push({
        id: 'offline-devices', severity: 'WARNING', title: 'جهاز غير متصل بالنظام',
        detail: offline.slice(0, 4).map((d) => {
          const seen = d.lastSeenAt
            ? ` (آخر ظهور ${new Date(d.lastSeenAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })})`
            : '';
          return `${d.name || d.deviceCode}${seen}`;
        }).join('، '),
        owner: 'مسؤول النظام', actionLabel: 'إدارة الأجهزة', actionPath: '/settings/multi-device',
      });
    }

    const stale = (overview?.openShifts ?? []).filter((s) => {
      const opened = new Date(String(s.openedAt).replace(' ', 'T')).getTime();
      return Number.isFinite(opened) && Date.now() - opened > 16 * 3_600_000;
    });
    if (stale.length > 0) {
      list.push({
        id: 'stale-shifts', severity: 'WARNING', title: 'وردية لم تُغلق',
        detail: `${stale.length} وردية مفتوحة منذ أكثر من 16 ساعة.`,
        owner: 'مدير الفرع', actionLabel: 'مراجعة الورديات', actionPath: '/restaurant/shifts',
      });
    }

    const billTables = (tables ?? []).filter((t) => t.billRequested).length;
    if (billTables > 0) {
      list.push({
        id: 'bill-requests', severity: 'INFO', title: 'طاولات تطلب الحساب',
        detail: `${billTables} طاولة بانتظار الفاتورة.`, owner: 'الكاشير',
        actionLabel: 'فتح الصالة', actionPath: '/restaurant/floor',
      });
    }

    const cancelled = stats?.cancelledOrders ?? 0;
    const completed = stats?.completedOrders ?? 0;
    if (cancelled >= 3 && cancelled / Math.max(1, cancelled + completed) > 0.1) {
      list.push({
        id: 'cancel-rate', severity: 'WARNING', title: 'ارتفاع نسبة الإلغاء',
        detail: `${cancelled} طلب ملغى مقابل ${completed} مكتمل في الفترة.`,
        owner: 'مدير الفرع', actionLabel: 'مراجعة سجل التدقيق', actionPath: '/restaurant/audit',
      });
    }

    if ((printFailures ?? []).length > 0) {
      const stations = [...new Set(printFailures!.map((p) => p.stationName))];
      list.push({
        id: 'print-failures', severity: 'CRITICAL', title: 'تعطل طباعة تذاكر المطبخ',
        detail: `${stations.slice(0, 4).join('، ')} — ${printFailures![0].error ?? 'تعذر الاتصال بالطابعة'}`,
        owner: 'مسؤول النظام / مدير المطبخ', actionLabel: 'فتح إعدادات الطباعة', actionPath: '/restaurant/settings',
      });
    }

    if (syncFailures) {
      list.push({
        id: 'sync-failures', severity: syncFailures.dead > 0 ? 'CRITICAL' : 'WARNING', title: 'فشل في مزامنة البيانات',
        detail: `${syncFailures.n} حدث لم يُرسل${syncFailures.dead > 0 ? ` (${syncFailures.dead} منها متوقف نهائيًا)` : ''}${syncFailures.lastError ? ` — ${String(syncFailures.lastError).slice(0, 80)}` : ''}`,
        owner: 'مسؤول النظام', actionLabel: 'فتح إعدادات المزامنة', actionPath: '/settings/multi-device',
      });
    }

    const stuck = read('الطلبات العالقة', () => this.service.getStuckOrders(30));
    if (stuck && stuck.length > 0) {
      const worst = stuck[0];
      list.push({
        id: 'stuck-orders', severity: worst.ageMin >= 60 ? 'CRITICAL' : 'WARNING', title: 'طلبات عالقة تجاوزت زمن الخدمة',
        detail: stuck.slice(0, 3).map((s) => `${s.orderNumber} (${s.reason} منذ ${s.ageMin} د)`).join('؛ ')
          + (stuck.length > 3 ? ` — و${stuck.length - 3} أخرى` : ''),
        owner: worst.source === 'المطبخ' ? 'مدير المطبخ' : worst.source === 'الكاشير' ? 'الكاشير' : 'مدير الفرع',
        actionLabel: 'مراجعة الطلبات العالقة', actionPath: '/restaurant/orders',
      });
    }

    const lateRes = (reservations ?? []).filter((r) => {
      if ((r.status !== 'PENDING' && r.status !== 'CONFIRMED') || !r.reservationTime) return false;
      const due = new Date(`${r.reservationDate}T${r.reservationTime.slice(0, 5)}:00`).getTime();
      return Number.isFinite(due) && Date.now() - due > 15 * 60_000;
    });
    if (lateRes.length > 0) {
      list.push({
        id: 'late-reservations', severity: 'WARNING', title: 'حجوزات تأخر وصولها',
        detail: lateRes.slice(0, 4).map((r) => `${r.customerName} (${r.reservationTime?.slice(0, 5)})`).join('، '),
        owner: 'مسؤول الحجوزات', actionLabel: 'فتح الحجوزات', actionPath: '/restaurant/reservations',
      });
    }

    if ((contracts ?? []).length > 0) {
      const expired = contracts!.filter((c) => c.daysLeft < 0).length;
      list.push({
        id: 'expiring-supplier-contracts', severity: expired > 0 ? 'CRITICAL' : 'WARNING', title: 'عقود موردين تنتهي قريبًا',
        detail: contracts!.slice(0, 3).map((c) => `${c.supplierName ?? c.id} (${c.daysLeft < 0 ? 'منتهٍ' : `${c.daysLeft} يوم`})`).join('، '),
        owner: 'مسؤول المشتريات', actionLabel: 'فتح عقود الموردين', actionPath: '/restaurant/supplier-contracts',
      });
    }

    const grossSales = overview?.grossSales ?? 0;
    if (stats && grossSales > 0 && stats.discountsTotal / grossSales > 0.1) {
      list.push({
        id: 'discount-overrun', severity: 'WARNING', title: 'تجاوز نسبة الخصومات',
        detail: `الخصومات ${major2(stats.discountsTotal)} تمثل ${major2((stats.discountsTotal / grossSales) * 100)}% من المبيعات (الحد 10%).`,
        owner: 'مدير الفرع', actionLabel: 'مراجعة كاشف التسريب', actionPath: '/restaurant/profit-leaks',
      });
    }

    if ((overview?.dueInvoices.length ?? 0) > 0 && !isActivityPathHidden('/finance/debts')) {
      list.push({
        id: 'due-invoices', severity: 'INFO', title: 'فواتير مستحقة التحصيل',
        detail: `${overview!.dueInvoices.length} فاتورة غير مسددة بالكامل.`,
        owner: 'المحاسب', actionLabel: 'فتح الذمم', actionPath: '/finance/debts',
      });
    }

    const losing = (menu?.items ?? []).filter((i) => i.margin != null && i.margin < 0);
    if (losing.length > 0) {
      list.push({
        id: 'negative-margin', severity: 'WARNING', title: 'أصناف تباع بخسارة',
        detail: losing.slice(0, 3).map((i) => i.productName).join('، '),
        owner: 'مدير المنيو', actionLabel: 'فتح محلل المنيو', actionPath: '/restaurant/menu-engineering',
      });
    }

    if (foodCost && foodCost.significantChanges.length > 0) {
      const top = foodCost.significantChanges.slice(0, 3);
      list.push({
        id: 'ingredient-cost-rise', severity: 'WARNING', title: 'ارتفاع تكلفة مكونات في الوصفات',
        detail: top.map((c) => `${c.productName} (+${major2(c.changePct)}%)`).join('، ')
          + (foodCost.significantChanges.length > 3 ? ` و${foodCost.significantChanges.length - 3} أخرى` : ''),
        owner: 'مدير المطبخ / المشتريات', actionLabel: 'مراجعة الوصفات', actionPath: '/restaurant/recipes',
      });
    }
    if (foodCost && foodCost.lowMarginRecipes.length > 0) {
      const low = foodCost.lowMarginRecipes;
      list.push({
        id: 'low-recipe-margin', severity: 'WARNING', title: `وجبات هامشها أقل من ${foodCost.settings.minMarginPct}%`,
        detail: low.slice(0, 3).map((r) => `${r.productName} (${major2(r.marginPct)}%)`).join('، ')
          + (low.length > 3 ? ` و${low.length - 3} أخرى` : ''),
        owner: 'مدير المنيو', actionLabel: 'مراجعة الوصفات', actionPath: '/restaurant/recipes',
      });
    }

    const tempViolations = (haccpViolations ?? []).filter((v: any) => Number(v.value) > 0);
    if (tempViolations.length > 0) {
      list.push({
        id: 'temperature-nonconformance', severity: 'CRITICAL', category: 'حرارة وسلامة غذاء', title: 'درجات حرارة غير مطابقة (HACCP)',
        detail: tempViolations.slice(0, 3).map((v: any) => `${v.checkpointName ?? 'نقطة فحص'}: ${v.value}`).join('، ') + (tempViolations.length > 3 ? ` و${tempViolations.length - 3} أخرى` : ''),
        owner: 'مسؤول سلامة الغذاء', actionLabel: 'فتح HACCP', actionPath: '/restaurant/haccp',
      });
    }
    if ((equipmentEmergencies ?? []).length > 0) {
      list.push({
        id: 'equipment-breakdown', severity: 'CRITICAL', category: 'تعطل معدات', title: 'أعطال معدات طارئة مفتوحة',
        detail: equipmentEmergencies!.slice(0, 3).map((w: any) => w.title).join('، ') + (equipmentEmergencies!.length > 3 ? ` و${equipmentEmergencies!.length - 3} أخرى` : ''),
        owner: 'مسؤول الصيانة', actionLabel: 'فتح الصيانة', actionPath: '/restaurant/maintenance',
      });
    }

    // Audit-chain integrity: run the periodic verification when the last recorded
    // one is missing or older than 24h, then alert on a recorded failure.
    try {
      const integrity = new RestaurantAuditIntegrityService();
      let lastVerification = integrity.getLastVerification();
      const isStale = (v: typeof lastVerification) => !v
        || Date.now() - new Date(String(v.checkedAt).replace(' ', 'T')).getTime() > 24 * 3_600_000;
      let staleVerification = isStale(lastVerification);
      if (staleVerification) {
        try {
          integrity.verifyAndRecord();
          lastVerification = integrity.getLastVerification();
          staleVerification = isStale(lastVerification);
        } catch { /* actor may lack audit.verify — the stale warning below still applies */ }
      }
      if (lastVerification && !lastVerification.healthy) {
        list.push({
          id: 'audit-chain-integrity', severity: 'CRITICAL', category: 'سلامة البيانات', title: 'خلل في سلامة سجل التدقيق',
          detail: `آخر تحقق للسلسلة كشف ${lastVerification.issues} مخالفة من ${lastVerification.checked} سجلاً — راجع السجل فوراً.`,
          owner: 'مسؤول النظام / المدير المالي', actionLabel: 'فتح سجل التدقيق', actionPath: '/restaurant/audit',
        });
      } else if (!lastVerification || staleVerification) {
        list.push({
          id: 'audit-chain-stale', severity: 'WARNING', category: 'سلامة البيانات', title: 'تحقق سلامة السجل متأخر',
          detail: 'لم يُسجَّل تحقق كامل من سلسلة بصمات التدقيق خلال آخر 24 ساعة.',
          owner: 'مسؤول النظام', actionLabel: 'تشغيل التحقق الآن', actionPath: '/restaurant/audit',
        });
      }
    } catch { /* audit source unavailable for this actor — reported via the audit page itself */ }

    // Outbound connectivity (central API + branch sync): timeouts and error
    // bursts carry the X-Request-Id trace ids for server-log correlation.
    const connectivityTraces = options.connectivityTraces !== undefined
      ? options.connectivityTraces
      : readConnectivityTraces();
    list.push(...buildConnectivityAlerts(connectivityTraces));

    // Customizable rules (severity override / disable / SLA) are applied centrally, never per-source.
    let ruled = list;
    try { ruled = this.applyRules(list); } catch { /* rules table optional on legacy DBs */ }
    return { alerts: ruled, scannedAt: new Date().toISOString(), unavailable };
  }
}
