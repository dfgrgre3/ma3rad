import { BaseDeliveryAdapter } from './DeliveryPlatformAdapter';
import type { RestaurantExternalIntegrationConfig } from '../RestaurantSettingsService';
import type { RestaurantExternalStatus } from '../types';

/**
 * Talabat (طلبات) platform adapter.
 *
 * Note: This is a template implementation. Actual API endpoints and authentication
 * must be verified with Talabat's merchant API documentation.
 *
 * Typical Talabat integration uses:
 * - Base URL: https://api.talabat.com or similar
 * - Auth: Bearer token or API key
 * - Status endpoint: PATCH /orders/{externalRef}/status
 *
 * This adapter should be updated with the actual API specification when available.
 */
export class TalabatAdapter extends BaseDeliveryAdapter {
  readonly platformId = 'talabat';
  readonly platformName = 'طلبات (Talabat)';

  /**
   * Talabat-specific status mapping if different from default.
   * Update based on actual Talabat API status codes.
   */
  private readonly TALABAT_STATUS_MAP: Record<RestaurantExternalStatus, string> = {
    NEW: 'NEW',
    ACCEPTED: 'ACCEPTED',
    REJECTED: 'REJECTED',
    PREPARING: 'PREPARING',
    OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
    DELIVERED: 'DELIVERED',
    CANCELLED: 'CANCELLED',
  };

  mapStatusToPlatform(status: RestaurantExternalStatus): string {
    return this.TALABAT_STATUS_MAP[status] || status;
  }

  validateConfig(config: RestaurantExternalIntegrationConfig): boolean {
    // Talabat typically requires API key and merchant ID
    return !!(
      config.enabled &&
      config.apiKey?.trim() &&
      config.merchantId?.trim()
    );
  }

  async pushStatusUpdate(
    externalRef: string,
    status: RestaurantExternalStatus,
    config: RestaurantExternalIntegrationConfig
  ): Promise<void> {
    const platformStatus = this.mapStatusToPlatform(status);

    // NOTE: Update this URL with the actual Talabat API endpoint
    // This is a placeholder based on common patterns
    const baseUrl = config.webhookBaseUrl?.trim() || 'https://api.talabat.com';
    const url = `${baseUrl}/v1/merchants/${config.merchantId}/orders/${externalRef}/status`;

    try {
      const response = await this.fetchWithAuth(url, config, {
        method: 'PATCH',
        body: JSON.stringify({
          status: platformStatus,
          timestamp: new Date().toISOString(),
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Talabat API error: ${response.status} ${response.statusText} - ${errorText}`);
      }

      const data = await response.json();
      // Validate response structure based on actual API
      if (!data || data.success === false) {
        throw new Error(data?.message || 'Talabat rejected the status update');
      }
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to push status update to Talabat');
    }
  }
}
