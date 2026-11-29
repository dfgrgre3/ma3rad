import React, { useState } from 'react';
import { Factory, FileSpreadsheet, Plus, Printer, ShieldCheck } from 'lucide-react';
import { useToast } from '../../../components/ui/Toast';

export type JobGroup = 'PRODUCTION_WORKER' | 'PRODUCTION_SUPERVISOR' | 'ADMIN_STAFF';

export interface EvaluationCriterion {
  id: string;
  name: string;
  weight: number;
  maxScore: number;
  description: string;
  measurementSource: string;
  period: string;
  evaluator: string;
}

const JOB_GROUP_LABELS: Record<JobGroup, string> = {
  PRODUCTION_WORKER: 'عامل الإنتاج',
  PRODUCTION_SUPERVISOR: 'مشرف الإنتاج',
  ADMIN_STAFF: 'موظف إداري',
};

const DEFAULT_TEMPLATES: Record<JobGroup, EvaluationCriterion[]> = {
  PRODUCTION_WORKER: [
    { id: 'pw1', name: 'الالتزام بمواعيد العمل', weight: 15, maxScore: 100, description: 'الحضور والانصراف في الموعد المحدد', measurementSource: 'جهاز البصمة', period: 'شهري', evaluator: 'مشرف الوردية' },
    { id: 'pw2', name: 'الإنتاجية', weight: 25, maxScore: 100, description: 'تحقيق عدد الوحدات المستهدفة', measurementSource: 'تقارير الإنتاج', period: 'شهري', evaluator: 'مشرف الوردية' },
    { id: 'pw3', name: 'جودة التنفيذ', weight: 20, maxScore: 100, description: 'نسبة الوحدات المطابقة للمواصفات', measurementSource: 'مراقبة الجودة', period: 'شهري', evaluator: 'مراقب الجودة' },
    { id: 'pw4', name: 'اتباع تعليمات التشغيل', weight: 10, maxScore: 100, description: 'الالتزام بخطوات التشغيل القياسية', measurementSource: 'ملاحظة المشرف', period: 'شهري', evaluator: 'مشرف الوردية' },
    { id: 'pw5', name: 'الالتزام بالسلامة', weight: 10, maxScore: 100, description: 'ارتداء مهمات الوقاية واتباع قواعد الأمان', measurementSource: 'تقارير السلامة', period: 'شهري', evaluator: 'مسؤول السلامة' },
    { id: 'pw6', name: 'المحافظة على المعدات', weight: 10, maxScore: 100, description: 'النظافة والصيانة الأولية للماكينة', measurementSource: 'تقارير الصيانة', period: 'شهري', evaluator: 'مهندس الصيانة' },
    { id: 'pw7', name: 'التعاون مع فريق العمل', weight: 10, maxScore: 100, description: 'العمل الجماعي وتبادل الخبرات', measurementSource: 'تقييم المشرف', period: 'شهري', evaluator: 'مشرف الوردية' },
  ],
  PRODUCTION_SUPERVISOR: [
    { id: 'ps1', name: 'تحقيق الخطة الإنتاجية', weight: 25, maxScore: 100, description: 'نسبة تنفيذ أوامر الإنتاج المعتمدة', measurementSource: 'نظام الإنتاج', period: 'شهري', evaluator: 'مدير الإنتاج' },
    { id: 'ps2', name: 'توزيع العمالة', weight: 15, maxScore: 100, description: 'كفاءة توزيع الأفراد على الخطوط', measurementSource: 'تقارير الورديات', period: 'شهري', evaluator: 'مدير الإنتاج' },
    { id: 'ps3', name: 'إدارة الورديات', weight: 15, maxScore: 100, description: 'انضباط تسليم واستلام الوردية', measurementSource: 'سجل الورديات', period: 'شهري', evaluator: 'مدير الإنتاج' },
    { id: 'ps4', name: 'تقليل الفاقد', weight: 15, maxScore: 100, description: 'خفض نسبة الهالك والمرفوضات', measurementSource: 'تقارير الجودة', period: 'شهري', evaluator: 'مدير الجودة' },
    { id: 'ps5', name: 'التعامل مع التوقفات', weight: 10, maxScore: 100, description: 'سرعة التصعيد وتقليل زمن التوقف', measurementSource: 'سجل الأعطال', period: 'شهري', evaluator: 'مدير الإنتاج' },
    { id: 'ps6', name: 'الالتزام بالجودة', weight: 10, maxScore: 100, description: 'مطابقة مخرجات الوردية للمعايير', measurementSource: 'مراقبة الجودة', period: 'شهري', evaluator: 'مدير الجودة' },
    { id: 'ps7', name: 'إدارة الفريق', weight: 10, maxScore: 100, description: 'القيادة وحل مشكلات العاملين', measurementSource: 'تقييم HR', period: 'شهري', evaluator: 'مدير الموارد البشرية' },
  ],
  ADMIN_STAFF: [
    { id: 'ad1', name: 'دقة العمل', weight: 25, maxScore: 100, description: 'خلو المخرجات من الأخطاء', measurementSource: 'مراجعة المدير', period: 'ربع سنوي', evaluator: 'المدير المباشر' },
    { id: 'ad2', name: 'سرعة الإنجاز', weight: 15, maxScore: 100, description: 'إنجاز المهام ضمن الوقت المحدد', measurementSource: 'نظام المهام', period: 'ربع سنوي', evaluator: 'المدير المباشر' },
    { id: 'ad3', name: 'الالتزام بالمواعيد', weight: 15, maxScore: 100, description: 'الانضباط في الحضور والاجتماعات', measurementSource: 'سجل الحضور', period: 'ربع سنوي', evaluator: 'HR' },
    { id: 'ad4', name: 'جودة التقارير', weight: 15, maxScore: 100, description: 'وضوح وشمولية التقارير الدورية', measurementSource: 'تقييم المدير', period: 'ربع سنوي', evaluator: 'المدير المباشر' },
    { id: 'ad5', name: 'التعاون', weight: 15, maxScore: 100, description: 'التنسيق الفعال مع الإدارات الأخرى', measurementSource: 'تقييم الأقران', period: 'ربع سنوي', evaluator: 'المدير المباشر' },
    { id: 'ad6', name: 'تحقيق الأهداف', weight: 15, maxScore: 100, description: 'نسبة إنجاز الأهداف الفردية', measurementSource: 'لوحة الأهداف', period: 'ربع سنوي', evaluator: 'المدير المباشر' },
  ],
};

export const PerformanceTemplatesPanel: React.FC = () => {
  const toast = useToast();
  const [group, setGroup] = useState<JobGroup>('PRODUCTION_WORKER');
  const [templates, setTemplates] = useState<Record<JobGroup, EvaluationCriterion[]>>(DEFAULT_TEMPLATES);
  const [newCrit, setNewCrit] = useState({
    name: '',
    weight: '10',
    maxScore: '100',
    description: '',
    measurementSource: 'تقييم المدير',
    period: 'شهري',
    evaluator: 'المدير المباشر',
  });

  const handleAddCriterion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCrit.name.trim()) return;
    const item: EvaluationCriterion = {
      id: `c_${Date.now()}`,
      name: newCrit.name.trim(),
      weight: Number(newCrit.weight) || 10,
      maxScore: Number(newCrit.maxScore) || 100,
      description: newCrit.description.trim(),
      measurementSource: newCrit.measurementSource,
      period: newCrit.period,
      evaluator: newCrit.evaluator,
    };
    setTemplates((prev) => ({ ...prev, [group]: [...prev[group], item] }));
    setNewCrit({ ...newCrit, name: '', description: '' });
    toast.success('تمت إضافة معيار التقييم للنموذج');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(JOB_GROUP_LABELS) as JobGroup[]).map((g) => (
            <button
              key={g}
              onClick={() => setGroup(g)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${group === g ? 'bg-primary text-white' : 'border border-line bg-surface text-ink'}`}
            >
              <FileSpreadsheet className="h-4 w-4" /> نموذج: {JOB_GROUP_LABELS[g]}
            </button>
          ))}
        </div>
        <button
          onClick={() => toast.success(`تم توزيع نموذج "${JOB_GROUP_LABELS[group]}" على الموظفين`)}
          className="rounded-lg bg-success px-3 py-2 text-xs font-bold text-white"
        >
          توزيع نماذج التقييم
        </button>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 overflow-x-auto">
        <table className="w-full text-xs text-right">
          <thead className="border-b border-line text-ink-muted">
            <tr>
              <th className="py-2 px-2">المعيار</th>
              <th className="py-2 px-2">الوزن النسبي %</th>
              <th className="py-2 px-2">الدرجة</th>
              <th className="py-2 px-2">الوصف</th>
              <th className="py-2 px-2">مصدر القياس</th>
              <th className="py-2 px-2">الفترة</th>
              <th className="py-2 px-2">المسؤول عن التقييم</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {templates[group].map((c) => (
              <tr key={c.id}>
                <td className="py-2 px-2 font-bold">{c.name}</td>
                <td className="py-2 px-2">{c.weight}%</td>
                <td className="py-2 px-2">{c.maxScore}</td>
                <td className="py-2 px-2 text-ink-muted">{c.description}</td>
                <td className="py-2 px-2">{c.measurementSource}</td>
                <td className="py-2 px-2">{c.period}</td>
                <td className="py-2 px-2">{c.evaluator}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={handleAddCriterion} className="rounded-xl border border-line bg-surface p-4 grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
        <input required placeholder="اسم المعيار الجديد" value={newCrit.name} onChange={(e) => setNewCrit({ ...newCrit, name: e.target.value })} className="rounded-lg border border-line px-2.5 py-1.5" />
        <input type="number" placeholder="الوزن %" value={newCrit.weight} onChange={(e) => setNewCrit({ ...newCrit, weight: e.target.value })} className="rounded-lg border border-line px-2.5 py-1.5" />
        <input placeholder="مصدر القياس" value={newCrit.measurementSource} onChange={(e) => setNewCrit({ ...newCrit, measurementSource: e.target.value })} className="rounded-lg border border-line px-2.5 py-1.5" />
        <button type="submit" className="flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-1.5 font-bold text-white">
          <Plus className="h-3.5 w-3.5" /> إضافة معيار
        </button>
      </form>
    </div>
  );
};

export const FactoryPerformanceDashboardPanel: React.FC = () => {
  const toast = useToast();
  const [metrics] = useState([
    {
      employee: 'أحمد محمود (مشغل خط 1)',
      producedUnits: 10500,
      conformingUnits: 10350,
      procedureCompliance: 96,
      attendanceDiscipline: 98,
      errorRate: 1.4,
      trainingCompleted: 'مكتمل (السلامة والجودة)',
      externalDowntimeNote: 'توقف ماكينة 45 دقيقة (عطل فني) + نقص خامات 20 دقيقة — مستبعد من التقييم الفردي',
      netIndividualScore: 94,
    },
    {
      employee: 'سعيد حسن (مشرف وردية)',
      producedUnits: 21000,
      conformingUnits: 20580,
      procedureCompliance: 95,
      attendanceDiscipline: 100,
      errorRate: 2.0,
      trainingCompleted: 'مكتمل (إدارة الورديات)',
      externalDowntimeNote: 'أمر تغيير إنتاج مفاجئ (مستبعد من التقييم الفردي)',
      netIndividualScore: 92,
    },
  ]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
          <span>تُفصل العوامل الخارجة عن سيطرة الموظف (أعطال الماكينات، نقص الخامات، أوامر تغيير الإنتاج) تلقائياً عن التقييم الفردي، ولا تُصرف الحوافز إلا بعد الاعتماد.</span>
        </div>
        <button onClick={() => toast.info('تم تحديث مؤشرات المصنع')} className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white shrink-0">
          تحديث المؤشرات
        </button>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 overflow-x-auto">
        <table className="w-full text-xs text-right">
          <thead className="border-b border-line text-ink-muted">
            <tr>
              <th className="py-2 px-2">الموظف</th>
              <th className="py-2 px-2">الوحدات المنتجة</th>
              <th className="py-2 px-2">الوحدات المطابقة</th>
              <th className="py-2 px-2">الالتزام بالإجراءات</th>
              <th className="py-2 px-2">انضباط الحضور</th>
              <th className="py-2 px-2">معدل الأخطاء</th>
              <th className="py-2 px-2">التدريب</th>
              <th className="py-2 px-2">عوامل خارجة عن السيطرة (مستبعدة)</th>
              <th className="py-2 px-2">صافي التقييم الفردي</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {metrics.map((m, idx) => (
              <tr key={idx}>
                <td className="py-2 px-2 font-bold">{m.employee}</td>
                <td className="py-2 px-2">{m.producedUnits.toLocaleString()}</td>
                <td className="py-2 px-2 text-success font-bold">{m.conformingUnits.toLocaleString()}</td>
                <td className="py-2 px-2">{m.procedureCompliance}%</td>
                <td className="py-2 px-2">{m.attendanceDiscipline}%</td>
                <td className="py-2 px-2">{m.errorRate}%</td>
                <td className="py-2 px-2">{m.trainingCompleted}</td>
                <td className="py-2 px-2 text-ink-muted">{m.externalDowntimeNote}</td>
                <td className="py-2 px-2 font-black text-primary">{m.netIndividualScore}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end">
        <button onClick={() => window.print()} className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold">
          <Printer className="h-4 w-4" /> طباعة تقرير الأداء
        </button>
      </div>
    </div>
  );
};
