import React from 'react';
import {
  LineChart as RechartsLineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import type { PlatformTimeSeriesPoint, PlatformMetricComparison } from '../../../services/domains/platform/platformTypes';
import { formatMoney, formatNumber } from './PlatformUI';

// Color palette for charts
const CHART_COLORS = {
  primary: '#10b981',
  secondary: '#3b82f6',
  warning: '#f59e0b',
  danger: '#ef4444',
  info: '#06b6d4',
  violet: '#8b5cf6',
  pink: '#ec4899',
  orange: '#f97316',
};

const CHART_COLOR_PALETTE = [
  CHART_COLORS.primary,
  CHART_COLORS.secondary,
  CHART_COLORS.warning,
  CHART_COLORS.danger,
  CHART_COLORS.info,
  CHART_COLORS.violet,
  CHART_COLORS.pink,
  CHART_COLORS.orange,
];

// Tooltip formatters
const moneyFormatter = (value: number) => formatMoney(value);
const numberFormatter = (value: number) => formatNumber(value);
const percentFormatter = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`;

interface BaseChartProps {
  data: PlatformTimeSeriesPoint[];
  height?: number;
  width?: number | string;
  className?: string;
  'aria-label'?: string;
  showGrid?: boolean;
  showLegend?: boolean;
  animationDuration?: number;
}

interface MetricChartProps extends BaseChartProps {
  metricType: 'money' | 'number' | 'percent';
  comparison?: PlatformMetricComparison;
  showComparison?: boolean;
  referenceValue?: number;
}

interface MultiSeriesChartProps extends BaseChartProps {
  series: Array<{
    key: string;
    label: string;
    data: PlatformTimeSeriesPoint[];
    color?: string;
    type?: 'line' | 'area' | 'bar';
  }>;
  yAxisFormatter?: (value: number) => string;
}

interface PieChartProps {
  data: Array<{ name: string; value: number; color?: string }>;
  height?: number;
  width?: number | string;
  className?: string;
  'aria-label'?: string;
  innerRadius?: number;
  outerRadius?: number;
  showLabels?: boolean;
  labelFormatter?: (value: number) => string;
}

interface KpiTrendProps {
  value: number;
  previousValue: number;
  trend: 'up' | 'down' | 'flat';
  changePercent: number;
  metricType: 'money' | 'number' | 'percent';
  sparklineData?: PlatformTimeSeriesPoint[];
}

/**
 * Advanced Line Chart with Recharts
 * Supports single/multi-series, area fill, reference lines, smooth curves
 */
export const AdvancedLineChart: React.FC<MultiSeriesChartProps> = ({
  data,
  series = [],
  height = 280,
  width = '100%',
  className = '',
  'aria-label': ariaLabel = 'مخطط بياني خطي',
  showGrid = true,
  showLegend = true,
  animationDuration = 800,
  yAxisFormatter = numberFormatter,
}) => {
  // Merge main data with series data
  const allSeries = series.length > 0 ? series : [{ key: 'value', label: 'القيمة', data, color: CHART_COLORS.primary }];
  
  // Collect all data points for domain calculation
  const allDataPoints = allSeries.flatMap(s => s.data);
  const periods = [...new Set(allDataPoints.map(d => d.period))].sort();
  
  // Create unified dataset with all series
  const chartData = periods.map(period => {
    const row: Record<string, string | number> = { period };
    let display: string | undefined;
    allSeries.forEach((s, i) => {
      const point = s.data.find(d => d.period === period);
      row[s.key] = point?.value ?? 0;
      if (display === undefined && point?.label) display = point.label;
    });
    row.__display = display ?? period;
    return row;
  });

  if (chartData.length === 0) {
    return (
      <div className={`w-full flex items-center justify-center rounded-lg bg-surface-muted ${className}`} style={{ height, width }} role="img" aria-label={ariaLabel}>
        <p className="text-muted text-sm">لا توجد بيانات للعرض</p>
      </div>
    );
  }

  return (
    <div className={`w-full ${className}`} style={{ height, width }} role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsLineChart data={chartData} margin={{ top: 10, right: showLegend ? 10 : 10, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} vertical={false} horizontal={showGrid} stroke="#e2e8f0" />
          <XAxis
            dataKey="__display"
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={{ stroke: '#e2e8f0' }}
            interval="preserveStartEnd"
            padding={{ left: 10, right: 10 }}
          />
          <YAxis
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
            tickFormatter={yAxisFormatter}
            width={60}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
              padding: '8px 12px',
            }}
            labelStyle={{ color: '#1e293b', fontWeight: 600, fontSize: 12 }}
            itemStyle={{ fontSize: 12 }}
            formatter={(value: number, name: string) => {
              const seriesConfig = allSeries.find(s => s.key === name);
              if (!seriesConfig) return [yAxisFormatter(value), name];
              return [yAxisFormatter(value), seriesConfig.label];
            }}
            labelFormatter={(period) => period}
          />
          {showLegend && (
            <Legend
              wrapperStyle={{ paddingTop: 10 }}
              iconType="line"
              iconSize={12}
              formatter={(value) => {
                const seriesConfig = allSeries.find(s => s.key === value);
                return seriesConfig?.label ?? value;
              }}
            />
          )}
          {allSeries.map((s, i) => {
            const isArea = s.type === 'area';
            return isArea ? (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                stroke={s.color ?? CHART_COLOR_PALETTE[i % CHART_COLOR_PALETTE.length]}
                fill={s.color ?? CHART_COLOR_PALETTE[i % CHART_COLOR_PALETTE.length]}
                fillOpacity={0.15}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 6, strokeWidth: 2 }}
                animationDuration={animationDuration}
                isAnimationActive={true}
              />
            ) : (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                stroke={s.color ?? CHART_COLOR_PALETTE[i % CHART_COLOR_PALETTE.length]}
                fill="none"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 6, strokeWidth: 2 }}
                animationDuration={animationDuration}
                isAnimationActive={true}
              />
            );
          })}
        </RechartsLineChart>
      </ResponsiveContainer>
    </div>
  );
};

/**
 * Advanced Area Chart with gradient fill
 */
export const AdvancedAreaChart: React.FC<MultiSeriesChartProps> = (props) => (
  <AdvancedLineChart {...props} series={props.series.map(s => ({ ...s, type: 'area' }))} />
);

/**
 * Advanced Bar Chart with grouped/stacked support
 */
export const AdvancedBarChart: React.FC<MultiSeriesChartProps & { layout?: 'vertical' | 'horizontal'; stacked?: boolean }> = ({
  data,
  series = [],
  height = 280,
  width = '100%',
  className = '',
  'aria-label': ariaLabel = 'مخطط بياني أعمدة',
  showGrid = true,
  showLegend = true,
  animationDuration = 800,
  yAxisFormatter = numberFormatter,
  layout = 'horizontal',
  stacked = false,
}) => {
  const allSeries = series.length > 0 ? series : [{ key: 'value', label: 'القيمة', data, color: CHART_COLORS.primary }];
  const periods = [...new Set(allSeries.flatMap(s => s.data).map(d => d.period))].sort();

  const chartData = periods.map(period => {
    const row: Record<string, string | number> = { period };
    let display: string | undefined;
    allSeries.forEach(s => {
      const point = s.data.find(d => d.period === period);
      row[s.key] = point?.value ?? 0;
      if (display === undefined && point?.label) display = point.label;
    });
    row.__display = display ?? period;
    return row;
  });

  if (chartData.length === 0) {
    return (
      <div className={`w-full flex items-center justify-center rounded-lg bg-surface-muted ${className}`} style={{ height, width }} role="img" aria-label={ariaLabel}>
        <p className="text-muted text-sm">لا توجد بيانات للعرض</p>
      </div>
    );
  }

  return (
    <div className={`w-full ${className}`} style={{ height, width }} role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={chartData}
          layout={layout}
          margin={{ top: 10, right: showLegend ? 10 : 10, left: 0, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} vertical={false} horizontal={showGrid} stroke="#e2e8f0" />
          {layout === 'horizontal' ? (
            <>
              <XAxis
                dataKey="__display"
                type="category"
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={{ stroke: '#e2e8f0' }}
                padding={{ left: 10, right: 10 }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={yAxisFormatter}
                width={60}
              />
            </>
          ) : (
            <>
              <YAxis
                dataKey="__display"
                type="category"
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={{ stroke: '#e2e8f0' }}
                width={100}
              />
              <XAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={yAxisFormatter}
              />
            </>
          )}
          <Tooltip
            contentStyle={{
              backgroundColor: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
            }}
            formatter={(value: number, name: string) => {
              const seriesConfig = allSeries.find(s => s.key === name);
              return [yAxisFormatter(value), seriesConfig?.label ?? name];
            }}
            labelFormatter={(period) => period}
          />
          {showLegend && (
            <Legend
              wrapperStyle={{ paddingTop: 10 }}
              iconType="square"
              iconSize={12}
              formatter={(value) => {
                const seriesConfig = allSeries.find(s => s.key === value);
                return seriesConfig?.label ?? value;
              }}
            />
          )}
          {allSeries.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              fill={s.color ?? CHART_COLOR_PALETTE[i % CHART_COLOR_PALETTE.length]}
              radius={[4, 4, 0, 0]}
              maxBarSize={40}
              stackId={stacked ? 'a' : undefined}
              animationDuration={animationDuration}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};

/**
 * Advanced Pie/Donut Chart with animations and custom labels
 */
export const AdvancedPieChart: React.FC<PieChartProps> = ({
  data,
  height = 280,
  width = '100%',
  className = '',
  'aria-label': ariaLabel = 'مخطط بياني دائري',
  innerRadius = 60,
  outerRadius = 100,
  showLabels = true,
  labelFormatter = numberFormatter,
}) => {
  if (data.length === 0) {
    return (
      <div className={`w-full flex items-center justify-center rounded-lg bg-surface-muted ${className}`} style={{ height, width }} role="img" aria-label={ariaLabel}>
        <p className="text-muted text-sm">لا توجد بيانات للعرض</p>
      </div>
    );
  }

  const total = data.reduce((sum, d) => sum + d.value, 0);
  const coloredData = data.map((d, i) => ({
    ...d,
    color: d.color ?? CHART_COLOR_PALETTE[i % CHART_COLOR_PALETTE.length],
    percent: total > 0 ? ((d.value / total) * 100).toFixed(1) : '0',
  }));

  const CustomLabel = ({ cx, cy, midAngle, innerRadius: ir, outerRadius: or, percent, index }: any) => {
    if (!showLabels) return null;
    const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
    const x = cx + radius * Math.cos(-midAngle * (Math.PI / 180));
    const y = cy + radius * Math.sin(-midAngle * (Math.PI / 180));
    return (
      <text
        x={x}
        y={y}
        fill="#1e293b"
        fontSize={11}
        fontWeight={600}
        textAnchor={x > cx ? 'start' : 'end'}
        dominantBaseline="central"
        filter="drop-shadow(0 1px 1px rgba(255,255,255,0.8))"
      >
        {`${labelFormatter(Number(percent))} (${percent}%)`}
      </text>
    );
  };

  return (
    <div className={`w-full ${className}`} style={{ height, width }} role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={coloredData}
            cx="50%"
            cy="50%"
            innerRadius={innerRadius}
            outerRadius={outerRadius}
            paddingAngle={2}
            dataKey="value"
            nameKey="name"
            label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(1)}%`}
            labelLine={false}
            isAnimationActive={true}
            animationDuration={800}
          >
            {coloredData.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
            }}
            formatter={(value: number, name: string) => {
              const entry = coloredData.find(d => d.name === name);
              return [labelFormatter(value), `${name} (${entry?.percent ?? '0'}%)`];
            }}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
};

/**
 * Composed Chart (Line + Bar) for dual-axis visualization
 */
export const AdvancedComposedChart: React.FC<{
  data: PlatformTimeSeriesPoint[];
  height?: number;
  width?: number | string;
  className?: string;
  'aria-label'?: string;
  bars: Array<{ key: string; label: string; data: PlatformTimeSeriesPoint[]; color?: string; yAxisId?: string }>;
  lines: Array<{ key: string; label: string; data: PlatformTimeSeriesPoint[]; color?: string; yAxisId?: string }>;
  yAxisFormatter?: (value: number) => string;
  yAxis2Formatter?: (value: number) => string;
}> = ({
  data,
  bars = [],
  lines = [],
  height = 280,
  width = '100%',
  className = '',
  'aria-label': ariaLabel = 'مخطط بياني مركب',
  yAxisFormatter = numberFormatter,
  yAxis2Formatter = numberFormatter,
}) => {
  const allKeys = [...bars.map(b => b.key), ...lines.map(l => l.key)];
  const periods = [...new Set(data.map(d => d.period))].sort();
  
  const chartData = periods.map(period => {
    const row: Record<string, string | number> = { period };
    let display: string | undefined = data.find(d => d.period === period)?.label;
    allKeys.forEach(key => {
      const bar = bars.find(b => b.key === key);
      const line = lines.find(l => l.key === key);
      const source = bar?.data ?? line?.data ?? data;
      const p = source.find(d => d.period === period);
      row[key] = p?.value ?? 0;
      if (display === undefined && p?.label) display = p.label;
    });
    row.__display = display ?? period;
    return row;
  });

  if (chartData.length === 0) {
    return (
      <div className={`w-full flex items-center justify-center rounded-lg bg-surface-muted ${className}`} style={{ height, width }} role="img" aria-label={ariaLabel}>
        <p className="text-muted text-sm">لا توجد بيانات للعرض</p>
      </div>
    );
  }

  return (
    <div className={`w-full ${className}`} style={{ height, width }} role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} vertical={false} horizontal={true} stroke="#e2e8f0" />
          <XAxis
            dataKey="__display"
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={{ stroke: '#e2e8f0' }}
            padding={{ left: 10, right: 10 }}
          />
          <YAxis
            yAxisId="left"
            tick={{ fontSize: 11, fill: '#64748b' }}
            tickLine={false}
            axisLine={false}
            tickFormatter={yAxisFormatter}
            width={70}
            orientation="left"
          />
          {lines.some(l => l.yAxisId === 'right') && (
            <YAxis
              yAxisId="right"
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
              tickFormatter={yAxis2Formatter}
              width={70}
              orientation="right"
            />
          )}
          <Tooltip
            contentStyle={{
              backgroundColor: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
            }}
            formatter={(value: number, name: string) => {
              const bar = bars.find(b => b.key === name);
              const line = lines.find(l => l.key === name);
              const config = bar ?? line;
              const formatter = config?.yAxisId === 'right' ? yAxis2Formatter : yAxisFormatter;
              return [formatter(value), config?.label ?? name];
            }}
            labelFormatter={(period) => period}
          />
          <Legend wrapperStyle={{ paddingTop: 10 }} iconType="square" iconSize={12} />
          {bars.map((b, i) => (
            <Bar
              key={b.key}
              dataKey={b.key}
              fill={b.color ?? CHART_COLOR_PALETTE[i % CHART_COLOR_PALETTE.length]}
              radius={[4, 4, 0, 0]}
              maxBarSize={30}
              yAxisId={b.yAxisId ?? 'left'}
              animationDuration={800}
            />
          ))}
          {lines.map((l, i) => (
            <Line
              key={l.key}
              type="monotone"
              dataKey={l.key}
              stroke={l.color ?? CHART_COLOR_PALETTE[(bars.length + i) % CHART_COLOR_PALETTE.length]}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 6, strokeWidth: 2 }}
              yAxisId={l.yAxisId ?? 'left'}
              animationDuration={800}
              isAnimationActive={true}
            />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
};

/**
 * KPI Trend Card with sparkline
 */
export const KpiTrendCard: React.FC<KpiTrendProps> = ({
  value,
  previousValue,
  trend,
  changePercent,
  metricType,
  sparklineData,
}) => {
  const formatter = metricType === 'money' ? formatMoney : metricType === 'percent' 
    ? (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`
    : formatNumber;
  
  const trendColors = {
    up: 'text-success',
    down: 'text-danger',
    flat: 'text-muted',
  };
  
  const trendIcons = {
    up: '▲',
    down: '▼',
    flat: '●',
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[22px] font-black text-ink">{formatter(value)}</span>
        <span className={`flex items-center gap-1 text-[11px] font-bold ${trendColors[trend]}`}>
          <span>{trendIcons[trend]}</span>
          <span>{`${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(1)}%`}</span>
          <span className="text-muted">vs الفترة السابقة</span>
        </span>
      </div>
      {sparklineData && sparklineData.length > 0 && (
        <div className="h-16 w-full" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={sparklineData.map((d, i) => ({ ...d, index: i }))}
              margin={{ top: 5, right: 5, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient id="kpiSparklineGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={trend === 'up' ? '#10b981' : trend === 'down' ? '#ef4444' : '#64748b'} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={trend === 'up' ? '#10b981' : trend === 'down' ? '#ef4444' : '#64748b'} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area
                type="monotone"
                dataKey="value"
                stroke={trend === 'up' ? '#10b981' : trend === 'down' ? '#ef4444' : '#64748b'}
                strokeWidth={2}
                fill="url(#kpiSparklineGradient)"
                fillOpacity={1}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

/**
 * Metric Comparison Card - shows current vs previous with trend
 */
export const MetricComparisonCard: React.FC<{
  title: string;
  comparison: PlatformMetricComparison;
  metricType: 'money' | 'number' | 'percent';
  icon?: React.ReactNode;
  iconClass?: string;
  sparklineData?: PlatformTimeSeriesPoint[];
}> = ({
  title,
  comparison,
  metricType,
  icon,
  iconClass = 'bg-surface-sunken text-ink-secondary',
  sparklineData,
}) => {
  const formatter = metricType === 'money' ? formatMoney : metricType === 'percent' 
    ? (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`
    : formatNumber;

  return (
    <div className="flex h-full items-start justify-between gap-2 rounded-xl border border-line bg-surface p-4 shadow-sm transition hover:border-line-strong hover:shadow">
      <div className="min-w-0">
        <p className="text-[11.5px] font-semibold text-muted">{title}</p>
        <KpiTrendCard
          value={comparison.current}
          previousValue={comparison.previous}
          trend={comparison.trend}
          changePercent={comparison.changePercent}
          metricType={metricType}
          sparklineData={sparklineData}
        />
      </div>
      {icon && (
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconClass}`}>{icon}</span>
      )}
    </div>
  );
};

/**
 * Chart Container Wrapper with loading and error states
 */
export const ChartContainer: React.FC<{
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
  loading?: boolean;
  error?: string;
}> = ({ children, title, subtitle, action, className = '', loading = false, error }) => {
  if (error) {
    return (
      <div className={`rounded-xl border border-danger-border bg-danger-soft p-4 ${className}`} role="alert">
        <p className="text-sm font-semibold text-danger">{error}</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={`rounded-xl border border-line bg-surface shadow-sm ${className}`}>
        <div className="h-64 flex items-center justify-center">
          <div className="flex flex-col items-center gap-2 text-muted">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <span className="text-sm">جاري تحميل الرسم البياني...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className={`rounded-xl border border-line bg-surface shadow-sm ${className}`}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {title && (
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-ink">{title}</h3>
                {subtitle && <p className="truncate text-[10.5px] text-muted">{subtitle}</p>}
              </div>
            )}
          </div>
          {action}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
};

/**
 * Real-time chart hook for auto-refreshing data
 */
export function useChartAutoRefresh<T>(
  fetchData: () => Promise<T>,
  intervalMs = 60000,
  deps: React.DependencyList = []
) {
  const [data, setData] = React.useState<T | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await fetchData();
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تحميل البيانات');
    } finally {
      setLoading(false);
    }
  }, deps);

  React.useEffect(() => {
    load();
    const id = window.setInterval(() => {
      if (!document.hidden) load();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [load, intervalMs]);

  return { data, loading, error, reload: load };
}