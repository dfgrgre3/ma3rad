import { AuthService } from '../auth/AuthService';
import { CustomizationService } from './CustomizationService';
import { AppConfigService } from './AppConfigService';
import { PermissionService } from '../auth/PermissionService';
import { AuthorizationAdminService } from '../auth/permissions/authorizationAdminService';
import { AuthService as AuthServiceClass } from '../auth/AuthService';
import { EmployeeDepartmentAccessService } from '../auth/EmployeeDepartmentAccessService';
import { userAdminHostOps } from '../auth/userAdminHostOps';
import { BranchService } from '../organization/BranchService';
import { SettingsService } from './SettingsService';
import { NavigationService } from './NavigationService';
import { TerminologyService } from './TerminologyService';
import { FeatureService } from './FeatureService';
import { ModuleRegistryService } from './ModuleRegistryService';
import { CompanyService } from '../organization/CompanyService';
import { InventoryCostingPolicyService } from '../inventory/InventoryCostingPolicyService';
import { PackagingService } from '../inventory/PackagingService';
import { UnitsService } from '../products/UnitsService';
import { CashierService } from '../finance/CashierService';
import { StockPolicyService } from '../restaurant/StockPolicyService';
import { RestaurantOperatingModelService } from '../restaurant/RestaurantOperatingModelService';
import { RestaurantSettingsService } from '../restaurant/RestaurantSettingsService';
import { themeStorageWriter } from '../../../pages/admin/admin/AppearanceCustomizationTab/themeStorage';
import { businessProfileFollowUp } from './settingsRouted';
import { PendingChangeService } from '../../../sync/PendingChangeService';

/**
 * Host-side registry of GLOBAL settings writers. A LAN client never writes these keys
 * (the replica guard rejects them); it calls `<op>` on the Host, which runs the same
 * service method with the real session user. `actorAt` is the index of an `actor`
 * argument that the Host must replace with the authenticated session user, so a client
 * can never choose who the operation runs as.
 */
export interface GlobalSettingsOp {
  op: string;
  entity: string;
  make: () => object;
  method: string;
  actorAt?: number;
  /** Awaits inside (secret handling): runs through the serialised async path. */
  async?: boolean;
}

export const GLOBAL_SETTINGS_OPS: readonly GlobalSettingsOp[] = [
  { op: 'settings.update', entity: 'system_settings', make: () => SettingsService, method: 'update', actorAt: 1 },
  { op: 'navigation.saveOverrides', entity: 'system_settings', make: () => NavigationService, method: 'saveOverrides', actorAt: 1 },
  { op: 'terminology.saveOverrides', entity: 'system_settings', make: () => TerminologyService, method: 'saveOverrides', actorAt: 1 },
  { op: 'features.setEntitled', entity: 'system_settings', make: () => FeatureService, method: 'setEntitled', actorAt: 2 },
  { op: 'modules.setEnabledModules', entity: 'system_settings', make: () => ModuleRegistryService, method: 'setEnabledModules', actorAt: 1 },
  { op: 'modules.activate', entity: 'system_settings', make: () => ModuleRegistryService, method: 'activate', actorAt: 1 },
  { op: 'modules.deactivate', entity: 'system_settings', make: () => ModuleRegistryService, method: 'deactivate', actorAt: 1 },
  { op: 'modules.setModuleSetting', entity: 'system_settings', make: () => ModuleRegistryService, method: 'setModuleSetting', actorAt: 3 },
  { op: 'company.createCompany', entity: 'company', make: () => new CompanyService(), method: 'createCompany' },
  { op: 'company.updateCompany', entity: 'company', make: () => new CompanyService(), method: 'updateCompany' },
  { op: 'company.deactivateCompany', entity: 'company', make: () => new CompanyService(), method: 'deactivateCompany' },
  { op: 'costingPolicy.setCostingMethod', entity: 'system_settings', make: () => new InventoryCostingPolicyService(), method: 'setCostingMethod' },
  { op: 'packaging.setCompanyPrefix', entity: 'system_settings', make: () => new PackagingService(), method: 'setCompanyPrefix' },
  { op: 'units.createUnit', entity: 'system_settings', make: () => new UnitsService(), method: 'createUnit' },
  { op: 'units.updateUnit', entity: 'system_settings', make: () => new UnitsService(), method: 'updateUnit' },
  { op: 'units.setActive', entity: 'system_settings', make: () => new UnitsService(), method: 'setActive' },
  { op: 'units.deleteUnit', entity: 'system_settings', make: () => new UnitsService(), method: 'deleteUnit' },
  { op: 'cashier.saveShiftAutoCloseSchedule', entity: 'system_settings', make: () => new CashierService(), method: 'saveShiftAutoCloseSchedule' },
  { op: 'stockPolicy.saveSettings', entity: 'system_settings', make: () => new StockPolicyService(), method: 'saveSettings' },
  { op: 'stockPolicy.saveResolvedPolicy', entity: 'restaurant_stock_policies', make: () => new StockPolicyService(), method: 'saveResolvedPolicy' },
  { op: 'stockPolicy.saveReserveLevel', entity: 'restaurant_stock_reserve_levels', make: () => new StockPolicyService(), method: 'saveReserveLevel' },
  { op: 'stockPolicy.saveSubstitute', entity: 'restaurant_ingredient_substitutes', make: () => new StockPolicyService(), method: 'saveSubstitute' },
  { op: 'restaurantOperatingModel.saveSelectedModel', entity: 'system_settings', make: () => new RestaurantOperatingModelService(), method: 'saveSelectedModel' },
  { op: 'restaurantSettings.saveSettings', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'saveSettings' },
  { op: 'restaurantSettings.saveJsonDoc', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'saveJsonDoc' },
  { op: 'restaurantSettings.savePrintTaxConfig', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'savePrintTaxConfig' },
  { op: 'restaurantSettings.saveHappyHourConfig', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'saveHappyHourConfig' },
  { op: 'restaurantSettings.saveTimePriceRules', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'saveTimePriceRules' },
  { op: 'restaurantSettings.saveMultiMenus', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'saveMultiMenus' },
  { op: 'restaurantSettings.appendTipsDistribution', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'appendTipsDistribution' },
  { op: 'restaurantSettings.saveTipsPoolingConfig', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'saveTipsPoolingConfig' },
  { op: 'restaurantSettings.getFinanceAccountMapping', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'getFinanceAccountMapping' },
  { op: 'restaurantSettings.saveFinanceAccountMapping', entity: 'system_settings', make: () => new RestaurantSettingsService(), method: 'saveFinanceAccountMapping' },
  { op: 'settings.applyBusinessProfile', entity: 'system_settings', actorAt: 1, method: 'run', make: () => businessProfileFollowUp },
  { op: 'customization.setOverride', entity: 'customization', make: () => CustomizationService, method: 'setOverride' },
  { op: 'customization.deleteOverride', entity: 'customization', make: () => CustomizationService, method: 'deleteOverride' },
  { op: 'customization.createPage', entity: 'customization', make: () => CustomizationService, method: 'createPage' },
  { op: 'customization.updatePage', entity: 'customization', make: () => CustomizationService, method: 'updatePage' },
  { op: 'customization.deletePage', entity: 'customization', make: () => CustomizationService, method: 'deletePage' },
  { op: 'appConfig.saveConfig', entity: 'app_config', make: () => AppConfigService, method: 'saveConfig', actorAt: 2 },
  { op: 'appConfig.upsertEntry', entity: 'app_config', make: () => AppConfigService, method: 'upsertEntry', actorAt: 2 },
  { op: 'appConfig.deleteEntry', entity: 'app_config', make: () => AppConfigService, method: 'deleteEntry', actorAt: 3 },
  { op: 'appConfig.upsertRule', entity: 'app_config', make: () => AppConfigService, method: 'upsertRule', actorAt: 2 },
  { op: 'appConfig.deleteRule', entity: 'app_config', make: () => AppConfigService, method: 'deleteRule', actorAt: 2 },
  { op: 'appConfig.reset', entity: 'app_config', make: () => AppConfigService, method: 'reset', actorAt: 0 },
  { op: 'appConfig.importJson', entity: 'app_config', make: () => AppConfigService, method: 'importJson', actorAt: 1 },
  { op: 'appConfig.restoreVersion', entity: 'app_config', make: () => AppConfigService, method: 'restoreVersion', actorAt: 1 },
  { op: 'appConfig.saveScopeEntry', entity: 'app_config', make: () => AppConfigService, method: 'saveScopeEntry', actorAt: 4 },
  { op: 'appConfig.deleteScopeEntry', entity: 'app_config', make: () => AppConfigService, method: 'deleteScopeEntry', actorAt: 5 },
  { op: 'appConfig.restoreScopeVersion', entity: 'app_config', make: () => AppConfigService, method: 'restoreScopeVersion', actorAt: 1 },
  { op: 'permissions.setRolePermissions', entity: 'users', make: () => PermissionService, method: 'setRolePermissions', actorAt: 2 },
  { op: 'permissions.createRole', entity: 'users', make: () => PermissionService, method: 'createRole', actorAt: 1 },
  { op: 'permissions.updateRole', entity: 'users', make: () => PermissionService, method: 'updateRole', actorAt: 2 },
  { op: 'permissions.deleteRole', entity: 'users', make: () => PermissionService, method: 'deleteRole', actorAt: 1 },
  { op: 'permissions.setUserOverride', entity: 'users', make: () => PermissionService, method: 'setUserOverride', actorAt: 3 },
  { op: 'permissions.replaceUserOverrideScopes', entity: 'users', make: () => PermissionService, method: 'replaceUserOverrideScopes', actorAt: 3 },
  { op: 'permissions.clearUserOverrides', entity: 'users', make: () => PermissionService, method: 'clearUserOverrides', actorAt: 1 },
  { op: 'authorizationAdmin.upsertAmountLimit', entity: 'users', make: () => AuthorizationAdminService, method: 'upsertAmountLimit' },
  { op: 'authorizationAdmin.deleteAmountLimit', entity: 'users', make: () => AuthorizationAdminService, method: 'deleteAmountLimit' },
  { op: 'authorizationAdmin.setWarehouseGrants', entity: 'users', make: () => AuthorizationAdminService, method: 'setWarehouseGrants' },
  { op: 'authorizationAdmin.saveCondition', entity: 'users', make: () => AuthorizationAdminService, method: 'saveCondition' },
  { op: 'authorizationAdmin.deleteCondition', entity: 'users', make: () => AuthorizationAdminService, method: 'deleteCondition' },
  { op: 'users.createUser', entity: 'users', make: () => userAdminHostOps, method: 'createUser', actorAt: 1, async: true },
  { op: 'users.updateUser', entity: 'users', make: () => userAdminHostOps, method: 'updateUser', actorAt: 2, async: true },
  { op: 'users.resetPassword', entity: 'users', make: () => new AuthServiceClass(), method: 'resetPassword', actorAt: 2 },
  { op: 'users.deleteUser', entity: 'users', make: () => new AuthServiceClass(), method: 'deleteUser', actorAt: 1 },
  { op: 'users.forcePasswordChange', entity: 'users', make: () => new AuthServiceClass(), method: 'forcePasswordChange', actorAt: 1 },
  { op: 'users.revokeUserSessions', entity: 'users', make: () => new AuthServiceClass(), method: 'revokeUserSessions', actorAt: 1 },
  { op: 'users.approveLoginPinChange', entity: 'users', make: () => new AuthServiceClass(), method: 'approveLoginPinChange' },
  { op: 'users.regenerateAllLoginPinsForAdmin', entity: 'users', make: () => new AuthServiceClass(), method: 'regenerateAllLoginPinsForAdmin', async: true },
  { op: 'users.requestOwnLoginPinChange', entity: 'users', make: () => new AuthServiceClass(), method: 'requestOwnLoginPinChange', async: true },
  { op: 'users.rejectLoginPinChange', entity: 'users', make: () => new AuthServiceClass(), method: 'rejectLoginPinChange' },
  { op: 'users.updateUserBranchAccess', entity: 'users', make: () => new BranchService(), method: 'updateUserBranchAccess' },
  { op: 'users.updateDepartmentAccess', entity: 'users', make: () => new EmployeeDepartmentAccessService(), method: 'updateAccess' },
  { op: 'themes.saveCustom', entity: 'system_settings', make: () => themeStorageWriter, method: 'save' },
  { op: 'pendingChanges.setMode', entity: 'system_settings', make: () => new PendingChangeService(), method: 'setMode' },
];

/** Args as the Host must execute them: the actor slot is always the authenticated session user. */
export function hostArgs(entry: GlobalSettingsOp, args: unknown[]): unknown[] {
  if (entry.actorAt === undefined) return args;
  const next = [...args];
  while (next.length <= entry.actorAt) next.push(undefined);
  next[entry.actorAt] = AuthService.getCurrentUser();
  return next;
}
