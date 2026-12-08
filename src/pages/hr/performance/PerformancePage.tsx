import React, { useCallback, useEffect, useState } from 'react';
import {
  Target, ListChecks, Award, ClipboardList, TrendingUp, Gift,
  Plus, X, ChevronDown, BarChart2, AlertCircle, CheckCircle,
  Clock, Zap, Star, Users
} from 'lucide-react';
import { resolveActivitySubTabs } from '../../../config/activityElementSpec';
import { PageHeader } from '../../../components/ui/PageHeader';
import {
  PerformanceService,
  PerformanceCycle, PerformanceKpi, PerformanceGoal,
  PerformanceEvaluation, PerformancePip, PerformanceReward
} from '../../../services/domains/hr/PerformanceService';
import { useTabPermissions } from '../../../hooks/domains/auth/useTabPermissions';
import { useToast } from '../../../components/ui/Toast';
import { PerformanceTemplatesPanel, FactoryPerformanceDashboardPanel } from './PerformanceFactoryPanels';
import { createRoutedPerformanceService } from '../../../services/domains/hr/hrLanOps';

type Tab = 'cycles' | 'kpis' | 'goals' | 'evaluations' | 'pips' | 'rewards' | 'templates' | 'factory_dashboard';

const TAB_PERMISSIONS: Record<Tab, readonly string[]> = {
  cycles:            ['hr.performance.manage'],
  kpis:              ['hr.performance.manage'],
  goals:             ['hr.performance.manage'],
  evaluations:       ['hr.performance.manage'],
  pips:              ['hr.performance.manage'],
  rewards:           ['hr.performance.manage'],
  templates:         ['hr.performance.manage'],
  factory_dashboard: ['hr.performance.manage'],
};

/* ─── helpers ─── */
const cycleStatusBadge = (s: string) => {
  const map: Record<string, string> = {
    DRAFT:  'bg-surface-muted text-ink-secondary',
    ACTIVE: 'bg-success-soft text-success border border-success-border',
    CLOSED: 'bg-surface-muted text-ink-secondary border border-line',
  };
  const label: Record<string, string> = { DRAFT: 'مسودة', ACTIVE: 'نشطة', CLOSED: 'مغلقة' };
  return { cls: map[s] ?? 'bg-surface-muted text-ink-secondary', label: label[s] ?? s };
};
const evalRatingBadge = (r: string | null | undefined) => {
  const map: Record<string, string> = {
    EXCELLENT: 'bg-success-soft text-success border border-success-border',
    GOOD:      'bg-primary-soft text-primary border border-primary/20',
    AVERAGE:   'bg-warning-soft text-warning border border-warning/30',
    POOR:      'bg-danger-soft text-danger border border-danger-border',
  };
  const label: Record<string, string> = { EXCELLENT: 'ممتاز', GOOD: 'جيد', AVERAGE: 'متوسط', POOR: 'ضعيف' };
  return { cls: map[r ?? ''] ?? 'bg-surface-muted text-ink-secondary', label: label[r ?? ''] ?? (r ?? '—') };
};
const pipStatusBadge = (s: string) => {
  const map: Record<string, string> = {
    ACTIVE:    'bg-warning-soft text-warning border border-warning/30',
    COMPLETED: 'bg-success-soft text-success border border-success-border',
    FAILED:    'bg-danger-soft text-danger border border-danger-border',
  };
  const label: Record<string, string> = { ACTIVE: 'جارية', COMPLETED: 'مكتملة', FAILED: 'فاشلة' };
  return { cls: map[s] ?? 'bg-surface-muted text-ink-secondary', label: label[s] ?? s };
};
const daysUntil = (dateStr: string): number => {
  const diff = new Date(dateStr).getTime() - Date.now();
  return Math.ceil(diff / 86_400_000);
};
const scoreBar = (score: number | null | undefined) => {
  const pct = Math.min(100, Math.max(0, score ?? 0));
  const color = pct >= 80 ? 'bg-success' : pct >= 60 ? 'bg-primary' : pct >= 40 ? 'bg-warning' : 'bg-danger';
  return { pct, color };
};

/* ─── Modal wrapper ─── */
const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
    <div className="bg-surface rounded-2xl shadow-2xl border border-line w-full max-w-lg max-h-[90vh] flex flex-col">
      <div className="flex items-center justify-between px-5 py-4 border-b border-line">
        <h2 className="text-sm font-black text-ink">{title}</h2>
        <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-muted text-ink-secondary"><X className="h-4 w-4" /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-5 space-y-3">{children}</div>
    </div>
  </div>
);

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="space-y-1">
    <label className="text-xs font-bold text-ink-secondary">{label}</label>
    {children}
  </div>
);
const inp = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-primary';
const btn = (cls = '') => `w-full rounded-lg px-4 py-2.5 text-xs font-bold ${cls}`;

/* ══════════════════════════════════════════════════════════════════ */
const routedPerformanceService = createRoutedPerformanceService();

export const PerformancePage: React.FC = () => {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('cycles');
  const canTab = useTabPermissions<Tab>(TAB_PERMISSIONS);
  const anyTabAllowed = (['cycles', 'kpis', 'goals', 'evaluations', 'pips', 'rewards'] as Tab[]).some(canTab);

  /* ── data ── */
  const [cycles,      setCycles]      = useState<PerformanceCycle[]>([]);
  const [kpis,        setKpis]        = useState<PerformanceKpi[]>([]);
  const [goals,       setGoals]       = useState<PerformanceGoal[]>([]);
  const [evaluations, setEvaluations] = useState<PerformanceEvaluation[]>([]);
  const [pips,        setPips]        = useState<PerformancePip[]>([]);
  const [rewards,     setRewards]     = useState<PerformanceReward[]>([]);
  const [error,       setError]       = useState<string | null>(null);
  const [loading,     setLoading]     = useState(false);

  /* ── forms ── */
  const [cycleForm,      setCycleForm]      = useState({ name: '', periodType: 'MONTHLY' as any, startDate: new Date().toISOString().slice(0, 10), endDate: new Date().toISOString().slice(0, 10), status: 'DRAFT' as any });
  const [kpiForm,        setKpiForm]        = useState({ name: '', jobTitle: '', defaultWeight: '1', unit: '', description: '' });
  const [goalForm,       setGoalForm]       = useState({ employeeId: '', cycleId: '', title: '', weight: '1', targetValue: '' });
  const [evaluationForm, setEvaluationForm] = useState({ employeeId: '', cycleId: '', evaluatorType: 'MANAGER' as any, notes: '' });
  const [pipForm,        setPipForm]        = useState({ employeeId: '', startDate: new Date().toISOString().slice(0, 10), endDate: new Date().toISOString().slice(0, 10), reason: '', goals: '' });
  const [rewardForm,     setRewardForm]     = useState({ employeeId: '', evaluationId: '', rewardType: 'BONUS' as any, amount: '0', notes: '' });
  const [autoCycleId,    setAutoCycleId]    = useState('');
  const [syncForm,       setSyncForm]       = useState({ evaluationId: '', employeeId: '', from: new Date().toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) });

  /* ── modal state ── */
  const [showCycleModal,      setShowCycleModal]      = useState(false);
  const [showKpiModal,        setShowKpiModal]        = useState(false);
  const [showGoalModal,       setShowGoalModal]       = useState(false);
  const [showEvalModal,       setShowEvalModal]       = useState(false);
  const [showPipModal,        setShowPipModal]        = useState(false);
  const [showRewardModal,     setShowRewardModal]     = useState(false);
  const [showAutoModal,       setShowAutoModal]       = useState(false);
  const [showSyncModal,       setShowSyncModal]       = useState(false);

  /* ── load ── */
  const load = useCallback(() => {
    setLoading(true); setError(null);
    try {
      setCycles(PerformanceService.getCycles());
      setKpis(PerformanceService.getKpis());
      setGoals(PerformanceService.getGoals());
      setEvaluations(PerformanceService.getEvaluations());
      setPips(PerformanceService.getPips());
      setRewards(PerformanceService.getRewards());
    } catch (e: any) { setError(e?.message || 'تعذر تحميل بيانات تقييم الأداء.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { if (anyTabAllowed) load(); }, [load, anyTabAllowed]);

  /* ── actions ── */
  const createCycle = async () => {
    try { await routedPerformanceService.createCycle(cycleForm); setCycleForm({ name: '', periodType: 'MONTHLY', startDate: new Date().toISOString().slice(0, 10), endDate: new Date().toISOString().slice(0, 10), status: 'DRAFT' }); load(); setShowCycleModal(false); toast.success('تم إنشاء الدورة.'); }
    catch (e: any) { setError(e?.message); }
  };
  const createKpi = async () => {
    try { await routedPerformanceService.createKpi({ name: kpiForm.name, jobTitle: kpiForm.jobTitle || null, defaultWeight: Number(kpiForm.defaultWeight) || 1, unit: kpiForm.unit || null, description: kpiForm.description }); setKpiForm({ name: '', jobTitle: '', defaultWeight: '1', unit: '', description: '' }); load(); setShowKpiModal(false); toast.success('تم إضافة المؤشر.'); }
    catch (e: any) { setError(e?.message); }
  };
  const createGoal = async () => {
    try { await routedPerformanceService.createGoal({ employeeId: goalForm.employeeId, cycleId: goalForm.cycleId || null, title: goalForm.title, weight: Number(goalForm.weight) || 1, targetValue: goalForm.targetValue ? Number(goalForm.targetValue) : null }); setGoalForm({ employeeId: '', cycleId: '', title: '', weight: '1', targetValue: '' }); load(); setShowGoalModal(false); toast.success('تم إضافة الهدف.'); }
    catch (e: any) { setError(e?.message); }
  };
  const createEvaluation = async () => {
    try { await routedPerformanceService.createEvaluation({ employeeId: evaluationForm.employeeId, cycleId: evaluationForm.cycleId, evaluatorType: evaluationForm.evaluatorType, notes: evaluationForm.notes }); setEvaluationForm({ employeeId: '', cycleId: '', evaluatorType: 'MANAGER', notes: '' }); load(); setShowEvalModal(false); toast.success('تم إنشاء التقييم.'); }
    catch (e: any) { setError(e?.message); }
  };
  const createPip = async () => {
    try { await routedPerformanceService.createPip({ employeeId: pipForm.employeeId, startDate: pipForm.startDate, endDate: pipForm.endDate, reason: pipForm.reason, goals: pipForm.goals }); setPipForm({ employeeId: '', startDate: new Date().toISOString().slice(0, 10), endDate: new Date().toISOString().slice(0, 10), reason: '', goals: '' }); load(); setShowPipModal(false); toast.success('تم إنشاء خطة التحسين.'); }
    catch (e: any) { setError(e?.message); }
  };
  const createReward = async () => {
    try { await routedPerformanceService.createReward({ employeeId: rewardForm.employeeId, evaluationId: rewardForm.evaluationId || null, rewardType: rewardForm.rewardType, amount: Number(rewardForm.amount) || 0, notes: rewardForm.notes }); setRewardForm({ employeeId: '', evaluationId: '', rewardType: 'BONUS', amount: '0', notes: '' }); load(); setShowRewardModal(false); toast.success('تم تسجيل المكافأة.'); }
    catch (e: any) { setError(e?.message); }
  };
  const autoCreate = async (type: 'MANAGER' | 'SELF') => {
    if (!autoCycleId.trim()) return;
    try { const count = await routedPerformanceService.autoCreateEvaluations(autoCycleId.trim(), type); setError(null); toast.success(`تم إنشاء ${count} تقييم (${type}).`); load(); setShowAutoModal(false); }
    catch (e: any) { setError(e?.message || 'تعذر إنشاء التقييمات.'); }
  };
  const syncAttendance = async () => {
    if (!syncForm.evaluationId.trim() || !syncForm.employeeId.trim()) return;
    try { const score = await routedPerformanceService.syncAttendanceKpi(syncForm.evaluationId.trim(), syncForm.employeeId.trim(), syncForm.from, syncForm.to); setError(null); toast.warning(`تمت مزامنة KPI الحضور. الدرجة: ${score}`); load(); setShowSyncModal(false); }
    catch (e: any) { setError(e?.message || 'تعذر المزامنة.'); }
  };
  const syncAllAttendance = async () => {
    if (!autoCycleId.trim()) return;
    try { const count = await routedPerformanceService.autoScoreAllAttendance(autoCycleId.trim(), syncForm.from, syncForm.to); setError(null); toast.warning(`تمت مزامنة ${count} تقييم.`); load(); setShowSyncModal(false); }
    catch (e: any) { setError(e?.message || 'تعذر المزامنة.'); }
  };

  /* ── tabs ── */
  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: 'cycles',      label: 'دورات التقييم',   icon: <ClipboardList className="h-4 w-4" /> },
    { id: 'kpis',        label: 'مؤشرات KPI',       icon: <Target className="h-4 w-4" /> },
    { id: 'goals',       label: 'الأهداف',           icon: <ListChecks className="h-4 w-4" /> },
    { id: 'evaluations', label: 'التقييمات',         icon: <TrendingUp className="h-4 w-4" /> },
    { id: 'pips',              label: 'خطط التحسين',       icon: <Award className="h-4 w-4" /> },
    { id: 'rewards',           label: 'المكافآت',          icon: <Gift className="h-4 w-4" /> },
    { id: 'templates',         label: 'نماذج التقييم',     icon: <ListChecks className="h-4 w-4" /> },
    { id: 'factory_dashboard', label: 'تقييم إنتاج المصنع', icon: <BarChart2 className="h-4 w-4" /> },
  ];
  const visibleTabs = resolveActivitySubTabs(tabs.filter((t) => canTab(t.id)), '/hr/performance');
  const activeTab: Tab = canTab(tab) ? tab : (visibleTabs[0]?.id ?? tab);

  /* ── KPI cards ── */
  const activeCycles   = cycles.filter(c => c.status === 'OPEN').length;
  const pipCount       = pips.filter(p => p.status === 'ACTIVE').length;
  const avgScore       = evaluations.length ? Math.round(evaluations.reduce((s, e) => s + (e.score ?? 0), 0) / evaluations.length) : 0;
  const totalRewards   = rewards.reduce((s, r) => s + (r.amount ?? 0), 0);

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* header */}
      <div className="bg-surface border-b border-line px-6 pt-4">
        <PageHeader
          icon={<Target className="h-5 w-5" />}
          title="تقييم أداء الموظفين"
          description="دورات، مؤشرات، أهداف، تقييمات، خطط تحسين، مكافآت"
        />
        {/* tab bar */}
        <div className="flex gap-1 mt-3 overflow-x-auto pb-px">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 rounded-t-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${
                activeTab === t.id
                  ? 'border-primary text-primary bg-primary/5'
                  : 'border-transparent text-ink-secondary hover:text-ink hover:bg-surface-muted'
              }`}
            >
              {t.icon} {t.label}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${activeTab === t.id ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
                {t.id === 'cycles' ? cycles.length : t.id === 'kpis' ? kpis.length : t.id === 'goals' ? goals.length : t.id === 'evaluations' ? evaluations.length : t.id === 'pips' ? pips.length : rewards.length}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-5">
        {error && <div className="px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold flex items-center gap-2"><AlertCircle className="h-4 w-4" />{error}</div>}

        {/* KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'دورات نشطة',       value: activeCycles,                     icon: <ClipboardList className="h-5 w-5" />, color: 'text-primary',   bg: 'bg-primary/10' },
            { label: 'تحت خطة تحسين',    value: pipCount,                         icon: <AlertCircle className="h-5 w-5" />,   color: 'text-warning',   bg: 'bg-warning/10' },
            { label: 'متوسط درجة الأداء', value: `${avgScore}%`,                  icon: <BarChart2 className="h-5 w-5" />,     color: 'text-success',   bg: 'bg-success/10' },
            { label: 'إجمالي المكافآت',   value: `${totalRewards.toLocaleString()} ج.م`, icon: <Gift className="h-5 w-5" />, color: 'text-info',      bg: 'bg-info/10' },
          ].map((k) => (
            <div key={k.label} className="bg-surface border border-line rounded-xl p-4 flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl ${k.bg} flex items-center justify-center ${k.color} flex-shrink-0`}>{k.icon}</div>
              <div>
                <div className={`text-xl font-black ${k.color}`}>{k.value}</div>
                <div className="text-xs text-ink-secondary">{k.label}</div>
              </div>
            </div>
          ))}
        </div>

        {loading ? (
          <div className="py-20 flex flex-col items-center gap-3 text-ink-secondary">
            <Target className="w-8 h-8 animate-spin text-primary" />
            <span className="text-sm">جاري التحميل…</span>
          </div>
        ) : (
          <>
            {/* ── CYCLES ── */}
            {activeTab === 'cycles' && canTab('cycles') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">دورات التقييم</h3>
                  <div className="flex gap-2">
                    <button onClick={() => setShowSyncModal(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold hover:bg-surface-muted"><Zap className="h-3.5 w-3.5 text-warning" />مزامنة الحضور</button>
                    <button onClick={() => setShowAutoModal(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold hover:bg-surface-muted"><Users className="h-3.5 w-3.5 text-primary" />تقييمات تلقائية</button>
                    <button onClick={() => setShowCycleModal(true)} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary/90"><Plus className="h-3.5 w-3.5" />دورة جديدة</button>
                  </div>
                </div>
                {cycles.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">لا توجد دورات تقييم بعد</div>
                  : <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {cycles.map((c) => {
                        const st = cycleStatusBadge(c.status);
                        return (
                          <div key={c.id} className="bg-surface border border-line rounded-xl p-4 space-y-3 hover:border-primary/40 transition-colors">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-sm font-black text-ink">{c.name}</div>
                                <div className="text-xs text-ink-secondary mt-0.5">{c.periodType}</div>
                              </div>
                              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                            </div>
                            <div className="text-xs text-ink-secondary border-t border-line pt-2 flex justify-between">
                              <span>{c.startDate}</span><span>←</span><span>{c.endDate}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                }
              </div>
            )}

            {/* ── KPIS ── */}
            {activeTab === 'kpis' && canTab('kpis') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">مؤشرات الأداء KPI</h3>
                  <button onClick={() => setShowKpiModal(true)} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />مؤشر جديد</button>
                </div>
                {kpis.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">لا توجد مؤشرات بعد</div>
                  : <div className="bg-surface border border-line rounded-xl overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-surface-muted border-b border-line">
                          <tr>
                            {['اسم المؤشر', 'المسمى الوظيفي', 'الوزن', 'الوحدة', 'الوصف'].map(h => (
                              <th key={h} className="px-4 py-3 text-right font-bold text-ink-secondary">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {kpis.map((k) => (
                            <tr key={k.id} className="hover:bg-surface-muted/50 transition-colors">
                              <td className="px-4 py-3 font-bold text-ink">{k.name}</td>
                              <td className="px-4 py-3 text-ink-secondary">{k.jobTitle || '—'}</td>
                              <td className="px-4 py-3"><span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 font-bold">{k.defaultWeight}</span></td>
                              <td className="px-4 py-3 text-ink-secondary">{k.unit || '—'}</td>
                              <td className="px-4 py-3 text-ink-secondary truncate max-w-[200px]">{k.description || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                }
              </div>
            )}

            {/* ── GOALS ── */}
            {activeTab === 'goals' && canTab('goals') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">أهداف الموظفين</h3>
                  <button onClick={() => setShowGoalModal(true)} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />هدف جديد</button>
                </div>
                {goals.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">لا توجد أهداف بعد</div>
                  : <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {goals.map((g) => {
                        const prog = g.targetValue && g.actualValue ? Math.round((g.actualValue / g.targetValue) * 100) : 0;
                        const { color } = scoreBar(prog);
                        return (
                          <div key={g.id} className="bg-surface border border-line rounded-xl p-4 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="font-bold text-sm text-ink truncate">{g.title}</div>
                              <span className="text-xs text-ink-secondary bg-surface-muted rounded-full px-2 py-0.5 whitespace-nowrap">{g.status}</span>
                            </div>
                            <div className="text-xs text-ink-secondary">الموظف: {g.employeeId} · وزن: {g.weight}</div>
                            <div className="space-y-1">
                              <div className="flex justify-between text-[10px] text-ink-secondary">
                                <span>التقدم</span><span>{prog}%</span>
                              </div>
                              <div className="h-1.5 w-full bg-surface-muted rounded-full overflow-hidden">
                                <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${prog}%` }} />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                }
              </div>
            )}

            {/* ── EVALUATIONS ── */}
            {activeTab === 'evaluations' && canTab('evaluations') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">التقييمات</h3>
                  <button onClick={() => setShowEvalModal(true)} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />تقييم جديد</button>
                </div>
                {evaluations.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">لا توجد تقييمات بعد</div>
                  : <div className="bg-surface border border-line rounded-xl overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-surface-muted border-b border-line">
                          <tr>
                            {['الموظف', 'نوع المقيّم', 'الدرجة', 'التقدير', 'الحالة'].map(h => (
                              <th key={h} className="px-4 py-3 text-right font-bold text-ink-secondary">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {evaluations.map((ev) => {
                            const rt = evalRatingBadge(ev.rating);
                            const { pct, color } = scoreBar(ev.score);
                            const evalTypeLabel: Record<string, string> = { SELF: 'ذاتي', MANAGER: 'مدير', DEPARTMENT: 'قسم', HR: 'HR', PEER: 'زميل' };
                            return (
                              <tr key={ev.id} className="hover:bg-surface-muted/50 transition-colors">
                                <td className="px-4 py-3 font-bold text-ink">{ev.employeeId}</td>
                                <td className="px-4 py-3 text-ink-secondary">{evalTypeLabel[ev.evaluatorType] ?? ev.evaluatorType}</td>
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-2">
                                    <div className="h-1.5 w-20 bg-surface-muted rounded-full overflow-hidden">
                                      <div className={`h-full ${color} rounded-full`} style={{ width: `${pct}%` }} />
                                    </div>
                                    <span className="font-bold">{ev.score ?? '—'}</span>
                                  </div>
                                </td>
                                <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${rt.cls}`}>{rt.label}</span></td>
                                <td className="px-4 py-3 text-ink-secondary">{ev.status}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                }
              </div>
            )}

            {/* ── PIPS ── */}
            {activeTab === 'pips' && canTab('pips') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">خطط تحسين الأداء (PIP)</h3>
                  <button onClick={() => setShowPipModal(true)} className="flex items-center gap-1.5 rounded-lg bg-warning px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />خطة جديدة</button>
                </div>
                {pips.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">لا توجد خطط تحسين بعد</div>
                  : <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {pips.map((p) => {
                        const st = pipStatusBadge(p.status);
                        const days = daysUntil(p.endDate);
                        return (
                          <div key={p.id} className="bg-surface border border-line rounded-xl p-4 space-y-3 hover:border-warning/40 transition-colors">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-sm font-black text-ink">الموظف: {p.employeeId}</div>
                                <div className="text-xs text-ink-secondary mt-0.5 line-clamp-1">{p.reason}</div>
                              </div>
                              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs border-t border-line pt-2">
                              <span className="text-ink-secondary">{p.startDate} ← {p.endDate}</span>
                              {p.status === 'ACTIVE' && (
                                <span className={`font-bold ${days <= 7 ? 'text-danger' : days <= 30 ? 'text-warning' : 'text-ink-secondary'}`}>
                                  {days > 0 ? `${days} يوم متبقي` : 'انتهت المدة'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                }
              </div>
            )}

            {/* ── REWARDS ── */}
            {activeTab === 'rewards' && canTab('rewards') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">المكافآت والترقيات</h3>
                  <button onClick={() => setShowRewardModal(true)} className="flex items-center gap-1.5 rounded-lg bg-success px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />مكافأة جديدة</button>
                </div>
                {/* summary card */}
                <div className="bg-success-soft border border-success-border rounded-xl p-4 flex items-center gap-3">
                  <Star className="h-6 w-6 text-success" />
                  <div>
                    <div className="text-lg font-black text-success">{totalRewards.toLocaleString()} ج.م</div>
                    <div className="text-xs text-ink-secondary">إجمالي المكافآت · {rewards.length} سجل</div>
                  </div>
                </div>
                {rewards.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-12 text-center text-sm text-ink-secondary">لا توجد مكافآت بعد</div>
                  : <div className="bg-surface border border-line rounded-xl overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-surface-muted border-b border-line">
                          <tr>
                            {['الموظف', 'نوع المكافأة', 'المبلغ', 'الحالة', 'ملاحظات'].map(h => (
                              <th key={h} className="px-4 py-3 text-right font-bold text-ink-secondary">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {rewards.map((r) => {
                            const typeLabel: Record<string, string> = { BONUS: 'مكافأة مالية', PROMOTION: 'ترقية', RECOGNITION: 'تقدير' };
                            const typeColor: Record<string, string> = { BONUS: 'bg-success-soft text-success border-success-border', PROMOTION: 'bg-primary/10 text-primary border-primary/20', RECOGNITION: 'bg-warning-soft text-warning border-warning/30' };
                            return (
                              <tr key={r.id} className="hover:bg-surface-muted/50 transition-colors">
                                <td className="px-4 py-3 font-bold text-ink">{r.employeeId}</td>
                                <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold border ${typeColor[r.rewardType] ?? 'bg-surface-muted text-ink-secondary border-line'}`}>{typeLabel[r.rewardType] ?? r.rewardType}</span></td>
                                <td className="px-4 py-3 font-bold text-success">{r.amount?.toLocaleString()} ج.م</td>
                                <td className="px-4 py-3 text-ink-secondary">{r.status}</td>
                                <td className="px-4 py-3 text-ink-secondary truncate max-w-[200px]">{r.notes || '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                }
              </div>
            )}
          </>
        )}
      </div>

      {/* ══ MODALS ══ */}
      {showCycleModal && (
        <Modal title="دورة تقييم جديدة" onClose={() => setShowCycleModal(false)}>
          <Field label="اسم الدورة"><input value={cycleForm.name} onChange={e => setCycleForm(p => ({ ...p, name: e.target.value }))} placeholder="مثال: تقييم الربع الأول 2025" className={inp} /></Field>
          <Field label="نوع الفترة">
            <select value={cycleForm.periodType} onChange={e => setCycleForm(p => ({ ...p, periodType: e.target.value }))} className={inp}>
              {['MONTHLY', 'QUARTERLY', 'ANNUAL', 'CUSTOM'].map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="تاريخ البداية"><input type="date" value={cycleForm.startDate} onChange={e => setCycleForm(p => ({ ...p, startDate: e.target.value }))} className={inp} /></Field>
            <Field label="تاريخ النهاية"><input type="date" value={cycleForm.endDate} onChange={e => setCycleForm(p => ({ ...p, endDate: e.target.value }))} className={inp} /></Field>
          </div>
          <Field label="الحالة">
            <select value={cycleForm.status} onChange={e => setCycleForm(p => ({ ...p, status: e.target.value }))} className={inp}>
              {['DRAFT', 'ACTIVE', 'CLOSED'].map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
          <button onClick={createCycle} className={btn('bg-primary text-white hover:bg-primary/90')}>إنشاء الدورة</button>
        </Modal>
      )}

      {showKpiModal && (
        <Modal title="مؤشر أداء جديد" onClose={() => setShowKpiModal(false)}>
          <Field label="اسم المؤشر"><input value={kpiForm.name} onChange={e => setKpiForm(p => ({ ...p, name: e.target.value }))} placeholder="مثال: نسبة الحضور" className={inp} /></Field>
          <Field label="المسمى الوظيفي (اختياري)"><input value={kpiForm.jobTitle} onChange={e => setKpiForm(p => ({ ...p, jobTitle: e.target.value }))} placeholder="مشغل إنتاج" className={inp} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="الوزن"><input value={kpiForm.defaultWeight} onChange={e => setKpiForm(p => ({ ...p, defaultWeight: e.target.value }))} placeholder="1" className={inp} /></Field>
            <Field label="الوحدة"><input value={kpiForm.unit} onChange={e => setKpiForm(p => ({ ...p, unit: e.target.value }))} placeholder="%" className={inp} /></Field>
          </div>
          <Field label="الوصف"><textarea value={kpiForm.description} onChange={e => setKpiForm(p => ({ ...p, description: e.target.value }))} rows={2} className={inp} /></Field>
          <button onClick={createKpi} className={btn('bg-primary text-white hover:bg-primary/90')}>إضافة المؤشر</button>
        </Modal>
      )}

      {showGoalModal && (
        <Modal title="هدف جديد" onClose={() => setShowGoalModal(false)}>
          <Field label="معرف الموظف"><input value={goalForm.employeeId} onChange={e => setGoalForm(p => ({ ...p, employeeId: e.target.value }))} className={inp} /></Field>
          <Field label="معرف الدورة (اختياري)">
            <select value={goalForm.cycleId} onChange={e => setGoalForm(p => ({ ...p, cycleId: e.target.value }))} className={inp}>
              <option value="">— بدون دورة —</option>
              {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="عنوان الهدف"><input value={goalForm.title} onChange={e => setGoalForm(p => ({ ...p, title: e.target.value }))} className={inp} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="الوزن"><input value={goalForm.weight} onChange={e => setGoalForm(p => ({ ...p, weight: e.target.value }))} className={inp} /></Field>
            <Field label="القيمة المستهدفة"><input value={goalForm.targetValue} onChange={e => setGoalForm(p => ({ ...p, targetValue: e.target.value }))} className={inp} /></Field>
          </div>
          <button onClick={createGoal} className={btn('bg-primary text-white hover:bg-primary/90')}>إضافة الهدف</button>
        </Modal>
      )}

      {showEvalModal && (
        <Modal title="تقييم جديد" onClose={() => setShowEvalModal(false)}>
          <Field label="معرف الموظف"><input value={evaluationForm.employeeId} onChange={e => setEvaluationForm(p => ({ ...p, employeeId: e.target.value }))} className={inp} /></Field>
          <Field label="الدورة">
            <select value={evaluationForm.cycleId} onChange={e => setEvaluationForm(p => ({ ...p, cycleId: e.target.value }))} className={inp}>
              <option value="">اختر دورة</option>
              {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="نوع المقيّم">
            <select value={evaluationForm.evaluatorType} onChange={e => setEvaluationForm(p => ({ ...p, evaluatorType: e.target.value }))} className={inp}>
              {['SELF', 'MANAGER', 'DEPARTMENT', 'HR', 'PEER'].map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
          <Field label="ملاحظات"><textarea value={evaluationForm.notes} onChange={e => setEvaluationForm(p => ({ ...p, notes: e.target.value }))} rows={3} className={inp} /></Field>
          <button onClick={createEvaluation} className={btn('bg-primary text-white hover:bg-primary/90')}>إنشاء التقييم</button>
        </Modal>
      )}

      {showPipModal && (
        <Modal title="خطة تحسين أداء جديدة" onClose={() => setShowPipModal(false)}>
          <Field label="معرف الموظف"><input value={pipForm.employeeId} onChange={e => setPipForm(p => ({ ...p, employeeId: e.target.value }))} className={inp} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="تاريخ البداية"><input type="date" value={pipForm.startDate} onChange={e => setPipForm(p => ({ ...p, startDate: e.target.value }))} className={inp} /></Field>
            <Field label="تاريخ النهاية"><input type="date" value={pipForm.endDate} onChange={e => setPipForm(p => ({ ...p, endDate: e.target.value }))} className={inp} /></Field>
          </div>
          <Field label="سبب خطة التحسين"><input value={pipForm.reason} onChange={e => setPipForm(p => ({ ...p, reason: e.target.value }))} className={inp} /></Field>
          <Field label="الأهداف المطلوبة"><textarea value={pipForm.goals} onChange={e => setPipForm(p => ({ ...p, goals: e.target.value }))} rows={3} className={inp} /></Field>
          <button onClick={createPip} className={btn('bg-warning text-white hover:bg-warning/90')}>إنشاء الخطة</button>
        </Modal>
      )}

      {showRewardModal && (
        <Modal title="مكافأة جديدة" onClose={() => setShowRewardModal(false)}>
          <Field label="معرف الموظف"><input value={rewardForm.employeeId} onChange={e => setRewardForm(p => ({ ...p, employeeId: e.target.value }))} className={inp} /></Field>
          <Field label="التقييم المرتبط (اختياري)">
            <select value={rewardForm.evaluationId} onChange={e => setRewardForm(p => ({ ...p, evaluationId: e.target.value }))} className={inp}>
              <option value="">— بدون تقييم —</option>
              {evaluations.map(e => <option key={e.id} value={e.id}>{e.employeeId} · {e.evaluatorType}</option>)}
            </select>
          </Field>
          <Field label="نوع المكافأة">
            <select value={rewardForm.rewardType} onChange={e => setRewardForm(p => ({ ...p, rewardType: e.target.value }))} className={inp}>
              {['BONUS', 'PROMOTION', 'RECOGNITION'].map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
          <Field label="المبلغ (ج.م)"><input value={rewardForm.amount} onChange={e => setRewardForm(p => ({ ...p, amount: e.target.value }))} type="number" className={inp} /></Field>
          <Field label="ملاحظات"><textarea value={rewardForm.notes} onChange={e => setRewardForm(p => ({ ...p, notes: e.target.value }))} rows={2} className={inp} /></Field>
          <button onClick={createReward} className={btn('bg-success text-white hover:bg-success/90')}>تسجيل المكافأة</button>
        </Modal>
      )}

      {showAutoModal && (
        <Modal title="إنشاء تقييمات تلقائية" onClose={() => setShowAutoModal(false)}>
          <Field label="الدورة">
            <select value={autoCycleId} onChange={e => setAutoCycleId(e.target.value)} className={inp}>
              <option value="">اختر دورة</option>
              {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button onClick={() => autoCreate('MANAGER')} className={btn('bg-primary text-white hover:bg-primary/90')}>إنشاء (مدير)</button>
            <button onClick={() => autoCreate('SELF')} className={btn('bg-surface border border-line text-ink hover:bg-surface-muted')}>إنشاء (ذاتي)</button>
          </div>
        </Modal>
      )}

      {showSyncModal && (
        <Modal title="مزامنة KPI الحضور" onClose={() => setShowSyncModal(false)}>
          <Field label="معرف التقييم"><input value={syncForm.evaluationId} onChange={e => setSyncForm(p => ({ ...p, evaluationId: e.target.value }))} className={inp} /></Field>
          <Field label="معرف الموظف"><input value={syncForm.employeeId} onChange={e => setSyncForm(p => ({ ...p, employeeId: e.target.value }))} className={inp} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="من"><input type="date" value={syncForm.from} onChange={e => setSyncForm(p => ({ ...p, from: e.target.value }))} className={inp} /></Field>
            <Field label="إلى"><input type="date" value={syncForm.to} onChange={e => setSyncForm(p => ({ ...p, to: e.target.value }))} className={inp} /></Field>
          </div>
          <Field label="دورة لمزامنة الكل">
            <select value={autoCycleId} onChange={e => setAutoCycleId(e.target.value)} className={inp}>
              <option value="">اختر دورة</option>
              {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button onClick={syncAttendance} className={btn('bg-primary text-white hover:bg-primary/90')}>مزامنة تقييم</button>
            <button onClick={syncAllAttendance} className={btn('bg-surface border border-line text-ink hover:bg-surface-muted')}>مزامنة الكل</button>
          </div>
        </Modal>
      )}
    </div>
  );
};
