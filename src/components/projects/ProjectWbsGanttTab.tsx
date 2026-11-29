import React, { useMemo, useState } from 'react';
import { Calendar, FolderTree, Plus } from 'lucide-react';
import type { ProjectTask } from '../../services/domains/projects/ProjectService';

interface Props {
  tasks: ProjectTask[];
  canUpdate: boolean;
  onCreateTask: (input: { title: string; startDate?: string; dueDate?: string; priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' }) => void;
}

const STATUS_COLOR: Record<string, string> = {
  TODO: 'bg-surface-sunken text-ink-secondary',
  IN_PROGRESS: 'bg-primary text-white',
  BLOCKED: 'bg-danger text-white',
  DONE: 'bg-success text-white',
  CANCELLED: 'bg-muted text-white',
};

export const ProjectWbsGanttTab: React.FC<Props> = ({ tasks, canUpdate, onCreateTask }) => {
  const [phaseName, setPhaseName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');

  const timeline = useMemo(() => {
    const dated = tasks.filter((t) => t.startDate || t.dueDate);
    if (dated.length === 0) {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).getTime();
      return { start, end, span: Math.max(end - start, 86400000) };
    }
    const times = dated.flatMap((t) => [
      t.startDate ? new Date(t.startDate).getTime() : new Date(t.dueDate!).getTime(),
      t.dueDate ? new Date(t.dueDate).getTime() : new Date(t.startDate!).getTime(),
    ]);
    const min = Math.min(...times);
    const max = Math.max(...times);
    return { start: min, end: max, span: Math.max(max - min, 86400000) };
  }, [tasks]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phaseName.trim()) return;
    onCreateTask({
      title: phaseName.trim(),
      startDate: startDate || undefined,
      dueDate: dueDate || undefined,
      priority: 'MEDIUM',
    });
    setPhaseName('');
    setStartDate('');
    setDueDate('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-extrabold text-ink">
          <FolderTree className="h-4 w-4 text-primary" />
          <span>هيكل تجزئة العمل (WBS) ومخطط Gantt الزمني</span>
        </div>
        <span className="text-[11px] text-muted">
          إجمالي العناصر: {tasks.length} · مكتمل: {tasks.filter((t) => t.status === 'DONE').length}
        </span>
      </div>

      {canUpdate && (
        <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-surface-muted p-2.5 sm:grid-cols-4">
          <input
            type="text"
            value={phaseName}
            onChange={(e) => setPhaseName(e.target.value)}
            placeholder="اسم المرحلة / النشاط (مثال: تجهيز الخامات)"
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs sm:col-span-2"
          />
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs"
            title="تاريخ البداية"
          />
          <div className="flex gap-1.5">
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs"
              title="تاريخ النهاية"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              إضافة
            </button>
          </div>
        </form>
      )}

      {tasks.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line py-8 text-center text-xs text-muted">
          لا توجد مراحل أو مهام مسجلة لعرض مخطط Gantt.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="w-56 px-3 py-2 font-bold">النشاط / المرحلة (WBS)</th>
                <th className="w-24 px-2 py-2 font-bold">البداية</th>
                <th className="w-24 px-2 py-2 font-bold">النهاية</th>
                <th className="w-16 px-2 py-2 font-bold">الإنجاز</th>
                <th className="min-w-[240px] px-3 py-2 font-bold">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    الجدول الزمني (Gantt)
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tasks.map((task, idx) => {
                const s = task.startDate ? new Date(task.startDate).getTime() : timeline.start;
                const e = task.dueDate ? new Date(task.dueDate).getTime() : Math.max(s + 86400000, timeline.start + timeline.span * 0.2);
                const leftPct = Math.max(0, Math.min(95, ((s - timeline.start) / timeline.span) * 100));
                const widthPct = Math.max(5, Math.min(100 - leftPct, ((Math.max(e, s) - s) / timeline.span) * 100));
                const barCls = STATUS_COLOR[task.status] || 'bg-primary text-white';

                return (
                  <tr key={task.id} className="hover:bg-surface-muted/40">
                    <td className="px-3 py-2 font-bold text-ink">
                      <span className="ml-1.5 font-mono text-[10px] text-muted">1.{idx + 1}</span>
                      {task.title}
                    </td>
                    <td className="px-2 py-2 font-mono text-[11px] text-muted">{task.startDate || '—'}</td>
                    <td className="px-2 py-2 font-mono text-[11px] text-muted">{task.dueDate || '—'}</td>
                    <td className="px-2 py-2 font-bold text-primary">{task.progress || 0}%</td>
                    <td className="px-3 py-2">
                      <div className="relative h-5 w-full rounded bg-surface-sunken">
                        <div
                          className={`absolute top-0.5 flex h-4 items-center justify-center rounded px-1 text-[10px] font-bold ${barCls}`}
                          style={{ right: `${leftPct}%`, width: `${widthPct}%` }}
                          title={`${task.title} (${task.progress || 0}%)`}
                        >
                          {widthPct > 14 ? `${task.progress || 0}%` : ''}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
