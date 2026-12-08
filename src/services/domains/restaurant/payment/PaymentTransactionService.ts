import { DatabaseManager } from '../../../../database/repositories/databaseManager';
import { AuthService } from '../../auth/AuthService';
import { ModuleRegistryService } from '../../config/ModuleRegistryService';
import type { PaymentIntent, PaymentVerificationResult } from './PaymentGatewayAdapter';
import { verifyPayment } from './PaymentGatewayRegistry';
import { restaurantSettingsService } from '../RestaurantSettingsService';

/**
 * Service to track and manage online payment transactions.
 *
 * Payment transactions are stored in restaurant_payment_transactions table and linked
 * to restaurant orders. This service handles:
 * - Recording payment intents
 * - Verifying payment status
 * - Updating order status on successful payment
 */

export interface PaymentTransaction {
  id: string;
  orderId: string;
  orderNumber: string;
  gatewayId: string;
  gatewayName: string;
  gatewayReference: string;
  /** Gateway-side intent/order id (e.g. Paymob order id) for webhook correlation. */
  intentId?: string;
  amount: number;
  currency: string;
  status: 'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  paymentUrl?: string;
  transactionId?: string;
  gatewayResponse?: unknown;
  error?: string;
  createdAt: string;
  verifiedAt?: string;
}

export class PaymentTransactionService {
  private db = DatabaseManager.getInstance();

  private actor() {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    return AuthService.requireAuth();
  }

  /**
   * Record a new payment transaction when a payment intent is created.
   */
  public recordPaymentIntent(input: {
    orderId: string;
    orderNumber: string;
    gatewayId: string;
    gatewayName: string;
    intent: PaymentIntent;
  }): PaymentTransaction {
    const actor = this.actor();
    const id = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

    this.db.run(
      `INSERT INTO restaurant_payment_transactions
        (id, order_id, order_number, gateway_id, gateway_name, gateway_reference,
         intent_id, amount, currency, status, payment_url, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [
        id,
        input.orderId,
        input.orderNumber,
        input.gatewayId,
        input.gatewayName,
        input.intent.gatewayReference || '',
        input.intent.intentId || null,
        input.intent.amount,
        input.intent.currency,
        input.intent.status,
        input.intent.paymentUrl || null,
      ]
    );

    return this.getTransaction(id)!;
  }

  /**
   * Get a payment transaction by ID.
   */
  public getTransaction(id: string): PaymentTransaction | null {
    const row = this.db.query<PaymentTransaction>(
      `SELECT id, order_id AS orderId, order_number AS orderNumber,
              gateway_id AS gatewayId, gateway_name AS gatewayName,
              gateway_reference AS gatewayReference, intent_id AS intentId, amount, currency, status,
              payment_url AS paymentUrl, transaction_id AS transactionId,
              gateway_response AS gatewayResponse, error,
              created_at AS createdAt, verified_at AS verifiedAt
       FROM restaurant_payment_transactions WHERE id = ?`,
      [id]
    )[0];

    if (!row) return null;

    // Parse JSON fields
    if (row.gatewayResponse && typeof row.gatewayResponse === 'string') {
      try {
        row.gatewayResponse = JSON.parse(row.gatewayResponse);
      } catch {
        // Keep as string if parsing fails
      }
    }

    return row;
  }

  /**
   * Find a transaction by any gateway-side reference (intent id, payment key,
   * or settled transaction id). Used to correlate payment webhook callbacks.
   */
  public findTransactionByGatewayRef(gatewayId: string, ref: string): PaymentTransaction | null {
    const value = String(ref ?? '').trim();
    if (!value) return null;
    const row = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_payment_transactions
       WHERE gateway_id = ? AND (intent_id = ? OR gateway_reference = ? OR transaction_id = ?)
       ORDER BY created_at DESC LIMIT 1`,
      [gatewayId, value, value, value]
    )[0];
    return row ? this.getTransaction(row.id) : null;
  }

  /**
   * Get payment transaction by order ID.
   */
  public getTransactionByOrderId(orderId: string): PaymentTransaction | null {
    const row = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_payment_transactions WHERE order_id = ? ORDER BY created_at DESC LIMIT 1`,
      [orderId]
    )[0];

    return row ? this.getTransaction(row.id) : null;
  }

  /**
   * Verify a payment transaction by checking with the gateway.
   */
  public async verifyTransaction(transactionId: string): Promise<PaymentVerificationResult> {
    const transaction = this.getTransaction(transactionId);
    if (!transaction) {
      throw new Error('Payment transaction not found');
    }

    if (transaction.status === 'SUCCEEDED') {
      return {
        success: true,
        transactionId: transaction.transactionId,
        amount: transaction.amount,
        currency: transaction.currency,
      };
    }

    if (transaction.status === 'FAILED' || transaction.status === 'CANCELLED') {
      return {
        success: false,
        error: transaction.error || 'Payment already failed or cancelled',
      };
    }

    // Verify with gateway
    let result = await verifyPayment(transaction.gatewayId, transaction.gatewayReference, {
      intentId: transaction.intentId,
      merchantOrderId: transaction.orderId,
    });

    // PAY-02: no gateway answer (timeout/network error) is not a final failure; keep the
    // transaction retryable instead of marking it FAILED.
    if (!result.success && !result.gatewayResponse) {
      return { ...result, error: result.error || 'Payment verification could not reach the gateway; retry later' };
    }

    // PAY-01: never accept success unless amount and currency match the recorded transaction.
    if (result.success) {
      const gwAmount = result.amount === undefined || result.amount === null ? NaN : Number(result.amount);
      const amountOk = Number.isFinite(gwAmount) && Math.abs(gwAmount - Number(transaction.amount)) < 0.5;
      const currencyOk = !!result.currency
        && String(result.currency).toUpperCase() === String(transaction.currency).toUpperCase();
      if (!amountOk || !currencyOk) {
        result = {
          ...result,
          success: false,
          error: 'Gateway amount/currency does not match the recorded transaction',
        };
      }
    }

    // Update transaction status
    const newStatus = result.success ? 'SUCCEEDED' : 'FAILED';
    this.db.run(
      `UPDATE restaurant_payment_transactions
       SET status = ?, transaction_id = ?, gateway_response = ?, error = ?, verified_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        newStatus,
        result.transactionId || null,
        result.gatewayResponse ? JSON.stringify(result.gatewayResponse) : null,
        result.error || null,
        transactionId,
      ]
    );

    // If payment succeeded, update the order status
    if (result.success) {
      this.updateOrderPaymentStatus(transaction.orderId, true);
    }

    return result;
  }

  /**
   * Update order's payment status based on payment verification.
   */
  private updateOrderPaymentStatus(orderId: string, paid: boolean): void {
    this.db.run(
      `UPDATE restaurant_orders SET paid = ?, payment_method = 'ONLINE', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [paid ? 1 : 0, orderId]
    );
  }

  /**
   * Get all payment transactions with optional filtering.
   */
  public getTransactions(filters?: {
    gatewayId?: string;
    status?: string;
    fromDate?: string;
    toDate?: string;
  }): PaymentTransaction[] {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters?.gatewayId) {
      conditions.push('gateway_id = ?');
      params.push(filters.gatewayId);
    }

    if (filters?.status) {
      conditions.push('status = ?');
      params.push(filters.status);
    }

    if (filters?.fromDate) {
      conditions.push('date(created_at) >= ?');
      params.push(filters.fromDate);
    }

    if (filters?.toDate) {
      conditions.push('date(created_at) <= ?');
      params.push(filters.toDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = this.db.query<PaymentTransaction>(
      `SELECT id, order_id AS orderId, order_number AS orderNumber,
              gateway_id AS gatewayId, gateway_name AS gatewayName,
              gateway_reference AS gatewayReference, intent_id AS intentId, amount, currency, status,
              payment_url AS paymentUrl, transaction_id AS transactionId,
              gateway_response AS gatewayResponse, error,
              created_at AS createdAt, verified_at AS verifiedAt
       FROM restaurant_payment_transactions
       ${whereClause}
       ORDER BY created_at DESC`,
      params
    );

    // Parse JSON fields
    return rows.map((row) => {
      if (row.gatewayResponse && typeof row.gatewayResponse === 'string') {
        try {
          row.gatewayResponse = JSON.parse(row.gatewayResponse);
        } catch {
          // Keep as string if parsing fails
        }
      }
      return row;
    });
  }
}

export const paymentTransactionService = new PaymentTransactionService();
