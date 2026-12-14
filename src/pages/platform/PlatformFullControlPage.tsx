import React, { useState } from 'react';
import { Sliders } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { useToast } from '../../components/ui/Toast';
import { usePlatformControl } from '../../contexts/PlatformControlContext';
import { FullControlPageHeaderTabs, type FullControlTab } from './components/fullControl/FullControlPageHeaderTabs';
import { FullControlPagesTab } from './components/fullControl/FullControlPagesTab';
import { FullControlTemplatesTab } from './components/fullControl/FullControlTemplatesTab';
import { FullControlChangelogTab } from './components/fullControl/FullControlChangelogTab';
import { FullControlUpdatesTab } from './components/fullControl/FullControlUpdatesTab';
import { FullControlCommandsTab } from './components/fullControl/FullControlCommandsTab';
import { FullControlCloudOrdersTab } from './components/fullControl/FullControlCloudOrdersTab';
import { useScopedPageConfigs } from './components/fullControl/hooks/useScopedPageConfigs';
import { useFullCatalogScan } from './components/fullControl/hooks/useFullCatalogScan';
import { usePageTemplates } from './components/fullControl/hooks/usePageTemplates';
import { useTenantUpdatePolicies } from './components/fullControl/hooks/useTenantUpdatePolicies';
import { useCommandCenter } from './components/fullControl/hooks/useCommandCenter';
import { useChangelogEntries } from './components/fullControl/hooks/useChangelogEntries';

export const PlatformFullControlPage: React.FC = () => {
  const toast = useToast();
  const { discoverAndPublish, refreshControls } = usePlatformControl();
  const [activeTab, setActiveTab] = useState<FullControlTab>('PAGES');

  const scoped = useScopedPageConfigs(toast);
  const scan = useFullCatalogScan({
    scopeTenantId: scoped.scopeTenantId,
    setPages: scoped.setPages,
    discoverAndPublish,
    toast,
  });
  const policies = useTenantUpdatePolicies(toast);
  const templates = usePageTemplates({
    activePage: scoped.activePage,
    scopeTenantId: scoped.scopeTenantId,
    setPages: scoped.setPages,
    toast,
  });
  const commands = useCommandCenter(activeTab === 'COMMANDS');
  const changelogEntries = useChangelogEntries(activeTab === 'CHANGELOG');

  return (
    <div className="space-y-5">
      <PageHeader
        title="التحكم الشامل في الصفحات والنصوص والتحديثات"
        description="تحكم كامل في كل صفحة، كل زر، وكل كلمة في النظام — بالإضافة إلى إدارة التحديثات لكل عميل على حدة."
        icon={<Sliders className="h-5 w-5" />}
        actions={<FullControlPageHeaderTabs activeTab={activeTab} onChange={setActiveTab} />}
      />

      {activeTab === 'PAGES' && <FullControlPagesTab tenants={policies.tenants} scoped={scoped} scan={scan} />}

      {activeTab === 'TEMPLATES' && (
        <FullControlTemplatesTab
          activePage={scoped.activePage}
          newTemplateName={templates.newTemplateName}
          setNewTemplateName={templates.setNewTemplateName}
          newTemplateDescription={templates.newTemplateDescription}
          setNewTemplateDescription={templates.setNewTemplateDescription}
          templates={templates.templates}
          handleSaveAsTemplate={templates.handleSaveAsTemplate}
          handleApplyTemplate={templates.handleApplyTemplate}
          handleDeleteTemplate={templates.handleDeleteTemplate}
        />
      )}

      {activeTab === 'CHANGELOG' && <FullControlChangelogTab changelogEntries={changelogEntries} />}

      {activeTab === 'UPDATES' && (
        <FullControlUpdatesTab
          tenants={policies.tenants}
          getPolicyForTenant={policies.getPolicyForTenant}
          versionDrafts={policies.versionDrafts}
          setVersionDrafts={policies.setVersionDrafts}
          updateTenantPolicy={policies.updateTenantPolicy}
        />
      )}

      {activeTab === 'COMMANDS' && (
        <FullControlCommandsTab tenants={policies.tenants} {...commands} refreshControls={refreshControls} toast={toast} />
      )}

      {activeTab === 'CLOUD_ORDERS' && (
        <FullControlCloudOrdersTab tenants={policies.tenants} toast={toast} />
      )}
    </div>
  );
};

export default PlatformFullControlPage;
