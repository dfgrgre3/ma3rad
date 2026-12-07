import { restaurantSettingsService } from '../RestaurantSettingsService';
import type { PaymentGatewayAdapter, PaymentIntent, PaymentVerificationResult } from './PaymentGatewayAdapter';
import { PaymobAdapter } from './PaymobAdapter';
import { StcPayAdapter } from './StcPayAdapter';

/**
 * Registry of payment gateway adapters.
 */
const GATEWAY_REGISTRY = new Map<string, PaymentGatewayAdapter>();

/**
 * Register a payment gateway adapter.
 */
export function registerPaymentGateway(adapter: PaymentGatewayAdapter): void {
  GATEWAY_REGISTRY.set(adapter.gatewayId, adapter);
}

/**
 * Get a payment gateway adapter by ID.
 */
export function getPaymentGateway(gatewayId: string): PaymentGatewayAdapter | undefined {
  return GATEWAY_REGISTRY.get(gatewayId);
}

/**
 * Get all registered payment gateways.
 */
export function getAllPaymentGateways(): PaymentGatewayAdapter[] {
  return Array.from(GATEWAY_REGISTRY.values());
}

/**
 * Create a payment intent using the specified gateway.
 */
export async function createPaymentIntent(
  gatewayId: string,
  amount: number,
  currency: string,
  description: string,
  metadata: Record<string, unknown>
): Promise<PaymentIntent> {
  const adapter = getPaymentGateway(gatewayId);
  if (!adapter) {
    throw new Error(`Payment gateway '${gatewayId}' is not registered`);
  }

  const configs = (await restaurantSettingsService.getDecryptedIntegrations()) ?? [];
  const config = configs.find((c) => c.id === gatewayId || c.category === 'PAYMENT' && c.enabled);

  if (!config) {
    throw new Error(`Payment gateway '${gatewayId}' is not configured or not enabled`);
  }

  if (!adapter.validateConfig(config)) {
    throw new Error(`Payment gateway '${gatewayId}' configuration is invalid`);
  }

  return adapter.createPaymentIntent(amount, currency, description, metadata, config);
}

/**
 * Verify a payment using the specified gateway.
 */
export async function verifyPayment(
  gatewayId: string,
  gatewayReference: string,
  context?: import('./PaymentGatewayAdapter').PaymentVerificationContext
): Promise<PaymentVerificationResult> {
  const adapter = getPaymentGateway(gatewayId);
  if (!adapter) {
    throw new Error(`Payment gateway '${gatewayId}' is not registered`);
  }

  const configs = (await restaurantSettingsService.getDecryptedIntegrations()) ?? [];
  const config = configs.find((c) => c.id === gatewayId || c.category === 'PAYMENT' && c.enabled);

  if (!config) {
    throw new Error(`Payment gateway '${gatewayId}' is not configured or not enabled`);
  }

  return adapter.verifyPayment(gatewayReference, config, context);
}

/**
 * Handle webhook callback from a payment gateway.
 */
export async function handlePaymentWebhook(
  gatewayId: string,
  payload: unknown,
  headers: Record<string, string>
): Promise<PaymentVerificationResult> {
  const adapter = getPaymentGateway(gatewayId);
  if (!adapter) {
    throw new Error(`Payment gateway '${gatewayId}' is not registered`);
  }

  const configs = (await restaurantSettingsService.getDecryptedIntegrations()) ?? [];
  const config = configs.find((c) => c.id === gatewayId || c.category === 'PAYMENT' && c.enabled);

  if (!config) {
    throw new Error(`Payment gateway '${gatewayId}' is not configured or not enabled`);
  }

  if (!adapter.handleWebhook) {
    throw new Error(`Payment gateway '${gatewayId}' does not support webhooks`);
  }

  return adapter.handleWebhook(payload, headers, config);
}

// Register available gateways
registerPaymentGateway(new PaymobAdapter());
registerPaymentGateway(new StcPayAdapter());
