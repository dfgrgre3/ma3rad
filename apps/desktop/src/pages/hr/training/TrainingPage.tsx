import React, { useCallback, useEffect, useState } from 'react';
import {
  GraduationCap, Users, BookOpen, Award, Target, AlertTriangle,
  Plus, X, DollarSign, Clock, CheckCircle, Calendar, TrendingUp,
  BarChart2, AlertCircle
} from 'lucide-react';
import {
  TrainingService, TrainingTrainer, TrainingCourse,
  TrainingEnrollment, Skill, JobSkill, TrainingGap
} from '../../../services/domains/hr/TrainingService';
import { resolveActivitySubTabs } from '../../../config/activityElementSpec';
import { PageHeader } from '../../../components/ui/PageHeader';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { useTabPermissions } from '../../../hooks/domains/auth/useTabPermissions';
import { TrainingPlanPanel, SkillsMatrixPanel } from './TrainingPlanAndMatrixPanels';
import { createRoutedTrainingService } from '../../../services/domains/hr/hrLanOps';

type Tab = 'trainers' | 'courses' | 'enrollments' | 'skills' | 'gaps' | 'certificates' | 'expenses' | 'annual_plan' | 'skills_matrix';

const TAB_PERMISSIONS: Record<Tab, readonly string[]> = {
  trainers:      ['hr.training.manage'],
  courses:       ['hr.training.manage'],
  enrollments:   ['hr.training.manage'],
  skills:        ['hr.training.manage'],
  gaps:          ['hr.training.manage'],
  certificates:  ['hr.training.manage'],
  expenses:      ['hr.training.manage'],
  annual_plan:   ['hr.training.manage'],
  skills_matrix: ['hr.training.manage'],
};

/* ─── helpers ─── */
const courseStatusBadge = (s: string) => {
  const map: Record<string, string> = {
    PLANNED:   'bg-primary/10 text-primary border border-primary/20',
    ONGOING:   'bg-success-soft text-success border border-success-border',
    COMPLETED: 'bg-surface-muted text-ink-secondary border border-line',
    CANCELLED: 'bg-danger-soft text-danger border border-danger-border',
  };
  const label: Record<string, string> = { PLANNED: 'مخططة', ONGOING: 'جارية', COMPLETED: 'منتهية', CANCELLED: 'ملغاة' };
  return { cls: map[s] ?? 'bg-surface-muted text-ink-secondary', label: label[s] ?? s };
};
const enrollStatusBadge = (s: string) => {
  const map: Record<string, string> = {
    ENROLLED:   'bg-primary/10 text-primary border border-primary/20',
    COMPLETED:  'bg-success-soft text-success border border-success-border',
    DROPPED:    'bg-danger-soft text-danger border border-danger-border',
    FAILED:     'bg-danger-soft text-danger border border-danger-border',
  };
  const label: Record<string, string> = { ENROLLED: 'مسجّل', COMPLETED: 'أتم الدورة', DROPPED: 'انسحب', FAILED: 'رسب' };
  return { cls: map[s] ?? 'bg-surface-muted text-ink-secondary', label: label[s] ?? s };
};
const daysUntil = (dateStr: string | null | undefined): number => {
  if (!dateStr) return Infinity;
  return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86_400_000);
};
const certUrgency = (days: number) => {
  if (days <= 7)  return { cls: 'bg-danger-soft text-danger border border-danger-border', label: `ينتهي خلال ${days} أيام`, urgent: true };
  if (days <= 30) return { cls: 'bg-warning-soft text-warning border border-warning/30',  label: `ينتهي خلال ${days} يوم`, urgent: false };
  return { cls: 'bg-surface-muted text-ink-secondary border border-line', label: `${days} يوم`, urgent: false };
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
const routedTrainingService = createRoutedTrainingService();

export const TrainingPage: React.FC = () => {
  const [tab, setTab] = useState<Tab>('courses');
  const canTab = useTabPermissions<Tab>(TAB_PERMISSIONS);
  const anyTabAllowed = (['trainers', 'courses', 'enrollments', 'skills', 'gaps', 'certificates', 'expenses'] as Tab[]).some(canTab);

  /* ── data ── */
  const [trainers,  setTrainers]  = useState<TrainingTrainer[]>([]);
  const [courses,   setCourses]   = useState<TrainingCourse[]>([]);
  const [skills,    setSkills]    = useState<Skill[]>([]);
  const [jobSkills, setJobSkills] = useState<JobSkill[]>([]);
  const [gaps,      setGaps]      = useState<TrainingGap[]>([]);
  const [expiring,  setExpiring]  = useState<TrainingEnrollment[]>([]);
  const [expenses,  setExpenses]  = useState<any[]>([]);
  const [enrollments, setEnrollments] = useState<TrainingEnrollment[]>([]);
  const [payoutOptions, setPayoutOptions] = useState<{
    bankAccounts: Array<{ id: string; accountName: string; bankName: string; accountNumber: string; currentBalance: number }>;
    registers:    Array<{ id: string; name: string; currentBalance: number }>;
  }>({ bankAccounts: [], registers: [] });

  const [error,   setError]   = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  /* ── forms ── */
  const [trainerForm,    setTrainerForm]    = useState({ name: '', specialty: '', contact: '' });
  const [courseForm,     setCourseForm]     = useState({ name: '', description: '', trainerId: '', startDate: '', endDate: '', cost: '0', status: 'PLANNED' });
  const [skillForm,      setSkillForm]      = useState({ name: '', category: '' });
  const [jobSkillForm,   setJobSkillForm]   = useState({ jobTitle: '', skillId: '', requiredLevel: '1' });
  const [gapJobTitle,    setGapJobTitle]    = useState('');
  const [enrollmentForm, setEnrollmentForm] = useState({ courseId: '', employeeId: '', notes: '' });
  const [expenseForm,    setExpenseForm]    = useState({ courseId: '', amount: '0', expenseDate: new Date().toISOString().slice(0, 10), description: '', paymentMethod: 'CASH', registerId: '', bankAccountId: '' });

  /* ── modal state ── */
  const [showTrainerModal,    setShowTrainerModal]    = useState(false);
  const [showCourseModal,     setShowCourseModal]     = useState(false);
  const [showEnrollModal,     setShowEnrollModal]     = useState(false);
  const [showSkillModal,      setShowSkillModal]      = useState(false);
  const [showJobSkillModal,   setShowJobSkillModal]   = useState(false);
  const [showExpenseModal,    setShowExpenseModal]    = useState(false);

  /* ── load ── */
  const load = useCallback(() => {
    setLoading(true); setError(null);
    try {
      setTrainers(TrainingService.getTrainers());
      setCourses(TrainingService.getCourses());
      setSkills(TrainingService.getSkills());
      setJobSkills(TrainingService.getJobSkills());
      setExpiring(TrainingService.getExpiringCertificates(30));
      setExpenses(TrainingService.getExpenses());
      // load all enrollments for enrollments tab
      try {
        const allCourses = TrainingService.getCourses();
        const allEnrollments: TrainingEnrollment[] = [];
        allCourses.forEach(c => {
          try {
            const enrolled = TrainingService.getEnrollmentsByCourse(c.id);
            allEnrollments.push(...enrolled);
          } catch { /* ignore */ }
        });
        setEnrollments(allEnrollments);
      } catch { setEnrollments([]); }
      try { setPayoutOptions(EmployeeService.getPayrollPayoutOptions()); } catch { /* ignore */ }
    } catch (e: any) { setError(e?.message || 'تعذر تحميل بيانات التدريب.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { if (anyTabAllowed) load(); }, [load, anyTabAllowed]);

  /* ── actions ── */
  const createTrainer = async () => { try { await routedTrainingService.createTrainer(trainerForm); setTrainerForm({ name: '', specialty: '', contact: '' }); load(); setShowTrainerModal(false); } catch (e: any) { setError(e?.message); } };
  const createCourse  = async () => { try { await routedTrainingService.createCourse({ name: courseForm.name, description: courseForm.description, trainerId: courseForm.trainerId || null, startDate: courseForm.startDate || null, endDate: courseForm.endDate || null, cost: Number(courseForm.cost) || 0, status: courseForm.status }); setCourseForm({ name: '', description: '', trainerId: '', startDate: '', endDate: '', cost: '0', status: 'PLANNED' }); load(); setShowCourseModal(false); } catch (e: any) { setError(e?.message); } };
  const createSkill   = async () => { try { await routedTrainingService.createSkill(skillForm); setSkillForm({ name: '', category: '' }); load(); setShowSkillModal(false); } catch (e: any) { setError(e?.message); } };
  const addJobSkill   = async () => { try { await routedTrainingService.addJobSkill({ jobTitle: jobSkillForm.jobTitle, skillId: jobSkillForm.skillId, requiredLevel: Number(jobSkillForm.requiredLevel) || 1 }); setJobSkillForm({ jobTitle: '', skillId: '', requiredLevel: '1' }); load(); setShowJobSkillModal(false); } catch (e: any) { setError(e?.message); } };
  const enroll        = async () => { try { await routedTrainingService.enroll({ courseId: enrollmentForm.courseId, employeeId: enrollmentForm.employeeId, notes: enrollmentForm.notes }); setEnrollmentForm({ courseId: '', employeeId: '', notes: '' }); load(); setShowEnrollModal(false); } catch (e: any) { setError(e?.message); } };
  const loadGaps      = () => { if (!gapJobTitle.trim()) return; try { setGaps(TrainingService.getTrainingGaps(gapJobTitle.trim())); setError(null); } catch (e: any) { setError(e?.message); } };
  const recordExpense = async () => {
    try {
      await routedTrainingService.recordExpense({ courseId: expenseForm.courseId || null, amount: Number(expenseForm.amount) || 0, expenseDate: expenseForm.expenseDate, description: expenseForm.description, paymentMethod: expenseForm.paymentMethod, registerId: expenseForm.registerId || null, bankAccountId: expenseForm.bankAccountId || null });
      setExpenseForm({ courseId: '', amount: '0', expenseDate: new Date().toISOString().slice(0, 10), description: '', paymentMethod: 'CASH', registerId: '', bankAccountId: '' });
      load(); setShowExpenseModal(false);
    } catch (e: any) { setError(e?.message); }
  };
  const postCourseCost = async (courseId: string) => { try { await routedTrainingService.postCourseCost(courseId); load(); } catch (e: any) { setError(e?.message); } };

  /* ── tabs ── */
  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: 'courses',      label: 'الدورات',        icon: <BookOpen className="h-4 w-4" /> },
    { id: 'trainers',     label: 'المدربون',        icon: <Users className="h-4 w-4" /> },
    { id: 'enrollments',  label: 'التسجيلات',       icon: <GraduationCap className="h-4 w-4" /> },
    { id: 'skills',       label: 'المهارات',        icon: <Target className="h-4 w-4" /> },
    { id: 'gaps',         label: 'فجوات التدريب',   icon: <AlertTriangle className="h-4 w-4" /> },
    { id: 'certificates', label: 'الشهادات',        icon: <Award className="h-4 w-4" /> },
    { id: 'expenses',      label: 'المصروفات',          icon: <DollarSign className="h-4 w-4" /> },
    { id: 'annual_plan',   label: 'خطة التدريب السنوية', icon: <Calendar className="h-4 w-4" /> },
    { id: 'skills_matrix', label: 'مصفوفة المهارات',     icon: <BarChart2 className="h-4 w-4" /> },
  ];
  const visibleTabs = resolveActivitySubTabs(tabs.filter((t) => canTab(t.id)), '/hr/training');
  const activeTab: Tab = canTab(tab) ? tab : (visibleTabs[0]?.id ?? tab);

  /* ── KPI cards ── */
  const activeCourses      = courses.filter(c => c.status === 'ONGOING').length;
  const expiringCount      = expiring.length;
  const totalExpenses      = expenses.reduce((s: number, e: any) => s + (Number(e.amount) || 0), 0);
  const urgentCerts        = expiring.filter(e => daysUntil(e.certificateExpiry) <= 7).length;

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* header */}
      <div className="bg-surface border-b border-line px-6 pt-4">
        <PageHeader
          icon={<GraduationCap className="h-5 w-5" />}
          title="التدريب والتطوير"
          description="دورات، مدربون، تسجيلات، مهارات، فجوات، شهادات، مصروفات"
        />
        {/* tab bar */}
        <div className="flex gap-1 mt-3 overflow-x-auto pb-px">
          {visibleTabs.map((t) => {
            const count = t.id === 'courses' ? courses.length : t.id === 'trainers' ? trainers.length : t.id === 'enrollments' ? enrollments.length : t.id === 'skills' ? skills.length : t.id === 'gaps' ? gaps.length : t.id === 'certificates' ? expiring.length : expenses.length;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 rounded-t-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${
                  activeTab === t.id
                    ? 'border-warning text-warning bg-warning/5'
                    : 'border-transparent text-ink-secondary hover:text-ink hover:bg-surface-muted'
                }`}
              >
                {t.icon} {t.label}
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-black ${activeTab === t.id ? 'bg-warning text-white' : 'bg-surface-muted text-ink-secondary'}`}>
                  {count}
                </span>
                {t.id === 'certificates' && urgentCerts > 0 && (
                  <span className="rounded-full bg-danger text-white px-1.5 py-0.5 text-[10px] font-black">{urgentCerts}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-5">
        {error && <div className="px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold flex items-center gap-2"><AlertCircle className="h-4 w-4" />{error}</div>}

        {/* KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'دورات جارية',           value: activeCourses,                        icon: <BookOpen className="h-5 w-5" />,      color: 'text-warning', bg: 'bg-warning/10' },
            { label: 'شهادات منتهية (30 يوم)', value: expiringCount,                        icon: <Award className="h-5 w-5" />,         color: expiringCount > 0 ? 'text-danger' : 'text-success', bg: expiringCount > 0 ? 'bg-danger/10' : 'bg-success/10' },
            { label: 'مصروفات التدريب',        value: `${totalExpenses.toLocaleString()} ج`, icon: <DollarSign className="h-5 w-5" />,   color: 'text-primary', bg: 'bg-primary/10' },
            { label: 'إجمالي المدربين',        value: trainers.length,                      icon: <Users className="h-5 w-5" />,         color: 'text-info',    bg: 'bg-info/10' },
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
            <GraduationCap className="w-8 h-8 animate-spin text-warning" />
            <span className="text-sm">جاري التحميل…</span>
          </div>
        ) : (
          <>
            {/* ── COURSES ── */}
            {activeTab === 'courses' && canTab('courses') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">الدورات التدريبية</h3>
                  <button onClick={() => setShowCourseModal(true)} className="flex items-center gap-1.5 rounded-lg bg-warning px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />دورة جديدة</button>
                </div>
                {courses.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">لا توجد دورات بعد</div>
                  : <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {courses.map((c) => {
                        const st = courseStatusBadge(c.status);
                        const trainer = trainers.find(t => t.id === c.trainerId);
                        return (
                          <div key={c.id} className="bg-surface border border-line rounded-xl p-4 space-y-3 hover:border-warning/40 transition-colors">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-sm font-black text-ink">{c.name}</div>
                                {trainer && <div className="text-xs text-ink-secondary mt-0.5">المدرب: {trainer.name}</div>}
                              </div>
                              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                            </div>
                            {c.description && <p className="text-xs text-ink-secondary line-clamp-2">{c.description}</p>}
                            <div className="border-t border-line pt-2 flex items-center justify-between text-xs">
                              <div className="flex items-center gap-1 text-ink-secondary">
                                <Calendar className="h-3.5 w-3.5" />
                                <span>{c.startDate || '—'} ← {c.endDate || '—'}</span>
                              </div>
                              <div className="font-bold text-primary">{Number(c.cost).toLocaleString()} ج</div>
                            </div>
                            <button onClick={() => postCourseCost(c.id)} className="w-full rounded-lg border border-line bg-surface-muted px-3 py-1.5 text-[11px] font-bold text-ink-secondary hover:bg-surface-muted/80">
                              ترحيل التكلفة
                            </button>
                          </div>
                        );
                      })}
                    </div>
                }
              </div>
            )}

            {/* ── TRAINERS ── */}
            {activeTab === 'trainers' && canTab('trainers') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">المدربون</h3>
                  <button onClick={() => setShowTrainerModal(true)} className="flex items-center gap-1.5 rounded-lg bg-warning px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />مدرب جديد</button>
                </div>
                {trainers.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">لا يوجد مدربون بعد</div>
                  : <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {trainers.map((t) => (
                        <div key={t.id} className="bg-surface border border-line rounded-xl p-4 flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-warning/10 flex items-center justify-center text-warning font-black text-sm flex-shrink-0">
                            {t.name.charAt(0)}
                          </div>
                          <div>
                            <div className="font-bold text-sm text-ink">{t.name}</div>
                            <div className="text-xs text-ink-secondary">{t.specialty || 'بدون تخصص'}</div>
                            {t.contact && <div className="text-xs text-primary mt-0.5">{t.contact}</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                }
              </div>
            )}

            {/* ── ENROLLMENTS ── */}
            {activeTab === 'enrollments' && canTab('enrollments') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">تسجيلات الموظفين</h3>
                  <button onClick={() => setShowEnrollModal(true)} className="flex items-center gap-1.5 rounded-lg bg-warning px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />تسجيل موظف</button>
                </div>
                {enrollments.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">لا توجد تسجيلات بعد</div>
                  : <div className="bg-surface border border-line rounded-xl overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-surface-muted border-b border-line">
                          <tr>
                            {['الموظف', 'الدورة', 'الحالة', 'انتهاء الشهادة'].map(h => (
                              <th key={h} className="px-4 py-3 text-right font-bold text-ink-secondary">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {enrollments.map((e) => {
                            const st = enrollStatusBadge(e.status ?? 'ENROLLED');
                            const days = daysUntil(e.certificateExpiry);
                            const certBadge = e.certificateExpiry ? certUrgency(days) : null;
                            const course = courses.find(c => c.id === e.courseId);
                            return (
                              <tr key={e.id} className="hover:bg-surface-muted/50 transition-colors">
                                <td className="px-4 py-3 font-bold text-ink">{e.employeeId}</td>
                                <td className="px-4 py-3 text-ink-secondary">{course?.name ?? e.courseId}</td>
                                <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold border ${st.cls}`}>{st.label}</span></td>
                                <td className="px-4 py-3">
                                  {certBadge
                                    ? <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${certBadge.cls}`}>{certBadge.label}</span>
                                    : <span className="text-ink-secondary">—</span>
                                  }
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                }
              </div>
            )}

            {/* ── SKILLS ── */}
            {activeTab === 'skills' && canTab('skills') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">المهارات</h3>
                  <div className="flex gap-2">
                    <button onClick={() => setShowJobSkillModal(true)} className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold hover:bg-surface-muted">ربط مهارة بوظيفة</button>
                    <button onClick={() => setShowSkillModal(true)} className="flex items-center gap-1.5 rounded-lg bg-warning px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />مهارة جديدة</button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-surface border border-line rounded-xl p-4 space-y-2">
                    <h4 className="text-xs font-black text-ink-secondary mb-2">المهارات المتاحة</h4>
                    {skills.length === 0
                      ? <div className="text-xs text-ink-secondary py-6 text-center">لا توجد مهارات بعد</div>
                      : skills.map((s) => (
                          <div key={s.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-xs">
                            <span className="font-bold text-ink">{s.name}</span>
                            {s.category && <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[10px] font-bold">{s.category}</span>}
                          </div>
                        ))
                    }
                  </div>
                  <div className="bg-surface border border-line rounded-xl p-4 space-y-2">
                    <h4 className="text-xs font-black text-ink-secondary mb-2">مهارات الوظائف</h4>
                    {jobSkills.length === 0
                      ? <div className="text-xs text-ink-secondary py-6 text-center">لا يوجد ربط بعد</div>
                      : jobSkills.map((js) => (
                          <div key={js.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-xs">
                            <div>
                              <span className="font-bold text-ink">{js.jobTitle}</span>
                              <span className="text-ink-secondary"> · {skills.find(s => s.id === js.skillId)?.name ?? js.skillId}</span>
                            </div>
                            <span className="bg-warning/10 text-warning rounded-full px-2 py-0.5 text-[10px] font-bold">مستوى {js.requiredLevel}</span>
                          </div>
                        ))
                    }
                  </div>
                </div>
              </div>
            )}

            {/* ── GAPS ── */}
            {activeTab === 'gaps' && canTab('gaps') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">فجوات التدريب</h3>
                  <div className="flex gap-2">
                    <input
                      value={gapJobTitle}
                      onChange={e => setGapJobTitle(e.target.value)}
                      placeholder="المسمى الوظيفي…"
                      className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-primary w-48"
                    />
                    <button onClick={loadGaps} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">تحليل</button>
                  </div>
                </div>
                {gaps.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-16 text-center text-sm text-ink-secondary">
                      {gapJobTitle ? 'لا توجد فجوات لهذا المسمى' : 'اختر مسمى وظيفيًا لتحليل الفجوات'}
                    </div>
                  : <div className="bg-surface border border-line rounded-xl overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-surface-muted border-b border-line">
                          <tr>
                            {['الموظف', 'المهارة', 'المطلوب', 'الفعلي', 'الفجوة'].map(h => (
                              <th key={h} className="px-4 py-3 text-right font-bold text-ink-secondary">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {gaps.map((g, idx) => {
                            const pct = g.requiredLevel > 0 ? Math.round((g.actualLevel / g.requiredLevel) * 100) : 0;
                            const color = pct >= 80 ? 'bg-success' : pct >= 50 ? 'bg-warning' : 'bg-danger';
                            return (
                              <tr key={idx} className="hover:bg-surface-muted/50 transition-colors">
                                <td className="px-4 py-3 font-bold text-ink">{g.employeeId}</td>
                                <td className="px-4 py-3 text-ink-secondary">{g.skillName}</td>
                                <td className="px-4 py-3"><span className="font-bold">{g.requiredLevel}</span></td>
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-2">
                                    <div className="h-1.5 w-16 bg-surface-muted rounded-full overflow-hidden">
                                      <div className={`h-full ${color} rounded-full`} style={{ width: `${pct}%` }} />
                                    </div>
                                    <span className="font-bold">{g.actualLevel}</span>
                                  </div>
                                </td>
                                <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${g.gap > 0 ? 'bg-danger-soft text-danger border border-danger-border' : 'bg-success-soft text-success border border-success-border'}`}>{g.gap > 0 ? `−${g.gap}` : 'مكتمل'}</span></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                }
              </div>
            )}

            {/* ── CERTIFICATES ── */}
            {activeTab === 'certificates' && canTab('certificates') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">الشهادات المنتهية خلال 30 يوم</h3>
                  {urgentCerts > 0 && <span className="rounded-full bg-danger text-white px-3 py-1 text-xs font-bold">{urgentCerts} عاجل</span>}
                </div>
                {expiring.length === 0
                  ? <div className="bg-success-soft border border-success-border rounded-xl py-16 text-center">
                      <CheckCircle className="h-8 w-8 text-success mx-auto mb-2" />
                      <div className="text-sm font-bold text-success">لا توجد شهادات منتهية — ممتاز!</div>
                    </div>
                  : <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {[...expiring].sort((a, b) => daysUntil(a.certificateExpiry) - daysUntil(b.certificateExpiry)).map((e) => {
                        const days = daysUntil(e.certificateExpiry);
                        const badge = certUrgency(days);
                        const course = courses.find(c => c.id === e.courseId);
                        return (
                          <div key={e.id} className={`bg-surface border rounded-xl p-4 space-y-2 ${badge.urgent ? 'border-danger/40' : 'border-warning/30'}`}>
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-sm font-black text-ink">{e.employeeId}</div>
                                <div className="text-xs text-ink-secondary mt-0.5">{course?.name ?? e.courseId}</div>
                              </div>
                              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${badge.cls}`}>{badge.label}</span>
                            </div>
                            <div className="text-xs text-ink-secondary">تاريخ الانتهاء: {e.certificateExpiry}</div>
                          </div>
                        );
                      })}
                    </div>
                }
              </div>
            )}

            {/* ── EXPENSES ── */}
            {activeTab === 'expenses' && canTab('expenses') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-ink">مصروفات التدريب</h3>
                  <button onClick={() => setShowExpenseModal(true)} className="flex items-center gap-1.5 rounded-lg bg-warning px-3 py-2 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />تسجيل مصروف</button>
                </div>
                {/* summary */}
                <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 flex items-center gap-3">
                  <DollarSign className="h-6 w-6 text-primary" />
                  <div>
                    <div className="text-lg font-black text-primary">{totalExpenses.toLocaleString()} ج.م</div>
                    <div className="text-xs text-ink-secondary">إجمالي مصروفات التدريب · {expenses.length} سجل</div>
                  </div>
                </div>
                {expenses.length === 0
                  ? <div className="bg-surface border border-line rounded-xl py-12 text-center text-sm text-ink-secondary">لا توجد مصروفات بعد</div>
                  : <div className="bg-surface border border-line rounded-xl overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-surface-muted border-b border-line">
                          <tr>
                            {['الوصف', 'الدورة', 'المبلغ', 'التاريخ', 'طريقة الدفع'].map(h => (
                              <th key={h} className="px-4 py-3 text-right font-bold text-ink-secondary">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {expenses.map((e: any) => {
                            const course = courses.find(c => c.id === e.courseId);
                            const pmLabel: Record<string, string> = { CASH: 'نقدي', BANK_TRANSFER: 'تحويل بنكي', WALLET: 'محفظة' };
                            return (
                              <tr key={e.id} className="hover:bg-surface-muted/50 transition-colors">
                                <td className="px-4 py-3 font-bold text-ink">{e.description || '—'}</td>
                                <td className="px-4 py-3 text-ink-secondary">{course?.name ?? e.courseId ?? '—'}</td>
                                <td className="px-4 py-3 font-bold text-warning">{Number(e.amount).toLocaleString()} ج</td>
                                <td className="px-4 py-3 text-ink-secondary">{e.expenseDate}</td>
                                <td className="px-4 py-3"><span className="rounded-full bg-surface-muted text-ink-secondary px-2.5 py-1 text-[10px] font-bold">{pmLabel[e.paymentMethod] ?? e.paymentMethod}</span></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                }
              </div>
            )}
            {activeTab === 'annual_plan' && canTab('annual_plan') && <TrainingPlanPanel />}
            {activeTab === 'skills_matrix' && canTab('skills_matrix') && <SkillsMatrixPanel />}
          </>
        )}
      </div>

      {/* ══ MODALS ══ */}
      {showTrainerModal && (
        <Modal title="مدرب جديد" onClose={() => setShowTrainerModal(false)}>
          <Field label="الاسم"><input value={trainerForm.name} onChange={e => setTrainerForm(p => ({ ...p, name: e.target.value }))} placeholder="اسم المدرب" className={inp} /></Field>
          <Field label="التخصص"><input value={trainerForm.specialty} onChange={e => setTrainerForm(p => ({ ...p, specialty: e.target.value }))} placeholder="مثال: سلامة وصحة مهنية" className={inp} /></Field>
          <Field label="بيانات التواصل"><input value={trainerForm.contact} onChange={e => setTrainerForm(p => ({ ...p, contact: e.target.value }))} placeholder="هاتف / بريد" className={inp} /></Field>
          <button onClick={createTrainer} className={btn('bg-warning text-white hover:bg-warning/90')}>إضافة المدرب</button>
        </Modal>
      )}

      {showCourseModal && (
        <Modal title="دورة تدريبية جديدة" onClose={() => setShowCourseModal(false)}>
          <Field label="اسم الدورة"><input value={courseForm.name} onChange={e => setCourseForm(p => ({ ...p, name: e.target.value }))} className={inp} /></Field>
          <Field label="الوصف"><textarea value={courseForm.description} onChange={e => setCourseForm(p => ({ ...p, description: e.target.value }))} rows={2} className={inp} /></Field>
          <Field label="المدرب">
            <select value={courseForm.trainerId} onChange={e => setCourseForm(p => ({ ...p, trainerId: e.target.value }))} className={inp}>
              <option value="">— بدون مدرب —</option>
              {trainers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="تاريخ البداية"><input type="date" value={courseForm.startDate} onChange={e => setCourseForm(p => ({ ...p, startDate: e.target.value }))} className={inp} /></Field>
            <Field label="تاريخ النهاية"><input type="date" value={courseForm.endDate} onChange={e => setCourseForm(p => ({ ...p, endDate: e.target.value }))} className={inp} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="التكلفة (ج.م)"><input value={courseForm.cost} onChange={e => setCourseForm(p => ({ ...p, cost: e.target.value }))} type="number" className={inp} /></Field>
            <Field label="الحالة">
              <select value={courseForm.status} onChange={e => setCourseForm(p => ({ ...p, status: e.target.value }))} className={inp}>
                {['PLANNED', 'ONGOING', 'COMPLETED', 'CANCELLED'].map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </Field>
          </div>
          <button onClick={createCourse} className={btn('bg-warning text-white hover:bg-warning/90')}>إنشاء الدورة</button>
        </Modal>
      )}

      {showEnrollModal && (
        <Modal title="تسجيل موظف في دورة" onClose={() => setShowEnrollModal(false)}>
          <Field label="الدورة">
            <select value={enrollmentForm.courseId} onChange={e => setEnrollmentForm(p => ({ ...p, courseId: e.target.value }))} className={inp}>
              <option value="">اختر دورة</option>
              {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="معرف الموظف"><input value={enrollmentForm.employeeId} onChange={e => setEnrollmentForm(p => ({ ...p, employeeId: e.target.value }))} placeholder="رقم الموظف" className={inp} /></Field>
          <Field label="ملاحظات"><textarea value={enrollmentForm.notes} onChange={e => setEnrollmentForm(p => ({ ...p, notes: e.target.value }))} rows={2} className={inp} /></Field>
          <button onClick={enroll} className={btn('bg-warning text-white hover:bg-warning/90')}>تسجيل في الدورة</button>
        </Modal>
      )}

      {showSkillModal && (
        <Modal title="مهارة جديدة" onClose={() => setShowSkillModal(false)}>
          <Field label="اسم المهارة"><input value={skillForm.name} onChange={e => setSkillForm(p => ({ ...p, name: e.target.value }))} className={inp} /></Field>
          <Field label="الفئة"><input value={skillForm.category} onChange={e => setSkillForm(p => ({ ...p, category: e.target.value }))} placeholder="مثال: تقنية" className={inp} /></Field>
          <button onClick={createSkill} className={btn('bg-warning text-white hover:bg-warning/90')}>إضافة المهارة</button>
        </Modal>
      )}

      {showJobSkillModal && (
        <Modal title="ربط مهارة بمسمى وظيفي" onClose={() => setShowJobSkillModal(false)}>
          <Field label="المسمى الوظيفي"><input value={jobSkillForm.jobTitle} onChange={e => setJobSkillForm(p => ({ ...p, jobTitle: e.target.value }))} className={inp} /></Field>
          <Field label="المهارة">
            <select value={jobSkillForm.skillId} onChange={e => setJobSkillForm(p => ({ ...p, skillId: e.target.value }))} className={inp}>
              <option value="">اختر مهارة</option>
              {skills.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="المستوى المطلوب (1-5)"><input value={jobSkillForm.requiredLevel} onChange={e => setJobSkillForm(p => ({ ...p, requiredLevel: e.target.value }))} type="number" min="1" max="5" className={inp} /></Field>
          <button onClick={addJobSkill} className={btn('bg-warning text-white hover:bg-warning/90')}>ربط المهارة</button>
        </Modal>
      )}

      {showExpenseModal && (
        <Modal title="تسجيل مصروف تدريب" onClose={() => setShowExpenseModal(false)}>
          <Field label="الدورة (اختياري)">
            <select value={expenseForm.courseId} onChange={e => setExpenseForm(p => ({ ...p, courseId: e.target.value }))} className={inp}>
              <option value="">— بدون دورة —</option>
              {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="المبلغ (ج.م)"><input value={expenseForm.amount} onChange={e => setExpenseForm(p => ({ ...p, amount: e.target.value }))} type="number" className={inp} /></Field>
            <Field label="التاريخ"><input type="date" value={expenseForm.expenseDate} onChange={e => setExpenseForm(p => ({ ...p, expenseDate: e.target.value }))} className={inp} /></Field>
          </div>
          <Field label="الوصف"><input value={expenseForm.description} onChange={e => setExpenseForm(p => ({ ...p, description: e.target.value }))} className={inp} /></Field>
          <Field label="طريقة الدفع">
            <select value={expenseForm.paymentMethod} onChange={e => setExpenseForm(p => ({ ...p, paymentMethod: e.target.value }))} className={inp}>
              {['CASH', 'BANK_TRANSFER', 'WALLET'].map(v => <option key={v} value={v}>{v}</option>)}
            </select>
          </Field>
          {expenseForm.paymentMethod === 'CASH' && (
            <Field label="الخزينة">
              <select value={expenseForm.registerId} onChange={e => setExpenseForm(p => ({ ...p, registerId: e.target.value }))} className={inp}>
                <option value="">— اختياري —</option>
                {payoutOptions.registers.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </Field>
          )}
          {expenseForm.paymentMethod === 'BANK_TRANSFER' && (
            <Field label="الحساب البنكي">
              <select value={expenseForm.bankAccountId} onChange={e => setExpenseForm(p => ({ ...p, bankAccountId: e.target.value }))} className={inp}>
                <option value="">— اختياري —</option>
                {payoutOptions.bankAccounts.map(b => <option key={b.id} value={b.id}>{b.accountName} - {b.bankName}</option>)}
              </select>
            </Field>
          )}
          <button onClick={recordExpense} className={btn('bg-warning text-white hover:bg-warning/90')}>تسجيل المصروف</button>
        </Modal>
      )}
    </div>
  );
};
