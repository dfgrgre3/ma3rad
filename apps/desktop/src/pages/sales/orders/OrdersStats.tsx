import React from 'react';
import { Package2, Wallet, Clock, Truck, CheckCircle2, Receipt } from 'lucide-react';
import { OrderStats } from '../../../services/domains/sales/OrderService';
import { Stat } from './ui';
import { fmt } from '../../../types/sales/ordersPage';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';

interface OrdersStatsProps {
  stats: OrderStats | null;
}

export const OrdersStats: React.FC<OrdersStatsProps> = ({ stats }) => {
  const ord = useSalesActivityCopy().orders;
  return (
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
    <Stat label={ord.statTotal} value={String(stats?.total ?? 0)} icon={Package2} tone="text-ink bg-surface-muted border-line" />
    <Stat label={ord.statValue} value={fmt(stats?.totalValue ?? 0)} icon={Wallet} tone="text-primary bg-accent-soft border-accent-border" />
    <Stat label={ord.statPending} value={String(stats?.pending ?? 0)} icon={Clock} tone="text-warning bg-warning-soft border-warning-border" />
    <Stat label={ord.statProcessing} value={String(stats?.processing ?? 0)} icon={Truck} tone="text-primary bg-accent-soft border-accent-border" />
    <Stat label={ord.statCompleted} value={String(stats?.completed ?? 0)} icon={CheckCircle2} tone="text-success bg-success-soft border-success-border" />
    <Stat label={ord.statCompletedValue} value={fmt(stats?.completedValue ?? 0)} icon={Receipt} tone="text-success bg-success-soft border-success-border" />
  </div>
  );
};
