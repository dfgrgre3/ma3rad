import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { Sparkles, RefreshCw, TrendingUp, TrendingDown, Tags, CircleDollarSign, CheckCircle2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  MenuEngineeringService,
  type MenuCategory, type MenuEngineeringReport, type MenuSuggestion, type MenuChangeSimulation, type MenuProposal, type PriceTest, type ComplementaryItem,
} from '../../../services/domains/restaurant/MenuEngineeringService';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { createRoutedMenuEngineeringService } from '../../../services/domains/restaurant/restaurantMenuLanOps';

const CATEGORY_LABEL: Record<MenuCategory, string> = {
  STAR: 'نجم', PLOWHORSE: 'حصان عمل', PUZZLE: 'لغز', DOG: 'ضعيف',
  COST_UNKNOWN: 'تكلفة غير معروفة',
};
const CATEGORY_CLASS: Record<MenuCategory, string> = {
  STAR: 'bg-success-soft text-success',
  PLOWHORSE: 'bg-primary/10 text-primary',
  PUZZLE: 'bg-warning-soft text-warning',
  DOG: 'bg-danger-soft text-danger',
  COST_UNKNOWN: 'bg-muted/40 text-muted',
};
const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const RestaurantMenuEngineeringPage: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.menu.manage');
  const service = useMemo(() => createRoutedMenuEngineeringService(), []);
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<MenuEngineeringReport | null>(null);
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const [simItemId, setSimItemId] = useState('');
  const [simPrice, setSimPrice] = useState('');
  const [simCost, setSimCost] = useState('');
  const [simulation, setSimulation] = useState<MenuChangeSimulation | null>(null);
  const [segments, setSegments] = useState<ReturnType<MenuEngineeringService['getItemSegments']> | null>(null);
  const [complements, setComplements] = useState<ComplementaryItem[]>([]);
  const [proposals, setProposals] = useState<MenuProposal[]>([]);
  const [priceTests, setPriceTests] = useState<PriceTest[]>([]);
  const [testForm, setTestForm] = useState({ itemId: '', variant: 'سعر B أعلى 10%', priceA: '', priceB: '' });
  const [allBranches, setAllBranches] = useState<{ id: string; name: string }[]>([]);
  const [testBranches, setTestBranches] = useState<string[]>([]);
  const [controlBranches, setControlBranches] = useState<string[]>([]);
  useEffect(() => { try { setAllBranches(new BranchAccessService().getSelectableBranches()); } catch { setAllBranches([]); } }, []);
  const refreshOps = useCallback(() => {
    try { setProposals(service.getProposals()); } catch { setProposals([]); }
    try { setPriceTests(service.getPriceTests()); } catch { setPriceTests([]); }
  }, [service]);
  useEffect(() => { refreshOps(); }, [refreshOps]);
  const runSim = (mode: 'simulate' | 'segments' | 'complements' | 'hide') => {
    if (!simItemId) return;
    try {
      const svc = new MenuEngineeringService();
      if (mode === 'simulate') setSimulation(svc.simulateMenuChange(simItemId, { newPrice: simPrice ? Number(simPrice) : undefined, newUnitCost: simCost ? Number(simCost) : undefined }));
      if (mode === 'segments') setSegments(svc.getItemSegments(simItemId, period.from || undefined, period.to || undefined));
      if (mode === 'complements') setComplements(svc.getComplementaryItems(simItemId, period.from || undefined, period.to || undefined));
      if (mode === 'hide') { const h = svc.simulateHideItem(simItemId); toast.success(`أثر الإخفاء: خسارة صافية يومية متوقعة ${currency.format(h.netDailyLoss)} (مساهمة مفقودة ${currency.format(h.lostDailyContribution)} − تعويض ${currency.format(h.substitutedDailyContribution)})`); }
    } catch (e) { toast.error('تعذرت العملية', e instanceof Error ? e.message : undefined); }
  };

  const load = useCallback(() => {
    setLoading(true);
    try {
      setReport(service.analyze(period.from || undefined, period.to || undefined));
      setApplied(new Set());
    } catch (e) {
      toast.error('تعذر تحليل ربحية المنيو', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [service, period.from, period.to, toast]);

  useEffect(() => { load(); }, [load]);

  const [exclusionStats, setExclusionStats] = useState<ReturnType<RestaurantMenuService['getExclusionStats']>>([]);
  useEffect(() => {
    try { setExclusionStats(new RestaurantMenuService().getExclusionStats(30)); } catch { setExclusionStats([]); }
  }, []);

  const applyPrice = async (suggestion: MenuSuggestion) => {
    if (suggestion.suggestedPrice == null || !canManage) return;
    try {
      await service.applyPrice(suggestion.menuItemId, suggestion.suggestedPrice);
      setApplied((prev) => new Set(prev).add(suggestion.menuItemId));
      toast.success(`تم تطبيق السعر ${currency.format(suggestion.suggestedPrice)} — موثّق في سجل الرقابة`);
    } catch (e) {
      toast.error('تعذر تطبيق السعر', e instanceof Error ? e.message : undefined);
    }
  };

  const columns: DataTableColumn<NonNullable<MenuEngineeringReport['items'][number]>>[] = [
    { key: 'name', header: 'الصنف', render: (r) => <span className="font-medium">{r.productName}</span> },
    { key: 'qty', header: 'الكمية', render: (r) => r.quantity },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'revenue', header: 'الإيراد', render: (r) => currency.format(r.revenue) },
    { key: 'cost', header: 'التكلفة', render: (r) => r.totalCost == null ? 'غير متاحة' : currency.format(r.totalCost) },
    { key: 'margin', header: 'الهامش', render: (r) => r.margin == null || r.marginPct == null
      ? 'يلزم تعريف وصفة نشطة'
      : <span className={r.margin >= 0 ? 'text-success' : 'text-danger'}>{currency.format(r.margin)} ({currency.format(r.marginPct)}%)</span> },
    { key: 'contrib', header: 'مساهمة الوحدة', render: (r) => r.unitContribution == null ? '—' : <span className={r.unitContribution >= 0 ? 'text-success' : 'text-danger'}>{currency.format(r.unitContribution)}</span> },
    { key: 'pop', header: 'الشعبية', render: (r) => `${currency.format(r.popularityPct)}%` },
    { key: 'pack', header: 'تكلفة تعبئة/وحدة', render: (r) => r.packagingCostPerUnit > 0 ? currency.format(r.packagingCostPerUnit) : '—' },
    { key: 'category', header: 'التصنيف', render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${CATEGORY_CLASS[r.category]}`}>{CATEGORY_LABEL[r.category]}</span> },
  ];

  return (
    <div className="space-y-4">
      <RestaurantTabStrip group="analytics" />
      <PageHeader
        title="محلل ربحية المنيو"
        description="يحلل ربحية الأصناف ذات الوصفات النشطة؛ الأصناف التي لا تتوفر لها تكلفة وصفة تُعلّم بوضوح ولا تُستخدم لتوليد توصيات سعرية."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="الأصناف المحلّلة" value={loading ? '—' : String(report?.items.length ?? 0)} tone="default" />
        <StatCard label="أصحاب أعلى هامش" value={loading ? '—' : report?.items.filter((i) => i.category === 'STAR').length.toString() ?? '0'} tone="success" />
        <StatCard label="أصناف تحتاج إجراء" value={loading ? '—' : report?.items.filter((i) => i.category === 'DOG' || i.category === 'PLOWHORSE').length.toString() ?? '0'} tone="warning" />
        <StatCard label="بلا تكلفة وصفة" value={loading ? '—' : report?.items.filter((i) => i.category === 'COST_UNKNOWN').length.toString() ?? '0'} tone="danger" />
        <StatCard label="توصيات قابلة للتطبيق" value={loading ? '—' : String(report?.suggestions.filter((s) => s.suggestedPrice != null).length ?? 0)} tone="default" />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div><FormField label="من تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} /></FormField></div>
          <div><FormField label="إلى تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} /></FormField></div>
          <Button variant="primary" leadingIcon={<RefreshCw size={14} />} onClick={load}>إعادة التحليل</Button>
        </div>

        {loading ? <LoadingState /> : report && report.items.length > 0 ? (
          <DataTable
            ariaLabel="تحليل ربحية المنيو"
            columns={columns}
            rows={report.items}
            rowKey={(r) => r.menuItemId}
            emptyTitle="لا توجد أصناف"
            emptyDescription="لا توجد مبيعات في الفترة المحددة."
          />
        ) : <LoadingState />}
      </Card>

      {report && report.suggestions.length > 0 && (
        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2 font-bold"><Sparkles size={18} /> الاقتراحات المدروسة</div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {report.suggestions.map((s, index) => (
              <div key={`${s.menuItemId}-${index}`} className="rounded-lg border bg-surface-muted/30 p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-bold">{s.productName}</span>
                  <span className={`rounded px-2 py-0.5 text-xs ${CATEGORY_CLASS[s.category]}`}>{CATEGORY_LABEL[s.category]}</span>
                </div>
                <div className="mb-1 flex items-center gap-1 text-sm font-semibold text-primary">
                  {s.kind === 'RAISE_PRICE' ? <TrendingUp size={14} /> : s.kind === 'LOWER_PRICE' || s.kind === 'PROMOTE' ? <TrendingDown size={14} /> : s.kind === 'BUNDLE' ? <Tags size={14} /> : <CircleDollarSign size={14} />}
                  {s.title}
                </div>
                <p className="text-xs leading-relaxed text-muted">{s.rationale}</p>
                {s.expectedContributionDelta != null && <p className="mt-1 text-[11px]">الأثر المتوقع: كمية {s.expectedQtyChangePct}% • مساهمة {s.expectedContributionDelta! > 0 ? '+' : ''}{currency.format(s.expectedContributionDelta)} • إيراد {s.expectedRevenueChangePct}%</p>}
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-xs">
                    الحالي: {currency.format(s.currentPrice)}
                    {s.suggestedPrice != null && <> → المقترح: <b className="text-primary">{currency.format(s.suggestedPrice)}</b></>}
                  </span>
                  {s.suggestedPrice != null && canManage && (
                    applied.has(s.menuItemId)
                      ? <span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 size={13} /> طُبّق</span>
                      : <span className="flex gap-1">
                          <Button size="sm" variant="secondary" onClick={async () => { try { await service.createProposal({ menuItemId: s.menuItemId, kind: s.kind === 'RAISE_PRICE' || s.kind === 'LOWER_PRICE' ? 'PRICE' : 'PROMOTE', title: s.title, detail: s.rationale, newPrice: s.suggestedPrice ?? undefined }); toast.success('حُفظ كاقتراح بانتظار الاعتماد'); refreshOps(); } catch (e) { toast.error('تعذر إنشاء الاقتراح', e instanceof Error ? e.message : undefined); } }}>اقتراح للاعتماد</Button>
                          <Button size="sm" variant="primary" onClick={() => applyPrice(s)}>تطبيق مباشر</Button>
                        </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="space-y-3 p-4">
        <div className="font-bold">محاكاة قبل التغيير + حساسية الطلب + مقاطع الصنف + الأصناف المكملة</div>
        <div className="flex flex-wrap items-end gap-2">
          <FormField label="الصنف"><select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={simItemId} onChange={(e) => setSimItemId(e.target.value)}><option value="">اختر…</option>{(report?.items ?? []).map((i) => <option key={i.menuItemId} value={i.menuItemId}>{i.productName} ({CATEGORY_LABEL[i.category]})</option>)}</select></FormField>
          <FormField label="سعر جديد"><input type="number" min={0} step="0.01" className="w-28 rounded-lg border bg-surface px-3 py-2 text-sm" value={simPrice} onChange={(e) => setSimPrice(e.target.value)} /></FormField>
          <FormField label="تكلفة وحدة جديدة (وصفة)"><input type="number" min={0} step="0.01" className="w-32 rounded-lg border bg-surface px-3 py-2 text-sm" value={simCost} onChange={(e) => setSimCost(e.target.value)} /></FormField>
          <Button size="sm" variant="primary" disabled={!simItemId} onClick={() => runSim('simulate')}>محاكاة السعر/الوصفة</Button>
          <Button size="sm" variant="secondary" disabled={!simItemId} onClick={() => runSim('segments')}>حسب الفرع/القناة</Button>
          <Button size="sm" variant="secondary" disabled={!simItemId} onClick={() => runSim('complements')}>الأصناف المكملة</Button>
          <Button size="sm" variant="secondary" disabled={!simItemId} onClick={() => runSim('hide')}>أثر الإخفاء/الإيقاف</Button>
          <Button size="sm" variant="secondary" disabled={!canManage || !simItemId} onClick={async () => { try { await service.createProposal({ menuItemId: simItemId, kind: 'PRICE', title: 'تعديل سعر (من المحاكاة)', newPrice: simPrice ? Number(simPrice) : undefined, newUnitCost: simCost ? Number(simCost) : undefined }); toast.success('حُفظ الاقتراح بأثره المتوقع'); refreshOps(); } catch (e) { toast.error('تعذر', e instanceof Error ? e.message : undefined); } }}>حفظ كاقتراح معتمد</Button>
        </div>
        {simulation && <div className="rounded-lg border bg-surface-muted/40 p-3 text-sm">محاكاة «{simulation.productName}»: السعر {currency.format(simulation.currentPrice)} ← <b>{currency.format(simulation.newPrice)}</b> — الكمية اليومية {currency.format(simulation.currentDailyQty)} ← {currency.format(simulation.expectedDailyQty)} — المساهمة اليومية {currency.format(simulation.currentDailyContribution)} ← <b>{currency.format(simulation.expectedDailyContribution)}</b> ({simulation.contributionDeltaPct !== null ? `${simulation.contributionDeltaPct > 0 ? '+' : ''}${currency.format(simulation.contributionDeltaPct)}%` : '—'}) — الهامش المتوقع {simulation.expectedMarginPct}% — المرونة {simulation.elasticity} ({simulation.elasticitySource})</div>}
        {segments && <div className="grid gap-3 text-sm md:grid-cols-3">
          {([['byBranch', 'حسب الفرع'], ['byChannel', 'حسب القناة'], ['byMode', 'حسب نوع الخدمة']] as const).map(([k, label]) => (
            <div key={k}><b>{label}</b><ul className="mt-1 list-disc ps-5">{(segments[k] as any[]).map((r, i) => <li key={i}>{r.key}: {currency.format(r.qty)} وحدة — إيراد {currency.format(r.revenue)}{r.unitContribution != null ? ` — مساهمة وحدة ${currency.format(r.unitContribution)}` : ''}</li>)}</ul></div>))}
        </div>}
        {complements.length > 0 && <div className="text-sm"><b>أصناف تُشترى معه (Lift &gt; 1 يعني مكملًا):</b><span className="text-muted"> {complements.map((c) => `${c.productName} (lift ${currency.format(c.lift)}، معًا ${c.coOrders} طلبًا)`).join(' • ')}</span></div>}
      </Card>

      <Card className="space-y-3 p-4">
        <div className="font-bold">اقتراحات المنيو — اعتماد قبل التطبيق (كل اقتراح بأثره المتوقع)</div>
        {proposals.length === 0 ? <p className="text-sm text-muted">لا اقتراحات بعد. أنشئها من بطاقات الاقتراحات أو المحاكاة أعلاه.</p> : proposals.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-2 rounded border bg-surface-muted/40 px-3 py-2 text-sm">
            <span><b>{p.title}</b> — {p.productName ?? p.menuItemId} [{p.kind}] <span className="text-muted">الحالة: {p.status}</span>
              {p.suggestedPrice != null && <> — {p.currentPrice != null ? currency.format(p.currentPrice) : '—'} ← <b>{currency.format(p.suggestedPrice)}</b></>}
              {p.expectedContributionDelta != null && <> — أثر متوقع على المساهمة: <b>{p.expectedContributionDelta > 0 ? '+' : ''}{currency.format(p.expectedContributionDelta)}</b> (كمية {p.expectedQtyChangePct}%، هامش {p.expectedMarginPct}%)</>}</span>
            {canManage && p.status === 'PENDING' && <><Button size="sm" variant="secondary" onClick={async () => { try { await service.decideProposal(p.id, 'APPROVED'); refreshOps(); } catch (e) { toast.error('تعذر', e instanceof Error ? e.message : undefined); } }}>اعتماد</Button><Button size="sm" variant="secondary" onClick={async () => { try { await service.decideProposal(p.id, 'REJECTED'); refreshOps(); } catch (e) { toast.error('تعذر', e instanceof Error ? e.message : undefined); } }}>رفض</Button></>}
            {canManage && p.status === 'APPROVED' && <Button size="sm" variant="primary" onClick={async () => { try { await service.applyProposal(p.id); toast.success('طُبّق الاقتراح المعتمد'); refreshOps(); load(); } catch (e) { toast.error('تعذر التطبيق', e instanceof Error ? e.message : undefined); } }}>تطبيق</Button>}
          </div>))}
      </Card>

      <Card className="space-y-3 p-4">
        <div className="font-bold">اختبار عروض وأسعار مختلفة (A/B بين مجموعتي فروع)</div>
        {canManage && <div className="flex flex-wrap items-end gap-2">
          <FormField label="الصنف"><select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={testForm.itemId} onChange={(e) => setTestForm({ ...testForm, itemId: e.target.value })}><option value="">اختر…</option>{(report?.items ?? []).map((i) => <option key={i.menuItemId} value={i.menuItemId}>{i.productName}</option>)}</select></FormField>
          <FormField label="اسم المتغير"><input className="rounded-lg border bg-surface px-3 py-2 text-sm" value={testForm.variant} onChange={(e) => setTestForm({ ...testForm, variant: e.target.value })} /></FormField>
          <FormField label="سعر التحكم A"><input type="number" min={0} step="0.01" className="w-24 rounded-lg border bg-surface px-3 py-2 text-sm" value={testForm.priceA} onChange={(e) => setTestForm({ ...testForm, priceA: e.target.value })} /></FormField>
          <FormField label="سعر الاختبار B"><input type="number" min={0} step="0.01" className="w-24 rounded-lg border bg-surface px-3 py-2 text-sm" value={testForm.priceB} onChange={(e) => setTestForm({ ...testForm, priceB: e.target.value })} /></FormField>
          <FormField label="فروع الاختبار (B)"><span className="flex flex-wrap gap-1">{allBranches.map((b) => <label key={b.id} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={testBranches.includes(b.id)} onChange={(e) => setTestBranches(e.target.checked ? [...testBranches, b.id] : testBranches.filter((x) => x !== b.id))} />{b.name}</label>)}</span></FormField>
          <FormField label="فروع التحكم (A)"><span className="flex flex-wrap gap-1">{allBranches.map((b) => <label key={b.id} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={controlBranches.includes(b.id)} onChange={(e) => setControlBranches(e.target.checked ? [...controlBranches, b.id] : controlBranches.filter((x) => x !== b.id))} />{b.name}</label>)}</span></FormField>
          <Button size="sm" variant="primary" disabled={!testForm.itemId || !testForm.priceA || !testForm.priceB || !testBranches.length || !controlBranches.length} onClick={async () => { try { await service.createPriceTest({ menuItemId: testForm.itemId, variantName: testForm.variant, priceA: Number(testForm.priceA), priceB: Number(testForm.priceB), testBranchIds: testBranches, controlBranchIds: controlBranches }); toast.success('أُنشئ اختبار السعر'); refreshOps(); } catch (e) { toast.error('تعذر الإنشاء', e instanceof Error ? e.message : undefined); } }}>إنشاء اختبار</Button>
        </div>}
        {priceTests.length === 0 ? <p className="text-sm text-muted">لا اختبارات أسعار بعد.</p> : priceTests.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center gap-2 rounded border bg-surface-muted/40 px-3 py-2 text-sm">
            <span><b>{t.variantName}</b> — A {currency.format(t.priceA)} مقابل B {currency.format(t.priceB)} [{t.status}]</span>
            {t.result && <span className="text-muted">{String((t.result as any).verdict ?? '')} — إيراد/يوم اختبار {currency.format((t.result as any).test?.revenuePerDay ?? 0)} مقابل تحكم {currency.format((t.result as any).control?.revenuePerDay ?? 0)}</span>}
            {canManage && t.status === 'DRAFT' && <Button size="sm" variant="secondary" onClick={async () => { try { await service.startPriceTest(t.id); refreshOps(); } catch (e) { toast.error('تعذر البدء', e instanceof Error ? e.message : undefined); } }}>بدء (تطبيق سعر B لفروع الاختبار)</Button>}
            {canManage && t.status === 'RUNNING' && <Button size="sm" variant="primary" onClick={async () => { try { await service.completePriceTest(t.id); refreshOps(); } catch (e) { toast.error('تعذر', e instanceof Error ? e.message : undefined); } }}>إكمال وتحليل</Button>}
          </div>))}
      </Card>

      <Card className="p-4">
        <h3 className="mb-1 font-semibold">أكثر المكوّنات استبعاداً (آخر 30 يوماً)</h3>
        <p className="mb-3 text-xs text-[var(--cerami-muted)]">مكوّن يُستبعد كثيراً قد يعني أن الوصفة تحتاج مراجعة، أو أن تقديمه كخيار إضافي أنسب.</p>
        {exclusionStats.length === 0 ? <div className="text-sm text-[var(--cerami-muted)]">لا توجد استبعادات مسجلة.</div> : (
          <table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-[var(--cerami-muted)]"><th className="p-1.5">المكوّن</th><th>عدد المرات</th><th>الوحدات</th><th>عدد الأطباق</th><th>أكثر طبق</th></tr></thead>
            <tbody>
              {exclusionStats.slice(0, 15).map((r) => (
                <tr key={r.name} className="border-t"><td className="p-1.5 font-semibold">بدون {r.name}</td><td>{r.times}</td><td>{r.units}</td><td>{r.dishes}</td><td>{r.topDish}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
};
