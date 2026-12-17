import React, { Profiler } from 'react';
import ReactDOM from 'react-dom/client';
import App from './app/App';
// @ts-expect-error CSS is loaded by the bundler; no TypeScript module declaration is configured.
import './index.css';
import { reportSlowReactRender, startRendererPerformanceMonitoring } from './services/shared/rendererPerformanceMonitor';

startRendererPerformanceMonitoring();

function reportRendererError(kind: string, value: unknown): void {
  const error = value instanceof Error ? value : new Error(String(value));
  const report = window.ceramisys?.diagnostics?.reportError;
  if (!report) {
    console.error(`[${kind}]`, error);
    return;
  }
  const pendingReport = report({ kind, message: error.message, stack: error.stack });
  void pendingReport.catch((reportError) => {
    console.error('Could not persist renderer error:', reportError);
  });
}

window.addEventListener('error', (event) => {
  reportRendererError('window-error', event.error || event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  reportRendererError('unhandled-rejection', event.reason);
});

// Consumer for performanceMonitor alerts (previously dispatched with no
// listener): warn always, persist only critical breaches to diagnostics.
window.addEventListener('performance-alert', (event) => {
  const alert = (event as CustomEvent).detail as
    | { severity?: string; metric?: string; value?: number; threshold?: number; message?: string }
    | undefined;
  if (!alert) return;
  console.warn(
    `[performance-alert] ${alert.severity ?? 'info'} ${alert.metric ?? ''} value=${alert.value} threshold=${alert.threshold} — ${alert.message ?? ''}`
  );
  if (alert.severity === 'critical') {
    reportRendererError(
      'performance-alert',
      new Error(`Critical performance threshold breach: ${alert.metric} = ${alert.value} (threshold ${alert.threshold})`)
    );
  }
});

const app = (
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  import.meta.env.DEV
    ? <Profiler id="CeramiSys" onRender={reportSlowReactRender}>{app}</Profiler>
    : app,
);
