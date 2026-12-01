import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { ShopFloorTab } from '../tabs/ShopFloorTab';

export const ManufacturingShopFloorPage: React.FC = () => (
  <ManufacturingTabShell tab="shopFloor">{(shared) => <ShopFloorTab {...shared} />}</ManufacturingTabShell>
);
