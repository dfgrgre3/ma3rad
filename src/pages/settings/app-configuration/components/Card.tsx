import React from 'react';

export const Card: React.FC<{ title?: string; description?: string; children: React.ReactNode; actions?: React.ReactNode }> = ({
  title, description, children, actions,
}) => (
  <section className="space-y-3 rounded-2xl border border-line bg-surface p-4 ">
    {(title || actions) && (
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          {title && <h3 className="text-sm font-extrabold text-ink ">{title}</h3>}
          {description && <p className="mt-1 text-[11px] leading-relaxed text-muted ">{description}</p>}
        </div>
        {actions}
      </div>
    )}
    {children}
  </section>
);
