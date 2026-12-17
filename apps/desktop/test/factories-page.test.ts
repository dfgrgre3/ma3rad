import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { SiteService } from '../src/services/domains/organization/SiteService.ts';
import { FactoryKpiService } from '../src/services/domains/operations/FactoryKpiService.ts';
import { FactoryIncidentService } from '../src/services/domains/operations/FactoryIncidentService.ts';
import { FactoryProfileService } from '../src/services/domains/organization/FactoryProfileService.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_factory_page_admin', username: 'factory-page-admin', fullName: 'Factory Page Admin',
  role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '',
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_factory_page_admin', 'factory-page-admin', 'test', 'Factory Page Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  return db;
}

function companyAndBranch(db: DatabaseManager) {
  const company = db.query<{ id: string }>('SELECT id FROM companies LIMIT 1')[0];
  const branch = db.query<{ id: string }>('SELECT id FROM branches LIMIT 1')[0];
  assert.ok(company && branch);
  return { companyId: company.id, branchId: branch.id };
}

test('/factories: plant profile, unique codes/names, lifecycle transitions and change history', async () => {
  const db = await boot();
  const { companyId, branchId } = companyAndBranch(db);
  const svc = new SiteService();
  const code = `FPT-${Date.now() % 100000}`;
  const plant = svc.createSite({
    name: `مصنع بوابة ${code}`, code, companyId, branchId, siteType: 'PLANT',
    zone: 'المنطقة أ', plantType: 'تصنيع', capacityHoursPerDay: 16, shiftsPerDay: 2,
    capacityHoursPerShift: 8, capacityUnitsPerDay: 5000, capacityUnit: 'قطعة',
    workingDays: [0, 1, 2, 3, 4], factoryStatus: 'ACTIVE',
  });
  try {
    assert.equal(plant.factoryStatus, 'ACTIVE');
    assert.equal(plant.zone, 'المنطقة أ');
    assert.equal(plant.capacityHoursPerDay, 16);
    assert.deepEqual(plant.workingDays, [0, 1, 2, 3, 4]);

    // Unique code and name per company
    assert.throws(() => svc.createSite({ name: 'مصنع آخر', code, companyId, branchId, siteType: 'PLANT' }), /مستخدم بالفعل/);
    assert.throws(() => svc.createSite({ name: `مصنع بوابة ${code}`, companyId, branchId, siteType: 'PLANT' }), /مستخدم بالفعل/);

    // Lifecycle: ACTIVE → MAINTENANCE → ACTIVE, CLOSED is terminal
    assert.equal(svc.setFactoryStatus(plant.id, 'MAINTENANCE').factoryStatus, 'MAINTENANCE');
    assert.equal(svc.setFactoryStatus(plant.id, 'ACTIVE').factoryStatus, 'ACTIVE');
    svc.setFactoryStatus(plant.id, 'CLOSED');
    assert.throws(() => svc.setFactoryStatus(plant.id, 'ACTIVE'), /لا يمكن نقل المصنع/);

    const history = svc.getFactoryHistory(plant.id);
    assert.ok(history.some((h) => h.field === 'factory_status' && h.newValue === 'CLOSED'), 'status changes are recorded');

    // CLOSED plant is not usable for production
    assert.throws(() => svc.assertPlantUsableForProduction(plant.id), /لا يمكن|غير نشط|حالة/);
  } finally {
    db.run('DELETE FROM factory_change_history WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM sites WHERE id = ?', [plant.id]);
  }
});

test('/factories: working calendar resolves exceptions before weekly days', async () => {
  const db = await boot();
  const { companyId, branchId } = companyAndBranch(db);
  const svc = new SiteService();
  const plant = svc.createSite({
    name: `مصنع تقويم ${Date.now() % 100000}`, companyId, branchId, siteType: 'PLANT',
    workingDays: [0, 1, 2, 3, 4], factoryStatus: 'ACTIVE',
  });
  try {
    // pick a Monday (day 1)
    const monday = '2026-06-01';
    assert.equal(new Date(`${monday}T00:00:00Z`).getUTCDay(), 1);
    assert.equal(svc.isFactoryWorkingDay(plant.id, monday), true);
    svc.saveCalendarException({ siteId: plant.id, exceptionDate: monday, kind: 'HOLIDAY', notes: 'عطلة رسمية' });
    assert.equal(svc.isFactoryWorkingDay(plant.id, monday), false, 'dated holiday overrides the weekly calendar');
    const friday = '2026-06-05';
    assert.equal(svc.isFactoryWorkingDay(plant.id, friday), false);
    svc.saveCalendarException({ siteId: plant.id, exceptionDate: friday, kind: 'EXTRA_WORK_DAY' });
    assert.equal(svc.isFactoryWorkingDay(plant.id, friday), true, 'extra work day overrides the weekly calendar');
  } finally {
    db.run('DELETE FROM factory_calendar_exceptions WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM factory_change_history WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM sites WHERE id = ?', [plant.id]);
  }
});

test('/factories: template creates a planning plant with structure, and guarded delete blocks linked sites', async () => {
  const db = await boot();
  const { companyId, branchId } = companyAndBranch(db);
  const svc = new SiteService();
  const plant = svc.createFactoryFromTemplate('SMALL', {
    name: `مصنع قالب ${Date.now() % 100000}`, code: `TPL-${Date.now() % 100000}`, companyId, branchId, siteType: 'PLANT',
  });
  try {
    assert.equal(plant.factoryStatus, 'PLANNING');
    assert.equal(plant.capacityHoursPerDay, 8);
    const hierarchy = svc.getFactoryHierarchy(plant.id);
    assert.ok(hierarchy.departments.length >= 2, 'template seeds departments');
    assert.ok(hierarchy.productionLines.length >= 1, 'template seeds production lines');
    assert.ok(hierarchy.costCenters.length >= 1, 'template seeds cost centers');
    assert.equal(hierarchy.company.id, companyId);
    assert.equal(hierarchy.factory.id, plant.id);

    const counts = svc.getFactoryReferenceCounts(plant.id);
    assert.ok(counts.departments > 0);
    assert.throws(() => svc.deleteFactory(plant.id), /لا يمكن حذف المصنع/);
  } finally {
    const lines = db.query<{ id: string }>('SELECT id FROM production_lines WHERE site_id = ?', [plant.id]);
    for (const line of lines) db.run('UPDATE work_centers SET production_line_id = NULL WHERE production_line_id = ?', [line.id]);
    db.run('DELETE FROM production_lines WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM departments WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM cost_centers WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM factory_calendar_exceptions WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM factory_change_history WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM sites WHERE id = ?', [plant.id]);
  }
});

test('/factories/dashboard: aggregate KPIs include OEE A/P/Q, downtime split, MTBF/MTTR, targets with owners and CSV export', async () => {
  const db = await boot();
  const { companyId, branchId } = companyAndBranch(db);
  const siteSvc = new SiteService();
  const plant = siteSvc.createSite({
    name: `مصنع لوحة ${Date.now() % 100000}`, companyId, branchId, siteType: 'PLANT',
    factoryStatus: 'ACTIVE', capacityHoursPerDay: 8,
  });
  try {
    const svc = new FactoryKpiService();
    const dashboard = svc.getDashboard({ days: 30, siteIds: [plant.id] });
    assert.equal(dashboard.period.days, 30);
    assert.ok(dashboard.plants.some((p) => p.siteId === plant.id));
    for (const key of ['availability', 'performance', 'quality', 'oee'] as const) {
      assert.ok(key in dashboard.kpis.oee, `OEE breakdown exposes ${key}`);
    }
    assert.equal(typeof dashboard.kpis.downtimePlannedMinutes, 'number');
    assert.equal(typeof dashboard.kpis.downtimeUnplannedMinutes, 'number');
    assert.ok('mtbfHours' in dashboard.kpis.maintenance && 'mttrHours' in dashboard.kpis.maintenance);
    assert.ok(Array.isArray(dashboard.lines) && Array.isArray(dashboard.shifts) && Array.isArray(dashboard.products));
    assert.equal(typeof dashboard.meta.lastUpdated, 'string');
    assert.ok(Object.keys(dashboard.meta.sources).length > 0, 'each KPI group declares its data source');

    // Targets: save with owner, resolve factory override before global
    svc.saveTarget({ kpiKey: 'oee', targetValue: 80, owner: 'مدير الإنتاج' });
    svc.saveTarget({ kpiKey: 'oee', scopeType: 'SITE', scopeId: plant.id, targetValue: 85, owner: 'مدير المصنع' });
    const targets = svc.listTargets();
    assert.equal(svc.resolveTarget(targets, 'oee', plant.id)?.targetValue, 85);
    assert.equal(svc.resolveTarget(targets, 'oee')?.targetValue, 80);
    assert.throws(() => svc.saveTarget({ kpiKey: 'not_a_kpi', targetValue: 1 }), /مؤشر غير معروف/);

    const refreshed = svc.getDashboard({ days: 30, siteIds: [plant.id] });
    const csv = svc.exportDashboardCsv(refreshed);
    assert.ok(csv.charCodeAt(0) === 0xfeff, 'CSV has a UTF-8 BOM');
    assert.ok(csv.includes('OEE'));
    assert.ok(csv.includes('مدير المصنع'), 'CSV includes the target owner');
    const report = svc.buildPeriodicReportHtml(refreshed);
    assert.ok(report.includes('تقرير المصانع الدوري'));
    assert.ok(report.includes(plant.name));
  } finally {
    db.run(`DELETE FROM factory_kpi_targets WHERE kpi_key = 'oee'`);
    db.run('DELETE FROM factory_change_history WHERE site_id = ?', [plant.id]);
    db.run('DELETE FROM sites WHERE id = ?', [plant.id]);
  }
});

test('/factories/command-center: incident lifecycle with SLA escalation, assignment, containment, timeline and crisis board', async () => {
  const db = await boot();
  const { companyId, branchId } = companyAndBranch(db);
  const siteSvc = new SiteService();
  const plant = siteSvc.createSite({
    name: `مصنع حوادث ${Date.now() % 100000}`, companyId, branchId, siteType: 'PLANT', factoryStatus: 'ACTIVE',
  });
  const incidentId = 'finc_test_lifecycle';
  try {
    const svc = new FactoryIncidentService();
    const now = new Date();
    const pastDue = new Date(now.getTime() - 30 * 60_000).toISOString();
    db.run(
      `INSERT INTO factory_incidents (id, fingerprint, site_id, site_name, severity, category, title, detail,
                                      occurrences, status, sla_minutes, sla_due_at, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, ?, 'CRITICAL', 'MAINTENANCE', 'عطل اختبار دورة الحياة', 'تفاصيل العطل',
               1, 'OPEN', 60, ?, ?, ?)`,
      [incidentId, `fp_${incidentId}`, plant.id, plant.name, pastDue, pastDue, pastDue]
    );

    // SLA settings are readable and writable with validation.
    assert.ok(svc.getSlaMinutes('CRITICAL') >= 5);
    assert.throws(() => svc.setSlaMinutes('CRITICAL', 1), /SLA/);

    // Auto-escalation marks past-due incidents exactly once.
    const escalated = svc.escalateOverdue();
    assert.ok(escalated.some((incident) => incident.id === incidentId));
    assert.equal(svc.escalateOverdue().filter((incident) => incident.id === incidentId).length, 0, 'no duplicate escalation');

    // Assignment requires a person or a team.
    assert.throws(() => svc.assign(incidentId, {}), /شخصًا أو فريقًا/);
    const acked = svc.acknowledge(incidentId, { assignedTo: 'م. أحمد', assignedTeam: 'فريق الصيانة أ', notes: 'بدأ الفحص' });
    assert.equal(acked.status, 'ACKNOWLEDGED');
    assert.equal(acked.assignedTo, 'م. أحمد');
    assert.ok(acked.acknowledgedAt);

    // Containment requires notes and moves the incident to IN_PROGRESS.
    assert.throws(() => svc.startContainment(incidentId, '  '), /احتواء/);
    const contained = svc.startContainment(incidentId, 'عزل الماكينة وتأمين الخط');
    assert.equal(contained.status, 'IN_PROGRESS');
    assert.equal(contained.containedNotes, 'عزل الماكينة وتأمين الخط');

    const recovered = svc.recordRecovery(incidentId, 'استبدال المحرك وإعادة التشغيل');
    assert.ok(recovered.recoveredAt);

    // Close is only allowed after resolve; resolve is then terminal for actions.
    const resolved = svc.resolve(incidentId, 'تم الإصلاح');
    assert.equal(resolved.status, 'RESOLVED');
    const closed = svc.close(incidentId);
    assert.equal(closed.status, 'CLOSED');
    assert.throws(() => svc.acknowledge(incidentId), /منتهٍ/);

    // Every step is on the append-only timeline.
    const kinds = svc.getTimeline(incidentId).map((event) => event.kind);
    for (const kind of ['ESCALATED', 'ACKNOWLEDGED', 'CONTAINED', 'RECOVERED', 'RESOLVED', 'CLOSED']) {
      assert.ok(kinds.includes(kind), `timeline keeps ${kind}`);
    }

    // SLA metrics + crisis board + connectivity are computable.
    const metrics = svc.getSlaMetrics({ days: 30 });
    assert.equal(typeof metrics.overdue, 'number');
    assert.ok(Array.isArray(metrics.bySeverity) && Array.isArray(metrics.byOwner));
    const crisis = svc.getCrisisBoard({ days: 30 });
    assert.ok(Array.isArray(crisis.affectedPlants) && Array.isArray(crisis.maintenanceTeams));
    const connectivity = svc.getMachineConnectivity({ days: 30 });
    assert.ok(Array.isArray(connectivity.rows));
  } finally {
    db.run('DELETE FROM factory_incident_events WHERE incident_id = ?', [incidentId]);
    db.run('DELETE FROM factory_incidents WHERE id = ?', [incidentId]);
    db.run('DELETE FROM sites WHERE id = ?', [plant.id]);
    db.run('DELETE FROM factory_change_history WHERE site_id = ?', [plant.id]);
  }
});

test('/factories/:siteId: profile extras cover identity, structure, capacity, workforce, maintenance, materials, utilities, safety, costs and history', async () => {
  const db = await boot();
  const { companyId, branchId } = companyAndBranch(db);
  const siteSvc = new SiteService();
  const plant = siteSvc.createSite({
    name: `مصنع ملف ${Date.now() % 100000}`, companyId, branchId, siteType: 'PLANT',
    factoryStatus: 'ACTIVE', capacityHoursPerDay: 8, zone: 'المنطقة ب', plantType: 'تصنيع',
  });
  try {
    const svc = new FactoryProfileService();
    const extras = svc.getProfileExtras(plant.id, 30);
    assert.equal(extras.identity.id, plant.id);
    assert.equal(extras.identity.capacityHoursPerDay, 8);
    assert.equal(extras.identity.zone, 'المنطقة ب');
    assert.ok(extras.structure, 'structure panel loads');
    assert.equal(extras.structure.factory.id, plant.id);
    assert.ok(extras.capacity && Array.isArray(extras.capacity.rows));
    assert.equal(typeof extras.capacity.totals.availableMinutes, 'number');
    assert.ok(extras.workforce && Array.isArray(extras.workforce.shifts));
    assert.ok(extras.maintenance && Array.isArray(extras.maintenance.breakdowns));
    assert.ok(extras.materials && Array.isArray(extras.materials.shortageRows));
    assert.ok(extras.utilities && Array.isArray(extras.utilities.rows));
    assert.ok(extras.safety && Array.isArray(extras.safety.incidents));
    assert.ok(extras.costs && typeof extras.costs.unitCost !== 'undefined');
    assert.ok(extras.history && Array.isArray(extras.history.changes));
    // Site boundary: an unknown/out-of-scope site is rejected, never half-rendered.
    assert.throws(() => svc.getProfileExtras('site_missing_outside_scope'), /غير موجود|نطاق/);
  } finally {
    db.run('DELETE FROM sites WHERE id = ?', [plant.id]);
    db.run('DELETE FROM factory_change_history WHERE site_id = ?', [plant.id]);
  }
});
