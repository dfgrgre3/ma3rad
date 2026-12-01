import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { WorkInstructionsTab } from '../tabs/WorkInstructionsTab';

export const ManufacturingWorkInstructionsPage: React.FC = () => (
  <ManufacturingTabShell tab="instructions">{(shared) => <WorkInstructionsTab {...shared} />}</ManufacturingTabShell>
);
