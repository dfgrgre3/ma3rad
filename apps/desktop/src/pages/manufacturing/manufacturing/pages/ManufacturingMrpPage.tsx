import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { MrpTab } from '../tabs/MrpTab';

export const ManufacturingMrpPage: React.FC = () => (
  <ManufacturingTabShell tab="mrp">{(shared) => <MrpTab {...shared} />}</ManufacturingTabShell>
);
