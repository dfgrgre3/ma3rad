import { AuthService } from '../../../services/domains/auth/AuthService';
import type { UserRole } from '../../../types';

export const inputCls =
  'w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-ink text-xs focus:outline-none focus:ring-2 focus:ring-primary/30';

export interface UserForm {
  username: string;
  password: string;
  fullName: string;
  role: UserRole;
  phone: string;
  email: string;
  pinCode: string;
  pinMode: 'automatic' | 'custom';
}

export const emptyForm: UserForm = {
  username: '',
  password: '',
  fullName: '',
  role: 'CASHIER',
  phone: '',
  email: '',
  pinCode: '',
  pinMode: 'automatic',
};

export type DirectoryRow = ReturnType<AuthService['getUserDirectory']>[number];
