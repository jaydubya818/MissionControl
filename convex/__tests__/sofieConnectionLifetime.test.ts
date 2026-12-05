import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { PRIVATE_BETA_SOFIE_CONNECTION_MAX_MS, SOFIE_CONNECTION_MAX_MS, connectionLifetimeCap, installationOwnedBy, preEnrollmentConnectionOwner } from '../lib/sofieConfirmation';

// Private beta connection option A: one long-lived connection per person (owner-renewed), only for enrolled installation owners.
const hex = (s: string) => createHash('sha256').update(s).digest('hex');
const installation = (owner: string) => ({ ownerSubject: `user_${owner}`, missionControlOwnerId: `op-${owner}`, repository: 'jay/app', repositoryId: 'repo-1',
  codeScopeIds: ['scope-1'], planner: { subject: `planner_${owner}`, memberId: `planner-member-${owner}` },
  keys: [{ keyId: hex(owner), publicKey: 'pem', activeFrom: 0, notAfter: Date.now() + 3600_000, revokedAt: null }] });
const config = JSON.stringify({ 'inst-jay': installation('jay'), 'inst-t1': installation('t1') });

describe('sofieEnterprise:connect lifetime cap (private beta option A)', () => {
  it('keeps the 1 h cap for ordinary connections', () => {
    expect(connectionLifetimeCap(undefined, 'op-anyone', config)).toBe(SOFIE_CONNECTION_MAX_MS);
    expect(SOFIE_CONNECTION_MAX_MS).toBe(3_600_000);
  });
  it('allows 7 days only for the owner of an enrolled confirmation installation', () => {
    expect(PRIVATE_BETA_SOFIE_CONNECTION_MAX_MS).toBe(7 * 24 * 3_600_000);
    expect(connectionLifetimeCap('PRIVATE_BETA_SOFIE', 'op-jay', config)).toBe(PRIVATE_BETA_SOFIE_CONNECTION_MAX_MS);
    expect(connectionLifetimeCap('PRIVATE_BETA_SOFIE', 'op-t1', config)).toBe(PRIVATE_BETA_SOFIE_CONNECTION_MAX_MS);
  });
  it('refuses the private-beta kind for anyone else, or when the installation config is absent or malformed', () => {
    expect(connectionLifetimeCap('PRIVATE_BETA_SOFIE', 'op-stranger', config)).toBeNull();
    expect(connectionLifetimeCap('PRIVATE_BETA_SOFIE', 'op-jay', undefined)).toBeNull();
    expect(connectionLifetimeCap('PRIVATE_BETA_SOFIE', 'op-jay', '{not json')).toBeNull();
    expect(connectionLifetimeCap('PRIVATE_BETA_SOFIE', 'op-jay', JSON.stringify({ 'inst-jay': { ...installation('jay'), extra: 1 } }))).toBeNull();
    expect(connectionLifetimeCap('OTHER' as never, 'op-jay', config)).toBeNull();
  });
});

describe('pre-enrollment connection owner: legacy application owner, or an enrolled installation owner in its own workspace', () => {
  const env = { MC_SOFIE_APPLICATION_KEY_ID: 'hosted-sofie-20261106', MC_SOFIE_APPLICATION_OWNER_ID: 'op-jay', MC_SOFIE_CONFIRMATION_INSTALLATIONS: config };
  const project = (installationId: string, extra: Record<string, unknown> = {}) => ({ _id: `proj-${installationId}`,
    metadata: { sofieMode: 'INSTALLED_NONPRODUCTION', productionAuthority: false, installationId, ...extra } });
  const t1 = { ownerId: 'op-t1', keyId: 'hosted-sofie-20261106', ownerAuthId: 'user_t1', project: project('inst-t1'),
    repository: { _id: 'repo-1', projectId: 'proj-inst-t1', repository: 'jay/app' } };
  it('keeps the legacy application owner path unchanged', () => {
    expect(preEnrollmentConnectionOwner({ ownerId: 'op-jay', keyId: 'hosted-sofie-20261106' }, env)).toBe(true);
    expect(preEnrollmentConnectionOwner({ ownerId: 'op-jay', keyId: 'hosted-sofie-20261106' }, { ...env, MC_SOFIE_CONFIRMATION_INSTALLATIONS: undefined })).toBe(true);
    expect(preEnrollmentConnectionOwner({ ownerId: 'op-jay', keyId: 'other-key' }, env)).toBe(false);
  });
  it('admits an enrolled installation owner in its own workspace with its approved repository', () => {
    expect(installationOwnedBy('op-t1', config)).toBe('inst-t1');
    expect(preEnrollmentConnectionOwner(t1, env)).toBe(true);
  });
  it('refuses the installation owner in a foreign workspace or with another repository, subject or project kind', () => {
    expect(preEnrollmentConnectionOwner({ ...t1, project: project('inst-jay') }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, project: { _id: 'proj-inst-t1', metadata: { installationId: 'inst-t1', productionAuthority: false } } }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, project: project('inst-t1', { productionAuthority: true }) }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, project: null }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, repository: { ...t1.repository, projectId: 'proj-inst-jay' } }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, repository: { ...t1.repository, _id: 'repo-2' } }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, repository: { ...t1.repository, repository: 'jay/other' } }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, repository: null }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, ownerAuthId: 'user_jay' }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, ownerAuthId: null }, env)).toBe(false);
  });
  it('refuses unenrolled or ambiguous owners, a different key id and absent or malformed configuration', () => {
    expect(preEnrollmentConnectionOwner({ ...t1, ownerId: 'op-stranger' }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner({ ...t1, keyId: 'other-key' }, env)).toBe(false);
    expect(preEnrollmentConnectionOwner(t1, { ...env, MC_SOFIE_APPLICATION_KEY_ID: undefined })).toBe(false);
    expect(preEnrollmentConnectionOwner(t1, { ...env, MC_SOFIE_CONFIRMATION_INSTALLATIONS: '{not json' })).toBe(false);
    expect(preEnrollmentConnectionOwner(t1, { ...env, MC_SOFIE_CONFIRMATION_INSTALLATIONS: undefined })).toBe(false);
    const twice = JSON.stringify({ 'inst-t1': installation('t1'), 'inst-t1b': installation('t1') });
    expect(installationOwnedBy('op-t1', twice)).toBeNull();
    expect(preEnrollmentConnectionOwner(t1, { ...env, MC_SOFIE_CONFIRMATION_INSTALLATIONS: twice })).toBe(false);
  });
});
