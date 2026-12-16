import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { FloorTab } from '../tabs/FloorTab';

export const ManufacturingFloorPage: React.FC = () => (
  <ManufacturingTabShell tab="floor">{(shared) => <FloorTab {...shared} />}</ManufacturingTabShell>
);
