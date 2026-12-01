import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { LinesMonitorTab } from '../tabs/LinesMonitorTab';

export const ManufacturingLinesMonitorPage: React.FC = () => (
  <ManufacturingTabShell tab="lines">{(shared) => <LinesMonitorTab {...shared} />}</ManufacturingTabShell>
);
