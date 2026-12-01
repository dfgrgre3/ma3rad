import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { ReceiptsTab } from '../tabs/ReceiptsTab';

export const ManufacturingReceiptsPage: React.FC = () => (
  <ManufacturingTabShell tab="receipts">{(shared) => <ReceiptsTab {...shared} />}</ManufacturingTabShell>
);
