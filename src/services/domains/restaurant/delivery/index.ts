/**
 * Delivery platform adapters registry.
 *
 * This module exports all available platform adapters and registers them
 * with the sync worker on import.
 */

import { registerDeliveryAdapter } from './DeliverySyncWorker';
import { TalabatAdapter } from './TalabatAdapter';

// Register available adapters

export { TalabatAdapter };

// Only platforms with a real adapter are registered
registerDeliveryAdapter(new TalabatAdapter());
