import test from 'node:test';
import assert from 'node:assert/strict';
import { runWithApproval, ApprovalRequestedError, isApprovalRequired } from '../src/services/domains/platform/PlatformAdminApiClient/approvalFlow';

const required = Object.assign(new Error('APPROVAL_REQUIRED: x'), { status: 428 });
const core = (approved: any[], created: any[] = []) => ({
  request: async (req: any) => {
    if (req.method === 'GET') return approved;
    created.push(req.body);
    return { id: 'new1' };
  },
}) as any;

test('passes through when no approval is required', async () => {
  assert.equal(await runWithApproval(core([]), { opType: 'LICENSE_REVOKE', targetId: 'l1' }, async () => 'ok'), 'ok');
});

test('detects approval-required by status or message', () => {
  assert.ok(isApprovalRequired(required));
  assert.ok(isApprovalRequired({ status: 0, message: 'APPROVAL_REQUIRED: y' }));
  assert.ok(!isApprovalRequired(new Error('boom')));
});

test('retries with an approved request for the same operation and target, skipping unusable ones', async () => {
  const tried: Array<string | undefined> = [];
  const approved = [
    { id: 'a-old', opType: 'LICENSE_REVOKE', opPayload: { targetId: 'l1' }, createdAt: '2026-01-01' },
    { id: 'a-new', opType: 'LICENSE_REVOKE', opPayload: { targetId: 'l1' }, createdAt: '2026-02-01' },
    { id: 'other', opType: 'LICENSE_REVOKE', opPayload: { targetId: 'l9' }, createdAt: '2026-03-01' },
  ];
  const res = await runWithApproval(core(approved), { opType: 'LICENSE_REVOKE', targetId: 'l1' }, async (id) => {
    tried.push(id);
    if (!id || id === 'a-new') throw id ? new Error('used') : required;
    return 'done';
  });
  assert.equal(res, 'done');
  assert.deepEqual(tried, [undefined, 'a-new', 'a-old']);
});

test('files a request when none is usable, and reports it', async () => {
  const created: any[] = [];
  await assert.rejects(
    runWithApproval(core([], created), { opType: 'DEVICE_REVOKE', targetId: 'd1' }, async () => { throw required; }, () => true),
    (e: unknown) => e instanceof ApprovalRequestedError && (e as ApprovalRequestedError).approvalId === 'new1',
  );
  assert.deepEqual(created, [{ opType: 'DEVICE_REVOKE', opPayload: { targetId: 'd1' } }]);
});

test('rethrows the original error when the user declines to request', async () => {
  await assert.rejects(
    runWithApproval(core([]), { opType: 'DEVICE_REVOKE', targetId: 'd1' }, async () => { throw required; }, () => false),
    (e: unknown) => e === required,
  );
});
