import { routeCall } from '../lan/LanClientService';
import { restaurantSettingsService } from './RestaurantSettingsService';
import { stockPolicyService } from './StockPolicyService';
import { restaurantOperatingModelService } from './RestaurantOperatingModelService';

/** Restaurant global-settings writers: Host-executed on a LAN client, local otherwise. */
export const restaurantSettingsRouted = {
  saveSettings: (...a: Parameters<typeof restaurantSettingsService.saveSettings>) =>
    routeCall('restaurantSettings.saveSettings', restaurantSettingsService, 'saveSettings', a),
  saveJsonDoc: (...a: Parameters<typeof restaurantSettingsService.saveJsonDoc>) =>
    routeCall('restaurantSettings.saveJsonDoc', restaurantSettingsService, 'saveJsonDoc', a),
  savePrintTaxConfig: (...a: Parameters<typeof restaurantSettingsService.savePrintTaxConfig>) =>
    routeCall('restaurantSettings.savePrintTaxConfig', restaurantSettingsService, 'savePrintTaxConfig', a),
  saveHappyHourConfig: (...a: Parameters<typeof restaurantSettingsService.saveHappyHourConfig>) =>
    routeCall('restaurantSettings.saveHappyHourConfig', restaurantSettingsService, 'saveHappyHourConfig', a),
  saveTimePriceRules: (...a: Parameters<typeof restaurantSettingsService.saveTimePriceRules>) =>
    routeCall('restaurantSettings.saveTimePriceRules', restaurantSettingsService, 'saveTimePriceRules', a),
  saveMultiMenus: (...a: Parameters<typeof restaurantSettingsService.saveMultiMenus>) =>
    routeCall('restaurantSettings.saveMultiMenus', restaurantSettingsService, 'saveMultiMenus', a),
  saveTipsPoolingConfig: (...a: Parameters<typeof restaurantSettingsService.saveTipsPoolingConfig>) =>
    routeCall('restaurantSettings.saveTipsPoolingConfig', restaurantSettingsService, 'saveTipsPoolingConfig', a),
  getFinanceAccountMapping: (...a: Parameters<typeof restaurantSettingsService.getFinanceAccountMapping>) =>
    routeCall('restaurantSettings.getFinanceAccountMapping', restaurantSettingsService, 'getFinanceAccountMapping', a),
  saveFinanceAccountMapping: (...a: Parameters<typeof restaurantSettingsService.saveFinanceAccountMapping>) =>
    routeCall('restaurantSettings.saveFinanceAccountMapping', restaurantSettingsService, 'saveFinanceAccountMapping', a),
  appendTipsDistribution: (...a: Parameters<typeof restaurantSettingsService.appendTipsDistribution>) =>
    routeCall('restaurantSettings.appendTipsDistribution', restaurantSettingsService, 'appendTipsDistribution', a),
  saveStockPolicy: (...a: Parameters<typeof stockPolicyService.saveSettings>) =>
    routeCall('stockPolicy.saveSettings', stockPolicyService, 'saveSettings', a),
  saveResolvedStockPolicy: (...a: Parameters<typeof stockPolicyService.saveResolvedPolicy>) =>
    routeCall('stockPolicy.saveResolvedPolicy', stockPolicyService, 'saveResolvedPolicy', a),
  saveReserveLevel: (...a: Parameters<typeof stockPolicyService.saveReserveLevel>) =>
    routeCall('stockPolicy.saveReserveLevel', stockPolicyService, 'saveReserveLevel', a),
  saveSubstitute: (...a: Parameters<typeof stockPolicyService.saveSubstitute>) =>
    routeCall('stockPolicy.saveSubstitute', stockPolicyService, 'saveSubstitute', a),
  saveSelectedOperatingModel: (...a: Parameters<typeof restaurantOperatingModelService.saveSelectedModel>) =>
    routeCall('restaurantOperatingModel.saveSelectedModel', restaurantOperatingModelService, 'saveSelectedModel', a),
};
