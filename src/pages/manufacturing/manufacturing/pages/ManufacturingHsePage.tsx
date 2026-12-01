import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { HseTab } from '../tabs/HseTab';

export const ManufacturingHsePage: React.FC = () => (
  <ManufacturingTabShell tab="hse">{(shared) => <HseTab {...shared} />}</ManufacturingTabShell>
);
