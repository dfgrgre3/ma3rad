import React, { useState } from 'react';
import {
  Plus, Edit3, Calculator, CheckCircle2, Power, History, Play, X,
} from 'lucide-react';
import { useToast } from '../../../components/ui/Toast';

export interface PayrollElementRule {
  id: string;
  code: string;
  name: string;
  type: 'EARNING' | 'DEDUCTION';
  nature: 'FIXED' | 'VARIABLE';
  taxable: boolean;
  insurable: boolean;
  calcMethod: 'FIXED_AMOUNT' | 'PERCENTAGE' | 'FORMULA' | 'ATTENDANCE_BASED';
  formula: string;
  minAmount?: number;
  maxAmount?: number;
  eligibleCategories: string;
  effectiveDate: string;
  accountingAccount: string;
  active: boolean;
  approved: boolean;
  changelog: Array<{ date: string; user: string; note: string }>;
}

const INITIAL_ELEMENTS: PayrollElementRule[] = [
  {
    id: 'el-1', code: 'BASIC', name: 'الراتب الأساسي', type: 'EARNING', nature: 'FIXED',
    taxable: true, insurable: true, calcMethod: 'FIXED_AMOUNT', formula: 'CONTRACT_BASIC',
    eligibleCategories: 'جميع الموظفين', effectiveDate: '2026-01-01', accountingAccount: '510101 - رواتب أساسية',
    active: true, approved: true, changelog: [{ date: '2026-01-01', user: 'مدير النظام', note: 'اعتماد القاعدة الأساسية' }],
  },
  {
    id: 'el-2', code: 'NATURE_ALW', name: 'بدل طبيعة عمل', type: 'EARNING', nature: 'FIXED',
    taxable: true, insurable: false, calcMethod: 'PERCENTAGE', formula: 'BASIC * 0.15',
    minAmount: 300, maxAmount: 2500, eligibleCategories: 'فنيين وإنتاج', effectiveDate: '2026-01-01', accountingAccount: '510102 - بدلات طبيعة عمل',
    active: true, approved: true, changelog: [{ date: '2026-01-01', user: 'مدير الموارد البشرية', note: 'تفعيل البدل بنسبة 15%' }],
  },
  {
    id: 'el-3', code: 'SHIFT_ALW', name: 'بدل وردية', type: 'EARNING', nature: 'VARIABLE',
    taxable: true, insurable: false, calcMethod: 'ATTENDANCE_BASED', formula: 'NIGHT_SHIFTS * 75',
    eligibleCategories: 'عمال الورديات', effectiveDate: '2026-02-01', accountingAccount: '510103 - بدلات وردية',
    active: true, approved: true, changelog: [{ date: '2026-02-01', user: 'مسؤول الرواتب', note: '75 ج.م للوردية الليلية' }],
  },
  {
    id: 'el-4', code: 'TRANS_ALW', name: 'بدل انتقال', type: 'EARNING', nature: 'FIXED',
    taxable: false, insurable: false, calcMethod: 'FIXED_AMOUNT', formula: '500',
    eligibleCategories: 'الموظفين الإداريين', effectiveDate: '2026-01-01', accountingAccount: '510104 - بدل انتقال',
    active: true, approved: true, changelog: [],
  },
  {
    id: 'el-5', code: 'OVERTIME', name: 'العمل الإضافي', type: 'EARNING', nature: 'VARIABLE',
    taxable: true, insurable: false, calcMethod: 'FORMULA', formula: '(BASIC / 240) * 1.5 * OT_HOURS',
    eligibleCategories: 'جميع الموظفين', effectiveDate: '2026-01-01', accountingAccount: '510105 - أجر إضافي',
    active: true, approved: true, changelog: [],
  },
  {
    id: 'el-6', code: 'SOC_INS', name: 'التأمينات الاجتماعية', type: 'DEDUCTION', nature: 'FIXED',
    taxable: false, insurable: true, calcMethod: 'PERCENTAGE', formula: 'INSURABLE_WAGE * 0.11',
    eligibleCategories: 'المؤمن عليهم', effectiveDate: '2026-01-01', accountingAccount: '210301 - هيئة التأمينات',
    active: true, approved: true, changelog: [],
  },
  {
    id: 'el-7', code: 'INCOME_TAX', name: 'ضريبة كسب العمل', type: 'DEDUCTION', nature: 'VARIABLE',
    taxable: false, insurable: false, calcMethod: 'FORMULA', formula: 'TAX_BRACKETS(TAXABLE_INCOME)',
    eligibleCategories: 'جميع الموظفين', effectiveDate: '2026-01-01', accountingAccount: '210302 - مصلحة الضرائب',
    active: true, approved: true, changelog: [],
  },
  {
    id: 'el-8', code: 'ABSENCE_DED', name: 'خصم الغياب والتأخير', type: 'DEDUCTION', nature: 'VARIABLE',
    taxable: false, insurable: false, calcMethod: 'ATTENDANCE_BASED', formula: '(BASIC / 30) * ABSENT_DAYS',
    eligibleCategories: 'جميع الموظفين', effectiveDate: '2026-01-01', accountingAccount: '510199 - استرداد غياب',
    active: true, approved: true, changelog: [],
  },
];

export const PayrollElementsTab: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const toast = useToast();
  const [elements, setElements] = useState<PayrollElementRule[]>(INITIAL_ELEMENTS);
  const [filterType, setFilterType] = useState<'ALL' | 'EARNING' | 'DEDUCTION'>('ALL');
  const [editing, setEditing] = useState<PayrollElementRule | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; sampleBasic: number; output: number } | null>(null);
  const [historyItem, setHistoryItem] = useState<PayrollElementRule | null>(null);

  const filtered = elements.filter((e) => filterType === 'ALL' || e.type === filterType);

  const toggleActive = (id: string) => {
    setElements((prev) => prev.map((el) => el.id === id ? {
      ...el,
      active: !el.active,
      changelog: [{ date: new Date().toISOString().slice(0, 10), user: 'المستخدم الحالي', note: !el.active ? 'تفعيل العنصر' : 'إيقاف العنصر' }, ...el.changelog],
    } : el));
    toast.success('تم تحديث حالة العنصر.');
  };

  const approveRule = (id: string) => {
    setElements((prev) => prev.map((el) => el.id === id ? {
      ...el,
      approved: true,
      changelog: [{ date: new Date().toISOString().slice(0, 10), user: 'المستخدم الحالي', note: 'اعتماد القاعدة' }, ...el.changelog],
    } : el));
    toast.success('تم اعتماد القاعدة بنجاح.');
  };

  const runTest = (el: PayrollElementRule) => {
    const sampleBasic = 8000;
    let output = 0;
    if (el.formula.includes('0.15')) output = sampleBasic * 0.15;
    else if (el.formula.includes('0.11')) output = sampleBasic * 0.11;
    else if (el.formula.includes('1.5')) output = Math.round((sampleBasic / 240) * 1.5 * 10);
    else if (el.formula.includes('/ 30')) output = Math.round((sampleBasic / 30) * 2);
    else if (!isNaN(Number(el.formula))) output = Number(el.formula);
    else output = sampleBasic;

    if (el.minAmount && output < el.minAmount) output = el.minAmount;
    if (el.maxAmount && output > el.maxAmount) output = el.maxAmount;
    setTestResult({ id: el.id, sampleBasic, output });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const exists = elements.some((x) => x.id === editing.id);
    if (exists) {
      setElements((prev) => prev.map((x) => x.id === editing.id ? {
        ...editing,
        changelog: [{ date: new Date().toISOString().slice(0, 10), user: 'المستخدم الحالي', note: 'تعديل بيانات/معادلة العنصر' }, ...editing.changelog],
      } : x));
      toast.success('تم تحديث عنصر الراتب.');
    } else {
      setElements((prev) => [editing, ...prev]);
      toast.success('تم إضافة عنصر راتب جديد.');
    }
    setEditing(null);
  };

  const openNew = () => {
    setEditing({
      id: `el-${Date.now()}`,
      code: '',
      name: '',
      type: 'EARNING',
      nature: 'FIXED',
      taxable: true,
      insurable: false,
      calcMethod: 'FIXED_AMOUNT',
      formula: '0',
      eligibleCategories: 'جميع الموظفين',
      effectiveDate: new Date().toISOString().slice(0, 10),
      accountingAccount: '510100 - مصروفات رواتب',
      active: true,
      approved: false,
      changelog: [{ date: new Date().toISOString().slice(0, 10), user: 'المستخدم الحالي', note: 'إنشاء العنصر' }],
    });
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface p-4 rounded-2xl border border-line">
        <div className="flex items-center gap-2">
          {(['ALL', 'EARNING', 'DEDUCTION'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                filterType === t ? 'bg-primary text-white' : 'bg-surface-subtle text-ink-secondary hover:bg-surface-hover'
              }`}
            >
              {t === 'ALL' ? 'الكل' : t === 'EARNING' ? 'الاستحقاقات' : 'الاستقطاعات'}
            </button>
          ))}
        </div>
        {canManage && (
          <button
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-90"
          >
            <Plus className="w-4 h-4" />
            إضافة عنصر راتب
          </button>
        )}
      </div>

      {/* Test Result Banner */}
      {testResult && (
        <div className="bg-accent-soft border border-primary/20 rounded-xl p-3 flex items-center justify-between text-xs">
          <span>
            <strong>نتيجة اختبار الحساب</strong> (على راتب أساسي افتراضي {testResult.sampleBasic.toLocaleString()} ج.م):{' '}
            <strong className="text-primary">{testResult.output.toLocaleString()} ج.م</strong>
          </span>
          <button onClick={() => setTestResult(null)} className="text-muted hover:text-ink">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Elements Table */}
      <div className="bg-surface rounded-2xl border border-line overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-surface-subtle border-b border-line text-ink-secondary font-bold">
              <tr>
                <th className="px-4 py-3">الكود</th>
                <th className="px-4 py-3">اسم العنصر</th>
                <th className="px-4 py-3">النوع</th>
                <th className="px-4 py-3">الطبيعة</th>
                <th className="px-4 py-3">ضرائب / تأمين</th>
                <th className="px-4 py-3">المعادلة</th>
                <th className="px-4 py-3">الحساب المحاسبي</th>
                <th className="px-4 py-3">الحالة</th>
                <th className="px-4 py-3">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((el) => (
                <tr key={el.id} className="hover:bg-surface-subtle/50">
                  <td className="px-4 py-3 font-mono font-bold text-primary">{el.code}</td>
                  <td className="px-4 py-3 font-bold text-ink">
                    {el.name}
                    <div className="text-[10px] text-muted font-normal">{el.eligibleCategories} · سريان {el.effectiveDate}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      el.type === 'EARNING' ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'
                    }`}>
                      {el.type === 'EARNING' ? 'استحقاق' : 'استقطاع'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-ink-secondary">{el.nature === 'FIXED' ? 'ثابت' : 'متغير'}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] ${el.taxable ? 'bg-warning-soft text-warning' : 'bg-surface-subtle text-muted'}`}>
                        {el.taxable ? 'خاضع ض' : 'معفى ض'}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] ${el.insurable ? 'bg-accent-soft text-primary' : 'bg-surface-subtle text-muted'}`}>
                        {el.insurable ? 'تأميني' : 'غير تأميني'}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-ink-secondary">{el.formula}</td>
                  <td className="px-4 py-3 text-[11px] text-ink-secondary">{el.accountingAccount}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      el.active ? 'bg-success-soft text-success' : 'bg-surface-subtle text-muted'
                    }`}>
                      {el.active ? 'مفعل' : 'موقوف'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => runTest(el)} title="اختبار الحساب" className="p-1 rounded hover:bg-surface-hover text-primary">
                        <Play className="w-3.5 h-3.5" />
                      </button>
                      {canManage && (
                        <>
                          <button onClick={() => setEditing(el)} title="تعديل / تحديد معادلة" className="p-1 rounded hover:bg-surface-hover text-ink-secondary">
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {!el.approved && (
                            <button onClick={() => approveRule(el.id)} title="اعتماد القاعدة" className="p-1 rounded hover:bg-surface-hover text-success">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button onClick={() => toggleActive(el.id)} title={el.active ? 'إيقاف العنصر' : 'تفعيل العنصر'} className="p-1 rounded hover:bg-surface-hover text-warning">
                            <Power className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button onClick={() => setHistoryItem(el)} title="سجل التغييرات" className="p-1 rounded hover:bg-surface-hover text-muted">
                        <History className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
          <form onSubmit={handleSave} className="bg-surface rounded-2xl border border-line w-full max-w-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-ink">تعريف / تعديل عنصر راتب</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-muted hover:text-ink"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <input required value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} placeholder="كود العنصر (مثال: MEAL_ALW)" className="px-3 py-2 rounded-lg border border-line bg-surface" />
              <input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="اسم العنصر" className="px-3 py-2 rounded-lg border border-line bg-surface" />
              <select value={editing.type} onChange={(e) => setEditing({ ...editing, type: e.target.value as 'EARNING' | 'DEDUCTION' })} className="px-3 py-2 rounded-lg border border-line bg-surface">
                <option value="EARNING">استحقاق</option>
                <option value="DEDUCTION">استقطاع</option>
              </select>
              <select value={editing.nature} onChange={(e) => setEditing({ ...editing, nature: e.target.value as 'FIXED' | 'VARIABLE' })} className="px-3 py-2 rounded-lg border border-line bg-surface">
                <option value="FIXED">ثابت</option>
                <option value="VARIABLE">متغير</option>
              </select>
              <input value={editing.formula} onChange={(e) => setEditing({ ...editing, formula: e.target.value })} placeholder="المعادلة (مثال: BASIC * 0.1)" className="col-span-2 px-3 py-2 rounded-lg border border-line bg-surface font-mono" />
              <input value={editing.eligibleCategories} onChange={(e) => setEditing({ ...editing, eligibleCategories: e.target.value })} placeholder="الفئات المستحقة" className="px-3 py-2 rounded-lg border border-line bg-surface" />
              <input type="date" value={editing.effectiveDate} onChange={(e) => setEditing({ ...editing, effectiveDate: e.target.value })} className="px-3 py-2 rounded-lg border border-line bg-surface" />
              <input value={editing.accountingAccount} onChange={(e) => setEditing({ ...editing, accountingAccount: e.target.value })} placeholder="الحساب المحاسبي المقابل" className="col-span-2 px-3 py-2 rounded-lg border border-line bg-surface" />
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editing.taxable} onChange={(e) => setEditing({ ...editing, taxable: e.target.checked })} />
                <span>خاضع لضريبة كسب العمل</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={editing.insurable} onChange={(e) => setEditing({ ...editing, insurable: e.target.checked })} />
                <span>خاضع للتأمينات الاجتماعية</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg text-xs font-bold text-muted hover:bg-surface-hover">إلغاء</button>
              <button type="submit" className="px-4 py-2 rounded-lg text-xs font-bold bg-primary text-white hover:opacity-90">حفظ العنصر</button>
            </div>
          </form>
        </div>
      )}

      {/* Changelog Modal */}
      {historyItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-surface rounded-2xl border border-line w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-ink">سجل تغييرات: {historyItem.name}</h3>
              <button onClick={() => setHistoryItem(null)} className="text-muted hover:text-ink"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
              {historyItem.changelog.length === 0 ? (
                <p className="text-muted">لا توجد تغييرات مسجلة.</p>
              ) : historyItem.changelog.map((c, idx) => (
                <div key={idx} className="p-2.5 rounded-lg bg-surface-subtle border border-line">
                  <div className="flex justify-between font-bold text-ink">
                    <span>{c.user}</span>
                    <span className="text-muted">{c.date}</span>
                  </div>
                  <p className="text-ink-secondary mt-1">{c.note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
