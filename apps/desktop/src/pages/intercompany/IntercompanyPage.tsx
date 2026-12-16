import React, { useState } from 'react';
import { IntercompanyLedgerPanel } from '../finance/intercompany/IntercompanyPage';
import { IntercompanySupplyPanel } from '../inventory/intercompany/IntercompanyPage';

type Tab = 'supply' | 'ledger';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'supply', label: 'طلبات التوريد المخزني' },
  { id: 'ledger', label: 'سجل المعاملات المالية' },
];

const UnifiedIntercompanyPage: React.FC<{ defaultTab: Tab }> = ({ defaultTab }) => {
  const [tab, setTab] = useState<Tab>(defaultTab);
  return (
    <div className="space-y-3">
      <div role="tablist" className="erp-page flex gap-2 border-b border-line pb-0">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-xs font-bold border-b-2 ${
              tab === t.id ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'supply' ? <IntercompanySupplyPanel /> : <IntercompanyLedgerPanel embedded />}
    </div>
  );
};

export const InventoryIntercompanyPage: React.FC = () => <UnifiedIntercompanyPage defaultTab="supply" />;
export const FinanceIntercompanyPage: React.FC = () => <UnifiedIntercompanyPage defaultTab="ledger" />;
export default FinanceIntercompanyPage;
