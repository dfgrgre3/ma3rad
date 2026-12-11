import React from 'react';
import { labelCls } from '../appConfigHelpers';

export const Field: React.FC<{ label: string; children: React.ReactNode; full?: boolean }> = ({ label, children, full }) => (
  <div className={full ? 'sm:col-span-2' : undefined}>
    <span className={labelCls}>{label}</span>
    {children}
  </div>
);
