import React, { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { QmsServices } from '../QualityHubPage';
import type { InspectionPlan, PlanCharacteristic } from '../../../../services/domains/operations/QmsService';
import { capability, imr, westernElectric, xbarR } from '../../../../services/domains/manufacturing/ManufacturingService/spc';

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

const fmt = (n: number | null | undefined, d = 3) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toFixed(d));
const RULE_LABEL: Record<number, string> = {
  1: 'نقطة خارج 3σ',
  2: '2 من 3 نقاط خارج 2σ',
  3: '4 من 5 نقاط خارج 1σ',
  4: '8 نقاط متتالية في جهة واحدة',
};

export const SpcTab: React.FC<Props> = ({ services, refreshKey }) => {
  const { qms } = services;
  const [plans, setPlans] = useState<InspectionPlan[]>([]);
  const [charId, setCharId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [subgroup, setSubgroup] = useState(1);
  const [readings, setReadings] = useState<Array<{ id: string; value: number; createdAt: string }>>([]);

  useEffect(() => {
    try { setPlans(qms.getPlans()); } catch { setPlans([]); }
  }, [qms, refreshKey]);

  const chars = useMemo(
    () => plans.flatMap((p) => (p.characteristics || []).map((c: PlanCharacteristic) => ({ ...c, planCode: p.code, itemName: p.itemName }))),
    [plans]
  );
  const selected = chars.find((c) => c.id === charId) || null;

  useEffect(() => {
    if (!charId) { setReadings([]); return; }
    try { setReadings(qms.getCharacteristicReadings(charId, from || undefined, to || undefined)); } catch { setReadings([]); }
  }, [qms, charId, from, to, refreshKey]);

  const analysis = useMemo(() => {
    const values = readings.map((r) => r.value);
    try {
      if (subgroup >= 2) {
        const groups: number[][] = [];
        for (let i = 0; i + subgroup <= values.length; i += subgroup) groups.push(values.slice(i, i + subgroup));
        if (groups.length < 2) return { error: 'عدد القياسات غير كافٍ لتكوين مجموعتين فرعيتين على الأقل.' };
        const r = xbarR(groups);
        const sigma = (r.xbarLimits.ucl - r.xbarLimits.cl) / 3;
        return {
          series: r.xbar, limits: r.xbarLimits, sigma, secondary: { name: 'المدى R', data: r.ranges, limits: r.rLimits },
          cap: capability(values.slice(0, groups.length * subgroup), r.sigmaWithin, selected?.specMin ?? null, selected?.specMax ?? null),
          violations: westernElectric(r.xbar, r.xbarLimits.cl, sigma),
        };
      }
      if (values.length < 2) return { error: 'يلزم قياسان على الأقل لرسم خريطة التحكم.' };
      const r = imr(values);
      const sigma = r.sigmaWithin;
      return {
        series: values, limits: r.iLimits, sigma, secondary: { name: 'المدى المتحرك MR', data: r.movingRanges, limits: r.mrLimits },
        cap: capability(values, r.sigmaWithin, selected?.specMin ?? null, selected?.specMax ?? null),
        violations: westernElectric(values, r.iLimits.cl, sigma),
      };
    } catch (e: any) {
      return { error: e?.message || 'تعذر الحساب.' };
    }
  }, [readings, subgroup, selected]);

  const ok = analysis && !('error' in analysis) ? analysis : null;
  const violIdx = new Map<number, number[]>();
  ok?.violations.forEach((v) => violIdx.set(v.index, [...(violIdx.get(v.index) || []), v.rule]));
  const data = ok ? ok.series.map((v, i) => ({ i: i + 1, v, bad: violIdx.has(i) })) : [];

  const Dot = (p: any) => {
    const { cx, cy, payload } = p;
    if (cx == null || cy == null) return <g />;
    return <circle cx={cx} cy={cy} r={payload.bad ? 6 : 3} fill={payload.bad ? '#dc2626' : '#2563eb'} stroke="#fff" strokeWidth={1} />;
  };

  return (
    <div className="space-y-4" dir="rtl">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <label className="text-sm">
          <span className="mb-1 block text-ink-secondary">الخاصية</span>
          <select className="w-full rounded border border-line bg-surface p-2" value={charId} onChange={(e) => setCharId(e.target.value)}>
            <option value="">— اختر خاصية —</option>
            {chars.map((c) => <option key={c.id} value={c.id}>{c.planCode} · {c.itemName} · {c.name}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-ink-secondary">من تاريخ</span>
          <input type="date" className="w-full rounded border border-line bg-surface p-2" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-ink-secondary">إلى تاريخ</span>
          <input type="date" className="w-full rounded border border-line bg-surface p-2" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-ink-secondary">حجم المجموعة الفرعية (1 = قياسات فردية I-MR)</span>
          <select className="w-full rounded border border-line bg-surface p-2" value={subgroup} onChange={(e) => setSubgroup(Number(e.target.value))}>
            <option value={1}>1 (I-MR)</option>
            {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} (X̄-R)</option>)}
          </select>
        </label>
      </div>

      {!charId && <div className="rounded border border-line p-6 text-center text-ink-secondary">اختر خاصية من خطة فحص لعرض خريطة التحكم.</div>}
      {charId && readings.length === 0 && <div className="rounded border border-line p-6 text-center text-ink-secondary">لا توجد قياسات مسجلة لهذه الخاصية في الفترة المحددة.</div>}
      {charId && readings.length > 0 && analysis && 'error' in analysis && <div className="rounded bg-warning-soft p-3 text-warning">{analysis.error}</div>}

      {ok && (
        <>
          <div className="rounded border border-line bg-surface p-3">
            <div className="mb-2 text-sm font-semibold">{subgroup >= 2 ? 'خريطة X̄' : 'خريطة القياسات الفردية I'} ({readings.length} قياس)</div>
            <div dir="ltr" style={{ height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="i" />
                  <YAxis domain={['auto', 'auto']} />
                  <Tooltip />
                  <ReferenceLine y={ok.limits.ucl} stroke="#dc2626" strokeDasharray="5 3" label={`UCL ${fmt(ok.limits.ucl)}`} />
                  <ReferenceLine y={ok.limits.cl} stroke="#16a34a" label={`CL ${fmt(ok.limits.cl)}`} />
                  <ReferenceLine y={ok.limits.lcl} stroke="#dc2626" strokeDasharray="5 3" label={`LCL ${fmt(ok.limits.lcl)}`} />
                  <Line type="linear" dataKey="v" stroke="#2563eb" dot={<Dot />} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded border border-line bg-surface p-3">
            <div className="mb-2 text-sm font-semibold">{ok.secondary.name}</div>
            <div dir="ltr" style={{ height: 180 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={ok.secondary.data.map((v, i) => ({ i: i + 1, v }))}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="i" />
                  <YAxis domain={[0, 'auto']} />
                  <Tooltip />
                  <ReferenceLine y={ok.secondary.limits.ucl} stroke="#dc2626" strokeDasharray="5 3" />
                  <ReferenceLine y={ok.secondary.limits.cl} stroke="#16a34a" />
                  <Line type="linear" dataKey="v" stroke="#7c3aed" isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded border border-line bg-surface p-3">
              <div className="mb-2 text-sm font-semibold">قدرة العملية</div>
              <table className="w-full text-sm">
                <tbody>
                  <tr><td className="py-1 text-ink-secondary">حدود المواصفة (LSL / USL)</td><td>{fmt(selected?.specMin, 3)} / {fmt(selected?.specMax, 3)}</td></tr>
                  <tr><td className="py-1 text-ink-secondary">المتوسط</td><td>{fmt(ok.cap.mean)}</td></tr>
                  <tr><td className="py-1 text-ink-secondary">σ داخلي / σ كلي</td><td>{fmt(ok.cap.sigmaWithin)} / {fmt(ok.cap.sigmaOverall)}</td></tr>
                  <tr><td className="py-1 text-ink-secondary">Cp</td><td>{fmt(ok.cap.cp, 2)}</td></tr>
                  <tr><td className="py-1 text-ink-secondary">Cpk</td><td className={ok.cap.cpk !== null && ok.cap.cpk < 1.33 ? 'text-danger' : ''}>{fmt(ok.cap.cpk, 2)}</td></tr>
                  <tr><td className="py-1 text-ink-secondary">Pp</td><td>{fmt(ok.cap.pp, 2)}</td></tr>
                  <tr><td className="py-1 text-ink-secondary">Ppk</td><td>{fmt(ok.cap.ppk, 2)}</td></tr>
                </tbody>
              </table>
            </div>
            <div className="rounded border border-line bg-surface p-3">
              <div className="mb-2 text-sm font-semibold">مخالفات قواعد Western Electric ({ok.violations.length})</div>
              {ok.violations.length === 0 ? (
                <div className="text-sm text-success">العملية تحت السيطرة الإحصائية — لا توجد مخالفات.</div>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-auto text-sm">
                  {ok.violations.map((v, k) => (
                    <li key={k} className="text-danger">النقطة {v.index + 1}: القاعدة {v.rule} — {RULE_LABEL[v.rule]}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
