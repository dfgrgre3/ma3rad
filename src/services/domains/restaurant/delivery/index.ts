/**
 * Delivery platform adapters registry.
 *
 * This module exports all available platform adapters and registers them
 * with the sync worker on import.
 */

import { registerDeliveryAdapter } from './DeliverySyncWorker';
import { TalabatAdapter } from './TalabatAdapter';

// Register available adapters
// Note: Placeholder adapters are auto-registered in DeliverySyncWorker
// Real adapters replace the placeholders when registered

export { TalabatAdapter };

// Register real adapters (they replace placeholders)
registerDeliveryAdapter(new TalabatAdapter());

/**
 * TODO: Add more platform adapters as they are implemented:
 *
 * import { JahezAdapter } from './JahezAdapter';
 * registerDeliveryAdapter(new JahezAdapter());
 *
 * import { MrsoolAdapter } from './MrsoolAdapter';
 * registerDeliveryAdapter(new MrsoolAdapter());
 *
 * import { CareemAdapter } from './CareemAdapter';
 * registerDeliveryAdapter(new CareemAdapter());
 */
