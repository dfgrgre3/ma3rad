export interface Branch {
  id: string;
  code: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  phone2?: string | null;
  taxNumber?: string | null;
  city?: string | null;
  managerId?: string | null;
  managerName?: string | null;
  managerEmployeeId?: string | null;
  managerEmployeeName?: string | null;
  workSchedule?: string | null;
  timeZone?: string | null;
  deviceType?: string | null;
  activationCode?: string | null;
  notes?: string | null;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  companyId?: string | null;
  companyName?: string | null;
}

export interface Company {
  id: string;
  code: string;
  name: string;
  englishName?: string | null;
  legalName?: string | null;
  logoPath?: string | null;
  taxNumber?: string | null;
  commercialRecord?: string | null;
  address?: string | null;
  country?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  currency?: string | null;
  fiscalYearStartMonth?: number | null;
  fiscalYearStartDate?: string | null;
  fiscalYearEndDate?: string | null;
  timeZone?: string | null;
  locale?: string | null;
  dateFormat?: string | null;
  payrollTaxRate?: number | null;
  overtimeMultiplier?: number | null;
  workingDaysPerMonth?: number | null;
  parentCompanyId?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  branchCount?: number;
}

export interface CreateCompanyDTO {
  code: string;
  name: string;
  englishName?: string;
  legalName?: string;
  logoPath?: string;
  taxNumber?: string;
  commercialRecord?: string;
  address?: string;
  country?: string;
  city?: string;
  phone?: string;
  email?: string;
  currency?: string;
  fiscalYearStartMonth?: number;
  fiscalYearStartDate?: string;
  fiscalYearEndDate?: string;
  timeZone?: string;
  locale?: string;
  dateFormat?: string;
  payrollTaxRate?: number;
  overtimeMultiplier?: number;
  workingDaysPerMonth?: number;
  parentCompanyId?: string;
}

export interface BranchWarehouse {
  id: string;
  branchId: string;
  warehouseId: string;
  isPrimary: boolean;
  warehouseName?: string | null;
}

export type SiteType =
  | 'SITE'
  | 'HEADQUARTERS'
  | 'BRANCH'
  | 'PLANT'
  | 'WAREHOUSE'
  | 'PROJECT_SITE'
  | 'OFFICE'
  | 'OTHER';

/**
 * موقع/مصنع داخل الشركة — المستوى التنظيمي بين الفرع والمخازن/المشاريع/
 * أوامر الإنتاج ومراكز التكلفة. `branchId` قد يكون null لمواقع على مستوى
 * الشركة (مثل المقر الرئيسي أو موقع مشروع خارجي).
 */
export type FactoryStatus = 'PLANNING' | 'SETUP' | 'ACTIVE' | 'STOPPED' | 'MAINTENANCE' | 'CLOSED';

export interface OrgSite {
  id: string;
  companyId: string;
  branchId: string | null;
  parentSiteId: string | null;
  code: string | null;
  name: string;
  siteType: SiteType;
  address: string | null;
  city: string | null;
  phone: string | null;
  managerEmployeeId: string | null;
  isActive: boolean;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  branchName?: string | null;
  companyName?: string | null;
  parentSiteName?: string | null;
  managerName?: string | null;
  factoryStatus?: FactoryStatus | null;
  plantType?: string | null;
  zone?: string | null;
  capacityHoursPerDay?: number | null;
  capacityHoursPerShift?: number | null;
  shiftsPerDay?: number | null;
  capacityUnitsPerDay?: number | null;
  capacityUnit?: string | null;
  workingDays?: number[] | null;
  defaultCostCenterId?: string | null;
  defaultWarehouseId?: string | null;
  accountingLink?: string | null;
}

export interface OrgSiteInput {
  companyId?: string;
  branchId?: string | null;
  parentSiteId?: string | null;
  code?: string;
  name: string;
  siteType?: SiteType;
  address?: string;
  city?: string;
  phone?: string;
  managerEmployeeId?: string | null;
  notes?: string;
  factoryStatus?: FactoryStatus;
  plantType?: string;
  zone?: string;
  capacityHoursPerDay?: number | null;
  capacityHoursPerShift?: number | null;
  shiftsPerDay?: number | null;
  capacityUnitsPerDay?: number | null;
  capacityUnit?: string;
  workingDays?: number[];
  defaultCostCenterId?: string | null;
  defaultWarehouseId?: string | null;
  accountingLink?: string;
}
