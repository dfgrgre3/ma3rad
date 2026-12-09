import { AuthService } from './AuthService';
import type { User } from '../../../types';

type CreateInput = Parameters<AuthService['createUser']>[0];
type UpdatePatch = Parameters<AuthService['updateUser']>[1];

/**
 * User administration as the Host executes it. Login PINs are encrypted with a device-bound key,
 * so a client sends the plain PIN (over the LAN's HTTPS) and the Host encrypts it with its own key.
 * On a standalone/Host device the same wrapper runs locally.
 */
export const userAdminHostOps = {
  async createUser(user: CreateInput, actor?: User | null): Promise<User> {
    const auth = new AuthService();
    const pinCiphertext = user.pinCode ? await auth.encryptLoginPin(user.pinCode) : undefined;
    return auth.createUser({ ...user, pinCiphertext }, undefined, actor);
  },
  async updateUser(id: string, patch: UpdatePatch, actor?: User | null): Promise<User> {
    const auth = new AuthService();
    const pinCiphertext = patch.pinCode ? await auth.encryptLoginPin(patch.pinCode) : undefined;
    return auth.updateUser(id, { ...patch, pinCiphertext }, actor);
  },
};
