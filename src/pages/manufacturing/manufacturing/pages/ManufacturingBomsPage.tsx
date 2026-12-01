import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { BomsTab } from '../tabs/BomsTab';

export const ManufacturingBomsPage: React.FC = () => (
  <ManufacturingTabShell tab="boms">{(shared) => <BomsTab {...shared} />}</ManufacturingTabShell>
);
