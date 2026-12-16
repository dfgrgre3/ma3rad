import { CashierService } from './CashierService';
import { FinancialCalendarEventsService } from './FinancialCalendarEventsService';
import { IntercompanyService } from './IntercompanyService';
import { InstallmentService } from './InstallmentService';
import { FinanceExtrasService } from './FinanceExtrasService';
import { FinanceEnterpriseService } from './FinanceEnterpriseService';
import { createRoutedByOps, type Routed } from '../lan/routedService';

/** Cheque writes. On a LAN client each runs on the Host (idempotent, transactional, as the cashier). */
export const CHEQUE_EXTRAS_LAN_OPS = ['saveCheque', 'deleteCheque'] as const satisfies readonly (keyof FinanceExtrasService)[];
export const CHEQUE_ENTERPRISE_LAN_OPS = ['transitionChequeStatus'] as const satisfies readonly (keyof FinanceEnterpriseService)[];

/** Fixed-asset writes (assets, transfers, maintenance, disposal, depreciation, physical count). */
export const FIXED_ASSET_LAN_OPS = [
  'saveFixedAsset', 'deleteFixedAsset', 'addFixedAssetAttachment', 'transferFixedAsset', 'recordFixedAssetMaintenance',
  'disposeFixedAsset', 'requestFixedAssetDepreciation', 'approveFixedAssetDepreciationRequest',
  'createFixedAssetCountCampaign', 'recordFixedAssetCountObservation', 'finalizeFixedAssetCountCampaign',
] as const satisfies readonly (keyof FinanceExtrasService)[];

/** Customer installment plans and their collection (writes customer_payments / installments / ledger). */
export const INSTALLMENT_LAN_OPS = [
  'createPlan', 'payInstallment', 'reverseInstallmentPayment', 'cancelPlan',
] as const satisfies readonly (keyof InstallmentService)[];

/** Chart-of-accounts and manual journal writes. */
export const LEDGER_LAN_OPS = [
  'createAccount', 'updateAccount', 'deleteAccount', 'createJournalEntry', 'reverseJournalEntry',
] as const satisfies readonly (keyof FinanceExtrasService)[];

/** Bank accounts, reconciliation, budgets and the fiscal-close workflow. */
export const FINANCE_ENTERPRISE_LAN_OPS = [
  'saveBankAccount', 'createBankReconciliation', 'saveBudget',
  'createFiscalYear', 'closeFiscalYear', 'generateFiscalYearOpenings', 'closePeriod', 'reopenPeriod', 'lockPeriod',
  'startPeriodReview', 'submitPeriodForApproval', 'approveAndClosePeriod',
  'createPeriodCloseTask', 'updatePeriodCloseTask', 'generateDefaultPeriodTasks',
  'createPeriodAdjustment', 'submitPeriodAdjustment', 'approvePeriodAdjustment', 'postPeriodAdjustment',
  'recordLegacySubledgerReconciliation',
  ...CHEQUE_ENTERPRISE_LAN_OPS,
] as const satisfies readonly (keyof FinanceEnterpriseService)[];

/** Fiscal/period-close writes that run their own durable transaction (serialised async path). */
export const FINANCE_ENTERPRISE_ASYNC_OPS = [
  'createFiscalYear', 'closeFiscalYear', 'generateFiscalYearOpenings', 'closePeriod', 'reopenPeriod', 'lockPeriod',
  'startPeriodReview', 'submitPeriodForApproval', 'approveAndClosePeriod',
  'createPeriodCloseTask', 'updatePeriodCloseTask', 'generateDefaultPeriodTasks',
  'createPeriodAdjustment', 'submitPeriodAdjustment', 'approvePeriodAdjustment', 'postPeriodAdjustment',
  'createBankReconciliation', 'transitionChequeStatus', 'saveBudget',
] as const satisfies readonly (typeof FINANCE_ENTERPRISE_LAN_OPS)[number][];

export const FINANCE_EXTRAS_LAN_OPS = [...CHEQUE_EXTRAS_LAN_OPS, ...FIXED_ASSET_LAN_OPS, ...LEDGER_LAN_OPS] as const;

/** FinanceExtras writes that run their own durable transaction (serialised async path). */
export const FINANCE_EXTRAS_ASYNC_OPS = [
  'saveFixedAsset', 'deleteFixedAsset', 'addFixedAssetAttachment', 'transferFixedAsset', 'recordFixedAssetMaintenance',
  'disposeFixedAsset', 'requestFixedAssetDepreciation', 'approveFixedAssetDepreciationRequest',
  'createFixedAssetCountCampaign', 'recordFixedAssetCountObservation', 'finalizeFixedAssetCountCampaign',
  'createJournalEntry', 'reverseJournalEntry',
] as const satisfies readonly (typeof FINANCE_EXTRAS_LAN_OPS)[number][];
export type RoutedFinanceEnterpriseService = Routed<FinanceEnterpriseService, typeof FINANCE_ENTERPRISE_LAN_OPS[number]>;
export function createRoutedFinanceEnterpriseService(): RoutedFinanceEnterpriseService {
  return createRoutedByOps(new FinanceEnterpriseService(), 'financeEnterprise', FINANCE_ENTERPRISE_LAN_OPS) as never;
}
export type RoutedFinanceExtrasService = Routed<FinanceExtrasService, typeof FINANCE_EXTRAS_LAN_OPS[number]>;
export type RoutedInstallmentService = Routed<InstallmentService, typeof INSTALLMENT_LAN_OPS[number]>;

export function createRoutedFinanceExtrasService(): RoutedFinanceExtrasService {
  return createRoutedByOps(new FinanceExtrasService(), 'financeExtras', FINANCE_EXTRAS_LAN_OPS) as never;
}
export const createRoutedChequeExtrasService = createRoutedFinanceExtrasService;
export function createRoutedInstallmentService(): RoutedInstallmentService {
  return createRoutedByOps(new InstallmentService(), 'installments', INSTALLMENT_LAN_OPS) as never;
}
export function createRoutedChequeEnterpriseService(): Routed<FinanceEnterpriseService, typeof CHEQUE_ENTERPRISE_LAN_OPS[number]> {
  return createRoutedByOps(new FinanceEnterpriseService(), 'financeEnterprise', CHEQUE_ENTERPRISE_LAN_OPS) as never;
}

/** Cash shifts, cash movements and expenses (cash_shifts / cash_transactions / expenses are Host-owned). */
export const CASHIER_LAN_OPS = [
  'openShift', 'closeShift', 'openReplacementShift', 'recordCashMovement', 'recordCashCount', 'getRestaurantCloseReconciliation',
  'addExpense', 'updateExpense', 'deleteExpense',
] as const satisfies readonly (keyof CashierService)[];

export type RoutedCashierService = Routed<CashierService, typeof CASHIER_LAN_OPS[number]>;

export function createRoutedCashierService(): RoutedCashierService {
  return createRoutedByOps(new CashierService(), 'cashier', CASHIER_LAN_OPS) as never;
}

/** Financial calendar events (payments, attachments) and intercompany transactions. */
export const CALENDAR_LAN_OPS = ['saveEvent', 'recordPayment', 'cancelEvent', 'addAttachment', 'reschedule'] as const satisfies readonly (keyof FinancialCalendarEventsService)[];
export const INTERCOMPANY_LAN_OPS = ['create', 'settle'] as const satisfies readonly (keyof IntercompanyService)[];
export type RoutedCalendarService = Routed<FinancialCalendarEventsService, typeof CALENDAR_LAN_OPS[number]>;
export type RoutedIntercompanyService = Routed<IntercompanyService, typeof INTERCOMPANY_LAN_OPS[number]>;
export function createRoutedCalendarService(): RoutedCalendarService {
  return createRoutedByOps(new FinancialCalendarEventsService(), 'financialCalendar', CALENDAR_LAN_OPS) as never;
}
export function createRoutedIntercompanyService(): RoutedIntercompanyService {
  return createRoutedByOps(new IntercompanyService(), 'intercompany', INTERCOMPANY_LAN_OPS) as never;
}
