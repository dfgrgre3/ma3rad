import type { RestaurantExternalIntegrationConfig } from '../RestaurantSettingsService';

/**
 * Payment gateway adapter interface for online payment providers (Paymob, STC Pay, etc.).
 * Each gateway implements its own API integration for creating payment intents and verifying payments.
 */

export interface PaymentIntent {
  /** Unique payment intent ID from the gateway */
  intentId: string;
  /** Gateway-specific payment URL for the customer to complete payment */
  paymentUrl: string;
  /** Amount in smallest currency unit (cents/piastres) */
  amount: number;
  /** Currency code (e.g., 'EGP', 'SAR') */
  currency: string;
  /** Current status of the payment intent */
  status: PaymentIntentStatus;
  /** Gateway's reference for this payment */
  gatewayReference?: string;
}

export type PaymentIntentStatus = 'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

export interface PaymentVerificationResult {
  /** Whether the payment was successful */
  success: boolean;
  /** Transaction ID from the gateway */
  transactionId?: string;
  /** Amount actually paid (in smallest currency unit) */
  amount?: number;
  /** Currency of the transaction */
  currency?: string;
  /** Gateway-specific response data */
  gatewayResponse?: unknown;
  /** Error message if verification failed */
  error?: string;
}

/** Extra identifiers that help a gateway locate the payment during verification. */
export interface PaymentVerificationContext {
  /** Gateway-side intent/order id stored when the intent was created. */
  intentId?: string;
  /** Our internal order id (sent to the gateway as merchant order id). */
  merchantOrderId?: string;
}

export interface PaymentGatewayAdapter {
  /**
   * Gateway identifier (e.g., 'paymob', 'stcpay').
   */
  readonly gatewayId: string;

  /**
   * Gateway display name for error messages and logs.
   */
  readonly gatewayName: string;

  /**
   * Create a payment intent for the given amount.
   *
   * @param amount - Amount in smallest currency unit (cents/piastres)
   * @param currency - Currency code (e.g., 'EGP', 'SAR')
   * @param description - Description of the payment (e.g., order number)
   * @param metadata - Additional metadata to attach to the payment (order ID, customer info, etc.)
   * @param config - Integration config with API credentials
   * @returns Promise that resolves with payment intent details
   */
  createPaymentIntent(
    amount: number,
    currency: string,
    description: string,
    metadata: Record<string, unknown>,
    config: RestaurantExternalIntegrationConfig
  ): Promise<PaymentIntent>;

  /**
   * Verify a payment using its gateway reference or transaction ID.
   *
   * @param gatewayReference - Reference ID from the gateway (intent ID or transaction ID)
   * @param config - Integration config with API credentials
   * @returns Promise that resolves with verification result
   */
  verifyPayment(
    gatewayReference: string,
    config: RestaurantExternalIntegrationConfig,
    context?: PaymentVerificationContext
  ): Promise<PaymentVerificationResult>;

  /**
   * Validate that the provided config has all required credentials for this gateway.
   *
   * @param config - Integration config to validate
   * @returns true if valid, false otherwise
   */
  validateConfig(config: RestaurantExternalIntegrationConfig): boolean;

  /**
   * Handle webhook callback from the gateway (optional - some gateways use webhooks).
   *
   * @param payload - Raw webhook payload from the gateway
   * @param headers - HTTP headers from the webhook request (for signature verification)
   * @param config - Integration config with API credentials
   * @returns Promise that resolves with verification result
   */
  handleWebhook?(
    payload: unknown,
    headers: Record<string, string>,
    config: RestaurantExternalIntegrationConfig
  ): Promise<PaymentVerificationResult>;
}

/**
 * Base implementation with common logic. Specific gateways extend this.
 */
export abstract class BasePaymentGatewayAdapter implements PaymentGatewayAdapter {
  abstract readonly gatewayId: string;
  abstract readonly gatewayName: string;

  abstract createPaymentIntent(
    amount: number,
    currency: string,
    description: string,
    metadata: Record<string, unknown>,
    config: RestaurantExternalIntegrationConfig
  ): Promise<PaymentIntent>;

  abstract verifyPayment(
    gatewayReference: string,
    config: RestaurantExternalIntegrationConfig,
    context?: PaymentVerificationContext
  ): Promise<PaymentVerificationResult>;

  validateConfig(config: RestaurantExternalIntegrationConfig): boolean {
    return !!(config.enabled && config.apiKey?.trim() && config.merchantId?.trim());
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

    // Add Authorization header based on gateway convention
    if (!headers['Authorization'] && !headers['x-api-key']) {
      headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    }

    return fetch(url, {
      ...options,
      headers,
    });
  }

  /**
   * Helper to convert major currency units to minor units (e.g., 100.50 EGP -> 10050).
   */
  protected toMinorUnits(amount: number, currency: string): number {
    const decimals = this.getCurrencyDecimals(currency);
    return Math.round(amount * Math.pow(10, decimals));
  }

  /**
   * Helper to convert minor currency units to major units (e.g., 10050 -> 100.50 EGP).
   */
  protected toMajorUnits(amount: number, currency: string): number {
    const decimals = this.getCurrencyDecimals(currency);
    return amount / Math.pow(10, decimals);
  }

  /**
   * Get number of decimal places for a currency.
   */
  private getCurrencyDecimals(currency: string): number {
    const DECIMALS: Record<string, number> = {
      EGP: 2,
      SAR: 2,
      AED: 2,
      USD: 2,
      EUR: 2,
      GBP: 2,
      JOD: 3,
      KWD: 3,
      BHD: 3,
      OMR: 3,
    };
    return DECIMALS[currency.toUpperCase()] || 2;
  }
}
