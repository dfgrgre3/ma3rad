import React from 'react';
import { useAppConfigurationPage } from './useAppConfigurationPage';
import { AppConfigHeader } from './components/AppConfigHeader';
import { AppConfigOverviewTab } from './components/AppConfigOverviewTab';
import { AppConfigPagesTab } from './components/AppConfigPagesTab';
import { AppConfigSectionsTab } from './components/AppConfigSectionsTab';
import { AppConfigFieldsTab } from './components/AppConfigFieldsTab';
import { AppConfigTextsTab } from './components/AppConfigTextsTab';
import { AppConfigPoliciesTab } from './components/AppConfigPoliciesTab';
import { AppConfigHistoryTab } from './components/AppConfigHistoryTab';

export const AppConfigurationPage: React.FC = () => {
  const ctx = useAppConfigurationPage();

  return (
    <div className="h-full overflow-y-auto bg-surface-sunken p-4 lg:p-6" data-config-ignore>
      <div className="w-full space-y-4">
      <AppConfigHeader ctx={ctx} />
      <AppConfigOverviewTab ctx={ctx} />

      <AppConfigPagesTab ctx={ctx} />

      <AppConfigSectionsTab ctx={ctx} />

      <AppConfigFieldsTab ctx={ctx} />

      <AppConfigTextsTab ctx={ctx} />

      <AppConfigPoliciesTab ctx={ctx} />

      <AppConfigHistoryTab ctx={ctx} />
      </div>
    </div>
  );
};

export default AppConfigurationPage;
