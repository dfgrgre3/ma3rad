import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { QualityTab } from '../tabs/QualityTab';

export const ManufacturingQualityPage: React.FC = () => (
  <ManufacturingTabShell tab="quality">{(shared) => <QualityTab {...shared} />}</ManufacturingTabShell>
);
