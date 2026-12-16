import React from 'react';
import { Plus, ScanLine } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import type { ProductsActivityCopy } from '../../../config/productsActivityCopy';

interface InventoryCountHeaderProps {
  pc: ProductsActivityCopy;
  onCreateSession: () => void;
  /** إخفاء زر بدء جلسة عند تعطيل قسم الجلسات مركزيًا. */
  canCreate?: boolean;
}

export const InventoryCountHeader: React.FC<InventoryCountHeaderProps> = ({ pc, onCreateSession, canCreate = true }) => {
  return (
    <div className="bg-surface border-b border-line px-6 pt-4">
      <PageHeader
        icon={<ScanLine className="w-5 h-5" />}
        title={pc.cntTitle}
        description={pc.cntDesc}
        actions={
          canCreate ? <ActivityGate element="new-count"><button
            onClick={onCreateSession}
            className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-sm font-semibold transition shrink-0"
          >
            <Plus className="w-4 h-4" />
            {pc.cntNewBtn}
          </button></ActivityGate> : undefined
        }
      />
    </div>
  );
};
