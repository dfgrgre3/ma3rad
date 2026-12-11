import React from 'react';
import { RotateCcw, Plus, FileSpreadsheet, FileDown } from 'lucide-react';
import { PageHeader } from '../../../../components/ui/PageHeader';
import type { ReturnsPageContext } from '../useReturnsPage';

interface Props {
  ctx: ReturnsPageContext;
}

export const ReturnsHeader: React.FC<Props> = ({ ctx }) => {
  const { canApproveReturn, canRefund, doExport, newReturnLabel, openModal, pageCopy, ret, setShowHistoricalReconciliation } = ctx;
  return (
    <>
      <div className="bg-surface border-b border-line px-6 pt-4">
        <PageHeader
          icon={<RotateCcw className="w-5 h-5" />}
          title={pageCopy?.title || 'مرتجع مبيعات المعرض'}
          description={pageCopy?.description || 'تسجيل المرتجعات، إرجاع البضاعة للمخزن، وتحديث الأثر المالي ورصيد العميل'}
          actions={<>
            <button onClick={() => doExport('excel')} className="flex items-center gap-1.5 px-3 py-2 bg-surface border border-line hover:bg-surface-muted text-ink rounded-xl text-xs font-bold"><FileSpreadsheet className="w-4 h-4 text-success" /> جدول بيانات</button>
            <button onClick={() => doExport('pdf')} className="flex items-center gap-1.5 px-3 py-2 bg-surface border border-line hover:bg-surface-muted text-ink rounded-xl text-xs font-bold"><FileDown className="w-4 h-4 text-danger" /> مستند</button>
            {canRefund && (
              <button onClick={() => openModal()} className="flex items-center gap-2 px-4 py-2 bg-danger hover:bg-danger text-white rounded-xl text-sm font-bold transition"><Plus className="w-4 h-4" /> {newReturnLabel}</button>
            )}
            {canApproveReturn && (
              <button
                onClick={() => setShowHistoricalReconciliation((value) => !value)}
                className="flex items-center gap-2 rounded-xl border border-warning bg-warning-soft px-4 py-2 text-xs font-bold text-warning hover:bg-warning-soft"
              >
                {ret.reconciliationButton}
              </button>
            )}
          </>}
        />
      </div>
    </>
  );
};
