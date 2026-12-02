import type { ManufacturingContext } from './context';
import type { MachineAssetRow } from './types';

/**
 * Machines & lines board: the CMMS asset register (cmms_assets) anchored on
 * work centers, plus work centers that have no asset record yet. Read-side
 * only — asset CRUD stays in the CMMS maintenance hub.
 */
export class MachinesModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  public getMachineAssets(siteId?: string): MachineAssetRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const wcScope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const wcSite = this.ctx.siteScope(siteId, 'wc');
    const wcSiteClause = wcSite ? ` AND ${wcSite.clause}` : '';
    const wcSiteParams = wcSite?.params ?? [];

    const assets = this.ctx.db.query<any>(
      `SELECT a.id, a.work_center_id AS workCenterId, a.code, a.name, a.category, a.location,
              a.status, a.model, a.serial_number AS serialNumber, a.manufacturer,
              a.capacity_note AS capacityNote, a.power_kw AS powerKw, a.purchase_date AS purchaseDate,
              a.warranty_until AS warrantyUntil, a.commission_date AS commissionDate,
              a.runtime_hours AS runtimeHours,
              wc.code AS wcCode, wc.name AS wcName,
              (SELECT COUNT(*) FROM cmms_breakdowns b
                WHERE b.asset_id = a.id AND b.status IN ('OPEN','ASSIGNED','IN_PROGRESS')) AS openBd,
              (SELECT COUNT(*) FROM cmms_work_orders w
                WHERE w.asset_id = a.id AND w.status NOT IN ('CLOSED','CANCELLED')) AS openWo
       FROM cmms_assets a
       JOIN work_centers wc ON wc.id = a.work_center_id
       WHERE ${wcScope.clause}${wcSiteClause}
       ORDER BY a.code`,
      [...wcScope.params, ...wcSiteParams]
    );

    const rows: MachineAssetRow[] = assets.map((r) => ({
      assetId: String(r.id),
      workCenterId: r.workCenterId ?? null,
      workCenterCode: r.wcCode ?? null,
      workCenterName: r.wcName ?? null,
      code: String(r.code),
      name: String(r.name),
      category: r.category ?? null,
      location: r.location ?? null,
      status: String(r.status ?? 'ACTIVE'),
      model: r.model ?? null,
      serialNumber: r.serialNumber ?? null,
      manufacturer: r.manufacturer ?? null,
      capacityNote: r.capacityNote ?? null,
      powerKw: r.powerKw ?? null,
      purchaseDate: r.purchaseDate ?? null,
      warrantyUntil: r.warrantyUntil ?? null,
      commissionDate: r.commissionDate ?? null,
      runtimeHours: Number(r.runtimeHours) || 0,
      openBreakdowns: Number(r.openBd) || 0,
      openWorkOrders: Number(r.openWo) || 0,
      isWorkCenterOnly: false,
    }));

    // Work centers without a CMMS asset record still appear as machine cards.
    const orphans = this.ctx.db.query<any>(
      `SELECT wc.id, wc.code, wc.name
       FROM work_centers wc
       WHERE wc.is_active = 1 AND ${wcScope.clause}
         AND wc.id NOT IN (SELECT work_center_id FROM cmms_assets WHERE work_center_id IS NOT NULL)
       ORDER BY wc.code`,
      wcScope.params
    );
    for (const r of orphans) {
      rows.push({
        assetId: `wc-${r.id}`,
        workCenterId: String(r.id),
        workCenterCode: String(r.code),
        workCenterName: String(r.name),
        code: String(r.code),
        name: String(r.name),
        category: 'ماكينة',
        location: null,
        status: 'ACTIVE',
        model: null,
        serialNumber: null,
        manufacturer: null,
        capacityNote: null,
        powerKw: null,
        purchaseDate: null,
        warrantyUntil: null,
        commissionDate: null,
        runtimeHours: 0,
        openBreakdowns: 0,
        openWorkOrders: 0,
        isWorkCenterOnly: true,
      });
    }
    return rows;
  }
}
