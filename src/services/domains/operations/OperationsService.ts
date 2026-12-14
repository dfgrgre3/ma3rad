import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { unscaleMoneyRow } from '../../../utils/money';
import { InventoryCostingService } from '../inventory/InventoryCostingService';
import { BranchService } from '../organization/BranchService';
import { CentralUsageLimitService } from '../licensing/CentralUsageLimitService';
import { isWarehouseType, type WarehouseType } from '../../../types/products/catalog';
import type { PaymentType, SalesInvoice } from '../../../types';
import { SalesService } from '../sales/SalesService';

export interface Branch {
  id: string;
  code: string;
  name: string;
  phone?: string | null;
  phone2?: string | null;
  taxNumber?: string | null;
  address?: string | null;
  city?: string | null;
  managerId?: string | null;
  managerName?: string;
  companyId?: string | null;
  companyName?: string | null;
  companyCurrency?: string | null;
  deviceType?: string | null;
  activationCode?: string | null;
  isMain: boolean;
  isActive: boolean;
  warehousesCount?: number;
  createdAt: string;
}

export interface WarehouseRow {
  id: string;
  name: string;
  code: string;
  warehouseType: WarehouseType;
  location?: string | null;
  branchId?: string | null;
  branchName?: string;
  isDefault: boolean;
  isActive: boolean;
  productsCount?: number;
  stockValue?: number;
  createdAt: string;
}

export interface Driver {
  id: string;
  code: string;
  employeeId?: string | null;
  fullName: string;
  phone: string;
  nationalId?: string | null;
  licenseNumber?: string | null;
  licenseExpiresAt?: string | null;
  branchId?: string | null;
  isActive: boolean;
  notes?: string | null;
  createdAt: string;
  tripsCount?: number;
}

export interface Vehicle {
  id: string;
  code: string;
  plateNumber: string;
  vehicleType: string;
  make?: string | null;
  model?: string | null;
  year?: number | null;
  capacityKg?: number | null;
  assignedDriverId?: string | null;
  assignedDriverName?: string;
  licenseExpiresAt?: string | null;
  insuranceExpiresAt?: string | null;
  status: 'AVAILABLE' | 'ON_DELIVERY' | 'MAINTENANCE' | 'OUT_OF_SERVICE';
  isActive: boolean;
  notes?: string | null;
  createdAt: string;
}

export interface Delivery {
  id: string;
  deliveryNumber: string;
  date: string;
  customerId: string;
  customerName?: string;
  customerPhone?: string;
  address: string;
  city?: string | null;
  driverId?: string | null;
  driverName?: string;
  vehicleId?: string | null;
  plateNumber?: string;
  scheduledAt?: string | null;
  deliveredAt?: string | null;
  deliveryFee: number;
  totalQuantityM2: number;
  status: 'PENDING' | 'SCHEDULED' | 'IN_TRANSIT' | 'DELIVERED' | 'FAILED' | 'CANCELLED';
  failureReason?: string | null;
  notes?: string | null;
  warehouseId?: string | null;
  requiresShipmentQc?: boolean;
  invoiceId?: string | null;
  orderId?: string | null;
  updatedAt?: string;
  createdAt: string;
}

export interface DeliveryItem {
  id: string;
  deliveryId: string;
  productId: string;
  productName: string;
  quantityM2: number;
  boxesCount: number;
  deliveredM2: number;
  productBatchId?: string | null;
  lotNumber?: string | null;
  batchNumber?: string | null;
  notes?: string | null;
}

export interface ShipmentQcCheck {
  id: string;
  deliveryId: string;
  invoiceId?: string | null;
  result: 'PASS' | 'FAIL' | 'CONDITIONAL';
  packagingOk: boolean;
  quantitiesOk: boolean;
  findings?: string | null;
  checkedBy?: string | null;
  checkedByName?: string | null;
  checkedAt: string;
}

export class OperationsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requireManage(permission: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    PermissionService.require(actor, 'operations.update');
  }

  // ── Branches ───────────────────────────────────────────────────────────────
  public getBranches(search = '', includeAllAuthorizedBranches = false): Branch[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.branches.branches.view');
    PermissionService.require(actor, 'operations.view');
    const scope = this.branchAccess.sqlScope('b.id', undefined, actor, includeAllAuthorizedBranches);
    let sql = `
      SELECT b.*, u.full_name AS manager_name, sb.device_type AS deviceType, sb.activation_code AS activationCode,
        c.name AS company_name, c.currency AS company_currency,
        (SELECT COUNT(*) FROM warehouses w WHERE w.branch_id = b.id AND w.is_active = 1) AS warehouses_count
      FROM branches b
      LEFT JOIN users u ON u.id = b.manager_id
      LEFT JOIN sync_branches sb ON sb.branch_id = b.id
      LEFT JOIN companies c ON c.id = b.company_id
      WHERE ${scope.clause}`;
    const params: any[] = [...scope.params];
    if (search.trim()) {
      sql += ` AND (b.name LIKE ? OR b.code LIKE ? OR b.address LIKE ? OR b.city LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }
    sql += ` ORDER BY b.is_main DESC, b.name`;
    return this.db.query<Branch>(sql, params).map((b) => ({
      ...b,
      isMain: Boolean(b.isMain),
      isActive: Boolean(b.isActive),
      deviceType: b.deviceType ?? null,
      activationCode: b.activationCode ?? null,
    }));
  }

  public createBranch(input: {
    name: string;
    phone?: string;
    phone2?: string;
    taxNumber?: string;
    address?: string;
    city?: string;
    deviceType?: string;
    deviceName?: string;
    managerId?: string;
    managerName?: string;
    permissions?: string[];
    notes?: string;
    companyId?: string;
    isDefault?: boolean;
  }): Branch {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('ui.branches.branches.manage');
    PermissionService.require(AuthService.getCurrentUser(), 'ui.branches.branches.create');
    PermissionService.require(AuthService.getCurrentUser(), 'ui.branches.branches.access_all');
    CentralUsageLimitService.assertWithin('maxBranches');
    const trimmedName = input.name?.trim();
    if (!trimmedName) throw new Error('اسم الفرع مطلوب.');
    const id = `br_${uuidv4().substring(0, 8)}`;
    const deviceType = (input.deviceType || 'WINDOWS').trim().toUpperCase();
    const permissionList = Array.isArray(input.permissions) ? input.permissions.filter(Boolean).map((p) => String(p).trim()).filter(Boolean) : [];
    const actor = AuthService.requireAuth();
    const accessibleBranchIds = this.branchAccess.getAccessibleBranchIds(actor);
    const companyId = input.companyId || (accessibleBranchIds === null
      ? this.db.query<{ companyId: string }>(
        'SELECT company_id AS companyId FROM branches WHERE is_main = 1 AND company_id IS NOT NULL LIMIT 1'
      )[0]?.companyId
      : accessibleBranchIds.length
        ? this.db.query<{ companyId: string }>(
          `SELECT company_id AS companyId FROM branches
           WHERE id IN (${accessibleBranchIds.map(() => '?').join(', ')})
             AND company_id IS NOT NULL
           ORDER BY is_main DESC, id ASC LIMIT 1`,
          accessibleBranchIds
        )[0]?.companyId
        : undefined);
    if (!companyId) throw new Error('تعذر تحديد الشركة المالكة للفرع الجديد.');
    const company = this.db.query<{ isActive: number }>(
      'SELECT is_active AS isActive FROM companies WHERE id = ?',
      [companyId]
    )[0];
    if (!company || Number(company.isActive) !== 1) throw new Error('الشركة المحددة غير موجودة أو غير نشطة.');
    this.branchAccess.requireCompanyAccess(companyId, actor);
    if (input.managerId && !this.db.query(
      'SELECT id FROM users WHERE id = ? AND is_active = 1',
      [input.managerId]
    ).length) {
      throw new Error('المسؤول المحدد غير موجود أو غير نشط.');
    }
    const notesPayload = {
      deviceType,
      deviceName: input.deviceName?.trim() || null,
      managerName: input.managerName?.trim() || null,
      permissions: permissionList,
      createdFrom: 'branch-onboarding',
    };
    const activationCode = `BR-${uuidv4().slice(0, 8).toUpperCase()}`;
    return this.db.executeTransaction((db) => {
      const code = db.nextNumber('BR');
      const notes = input.notes || JSON.stringify(notesPayload);
      if (input.isDefault) {
        db.run('UPDATE branches SET is_main = 0 WHERE is_main = 1');
      }
      db.run(
        `INSERT INTO branches
           (id, code, name, phone, phone2, tax_number, address, city, manager_id, company_id, is_main, is_active, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        [
          id, code, trimmedName, input.phone?.trim() || null, input.phone2?.trim() || null,
          input.taxNumber?.trim() || null, input.address?.trim() || null,
          input.city?.trim() || null, input.managerId || null, companyId, input.isDefault ? 1 : 0, notes,
        ]
      );
      if (input.managerId) {
        db.run(
          'INSERT OR IGNORE INTO users_branches (user_id, branch_id) VALUES (?, ?)',
          [input.managerId, id]
        );
      }
      db.run(
        `INSERT INTO cash_registers (id, name, current_balance, is_default, is_active, branch_id)
         VALUES (?, ?, 0, 1, 1, ?)`,
        [`cr_${id}`, `الخزينة الرئيسية - ${code}`, id]
      );
      db.run(
        `INSERT OR REPLACE INTO sync_branches (branch_id, tenant_id, name, status, is_verified, verified_at, authorized_by, device_type, activation_code, last_contact_at, last_sync_at, updated_at)
         VALUES (?, ?, ?, 'ACTIVE', 1, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [id, null, trimmedName, new Date().toISOString(), AuthService.getCurrentUser()?.id || null, deviceType, activationCode]
      );
      const branch = db.query<Branch>(`
        SELECT b.*, u.full_name AS manager_name, c.name AS company_name, c.currency AS company_currency
        FROM branches b
        LEFT JOIN users u ON u.id = b.manager_id
        LEFT JOIN companies c ON c.id = b.company_id
        WHERE b.id = ?
      `, [id])[0];
      if (!branch) throw new Error('تعذر قراءة بيانات الفرع بعد إنشائه.');
      return {
        ...branch,
        isMain: Boolean(branch.isMain),
        isActive: Boolean(branch.isActive),
        deviceType,
        activationCode,
        notes,
      };
    });
  }

  public toggleBranch(id: string, active: boolean): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    new BranchService().setBranchActive(id, active);
  }

  // ── Warehouses ─────────────────────────────────────────────────────────────
  private warehouseHasStockHistory(warehouseId: string): boolean {
    const checks = [
      'SELECT 1 FROM warehouse_stock WHERE warehouse_id = ? AND (quantity_m2 <> 0 OR reserved_m2 <> 0) LIMIT 1',
      'SELECT 1 FROM inventory_transactions WHERE warehouse_id = ? LIMIT 1',
      'SELECT 1 FROM inventory_cost_layers WHERE warehouse_id = ? LIMIT 1',
      'SELECT 1 FROM sales_invoices WHERE warehouse_id = ? LIMIT 1',
      'SELECT 1 FROM purchase_invoices WHERE warehouse_id = ? LIMIT 1',
      'SELECT 1 FROM stock_transfers WHERE from_warehouse_id = ? OR to_warehouse_id = ? OR transit_warehouse_id = ? LIMIT 1',
    ];
    for (const sql of checks) {
      const params = sql.includes('transit_warehouse_id') ? [warehouseId, warehouseId, warehouseId] : [warehouseId];
      if (this.db.query<any>(sql, params).length) return true;
    }
    return false;
  }

  public getWarehouses(search = ''): WarehouseRow[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.warehouses.warehouses.view');
    PermissionService.require(actor, 'operations.view');
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const fifo = InventoryCostingService.costingMethod(this.db) === 'FIFO';
    const valueExpr = fifo
      ? `(SELECT COALESCE(SUM(icl.quantity_remaining * icl.unit_cost), 0) / 100.0 FROM inventory_cost_layers icl WHERE icl.warehouse_id = w.id AND icl.quantity_remaining > 0)`
      : `(SELECT COALESCE(SUM(ws.quantity_m2 * p.cost_price), 0) / 100.0 FROM warehouse_stock ws JOIN products p ON p.id = ws.product_id WHERE ws.warehouse_id = w.id)`;
    let sql = `
      SELECT w.*, b.name AS branch_name,
        (SELECT COUNT(DISTINCT ws.product_id) FROM warehouse_stock ws WHERE ws.warehouse_id = w.id AND ws.quantity_m2 > 0) AS products_count,
        ${valueExpr} AS stock_value
      FROM warehouses w LEFT JOIN branches b ON b.id = w.branch_id WHERE ${scope.clause}`;
    const params: any[] = [...scope.params];
    if (search.trim()) {
      sql += ` AND (w.name LIKE ? OR w.code LIKE ? OR w.location LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }
    sql += ` ORDER BY w.is_default DESC, w.name`;
    return this.db.query<WarehouseRow>(sql, params).map((w) => ({
      ...w,
      isDefault: Boolean(w.isDefault),
      isActive: Boolean(w.isActive),
    }));
  }

  public createWarehouse(input: {
    name: string;
    location?: string;
    branchId?: string;
    warehouseType?: WarehouseType;
  }): WarehouseRow {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('warehouses.manage');
    CentralUsageLimitService.assertWithin('maxWarehouses');
    if (!input.name.trim()) throw new Error('اسم المخزن مطلوب.');
    const warehouseType = input.warehouseType ?? 'BRANCH_WAREHOUSE';
    if (!isWarehouseType(warehouseType)) throw new Error('نوع المخزن غير صالح.');
    const actor = AuthService.requireAuth();
    const branchId = input.branchId
      ? (this.branchAccess.requireBranchAccess(input.branchId, actor), input.branchId)
      : this.branchAccess.getDefaultAccessibleBranchId(actor);
    const id = `wh_${uuidv4().substring(0, 8)}`;
    return this.db.executeTransaction((db) => {
      const code = db.nextNumber('WH');
      const companyId = db.query<{ companyId: string | null }>(
        'SELECT company_id AS companyId FROM branches WHERE id = ?',
        [branchId]
      )[0]?.companyId ?? null;
      db.run(
        `INSERT INTO warehouses (id, name, code, location, warehouse_type, branch_id, company_id, is_default, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1)`,
        [id, input.name.trim(), code, input.location || null, warehouseType, branchId, companyId]
      );
      return this.getWarehouses().find((w) => w.id === id)!;
    });
  }

  public updateWarehouseType(id: string, warehouseType: WarehouseType): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    const actor = AuthService.requireAuth();
    this.requireManage('warehouses.manage');
    if (!isWarehouseType(warehouseType)) throw new Error('نوع المخزن غير صالح.');
    this.getManageableWarehouse(id, actor);
    this.db.run('UPDATE warehouses SET warehouse_type = ? WHERE id = ?', [warehouseType, id]);
  }

  public updateWarehouse(id: string, input: {
    name: string;
    location?: string;
    branchId?: string;
    warehouseType?: WarehouseType;
  }): WarehouseRow {
    ModuleRegistryService.assertModuleEnabled('operations');
    const actor = AuthService.requireAuth();
    this.requireManage('warehouses.manage');
    const warehouse = this.getManageableWarehouse(id, actor);
    const name = input.name.trim();
    if (!name) throw new Error('اسم المخزن مطلوب.');
    if (input.warehouseType && !isWarehouseType(input.warehouseType)) {
      throw new Error('نوع المخزن غير صالح.');
    }
    if (this.db.query<{ id: string }>('SELECT id FROM warehouses WHERE name = ? AND id <> ?', [name, id]).length) {
      throw new Error('يوجد مخزن آخر بهذا الاسم.');
    }

    let branchId = warehouse.branchId;
    let companyId = this.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM warehouses WHERE id = ?',
      [id]
    )[0]?.companyId ?? null;
    if (input.branchId && input.branchId !== branchId) {
    if (this.warehouseHasStockHistory(id)) {
      throw new Error('لا يمكن تغيير فرع/شركة مستودع يملك تاريخاً مخزنياً (أرصدة أو حركات أو فواتير أو طبقات تكلفة).');
    }
      this.branchAccess.requireBranchAccess(input.branchId, actor);
      const branch = this.db.query<{ companyId: string | null; isActive: number }>(
        'SELECT company_id AS companyId, is_active AS isActive FROM branches WHERE id = ?',
        [input.branchId]
      )[0];
      if (!branch || Number(branch.isActive) !== 1) throw new Error('الفرع المحدد غير موجود أو غير نشط.');
      branchId = input.branchId;
      companyId = branch.companyId;
    }

    this.db.run(
      `UPDATE warehouses SET name = ?, location = ?, warehouse_type = COALESCE(?, warehouse_type),
        branch_id = ?, company_id = ? WHERE id = ?`,
      [name, input.location?.trim() || null, input.warehouseType ?? null, branchId, companyId, id]
    );
    return this.getWarehouses().find((warehouseRow) => warehouseRow.id === id)!;
  }

  public setWarehouseActive(id: string, active: boolean): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    const actor = AuthService.requireAuth();
    this.requireManage('warehouses.manage');
    const warehouse = this.getManageableWarehouse(id, actor);
    this.db.executeTransaction((db) => {
      const current = db.query<{ isActive: number; isDefault: number }>(
        'SELECT is_active AS isActive, is_default AS isDefault FROM warehouses WHERE id = ?',
        [id]
      )[0];
      if (!current) throw new Error('المخزن غير موجود.');
      if (active) {
        db.run('UPDATE warehouses SET is_active = 1 WHERE id = ?', [id]);
        return;
      }

      const hasStock = db.query<{ id: string }>(
        `SELECT id FROM warehouse_stock
         WHERE warehouse_id = ? AND (
           ABS(COALESCE(quantity_m2, 0)) > 0.000001 OR ABS(COALESCE(reserved_m2, 0)) > 0.000001
         )
         LIMIT 1`,
        [id]
      ).length > 0;
      if (hasStock) throw new Error('لا يمكن تعطيل المخزن قبل نقل جميع الأرصدة وإلغاء الحجوزات المرتبطة به.');

      if (Number(current.isDefault)) {
        const replacement = db.query<{ id: string }>(
          `SELECT id FROM warehouses
           WHERE branch_id IS ? AND is_active = 1 AND id <> ?
           ORDER BY name, id LIMIT 1`,
          [warehouse.branchId ?? null, id]
        )[0];
        if (!replacement) throw new Error('لا يمكن تعطيل المخزن الافتراضي قبل تفعيل مخزن آخر وتعيينه افتراضياً.');
        db.run('UPDATE warehouses SET is_default = 0 WHERE branch_id IS ?', [warehouse.branchId ?? null]);
        db.run('UPDATE warehouses SET is_default = 1 WHERE id = ?', [replacement.id]);
      }
      db.run('UPDATE warehouses SET is_active = 0, is_default = 0 WHERE id = ?', [id]);
    });
  }

  public setDefaultWarehouse(id: string): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    const actor = AuthService.requireAuth();
    this.requireManage('warehouses.manage');
    const warehouse = this.getManageableWarehouse(id, actor);
    this.db.executeTransaction((db) => {
      const current = db.query<{ isActive: number }>(
        'SELECT is_active AS isActive FROM warehouses WHERE id = ?',
        [id]
      )[0];
      if (!current || Number(current.isActive) !== 1) throw new Error('يجب تفعيل المخزن قبل تعيينه افتراضياً.');
      db.run('UPDATE warehouses SET is_default = 0 WHERE branch_id IS ?', [warehouse.branchId ?? null]);
      db.run('UPDATE warehouses SET is_default = 1 WHERE id = ?', [id]);
    });
  }

  private getManageableWarehouse(id: string, actor: ReturnType<typeof AuthService.requireAuth>): { branchId: string | null } {
    const warehouse = this.db.query<{ branchId: string | null }>(
      'SELECT branch_id AS branchId FROM warehouses WHERE id = ?',
      [id]
    )[0];
    if (!warehouse) throw new Error('المخزن غير موجود.');

    const branchIds = warehouse.branchId
      ? [warehouse.branchId]
      : this.db.query<{ branchId: string }>(
        'SELECT branch_id AS branchId FROM branch_warehouses WHERE warehouse_id = ?',
        [id]
      ).map((row) => row.branchId);
    const currentBranchId = this.branchAccess.getCurrentBranchId(actor);
    if (!branchIds.includes(currentBranchId)) throw new Error('المخزن لا يتبع الفرع النشط الحالي.');
    this.branchAccess.requireBranchAuthorization(currentBranchId, actor);
    return warehouse;
  }

  // ── Drivers ────────────────────────────────────────────────────────────────
  public getDrivers(search = ''): Driver[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.drivers.drivers.view');
    PermissionService.require(actor, 'operations.view');
    let sql = `
      SELECT d.*, (SELECT COUNT(*) FROM deliveries dl WHERE dl.driver_id = d.id) AS trips_count
      FROM drivers d WHERE 1 = 1`;
    const params: any[] = [];
    if (search.trim()) {
      sql += ` AND (d.full_name LIKE ? OR d.phone LIKE ? OR d.license_number LIKE ? OR d.code LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }
    sql += ` ORDER BY d.full_name`;
    return this.db.query<Driver>(sql, params).map((d) => ({ ...d, isActive: Boolean(d.isActive) }));
  }

  public createDriver(input: {
    fullName: string; phone: string; licenseNumber?: string; licenseExpiresAt?: string; notes?: string;
  }): Driver {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('drivers.manage');
    if (!input.fullName.trim() || !input.phone.trim()) throw new Error('اسم السائق والهاتف مطلوبان.');
    const id = `drv_${uuidv4().substring(0, 8)}`;
    return this.db.executeTransaction((db) => {
      const code = db.nextNumber('DRV');
      db.run(
        `INSERT INTO drivers (id, code, full_name, phone, license_number, license_expires_at, notes, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [id, code, input.fullName.trim(), input.phone.trim(), input.licenseNumber || null, input.licenseExpiresAt || null, input.notes || null]
      );
      return this.getDrivers().find((d) => d.id === id)!;
    });
  }

  public toggleDriver(id: string, active: boolean): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('drivers.manage');
    this.db.run(`UPDATE drivers SET is_active = ? WHERE id = ?`, [active ? 1 : 0, id]);
  }

  // ── Vehicles ───────────────────────────────────────────────────────────────
  public getVehicles(search = ''): Vehicle[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.vehicles.vehicles.view');
    PermissionService.require(actor, 'operations.view');
    let sql = `
      SELECT v.*, d.full_name AS assigned_driver_name
      FROM vehicles v LEFT JOIN drivers d ON d.id = v.assigned_driver_id WHERE 1 = 1`;
    const params: any[] = [];
    if (search.trim()) {
      sql += ` AND (v.plate_number LIKE ? OR v.model LIKE ? OR v.make LIKE ? OR v.code LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }
    sql += ` ORDER BY v.plate_number`;
    return this.db.query<Vehicle>(sql, params).map((v) => ({ ...v, isActive: Boolean(v.isActive) }));
  }

  public createVehicle(input: {
    plateNumber: string; vehicleType?: string; make?: string; model?: string; year?: number;
    capacityKg?: number; assignedDriverId?: string; licenseExpiresAt?: string; insuranceExpiresAt?: string;
  }): Vehicle {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('vehicles.manage');
    if (!input.plateNumber.trim()) throw new Error('رقم اللوحة مطلوب.');
    const dup = this.db.query(`SELECT id FROM vehicles WHERE plate_number = ?`, [input.plateNumber.trim()])[0];
    if (dup) throw new Error('رقم اللوحة مسجل بالفعل.');

    const id = `veh_${uuidv4().substring(0, 8)}`;
    return this.db.executeTransaction((db) => {
      const code = db.nextNumber('VEH');
      db.run(
        `INSERT INTO vehicles (id, code, plate_number, vehicle_type, make, model, year, capacity_kg,
          assigned_driver_id, license_expires_at, insurance_expires_at, status, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AVAILABLE', 1)`,
        [
          id, code, input.plateNumber.trim(), input.vehicleType || 'TRUCK', input.make || null,
          input.model || null, input.year || null, input.capacityKg || 0, input.assignedDriverId || null,
          input.licenseExpiresAt || null, input.insuranceExpiresAt || null,
        ]
      );
      return this.getVehicles().find((v) => v.id === id)!;
    });
  }

  public updateVehicleStatus(id: string, status: Vehicle['status']): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('vehicles.manage');
    this.db.run(`UPDATE vehicles SET status = ? WHERE id = ?`, [status, id]);
  }

  public getCustomersForSelect(): Array<{ id: string; name: string; phone?: string | null; address?: string | null; city?: string | null }> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'customers.view');
    const scope = this.branchAccess.companyScope('company_id', actor);
    return this.db.query(
      `SELECT id, name, phone, address, city FROM customers WHERE ${scope.clause} ORDER BY name`,
      scope.params
    );
  }

  // ── Deliveries ─────────────────────────────────────────────────────────────
  public getDeliveries(search = '', status = 'ALL'): Delivery[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.deliveries.deliveries.view');
    PermissionService.require(actor, 'operations.view');
    let sql = `
      SELECT dl.*, c.name AS customer_name, c.phone AS customer_phone,
        d.full_name AS driver_name, v.plate_number
      FROM deliveries dl
      JOIN customers c ON c.id = dl.customer_id
      LEFT JOIN drivers d ON d.id = dl.driver_id
      LEFT JOIN vehicles v ON v.id = dl.vehicle_id
      WHERE 1 = 1`;
    const params: any[] = [];
    if (status !== 'ALL') { sql += ` AND dl.status = ?`; params.push(status); }
    if (search.trim()) {
      sql += ` AND (dl.delivery_number LIKE ? OR c.name LIKE ? OR dl.address LIKE ? OR d.full_name LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }
    sql += ` ORDER BY dl.date DESC, dl.created_at DESC`;
    return this.db.query<any>(sql, params).map((row) => ({
      ...unscaleMoneyRow(row, ['delivery_fee']),
      warehouseId: row.warehouse_id ?? row.warehouseId,
      requiresShipmentQc: !!(row.requires_shipment_qc ?? row.requiresShipmentQc),
      invoiceId: row.invoice_id ?? row.invoiceId ?? null,
      orderId: row.order_id ?? row.orderId ?? null,
      updatedAt: row.updated_at ?? row.updatedAt ?? null,
    }));
  }

  public getDelivery(id: string): Delivery | null {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.deliveries.deliveries.view');
    PermissionService.require(actor, 'operations.view');
    const row = this.db.query<any>(
      `SELECT dl.*, c.name AS customer_name, c.phone AS customer_phone,
              d.full_name AS driver_name, v.plate_number
       FROM deliveries dl
       JOIN customers c ON c.id = dl.customer_id
       LEFT JOIN drivers d ON d.id = dl.driver_id
       LEFT JOIN vehicles v ON v.id = dl.vehicle_id
       WHERE dl.id = ?`,
      [id]
    )[0];
    if (!row) return null;
    return {
      ...unscaleMoneyRow(row, ['delivery_fee']),
      warehouseId: row.warehouse_id ?? row.warehouseId,
      requiresShipmentQc: !!(row.requires_shipment_qc ?? row.requiresShipmentQc),
      invoiceId: row.invoice_id ?? row.invoiceId ?? null,
      orderId: row.order_id ?? row.orderId ?? null,
      updatedAt: row.updated_at ?? row.updatedAt ?? null,
    };
  }

  public createDelivery(input: {
    customerId: string; address: string; city?: string; date?: string;
    driverId?: string; vehicleId?: string; scheduledAt?: string; deliveryFee?: number; notes?: string;
    requiresShipmentQc?: boolean; invoiceId?: string; orderId?: string;
  }): Delivery {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('deliveries.manage');
    if (!input.customerId) throw new Error('يجب اختيار العميل.');
    if (!input.address.trim()) throw new Error('عنوان التسليم مطلوب.');

    const warehouse = this.db.query<{ id: string }>(`SELECT id FROM warehouses WHERE is_active = 1 ORDER BY is_default DESC LIMIT 1`)[0];
    if (!warehouse) throw new Error('لا يوجد مخزن نشط لتسجيل الشحنة.');

    const actor = AuthService.requireAuth();
    const id = `dlv_${uuidv4().substring(0, 8)}`;
    return this.db.executeTransaction((db) => {
      const deliveryNumber = db.nextNumber('DLV');
      db.run(
        `INSERT INTO deliveries (id, delivery_number, date, customer_id, warehouse_id, driver_id, vehicle_id,
          address, city, scheduled_at, delivery_fee, status, notes, created_by, branch_id, requires_shipment_qc,
          invoice_id, order_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ROUND(?*100), 'PENDING', ?, ?, ?, ?, ?, ?)`,
        [
          id, deliveryNumber, input.date || localDateString(), input.customerId,
          warehouse.id, input.driverId || null, input.vehicleId || null, input.address.trim(),
          input.city || null, input.scheduledAt || null, input.deliveryFee || 0, input.notes || null, actor.id,
          this.branchAccess.getCurrentBranchId(actor), input.requiresShipmentQc ? 1 : 0,
          input.invoiceId || null, input.orderId || null,
        ]
      );
      return this.getDeliveries().find((d) => d.id === id)!;
    });
  }

  public updateDeliveryStatus(id: string, status: Delivery['status'], failureReason?: string): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('deliveries.manage');
    if (status === 'IN_TRANSIT' || status === 'DELIVERED') {
      const delivery = this.db.query<{ requiresShipmentQc: number }>(
        `SELECT requires_shipment_qc AS requiresShipmentQc FROM deliveries WHERE id = ?`, [id]
      )[0];
      if (delivery?.requiresShipmentQc) {
        const latest = this.db.query<{ result: string }>(
          `SELECT result FROM shipment_qc_checks WHERE delivery_id = ? ORDER BY checked_at DESC, created_at DESC LIMIT 1`, [id]
        )[0];
        if (latest?.result !== 'PASS') {
          throw new Error('لا يمكن بدء/تأكيد الشحنة قبل اجتياز فحص ما قبل الشحن بنجاح.');
        }
      }
    }
    this.db.run(
      `UPDATE deliveries SET status = ?, failure_reason = ?, delivered_at = ?, updated_at = ? WHERE id = ?`,
      [
        status, failureReason || null,
        status === 'DELIVERED' ? new Date().toISOString() : null,
        new Date().toISOString(), id,
      ]
    );
    if (status === 'DELIVERED' || status === 'IN_TRANSIT') {
      const vehicle = this.db.query<{ vehicleId: string | null }>(`SELECT vehicle_id FROM deliveries WHERE id = ?`, [id])[0];
      if (vehicle?.vehicleId) {
        this.db.run(`UPDATE vehicles SET status = ? WHERE id = ?`, [status === 'DELIVERED' ? 'AVAILABLE' : 'ON_DELIVERY', vehicle.vehicleId]);
      }
    }
  }

  /**
   * Issue a sales invoice for a delivered shipment and link it back onto the
   * delivery (`deliveries.invoice_id`). Order-linked deliveries reuse the
   * negotiated order prices (line discount prorated by delivered fraction);
   * standalone deliveries fall back to the product list price.
   */
  public async convertDeliveryToInvoice(deliveryId: string, options: {
    paymentType?: PaymentType;
    paidAmount?: number;
    shiftId?: string;
    notes?: string;
  } = {}): Promise<SalesInvoice> {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('deliveries.manage');
    const delivery = (await this.db.queryAsync<Record<string, any>>(
      `SELECT * FROM deliveries WHERE id = ?`, [deliveryId]
    ))[0];
    if (!delivery) throw new Error('أمر التسليم غير موجود.');
    if (delivery.status !== 'DELIVERED') {
      throw new Error('لا يمكن إصدار فاتورة إلا بعد تأكيد تسليم الأمر.');
    }
    if (delivery.invoice_id) throw new Error('تم إصدار فاتورة لهذا التسليم بالفعل.');

    const rows = await this.db.queryAsync<Record<string, any>>(
      `SELECT di.product_id AS productId, di.product_name AS productName,
              di.quantity_m2 AS quantityM2, di.boxes_count AS boxesCount,
              di.delivered_m2 AS deliveredM2, p.selling_price_m2 AS sellingPriceM2
       FROM delivery_items di
       LEFT JOIN products p ON p.id = di.product_id
       WHERE di.delivery_id = ?
       ORDER BY di.id`,
      [deliveryId]
    );
    const items = rows
      .map((r): Record<string, any> & { qty: number } => ({
        ...r,
        qty: Number(r.deliveredM2) > 0.0001 ? Number(r.deliveredM2) : Number(r.quantityM2),
      }))
      .filter((r) => r.qty > 0.0001);
    if (!items.length) throw new Error('أمر التسليم لا يحتوي على بنود مُسلَّمة.');

    const orderPrices = new Map<string, { unitPrice: number; discount: number; qty: number }>();
    if (delivery.order_id) {
      for (const oi of await this.db.queryAsync<Record<string, any>>(
        `SELECT product_id AS productId, unit_price AS unitPrice,
                discount_amount AS discountAmount, quantity_m2 AS quantityM2
         FROM order_items WHERE order_id = ?`,
        [delivery.order_id]
      )) {
        orderPrices.set(oi.productId, {
          unitPrice: Number(oi.unitPrice) || 0,
          discount: Number(oi.discountAmount) || 0,
          qty: Number(oi.quantityM2) || 0,
        });
      }
    }

    const saleItems = items.map((r) => {
      const ord = orderPrices.get(r.productId);
      const unitPrice = ord ? ord.unitPrice : Number(r.sellingPriceM2 || 0) / 100;
      if (unitPrice <= 0) {
        throw new Error(`تعذر تحديد سعر بيع للصنف «${r.productName}» — راجع سعر المنتج أو أنشئ الفاتورة من أمر البيع.`);
      }
      const fraction = ord && ord.qty > 0.0001 ? Math.min(1, r.qty / ord.qty) : 1;
      return {
        productId: r.productId,
        soldBy: 'M2',
        quantityM2: r.qty,
        boxesCount: Number(r.boxesCount) || 0,
        unitPrice,
        discountAmount: ord ? Math.round(ord.discount * fraction * 100) / 100 : 0,
        pricingSource: ord ? ('ORDER' as const) : undefined,
      };
    });

    const paymentType: PaymentType = options.paymentType || 'CREDIT';
    const paidAmount = Math.max(0, Number(options.paidAmount) || 0);
    if (paymentType === 'CASH' && paidAmount <= 0) {
      throw new Error('أدخل مبلغاً مدفوعاً للتحصيل النقدي، أو اختر الدفع الآجل.');
    }

    const invoice = await new SalesService().createSale({
      customerId: delivery.customer_id,
      warehouseId: delivery.warehouse_id,
      orderId: delivery.order_id || undefined,
      shiftId: options.shiftId,
      items: saleItems,
      shippingCost: Number(delivery.delivery_fee) || 0,
      paidAmount,
      paymentType,
      notes: options.notes || `فاتورة مبيعات لأمر التسليم ${delivery.delivery_number}`,
    });
    await this.db.runAsync(
      `UPDATE deliveries SET invoice_id = ?, updated_at = ? WHERE id = ?`,
      [invoice.id, new Date().toISOString(), deliveryId]
    );
    return invoice;
  }

  // ── Packing manifest & pre-shipment QC ────────────────────────────────────

  private getDeliveryRow(id: string): any {
    const row = this.db.query<any>(`SELECT * FROM deliveries WHERE id = ?`, [id])[0];
    if (!row) throw new Error('أمر التسليم غير موجود.');
    return row;
  }

  /** Available tracked batches (lots) for packing a delivery line. */
  public getShippableBatches(productId: string, warehouseId?: string | null): Array<{ id: string; batchNumber: string; quantityRemainingM2: number; productionDate?: string | null }> {
    PermissionService.require(AuthService.requireAuth(), 'operations.view');
    return this.db.query<any>(
      `SELECT pb.id, pb.batch_number AS batchNumber, pb.quantity_remaining_m2 AS quantityRemainingM2, pb.production_date AS productionDate
       FROM product_batches pb
       WHERE pb.product_id = ? AND pb.quantity_remaining_m2 > 0.001
         AND (? IS NULL OR pb.warehouse_id = ?)
         AND NOT EXISTS (
           SELECT 1 FROM qms_batch_holds h
           WHERE h.status IN ('HELD', 'SCRAPPED', 'RECALLED')
             AND (h.batch_id = pb.id
                  OR (h.batch_id IS NULL AND h.product_id = pb.product_id
                      AND (h.warehouse_id IS NULL OR h.warehouse_id = pb.warehouse_id)))
         )
       ORDER BY pb.created_at ASC`,
      [productId, warehouseId || null, warehouseId || null]
    );
  }

  public addDeliveryItem(deliveryId: string, input: {
    productId: string; quantityM2: number; boxesCount?: number;
    productBatchId?: string; notes?: string;
  }): DeliveryItem {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('deliveries.manage');
    const delivery = this.getDeliveryRow(deliveryId);
    if (['DELIVERED', 'CANCELLED', 'FAILED'].includes(delivery.status)) {
      throw new Error('لا يمكن تعديل تعبئة أمر تسليم منتهي.');
    }
    const product = this.db.query<{ id: string; name: string }>(`SELECT id, name FROM products WHERE id = ?`, [input.productId])[0];
    if (!product) throw new Error('المنتج المحدد غير موجود.');
    const quantity = Number(input.quantityM2);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('كمية التعبئة يجب أن تكون أكبر من صفر.');

    let lotNumber: string | null = null;
    if (input.productBatchId) {
      const batch = this.db.query<{ id: string; productId: string; warehouseId: string; batchNumber: string; quantityRemainingM2: number }>(
        `SELECT id, product_id AS productId, warehouse_id AS warehouseId, batch_number AS batchNumber,
                quantity_remaining_m2 AS quantityRemainingM2
         FROM product_batches WHERE id = ?`, [input.productBatchId]
      )[0];
      if (!batch) throw new Error('التشغيلة/الدفعة المحددة غير موجودة.');
      if (batch.productId !== input.productId) throw new Error('التشغيلة المحددة لا تخص هذا المنتج.');
      if (delivery.warehouse_id && batch.warehouseId !== delivery.warehouse_id) {
        throw new Error('التشغيلة المحددة ليست من مستودع أمر التسليم.');
      }
      if (quantity > batch.quantityRemainingM2 + 0.001) {
        throw new Error(`الكمية تتجاوز الرصيد المتاح في التشغيلة (${batch.quantityRemainingM2}).`);
      }
      const hold = this.db.query<{ id: string }>(
        `SELECT id FROM qms_batch_holds WHERE batch_id = ? AND status IN ('HELD', 'SCRAPPED', 'RECALLED') LIMIT 1`,
        [batch.id]
      )[0];
      if (hold) {
        throw new Error('التشغيلة المحددة محجوزة أو مرفوضة من نظام الجودة (QMS) ولا يمكن شحنها.');
      }
      lotNumber = batch.batchNumber;
    }

    const id = `dit_${uuidv4().substring(0, 8)}`;
    this.db.run(
      `INSERT INTO delivery_items (id, delivery_id, product_id, product_name, quantity_m2, boxes_count, product_batch_id, lot_number, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, deliveryId, input.productId, product.name, quantity, input.boxesCount || 0,
       input.productBatchId || null, lotNumber, input.notes || null]
    );
    return this.getDeliveryItems(deliveryId).find((item) => item.id === id)!;
  }

  public getDeliveryItems(deliveryId: string): DeliveryItem[] {
    PermissionService.require(AuthService.requireAuth(), 'operations.view');
    return this.db.query<DeliveryItem>(
      `SELECT di.id, di.delivery_id AS deliveryId, di.product_id AS productId, di.product_name AS productName,
              di.quantity_m2 AS quantityM2, di.boxes_count AS boxesCount, di.delivered_m2 AS deliveredM2,
              di.product_batch_id AS productBatchId, di.lot_number AS lotNumber,
              pb.batch_number AS batchNumber, di.notes
       FROM delivery_items di
       LEFT JOIN product_batches pb ON pb.id = di.product_batch_id
       WHERE di.delivery_id = ?
       ORDER BY di.id`,
      [deliveryId]
    );
  }

  public removeDeliveryItem(deliveryId: string, itemId: string): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('deliveries.manage');
    const delivery = this.getDeliveryRow(deliveryId);
    if (['DELIVERED', 'CANCELLED', 'FAILED'].includes(delivery.status)) {
      throw new Error('لا يمكن تعديل تعبئة أمر تسليم منتهي.');
    }
    this.db.run(`DELETE FROM delivery_items WHERE id = ? AND delivery_id = ?`, [itemId, deliveryId]);
  }

  public recordShipmentQc(deliveryId: string, input: {
    result: 'PASS' | 'FAIL' | 'CONDITIONAL'; packagingOk?: boolean; quantitiesOk?: boolean;
    findings?: string; invoiceId?: string;
  }): ShipmentQcCheck {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('deliveries.manage');
    this.getDeliveryRow(deliveryId);
    if (!['PASS', 'FAIL', 'CONDITIONAL'].includes(input.result)) throw new Error('نتيجة الفحص غير صالحة.');
    const actor = AuthService.requireAuth();
    const id = `sqc_${uuidv4().substring(0, 8)}`;
    this.db.run(
      `INSERT INTO shipment_qc_checks
        (id, delivery_id, invoice_id, result, packaging_ok, quantities_ok, findings, checked_by, checked_at, branch_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, deliveryId, input.invoiceId || null, input.result,
       input.packagingOk === false ? 0 : 1, input.quantitiesOk === false ? 0 : 1,
       input.findings?.trim() || null, actor.id, new Date().toISOString(),
       this.branchAccess.getCurrentBranchId(actor)]
    );
    return this.getShipmentQcChecks(deliveryId)[0];
  }

  public getShipmentQcChecks(deliveryId?: string): ShipmentQcCheck[] {
    PermissionService.require(AuthService.requireAuth(), 'operations.view');
    const rows = deliveryId
      ? this.db.query<any>(
          `SELECT q.id, q.delivery_id AS deliveryId, q.invoice_id AS invoiceId, q.result,
                  q.packaging_ok AS packagingOk, q.quantities_ok AS quantitiesOk,
                  q.findings, q.checked_by AS checkedBy, u.full_name AS checkedByName,
                  q.checked_at AS checkedAt
           FROM shipment_qc_checks q
           LEFT JOIN users u ON u.id = q.checked_by
           WHERE q.delivery_id = ? ORDER BY q.checked_at DESC, q.created_at DESC`, [deliveryId])
      : this.db.query<any>(
          `SELECT q.id, q.delivery_id AS deliveryId, q.invoice_id AS invoiceId, q.result,
                  q.packaging_ok AS packagingOk, q.quantities_ok AS quantitiesOk,
                  q.findings, q.checked_by AS checkedBy, u.full_name AS checkedByName,
                  q.checked_at AS checkedAt, d.delivery_number AS deliveryNumber
           FROM shipment_qc_checks q
           JOIN deliveries d ON d.id = q.delivery_id
           LEFT JOIN users u ON u.id = q.checked_by
           ORDER BY q.checked_at DESC LIMIT 200`);
    return rows.map((row) => ({ ...row, packagingOk: !!row.packagingOk, quantitiesOk: !!row.quantitiesOk }));
  }

  public setDeliveryShipmentQcRequired(deliveryId: string, required: boolean): void {
    ModuleRegistryService.assertModuleEnabled('operations');
    this.requireManage('deliveries.manage');
    const delivery = this.getDeliveryRow(deliveryId);
    if (['DELIVERED', 'CANCELLED'].includes(delivery.status)) {
      throw new Error('لا يمكن تغيير متطلبات الجودة لأمر تسليم منتهي.');
    }
    this.db.run(`UPDATE deliveries SET requires_shipment_qc = ? WHERE id = ?`, [required ? 1 : 0, deliveryId]);
  }
}
