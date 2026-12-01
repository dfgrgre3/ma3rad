import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { CostingTab } from '../tabs/CostingTab';

export const ManufacturingCostingPage: React.FC = () => (
  <ManufacturingTabShell tab="costing">{(shared) => <CostingTab {...shared} />}</ManufacturingTabShell>
);
