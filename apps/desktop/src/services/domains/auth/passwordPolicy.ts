// Desktop adapter: the pure rules live in @ceramisys/domain; this file only
// owns the localStorage read (infrastructure) and re-exports the domain API
// so existing imports keep working unchanged.
import {
  DEFAULT_PASSWORD_POLICY,
  parsePasswordPolicyFromSecurityConfig,
  type PasswordPolicy,
} from '@ceramisys/domain';

export { DEFAULT_PASSWORD_POLICY };
export type { PasswordPolicy };

export function getConfiguredPasswordPolicy(): PasswordPolicy {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_PASSWORD_POLICY };

  let serialized: string | null;
  try {
    serialized = localStorage.getItem('security_config');
  } catch (error) {
    throw new Error(`تعذر قراءة سياسة كلمة المرور: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!serialized) return { ...DEFAULT_PASSWORD_POLICY };

  return parsePasswordPolicyFromSecurityConfig(serialized);
}
