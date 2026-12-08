import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { BranchAccessService } from '../auth/BranchAccessService';
import * as shifts from './ShiftManagementService';

type Rest<F> = F extends (db: any, access: any, ...rest: infer R) => infer T ? (...rest: R) => T : never;

/**
 * Class facade over the function-style ShiftManagementService so its writes can be
 * routed to the Host (routeCall needs an object with methods; db/branchAccess are bound here).
 */
export class ShiftManagementFacade {
  private db = DatabaseManager.getInstance();
  private access = new BranchAccessService();

  saveShiftTemplate: Rest<typeof shifts.saveShiftTemplate> = (...a) => shifts.saveShiftTemplate(this.db, this.access, ...a);
  duplicateShiftTemplate: Rest<typeof shifts.duplicateShiftTemplate> = (...a) => shifts.duplicateShiftTemplate(this.db, this.access, ...a);
  updateShiftTemplateStatus: Rest<typeof shifts.updateShiftTemplateStatus> = (...a) => shifts.updateShiftTemplateStatus(this.db, this.access, ...a);
  createShiftSchedule: Rest<typeof shifts.createShiftSchedule> = (...a) => shifts.createShiftSchedule(this.db, this.access, ...a);
  upsertScheduleEntry: Rest<typeof shifts.upsertScheduleEntry> = (...a) => shifts.upsertScheduleEntry(this.db, this.access, ...a);
  autoDistributeSchedule: Rest<typeof shifts.autoDistributeSchedule> = (...a) => shifts.autoDistributeSchedule(this.db, this.access, ...a);
  copySchedulePattern: Rest<typeof shifts.copySchedulePattern> = (...a) => shifts.copySchedulePattern(this.db, this.access, ...a);
  swapScheduleEntries: Rest<typeof shifts.swapScheduleEntries> = (...a) => shifts.swapScheduleEntries(this.db, this.access, ...a);
  updateScheduleStatus: Rest<typeof shifts.updateScheduleStatus> = (...a) => shifts.updateScheduleStatus(this.db, this.access, ...a);
  saveLaborRequirement: Rest<typeof shifts.saveLaborRequirement> = (...a) => shifts.saveLaborRequirement(this.db, this.access, ...a);
}
