import { OperationsShiftService } from '../../../../services/domains/operations/OperationsShiftService';
import { createRoutedOperationsShiftService } from '../../../../services/domains/operations/operationsLanOps';

/** Shared service instance (was a module-level singleton in the page). */
export const service = createRoutedOperationsShiftService();
