import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Unlock } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { getCentralDataSourceState } from '../../../../hooks/platform/useCentralDataSource';
import type { PlatformTenant } from '../../../../services/domains/platform/platformTypes';
import { PageVersionsPanel } from '../PageVersionsPanel';
import { ScopeToolbar } from './ScopeToolbar';
import { ScanStatusBanners } from './ScanStatusBanners';
import { PagesListPanel } from './PagesListPanel';
import { ControlTypeTabs } from './ControlTypeTabs';
import { ButtonsControlPanel } from './ButtonsControlPanel';
import { TextsControlPanel } from './TextsControlPanel';
import { InputsControlPanel } from './InputsControlPanel';
import { DropdownsControlPanel } from './DropdownsControlPanel';
import { TablesControlPanel } from './TablesControlPanel';
import { StylesControlPanel } from './StylesControlPanel';
import { ExtraControlsPanel, EXTRA_CONTROL_TYPES, type ExtraControlType } from './ExtraControlsPanel';
import type { ControlType } from './controlTypes';
import type { useScopedPageConfigs } from './hooks/useScopedPageConfigs';
import type { useFullCatalogScan } from './hooks/useFullCatalogScan';

interface Props {
  tenants: PlatformTenant[];
  scoped: ReturnType<typeof useScopedPageConfigs>;
  scan: ReturnType<typeof useFullCatalogScan>;
}

export const FullControlPagesTab: React.FC<Props> = ({ tenants, scoped, scan }) => {
  const [activeControlType, setActiveControlType] = useState<ControlType>('buttons');
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const { activePage, updateActivePage, scopeTenantId } = scoped;

  return (
    <div className="space-y-4">
      <ScopeToolbar
        tenants={tenants}
        scopeTenantId={scopeTenantId}
        scopeDirty={scoped.scopeDirty}
        scanning={scan.scanning}
        scanProgress={scan.scanProgress}
        canUndo={scoped.canUndo}
        canRedo={scoped.canRedo}
        showLivePreview={showLivePreview}
        showVersions={showVersions}
        onScopeChange={scoped.handleScopeChange}
        onResetScope={scoped.handleResetScope}
        onFullScan={scan.handleFullScan}
        onDiscover={scan.handleDiscover}
        onSave={scoped.handleSavePages}
        onUndo={scoped.handleUndo}
        onRedo={scoped.handleRedo}
        onToggleLivePreview={() => setShowLivePreview((v) => !v)}
        onToggleVersions={() => setShowVersions((v) => !v)}
      />

      {showVersions && getCentralDataSourceState().active && (
        <PageVersionsPanel scopeTenantId={scopeTenantId} onRestored={scoped.handleVersionRestored} />
      )}

      <ScanStatusBanners
        scanning={scan.scanning}
        scanProgress={scan.scanProgress}
        lastScan={scan.lastScan}
        showLivePreview={showLivePreview}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <PagesListPanel
          pages={scoped.pages}
          activeRoute={activePage?.route}
          onSelectRoute={scoped.setSelectedRoute}
          onPagesChange={scoped.handlePagesChange}
        />

        {activePage && (
          <div className="space-y-4 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm">
              <div>
                <h3 className="text-sm font-black text-ink">{activePage.title}</h3>
                <p className="font-mono text-[11px] text-muted">{activePage.route}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={activePage.enabled ? 'secondary' : 'danger'}
                  size="sm"
                  leadingIcon={activePage.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  onClick={() => updateActivePage((p) => ({ ...p, enabled: !p.enabled }))}
                >
                  {activePage.enabled ? 'الصفحة ظاهرة' : 'الصفحة مخفية'}
                </Button>
                <Button
                  variant={activePage.readOnly ? 'danger' : 'secondary'}
                  size="sm"
                  leadingIcon={activePage.readOnly ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                  onClick={() => updateActivePage((p) => ({ ...p, readOnly: !p.readOnly }))}
                >
                  {activePage.readOnly ? 'وضع القراءة فقط' : 'تعديل مسموح'}
                </Button>
              </div>
            </div>

            <ControlTypeTabs
              activeControlType={activeControlType}
              setActiveControlType={setActiveControlType}
              activePage={activePage}
            />

            {activeControlType === 'buttons' && <ButtonsControlPanel activePage={activePage} updateActivePage={updateActivePage} />}
            {activeControlType === 'texts' && <TextsControlPanel activePage={activePage} updateActivePage={updateActivePage} />}
            {activeControlType === 'inputs' && <InputsControlPanel activePage={activePage} updateActivePage={updateActivePage} />}
            {activeControlType === 'dropdowns' && <DropdownsControlPanel activePage={activePage} updateActivePage={updateActivePage} />}
            {activeControlType === 'tables' && <TablesControlPanel activePage={activePage} updateActivePage={updateActivePage} />}
            {activeControlType === 'styles' && <StylesControlPanel activePage={activePage} updateActivePage={updateActivePage} />}
            {EXTRA_CONTROL_TYPES.includes(activeControlType as ExtraControlType) && (
              <ExtraControlsPanel
                activeControlType={activeControlType as ExtraControlType}
                activePage={activePage}
                updateActivePage={updateActivePage}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
