import React from 'react';
import { ManufacturingTabShell } from '../ManufacturingTabShell';
import { OrdersTab } from '../tabs/OrdersTab';

export const ManufacturingOrdersPage: React.FC = () => (
  <ManufacturingTabShell tab="orders">{(shared) => <OrdersTab {...shared} />}</ManufacturingTabShell>
);
