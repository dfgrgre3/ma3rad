import React from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';

interface HealthAlert {
  id: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO' | string;
  title: string;
  description: string;
  link?: string;
}

interface HealthAlertsSectionProps {
  alerts: HealthAlert[];
  filteredAlerts: HealthAlert[];
  alertFilter: 'ALL' | 'CRITICAL' | 'WARNING' | 'INFO';
  setAlertFilter: (f: 'ALL' | 'CRITICAL' | 'WARNING' | 'INFO') => void;
}

export const HealthAlertsSection: React.FC<HealthAlertsSectionProps> = ({
  alerts,
  filteredAlerts,
  alertFilter,
  setAlertFilter,
}) => {
  return (
    <section className="rounded-xl border border-line-strong bg-primary/80 shadow-sm overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line-strong px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-danger/10 text-danger">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-muted">تنبيهات وأعطال المنصة التقنية</h3>
            <p className="text-xs text-muted">
              {alerts.length === 0
                ? 'لا توجد تنبيهات نشطة — النظام يعمل بكامل الاستقرار.'
                : `${alerts.length} تنبيه مسجل ومصنف بحسب الخطورة.`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-line-strong bg-primary/60 p-1">
          <button
            onClick={() => setAlertFilter('ALL')}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
              alertFilter === 'ALL' ? 'bg-primary text-white shadow-xs' : 'text-muted hover:text-muted'
            }`}
          >
            الكل ({alerts.length})
          </button>
          <button
            onClick={() => setAlertFilter('CRITICAL')}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
              alertFilter === 'CRITICAL' ? 'bg-danger/60 text-danger border border-danger/50' : 'text-muted hover:text-muted'
            }`}
          >
            حرج ({alerts.filter((a) => a.severity === 'CRITICAL').length})
          </button>
          <button
            onClick={() => setAlertFilter('WARNING')}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
              alertFilter === 'WARNING' ? 'bg-warning/60 text-warning border border-warning/50' : 'text-muted hover:text-muted'
            }`}
          >
            تحذير ({alerts.filter((a) => a.severity === 'WARNING').length})
          </button>
          <button
            onClick={() => setAlertFilter('INFO')}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors ${
              alertFilter === 'INFO' ? 'bg-primary/60 text-primary border border-primary/50' : 'text-muted hover:text-muted'
            }`}
          >
            معلومات ({alerts.filter((a) => a.severity === 'INFO').length})
          </button>
        </div>
      </header>

      {filteredAlerts.length === 0 ? (
        <div className="flex items-center gap-3 px-5 py-6 text-sm font-semibold text-success">
          <CheckCircle2 className="h-5 w-5" />
          <span>لا توجد تنبيهات مسجلة تحت هذا التصنيف — جميع المؤشرات التقنية طبيعية.</span>
        </div>
      ) : (
        <ul className="divide-y divide-primary/80">
          {filteredAlerts.map((alert) => (
            <li
              key={alert.id}
              className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-primary/30 transition-colors"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-black ${
                    alert.severity === 'CRITICAL'
                      ? 'bg-danger/20 text-danger border border-danger/30'
                      : alert.severity === 'WARNING'
                      ? 'bg-warning/20 text-warning border border-warning/30'
                      : 'bg-primary/20 text-primary border border-primary/30'
                  }`}
                >
                  {alert.severity === 'CRITICAL'
                    ? 'حرج'
                    : alert.severity === 'WARNING'
                    ? 'تحذير'
                    : 'معلومة'}
                </span>
                <div>
                  <p className="text-xs font-bold text-muted">{alert.title}</p>
                  <p className="text-[11px] text-muted mt-0.5">{alert.description}</p>
                </div>
              </div>

              {alert.link && (
                <a
                  href={alert.link}
                  className="inline-flex items-center gap-1 text-xs font-bold text-success hover:text-success shrink-0"
                >
                  <span>معالجة</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
