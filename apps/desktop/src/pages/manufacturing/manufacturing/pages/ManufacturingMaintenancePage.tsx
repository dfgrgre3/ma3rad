import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { MaintenanceTab } from '../tabs/MaintenanceTab';

export const ManufacturingMaintenancePage: React.FC = () => (
  <ManufacturingTabShell tab="maintenance">{(shared) => <MaintenanceTab {...shared} />}</ManufacturingTabShell>
);
