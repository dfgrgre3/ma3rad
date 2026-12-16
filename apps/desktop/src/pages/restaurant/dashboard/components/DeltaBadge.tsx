import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

export const DeltaBadge: React.FC<{ pct: number | null | undefined }> = ({ pct }) => {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return <span className="text-[10px] text-muted">لا توجد فترة سابقة للمقارنة</span>;
  }
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-extrabold ${up ? 'text-success' : 'text-danger'}`}>
      {up ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
      {Math.abs(pct).toLocaleString('ar-EG', { maximumFractionDigits: 1 })}% عن الفترة السابقة
    </span>
  );
};
