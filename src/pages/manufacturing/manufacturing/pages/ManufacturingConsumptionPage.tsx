import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { ConsumptionTab } from '../tabs/ConsumptionTab';

export const ManufacturingConsumptionPage: React.FC = () => (
  <ManufacturingTabShell tab="consumption">{(shared) => <ConsumptionTab {...shared} />}</ManufacturingTabShell>
);
