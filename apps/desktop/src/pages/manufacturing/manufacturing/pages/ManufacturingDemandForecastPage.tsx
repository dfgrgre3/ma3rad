import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { DemandForecastTab } from '../tabs/DemandForecastTab';

export const ManufacturingDemandForecastPage: React.FC = () => (
  <ManufacturingTabShell tab="forecast">{(shared) => <DemandForecastTab {...shared} />}</ManufacturingTabShell>
);
