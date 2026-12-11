import React from 'react';

interface RequiredSectionNoticeProps {
  title: string;
  description?: string;
}

export const RequiredSectionNotice: React.FC<RequiredSectionNoticeProps> = ({ title, description }) => (
  <div className="rounded-xl border border-accent-border bg-accent-soft px-3 py-2.5 text-ink dark:bg-primary/30">
    <p className="text-xs font-bold text-success">مطلوب قبل الدخول: {title}</p>
    <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">
      {description || 'أكمل هذا الإعداد للمتابعة؛ ويمكنك تغيير هذه الإعدادات بعد تسجيل الدخول.'}
    </p>
  </div>
);
