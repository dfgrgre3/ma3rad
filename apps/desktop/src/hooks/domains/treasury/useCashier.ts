import { useState, useEffect, useMemo, useCallback, useContext } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { createRoutedCashierService } from '../../../services/domains/finance/financeLanOps';
import {
  OperationsShiftService,
  type OperationShiftInstance,
} from '../../../services/domains/operations/OperationsShiftService';
import { CashRegister, CashShift, Expense, ExpenseCategory, PaymentType } from '../../../types';
import { CeramicMath } from '../../../utils/products/ceramicMath';
import { LayoutContext } from '../../../contexts/LayoutContext';
import { createRoutedOperationsShiftService } from '../../../services/domains/operations/operationsLanOps';

const cashierService = createRoutedCashierService();
const operationsShiftService = createRoutedOperationsShiftService();

export function useCashier() {
  const { currentUser } = useContext(LayoutContext);
  const [registers, setRegisters] = useState<CashRegister[]>([]);
  const [activeShift, setActiveShift] = useState<CashShift | null>(null);
  const [operationsShift, setOperationsShift] = useState<OperationShiftInstance | null>(null);
  const [lastClosedShift, setLastClosedShift] = useState<CashShift | null>(null);
  const [shiftRegisterId, setShiftRegisterId] = useState('');
  const [autoCloseEnabled, setAutoCloseEnabled] = useState(true);
  const [autoCloseTime, setAutoCloseTime] = useState('23:59');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isOpenShiftModal, setIsOpenShiftModal] = useState(false);
  const [isCloseShiftModal, setIsCloseShiftModal] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showNotification = useCallback((type: 'success' | 'error', message: string) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 3000);
  }, []);
  const suggestedOpeningBalance = useCallback(
    (regId: string) => cashierService.getSuggestedOpeningBalanceAsync(regId),
    []
  );

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      const [regs, shift, exps, cats, schedule] = await Promise.all([
        cashierService.getAllRegistersAsync(),
        cashierService.getActiveShiftAsync(currentUser?.id),
        cashierService.getAllExpensesAsync(),
        cashierService.getExpenseCategoriesAsync(),
        cashierService.getShiftAutoCloseScheduleAsync(),
      ]);
      let currentOperationsShift: OperationShiftInstance | null = null;
      try {
        currentOperationsShift = operationsShiftService.getOpenShiftForBranch();
      } catch {
        currentOperationsShift = null;
      }
      const defaultRegister = regs.find((register) => register.isDefault) || regs[0];

      setRegisters(regs);
      setActiveShift(shift);
      setOperationsShift(currentOperationsShift);
      if (defaultRegister) {
        setShiftRegisterId((selected) => (regs.some((r) => r.id === selected) ? selected : defaultRegister.id));
        setLastClosedShift(await cashierService.getLastClosedShiftAsync(shift?.registerId || defaultRegister.id));
      }
      setAutoCloseEnabled(schedule.enabled);
      setAutoCloseTime(schedule.closeTime);
      setExpenses(exps);
      setCategories(cats);
    } catch (e: any) {
      showNotification('error', `فشل تحميل البيانات: ${e.message}`);
    } finally {
      setIsLoading(false);
    }
  }, [showNotification, currentUser?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onAutoClosed = (event: Event) => {
      const detail = (event as CustomEvent<CashShift[]>).detail || [];
      void loadData().then(() => {
        if (detail.length) {
          const total = detail.reduce(
            (sum, shift) => sum + Number(shift.actualEndingCash ?? shift.expectedEndingCash ?? 0),
            0
          );
          showNotification('success', `أُغلقت ${detail.length} وردية تلقائيًا. إجمالي الرصيد المُرحّل: ${CeramicMath.formatCurrency(total)}`);
        }
      });
    };
    window.addEventListener('cash-shift-auto-closed', onAutoClosed);
    return () => window.removeEventListener('cash-shift-auto-closed', onAutoClosed);
  }, [loadData, showNotification]);

  const expectedEndingCash = useMemo(() => {
    if (!activeShift) return 0;
    return Number((
      activeShift.openingBalance +
      activeShift.totalSalesCash +
      activeShift.totalCustomerPayments -
      activeShift.totalSupplierPayments -
      activeShift.totalExpenses -
      activeShift.totalRefunds
    ).toFixed(2));
  }, [activeShift]);

  const openShift = async (registerId: string, openingBalance: number) => {
    if (!currentUser) throw new Error('يجب تسجيل الدخول قبل فتح الوردية.');
    const register = registers.find((row) => row.id === registerId);
    const operationShiftId = operationsShift && register?.branchId === operationsShift.branchId
      ? operationsShift.id
      : undefined;
    await cashierService.openShift(registerId, currentUser.id, openingBalance, operationShiftId);
    setIsOpenShiftModal(false);
    await loadData();
    showNotification('success', 'تم فتح الوردية بنجاح.');
  };

  const closeShift = async (closingNotes: string) => {
    if (!activeShift) return;
    await cashierService.closeShift(activeShift.id, expectedEndingCash, closingNotes, currentUser?.id || activeShift.userId);
    setIsCloseShiftModal(false);
    await loadData();
    showNotification('success', `تم إغلاق الوردية. الرصيد المُرحّل: ${CeramicMath.formatCurrency(expectedEndingCash)}.`);
  };

  const addExpense = async (cat: string, amount: number, desc: string, recipient: string, paymentType: PaymentType) => {
    if (!activeShift) throw new Error('لا يمكن صرف مصروفات بدون فتح وردية نشطة.');
    await cashierService.addExpense(cat, amount, desc, activeShift.registerId, activeShift.id, paymentType, recipient, currentUser?.id || activeShift.userId);
    setIsExpenseModalOpen(false);
    await loadData();
    showNotification('success', 'تم تسجيل سند الصرف وخصمه من الخزينة.');
  };

  return {
    currentUser, registers, activeShift, operationsShift, lastClosedShift, shiftRegisterId, setShiftRegisterId,
    autoCloseEnabled, setAutoCloseEnabled, autoCloseTime, setAutoCloseTime,
    expenses, categories, isLoading, isOpenShiftModal, setIsOpenShiftModal,
    isCloseShiftModal, setIsCloseShiftModal, isExpenseModalOpen, setIsExpenseModalOpen,
    notification, setNotification, expectedEndingCash, loadData, openShift, closeShift, addExpense,
    saveSchedule: async () => {
      try {
        await routeCall('cashier.saveShiftAutoCloseSchedule', cashierService, 'saveShiftAutoCloseSchedule', [autoCloseEnabled, autoCloseTime]);
        showNotification('success', `تم حفظ جدول إغلاق الورديات عند ${autoCloseTime}.`);
      } catch (e) {
        showNotification('error', e instanceof Error ? e.message : 'تعذر حفظ جدول الإغلاق.');
      }
    },
    suggestedOpeningBalance,
  };
}
