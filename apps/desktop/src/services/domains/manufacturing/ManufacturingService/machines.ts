import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';
import { MANUFACTURING_ACTION_PERMISSIONS as MFG_PERM } from './manufacturingPermissions';
import type {
  AssessMachineConditionDTO, MachineAssetRow, MachineComponent, MachineComplianceRecord,
  MachineConditionAssessment, MachineConnection, MachineDetail, MachineEnergyLog,
  MachineOperatingLimit, MachinePredictiveInsight, MachineSensor, MachineTransferHistory,
  RecordMachineEnergyDTO, RecordMachineSensorReadingDTO, SaveMachineComponentDTO,
  SaveMachineComplianceDTO, SaveMachineConnectionDTO, SaveMachineOperatingLimitDTO,
  SaveMachineSensorDTO, TransferMachineDTO, UpdateMachineAssetDTO,
} from './types';

const newId = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (value: unknown): number | null => (value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

/**
 * Machines & equipment board.
 *
 * cmms_assets is the authoritative asset register; this module owns the
 * manufacturing view of it plus machine-specific lifecycle records
 * (components, controllers, sensors, limits, energy, compliance, transfers and
 * condition). Read-side queries are local; every write is routed to the Host
 * (see manufacturingLanOps).
 */
export class MachinesModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  private viewActor() {
    return this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
  }

  private manageActor() {
    // فحص الصلاحية يتم بعد تحميل الأصل حتى يُقيَّم نطاق الأصل (asset_id)
    // والمصنع معاً؛ هنا نضمن فقط أن هناك جلسة.
    const actor = this.ctx.currentActor();
    this.ctx.guardWrites();
    return actor;
  }

  private scopedAsset(assetId: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('a.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT a.* FROM cmms_assets a WHERE a.id = ? AND ${scope.clause}`, [assetId, ...scope.params])[0];
    if (!row) throw new Error('الأصل/الماكينة غير موجود أو خارج نطاق الفرع.');
    this.ctx.requireAssetAction(MFG_PERM.assets, assetId, row.site_id ?? null, row.branch_id ?? null);
    return row;
  }

  // ── Asset register ───────────────────────────────────────────────────────

  public getMachineAssets(siteId?: string): MachineAssetRow[] {
    const actor = this.viewActor();
    const wcScope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const wcSite = this.ctx.siteScope(siteId, 'wc');
    const wcSiteClause = wcSite ? ` AND ${wcSite.clause}` : '';
    const wcSiteParams = wcSite?.params ?? [];

    const assets = this.ctx.db.query<any>(
      `SELECT a.id, a.work_center_id AS workCenterId, a.code, a.name, a.category, a.location,
              a.status, a.model, a.serial_number AS serialNumber, a.manufacturer,
              a.capacity_note AS capacityNote, a.power_kw AS powerKw, a.purchase_date AS purchaseDate,
              a.warranty_until AS warrantyUntil, a.commission_date AS commissionDate,
              a.runtime_hours AS runtimeHours, a.purchase_price AS purchasePrice, a.supplier, a.notes,
              a.site_id AS siteId, a.department_id AS departmentId, a.production_line_id AS productionLineId,
              pl.name AS productionLineName, a.installed_at AS installedAt, a.operation_start_at AS operationStartAt,
              a.useful_life_years AS usefulLifeYears, a.residual_value AS residualValue,
              a.parent_asset_id AS parentAssetId, a.plc_ref AS plcRef, a.controller_ref AS controllerRef,
              a.gateway_ref AS gatewayRef, a.operating_specs AS operatingSpecs, a.design_capacity AS designCapacity,
              a.energy_kw AS energyKw, a.energy_kwh_per_hour AS energyKwhPerHour, a.criticality,
              a.condition_grade AS conditionGrade, a.condition_score AS conditionScore,
              a.last_assessed_at AS lastAssessedAt, a.location_changed_at AS locationChangedAt,
              wc.code AS wcCode, wc.name AS wcName, mls.status AS liveStatus, mls.last_seen_at AS lastSeenAt,
              (SELECT COUNT(*) FROM cmms_breakdowns b WHERE b.asset_id = a.id AND b.status IN ('OPEN','ASSIGNED','IN_PROGRESS')) AS openBd,
              (SELECT COUNT(*) FROM cmms_work_orders w WHERE w.asset_id = a.id AND w.status NOT IN ('CLOSED','CANCELLED')) AS openWo,
              (SELECT COUNT(*) FROM cmms_pm_plans p WHERE p.asset_id = a.id AND p.status = 'ACTIVE') AS openPm,
              (SELECT COUNT(*) FROM cmms_breakdowns b WHERE b.asset_id = a.id) AS breakdownCount,
              (SELECT AVG((julianday(b.resolved_at) - julianday(b.reported_at)) * 1440)
                 FROM cmms_breakdowns b WHERE b.asset_id = a.id AND b.resolved_at IS NOT NULL) AS mttrMinutes,
              (SELECT COALESCE(SUM(d.minutes), 0) FROM manufacturing_downtime d
                 WHERE d.work_center_id = wc.id AND d.status != 'CANCELLED') AS downtimeMinutes,
              (SELECT COALESCE(SUM(wo.total_cost), 0) FROM cmms_work_orders wo WHERE wo.asset_id = a.id) AS maintenanceCost,
              (SELECT COALESCE(SUM(el.cost), 0) FROM machine_energy_logs el WHERE el.asset_id = a.id) AS energyCost,
              (SELECT COUNT(*) FROM machine_sensors s WHERE s.asset_id = a.id AND s.is_active = 1
                 AND (s.last_status = 'ALARM' OR (s.last_value IS NOT NULL AND
                   ((s.alarm_high IS NOT NULL AND s.last_value > s.alarm_high) OR (s.alarm_low IS NOT NULL AND s.last_value < s.alarm_low))))) AS sensorAlarms
       FROM cmms_assets a
       JOIN work_centers wc ON wc.id = a.work_center_id
       LEFT JOIN production_lines pl ON pl.id = a.production_line_id
       LEFT JOIN machine_live_states mls ON mls.work_center_id = wc.id
       WHERE ${wcScope.clause}${wcSiteClause}
       ORDER BY a.code`,
      [...wcScope.params, ...wcSiteParams]
    );

    const rows: MachineAssetRow[] = assets.map((r) => this.enrichAsset(r));

    // Work centers without a CMMS asset record still appear as machine cards.
    const orphans = this.ctx.db.query<any>(
      `SELECT wc.id, wc.code, wc.name, wc.branch_id AS branchId, wc.site_id AS siteId,
              wc.production_line_id AS productionLineId, pl.name AS lineName,
              mls.status AS liveStatus, mls.last_seen_at AS lastSeenAt
       FROM work_centers wc
       LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
       LEFT JOIN machine_live_states mls ON mls.work_center_id = wc.id
       WHERE wc.is_active = 1 AND ${wcScope.clause}
         AND wc.id NOT IN (SELECT work_center_id FROM cmms_assets WHERE work_center_id IS NOT NULL)
       ORDER BY wc.code`,
      wcScope.params
    );
    for (const r of orphans) {
      rows.push({
        assetId: `wc-${r.id}`, workCenterId: String(r.id), workCenterCode: String(r.code), workCenterName: String(r.name),
        code: String(r.code), name: String(r.name), category: 'ماكينة', location: null, status: 'ACTIVE',
        model: null, serialNumber: null, manufacturer: null, capacityNote: null, powerKw: null,
        purchaseDate: null, warrantyUntil: null, commissionDate: null, runtimeHours: 0,
        openBreakdowns: 0, openWorkOrders: 0, isWorkCenterOnly: true,
        siteId: r.siteId ?? null, productionLineId: r.productionLineId ?? null, productionLineName: r.lineName ?? null,
        liveStatus: r.liveStatus ?? null, lastSeenAt: r.lastSeenAt ?? null,
        sensorAlarms: 0, downtimeMinutes: 0, maintenanceCost: 0, energyCost: 0,
        mtbfHours: null, mttrMinutes: null, remainingLifeHours: null, lifeUsedPercent: null,
      } as MachineAssetRow);
    }
    return rows;
  }

  private enrichAsset(r: any): MachineAssetRow {
    const runtime = Number(r.runtimeHours) || 0;
    const usefulYears = num(r.usefulLifeYears);
    const usefulHours = usefulYears != null ? usefulYears * 365 * 24 : null;
    const remaining = usefulHours != null ? round2(usefulHours - runtime) : null;
    const usedPct = usefulHours && usefulHours > 0 ? round2((runtime / usefulHours) * 100) : null;
    const breakdownCount = Number(r.breakdownCount) || 0;
    return {
      assetId: String(r.id), workCenterId: r.workCenterId ?? null, workCenterCode: r.wcCode ?? null,
      workCenterName: r.wcName ?? null, code: String(r.code), name: String(r.name),
      category: r.category ?? null, location: r.location ?? null, status: String(r.status ?? 'ACTIVE'),
      model: r.model ?? null, serialNumber: r.serialNumber ?? null, manufacturer: r.manufacturer ?? null,
      capacityNote: r.capacityNote ?? null, powerKw: num(r.powerKw), purchaseDate: r.purchaseDate ?? null,
      warrantyUntil: r.warrantyUntil ?? null, commissionDate: r.commissionDate ?? null, runtimeHours: runtime,
      openBreakdowns: Number(r.openBd) || 0, openWorkOrders: Number(r.openWo) || 0, isWorkCenterOnly: false,
      siteId: r.siteId ?? null, departmentId: r.departmentId ?? null,
      productionLineId: r.productionLineId ?? null, productionLineName: r.productionLineName ?? null,
      installedAt: r.installedAt ?? null, operationStartAt: r.operationStartAt ?? null,
      usefulLifeYears: usefulYears, residualValue: num(r.residualValue), parentAssetId: r.parentAssetId ?? null,
      plcRef: r.plcRef ?? null, controllerRef: r.controllerRef ?? null, gatewayRef: r.gatewayRef ?? null,
      operatingSpecs: r.operatingSpecs ?? null, designCapacity: r.designCapacity ?? null,
      energyKw: num(r.energyKw), energyKwhPerHour: num(r.energyKwhPerHour), criticality: r.criticality ?? 'MEDIUM',
      conditionGrade: r.conditionGrade ?? null, conditionScore: num(r.conditionScore),
      lastAssessedAt: r.lastAssessedAt ?? null, locationChangedAt: r.locationChangedAt ?? null,
      purchasePrice: Number(r.purchasePrice) || 0, supplier: r.supplier ?? null, notes: r.notes ?? null,
      downtimeMinutes: round2(Number(r.downtimeMinutes) || 0),
      mtbfHours: breakdownCount > 0 && runtime > 0 ? round2(runtime / breakdownCount) : null,
      mttrMinutes: r.mttrMinutes == null ? null : round2(Number(r.mttrMinutes)),
      maintenanceCost: round2(Number(r.maintenanceCost) || 0), energyCost: round2(Number(r.energyCost) || 0),
      remainingLifeHours: remaining, lifeUsedPercent: usedPct,
      openPmPlans: Number(r.openPm) || 0, sensorAlarms: Number(r.sensorAlarms) || 0,
      lastSeenAt: r.lastSeenAt ?? null, liveStatus: r.liveStatus ?? null,
    };
  }

  public updateMachineAsset(assetId: string, input: UpdateMachineAssetDTO): MachineAssetRow {
    const actor = this.manageActor();
    const asset = this.scopedAsset(assetId, actor);
    for (const value of [input.usefulLifeYears, input.residualValue, input.energyKw, input.energyKwhPerHour, input.conditionScore]) {
      if (value != null && (!Number.isFinite(Number(value)) || Number(value) < 0)) throw new Error('القيمة الرقمية يجب أن تكون غير سالبة.');
    }
    if (input.conditionScore != null && Number(input.conditionScore) > 100) throw new Error('درجة الحالة يجب أن تكون بين 0 و100.');
    if (input.productionLineId) {
      const line = this.ctx.db.query<{ branchId: string | null }>(
        'SELECT branch_id AS branchId FROM production_lines WHERE id = ?', [input.productionLineId])[0];
      if (!line) throw new Error('خط الإنتاج غير موجود.');
      if (line.branchId && asset.branch_id && line.branchId !== asset.branch_id) throw new Error('خط الإنتاج يتبع فرعاً آخر.');
    }
    if (input.siteId) {
      const site = this.ctx.db.query<{ branchId: string | null }>('SELECT branch_id AS branchId FROM sites WHERE id = ?', [input.siteId])[0];
      if (!site) throw new Error('المصنع غير موجود.');
      if (site.branchId && asset.branch_id && site.branchId !== asset.branch_id) throw new Error('المصنع يتبع فرعاً آخر.');
    }
    const sets: string[] = [];
    const params: any[] = [];
    const push = (column: string, value: unknown) => { sets.push(`${column} = ?`); params.push(value); };
    if (input.siteId !== undefined) push('site_id', input.siteId);
    if (input.departmentId !== undefined) push('department_id', input.departmentId);
    if (input.productionLineId !== undefined) push('production_line_id', input.productionLineId);
    if (input.installedAt !== undefined) push('installed_at', input.installedAt);
    if (input.operationStartAt !== undefined) push('operation_start_at', input.operationStartAt);
    if (input.usefulLifeYears !== undefined) push('useful_life_years', input.usefulLifeYears);
    if (input.residualValue !== undefined) push('residual_value', input.residualValue);
    if (input.plcRef !== undefined) push('plc_ref', input.plcRef?.trim() || null);
    if (input.controllerRef !== undefined) push('controller_ref', input.controllerRef?.trim() || null);
    if (input.gatewayRef !== undefined) push('gateway_ref', input.gatewayRef?.trim() || null);
    if (input.operatingSpecs !== undefined) push('operating_specs', input.operatingSpecs?.trim() || null);
    if (input.designCapacity !== undefined) push('design_capacity', input.designCapacity?.trim() || null);
    if (input.energyKw !== undefined) push('energy_kw', input.energyKw);
    if (input.energyKwhPerHour !== undefined) push('energy_kwh_per_hour', input.energyKwhPerHour);
    if (input.criticality !== undefined) push('criticality', input.criticality);
    if (input.conditionGrade !== undefined) push('condition_grade', input.conditionGrade);
    if (input.conditionScore !== undefined) { push('condition_score', input.conditionScore); push('last_assessed_at', new Date().toISOString()); }
    if (input.nameplateJson !== undefined) push('nameplate_json', input.nameplateJson);
    if (input.notes !== undefined) push('notes', input.notes?.trim() || null);
    if (input.status !== undefined) push('status', input.status);
    const moved = (input.siteId !== undefined && input.siteId !== asset.site_id)
      || (input.productionLineId !== undefined && input.productionLineId !== asset.production_line_id);
    if (moved) push('location_changed_at', new Date().toISOString());
    if (sets.length === 0) return this.getMachineAssets().find((a) => a.assetId === assetId)!;
    sets.push('updated_at = ?'); params.push(new Date().toISOString(), assetId);
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(`UPDATE cmms_assets SET ${sets.join(', ')} WHERE id = ?`, params);
      if (moved) {
        this.ctx.db.run(
          `INSERT INTO machine_transfer_history
            (id, asset_id, from_site_id, to_site_id, from_work_center_id, to_work_center_id, from_line_id, to_line_id,
             transferred_at, transferred_by, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'تحديث بيانات الأصل')`,
          [newId('mth'), assetId, asset.site_id ?? null, input.siteId !== undefined ? input.siteId : asset.site_id,
           asset.work_center_id ?? null, asset.work_center_id ?? null,
           asset.production_line_id ?? null, input.productionLineId !== undefined ? input.productionLineId : asset.production_line_id,
           new Date().toISOString(), actor.id]
        );
      }
    });
    this.ctx.audit('تحديث بيانات ماكينة', assetId, { fields: Object.keys(input) });
    return this.getMachineAssets().find((a) => a.assetId === assetId)!;
  }

  // ── Detail ──────────────────────────────────────────────────────────────

  private getChildRows<T>(sql: string, params: any[], map: (r: any) => T): T[] {
    return this.ctx.db.query<any>(sql, params).map(map);
  }

  public getMachineDetail(assetId: string): MachineDetail {
    this.viewActor();
    const asset = this.getMachineAssets().find((a) => a.assetId === assetId);
    if (!asset) throw new Error('الأصل/الماكينة غير موجود.');
    if (asset.isWorkCenterOnly) {
      const empty: MachineDetail = {
        ...asset, components: [], connections: [], sensors: [], limits: [], energyLogs: [], compliance: [],
        transfers: [], assessments: [], pmPlans: [], breakdowns: [], spareParts: [],
        predictive: this.buildPredictive(asset, { sensors: [], compliance: [], assessments: [], pmPlans: [], breakdowns: [] }),
      };
      return empty;
    }
    const components = this.getChildRows<MachineComponent>(
      `SELECT id, asset_id AS assetId, parent_component_id AS parentComponentId, name, code,
              serial_number AS serialNumber, status, installed_at AS installedAt, notes, created_at AS createdAt
       FROM machine_components WHERE asset_id = ? ORDER BY name`, [assetId],
      (r) => ({ ...r }));
    const connections = this.getChildRows<MachineConnection>(
      `SELECT id, asset_id AS assetId, connection_type AS connectionType, name, reference, protocol, endpoint,
              is_active AS isActive, last_seen_at AS lastSeenAt, notes, created_at AS createdAt, updated_at AS updatedAt
       FROM machine_connections WHERE asset_id = ? ORDER BY connection_type, name`, [assetId],
      (r) => ({ ...r, isActive: !!r.isActive }));
    const sensors = this.getChildRows<MachineSensor>(
      `SELECT id, asset_id AS assetId, connection_id AS connectionId, sensor_code AS sensorCode, name,
              signal_type AS signalType, unit, min_value AS minValue, max_value AS maxValue,
              alarm_low AS alarmLow, alarm_high AS alarmHigh, sampling_seconds AS samplingSeconds,
              is_active AS isActive, last_value AS lastValue, last_status AS lastStatus, last_seen_at AS lastSeenAt,
              notes, created_at AS createdAt
       FROM machine_sensors WHERE asset_id = ? ORDER BY sensor_code`, [assetId],
      (r) => ({ ...r, isActive: !!r.isActive }));
    const limits = this.getChildRows<MachineOperatingLimit>(
      `SELECT id, asset_id AS assetId, parameter, target_value AS targetValue, min_value AS minValue,
              max_value AS maxValue, unit, is_critical AS isCritical, notes, created_at AS createdAt
       FROM machine_operating_limits WHERE asset_id = ? ORDER BY parameter`, [assetId],
      (r) => ({ ...r, isCritical: !!r.isCritical }));
    const energyLogs = this.getChildRows<MachineEnergyLog>(
      `SELECT id, asset_id AS assetId, reading_at AS readingAt, kwh, cost, source, notes, created_at AS createdAt
       FROM machine_energy_logs WHERE asset_id = ? ORDER BY reading_at DESC LIMIT 100`, [assetId],
      (r) => ({ ...r, kwh: Number(r.kwh) || 0, cost: Number(r.cost) || 0 }));
    const compliance = this.getChildRows<MachineComplianceRecord>(
      `SELECT id, asset_id AS assetId, record_type AS recordType, reference, performed_at AS performedAt,
              due_at AS dueAt, result, certificate_ref AS certificateRef, performed_by AS performedBy,
              attachment_url AS attachmentUrl, notes, created_at AS createdAt
       FROM machine_compliance_records WHERE asset_id = ? ORDER BY COALESCE(due_at, performed_at) DESC`, [assetId],
      (r) => ({ ...r }));
    const transfers = this.getChildRows<MachineTransferHistory>(
      `SELECT id, asset_id AS assetId, from_site_id AS fromSiteId, to_site_id AS toSiteId,
              from_work_center_id AS fromWorkCenterId, to_work_center_id AS toWorkCenterId,
              from_line_id AS fromLineId, to_line_id AS toLineId, transferred_at AS transferredAt,
              transferred_by AS transferredBy, reason, notes
       FROM machine_transfer_history WHERE asset_id = ? ORDER BY transferred_at DESC`, [assetId],
      (r) => ({ ...r }));
    const assessments = this.getChildRows<MachineConditionAssessment>(
      `SELECT id, asset_id AS assetId, assessed_at AS assessedAt, condition_score AS conditionScore,
              grade, remaining_life_hours AS remainingLifeHours, notes, assessed_by AS assessedBy
       FROM machine_condition_assessments WHERE asset_id = ? ORDER BY assessed_at DESC`, [assetId],
      (r) => ({ ...r }));
    const pmPlans = this.getChildRows(
      `SELECT id, name, next_due_date AS nextDueDate, estimated_duration_min AS estimatedDurationMin, status
       FROM cmms_pm_plans WHERE asset_id = ? OR (work_center_id = ? AND asset_id IS NULL) ORDER BY next_due_date`, [assetId, asset.workCenterId],
      (r) => ({ ...r, estimatedDurationMin: num(r.estimatedDurationMin) }));
    const breakdowns = this.getChildRows(
      `SELECT id, report_number AS reportNumber, reported_at AS reportedAt, description, severity, status
       FROM cmms_breakdowns WHERE asset_id = ? ORDER BY reported_at DESC LIMIT 100`, [assetId], (r) => ({ ...r }));
    const spareParts = this.getChildRows(
      `SELECT sp.id, sp.code, sp.name, sp.stock_qty AS stockQty, sp.unit
       FROM cmms_part_machines pm JOIN cmms_spare_parts sp ON sp.id = pm.spare_part_id
       WHERE pm.asset_id = ? OR (pm.work_center_id = ? AND pm.asset_id IS NULL)`, [assetId, asset.workCenterId],
      (r) => ({ ...r, stockQty: Number(r.stockQty) || 0 }));

    const predictive = this.buildPredictive(asset, { sensors, compliance, assessments, pmPlans, breakdowns });
    return { ...asset, components, connections, sensors, limits, energyLogs, compliance, transfers, assessments, pmPlans, breakdowns, spareParts, predictive };
  }

  private buildPredictive(
    asset: MachineAssetRow,
    extra: {
      sensors: MachineSensor[]; compliance: MachineComplianceRecord[]; assessments: MachineConditionAssessment[];
      pmPlans: Array<{ status: string; nextDueDate: string | null }>; breakdowns: Array<{ severity: string; status: string }>;
    },
  ): MachinePredictiveInsight {
    const factors: string[] = [];
    let score = 0;
    const today = new Date().toISOString().slice(0, 10);
    if (asset.lifeUsedPercent != null && asset.lifeUsedPercent >= 80) {
      score += asset.lifeUsedPercent >= 100 ? 35 : 25;
      factors.push(`استهلاك العمر التشغيلي ${asset.lifeUsedPercent}%`);
    }
    if (asset.mtbfHours != null && asset.mtbfHours < 120 && (asset.openBreakdowns > 0 || asset.mttrMinutes != null)) {
      score += 15; factors.push(`MTBF منخفض (${asset.mtbfHours} ساعة)`);
    }
    if (asset.mttrMinutes != null && asset.mttrMinutes > 240) { score += 15; factors.push(`MTTR مرتفع (${asset.mttrMinutes} دقيقة)`); }
    if ((asset.sensorAlarms || 0) > 0) { score += Math.min(25, (asset.sensorAlarms || 0) * 10); factors.push(`${asset.sensorAlarms} حساس في حالة إنذار`); }
    if (asset.openBreakdowns > 0) { score += Math.min(20, asset.openBreakdowns * 8); factors.push(`${asset.openBreakdowns} عطل مفتوح`); }
    if (asset.conditionScore != null && asset.conditionScore < 60) { score += asset.conditionScore < 40 ? 25 : 15; factors.push(`درجة الحالة ${asset.conditionScore}`); }
    const overduePm = extra.pmPlans.filter((p) => p.status === 'ACTIVE' && p.nextDueDate && p.nextDueDate < today).length;
    if (overduePm > 0) { score += Math.min(15, overduePm * 8); factors.push(`${overduePm} خطة صيانة وقائية متأخرة`); }
    const overdueCompliance = extra.compliance.filter((c) => c.dueAt && c.dueAt < today && c.result !== 'PASS').length;
    if (overdueCompliance > 0) { score += Math.min(15, overdueCompliance * 8); factors.push(`${overdueCompliance} شهادة معايرة/فحص متأخرة`); }
    const recentBreakdowns = extra.breakdowns.filter((b) => b.status !== 'CANCELLED').length;
    if (recentBreakdowns >= 3) { score += 10; factors.push(`${recentBreakdowns} أعطال مسجلة`); }
    score = Math.min(100, Math.round(score));
    const dataPoints = recentBreakdowns + extra.sensors.length + extra.compliance.length + extra.assessments.length + (asset.runtimeHours > 0 ? 1 : 0);
    const dataSufficiency = dataPoints >= 4 && (recentBreakdowns >= 2 || extra.sensors.length > 0);
    const confidence = Math.min(95, 25 + dataPoints * 5 + (dataSufficiency ? 20 : 0));
    const riskLevel: MachinePredictiveInsight['riskLevel'] = score >= 75 ? 'CRITICAL' : score >= 50 ? 'HIGH' : score >= 25 ? 'MEDIUM' : 'LOW';
    const recommendedAction = riskLevel === 'CRITICAL'
      ? 'أوقف الماكينة وأصدر أمر صيانة تصحيحية معتمدة فورًا.'
      : riskLevel === 'HIGH'
        ? 'جدول فحصًا وقائيًا معتمدًا خلال أسبوع وفحص الحساسات والقطع الحرجة.'
        : riskLevel === 'MEDIUM'
          ? 'راقب الحساسات وراجع خطة الصيانة الوقائية عند الاستحقاق.'
          : 'لا يوجد إجراء عاجل؛ استمر في المراقبة الدورية.';
    return {
      assetId: asset.assetId, code: asset.code, name: asset.name, riskLevel, score, confidence, dataSufficiency,
      factors: factors.length ? factors : ['لا توجد عوامل خطر مسجلة'], recommendedAction,
      generatedAt: new Date().toISOString(), createsWorkOrder: false,
    };
  }

  public getPredictiveMaintenanceInsights(assetId?: string): MachinePredictiveInsight[] {
    const assets = this.getMachineAssets();
    const targets = assetId ? assets.filter((a) => a.assetId === assetId) : assets;
    if (assetId && targets.length === 0) throw new Error('الأصل/الماكينة غير موجود.');
    return targets.map((asset) => this.getMachineDetail(asset.assetId).predictive)
      .sort((a, b) => b.score - a.score);
  }

  // ── Child records ───────────────────────────────────────────────────────

  public saveMachineComponent(input: SaveMachineComponentDTO): MachineComponent {
    const actor = this.manageActor();
    this.scopedAsset(input.assetId, actor);
    if (!input.name?.trim()) throw new Error('اسم المكوّن الفرعي مطلوب.');
    const existing = input.id
      ? this.ctx.db.query<any>('SELECT * FROM machine_components WHERE id = ? AND asset_id = ?', [input.id, input.assetId])[0] : null;
    if (input.id && !existing) throw new Error('المكوّن غير موجود.');
    const id = input.id || newId('mcp');
    this.ctx.db.run(
      existing
        ? `UPDATE machine_components SET parent_component_id = ?, name = ?, code = ?, serial_number = ?, status = ?, installed_at = ?, notes = ? WHERE id = ?`
        : `INSERT INTO machine_components (id, asset_id, parent_component_id, name, code, serial_number, status, installed_at, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      existing
        ? [input.parentComponentId || null, input.name.trim(), input.code?.trim() || null, input.serialNumber?.trim() || null,
           input.status || 'ACTIVE', input.installedAt || null, input.notes?.trim() || null, id]
        : [id, input.assetId, input.parentComponentId || null, input.name.trim(), input.code?.trim() || null,
           input.serialNumber?.trim() || null, input.status || 'ACTIVE', input.installedAt || null,
           input.notes?.trim() || null, new Date().toISOString()]
    );
    this.ctx.audit('حفظ مكوّن ماكينة', id, { assetId: input.assetId, name: input.name });
    return this.getMachineDetail(input.assetId).components.find((c) => c.id === id)!;
  }

  public deleteMachineComponent(id: string): void {
    const actor = this.manageActor();
    const row = this.ctx.db.query<any>('SELECT * FROM machine_components WHERE id = ?', [id])[0];
    if (!row) throw new Error('المكوّن غير موجود.');
    this.scopedAsset(row.asset_id, actor);
    this.ctx.db.run('DELETE FROM machine_components WHERE id = ?', [id]);
    this.ctx.audit('حذف مكوّن ماكينة', id, { assetId: row.asset_id });
  }

  public saveMachineConnection(input: SaveMachineConnectionDTO): MachineConnection {
    const actor = this.manageActor();
    this.scopedAsset(input.assetId, actor);
    if (!input.name?.trim()) throw new Error('اسم الاتصال مطلوب.');
    const type = input.connectionType ?? 'PLC';
    if (!['PLC', 'CONTROLLER', 'GATEWAY'].includes(type)) throw new Error('نوع الاتصال غير صالح.');
    const existing = input.id
      ? this.ctx.db.query<any>('SELECT * FROM machine_connections WHERE id = ? AND asset_id = ?', [input.id, input.assetId])[0] : null;
    if (input.id && !existing) throw new Error('الاتصال غير موجود.');
    const id = input.id || newId('mcn');
    const now = new Date().toISOString();
    this.ctx.db.run(
      existing
        ? `UPDATE machine_connections SET connection_type = ?, name = ?, reference = ?, protocol = ?, endpoint = ?, is_active = ?, last_seen_at = ?, notes = ?, updated_at = ? WHERE id = ?`
        : `INSERT INTO machine_connections (id, asset_id, connection_type, name, reference, protocol, endpoint, is_active, last_seen_at, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      existing
        ? [type, input.name.trim(), input.reference?.trim() || null, input.protocol?.trim() || null,
           input.endpoint?.trim() || null, input.isActive === false ? 0 : 1, input.lastSeenAt || null,
           input.notes?.trim() || null, now, id]
        : [id, input.assetId, type, input.name.trim(), input.reference?.trim() || null,
           input.protocol?.trim() || null, input.endpoint?.trim() || null, input.isActive === false ? 0 : 1,
           input.lastSeenAt || null, input.notes?.trim() || null, now, now]
    );
    this.ctx.audit('حفظ اتصال ماكينة', id, { assetId: input.assetId, type });
    return this.getMachineDetail(input.assetId).connections.find((c) => c.id === id)!;
  }

  public deleteMachineConnection(id: string): void {
    const actor = this.manageActor();
    const row = this.ctx.db.query<any>('SELECT * FROM machine_connections WHERE id = ?', [id])[0];
    if (!row) throw new Error('الاتصال غير موجود.');
    this.scopedAsset(row.asset_id, actor);
    this.ctx.db.run('DELETE FROM machine_connections WHERE id = ?', [id]);
  }

  public saveMachineSensor(input: SaveMachineSensorDTO): MachineSensor {
    const actor = this.manageActor();
    this.scopedAsset(input.assetId, actor);
    if (!input.sensorCode?.trim() || !input.name?.trim()) throw new Error('كود واسم الحساس مطلوبان.');
    if (input.minValue != null && input.maxValue != null && Number(input.minValue) > Number(input.maxValue)) throw new Error('نطاق الحساس غير صالح: الحد الأدنى أكبر من الأعلى.');
    if (input.alarmLow != null && input.alarmHigh != null && Number(input.alarmLow) > Number(input.alarmHigh)) throw new Error('حدود إنذار الحساس غير صالحة.');
    if (input.connectionId) {
      const conn = this.ctx.db.query<any>('SELECT id FROM machine_connections WHERE id = ? AND asset_id = ?', [input.connectionId, input.assetId])[0];
      if (!conn) throw new Error('اتصال الحساس غير موجود لنفس الماكينة.');
    }
    const existing = input.id
      ? this.ctx.db.query<any>('SELECT * FROM machine_sensors WHERE id = ? AND asset_id = ?', [input.id, input.assetId])[0] : null;
    if (input.id && !existing) throw new Error('الحساس غير موجود.');
    const dup = this.ctx.db.query<any>(
      'SELECT id FROM machine_sensors WHERE asset_id = ? AND sensor_code = ? AND id != ?',
      [input.assetId, input.sensorCode.trim(), input.id || ''])[0];
    if (dup) throw new Error('كود الحساس مستخدم لنفس الماكينة.');
    const id = input.id || newId('msn');
    this.ctx.db.run(
      existing
        ? `UPDATE machine_sensors SET connection_id = ?, sensor_code = ?, name = ?, signal_type = ?, unit = ?, min_value = ?, max_value = ?, alarm_low = ?, alarm_high = ?, sampling_seconds = ?, is_active = ?, notes = ? WHERE id = ?`
        : `INSERT INTO machine_sensors (id, asset_id, connection_id, sensor_code, name, signal_type, unit, min_value, max_value, alarm_low, alarm_high, sampling_seconds, is_active, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      existing
        ? [input.connectionId || null, input.sensorCode.trim(), input.name.trim(), input.signalType || 'ANALOG',
           input.unit?.trim() || null, input.minValue ?? null, input.maxValue ?? null, input.alarmLow ?? null,
           input.alarmHigh ?? null, input.samplingSeconds ?? null, input.isActive === false ? 0 : 1,
           input.notes?.trim() || null, id]
        : [id, input.assetId, input.connectionId || null, input.sensorCode.trim(), input.name.trim(),
           input.signalType || 'ANALOG', input.unit?.trim() || null, input.minValue ?? null, input.maxValue ?? null,
           input.alarmLow ?? null, input.alarmHigh ?? null, input.samplingSeconds ?? null,
           input.isActive === false ? 0 : 1, input.notes?.trim() || null, new Date().toISOString()]
    );
    this.ctx.audit('حفظ حساس ماكينة', id, { assetId: input.assetId, sensorCode: input.sensorCode });
    return this.getMachineDetail(input.assetId).sensors.find((s) => s.id === id)!;
  }

  public deleteMachineSensor(id: string): void {
    const actor = this.manageActor();
    const row = this.ctx.db.query<any>('SELECT * FROM machine_sensors WHERE id = ?', [id])[0];
    if (!row) throw new Error('الحساس غير موجود.');
    this.scopedAsset(row.asset_id, actor);
    this.ctx.db.run('DELETE FROM machine_sensors WHERE id = ?', [id]);
  }

  public recordMachineSensorReading(input: RecordMachineSensorReadingDTO): MachineSensor {
    const actor = this.manageActor();
    if (!Number.isFinite(Number(input.value))) throw new Error('قيمة قراءة الحساس غير صالحة.');
    const sensor = this.ctx.db.query<any>('SELECT * FROM machine_sensors WHERE id = ?', [input.sensorId])[0];
    if (!sensor) throw new Error('الحساس غير موجود.');
    this.scopedAsset(sensor.asset_id, actor);
    const value = Number(input.value);
    const status = (sensor.alarm_high != null && value > Number(sensor.alarm_high)) || (sensor.alarm_low != null && value < Number(sensor.alarm_low))
      ? 'ALARM'
      : (sensor.max_value != null && value > Number(sensor.max_value)) || (sensor.min_value != null && value < Number(sensor.min_value))
        ? 'WARNING' : 'NORMAL';
    const recordedAt = input.recordedAt || new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `INSERT INTO machine_sensor_readings (id, sensor_id, asset_id, value, status, recorded_at, source)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [newId('msr'), sensor.id, sensor.asset_id, value, status, recordedAt, input.source?.trim() || null]);
      this.ctx.db.run(
        `UPDATE machine_sensors SET last_value = ?, last_status = ?, last_seen_at = ? WHERE id = ?`,
        [value, status, recordedAt, sensor.id]);
    });
    if (status === 'ALARM') this.ctx.audit('إنذار حساس ماكينة', sensor.asset_id, { sensorId: sensor.id, value }, { entityType: 'MACHINE', source: 'DEVICE' });
    return this.getMachineDetail(sensor.asset_id).sensors.find((s) => s.id === sensor.id)!;
  }

  public saveMachineOperatingLimit(input: SaveMachineOperatingLimitDTO): MachineOperatingLimit {
    const actor = this.manageActor();
    this.scopedAsset(input.assetId, actor);
    if (!input.parameter?.trim()) throw new Error('اسم معيار التشغيل مطلوب.');
    if (input.minValue != null && input.maxValue != null && Number(input.minValue) > Number(input.maxValue)) throw new Error('حدود المعيار غير صالحة.');
    if (input.targetValue != null && input.minValue != null && Number(input.targetValue) < Number(input.minValue)) throw new Error('القيمة المستهدفة أقل من الحد الأدنى.');
    if (input.targetValue != null && input.maxValue != null && Number(input.targetValue) > Number(input.maxValue)) throw new Error('القيمة المستهدفة أعلى من الحد الأقصى.');
    const existing = input.id
      ? this.ctx.db.query<any>('SELECT * FROM machine_operating_limits WHERE id = ? AND asset_id = ?', [input.id, input.assetId])[0] : null;
    if (input.id && !existing) throw new Error('المعيار غير موجود.');
    const id = input.id || newId('mlm');
    this.ctx.db.run(
      existing
        ? `UPDATE machine_operating_limits SET parameter = ?, target_value = ?, min_value = ?, max_value = ?, unit = ?, is_critical = ?, notes = ? WHERE id = ?`
        : `INSERT INTO machine_operating_limits (id, asset_id, parameter, target_value, min_value, max_value, unit, is_critical, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      existing
        ? [input.parameter.trim(), input.targetValue ?? null, input.minValue ?? null, input.maxValue ?? null,
           input.unit?.trim() || null, input.isCritical ? 1 : 0, input.notes?.trim() || null, id]
        : [id, input.assetId, input.parameter.trim(), input.targetValue ?? null, input.minValue ?? null,
           input.maxValue ?? null, input.unit?.trim() || null, input.isCritical ? 1 : 0,
           input.notes?.trim() || null, new Date().toISOString()]
    );
    this.ctx.audit('حفظ حد تشغيل ماكينة', id, { assetId: input.assetId, parameter: input.parameter });
    return this.getMachineDetail(input.assetId).limits.find((l) => l.id === id)!;
  }

  public deleteMachineOperatingLimit(id: string): void {
    const actor = this.manageActor();
    const row = this.ctx.db.query<any>('SELECT * FROM machine_operating_limits WHERE id = ?', [id])[0];
    if (!row) throw new Error('المعيار غير موجود.');
    this.scopedAsset(row.asset_id, actor);
    this.ctx.db.run('DELETE FROM machine_operating_limits WHERE id = ?', [id]);
  }

  public recordMachineEnergy(input: RecordMachineEnergyDTO): MachineEnergyLog {
    const actor = this.manageActor();
    this.scopedAsset(input.assetId, actor);
    if (!Number.isFinite(Number(input.kwh)) || Number(input.kwh) < 0) throw new Error('قراءة الطاقة غير صالحة.');
    if (input.cost != null && (!Number.isFinite(Number(input.cost)) || Number(input.cost) < 0)) throw new Error('تكلفة الطاقة غير صالحة.');
    const id = newId('mel');
    const at = input.readingAt || new Date().toISOString();
    this.ctx.db.run(
      `INSERT INTO machine_energy_logs (id, asset_id, reading_at, kwh, cost, source, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.assetId, at, Number(input.kwh), Number(input.cost) || 0, input.source?.trim() || null,
       input.notes?.trim() || null, new Date().toISOString()]);
    this.ctx.audit('تسجيل قراءة طاقة ماكينة', id, { assetId: input.assetId, kwh: input.kwh });
    return this.getMachineDetail(input.assetId).energyLogs.find((e) => e.id === id)!;
  }

  public saveMachineCompliance(input: SaveMachineComplianceDTO): MachineComplianceRecord {
    const actor = this.manageActor();
    this.scopedAsset(input.assetId, actor);
    const type = input.recordType ?? 'CALIBRATION';
    if (!['CALIBRATION', 'INSPECTION', 'SAFETY'].includes(type)) throw new Error('نوع سجل الامتثال غير صالح.');
    const result = input.result ?? 'PASS';
    if (!['PASS', 'FAIL', 'CONDITIONAL'].includes(result)) throw new Error('نتيجة الفحص غير صالحة.');
    if (input.dueAt && input.performedAt && input.dueAt < input.performedAt) throw new Error('تاريخ الاستحقاق قبل تاريخ التنفيذ.');
    const existing = input.id
      ? this.ctx.db.query<any>('SELECT * FROM machine_compliance_records WHERE id = ? AND asset_id = ?', [input.id, input.assetId])[0] : null;
    if (input.id && !existing) throw new Error('سجل الامتثال غير موجود.');
    const id = input.id || newId('mcr');
    this.ctx.db.run(
      existing
        ? `UPDATE machine_compliance_records SET record_type = ?, reference = ?, performed_at = ?, due_at = ?, result = ?, certificate_ref = ?, performed_by = ?, attachment_url = ?, notes = ? WHERE id = ?`
        : `INSERT INTO machine_compliance_records (id, asset_id, record_type, reference, performed_at, due_at, result, certificate_ref, performed_by, attachment_url, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      existing
        ? [type, input.reference?.trim() || null, input.performedAt || null, input.dueAt || null, result,
           input.certificateRef?.trim() || null, input.performedBy?.trim() || null, input.attachmentUrl?.trim() || null,
           input.notes?.trim() || null, id]
        : [id, input.assetId, type, input.reference?.trim() || null, input.performedAt || null,
           input.dueAt || null, result, input.certificateRef?.trim() || null, input.performedBy?.trim() || null,
           input.attachmentUrl?.trim() || null, input.notes?.trim() || null, new Date().toISOString()]
    );
    this.ctx.audit('حفظ سجل امتثال ماكينة', id, { assetId: input.assetId, type, result });
    return this.getMachineDetail(input.assetId).compliance.find((c) => c.id === id)!;
  }

  public deleteMachineCompliance(id: string): void {
    const actor = this.manageActor();
    const row = this.ctx.db.query<any>('SELECT * FROM machine_compliance_records WHERE id = ?', [id])[0];
    if (!row) throw new Error('سجل الامتثال غير موجود.');
    this.scopedAsset(row.asset_id, actor);
    this.ctx.db.run('DELETE FROM machine_compliance_records WHERE id = ?', [id]);
  }

  public transferMachine(input: TransferMachineDTO): MachineAssetRow {
    const actor = this.manageActor();
    const asset = this.scopedAsset(input.assetId, actor);
    if (input.toSiteId) {
      const site = this.ctx.db.query<{ branchId: string | null }>('SELECT branch_id AS branchId FROM sites WHERE id = ?', [input.toSiteId])[0];
      if (!site) throw new Error('المصنع الهدف غير موجود.');
      if (site.branchId && asset.branch_id && site.branchId !== asset.branch_id) throw new Error('المصنع الهدف يتبع فرعاً آخر.');
    }
    if (input.toWorkCenterId) {
      const wc = this.ctx.db.query<{ branchId: string | null }>('SELECT branch_id AS branchId FROM work_centers WHERE id = ?', [input.toWorkCenterId])[0];
      if (!wc) throw new Error('مركز العمل الهدف غير موجود.');
      if (wc.branchId && asset.branch_id && wc.branchId !== asset.branch_id) throw new Error('مركز العمل الهدف يتبع فرعاً آخر.');
    }
    if (input.toLineId) {
      const line = this.ctx.db.query<{ branchId: string | null }>('SELECT branch_id AS branchId FROM production_lines WHERE id = ?', [input.toLineId])[0];
      if (!line) throw new Error('خط الإنتاج الهدف غير موجود.');
      if (line.branchId && asset.branch_id && line.branchId !== asset.branch_id) throw new Error('خط الإنتاج الهدف يتبع فرعاً آخر.');
    }
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `INSERT INTO machine_transfer_history
          (id, asset_id, from_site_id, to_site_id, from_work_center_id, to_work_center_id, from_line_id, to_line_id,
           transferred_at, transferred_by, reason, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId('mth'), input.assetId, asset.site_id ?? null, input.toSiteId ?? null,
         asset.work_center_id ?? null, input.toWorkCenterId ?? null, asset.production_line_id ?? null,
         input.toLineId ?? null, now, actor.id, input.reason?.trim() || null, input.notes?.trim() || null]);
      this.ctx.db.run(
        `UPDATE cmms_assets SET site_id = COALESCE(?, site_id), work_center_id = COALESCE(?, work_center_id),
           production_line_id = COALESCE(?, production_line_id), location_changed_at = ?, updated_at = ? WHERE id = ?`,
        [input.toSiteId ?? null, input.toWorkCenterId ?? null, input.toLineId ?? null, now, now, input.assetId]);
    });
    this.ctx.audit('نقل ماكينة', input.assetId, { toSiteId: input.toSiteId, toWorkCenterId: input.toWorkCenterId });
    return this.getMachineAssets().find((a) => a.assetId === input.assetId)!;
  }

  public assessMachineCondition(input: AssessMachineConditionDTO): MachineConditionAssessment {
    const actor = this.manageActor();
    this.scopedAsset(input.assetId, actor);
    if (input.conditionScore != null && (!Number.isFinite(input.conditionScore) || input.conditionScore < 0 || input.conditionScore > 100)) {
      throw new Error('درجة الحالة يجب أن تكون بين 0 و100.');
    }
    const score = input.conditionScore ?? null;
    const grade = input.grade || (score == null ? null : score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : score >= 40 ? 'D' : 'E');
    const id = newId('mca');
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `INSERT INTO machine_condition_assessments (id, asset_id, assessed_at, condition_score, grade, remaining_life_hours, notes, assessed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.assetId, now, score, grade, input.remainingLifeHours ?? null, input.notes?.trim() || null, actor.id]);
      this.ctx.db.run(
        `UPDATE cmms_assets SET condition_score = COALESCE(?, condition_score), condition_grade = COALESCE(?, condition_grade),
           last_assessed_at = ?, updated_at = ? WHERE id = ?`,
        [score, grade, now, now, input.assetId]);
    });
    this.ctx.audit('تقييم حالة ماكينة', input.assetId, { score, grade });
    return this.getMachineDetail(input.assetId).assessments.find((a) => a.id === id)!;
  }
}
