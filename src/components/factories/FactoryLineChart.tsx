import React from 'react';
import { fmtInt, shortDate } from './factoryFormat';

/**
 * رسم خطي خفيف (SVG) لاتجاهات المصانع بدون مكتبات خارجية.
 * يُستخدم في مركز القيادة وملف المصنع ولوحة المصنع.
 */
const CHART_W = 720;
const CHART_H = 170;
const CHART_PAD_X = 10;
const CHART_PAD_Y = 12;

export interface FactoryLineChartProps {
  values: number[];
  dates: string[];
  strokeVar: string;
  fillVar: string;
  ariaLabel: string;
  unit?: string;
  className?: string;
}

export const FactoryLineChart: React.FC<FactoryLineChartProps> = ({
  values,
  dates,
  strokeVar,
  fillVar,
  ariaLabel,
  unit,
  className = 'h-40 w-full overflow-visible',
}) => {
  if (values.length === 0) return null;

  const max = Math.max(1, ...values);
  const usableW = CHART_W - CHART_PAD_X * 2;
  const usableH = CHART_H - CHART_PAD_Y * 2;
  const stepX = values.length > 1 ? usableW / (values.length - 1) : 0;

  const points = values.map((value, index) => {
    const ratio = Math.max(0, Math.min(1, value / max));
    const x = CHART_PAD_X + index * stepX;
    const y = CHART_H - CHART_PAD_Y - ratio * usableH;
    return { x, y, value, date: dates[index] ?? '' };
  });

  const line = points
    .map((p, i) => (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1))
    .join(' ');
  const area =
    line +
    ' L' +
    points[points.length - 1].x.toFixed(1) +
    ',' +
    (CHART_H - CHART_PAD_Y) +
    ' L' +
    points[0].x.toFixed(1) +
    ',' +
    (CHART_H - CHART_PAD_Y) +
    ' Z';

  const gridRatios = [0, 0.5, 1];
  const lastIndex = points.length - 1;
  const labelIndexes = lastIndex > 0 ? [0, Math.floor(lastIndex / 2), lastIndex] : [0];

  return (
    <div dir="ltr" className="w-full">
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={'0 0 ' + CHART_W + ' ' + CHART_H}
        preserveAspectRatio="none"
        className={className}
      >
        {gridRatios.map((ratio) => (
          <line
            key={ratio}
            x1={CHART_PAD_X}
            x2={CHART_W - CHART_PAD_X}
            y1={CHART_H - CHART_PAD_Y - ratio * usableH}
            y2={CHART_H - CHART_PAD_Y - ratio * usableH}
            stroke="var(--cerami-border)"
            strokeDasharray="3 4"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <path d={area} fill={fillVar} fillOpacity={0.14} stroke="none" />
        <path
          d={line}
          fill="none"
          stroke={strokeVar}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {points.map((p, i) => (
          <circle
            key={p.date + '-' + i}
            cx={p.x}
            cy={p.y}
            r={1.8}
            fill={strokeVar}
            vectorEffect="non-scaling-stroke"
          >
            <title>{shortDate(p.date) + ': ' + fmtInt(p.value) + (unit ? ' ' + unit : '')}</title>
          </circle>
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between px-1 text-[10px] text-muted" dir="rtl">
        {labelIndexes.map((i) => (
          <span key={i}>{shortDate(points[i]?.date)}</span>
        ))}
        <span className="font-bold text-ink-secondary">الحد الأقصى {fmtInt(max)}</span>
      </div>
    </div>
  );
};

export default FactoryLineChart;
