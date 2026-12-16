import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { MachinesTab } from '../tabs/MachinesTab';

export const ManufacturingMachinesPage: React.FC = () => (
  <ManufacturingTabShell tab="machines">{(shared) => <MachinesTab {...shared} />}</ManufacturingTabShell>
);
