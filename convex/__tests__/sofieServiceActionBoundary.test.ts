import { afterEach, expect, it, vi } from 'vitest';
import { getFunctionName } from 'convex/server';

const transport = vi.hoisted(() => vi.fn());
const confirmation = vi.hoisted(() => vi.fn());
vi.mock('../lib/installedSofieTransport', () => ({ authenticateInstalledSofieCommand: transport }));
vi.mock('../lib/sofieConfirmationCrypto', () => ({ authenticateSofieConfirmationSubmission: confirmation }));
vi.mock('../lib/executionPermitCrypto', () => ({ signConfiguredPermitDocument: (value: unknown) => ({ kind: 'signed-fixture', value }) }));

import { readControl, issue } from '../sofieExecutionPermits';
import { confirmPlan } from '../sofieConfirmations';

const handler = (fn: unknown) => (fn as { _handler: (ctx: any, args: any) => Promise<any> })._handler;
const packet = { envelope: {}, payloadJson: '{}' };
afterEach(() => vi.resetAllMocks());

it('keeps a verified installed service call independent of a Clerk session', async () => {
  transport.mockResolvedValue(undefined);
  const getUserIdentity = vi.fn().mockRejectedValue(Error('CLERK_MUST_NOT_BE_USED'));
  const runMutation = vi.fn().mockResolvedValue({ status: 'NO_CONTROL' });
  await expect(handler(readControl)({ auth: { getUserIdentity }, runMutation }, packet))
    .resolves.toEqual({ status: 'NO_CONTROL' });
  expect(transport).toHaveBeenCalledWith(packet, 'enterprise.readPermitControl');
  expect(getUserIdentity).not.toHaveBeenCalled();
  expect(runMutation).toHaveBeenCalledTimes(1);
  expect(getFunctionName(runMutation.mock.calls[0][0])).toBe('sofieExecutionPermitState:pendingControl');
  expect(runMutation.mock.calls[0][1]).toBe(packet);
});

it('refuses an invalid installed signature before any transaction', async () => {
  transport.mockRejectedValue(Error('SIGNATURE_INVALID'));
  const runMutation = vi.fn();
  await expect(handler(readControl)({ runMutation }, packet)).rejects.toThrow('SIGNATURE_INVALID');
  expect(runMutation).not.toHaveBeenCalled();
});

it('still refuses an anonymous owner-only permit request', async () => {
  const runMutation = vi.fn();
  await expect(handler(issue)({ auth: { getUserIdentity: async () => null }, runMutation }, { permitId: 'permit' }))
    .rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  expect(runMutation).not.toHaveBeenCalled();
});

it('forwards an authenticated owner permit request without adding a service claim', async () => {
  const args = { permitId: 'permit' };
  const value = { fixture: true };
  const runMutation = vi.fn().mockResolvedValue(value);
  await expect(handler(issue)({ auth: { getUserIdentity: async () => ({ subject: 'fixture-owner' }) }, runMutation }, args))
    .resolves.toEqual({ kind: 'signed-fixture', value });
  expect(runMutation).toHaveBeenCalledTimes(1);
  expect(getFunctionName(runMutation.mock.calls[0][0])).toBe('sofieExecutionPermitState:readForSigning');
  expect(runMutation.mock.calls[0][1]).toBe(args);
  expect(runMutation.mock.calls[0][1]).not.toHaveProperty('__missionService');
});

it('forwards a verified confirmation only to its existing internal transaction', async () => {
  const verified = { binding: { fixture: true } };
  const submit = { fixture: true };
  confirmation.mockResolvedValue({ confirmation: verified, payload: { submit } });
  const runMutation = vi.fn().mockResolvedValue({ status: 'APPLIED' });
  await expect(handler(confirmPlan)({ runMutation }, packet)).resolves.toEqual({ status: 'APPLIED' });
  expect(confirmation).toHaveBeenCalledTimes(1);
  expect(runMutation).toHaveBeenCalledTimes(1);
  expect(getFunctionName(runMutation.mock.calls[0][0])).toBe('sofieConfirmationState:applyPlan');
  expect(runMutation.mock.calls[0][1]).toEqual({ confirmation: verified, submit });
});

it('refuses an invalid confirmation signature before any transaction or refusal write', async () => {
  confirmation.mockRejectedValue(Error('CONFIRMATION_SIGNATURE_INVALID'));
  const runMutation = vi.fn();
  await expect(handler(confirmPlan)({ runMutation }, packet)).rejects.toThrow('CONFIRMATION_SIGNATURE_INVALID');
  expect(runMutation).not.toHaveBeenCalled();
});

it('records a verified but refused confirmation once and preserves the original error', async () => {
  const verified = { binding: { fixture: true } };
  const error = Error('PLAN_REFUSED');
  confirmation.mockResolvedValue({ confirmation: verified, payload: { submit: {} } });
  const runMutation = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce(undefined);
  await expect(handler(confirmPlan)({ runMutation }, packet)).rejects.toBe(error);
  expect(runMutation).toHaveBeenCalledTimes(2);
  expect(getFunctionName(runMutation.mock.calls[1][0])).toBe('sofieConfirmationState:recordRefusal');
  expect(runMutation.mock.calls[1][1]).toEqual({ confirmation: verified, step: 'PLAN', workId: '', reason: 'PLAN_REFUSED' });
  expect(runMutation.mock.calls[1][1]).not.toHaveProperty('__missionService');
});
