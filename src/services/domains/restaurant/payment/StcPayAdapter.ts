import { BasePaymentGatewayAdapter } from './PaymentGatewayAdapter';
import type { RestaurantExternalIntegrationConfig } from '../RestaurantSettingsService';
import type { PaymentIntent, PaymentVerificationResult } from './PaymentGatewayAdapter';

/**
 * STC Pay payment gateway adapter.
 *
 * STC Pay is a popular digital wallet and payment gateway in Saudi Arabia.
 * API documentation: https://developer.stc.pay/
 *
 * Note: This is a template implementation. Actual API endpoints and authentication
 * must be verified with STC Pay's official documentation.
 */
export class StcPayAdapter extends BasePaymentGatewayAdapter {
  readonly gatewayId = 'stcpay';
  readonly gatewayName = 'STC Pay';

  private readonly API_BASE = 'https://b2b.stcpay.com/api';

  async createPaymentIntent(
    amount: number,
    currency: string,
    description: string,
    metadata: Record<string, unknown>,
    config: RestaurantExternalIntegrationConfig
  ): Promise<PaymentIntent> {
    try {
      const orderId = metadata.orderId as string || 'unknown';

      // STC Pay typically uses merchant ID and secret for authentication
      const response = await this.fetchWithAuth(
        `${this.API_BASE}/v1/payment`,
        config,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: this.toMajorUnits(amount, currency),
            currency,
            description,
            merchant_order_id: orderId,
            customer_phone: metadata.customerPhone as string || '+966500000000',
            callback_url: metadata.callbackUrl as string,
            metadata,
          }),
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`STC Pay payment creation failed: ${response.status} ${errorText}`);
      }

      const data = await response.json();

      const paymentUrl = data?.payment_url || data?.checkout_url;
      const intentId = data?.payment_reference || data?.reference;

      if (!paymentUrl || !intentId) {
        throw new Error('STC Pay did not return payment URL or reference');
      }

      return {
        intentId,
        paymentUrl,
        amount,
        currency,
        status: 'PENDING',
        gatewayReference: intentId,
      };
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to create STC Pay payment intent');
    }
  }

  async verifyPayment(
    gatewayReference: string,
    config: RestaurantExternalIntegrationConfig
  ): Promise<PaymentVerificationResult> {
    try {
      const response = await this.fetchWithAuth(
        `${this.API_BASE}/v1/payment/${gatewayReference}`,
        config,
        {
          method: 'GET',
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`STC Pay payment verification failed: ${response.status} ${errorText}`);
      }

      const data = await response.json();

      // Check if payment was successful
      const isSuccess = data?.status === 'SUCCESS' || data?.payment_status === 'SUCCESS';

      return {
        success: isSuccess,
        transactionId: data?.transaction_id?.toString(),
        amount: data?.amount ? this.toMinorUnits(Number(data.amount), data.currency || 'SAR') : undefined,
        currency: data?.currency || 'SAR',
        gatewayResponse: data,
        error: isSuccess ? undefined : data?.error_message || 'Payment was not successful',
      };
    } catch (error) {
      if (error instanceof Error) {
        return {
          success: false,
          error: error.message,
        };
      }
      return {
        success: false,
        error: 'Failed to verify STC Pay payment',
      };
    }
  }

  validateConfig(config: RestaurantExternalIntegrationConfig): boolean {
    // STC Pay requires API key and merchant ID
    return !!(
      config.enabled &&
      config.apiKey?.trim() &&
      config.merchantId?.trim()
    );
  }
}
