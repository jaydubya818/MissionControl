import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SofieEnterpriseClient, SofieClientError, permitCancelCorrelationId, type SofieTransport } from '../sofieEnterpriseClient';
import { canonicalServiceCommand, validateServiceCommandEnvelope } from '../serviceCommandEnvelope';
import { enterpriseDigest, SOFIE_APPLICATION } from '../sofieEnterprise';

const secret = 'k'.repeat(48);
const connectionId = 'conn-1';
const projectId = 'proj-1';
const NOW = 1_800_000_000_000;
const proposal = { title: 'Agentic HR platform', objective: 'Recruiting and employee operations', workstreams: ['Recruiting', 'Operations'],
  milestones: ['Approve scope'], stopCondition: 'Draft only', budgetMicrousd: 0 as const };
const planDigest = 'sha256:' + '1'.repeat(64);

/** Independent re-implementation of the server's verification (authorizeSofieApplicationCommand). */
function serverVerify(args: { envelope: any; payloadJson: string }) {
  const e = args.envelope;
  if (validateServiceCommandEnvelope(e, NOW, { serviceId: SOFIE_APPLICATION, capability: JSON.parse(args.payloadJson).operation })) throw new Error('ENTERPRISE_ACCESS_DENIED');
  if (e.payloadDigest !== `sha256=${createHash('sha256').update(args.payloadJson).digest('hex')}`) throw new Error('ENTERPRISE_ACCESS_DENIED');
  if (e.repositoryId !== `connection:${connectionId}`) throw new Error('ENTERPRISE_ACCESS_DENIED');
  const sig = `sha256=${createHmac('sha256', secret).update(canonicalServiceCommand(e)).digest('hex')}`;
  if (sig !== e.signature) throw new Error('ENTERPRISE_ACCESS_DENIED');
}
const wrap = (response: unknown, over: Record<string, unknown> = {}) => ({ schema: 'sofie-enterprise-response/v1', applicationId: SOFIE_APPLICATION, connectionId,
  projectId, ownerId: 'owner-1', observedAt: NOW, responseDigest: enterpriseDigest(response), response, ...over });

function make(handler: (op: string, request: any, args: any) => unknown, extra: Partial<ConstructorParameters<typeof SofieEnterpriseClient>[0]> = {}) {
  let n = 0; const calls: any[] = [];
  const transport: SofieTransport = async (args) => { serverVerify(args); const req = JSON.parse(args.payloadJson); calls.push(req); return handler(req.operation, req, args); };
  return { calls, client: new SofieEnterpriseClient({ connectionId, projectId, secret, transport, now: () => NOW, newCommandId: () => `cmd-${++n}`, ...extra }) };
}

describe('SofieEnterpriseClient', () => {
  it('signs envelopes the server-side verification accepts, one capability per operation', async () => {
    const { client, calls } = make((op) => wrap({ proposalId: 'p1', digest: 'sha256:' + 'a'.repeat(64), proposal, needsYou: 'Authorize', executionAuthority: 'NONE' }));
    const out = await client.propose('intent-1', proposal);
    expect(out.proposalId).toBe('p1');
    expect(calls[0]).toEqual({ operation: 'enterprise.propose', connectionId, intentKey: 'intent-1', proposal });
  });

  it('refuses to sign a request with budget, a foreign connection or extra authority fields', () => {
    const { client } = make(() => null);
    expect(() => client.sign({ operation: 'enterprise.propose', connectionId, intentKey: 'i', proposal: { ...proposal, budgetMicrousd: 5 as any } })).toThrow('SOFIE_REQUEST_INVALID');
    expect(() => client.sign({ operation: 'enterprise.submit', connectionId: 'other', proposalId: 'p', proposalDigest: 'sha256:' + 'a'.repeat(64) })).toThrow('SOFIE_REQUEST_INVALID');
    expect(() => client.sign({ operation: 'enterprise.propose', connectionId, intentKey: 'i', proposal: { ...proposal, allowedEffects: ['execute'] } as any })).toThrow('SOFIE_REQUEST_INVALID');
  });

  it('exposes no execution, approval or acceptance method', () => {
    const names = Object.getOwnPropertyNames(SofieEnterpriseClient.prototype);
    expect(names.filter((n) => /execut|approve|accept|dispatch|start/i.test(n))).toEqual([]);
  });

  it('rejects secrets shorter than 32 characters and TTLs above the envelope maximum', () => {
    expect(() => new SofieEnterpriseClient({ connectionId, projectId, secret: 'short', transport: async () => null })).toThrow('SOFIE_CLIENT_CONFIG_INVALID');
    const { client } = make(() => null, { ttlMs: 10 * 60_000 });
    const { envelope } = client.sign({ operation: 'enterprise.inspect', connectionId, intentKey: 'i', proposalId: null });
    expect(envelope.expiresAt - envelope.issuedAt).toBe(5 * 60_000);
  });

  it('rejects responses with a tampered digest, wrong connection, stale time, or any execution authority', async () => {
    const body = { proposal: null, executionAuthority: 'NONE' };
    const bad = [
      [wrap(body, { responseDigest: 'sha256:' + '0'.repeat(64) }), 'SOFIE_RESPONSE_DIGEST_MISMATCH'],
      [wrap(body, { connectionId: 'other' }), 'SOFIE_RESPONSE_IDENTITY_MISMATCH'],
      [wrap(body, { projectId: 'other' }), 'SOFIE_RESPONSE_IDENTITY_MISMATCH'],
      [wrap(body, { observedAt: NOW - 10 * 60_000 }), 'SOFIE_RESPONSE_STALE'],
      [wrap({ ...body, executionAuthority: 'EXECUTE' }), 'SOFIE_RESPONSE_AUTHORITY_VIOLATION'],
      [wrap({ proposal: null }), 'SOFIE_RESPONSE_AUTHORITY_VIOLATION'],
      [{ nope: true }, 'SOFIE_RESPONSE_MALFORMED'],
    ] as const;
    for (const [response, code] of bad) {
      const { client } = make(() => response);
      await expect(client.inspect({ intentKey: 'i' })).rejects.toMatchObject({ code });
    }
  });

  it('authenticates Result evidence with the connection secret and binds it to the request', async () => {
    const okResult = (args: any, secretOverride = secret, mutate?: (r: any) => void) => {
      const response = { mission: { id: 'm1', state: 'DONE' }, freshUntil: NOW + 60_000, evidence: ['sha256:' + 'e'.repeat(64)] };
      const env: any = wrap(response);
      const authentication = { commandId: args.envelope.commandId, requestDigest: args.envelope.payloadDigest, expiresAt: NOW + 60_000 };
      const signature = 'sha256:' + createHmac('sha256', secretOverride).update(enterpriseDigest({ ...env, authentication })).digest('hex');
      const out = { ...env, authentication: { ...authentication, signature } };
      mutate?.(out); return out;
    };
    const good = make((_o, _r, args) => okResult(args));
    const evidence = await good.client.result('m1', planDigest);
    expect((evidence.envelope.response as any).mission.state).toBe('DONE');

    const forged = make((_o, _r, args) => okResult(args, 'x'.repeat(48)));
    await expect(forged.client.result('m1', planDigest)).rejects.toMatchObject({ code: 'SOFIE_RESULT_AUTHENTICATION_FAILED' });
    const tampered = make((_o, _r, args) => okResult(args, secret, (r) => { r.response.mission.state = 'DONE'; r.response.evidence = []; }));
    await expect(tampered.client.result('m1', planDigest)).rejects.toThrow(SofieClientError); // digest no longer matches
    const replay = make((_o, _r, args) => okResult({ envelope: { ...args.envelope, commandId: 'old-command' } } as any));
    await expect(replay.client.result('m1', planDigest)).rejects.toMatchObject({ code: 'SOFIE_RESULT_AUTHENTICATION_FAILED' });
    const unsigned = make((_o, _r, args) => okResult(args, secret, (r) => { delete r.authentication; }));
    await expect(unsigned.client.result('m1', planDigest)).rejects.toMatchObject({ code: 'SOFIE_RESULT_AUTHENTICATION_FAILED' });
  });

  it('demonstrates the full governed flow: propose, owner-authorize out of band, submit to a draft, read', async () => {
    let authorized = false; let missionId: string | null = null;
    const digest = 'sha256:' + 'b'.repeat(64);
    const { client, calls } = make((op, req) => {
      if (op === 'enterprise.propose') return wrap({ proposalId: 'p1', digest, proposal, needsYou: 'Authorize creation of this Mission draft.', executionAuthority: 'NONE' });
      if (op === 'enterprise.inspect') return wrap({ proposal: { id: 'p1', intentKey: 'intent-1', digest, authorized, missionId }, executionAuthority: 'NONE' });
      if (op === 'enterprise.submit') { if (!authorized) throw new Error('ENTERPRISE_ACCESS_DENIED'); missionId = 'm1'; return wrap({ missionId, proposalDigest: digest, created: true, executionAuthority: 'NONE' }); }
      return wrap({ mission: { id: missionId, state: 'DRAFT' }, executionAuthority: 'NONE' });
    });
    const p = await client.propose('intent-1', proposal);
    await expect(client.submit(p.proposalId, p.digest)).rejects.toThrow('ENTERPRISE_ACCESS_DENIED'); // owner has not authorized
    expect((await client.inspect({ intentKey: 'intent-1' })).proposal?.authorized).toBe(false);
    authorized = true; // the human owner's `sofieEnterprise:decide` in Mission Control, not callable from this client
    const s = await client.submit(p.proposalId, p.digest);
    expect(s).toMatchObject({ missionId: 'm1', created: true, executionAuthority: 'NONE' });
    await client.read(p.proposalId, 'm1', null);
    expect(calls.map((c) => c.operation)).toEqual(['enterprise.propose', 'enterprise.submit', 'enterprise.inspect', 'enterprise.submit', 'enterprise.read']);
  });

  describe('permit control (ws-F: requestCancel / readStatus)', () => {
    const cancelBody = (over = {}) => ({ schema: 'mc-permit-cancel/v1', permitId: 'permit-1', correlationId: 'myeve-work:w1:g2:cancel', replay: false, admission: 'DENIED_NEW_PERMITS',
      control: { sequence: 1, operation: 'revoke' }, mission: 'UNCHANGED', workOrder: 'UNCHANGED', accounting: 'UNCHANGED', executionAuthority: 'NONE', ...over });
    const statusBody = (over = {}) => ({ schema: 'mc-permit-status/v1', permitId: 'permit-1', status: 'OWNER_APPROVED', missionId: 'm1', workOrderId: 'w1',
      mission: { state: 'IN_PROGRESS', planCurrent: true }, workOrder: { state: 'READY', revisionCurrent: true }, admissions: { commandIds: ['c1'], truncated: false },
      observedAt: NOW, executionAuthority: 'NONE', ...over });

    it('derives a deterministic, schema-valid correlation id so a retry replays instead of duplicating', () => {
      expect(permitCancelCorrelationId('w1', 2)).toBe('myeve-work:w1:g2:cancel');
      expect(permitCancelCorrelationId('w1', 2)).toBe(permitCancelCorrelationId('w1', 2));
      expect(() => permitCancelCorrelationId('bad id', 1)).toThrow('SOFIE_REQUEST_INVALID');
      expect(() => permitCancelCorrelationId('w1', -1)).toThrow('SOFIE_REQUEST_INVALID');
    });

    it('sends the exact payload keys the server requires and a fresh signed envelope on retry, same correlation id', async () => {
      const seen: any[] = [];
      const { client } = make((_o, _r, _a) => cancelBody());
      const transport: SofieTransport = async (args) => { serverVerifyCapability(args, 'enterprise.requestPermitCancel'); seen.push(JSON.parse(args.payloadJson)); return seen.length === 1 ? cancelBody() : cancelBody({ replay: true }); };
      const c = new SofieEnterpriseClient({ connectionId, projectId, secret, transport, now: () => NOW });
      const id = permitCancelCorrelationId('w1', 2);
      const first = await c.requestPermitCancel('permit-1', id, 'OWNER_CANCELED_WORK');
      const retry = await c.requestPermitCancel('permit-1', id, 'OWNER_CANCELED_WORK');
      expect(Object.keys(seen[0]).sort().join(',')).toBe('connectionId,correlationId,permitId,reason,schema'); // server rejects any other key set
      expect(first.replay).toBe(false); expect(retry.replay).toBe(true);
      expect(seen[0]).toEqual(seen[1]);
      void client;
    });

    it('rejects cancel responses that claim to have changed Mission, WorkOrder or accounting, or carry authority', async () => {
      for (const over of [{ mission: 'CANCELED' }, { workOrder: 'CANCELED' }, { accounting: 'SETTLED' }, { executionAuthority: 'EXECUTE' }]) {
        const c = new SofieEnterpriseClient({ connectionId, projectId, secret, now: () => NOW, transport: async () => cancelBody(over) });
        await expect(c.requestPermitCancel('permit-1', 'myeve-work:w1:g2:cancel', 'WORK_ABANDONED')).rejects.toMatchObject({ code: 'SOFIE_RESPONSE_AUTHORITY_VIOLATION' });
      }
      const mismatched = new SofieEnterpriseClient({ connectionId, projectId, secret, now: () => NOW, transport: async () => cancelBody({ correlationId: 'other' }) });
      await expect(mismatched.requestPermitCancel('permit-1', 'myeve-work:w1:g2:cancel', 'WORK_ABANDONED')).rejects.toMatchObject({ code: 'SOFIE_RESPONSE_MALFORMED' });
      const c = new SofieEnterpriseClient({ connectionId, projectId, secret, now: () => NOW, transport: async () => cancelBody() });
      await expect(c.requestPermitCancel('permit-1', 'bad id', 'WORK_ABANDONED')).rejects.toThrow('SOFIE_REQUEST_INVALID');
      await expect(c.requestPermitCancel('permit-1', 'ok-id', 'DELETE_EVERYTHING' as any)).rejects.toThrow('SOFIE_REQUEST_INVALID');
    });

    it('reads permit status, surfacing plan and revision currency as informational data only', async () => {
      const c = new SofieEnterpriseClient({ connectionId, projectId, secret, now: () => NOW,
        transport: async (args) => { serverVerifyCapability(args, 'enterprise.readPermitStatus'); return statusBody({ mission: { state: 'IN_PROGRESS', planCurrent: false } }); } });
      const status = await c.readPermitStatus('permit-1');
      expect(status.mission.planCurrent).toBe(false);
      for (const over of [{ executionAuthority: 'EXECUTE' }, { observedAt: NOW - 10 * 60_000 }, { permitId: 'other' }, { schema: 'x' }]) {
        const bad = new SofieEnterpriseClient({ connectionId, projectId, secret, now: () => NOW, transport: async () => statusBody(over) });
        await expect(bad.readPermitStatus('permit-1')).rejects.toBeInstanceOf(SofieClientError);
      }
    });
  });
});

function serverVerifyCapability(args: { envelope: any; payloadJson: string }, capability: string) {
  const e = args.envelope;
  if (validateServiceCommandEnvelope(e, NOW, { serviceId: SOFIE_APPLICATION, capability })) throw new Error('permit denied');
  if (e.payloadDigest !== `sha256=${createHash('sha256').update(args.payloadJson).digest('hex')}` || e.repositoryId !== `connection:${connectionId}` || e.projectId !== projectId) throw new Error('permit denied');
  if (`sha256=${createHmac('sha256', secret).update(canonicalServiceCommand(e)).digest('hex')}` !== e.signature) throw new Error('permit denied');
}
