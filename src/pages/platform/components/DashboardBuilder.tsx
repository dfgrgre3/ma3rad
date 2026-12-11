import React, { useState, useCallback, useMemo } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  DragStartEvent,
  DragOverlay,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  GripVertical,
  X,
  Plus,
  Settings,
  Eye,
  EyeOff,
  Trash2,
  ArrowUpDown,
  Maximize2,
  Minimize2,
  LayoutDashboard,
  BarChart3,
  PieChart,
  Activity,
  Users,
  DollarSign,
  CreditCard,
  ShieldCheck,
  Package,
  RefreshCw,
  Save,
  RotateCcw,
  Grid,
  Layers,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
  Zap,
  Database,
  Globe,
  Bell,
  Calendar,
  Clock,
  TrendingUp,
  TrendingDown,
  Target,
  Award,
  Download,
  Search,
  AreaChart,
} from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { formatMoney, formatNumber } from './PlatformUI';
import type { PlatformTimeSeriesPoint, PlatformMetricComparison } from '../../../services/domains/platform/platformTypes';
import {
  AdvancedLineChart,
  AdvancedBarChart,
  AdvancedPieChart,
  AdvancedComposedChart,
  KpiTrendCard,
  MetricComparisonCard,
  ChartContainer,
} from './RechartsComponents';

// Widget type definitions
export type WidgetType = 
  | 'kpi_card'
  | 'metric_comparison'
  | 'line_chart'
  | 'area_chart'
  | 'bar_chart'
  | 'pie_chart'
  | 'composed_chart'
  | 'revenue_trend'
  | 'customer_growth'
  | 'subscription_metrics'
  | 'license_usage'
  | 'mrr_arr'
  | 'churn_rate'
  | 'top_customers'
  | 'recent_payments'
  | 'alert_panel'
  | 'activity_feed'
  | 'custom';

interface WidgetConfig {
  id: string;
  type: WidgetType;
  title: string;
  subtitle?: string;
  size: 'small' | 'medium' | 'large' | 'full';
  position: { x: number; y: number };
  visible: boolean;
  settings: Record<string, any>;
  dataKey?: string;
  refreshInterval?: number;
}

interface DashboardLayout {
  widgets: WidgetConfig[];
  gridColumns: number;
  rowHeight: number;
  gap: number;
}

// Predefined widget templates
const WIDGET_TEMPLATES: Array<{
  type: WidgetType;
  label: string;
  icon: React.ReactNode;
  description: string;
  defaultSize: WidgetConfig['size'];
  defaultSettings: Record<string, any>;
  category: 'kpi' | 'chart' | 'table' | 'special';
}> = [
  // KPI Widgets
  {
    type: 'kpi_card',
    label: 'بطاقة مؤشر',
    icon: <Activity className="h-4 w-4" />,
    description: 'عرض قيمة مفردة مع اتجاه',
    defaultSize: 'small',
    defaultSettings: { metricType: 'number', showTrend: true, showSparkline: true },
    category: 'kpi',
  },
  {
    type: 'metric_comparison',
    label: 'مقارنة مؤشر',
    icon: <TrendingUp className="h-4 w-4" />,
    description: 'قيمة حالية مقابل فترة سابقة',
    defaultSize: 'medium',
    defaultSettings: { metricType: 'money', showComparison: true },
    category: 'kpi',
  },
  // Chart Widgets
  {
    type: 'line_chart',
    label: 'مخطط خطي',
    icon: <Activity className="h-4 w-4" />,
    description: 'اتجاه البيانات عبر الزمن',
    defaultSize: 'medium',
    defaultSettings: { showArea: true, showPoints: true, smooth: true },
    category: 'chart',
  },
  {
    type: 'area_chart',
    label: 'مخطط مساحي',
    icon: <AreaChart className="h-4 w-4" />,
    description: 'مخطط خطي مع تعبئة مساحة',
    defaultSize: 'medium',
    defaultSettings: { showArea: true, opacity: 0.3 },
    category: 'chart',
  },
  {
    type: 'bar_chart',
    label: 'مخطط أعمدة',
    icon: <BarChart3 className="h-4 w-4" />,
    description: 'مقارنة قيم فئوية',
    defaultSize: 'medium',
    defaultSettings: { stacked: false, horizontal: false },
    category: 'chart',
  },
  {
    type: 'pie_chart',
    label: 'مخطط دائري',
    icon: <PieChart className="h-4 w-4" />,
    description: 'توزيع النسب المئوية',
    defaultSize: 'medium',
    defaultSettings: { donut: true, showLabels: true },
    category: 'chart',
  },
  {
    type: 'composed_chart',
    label: 'مخطط مركب',
    icon: <Layers className="h-4 w-4" />,
    description: 'أعمدة وخطوط معاً (محورين)',
    defaultSize: 'large',
    defaultSettings: { bars: [], lines: [] },
    category: 'chart',
  },
  // Specialized Platform Widgets
  {
    type: 'revenue_trend',
    label: 'اتجاه الإيرادات',
    icon: <DollarSign className="h-4 w-4" />,
    description: 'إيرادات عبر الزمن مع MRR/ARR',
    defaultSize: 'large',
    defaultSettings: { period: '30d', showMRR: true, showARR: true },
    category: 'special',
  },
  {
    type: 'customer_growth',
    label: 'نمو العملاء',
    icon: <Users className="h-4 w-4" />,
    description: 'عملاء جدد، نشطون، ملغون',
    defaultSize: 'medium',
    defaultSettings: { period: '30d', showChurn: true },
    category: 'special',
  },
  {
    type: 'subscription_metrics',
    label: 'مؤشرات الاشتراكات',
    icon: <CreditCard className="h-4 w-4" />,
    description: 'نشطة، منتهية، تجريبية، معدل التجديد',
    defaultSize: 'medium',
    defaultSettings: { period: '30d' },
    category: 'special',
  },
  {
    type: 'license_usage',
    label: 'استخدام التراخيص',
    icon: <ShieldCheck className="h-4 w-4" />,
    description: 'سارية، معلقة، منتهية، الأجهزة',
    defaultSize: 'medium',
    defaultSettings: { showDevices: true },
    category: 'special',
  },
  {
    type: 'mrr_arr',
    label: 'MRR / ARR',
    icon: <TrendingUp className="h-4 w-4" />,
    description: 'الإيراد الشهري/السنوي المتكرر',
    defaultSize: 'small',
    defaultSettings: { showGrowth: true },
    category: 'special',
  },
  {
    type: 'churn_rate',
    label: 'معدل التخلي',
    icon: <TrendingDown className="h-4 w-4" />,
    description: 'نسبة العملاء/الاشتراكات الملغية',
    defaultSize: 'small',
    defaultSettings: { period: '30d' },
    category: 'special',
  },
  {
    type: 'top_customers',
    label: 'أفضل العملاء',
    icon: <Award className="h-4 w-4" />,
    description: 'أعلى العملاء إيرادات',
    defaultSize: 'large',
    defaultSettings: { limit: 10, period: '30d' },
    category: 'special',
  },
  {
    type: 'recent_payments',
    label: 'أحدث المدفوعات',
    icon: <CreditCard className="h-4 w-4" />,
    description: 'جدول آخر التحصيلات',
    defaultSize: 'medium',
    defaultSettings: { limit: 10 },
    category: 'special',
  },
  {
    type: 'alert_panel',
    label: 'لوحة التنبيهات',
    icon: <Bell className="h-4 w-4" />,
    description: 'تنبيهات الأمان والتراخيص',
    defaultSize: 'medium',
    defaultSettings: { severity: 'all', limit: 5 },
    category: 'special',
  },
  {
    type: 'activity_feed',
    label: 'خلاصة النشاط',
    icon: <Activity className="h-4 w-4" />,
    description: 'آخر العمليات على المنصة',
    defaultSize: 'large',
    defaultSettings: { limit: 20 },
    category: 'special',
  },
];

// Sortable Widget Item Component
interface SortableWidgetProps {
  widget: WidgetConfig;
  index: number;
  onUpdate: (widget: WidgetConfig) => void;
  onRemove: (id: string) => void;
  onSettings: (widget: WidgetConfig) => void;
  onToggleVisibility: (id: string) => void;
  isEditing: boolean;
  dragOverlay?: React.ReactNode;
}

const SortableWidget: React.FC<SortableWidgetProps> = ({
  widget,
  index,
  onUpdate,
  onRemove,
  onSettings,
  onToggleVisibility,
  isEditing,
  dragOverlay,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widget.id,
    data: { widget },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const sizeClasses = {
    small: 'col-span-1 lg:col-span-2',
    medium: 'col-span-1 lg:col-span-3 xl:col-span-4',
    large: 'col-span-1 lg:col-span-6 xl:col-span-8',
    full: 'col-span-full',
  };

  const heightClasses = {
    small: 'h-48',
    medium: 'h-64',
    large: 'h-80',
    full: 'h-96',
  };

  const handleSettingsClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSettings(widget);
  };

  const handleRemoveClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onRemove(widget.id);
  };

  const handleVisibilityClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggleVisibility(widget.id);
  };

  // Render widget content based on type
  const renderWidgetContent = () => {
    switch (widget.type) {
      case 'kpi_card':
        return (
          <KpiTrendCard
            value={widget.settings.value ?? 0}
            previousValue={widget.settings.previousValue ?? 0}
            trend={widget.settings.trend ?? 'flat'}
            changePercent={widget.settings.changePercent ?? 0}
            metricType={widget.settings.metricType ?? 'number'}
            sparklineData={widget.settings.sparklineData}
          />
        );
      case 'metric_comparison':
        return (
          <MetricComparisonCard
            title={widget.title}
            comparison={{
              current: widget.settings.current ?? 0,
              previous: widget.settings.previous ?? 0,
              change: widget.settings.change ?? 0,
              changePercent: widget.settings.changePercent ?? 0,
              trend: widget.settings.trend ?? 'flat',
            }}
            metricType={widget.settings.metricType ?? 'number'}
            sparklineData={widget.settings.sparklineData}
          />
        );
      case 'line_chart':
        return (
          <AdvancedLineChart
            data={widget.settings.data ?? []}
            height={widget.settings.height ?? 240}
            series={widget.settings.series?.map((s: any) => ({ ...s, type: 'line' }))}
          />
        );
      case 'area_chart':
        return (
          <AdvancedLineChart
            data={widget.settings.data ?? []}
            height={widget.settings.height ?? 240}
            series={widget.settings.series?.map((s: any) => ({ ...s, type: 'area' }))}
          />
        );
      case 'bar_chart':
        return (
          <AdvancedBarChart
            data={widget.settings.data ?? []}
            height={widget.settings.height ?? 240}
            series={widget.settings.series}
            stacked={widget.settings.stacked ?? false}
            layout={widget.settings.horizontal ? 'vertical' : 'horizontal'}
          />
        );
      case 'pie_chart':
        return (
          <AdvancedPieChart
            data={widget.settings.data ?? []}
            height={widget.settings.height ?? 240}
            innerRadius={widget.settings.donut ? 60 : 0}
            showLabels={widget.settings.showLabels ?? true}
          />
        );
      case 'composed_chart':
        return (
          <AdvancedComposedChart
            data={widget.settings.data ?? []}
            height={widget.settings.height ?? 280}
            bars={widget.settings.bars ?? []}
            lines={widget.settings.lines ?? []}
          />
        );
      case 'revenue_trend':
        return (
          <ChartContainer title={widget.title} subtitle={widget.subtitle}>
            <AdvancedLineChart
              data={widget.settings.revenueData ?? []}
              height={240}
              series={[
                { key: 'revenue', label: 'الإيرادات', data: widget.settings.revenueData ?? [], color: '#10b981' },
                ...(widget.settings.showMRR ? [{ key: 'mrr', label: 'MRR', data: widget.settings.mrrData ?? [], color: '#3b82f6' }] : []),
                ...(widget.settings.showARR ? [{ key: 'arr', label: 'ARR', data: widget.settings.arrData ?? [], color: '#8b5cf6' }] : []),
              ]}
            />
          </ChartContainer>
        );
      case 'customer_growth':
        return (
          <ChartContainer title={widget.title} subtitle={widget.subtitle}>
            <AdvancedBarChart
              data={widget.settings.customerData ?? []}
              height={240}
              series={[
                { key: 'new', label: 'عملاء جدد', data: widget.settings.newCustomersData ?? [], color: '#10b981' },
                { key: 'active', label: 'نشطين', data: widget.settings.activeCustomersData ?? [], color: '#3b82f6' },
                ...(widget.settings.showChurn ? [{ key: 'churned', label: 'ملغين', data: widget.settings.churnedCustomersData ?? [], color: '#ef4444' }] : []),
              ]}
            />
          </ChartContainer>
        );
      case 'subscription_metrics':
        return (
          <ChartContainer title={widget.title} subtitle={widget.subtitle}>
            <AdvancedPieChart
              data={[
                { name: 'نشطة', value: widget.settings.activeSubscriptions ?? 0, color: '#10b981' },
                { name: 'منتهية', value: widget.settings.expiredSubscriptions ?? 0, color: '#ef4444' },
                { name: 'تجريبية', value: widget.settings.trialSubscriptions ?? 0, color: '#f59e0b' },
                { name: 'ملغية', value: widget.settings.cancelledSubscriptions ?? 0, color: '#94a3b8' },
              ]}
              height={240}
              innerRadius={60}
            />
          </ChartContainer>
        );
      case 'license_usage':
        return (
          <ChartContainer title={widget.title} subtitle={widget.subtitle}>
            <AdvancedPieChart
              data={[
                { name: 'سارية', value: widget.settings.activeLicenses ?? 0, color: '#10b981' },
                { name: 'معلقة', value: widget.settings.pendingLicenses ?? 0, color: '#f59e0b' },
                { name: 'منتهية', value: widget.settings.expiredLicenses ?? 0, color: '#94a3b8' },
                { name: 'ملغية', value: widget.settings.cancelledLicenses ?? 0, color: '#ef4444' },
              ]}
              height={240}
              innerRadius={60}
            />
          </ChartContainer>
        );
      case 'mrr_arr':
        return (
          <div className="grid gap-3 sm:grid-cols-2">
            <MetricComparisonCard
              title="MRR"
              comparison={{
                current: widget.settings.mrr ?? 0,
                previous: widget.settings.previousMrr ?? 0,
                change: widget.settings.mrrChange ?? 0,
                changePercent: widget.settings.mrrChangePercent ?? 0,
                trend: widget.settings.mrrTrend ?? 'flat',
              }}
              metricType="money"
            />
            <MetricComparisonCard
              title="ARR"
              comparison={{
                current: widget.settings.arr ?? 0,
                previous: widget.settings.previousArr ?? 0,
                change: widget.settings.arrChange ?? 0,
                changePercent: widget.settings.arrChangePercent ?? 0,
                trend: widget.settings.arrTrend ?? 'flat',
              }}
              metricType="money"
            />
          </div>
        );
      case 'churn_rate':
        return (
          <MetricComparisonCard
            title={widget.title}
            comparison={{
              current: widget.settings.churnRate ?? 0,
              previous: widget.settings.previousChurnRate ?? 0,
              change: widget.settings.churnChange ?? 0,
              changePercent: widget.settings.churnChangePercent ?? 0,
              trend: widget.settings.churnTrend ?? 'flat',
            }}
            metricType="percent"
          />
        );
      case 'top_customers':
        return (
          <ChartContainer title={widget.title} subtitle={widget.subtitle}>
            <AdvancedBarChart
              data={widget.settings.topCustomersData ?? []}
              height={300}
              layout="vertical"
              series={[{ key: 'revenue', label: 'الإيرادات', data: widget.settings.topCustomersData ?? [], color: '#10b981' }]}
            />
          </ChartContainer>
        );
      case 'recent_payments':
        return (
          <ChartContainer title={widget.title} subtitle={widget.subtitle}>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {(widget.settings.paymentsData ?? []).slice(0, widget.settings.limit ?? 10).map((payment: any, i: number) => (
                <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-surface-muted">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{payment.tenantName}</p>
                    <p className="text-xs text-muted">{payment.invoiceNumber} · {payment.method}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-success">{formatMoney(payment.amount)}</p>
                    <p className="text-xs text-muted">{payment.date}</p>
                  </div>
                </div>
              ))}
            </div>
          </ChartContainer>
        );
      case 'alert_panel':
        return (
          <ChartContainer title={widget.title} subtitle={widget.subtitle}>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {(widget.settings.alertsData ?? []).slice(0, widget.settings.limit ?? 5).map((alert: any, i: number) => (
                <div key={i} className="flex items-start gap-2 p-2 rounded-lg bg-surface-muted">
                  <div className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded ${alert.severity === 'danger' ? 'bg-danger-soft text-danger' : alert.severity === 'warning' ? 'bg-warning-soft text-warning' : 'bg-accent-soft text-primary'}`}>
                    <Bell className="h-3 w-3" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{alert.title}</p>
                    <p className="text-xs text-muted">{alert.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </ChartContainer>
        );
      case 'activity_feed':
        return (
          <ChartContainer title={widget.title} subtitle={widget.subtitle}>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {(widget.settings.activityData ?? []).slice(0, widget.settings.limit ?? 20).map((activity: any, i: number) => (
                <div key={i} className="flex items-center gap-2 p-2 rounded-lg bg-surface-muted">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-primary/10 text-primary">
                    <Activity className="h-3 w-3" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink truncate">{activity.action}</p>
                    <p className="text-xs text-muted">{activity.actor} · {activity.time}</p>
                  </div>
                </div>
              ))}
            </div>
          </ChartContainer>
        );
      default:
        return (
          <div className="flex items-center justify-center h-full text-muted">
            <p>ودجت غير معروف: {widget.type}</p>
          </div>
        );
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`grid ${sizeClasses[widget.size]} ${heightClasses[widget.size]} ${isDragging ? 'shadow-xl z-50' : ''}`}
      {...attributes}
    >
      <div className="relative h-full w-full rounded-xl border border-line bg-surface shadow-sm overflow-hidden" {...listeners}>
        {/* Drag handle */}
        <div
          className="absolute top-1 right-1 z-10 flex items-center gap-1 opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-100"
          style={{ touchAction: 'none' }}
          {...listeners}
        >
          <button
            className="flex h-6 w-6 items-center justify-center rounded-lg bg-surface/80 text-ink-secondary hover:bg-primary/10 hover:text-primary backdrop-blur"
            aria-label="سحب لإعادة الترتيب"
          >
            <GripVertical className="h-4 w-4" />
          </button>
        </div>
        
        {/* Widget header */}
        <div className="flex items-center justify-between p-3 border-b border-line">
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate text-sm font-bold text-ink">{widget.title}</span>
            {widget.subtitle && <span className="text-xs text-muted">{widget.subtitle}</span>}
          </div>
          <div className="flex items-center gap-1">
            {isEditing && (
              <>
                <button
                  onClick={handleVisibilityClick}
                  className="flex h-6 w-6 items-center justify-center rounded-lg bg-surface/80 text-ink-secondary hover:bg-primary/10 hover:text-primary"
                  aria-label={widget.visible ? 'إخفاء' : 'إظهار'}
                >
                  {widget.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                </button>
                <button
                  onClick={handleSettingsClick}
                  className="flex h-6 w-6 items-center justify-center rounded-lg bg-surface/80 text-ink-secondary hover:bg-primary/10 hover:text-primary"
                  aria-label="إعدادات"
                >
                  <Settings className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={handleRemoveClick}
                  className="flex h-6 w-6 items-center justify-center rounded-lg bg-surface/80 text-ink-secondary hover:bg-danger/10 hover:text-danger"
                  aria-label="حذف"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
        
        {/* Widget content */}
        <div className="p-3 h-[calc(100%-48px)] overflow-hidden">
          {widget.visible ? renderWidgetContent() : (
            <div className="flex h-full items-center justify-center text-muted">
              <p className="text-sm">مخفي - انقر على أيقونة العين لإظهاره</p>
            </div>
          )}
        </div>
      </div>
      {dragOverlay}
    </div>
  );
};

// Widget Settings Modal
interface WidgetSettingsModalProps {
  open: boolean;
  onClose: () => void;
  widget: WidgetConfig | null;
  onSave: (widget: WidgetConfig) => void;
  availableDataKeys: string[];
}

const WidgetSettingsModal: React.FC<WidgetSettingsModalProps> = ({
  open,
  onClose,
  widget,
  onSave,
  availableDataKeys,
}) => {
  // Hooks must run on every render, so the empty-widget guard moves below them;
  // the parent keys this modal by widget id, so state resets per widget anyway.
  const [settings, setSettings] = useState<Record<string, any>>(widget?.settings ?? {});
  const [title, setTitle] = useState(widget?.title ?? '');
  const [subtitle, setSubtitle] = useState(widget?.subtitle ?? '');
  const [size, setSize] = useState<WidgetConfig['size']>(widget?.size ?? 'medium');

  if (!widget) return null;

  const handleSave = () => {
    onSave({ ...widget, title, subtitle, size, settings });
    onClose();
  };

  const template = WIDGET_TEMPLATES.find(t => t.type === widget.type);

  return (
    <Modal open={open} onClose={onClose} title={`إعدادات ${widget.title}`} size="lg">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-ink mb-1">العنوان</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-primary focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink mb-1">الوصف الفرعي</label>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-primary focus:ring-1 focus:ring-primary"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink mb-1">الحجم</label>
            <select
              value={size}
              onChange={(e) => setSize(e.target.value as WidgetConfig['size'])}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-primary focus:ring-1 focus:ring-primary"
            >
              <option value="small">صغير (1/4 عرض)</option>
              <option value="medium">متوسط (1/2 عرض)</option>
              <option value="large">كبير (3/4 عرض)</option>
              <option value="full">كامل العرض</option>
            </select>
          </div>
        </div>
        
        <div className="border-t border-line pt-4">
          <h4 className="text-sm font-semibold text-ink mb-3">إعدادات خاصة بـ ${template?.label ?? widget.type}</h4>
          <div className="space-y-3">
            {/* Dynamic settings based on widget type */}
            {Object.entries(settings).map(([key, value]) => (
              <div key={key} className="grid gap-2 sm:grid-cols-3">
                <label className="text-sm font-medium text-ink sm:col-span-1">{key}</label>
                <div className="sm:col-span-2">
                  {typeof value === 'boolean' ? (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={value}
                        onChange={(e) => setSettings(prev => ({ ...prev, [key]: e.target.checked }))}
                        className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
                      />
                      <span className="text-sm text-ink">مفعل</span>
                    </label>
                  ) : typeof value === 'number' ? (
                    <input
                      type="number"
                      value={value}
                      onChange={(e) => setSettings(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                      className="w-full max-w-xs rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  ) : (
                    <input
                      type="text"
                      value={String(value)}
                      onChange={(e) => setSettings(prev => ({ ...prev, [key]: e.target.value }))}
                      className="w-full max-w-md rounded-lg border border-line bg-surface px-3 py-2 text-sm focus:border-primary focus:ring-1 focus:ring-primary"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>إلغاء</Button>
        <Button onClick={handleSave}>حفظ الإعدادات</Button>
      </div>
    </Modal>
  );
};

// Add Widget Modal
interface AddWidgetModalProps {
  open: boolean;
  onClose: () => void;
  onAdd: (widget: Omit<WidgetConfig, 'id' | 'position'>) => void;
  existingWidgets: WidgetConfig[];
}

const AddWidgetModal: React.FC<AddWidgetModalProps> = ({ open, onClose, onAdd, existingWidgets }) => {
  const [selectedCategory, setSelectedCategory] = useState<'all' | 'kpi' | 'chart' | 'special'>('all');
  const [search, setSearch] = useState('');

  const filteredTemplates = WIDGET_TEMPLATES.filter(t => {
    const matchesCategory = selectedCategory === 'all' || t.category === selectedCategory;
    const matchesSearch = t.label.toLowerCase().includes(search.toLowerCase()) ||
      t.description.toLowerCase().includes(search.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const handleAdd = (template: typeof WIDGET_TEMPLATES[0]) => {
    const newWidget: Omit<WidgetConfig, 'id' | 'position'> = {
      type: template.type,
      title: template.label,
      size: template.defaultSize,
      visible: true,
      settings: template.defaultSettings,
    };
    onAdd(newWidget);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="إضافة ودجت جديد" size="xl">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
            <input
              type="text"
              placeholder="البحث عن ودجت..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface pl-9 pr-3 py-2 text-sm focus:border-primary focus:ring-1 focus:ring-primary"
            />
          </div>
          <div className="flex gap-1" role="group" aria-label="تصنيف الودجتس">
            {['all', 'kpi', 'chart', 'special'].map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat as any)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${selectedCategory === cat
                  ? 'bg-primary text-white'
                  : 'bg-surface text-ink-secondary hover:bg-line'}`}
              >
                {cat === 'all' && 'الكل'}
                {cat === 'kpi' && 'مؤشرات'}
                {cat === 'chart' && 'مخططات'}
                {cat === 'special' && 'متخصصة'}
              </button>
            ))}
          </div>
        </div>
        
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 max-h-[60vh] overflow-y-auto">
          {filteredTemplates.map(template => (
            <button
              key={template.type}
              onClick={() => handleAdd(template)}
              className="group p-4 rounded-xl border border-line bg-surface hover:border-primary hover:bg-primary/5 transition text-right"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary group-hover:bg-primary group-hover:text-white">
                  {template.icon}
                </div>
                <span className="text-xs text-muted">{template.category}</span>
              </div>
              <h4 className="font-semibold text-ink mb-1 group-hover:text-primary">{template.label}</h4>
              <p className="text-xs text-muted line-clamp-2">{template.description}</p>
              <div className="mt-2 flex items-center justify-between text-[10px] text-muted">
                <span>الحجم: {template.defaultSize}</span>
                <Plus className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition" />
              </div>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
};

// Main Dashboard Builder Component
interface PlatformDashboardBuilderProps {
  layout: DashboardLayout;
  onLayoutChange: (layout: DashboardLayout) => void;
  availableDataKeys: string[];
  isEditMode?: boolean;
  onSaveLayout?: () => void;
  onResetLayout?: () => void;
}

export const PlatformDashboardBuilder: React.FC<PlatformDashboardBuilderProps> = ({
  layout,
  onLayoutChange,
  availableDataKeys,
  isEditMode = true,
  onSaveLayout,
  onResetLayout,
}) => {
  const [editingWidget, setEditingWidget] = useState<WidgetConfig | null>(null);
  const [addWidgetOpen, setAddWidgetOpen] = useState(false);
  const [savedLayouts, setSavedLayouts] = useState<DashboardLayout[]>([]);
  const [showSavedLayouts, setShowSavedLayouts] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over && active.id !== over.id) {
      const newWidgets = [...layout.widgets];
      const oldIndex = newWidgets.findIndex(w => w.id === active.id);
      const newIndex = newWidgets.findIndex(w => w.id === over.id);
      const [removed] = newWidgets.splice(oldIndex, 1);
      newWidgets.splice(newIndex, 0, removed);
      
      // Update positions
      newWidgets.forEach((w, i) => {
        w.position = { x: i % layout.gridColumns, y: Math.floor(i / layout.gridColumns) };
      });
      
      onLayoutChange({ ...layout, widgets: newWidgets });
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    // Optional: track drag start
  };

  const addWidget = useCallback((widget: Omit<WidgetConfig, 'id' | 'position'>) => {
    const newWidget: WidgetConfig = {
      ...widget,
      id: `widget-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      position: { x: layout.widgets.length % layout.gridColumns, y: Math.floor(layout.widgets.length / layout.gridColumns) },
    };
    onLayoutChange({ ...layout, widgets: [...layout.widgets, newWidget] });
  }, [layout, onLayoutChange]);

  const updateWidget = useCallback((widget: WidgetConfig) => {
    onLayoutChange({
      ...layout,
      widgets: layout.widgets.map(w => w.id === widget.id ? widget : w),
    });
  }, [layout, onLayoutChange]);

  const removeWidget = useCallback((id: string) => {
    onLayoutChange({
      ...layout,
      widgets: layout.widgets.filter(w => w.id !== id),
    });
  }, [layout, onLayoutChange]);

  const toggleVisibility = useCallback((id: string) => {
    onLayoutChange({
      ...layout,
      widgets: layout.widgets.map(w => w.id === id ? { ...w, visible: !w.visible } : w),
    });
  }, [layout, onLayoutChange]);

  const openSettings = useCallback((widget: WidgetConfig) => {
    setEditingWidget(widget);
  }, []);

  const saveCurrentLayout = useCallback(() => {
    const savedLayout: DashboardLayout = {
      ...layout,
      widgets: layout.widgets.map(w => ({ ...w })),
    };
    setSavedLayouts(prev => [...prev, savedLayout]);
    onSaveLayout?.();
  }, [layout, onSaveLayout]);

  const loadSavedLayout = useCallback((savedLayout: DashboardLayout) => {
    onLayoutChange(savedLayout);
    setShowSavedLayouts(false);
  }, [onLayoutChange]);

  const deleteSavedLayout = useCallback((index: number) => {
    setSavedLayouts(prev => prev.filter((_, i) => i !== index));
  }, []);

  // Grid styles
  const gridStyle = {
    gridTemplateColumns: `repeat(${layout.gridColumns}, 1fr)`,
    gap: `${layout.gap}px`,
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-line bg-surface">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="h-5 w-5 text-primary" />
          <h3 className="text-lg font-bold text-ink">مُنشئ لوحة التحكم</h3>
          {isEditMode && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">وضع التحرير</span>}
        </div>
        <div className="flex items-center gap-2">
          {onSaveLayout && (
            <Button variant="secondary" onClick={saveCurrentLayout} leadingIcon={<Save className="h-4 w-4" />}>
              حفظ التخطيط
            </Button>
          )}
          {onResetLayout && (
            <Button variant="ghost" onClick={onResetLayout} leadingIcon={<RotateCcw className="h-4 w-4" />}>
              إعادة تعيين
            </Button>
          )}
          <Button onClick={() => setAddWidgetOpen(true)} leadingIcon={<Plus className="h-4 w-4" />}>
            إضافة ودجت
          </Button>
          {savedLayouts.length > 0 && (
            <Button variant="ghost" onClick={() => setShowSavedLayouts(!showSavedLayouts)} leadingIcon={<Database className="h-4 w-4" />}>
              التخطيطات المحفوظة
            </Button>
          )}
        </div>
      </div>

      {/* Saved Layouts Dropdown */}
      {showSavedLayouts && savedLayouts.length > 0 && (
        <div className="absolute z-50 mt-1 w-72 rounded-xl border border-line bg-surface shadow-lg p-2">
          <p className="px-2 py-1 text-xs font-semibold text-muted">التخطيطات المحفوظة</p>
          {savedLayouts.map((saved, i) => (
            <div key={i} className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-line">
              <span className="text-sm text-ink">تخطيط ${i + 1}</span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => loadSavedLayout(saved)}
                  className="p-1 rounded text-muted hover:text-primary"
                  title="تحميل"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => deleteSavedLayout(i)}
                  className="p-1 rounded text-muted hover:text-danger"
                  title="حذف"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Dashboard Grid */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        onDragStart={handleDragStart}
      >
        <SortableContext items={layout.widgets.map(w => w.id)} strategy={verticalListSortingStrategy}>
          <div className="grid" style={gridStyle}>
            {layout.widgets.map((widget, index) => (
              <SortableWidget
                key={widget.id}
                widget={widget}
                index={index}
                onUpdate={updateWidget}
                onRemove={removeWidget}
                onSettings={openSettings}
                onToggleVisibility={toggleVisibility}
                isEditing={isEditMode}
              />
            ))}
            {layout.widgets.length === 0 && (
              <div className="col-span-full flex flex-col items-center justify-center py-16 rounded-xl border-2 border-dashed border-line">
                <LayoutDashboard className="h-12 w-12 text-muted mb-4" />
                <p className="text-lg font-semibold text-ink mb-2">لوحة التحكم فارغة</p>
                <p className="text-muted mb-4">انقر على "إضافة ودجت" لبدء بناء لوحتك المخصصة</p>
                <Button onClick={() => setAddWidgetOpen(true)} leadingIcon={<Plus className="h-4 w-4" />}>
                  إضافة أول ودجت
                </Button>
              </div>
            )}
          </div>
        </SortableContext>
        <DragOverlay>
          {((({ active }: { active: { id: string } | null }) => {
            if (!active) return null;
            const widget = layout.widgets.find(w => w.id === active.id);
            if (!widget) return null;
            return (
              <div className="rotate-2 shadow-xl opacity-90" style={{ width: 300 }}>
                <SortableWidget
                  widget={widget}
                  index={0}
                  onUpdate={() => {}}
                  onRemove={() => {}}
                  onSettings={() => {}}
                  onToggleVisibility={() => {}}
                  isEditing={false}
                />
              </div>
            );
          })) as any}
        </DragOverlay>
      </DndContext>

      {/* Add Widget Modal */}
      <AddWidgetModal
        open={addWidgetOpen}
        onClose={() => setAddWidgetOpen(false)}
        onAdd={addWidget}
        existingWidgets={layout.widgets}
      />

      {/* Widget Settings Modal */}
      <WidgetSettingsModal
        key={editingWidget?.id}
        open={!!editingWidget}
        onClose={() => setEditingWidget(null)}
        widget={editingWidget}
        onSave={updateWidget}
        availableDataKeys={availableDataKeys}
      />
    </div>
  );
};

// Export types and utilities
export type { DashboardLayout, WidgetConfig };
export { WIDGET_TEMPLATES };