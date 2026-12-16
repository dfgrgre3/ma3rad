import type { ModifierRule, TemperatureCode } from './types';

export const TEMPERATURE_CODES: TemperatureCode[] = ['HOT', 'ICED', 'EXTRA_HOT', 'ROOM'];
export const TEMPERATURE_LABELS: Record<TemperatureCode, string> = {
  HOT: 'ساخن (Hot)', ICED: 'مثلج (Iced)', EXTRA_HOT: 'ساخن جداً (Extra Hot)', ROOM: 'درجة حرارة الغرفة',
};
export function isTemperatureCode(value: unknown): value is TemperatureCode {
  return typeof value === 'string' && (TEMPERATURE_CODES as readonly string[]).includes(value);
}
/** Order-line modifier names that carry non-modifier choices. */
export const SIZE_PREFIX = 'الحجم: ';
export const TEMPERATURE_PREFIX = 'الحرارة: ';

export interface RuledOption { name: string; rules?: ModifierRule[] }

export function parseRules(json: string | null | undefined): ModifierRule[] {
  if (!json) return [];
  try {
    const raw = JSON.parse(json);
    if (!Array.isArray(raw)) return [];
    return raw.filter((r) => r && ['CONFLICT', 'REQUIRES', 'REQUIRES_SIZE'].includes(r.type)).map((r) => ({
      type: r.type,
      targetName: typeof r.targetName === 'string' ? r.targetName.trim() : undefined,
      sizeNames: Array.isArray(r.sizeNames) ? r.sizeNames.map((x: unknown) => String(x).trim()).filter(Boolean) : undefined,
    }));
  } catch { return []; }
}

/** Throws on malformed rules (used when saving). */
export function normalizeRules(rules: ModifierRule[] | undefined, ownName: string): ModifierRule[] {
  const out: ModifierRule[] = [];
  for (const r of rules ?? []) {
    if (r.type === 'REQUIRES_SIZE') {
      const sizeNames = (r.sizeNames ?? []).map((s) => s.trim()).filter(Boolean);
      if (sizeNames.length === 0) throw new Error(`قاعدة حجم الإضافة «${ownName}» تحتاج حجماً واحداً على الأقل.`);
      out.push({ type: 'REQUIRES_SIZE', sizeNames });
    } else if (r.type === 'CONFLICT' || r.type === 'REQUIRES') {
      const target = (r.targetName ?? '').trim();
      if (!target) throw new Error(`قاعدة الإضافة «${ownName}» تحتاج اسم الإضافة المرتبطة.`);
      if (target === ownName.trim()) throw new Error(`الإضافة «${ownName}» لا يمكن أن تشير إلى نفسها في قاعدة.`);
      out.push({ type: r.type, targetName: target });
    } else {
      throw new Error('نوع قاعدة الإضافة غير صالح.');
    }
  }
  return out;
}

/**
 * Violations among the selected options. `options` are the selected modifiers (with their rules),
 * `sizeName` the chosen size, `allOptions` every option of the item (to find reverse conflicts).
 */
export function ruleViolations(options: RuledOption[], sizeName: string | null, allOptions: RuledOption[] = options): string[] {
  const selected = new Set(options.map((o) => o.name));
  const out: string[] = [];
  for (const o of options) {
    for (const r of o.rules ?? []) {
      if (r.type === 'CONFLICT' && r.targetName && selected.has(r.targetName)) out.push(`«${o.name}» لا يجتمع مع «${r.targetName}».`);
      if (r.type === 'REQUIRES' && r.targetName && !selected.has(r.targetName)) out.push(`«${o.name}» يتطلب اختيار «${r.targetName}».`);
      if (r.type === 'REQUIRES_SIZE' && r.sizeNames?.length && !(sizeName && r.sizeNames.includes(sizeName))) {
        out.push(`«${o.name}» متاح فقط للحجم: ${r.sizeNames.join('، ')}.`);
      }
    }
  }
  // reverse direction: a non-selected option that conflicts with a selected one is reported once via the selected side
  void allOptions;
  return Array.from(new Set(out));
}

/** Why `candidate` cannot be picked now (given what is selected), or null. Used to disable chips in the POS. */
export function blockedReason(candidate: RuledOption, selected: RuledOption[], sizeName: string | null): string | null {
  for (const r of candidate.rules ?? []) {
    if (r.type === 'REQUIRES_SIZE' && r.sizeNames?.length && !(sizeName && r.sizeNames.includes(sizeName))) {
      return `متاح فقط للحجم: ${r.sizeNames.join('، ')}`;
    }
    if (r.type === 'CONFLICT' && r.targetName && selected.some((s) => s.name === r.targetName)) return `لا يجتمع مع «${r.targetName}»`;
    if (r.type === 'REQUIRES' && r.targetName && !selected.some((s) => s.name === r.targetName)) return `يتطلب اختيار «${r.targetName}» أولاً`;
  }
  for (const s of selected) {
    if (s.name === candidate.name) continue;
    if ((s.rules ?? []).some((r) => r.type === 'CONFLICT' && r.targetName === candidate.name)) return `لا يجتمع مع «${s.name}»`;
  }
  return null;
}
