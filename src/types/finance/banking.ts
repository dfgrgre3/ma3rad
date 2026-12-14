import type { CashForecastItem } from './core';

export interface CashForecastDaySummary {
  date: string;
  inflows: number;
  outflows: number;
  net: number;
  projectedClosingBalance: number;
  items: CashForecastItem[];
}

export interface Currency {
  code: string;
  name: string;
  symbol: string;
  exchangeRate: number;
  isBase: boolean;
  isActive: boolean;
}

export interface MultiDimensionalReportFilters {
  dateFrom?: string;
  dateTo?: string;
  branchId?: string;
  projectId?: string;
  costCenterId?: string;
}
