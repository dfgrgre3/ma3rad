/**
 * Payment gateway integration module.
 *
 * This module provides:
 * - Payment gateway adapters (Paymob, STC Pay, etc.)
 * - Payment transaction tracking
 * - Payment verification
 *
 * Usage:
 * 1. Import to register gateways
 * 2. Use createPaymentIntent() to create payment requests
 * 3. Use verifyPayment() to check payment status
 * 4. Use paymentTransactionService to track transactions
 */

export type { PaymentGatewayAdapter, PaymentIntent, PaymentVerificationResult, PaymentIntentStatus } from './PaymentGatewayAdapter';
export { BasePaymentGatewayAdapter } from './PaymentGatewayAdapter';
export { PaymobAdapter } from './PaymobAdapter';
export { StcPayAdapter } from './StcPayAdapter';
export { registerPaymentGateway, getPaymentGateway, getAllPaymentGateways, createPaymentIntent, verifyPayment, handlePaymentWebhook } from './PaymentGatewayRegistry';
export { PaymentTransactionService, paymentTransactionService, type PaymentTransaction } from './PaymentTransactionService';
