import type { SetupOptions } from './setupTypes';

export const PRE_AUTH_REQUIRED_SECTIONS = [
  { key: 'company', label: 'بيانات المنشأة', step: 0 },
  { key: 'branch', label: 'الفرع والمخزن الافتراضيان', step: 1 },
  { key: 'modules', label: 'النشاط والوحدات', step: 2 },
  { key: 'accounting', label: 'الإعدادات المالية', step: 3 },
  { key: 'inventory', label: 'إعدادات المخزون', step: 3 },
  { key: 'users', label: 'بيانات حساب المدير', step: 3 },
] as const;

export function normalizeSetupOptions(options: SetupOptions, preAuthFirstRun: boolean): SetupOptions {
  if (!preAuthFirstRun) return options;
  return {
    ...options,
    company: true,
    branch: true,
    modules: true,
    accounting: true,
    inventory: true,
    users: true,
  };
}

export function getMissingPreAuthSections(
  options: SetupOptions,
  preAuthFirstRun: boolean,
) {
  if (!preAuthFirstRun) return [];
  return PRE_AUTH_REQUIRED_SECTIONS.filter(({ key }) => !options[key]);
}
