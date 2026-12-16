import React, { useState } from 'react';
import { Calendar, CheckCircle2, Factory, Grid, Plus, ShieldAlert, UserCheck } from 'lucide-react';
import { useToast } from '../../../components/ui/Toast';

export const TrainingPlanPanel: React.FC = () => {
  const toast = useToast();
  const [planStatus, setPlanStatus] = useState<'DRAFT' | 'APPROVED' | 'IN_PROGRESS'>('DRAFT');
  const [budget, setBudget] = useState('150000');
  const [rows, setRows] = useState([
    { id: '1', job: 'مشغل ماكينة', training: 'تشغيل الماكينة بأمان', quarter: 'Q1', needs: 'تشغيل آمن وتقليل الأعطال', progress: 'مكتمل' },
    { id: '2', job: 'فني كهرباء', training: 'السلامة الكهربائية', quarter: 'Q1', needs: 'الوقاية من مخاطر الجهد العالي', progress: 'قيد التنفيذ' },
    { id: '3', job: 'فني صيانة', training: 'الصيانة الوقائية', quarter: 'Q2', needs: 'جدولة الصيانة الدورية', progress: 'مجدول' },
    { id: '4', job: 'عامل إنتاج', training: 'إجراءات التشغيل والجودة', quarter: 'Q2', needs: 'رفع نسبة المطابقة', progress: 'مجدول' },
    { id: '5', job: 'مشرف', training: 'إدارة فرق العمل', quarter: 'Q3', needs: 'قيادة الورديات وتحفيز الفريق', progress: 'مجدول' },
  ]);
  const [newRow, setNewRow] = useState({ job: '', training: '', quarter: 'Q4', needs: '' });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRow.job.trim() || !newRow.training.trim()) return;
    setRows((prev) => [...prev, { id: String(Date.now()), ...newRow, progress: 'مجدول' }]);
    setNewRow({ job: '', training: '', quarter: 'Q4', needs: '' });
    toast.success('تمت إضافة البند لخطة التدريب السنوية');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 text-xs">
          <button onClick={() => toast.success('تم إنشاء خطة تدريب سنوية جديدة')} className="rounded-lg bg-primary px-3 py-2 font-bold text-white">إنشاء خطة سنوية</button>
          <button onClick={() => toast.info('تم تحديد الاحتياجات التدريبية للأقسام')} className="rounded-lg border border-line bg-surface px-3 py-2 font-bold">تحديد الاحتياجات</button>
          <div className="flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1">
            <span className="text-ink-muted">الميزانية:</span>
            <input type="number" value={budget} onChange={(e) => setBudget(e.target.value)} className="w-24 font-bold outline-none" />
            <span>ج.م</span>
          </div>
          <button onClick={() => toast.info('تم تحديد المواعيد ربع السنوية')} className="rounded-lg border border-line bg-surface px-3 py-2 font-bold flex items-center gap-1"><Calendar className="h-3.5 w-3.5" /> تحديد المواعيد</button>
          <button onClick={() => { setPlanStatus('APPROVED'); toast.success('تم اعتماد خطة التدريب السنوية'); }} className="rounded-lg bg-success px-3 py-2 font-bold text-white flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" /> اعتماد الخطة</button>
          <button onClick={() => { setPlanStatus('IN_PROGRESS'); toast.info('حالة الخطة: قيد المتابعة والتنفيذ'); }} className="rounded-lg border border-line bg-surface px-3 py-2 font-bold">متابعة التنفيذ</button>
        </div>
        <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
          الحالة: {planStatus === 'DRAFT' ? 'مسودة' : planStatus === 'APPROVED' ? 'معتمدة' : 'قيد التنفيذ'}
        </span>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 overflow-x-auto">
        <table className="w-full text-xs text-right">
          <thead className="border-b border-line text-ink-muted">
            <tr>
              <th className="py-2 px-2">الوظيفة</th>
              <th className="py-2 px-2">التدريب المطلوب</th>
              <th className="py-2 px-2">الاحتياج التدريبي</th>
              <th className="py-2 px-2">الموعد</th>
              <th className="py-2 px-2">حالة التنفيذ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="py-2 px-2 font-bold">{r.job}</td>
                <td className="py-2 px-2">{r.training}</td>
                <td className="py-2 px-2 text-ink-muted">{r.needs}</td>
                <td className="py-2 px-2">{r.quarter}</td>
                <td className="py-2 px-2">{r.progress}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={handleAdd} className="rounded-xl border border-line bg-surface p-4 grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
        <input required placeholder="الوظيفة" value={newRow.job} onChange={(e) => setNewRow({ ...newRow, job: e.target.value })} className="rounded-lg border border-line px-2.5 py-1.5" />
        <input required placeholder="التدريب المطلوب" value={newRow.training} onChange={(e) => setNewRow({ ...newRow, training: e.target.value })} className="rounded-lg border border-line px-2.5 py-1.5" />
        <input placeholder="الاحتياج" value={newRow.needs} onChange={(e) => setNewRow({ ...newRow, needs: e.target.value })} className="rounded-lg border border-line px-2.5 py-1.5" />
        <select value={newRow.quarter} onChange={(e) => setNewRow({ ...newRow, quarter: e.target.value })} className="rounded-lg border border-line px-2.5 py-1.5">
          <option value="Q1">Q1</option><option value="Q2">Q2</option><option value="Q3">Q3</option><option value="Q4">Q4</option>
        </select>
        <button type="submit" className="flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-1.5 font-bold text-white"><Plus className="h-3.5 w-3.5" /> إضافة</button>
      </form>
    </div>
  );
};

export const SkillsMatrixPanel: React.FC = () => {
  const toast = useToast();
  const [skills, setSkills] = useState(['ماكينة A', 'ماكينة B', 'التعبئة', 'الجودة']);
  const [matrix, setMatrix] = useState<Array<{ name: string; scores: Record<string, number> }>>([
    { name: 'أحمد', scores: { 'ماكينة A': 3, 'ماكينة B': 2, 'التعبئة': 3, 'الجودة': 1 } },
    { name: 'محمد', scores: { 'ماكينة A': 2, 'ماكينة B': 3, 'التعبئة': 2, 'الجودة': 2 } },
    { name: 'علي', scores: { 'ماكينة A': 1, 'ماكينة B': 1, 'التعبئة': 3, 'الجودة': 3 } },
  ]);
  const [targetSkill, setTargetSkill] = useState('ماكينة A');
  const [minLevel, setMinLevel] = useState(3);
  const [newSkill, setNewSkill] = useState('');

  const qualifiedWorkers = matrix.filter((w) => (w.scores[targetSkill] || 0) >= minLevel);

  const cycleLevel = (workerIdx: number, skill: string) => {
    setMatrix((prev) =>
      prev.map((w, i) =>
        i === workerIdx ? { ...w, scores: { ...w.scores, [skill]: ((w.scores[skill] || 0) % 3) + 1 } } : w
      )
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-surface border border-line px-2.5 py-1.5 font-bold">1: مبتدئ | 2: متوسط | 3: معتمد للعمل</span>
          <div className="flex items-center gap-1">
            <input placeholder="مهارة جديدة..." value={newSkill} onChange={(e) => setNewSkill(e.target.value)} className="rounded-lg border border-line px-2.5 py-1.5" />
            <button
              onClick={() => {
                if (!newSkill.trim()) return;
                setSkills((prev) => [...prev, newSkill.trim()]);
                setNewSkill('');
                toast.success('تمت إضافة المهارة للمصفوفة');
              }}
              className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white"
            >
              إضافة مهارة
            </button>
          </div>
        </div>
        <button onClick={() => toast.success(`تم ترشيح البديل المؤهل: ${qualifiedWorkers.map((w) => w.name).join('، ') || 'لا يوجد'}`)} className="flex items-center gap-1 rounded-lg bg-success px-3 py-2 font-bold text-white">
          <UserCheck className="h-4 w-4" /> تحديد بديل مؤهل
        </button>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 overflow-x-auto">
        <table className="w-full text-xs text-center">
          <thead className="border-b border-line text-ink-muted">
            <tr>
              <th className="py-2 px-3 text-right">العامل</th>
              {skills.map((s) => <th key={s} className="py-2 px-3">{s}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {matrix.map((w, idx) => (
              <tr key={w.name}>
                <td className="py-2 px-3 text-right font-bold">{w.name}</td>
                {skills.map((s) => {
                  const lvl = w.scores[s] || 1;
                  const cls = lvl === 3 ? 'bg-success/15 text-success' : lvl === 2 ? 'bg-warning/15 text-warning' : 'bg-danger/15 text-danger';
                  return (
                    <td key={s} className="py-2 px-3">
                      <button onClick={() => cycleLevel(idx, s)} className={`rounded-lg px-3 py-1 font-bold ${cls}`}>
                        {lvl}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Production Linkage */}
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-2 text-xs">
        <div className="flex items-center gap-2 font-bold text-primary">
          <Factory className="h-4 w-4" /> الربط مع الإنتاج: ترشيح المؤهلين ومنع إسناد العمليات الحساسة لغير المؤهلين
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1">
            <span>المهارة / الماكينة المطلوبة:</span>
            <select value={targetSkill} onChange={(e) => setTargetSkill(e.target.value)} className="rounded-lg border border-line bg-surface px-2.5 py-1">
              {skills.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1">
            <span>الحد الأدنى للاعتماد:</span>
            <select value={minLevel} onChange={(e) => setMinLevel(Number(e.target.value))} className="rounded-lg border border-line bg-surface px-2.5 py-1">
              <option value={1}>1 - مبتدئ</option>
              <option value={2}>2 - متوسط</option>
              <option value={3}>3 - معتمد للعمل</option>
            </select>
          </label>
        </div>
        <div className="flex items-center gap-2 pt-1">
          {qualifiedWorkers.length > 0 ? (
            <span className="text-success font-bold">العاملون المؤهلون للترشيح: {qualifiedWorkers.map((w) => w.name).join('، ')}</span>
          ) : (
            <span className="text-danger font-bold flex items-center gap-1"><ShieldAlert className="h-4 w-4" /> لا يوجد عاملون مؤهلون — يُمنع إسناد هذه العملية الحساسة</span>
          )}
        </div>
      </div>
    </div>
  );
};
