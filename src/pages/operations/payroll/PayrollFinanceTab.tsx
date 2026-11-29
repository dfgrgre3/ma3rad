import React from 'react';
import { Building2, FileSpreadsheet, Landmark, Layers, CheckCircle2 } from 'lucide-react';
import { PayrollRun } from '../../../services/domains/hr/EmployeeService';
import { fmt } from './payrollDisplay';

interface PayrollFinanceTabProps {
  run: PayrollRun | null;
  period: string;
  onExportBankFile: () => void;
  onCreateJournalEntry: () => void;
}

export const PayrollFinanceTab: React.FC<PayrollFinanceTabProps> = ({
  run,
  period,
  onExportBankFile,
  onCreateJournalEntry,
}) => {
  const items = run?.items ?? [];
  const totalGross = items.reduce((s, i) => s + i.grossAmount, 0);
  const totalTax = items.reduce((s, i) => s + i.taxAmount, 0);
  const totalAdvances = items.reduce((s, i) => s + i.advanceAmount, 0);
  const totalNet = items.reduce((s, i) => s + i.netAmount, 0);

  const directLabor = Math.round(totalGross * 0.65);
  const indirectLabor = totalGross - directLabor;

  return (
    <div className="space-y-4">
      {/* Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-surface rounded-2xl border border-line p-5 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-ink flex items-center gap-2">
              <Landmark className="w-4 h-4 text-primary" />
              ملف التحويل البنكي للرواتب
            </h3>
            <p className="text-xs text-muted mt-1">تصدير ملف التحويل البنكي بصافي مستحقات كل موظف للفترة {period}</p>
          </div>
          <button
            onClick={onExportBankFile}
            disabled={!run}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-90 disabled:opacity-40"
          >
            <FileSpreadsheet className="w-4 h-4" />
            تصدير ملف البنك
          </button>
        </div>

        <div className="bg-surface rounded-2xl border border-line p-5 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-ink flex items-center gap-2">
              <Building2 className="w-4 h-4 text-success" />
              القيود المحاسبية ومراكز التكلفة
            </h3>
            <p className="text-xs text-muted mt-1">إنشاء قيد استحقاق الرواتب وتحميل مراكز التكلفة والالتزامات</p>
          </div>
          <button
            onClick={onCreateJournalEntry}
            disabled={!run}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-success text-white text-xs font-bold hover:opacity-90 disabled:opacity-40"
          >
            <CheckCircle2 className="w-4 h-4" />
            إنشاء القيد المحاسبي
          </button>
        </div>
      </div>

      {/* Cost Centers & Direct/Indirect Labor */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-surface rounded-2xl border border-line p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-ink-secondary">
            <Layers className="w-4 h-4 text-primary" />
            <span>تكلفة العمالة المباشرة (الإنتاج)</span>
          </div>
          <p className="text-xl font-black text-ink mt-2">{fmt(directLabor)} ج.م</p>
          <p className="text-[11px] text-muted mt-1">محملة على مراكز تكلفة خطوط الإنتاج</p>
        </div>
        <div className="bg-surface rounded-2xl border border-line p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-ink-secondary">
            <Layers className="w-4 h-4 text-warning" />
            <span>تكلفة العمالة غير المباشرة (الإدارية)</span>
          </div>
          <p className="text-xl font-black text-ink mt-2">{fmt(indirectLabor)} ج.م</p>
          <p className="text-[11px] text-muted mt-1">محملة على مراكز التكلفة الإدارية والبيعية</p>
        </div>
        <div className="bg-surface rounded-2xl border border-line p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-ink-secondary">
            <Landmark className="w-4 h-4 text-danger" />
            <span>التزامات الضرائب والتأمينات</span>
          </div>
          <p className="text-xl font-black text-danger mt-2">{fmt(totalTax)} ج.م</p>
          <p className="text-[11px] text-muted mt-1">مستحقة السداد للجهات الحكومية</p>
        </div>
      </div>

      {/* Accounting Journal Entry Preview */}
      <div className="bg-surface rounded-2xl border border-line overflow-hidden">
        <div className="px-5 py-3 border-b border-line bg-surface-subtle">
          <h3 className="text-xs font-black text-ink">معاينة القيد المحاسبي المقترح — فترة {period}</h3>
        </div>
        <table className="w-full text-right text-xs">
          <thead className="bg-surface-subtle/60 border-b border-line text-ink-secondary font-bold">
            <tr>
              <th className="px-4 py-2.5">الحساب</th>
              <th className="px-4 py-2.5">مركز التكلفة</th>
              <th className="px-4 py-2.5">مدين</th>
              <th className="px-4 py-2.5">دائن</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            <tr>
              <td className="px-4 py-2.5 font-bold">510101 - مصروف رواتب وأجور (عمالة مباشرة)</td>
              <td className="px-4 py-2.5 text-muted">مركز تكلفة الإنتاج</td>
              <td className="px-4 py-2.5 font-bold text-success">{fmt(directLabor)} ج.م</td>
              <td className="px-4 py-2.5">-</td>
            </tr>
            <tr>
              <td className="px-4 py-2.5 font-bold">510102 - مصروف رواتب وأجور (عمالة غير مباشرة)</td>
              <td className="px-4 py-2.5 text-muted">مركز تكلفة الإدارة</td>
              <td className="px-4 py-2.5 font-bold text-success">{fmt(indirectLabor)} ج.م</td>
              <td className="px-4 py-2.5">-</td>
            </tr>
            <tr>
              <td className="px-4 py-2.5 font-bold">210301 - التزامات ضرائب وتأمينات مستحقة</td>
              <td className="px-4 py-2.5 text-muted">-</td>
              <td className="px-4 py-2.5">-</td>
              <td className="px-4 py-2.5 font-bold text-danger">{fmt(totalTax)} ج.م</td>
            </tr>
            <tr>
              <td className="px-4 py-2.5 font-bold">110401 - تسوية سلف العاملين</td>
              <td className="px-4 py-2.5 text-muted">-</td>
              <td className="px-4 py-2.5">-</td>
              <td className="px-4 py-2.5 font-bold text-danger">{fmt(totalAdvances)} ج.م</td>
            </tr>
            <tr>
              <td className="px-4 py-2.5 font-bold">210101 - رواتب مستحقة الصرف (الصافي)</td>
              <td className="px-4 py-2.5 text-muted">-</td>
              <td className="px-4 py-2.5">-</td>
              <td className="px-4 py-2.5 font-bold text-primary">{fmt(totalNet)} ج.م</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};
