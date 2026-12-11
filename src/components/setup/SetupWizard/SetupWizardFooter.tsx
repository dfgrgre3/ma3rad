import React from 'react';
import { ArrowLeft, ArrowRight, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { STEPS } from './setupConstants';

interface SetupWizardFooterProps {
  step: number;
  canContinue: boolean;
  passwordValid: boolean;
  saving: boolean;
  draftSaveStatus: 'saving' | 'saved' | 'error';
  onPrevious: () => void;
  onNext: () => void;
  onFinish: () => void;
}

export const SetupWizardFooter: React.FC<SetupWizardFooterProps> = ({
  step,
  canContinue,
  passwordValid,
  saving,
  draftSaveStatus,
  onPrevious,
  onNext,
  onFinish,
}) => (
  <footer className="shrink-0 border-t border-line bg-surface-muted px-4 py-3 sm:px-6 sm:py-4">
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={`mb-2 flex items-center gap-1.5 text-xs font-semibold ${
        draftSaveStatus === 'error' ? 'text-danger' : 'text-ink-secondary'
      }`}
    >
      {draftSaveStatus === 'saving' ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : draftSaveStatus === 'saved' ? (
        <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {draftSaveStatus === 'saving'
        ? 'جارٍ حفظ التقدم…'
        : draftSaveStatus === 'saved'
          ? 'تم حفظ التقدم'
          : 'تعذر حفظ التقدم'}
    </div>
    <div className="flex items-center justify-between gap-2">
    <button
      type="button"
      onClick={onPrevious}
      disabled={step === 0 || saving}
      className="flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-ink-secondary transition hover:bg-surface-sunken disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:hover:bg-primary sm:flex-none sm:px-4 sm:text-sm"
    >
      <ArrowRight className="h-4 w-4" aria-hidden="true" /> السابق
    </button>
    <div className="flex flex-1 justify-end sm:flex-none">
      {step < STEPS.length - 1 ? (
        <button
          type="button"
          onClick={onNext}
          disabled={!canContinue || (step === 3 && !passwordValid)}
          className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white transition hover:bg-primary/85 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:w-auto sm:px-5 sm:text-sm"
        >
          التالي <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          onClick={onFinish}
          disabled={saving}
          className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-success px-4 py-2 text-xs font-bold text-white transition hover:bg-success/85 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success focus-visible:ring-offset-2 sm:w-auto sm:px-5 sm:text-sm"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          بدء الاستخدام
        </button>
      )}
    </div>
    </div>
  </footer>
);
