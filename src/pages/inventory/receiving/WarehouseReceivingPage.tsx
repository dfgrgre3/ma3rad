import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Package, ShoppingCart, ArrowLeftRight, RefreshCw, ClipboardList, Plus, ExternalLink } from 'lucide-react';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { useNavigate } from 'react-router-dom';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

interface ReceivingSource {
  id: string;
  type: 'PURCHASE' | 'PRODUCTION' | 'RETURN' | 'TRANSFER' | 'ADJUSTMENT';
  title: string;
  description: string;
  path: string;
  icon: React.ReactNode;
  count: number;
  recentActivity: string;
}

export const WarehouseReceivingPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('inventory.receiving');
  const receivingLabel = 'الاستلام المخزني';
  const navigate = useNavigate();

  const [sources, setSources] = useState<ReceivingSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalSources: 0,
    activeSources: 0,
    todayActivity: 0,
    pendingActions: 0,
  });

  const inventoryService = useMemo(() => new InventoryService(), []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Get recent inventory transactions to show activity
      const transactions = await inventoryService.getTransactionsAsync(100);
      const today = new Date().toISOString().split('T')[0];
      const todayTransactions = transactions.filter(t => t.createdAt?.startsWith(today));

      const receivingSources: ReceivingSource[] = [
        {
          id: 'purchase',
          type: 'PURCHASE',
          title: 'استلام المشتريات',
          description: 'استلام البضائع من الموردين وإذن استلام الشحنات',
          path: '/purchases/receipts',
          icon: <ShoppingCart className="w-6 h-6" />,
          count: transactions.filter(t => t.type === 'PURCHASE').length,
          recentActivity: todayTransactions.filter(t => t.type === 'PURCHASE').length > 0 ? 'نشاط اليوم' : 'لا يوجد نشاط اليوم',
        },
        {
          id: 'production',
          type: 'PRODUCTION',
          title: 'استلام الإنتاج',
          description: 'استلام المنتجات المصنعة من أوامر الإنتاج',
          path: '/manufacturing',
          icon: <Package className="w-6 h-6" />,
          count: transactions.filter(t => t.type === 'OPENING_BALANCE').length, // Production uses opening balance or adjustments
          recentActivity: todayTransactions.filter(t => t.type === 'OPENING_BALANCE').length > 0 ? 'نشاط اليوم' : 'لا يوجد نشاط اليوم',
        },
        {
          id: 'returns',
          type: 'RETURN',
          title: 'استلام المرتجعات',
          description: 'استلام البضائع المرتجعة من العملاء',
          path: '/sales/returns',
          icon: <ArrowLeftRight className="w-6 h-6" />,
          count: transactions.filter(t => t.type === 'SALES_RETURN').length,
          recentActivity: todayTransactions.filter(t => t.type === 'SALES_RETURN').length > 0 ? 'نشاط اليوم' : 'لا يوجد نشاط اليوم',
        },
        {
          id: 'transfers',
          type: 'TRANSFER',
          title: 'استلام التحويلات',
          description: 'استلام البضائع المحولة من مخازن أخرى',
          path: '/inventory/stock-transfers',
          icon: <ArrowLeftRight className="w-6 h-6" />,
          count: transactions.filter(t => t.type === 'TRANSFER_IN').length,
          recentActivity: todayTransactions.filter(t => t.type === 'TRANSFER_IN').length > 0 ? 'نشاط اليوم' : 'لا يوجد نشاط اليوم',
        },
        {
          id: 'adjustments',
          type: 'ADJUSTMENT',
          title: 'الزيادات المعتمدة',
          description: 'استلام الزيادات من الجرد والتسويات المخزنية',
          path: '/inventory/adjustments',
          icon: <ClipboardList className="w-6 h-6" />,
          count: transactions.filter(t => t.type === 'ADJUSTMENT_ADD').length,
          recentActivity: todayTransactions.filter(t => t.type === 'ADJUSTMENT_ADD').length > 0 ? 'نشاط اليوم' : 'لا يوجد نشاط اليوم',
        },
      ];

      setSources(receivingSources);
      setStats({
        totalSources: receivingSources.length,
        activeSources: receivingSources.filter(s => s.count > 0).length,
        todayActivity: todayTransactions.length,
        pendingActions: 0, // Transactions don't have pending status in this interface
      });
    } catch (e: any) {
      toast.error('خطأ', e?.message || 'حدث خطأ في تحميل بيانات الاستلام');
    } finally {
      setLoading(false);
    }
  }, [inventoryService, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const typeTone = (type: string) => {
    switch (type) {
      case 'PURCHASE': return 'bg-primary-soft text-primary';
      case 'PRODUCTION': return 'bg-success-soft text-success';
      case 'RETURN': return 'bg-warning-soft text-warning';
      case 'TRANSFER': return 'bg-info-soft text-info';
      case 'ADJUSTMENT': return 'bg-surface-muted text-muted';
      default: return 'bg-surface-muted text-muted';
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={receivingLabel || 'الاستلام المخزني'}
        description="مركز موحد لجميع عمليات الاستلام الواردة للمخازن من مصادر مختلفة"
        icon={<Package className="w-6 h-6" />}
        actions={<div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={load} leadingIcon={<RefreshCw className="w-4 h-4" />}>تحديث</Button>
          {canManage && (
            <ActivityGate element="new-receiving">
              <Button size="sm" onClick={() => navigate('/inventory/material-issues')} leadingIcon={<Plus className="w-4 h-4" />}>
                إذن صرف جديد
              </Button>
            </ActivityGate>
          )}
        </div>}
      />

      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label="مصادر الاستلام" value={stats.totalSources} />
          <StatCard label="مصادر نشطة" value={stats.activeSources} tone="success" />
          <StatCard label="نشاط اليوم" value={stats.todayActivity} tone="default" />
          <StatCard label="إجراءات معلقة" value={stats.pendingActions} tone="warning" />
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-8 h-8 border-2 border-line border-primary rounded-full animate-spin" /></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sources.map((source) => (
            <Card key={source.id} padding="md" className="hover:shadow-lg transition-shadow cursor-pointer" onClick={() => navigate(source.path)}>
              <div className="flex items-start justify-between mb-3">
                <div className={`p-3 rounded-xl ${typeTone(source.type)}`}>
                  {source.icon}
                </div>
                <ExternalLink className="w-4 h-4 text-muted" />
              </div>
              <h3 className="font-bold text-ink mb-1">{source.title}</h3>
              <p className="text-xs text-muted mb-3">{source.description}</p>
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-ink">{source.count} عملية</span>
                <span className={`px-2 py-1 rounded-full text-[10px] font-bold ${source.recentActivity === 'نشاط اليوم' ? 'bg-success-soft text-success' : 'bg-surface-muted text-muted'}`}>
                  {source.recentActivity}
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card title="معلومات" padding="md">
        <div className="text-sm text-muted space-y-2">
          <p>• <strong>استلام المشتريات:</strong> من صفحة استلام المشتريات في مركز المشتريات</p>
          <p>• <strong>استلام الإنتاج:</strong> يتم تلقائياً عند اكتمال أوامر الإنتاج</p>
          <p>• <strong>استلام المرتجعات:</strong> من صفحة المرتجعات في المبيعات</p>
          <p>• <strong>استلام التحويلات:</strong> من صفحة تحويلات المخزون</p>
          <p>• <strong>الزيادات المعتمدة:</strong> من صفحة التسويات المخزنية</p>
        </div>
      </Card>
    </div>
  );
};

export default WarehouseReceivingPage;
