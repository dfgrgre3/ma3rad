import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { WorkCentersTab } from '../tabs/WorkCentersTab';

export const ManufacturingWorkCentersPage: React.FC = () => (
  <ManufacturingTabShell tab="workCenters">{(shared) => <WorkCentersTab {...shared} />}</ManufacturingTabShell>
);
