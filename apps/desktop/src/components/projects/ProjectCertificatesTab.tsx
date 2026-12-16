import React, { useEffect, useMemo, useState } from 'react';
import { FileCheck2, Plus, TrendingUp } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../database/repositories/databaseManager';
import type { ProjectBudgetSummary } from '../../services/domains/projects/ProjectService';
import type { ProjectExecutionSummary } from '../../services/domains/projects/ProjectExecutionService';

interface CertificateItem {
  id: string;
  number: string;
  title: string;
  completionPct: number;
  amount: number;
  date: string;
  status: 'DRAFT' | 'APPROVED' | 'PAID';
}

interface Props {
  budgetSummary: ProjectBudgetSummary | null;
  execution?: ProjectExecutionSummary | null;
  canUpdate: boolean;
}

const fmt = (n: number) =>
  new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(Math.round(n)) + ' ج';

export const ProjectCertificatesTab: React.FC<Props> = ({ budgetSummary, execution, canUpdate }) => {
  const db = useMemo(() => DatabaseManager.getInstance(), []);
  const [certs, setCerts] = useState<CertificateItem[]>([]);
  const [form, setForm] = useState({ title: '', completionPct: '', amount: '' });

  useEffect(() => {
    try {
      db.run(`
        CREATE TABLE IF NOT EXISTS project_certificates (
          id TEXT PRIMARY KEY,
          number TEXT NOT NULL,
          title TEXT NOT NULL,
          completion_pct REAL NOT NULL DEFAULT 0,
          amount REAL NOT NULL DEFAULT 0,
          cert_date TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'DRAFT',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )
      `);
      setCerts(
        db.query<CertificateItem>(`
          SELECT id, number, title, completion_pct AS completionPct, amount, cert_date AS date, status
          FROM project_certificates
          ORDER BY created_at DESC
        `)
      );
    } catch {
      setCerts([]);
    }
  }, [db]);

  const approvedBudget = budgetSummary?.plannedTotal ?? 0;
  const actualCost = budgetSummary?.actualTotal ?? 0;
  const variance = approvedBudget - actualCost;
  const totalBilled = certs.reduce((s, c) => s + c.amount, 0);
  const avgCompletion = certs.length > 0 ? Math.max(...certs.map((c) => c.completionPct)) : 0;
  const fallbackEac = avgCompletion > 0 ? Math.round((actualCost / avgCompletion) * 100) : approvedBudget;
  const eac = execution?.estimateAtCompletion ?? fallbackEac;

  const addCert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.amount) return;
    const id = uuidv4();
    const number = `CERT-${String(certs.length + 1).padStart(3, '0')}`;
    const completionPct = Math.min(100, Math.max(0, Number(form.completionPct) || 0));
    const amount = Number(form.amount) || 0;
    const date = new Date().toISOString().slice(0, 10);
    db.run(
      `INSERT INTO project_certificates (id, number, title, completion_pct, amount, cert_date, status)
       VALUES (?, ?, ?, ?, ?, ?, 'DRAFT')`,
      [id, number, form.title.trim(), completionPct, amount, date]
    );
    setCerts((prev) => [
      { id, number, title: form.title.trim(), completionPct, amount, date, status: 'DRAFT' },
      ...prev,
    ]);
    setForm({ title: '', completionPct: '', amount: '' });
  };

  return (
    <div className="space-y-4">
      {/* Financial & EAC Summary */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="text-[11px] text-muted">الميزانية المعتمدة</div>
          <div className="mt-1 text-sm font-black text-ink">{fmt(approvedBudget)}</div>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="text-[11px] text-muted">التكلفة الفعلية</div>
          <div className="mt-1 text-sm font-black text-warning">{fmt(actualCost)}</div>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="text-[11px] text-muted">التكلفة المتوقعة عند الإتمام (EAC)</div>
          <div className="mt-1 flex items-center gap-1 text-sm font-black text-primary">
            <TrendingUp className="h-3.5 w-3.5" />
            {fmt(eac)}
          </div>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="text-[11px] text-muted">انحراف التكلفة</div>
          <div className={`mt-1 text-sm font-black ${variance >= 0 ? 'text-success' : 'text-danger'}`}>
            {fmt(variance)}
          </div>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="text-[11px] text-muted">المستخلصات المفوترة</div>
          <div className="mt-1 text-sm font-black text-success">{fmt(totalBilled)}</div>
        </div>
      </div>

      {/* Add Certificate */}
      {canUpdate && (
        <form onSubmit={addCert} className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-surface-muted p-2.5 sm:grid-cols-4">
          <input
            type="text"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="بيان المستخلص (مثال: مستخلص رقم 1 - أعمال الخرسانة)"
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs sm:col-span-2"
          />
          <input
            type="number"
            min={0}
            max={100}
            value={form.completionPct}
            onChange={(e) => setForm((f) => ({ ...f, completionPct: e.target.value }))}
            placeholder="نسبة الإنجاز %"
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs"
          />
          <div className="flex gap-1.5">
            <input
              type="number"
              min={0}
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              placeholder="القيمة"
              className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              مستخلص
            </button>
          </div>
        </form>
      )}

      {/* Certificates Table */}
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم المستخلص</th>
              <th className="px-3 py-2 font-bold">البيان</th>
              <th className="px-3 py-2 font-bold">نسبة الإنجاز</th>
              <th className="px-3 py-2 font-bold">القيمة</th>
              <th className="px-3 py-2 font-bold">التاريخ</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {certs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-muted">
                  <FileCheck2 className="mx-auto mb-1 h-5 w-5 opacity-50" />
                  لا توجد مستخلصات مسجلة بعد.
                </td>
              </tr>
            ) : (
              certs.map((c) => (
                <tr key={c.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono font-bold text-primary">{c.number}</td>
                  <td className="px-3 py-2 font-bold text-ink">{c.title}</td>
                  <td className="px-3 py-2 font-bold">{c.completionPct}%</td>
                  <td className="px-3 py-2 font-bold text-success">{fmt(c.amount)}</td>
                  <td className="px-3 py-2 font-mono text-muted">{c.date}</td>
                  <td className="px-3 py-2">
                    <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">
                      {c.status === 'DRAFT' ? 'مسودة' : c.status === 'APPROVED' ? 'معتمد' : 'مدفوع'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
