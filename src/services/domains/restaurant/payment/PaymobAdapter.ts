import { BasePaymentGatewayAdapter } from './PaymentGatewayAdapter';
import type { RestaurantExternalIntegrationConfig } from '../RestaurantSettingsService';
import type { PaymentIntent, PaymentVerificationResult } from './PaymentGatewayAdapter';

/**
 * Paymob payment gateway adapter.
 *
 * Paymob is a popular payment gateway in Egypt and the MENA region.
 * API documentation: https://docs.paymob.com/
 *
 * Integration flow:
 * 1. Authenticate with API key to get auth token
 * 2. Create payment order
 * 3. Get payment key for the order
 * 4. Return iframe URL for customer to complete payment
 * 5. Verify payment via transaction API or webhook
 *
 * Note: This is a template implementation. Actual API endpoints and authentication
 * must be verified with Paymob's official documentation.
 */
export class PaymobAdapter extends BasePaymentGatewayAdapter {
  readonly gatewayId = 'paymob';
  readonly gatewayName = 'Paymob';

  private readonly API_BASE = 'https://accept.paymob.com/api';

  /**
   * Step 1: Authenticate with Paymob to get auth token.
   */
  private async authenticate(config: RestaurantExternalIntegrationConfig): Promise<string> {
    const response = await this.fetchWithAuth(
      `${this.API_BASE}/auth/tokens`,
      config,
      {
        method: 'POST',
        body: JSON.stringify({
          api_key: config.apiKey.trim(),
        }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Paymob authentication failed: ${response.status} ${errorText}`);
    }

    const data = await response.json();
    const token = data?.token;
    if (!token) {
      throw new Error('Paymob authentication did not return a token');
    }

    return token;
  }

  /**
   * Step 2: Create a payment order.
   */
  private async createOrder(
    authToken: string,
    amount: number,
    currency: string,
    orderId: string,
    metadata: Record<string, unknown>
  ): Promise<number> {
    const response = await fetch(`${this.API_BASE}/ecommerce/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        auth_token: authToken,
        delivery_needed: false,
        amount_cents: amount,
        currency,
        merchant_order_id: orderId,
        items: [],
        shipping_data: {
          first_name: 'Restaurant',
          last_name: 'Order',
          email: 'restaurant@example.com',
          phone_number: '+200000000000',
          apartment: 'NA',
          floor: 'NA',
          street: 'NA',
          building: 'NA',
          shipping_method: 'NA',
          postal_code: 'NA',
          city: 'NA',
          country: 'NA',
          state: 'NA',
        },
        metadata,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Paymob order creation failed: ${response.status} ${errorText}`);
    }

    const data = await response.json();
    const paymobOrderId = data?.id;
    if (!paymobOrderId) {
      throw new Error('Paymob order creation did not return an order ID');
    }

    return paymobOrderId;
  }

  /**
   * Step 3: Get payment key for the order.
   */
  private async getPaymentKey(
    authToken: string,
    paymobOrderId: number,
    amount: number,
    currency: string,
    integrationId: string
  ): Promise<string> {
    const response = await fetch(`${this.API_BASE}/acceptance/payment_keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        auth_token: authToken,
        amount_cents: amount,
        expiration: 3600, // 1 hour
        order_id: paymobOrderId,
        billing_data: {
          first_name: 'Restaurant',
          last_name: 'Order',
          email: 'restaurant@example.com',
          phone_number: '+200000000000',
          apartment: 'NA',
          floor: 'NA',
          street: 'NA',
          building: 'NA',
          shipping_method: 'NA',
          postal_code: 'NA',
          city: 'NA',
          country: 'NA',
          state: 'NA',
        },
        currency,
        integration_id: integrationId,
        lock_order_when_paid: false,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Paymob payment key request failed: ${response.status} ${errorText}`);
    }

    const data = await response.json();
    const token = data?.token;
    if (!token) {
      throw new Error('Paymob payment key request did not return a token');
    }

    return token;
  }

  async createPaymentIntent(
    amount: number,
    currency: string,
    description: string,
    metadata: Record<string, unknown>,
    config: RestaurantExternalIntegrationConfig
  ): Promise<PaymentIntent> {
    try {
      // Parse integration ID from merchant ID or use a default
      // In production, this should be stored separately in the config
      const integrationId = config.merchantId?.trim() || '0';

      // Step 1: Authenticate
      const authToken = await this.authenticate(config);

      // Step 2: Create order
      const orderId = metadata.orderId as string || 'unknown';
      const paymobOrderId = await this.createOrder(authToken, amount, currency, orderId, metadata);

      // Step 3: Get payment key
      const paymentKey = await this.getPaymentKey(authToken, paymobOrderId, amount, currency, integrationId);

      // Construct iframe URL
      const paymentUrl = `https://accept.paymob.com/api/acceptance/iframes/${integrationId}?payment_token=${paymentKey}`;

      return {
        intentId: String(paymobOrderId),
        paymentUrl,
        amount,
        currency,
        status: 'PENDING',
        gatewayReference: paymentKey,
      };
    } catch (error) {
      if (error instanceof Error) {
        throw error;
      }
      throw new Error('Failed to create Paymob payment intent');
    }
  }

  async verifyPayment(
    gatewayReference: string,
    config: RestaurantExternalIntegrationConfig,
    context?: { intentId?: string; merchantOrderId?: string }
  ): Promise<PaymentVerificationResult> {
    try {
      const authToken = await this.authenticate(config);

      // Preferred path: inquire the Paymob order by its id (stored as
      // intentId) — `/ecommerce/orders/{id}` returns the order with its
      // transactions, which is the documented way to check payment state.
      if (context?.intentId) {
        const orderRes = await fetch(
          `${this.API_BASE}/ecommerce/orders/${encodeURIComponent(context.intentId)}`,
          { method: 'GET', headers: { Authorization: `Bearer ${authToken}` } }
        );
        if (orderRes.ok) {
          const orderData = await orderRes.json();
          const order = orderData?.data ?? orderData ?? {};
          const txs: any[] = Array.isArray(order?.transactions) ? order.transactions : [];
          const paidTx = txs.find((t) => t?.success === true);
          const success = Boolean(paidTx) || order?.is_paid === true || order?.paid === true;
          return {
            success,
            transactionId: paidTx?.id?.toString() ?? order?.last_transaction?.id?.toString(),
            amount: paidTx?.amount_cents ?? order?.amount_cents,
            currency: order?.currency,
            gatewayResponse: orderData,
            error: success ? undefined : 'Payment not completed yet',
          };
        }
        // Order inquiry failed — fall through to the legacy lookup below.
      }

      // Fallback: look the payment up by the stored gateway reference.
      const response = await fetch(
        `${this.API_BASE}/acceptance/transactions/${gatewayReference}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Paymob transaction verification failed: ${response.status} ${errorText}`);
      }

      const data = await response.json();

      // Check if transaction was successful
      const txn = data?.data ?? {};
      const isSuccess = data?.success === true && (txn?.is_success === true || txn?.success === true);

      return {
        success: isSuccess,
        transactionId: txn?.id?.toString(),
        amount: txn?.amount_cents,
        currency: txn?.currency,
        gatewayResponse: data,
        error: isSuccess ? undefined : 'Payment was not successful',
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
        error: 'Failed to verify Paymob payment',
      };
    }
  }

  validateConfig(config: RestaurantExternalIntegrationConfig): boolean {
    // Paymob requires API key and integration ID (stored in merchantId)
    return !!(
      config.enabled &&
      config.apiKey?.trim() &&
      config.merchantId?.trim()
    );
  }
}
