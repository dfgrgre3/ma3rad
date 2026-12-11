import React from 'react';
import type { FacilityContext } from '../useFacilityManagement';
import { LocationsBodySection } from './LocationsBodySection';
import { AssetsBodySection } from './AssetsBodySection';
import { MachinesBodySection } from './MachinesBodySection';
import { MaintenanceBodySection } from './MaintenanceBodySection';
import { ContractsBodySection } from './ContractsBodySection';
import { SafetyBodySection } from './SafetyBodySection';

interface Props {
  ctx: FacilityContext;
}

export const FacilityActiveBody: React.FC<Props> = ({ ctx }) => {
  const { activeTab, assets, contracts, locations } = ctx;
    if (activeTab === 'locations') return <LocationsBodySection ctx={ctx} />;
    if (activeTab === 'assets') return <AssetsBodySection ctx={ctx} />;
    if (activeTab === 'machines') return <MachinesBodySection ctx={ctx} />;
    if (activeTab === 'maintenance') return <MaintenanceBodySection ctx={ctx} />;
    if (activeTab === 'contracts') return <ContractsBodySection ctx={ctx} />;
    return <SafetyBodySection ctx={ctx} />;
};
