import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Package,
  ShoppingCart,
  ArrowLeftRight,
  RefreshCw,
  ClipboardList,
  Plus,
  ExternalLink,
  Search,
  CheckCircle2,
  ShieldAlert,
  Layers,
  Box,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { useNavigate } from 'react-router-dom';
import { LoadingState } from '../../../components/ui/StateViews';

const numberFmt = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

type ReceivingType = 'PURCHASE' | 'PRODUCTION' | 'RETURN' | 'TRANSFER' | 'ADJUSTMENT';
type TabKey = 'overview' | 'log' | 'checklist';

interface ReceivingSource {
  id: string;
  type: ReceivingType;
  /** Types that count toward this source; production receipts are ADJUSTMENT_ADD rows. */
  txTypes: string[];
  /** When set, only rows whose reference_type starts with this prefix count (used for PRODUCTION). */
  refPrefix?: string;
  /** When true, rows with a production reference_type are excluded. */
  excludeProductionRefs?: boolean;
  title: string;
  description: string;
  path: string;
  icon: React.ReactNode;
  count: number;
  todayCount: number;
}

interface ChecklistItem {
  id: string;
  title: string;
  description: string;
  checked: boolean;
}

const DEFAULT_CHECKLIST: ChecklistItem[] = [
  { id: 'match-po', title: 'مطابقة الكميات مع أمر التوريد / الإنتاج', description: 'التأكد من تطابق العدد الفعلي المستلم مع المستند المرجعي', checked: false },
  { id: 'qc-check', title: 'فحص الجودة والسلامة الظاهرية', description: 'عزل أي أصناف تالفة أو منتهية الصلاحية في منطقة الحجر', checked: false },
  { id: 'lot-serial', title: 'تسجيل أرقام التشغيلات (Lots) والسيريال', description: 'توثيق تواريخ الصلاحية وأرقام الدفعات للأصناف المتتبعة', checked: false },
  { id: 'putaway', title: 'التوجيه والتسكين على الرفوف (Putaway)', description: 'نقل البضائع المقبولة إلى مواقع التخزين المحددة', checked: false },
  { id: 'prep-ready', title: 'تحديث جاهزية المخزون للتجهيز والصرف', description: 'تأكيد توفر الرصيد للالتقاط والتعبئة أو أوامر الإنتاج', checked: false },
];

const isProductionRef = (t: any) => String(t.referenceType || t.reference_type || '').startsWith('PRODUCTION');

const sourceMatches = (source: Pick<ReceivingSource, 'txTypes' | 'refPrefix' | 'excludeProductionRefs'>, t: any) => {
  if (!source.txTypes.includes(t.type)) return false;
  const refType = String(t.referenceType || t.reference_type || '');
  if (source.refPrefix !== undefined) return refType.startsWith(source.refPrefix);
  if (source.excludeProductionRefs && isProductionRef(t)) return false;
  return true;
};

export const WarehouseReceivingPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('inventory.receiving');
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [sources, setSources] = useState<ReceivingSource[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [checklist, setChecklist] = useState<ChecklistItem[]>(DEFAULT_CHECKLIST);

  const inventoryService = useMemo(() => new InventoryService(), []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const db = DatabaseManager.getInstance();
      const today = new Date().toISOString().split('T')[0];
      const [allTx, aggRows] = await Promise.all([
        inventoryService.getTransactionsAsync(200),
        db.queryAsync<any>(`
          SELECT type, reference_type AS referenceType,
                 COUNT(*) AS total,
                 SUM(CASE WHEN substr(created_at, 1, 10) = ? THEN 1 ELSE 0 END) AS todayCount
          FROM inventory_transactions
          WHERE type IN ('PURCHASE','SALES_RETURN','TRANSFER_IN','ADJUSTMENT_ADD','OPENING_BALANCE')
          GROUP BY type, reference_type
        `, [today]),
      ]);
      const receivingTx = allTx.filter((t: any) =>
        ['PURCHASE', 'SALES_RETURN', 'TRANSFER_IN', 'OPENING_BALANCE'].includes(t.type)
        || (t.type === 'ADJUSTMENT_ADD')
      );
      setTransactions(receivingTx);

      const receivingSources: ReceivingSource[] = [
        {
          id: 'purchase',
          type: 'PURCHASE',
          txTypes: ['PURCHASE'],
          title: 'استلام المشتريات',
          description: 'استلام البضائع من الموردين وإذن استلام الشحنات',
          path: '/purchases/receipts',
          icon: <ShoppingCart className="w-6 h-6" />,
          count: 0,
          todayCount: 0,
        },
        {
          id: 'production',
          type: 'PRODUCTION',
          txTypes: ['ADJUSTMENT_ADD'],
          refPrefix: 'PRODUCTION',
          title: 'استلام الإنتاج',
          description: 'استلام المنتجات المصنعة من أوامر الإنتاج ومرتجعات المواد',
          path: '/manufacturing',
          icon: <Package className="w-6 h-6" />,
          count: 0,
          todayCount: 0,
        },
        {
          id: 'returns',
          type: 'RETURN',
          txTypes: ['SALES_RETURN'],
          title: 'استلام المرتجعات',
          description: 'استلام البضائع المرتجعة من العملاء وفحصها',
          path: '/sales/returns',
          icon: <ArrowLeftRight className="w-6 h-6" />,
          count: 0,
          todayCount: 0,
        },
        {
          id: 'transfers',
          type: 'TRANSFER',
          txTypes: ['TRANSFER_IN'],
          title: 'استلام التحويلات',
          description: 'استلام البضائع المحولة من مخازن أو فروع أخرى',
          path: '/inventory/transfers',
          icon: <ArrowLeftRight className="w-6 h-6" />,
          count: 0,
          todayCount: 0,
        },
        {
          id: 'adjustments',
          type: 'ADJUSTMENT',
          txTypes: ['ADJUSTMENT_ADD'],
          excludeProductionRefs: true,
          title: 'الزيادات المعتمدة',
          description: 'استلام الزيادات من الجرد والتسويات المخزنية',
          path: '/inventory/adjustments',
          icon: <ClipboardList className="w-6 h-6" />,
          count: 0,
          todayCount: 0,
        },
      ];

      for (const source of receivingSources) {
        for (const row of aggRows || []) {
          if (sourceMatches(source, { type: row.type, referenceType: row.referenceType })) {
            source.count += Number(row.total || 0);
            source.todayCount += Number(row.todayCount || 0);
          }
        }
      }

      setSources(receivingSources);
    } catch (e: any) {
      toast.error('خطأ', e?.message || 'حدث خطأ في تحميل بيانات الاستلام');
    } finally {
      setLoading(false);
    }
  }, [inventoryService, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const todayCount = transactions.filter((t: any) => t.createdAt?.startsWith(today)).length;
    const totalQty = transactions.reduce((sum: number, t: any) => sum + Math.abs(Number(t.quantity || 0)), 0);
    const activeSources = sources.filter((s) => s.count > 0).length;
    return {
      totalReceiving: transactions.length,
      todayActivity: todayCount,
      totalQty,
      activeSources,
    };
  }, [transactions, sources]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((t: any) => {
      if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
      if (!q) return true;
      const hay = `${t.productName || ''} ${t.sku || ''} ${t.reference || ''} ${t.notes || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [transactions, searchQuery, typeFilter]);

  const typeTone = (type: string, referenceType?: string) => {
    if (type === 'ADJUSTMENT_ADD' && String(referenceType || '').startsWith('PRODUCTION')) return 'bg-success-soft text-success';
    switch (type) {
      case 'PURCHASE': return 'bg-primary-soft text-primary';
      case 'PRODUCTION':
      case 'OPENING_BALANCE': return 'bg-success-soft text-success';
      case 'RETURN':
      case 'SALES_RETURN': return 'bg-warning-soft text-warning';
      case 'TRANSFER':
      case 'TRANSFER_IN': return 'bg-info-soft text-info';
      default: return 'bg-surface-muted text-muted';
    }
  };

  const txTypeLabel = (type: string, referenceType?: string) => {
    if (type === 'ADJUSTMENT_ADD' && String(referenceType || '').startsWith('PRODUCTION')) return 'استلام إنتاج';
    switch (type) {
      case 'PURCHASE': return 'مشتريات';
      case 'OPENING_BALANCE': return 'رصيد افتتاحي';
      case 'SALES_RETURN': return 'مرتجع مبيعات';
      case 'TRANSFER_IN': return 'تحويل وارد';
      case 'ADJUSTMENT_ADD': return 'تسوية بالزيادة';
      default: return type;
    }
  };

  const toggleChecklist = (id: string) => {
    setChecklist((prev) => prev.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item)));
  };

  const completedChecklistCount = checklist.filter((c) => c.checked).length;

  const prepStages = [
    {
      title: '1. الفحص والحجر',
      description: 'فحص التوالف وعزل الأصناف المرفوضة',
      path: '/inventory/damage-quarantine',
      icon: <ShieldAlert className="w-5 h-5 text-warning" />,
    },
    {
      title: '2. التسكين على الرفوف',
      description: 'توجيه البضائع لمواقع التخزين (Putaway)',
      path: '/inventory/bin-putaway',
      icon: <Layers className="w-5 h-5 text-primary" />,
    },
    {
      title: '3. الالتقاط والتجهيز',
      description: 'تجهيز الطلبات وأوامر الصرف (Picking)',
      path: '/inventory/picking',
      icon: <ClipboardList className="w-5 h-5 text-info" />,
    },
    {
      title: '4. التعبئة والتغليف',
      description: 'تغليف الشحنات وإصدار ملصقات التجهيز',
      path: '/inventory/packaging',
      icon: <Box className="w-5 h-5 text-success" />,
    },
  ];

  return (
    <div className="erp-page space-y-5">
      <PageHeader
        title="الاستلام وتجهيز المخزون"
        description="مركز موحد لاستلام البضائع الواردة، متابعة حركات الاستلام، وتوجيهها لمراحل الفحص والتسكين والتجهيز"
        icon={<Package className="w-6 h-6" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={load} leadingIcon={<RefreshCw className="w-4 h-4" />}>
              تحديث
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate('/inventory/bin-putaway')}>
              توجيه للرفوف (Putaway)
            </Button>
            {canManage && (
              <ActivityGate element="new-receiving">
                <Button size="sm" onClick={() => navigate('/purchases/receipts')} leadingIcon={<Plus className="w-4 h-4" />}>
                  استلام مشتريات جديد
                </Button>
              </ActivityGate>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="إجمالي حركات الاستلام" value={numberFmt.format(stats.totalReceiving)} />
        <StatCard label="نشاط اليوم" value={numberFmt.format(stats.todayActivity)} tone="success" />
        <StatCard label="إجمالي الكميات المستلمة" value={numberFmt.format(stats.totalQty)} tone="default" />
        <StatCard label="مصادر نشطة" value={`${stats.activeSources} / ${sources.length || 5}`} tone="warning" />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        <Button
          size="sm"
          variant={activeTab === 'overview' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('overview')}
        >
          مصادر الاستلام ومسار التجهيز
        </Button>
        <Button
          size="sm"
          variant={activeTab === 'log' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('log')}
        >
          سجل حركات الاستلام ({transactions.length})
        </Button>
        <Button
          size="sm"
          variant={activeTab === 'checklist' ? 'primary' : 'ghost'}
          onClick={() => setActiveTab('checklist')}
        >
          قائمة التحقق ({completedChecklistCount}/{checklist.length})
        </Button>
      </div>

      {loading ? (
        <LoadingState />
      ) : activeTab === 'overview' ? (
        <div className="space-y-6">
          <div>
            <h2 className="text-sm font-bold text-ink mb-3">مصادر الاستلام الواردة</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {sources.map((source) => (
                <Card
                  key={source.id}
                  padding="md"
                  className="hover:shadow-lg transition-shadow cursor-pointer"
                  onClick={() => navigate(source.path)}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className={`p-3 rounded-xl ${typeTone(source.type)}`}>{source.icon}</div>
                    <ExternalLink className="w-4 h-4 text-muted" />
                  </div>
                  <h3 className="font-bold text-ink mb-1">{source.title}</h3>
                  <p className="text-xs text-muted mb-3">{source.description}</p>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-ink">{numberFmt.format(source.count)} عملية</span>
                    <span
                      className={`px-2 py-1 rounded-full text-[10px] font-bold ${
                        source.todayCount > 0 ? 'bg-success-soft text-success' : 'bg-surface-muted text-muted'
                      }`}
                    >
                      {source.todayCount > 0 ? `${source.todayCount} اليوم` : 'لا يوجد نشاط اليوم'}
                    </span>
                  </div>
                </Card>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-sm font-bold text-ink mb-3">دورة تجهيز المخزون بعد الاستلام</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {prepStages.map((stage) => (
                <Card
                  key={stage.path}
                  padding="md"
                  className="hover:shadow-md transition-shadow cursor-pointer"
                  onClick={() => navigate(stage.path)}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="p-2 rounded-lg bg-surface-muted">{stage.icon}</div>
                    <ArrowRight className="w-4 h-4 text-muted" />
                  </div>
                  <h3 className="font-bold text-sm text-ink mb-1">{stage.title}</h3>
                  <p className="text-xs text-muted">{stage.description}</p>
                </Card>
              ))}
            </div>
          </div>
        </div>
      ) : activeTab === 'log' ? (
        <Card padding="md" className="space-y-4">
          <div className="flex flex-col md:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-muted absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث باسم الصنف، الكود، المرجع، أو الملاحظات..."
                className="w-full pr-9 pl-3 py-2 text-sm rounded-lg border border-border bg-surface text-ink focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-sm rounded-lg border border-border bg-surface text-ink"
            >
              <option value="ALL">جميع المصادر</option>
              <option value="PURCHASE">مشتريات</option>
              <option value="OPENING_BALANCE">رصيد افتتاحي</option>
              <option value="SALES_RETURN">مرتجع مبيعات</option>
              <option value="TRANSFER_IN">تحويل وارد</option>
              <option value="ADJUSTMENT_ADD">تسوية بالزيادة</option>
            </select>
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted">لا توجد حركات استلام مطابقة للبحث</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead>
                  <tr className="border-b border-border text-muted text-xs">
                    <th className="py-2 px-3">التاريخ</th>
                    <th className="py-2 px-3">المصدر</th>
                    <th className="py-2 px-3">الصنف</th>
                    <th className="py-2 px-3">الكمية</th>
                    <th className="py-2 px-3">المرجع / الملاحظات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredTransactions.slice(0, 50).map((tx: any, idx: number) => (
                    <tr key={tx.id || idx} className="hover:bg-surface-muted/50">
                      <td className="py-2.5 px-3 text-xs text-muted whitespace-nowrap">
                        {tx.createdAt ? new Date(tx.createdAt).toLocaleDateString('ar-EG') : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${typeTone(tx.type, tx.referenceType)}`}>
                          {txTypeLabel(tx.type, tx.referenceType)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-ink">{tx.productName || tx.productId || '—'}</td>
                      <td className="py-2.5 px-3 font-bold text-success">+{numberFmt.format(Math.abs(Number(tx.quantity || 0)))}</td>
                      <td className="py-2.5 px-3 text-xs text-muted">{tx.reference || tx.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card padding="md">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-ink">قائمة التحقق القياسية للاستلام والتجهيز</h3>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setChecklist(DEFAULT_CHECKLIST)}
              leadingIcon={<RotateCcw className="w-4 h-4" />}
            >
              إعادة تعيين
            </Button>
          </div>
          <div className="space-y-3">
            {checklist.map((item) => (
              <label
                key={item.id}
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                  item.checked ? 'border-success/40 bg-success-soft/20' : 'border-border hover:bg-surface-muted/40'
                }`}
              >
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={() => toggleChecklist(item.id)}
                  className="mt-1 h-4 w-4 accent-primary"
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`font-bold text-sm ${item.checked ? 'line-through text-muted' : 'text-ink'}`}>
                      {item.title}
                    </span>
                    {item.checked && <CheckCircle2 className="w-4 h-4 text-success" />}
                  </div>
                  <p className="text-xs text-muted mt-0.5">{item.description}</p>
                </div>
              </label>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};

export default WarehouseReceivingPage;
