import { useEffect, useState } from 'react';
import { CashierService } from '../../../services/domains/finance/CashierService';
import type { ExpenseCategory } from '../../../types';

export function useExpenseCategories() {
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    new CashierService().getExpenseCategoriesAsync()
      .then((rows) => { if (!cancelled) setCategories(rows); })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'تعذر تحميل تصنيفات المصروفات');
      });
    return () => { cancelled = true; };
  }, []);

  return { categories, error };
}
