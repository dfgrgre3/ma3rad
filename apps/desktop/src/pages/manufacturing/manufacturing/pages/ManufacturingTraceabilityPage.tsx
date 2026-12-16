import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { TraceabilityTab } from '../tabs/TraceabilityTab';

export const ManufacturingTraceabilityPage: React.FC = () => (
  <ManufacturingTabShell tab="traceability">{(shared) => <TraceabilityTab {...shared} />}</ManufacturingTabShell>
);
