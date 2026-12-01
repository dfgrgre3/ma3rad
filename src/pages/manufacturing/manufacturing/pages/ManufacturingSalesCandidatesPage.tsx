import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { SalesCandidatesTab } from '../tabs/SalesCandidatesTab';

export const ManufacturingSalesCandidatesPage: React.FC = () => (
  <ManufacturingTabShell tab="sales">{(shared) => <SalesCandidatesTab {...shared} />}</ManufacturingTabShell>
);
