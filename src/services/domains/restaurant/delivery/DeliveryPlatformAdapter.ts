import type { RestaurantExternalIntegrationConfig } from '../RestaurantSettingsService';
import type { RestaurantExternalStatus } from '../types';

/**
 * Base interface for delivery platform adapters (Talabat, Jahez, Mrsool, Careem, etc.).
 * Each platform implements its own API integration for pushing status updates.
 */
export interface DeliveryPlatformAdapter {
  /**
   * Platform identifier (e.g., 'talabat', 'jahez', 'mrsool', 'careem').
   */
  readonly platformId: string;

  /**
   * Platform display name for error messages and logs.
   */
  readonly platformName: string;

  /**
   * Push a status update to the platform.
   *
   * @param externalRef - Platform-specific order reference
   * @param status - New status to push
   * @param config - Integration config with API credentials
   * @returns Promise that resolves on successful push, rejects with error message
   */
  pushStatusUpdate(
    externalRef: string,
    status: RestaurantExternalStatus,
    config: RestaurantExternalIntegrationConfig
  ): Promise<void>;

  /**
   * Validate that the provided config has all required credentials for this platform.
   *
   * @param config - Integration config to validate
   * @returns true if valid, false otherwise
   */
  validateConfig(config: RestaurantExternalIntegrationConfig): boolean;

  /**
   * Map internal RestaurantExternalStatus to platform-specific status code.
   * Override if the platform uses different status names.
   *
   * @param status - Internal status
   * @returns Platform-specific status string
   */
  mapStatusToPlatform(status: RestaurantExternalStatus): string;
}

/**
 * Default status mapping for platforms that use standard status names.
 * Most platforms use: NEW, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED, CANCELLED.
 */
export const DEFAULT_STATUS_MAP: Record<RestaurantExternalStatus, string> = {
  NEW: 'NEW',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  PREPARING: 'PREPARING',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
};

/**
 * Base implementation with common logic. Specific platforms extend this.
 */
export abstract class BaseDeliveryAdapter implements DeliveryPlatformAdapter {
  abstract readonly platformId: string;
  abstract readonly platformName: string;

  abstract pushStatusUpdate(
    externalRef: string,
    status: RestaurantExternalStatus,
    config: RestaurantExternalIntegrationConfig
  ): Promise<void>;

  validateConfig(config: RestaurantExternalIntegrationConfig): boolean {
    return !!(config.enabled && config.apiKey?.trim() && config.merchantId?.trim());
  }

  mapStatusToPlatform(status: RestaurantExternalStatus): string {
    return DEFAULT_STATUS_MAP[status] || status;
  }

  /**
   * Helper to construct HTTP request with auth headers.
   */
  protected async fetchWithAuth(
    url: string,
    config: RestaurantExternalIntegrationConfig,
    options: RequestInit = {}
  ): Promise<Response> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    // Add Authorization header based on platform convention
    // Most use Bearer token, some use API-Key header
    if (!headers['Authorization'] && !headers['x-api-key']) {
      headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    }

    return fetch(url, {
      ...options,
      headers,
    });
  }
}
