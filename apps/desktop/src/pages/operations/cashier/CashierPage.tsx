import React, { useCallback } from 'react';
import { AlertCircle, CheckCircle, Loader2, X } from 'lucide-react';
import { useCashier } from '../../../hooks/domains/treasury/useCashier';
import { CashierHeader } from './CashierHeader';
import { CashStatusCards } from './CashStatusCards';
import { AutoCloseScheduleCard } from './AutoCloseScheduleCard';
import { ExpensesTable } from './ExpensesTable';
import { OpenShiftModal } from './OpenShiftModal';
import { CloseShiftModal } from './CloseShiftModal';
import { AddExpenseModal } from './AddExpenseModal';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { usePageAccess } from '../../../hooks/domains/licensing/usePageAccess';

export const CashierPage: React.FC = () => {
  const {
    currentUser,
    registers,
    activeShift,
    operationsShift,
    lastClosedShift,
    shiftRegisterId,
    autoCloseEnabled,
    setAutoCloseEnabled,
    autoCloseTime,
    setAutoCloseTime,
    expenses,
    categories,
    isLoading,
    isOpenShiftModal,
    setIsOpenShiftModal,
    isCloseShiftModal,
    setIsCloseShiftModal,
    isExpenseModalOpen,
    setIsExpenseModalOpen,
    notification,
    setNotification,
    expectedEndingCash,
    loadData,
    openShift,
    closeShift,
    addExpense,
    saveSchedule,
    suggestedOpeningBalance,
  } = useCashier();
  const onSuggestedBalanceError = useCallback((error: unknown) => {
    setNotification({
      type: 'error',
      message: `تعذر تحميل الرصيد الافتتاحي: ${error instanceof Error ? error.message : String(error)}`,
    });
  }, [setNotification]);

  const defaultReg = registers.find((r) => r.isDefault) || registers[0];
  // قيود أقسام الخزينة من المنصة المركزية — تخفي أقسام الواجهة عند تعطيلها.
  const pageAccess = usePageAccess('/cashboxes');
  const canViewShifts = pageAccess.allows('ui.cashier.cashier.section.shifts.view');
  const canViewExpenses = pageAccess.allows('ui.cashier.cashier.section.expenses.view');
  const canViewCashboxes = pageAccess.allows('ui.cashier.cashier.section.cashboxes.view');
  const canManageShifts = canViewShifts && PermissionService.can(currentUser, 'ui.cashier.cashier.manage');

  if (isLoading && registers.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-muted">
        <Loader2 className="w-8 h-8 animate-spin ml-2" />
        جاري تحميل بيانات الخزينة...
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 overflow-y-auto h-full relative">
      {notification && (
        <div className={`fixed top-6 left-6 z-[60] px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 animate-in slide-in-from-top-2 fade-in duration-300 ${
          notification.type === 'success' ? 'bg-success text-white' : 'bg-danger text-white'
        }`}>
          {notification.type === 'success' ? <CheckCircle className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
          <span className="font-bold text-sm">{notification.message}</span>
          <button onClick={() => setNotification(null)} className="opacity-70 hover:opacity-100"><X className="w-4 h-4" /></button>
        </div>
      )}

      <CashierHeader
        currentUser={currentUser}
        activeShift={activeShift}
        isLoading={isLoading}
        onOpenShiftModal={() => setIsOpenShiftModal(true)}
        onCloseShiftModal={() => setIsCloseShiftModal(true)}
        onOpenExpenseModal={() => setIsExpenseModalOpen(true)}
        onRefresh={loadData}
        canUseShifts={canViewShifts}
        canUseExpenses={canViewExpenses}
      />

      {canViewShifts && operationsShift && (
        <div className="rounded-xl border border-success-border bg-success-soft/60 p-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="text-sm text-success">
            <span className="font-black">وردية التشغيل الحالية: {operationsShift.definitionName}</span>
            <span className="text-xs mr-2 text-success">
              {operationsShift.businessDate} · {operationsShift.shiftNumber}
            </span>
            <div className="text-xs text-success mt-1">
              أي وردية كاشير جديدة ستُربط تلقائياً بهذه الوردية، ويجب إغلاقها قبل تسليم التشغيل.
            </div>
          </div>
          <a href="/operations/shifts"
            className="px-3 py-2 rounded-lg bg-success text-white text-xs font-bold">
            إدارة وردية التشغيل
          </a>
        </div>
      )}

      {canViewShifts && (
        <AutoCloseScheduleCard
          lastClosedShift={lastClosedShift}
          autoCloseEnabled={autoCloseEnabled}
          onAutoCloseEnabledChange={setAutoCloseEnabled}
          autoCloseTime={autoCloseTime}
          onAutoCloseTimeChange={setAutoCloseTime}
          canManageShifts={canManageShifts}
          onSaveSchedule={saveSchedule}
        />
      )}

      {canViewCashboxes && <CashStatusCards defaultRegister={defaultReg} activeShift={activeShift} expenses={expenses} />}

      {canViewExpenses && <ExpensesTable expenses={expenses} />}

      {canViewShifts && (
      <OpenShiftModal
        isOpen={isOpenShiftModal}
        registers={registers}
        defaultRegisterId={shiftRegisterId}
        onClose={() => setIsOpenShiftModal(false)}
        onSubmit={openShift}
        getSuggestedBalance={suggestedOpeningBalance}
        onSuggestionError={onSuggestedBalanceError}
      />
      )}

      {canViewShifts && (
      <CloseShiftModal
        isOpen={isCloseShiftModal}
        activeShift={activeShift}
        expectedEndingCash={expectedEndingCash}
        onClose={() => setIsCloseShiftModal(false)}
        onSubmit={closeShift}
      />
      )}

      {canViewExpenses && (
      <AddExpenseModal
        isOpen={isExpenseModalOpen}
        categories={categories}
        onClose={() => setIsExpenseModalOpen(false)}
        onSubmit={addExpense}
      />
      )}
    </div>
  );
};

export default CashierPage;
