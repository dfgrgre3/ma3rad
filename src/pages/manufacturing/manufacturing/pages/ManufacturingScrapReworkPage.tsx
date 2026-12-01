import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { ScrapReworkTab } from '../tabs/ScrapReworkTab';

export const ManufacturingScrapReworkPage: React.FC = () => (
  <ManufacturingTabShell tab="scrap">{(shared) => <ScrapReworkTab {...shared} />}</ManufacturingTabShell>
);
