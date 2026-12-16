import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { DowntimeTab } from '../tabs/DowntimeTab';

export const ManufacturingDowntimePage: React.FC = () => (
  <ManufacturingTabShell tab="downtime">{(shared) => <DowntimeTab {...shared} />}</ManufacturingTabShell>
);
