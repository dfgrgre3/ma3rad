import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { BusinessProfileService } from '../config/BusinessProfileService';
import { restaurantSettingsService } from './RestaurantSettingsService';
import {
  getRestaurantOperatingModel,
  listRestaurantOperatingModels,
  resolveRestaurantLayer,
  RESTAURANT_OPERATING_MODEL_CHANGED_EVENT,
  type RestaurantOperatingModel,
  type RestaurantOperatingModelId,
  type RestaurantWorkspaceLayer,
} from '../../../config/restaurantOperatingModels';

const SETTING_KEY = 'restaurant.operating_model';
const DEFAULT_MODEL: RestaurantOperatingModelId = 'FULL_SERVICE';

/**
 * Reads/writes the selected operating model and answers navigation questions
 * ("is this page relevant to this restaurant?") without deleting anything.
 */
export class RestaurantOperatingModelService {
  private db = DatabaseManager.getInstance();

  private actor() {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    return AuthService.requireAuth();
  }

  public getSelectedModelId(): RestaurantOperatingModelId {
    this.actor();
    const stored = this.db.query<{ value: string }>(
      `SELECT value FROM system_settings WHERE key = ?`, [SETTING_KEY]
    )[0]?.value;
    return getRestaurantOperatingModel(stored ?? '')?.id ?? DEFAULT_MODEL;
  }

  public getSelectedModel(): RestaurantOperatingModel {
    return getRestaurantOperatingModel(this.getSelectedModelId())!;
  }

  public listModels(): RestaurantOperatingModel[] {
    return listRestaurantOperatingModels();
  }

  public getLayers(): Record<RestaurantWorkspaceLayer, string[]> {
    return this.getSelectedModel().layers;
  }

  public resolveLayer(pathname: string): RestaurantWorkspaceLayer | null {
    return resolveRestaurantLayer(this.getSelectedModelId(), pathname);
  }

  public isPathVisible(pathname: string): boolean {
    return this.resolveLayer(pathname) !== null;
  }

  public saveSelectedModel(id: string): RestaurantOperatingModel {
    const actor = this.actor();
    PermissionService.require(actor, 'restaurant.settings.manage');
    const model = getRestaurantOperatingModel(id);
    if (!model) throw new Error('نموذج التشغيل غير معروف.');
    this.db.run(
      `INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)`,
      [SETTING_KEY, model.id]
    );
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(RESTAURANT_OPERATING_MODEL_CHANGED_EVENT, { detail: model.id }));
    }
    return model;
  }

  /**
   * Ensures the restaurant profile roles/permissions exist in the database.
   * Non-destructive: only adds missing roles and permissions; never removes
   * an administrator's customisation.
   */
  public applySuggestedRoles(): {
    rolesCreated: number;
    permissionsAdded: number;
    roleCodes: string[];
  } {
    const actor = this.actor();
    PermissionService.requireAny(actor, ['restaurant.settings.manage', 'restaurant.staff.permissions']);
    const model = this.getSelectedModel();
    const result = BusinessProfileService.applyPermissionsFromSettings({ roles: model.defaultRoles });
    return { ...result, roleCodes: model.defaultRoles };
  }

  /**
   * Applies the selected model to the live configuration:
   * - service modes are set exactly to the model's modes (fully reversible),
   * - model modules are activated; other modules are kept unless
   *   `deactivateOthers` is explicitly requested.
   */
  public applySelectedModelDefaults(options: { syncModules?: boolean; deactivateOthers?: boolean } = {}): {
    model: RestaurantOperatingModel;
    serviceModes: string[];
    activatedModules: string[];
    deactivatedModules: string[];
    warnings: string[];
  } {
    const actor = this.actor();
    PermissionService.require(actor, 'restaurant.settings.manage');
    const model = this.getSelectedModel();
    const settings = restaurantSettingsService.getSettings();
    restaurantSettingsService.saveSettings({
      ...settings,
      enableDineIn: model.serviceModes.includes('DINE_IN'),
      enableTakeaway: model.serviceModes.includes('TAKEAWAY'),
      enableDelivery: model.serviceModes.includes('DELIVERY'),
      enableCounter: model.serviceModes.includes('COUNTER'),
    });

    let activatedModules: string[] = [];
    let deactivatedModules: string[] = [];
    const warnings: string[] = [];
    if (options.syncModules !== false) {
      if (!PermissionService.can(actor, 'ui.modules.registry.manage')) {
        warnings.push('لا تملك صلاحية إدارة الموديولات — تم تطبيق أنماط الخدمة فقط.');
      } else {
        const current = ModuleRegistryService.getEnabledModuleIds();
        const target = options.deactivateOthers
          ? [...new Set(model.modules)]
          : [...new Set([...current, ...model.modules])];
        const result = ModuleRegistryService.setEnabledModules(
          target,
          actor,
          `تطبيق نموذج التشغيل ${model.id}`
        );
        activatedModules = result.activated;
        deactivatedModules = result.deactivated;
        warnings.push(...result.warnings);
      }
    }
    return {
      model,
      serviceModes: model.serviceModes,
      activatedModules,
      deactivatedModules,
      warnings,
    };
  }
}

export const restaurantOperatingModelService = new RestaurantOperatingModelService();
