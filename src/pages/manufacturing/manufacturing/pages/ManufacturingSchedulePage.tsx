import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { ScheduleTab } from '../tabs/ScheduleTab';

export const ManufacturingSchedulePage: React.FC = () => (
  <ManufacturingTabShell tab="schedule">{(shared) => <ScheduleTab {...shared} />}</ManufacturingTabShell>
);
