import React from 'react';
import type { LeavePageContext } from '../useLeavePage';
import { MAIN_TABS } from '../leaveHelpers';

interface Props {
  ctx: LeavePageContext;
}

export const LeaveTabsBar: React.FC<Props> = ({ ctx }) => {
  const { activeTab, setActiveTab } = ctx;
  return (
    <>
      {/* Tabs */}
      <div className="px-6 flex items-center gap-1 border-b border-line flex-shrink-0">
        {MAIN_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
              activeTab === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </>
  );
};
