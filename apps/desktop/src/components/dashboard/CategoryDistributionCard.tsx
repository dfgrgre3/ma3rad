import React from 'react';
import { Cell, Pie, PieChart as PieChartRecharts, ResponsiveContainer, Tooltip } from 'recharts';
import { CeramicMath } from '../../utils/products/ceramicMath';
import { CHART_COLORS, type CategoryDistributionItem } from '../../types/dashboard/components';
import { useActivityElements } from '../../hooks/domains/config/useActivityUi';

interface CategoryDistributionCardProps {
  categorySales: CategoryDistributionItem[];
}

export const CategoryDistributionCard: React.FC<CategoryDistributionCardProps> = ({ categorySales }) => {
  const ui = useActivityElements('/dashboard');
  const t = (id: string, fallback: string) => ui[id]?.label ?? fallback;
  const shown = (id: string) => ui[id]?.visible !== false;
  return (
    <div className="bg-surface p-3.5 rounded-xl border border-line shadow-xs">
      <h3 className="text-xs font-bold text-ink dark:text-white mb-0.5">{t('category-title','توزيع المبيعات حسب الفئة')}</h3>
      <p className="text-[11px] text-muted mb-2">{t('category-subtitle','الحصة النسبية لكل تصنيف — كل الفترات')}</p>
      {categorySales.length === 0 ? (
        <p className="py-12 text-center text-[11px] font-semibold text-muted" role="status">{t('category-empty','لا توجد مبيعات مسجلة بعد')}</p>
      ) : (
      <div className="h-44 w-full" dir="ltr">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 176 }}>
          <PieChartRecharts>
            <Pie
              isAnimationActive={false}
              data={categorySales}
              cx="50%"
              cy="50%"
              labelLine={false}
              label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
              outerRadius={55}
              dataKey="value"
            >
              {categorySales.map((_, index) => (
                <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{ backgroundColor: 'var(--cerami-tooltip-surface)', borderColor: 'var(--cerami-tooltip-border)', color: 'var(--cerami-text)', borderRadius: '6px', fontSize: '11px', padding: '4px 8px' }}
              formatter={(val: any) => [CeramicMath.formatCurrency(Number(val)), t('category-unit','المبيعات')]}
            />
          </PieChartRecharts>
        </ResponsiveContainer>
      </div>
      )}
    </div>
  );
};
