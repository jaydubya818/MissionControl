import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCandidates, DEFAULT_LEDGER } from './file-improvement-candidates.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const ledger = JSON.parse(readFileSync(DEFAULT_LEDGER, 'utf8'));
const script = path.join(here, 'file-improvement-candidates.mjs');

describe('continuous improvement ledger', () => {
  it('maps every entry to a PENDING (OPEN) candidate with no acceptance authority', () => {
    const candidates = toCandidates(ledger);
    expect(candidates).toHaveLength(ledger.entries.length);
    for (const c of candidates) {
      expect(c.status).toBe('OPEN');
      expect(c.acceptanceAuthority).toBe(false);
      expect(c.payload.proposalOnly).toBe(true);
      expect(c.dedupeKey).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(c.sourceLinks.length).toBeGreaterThan(0);
    }
    expect(new Set(candidates.map((c) => c.dedupeKey)).size).toBe(candidates.length);
  });

  it('records the qualification defects the roadmap named', () => {
    const ids = ledger.entries.map((e) => e.id);
    for (const id of ['service-dispatch-authorization', 'corrective-iteration-off-by-one', 'excessive-idle-polling', 'shared-deployment-collision',
      'human-dependent-verification-handoff', 'planner-validators-without-verification-contract', 'worker-persistence-across-mac-restarts']) expect(ids).toContain(id);
  });

  it('only cites evidence files and test files that exist in the repository', () => {
    for (const entry of ledger.entries) {
      for (const t of entry.evidence.tests ?? []) {
        const file = t.split(' ')[0];
        expect(() => readFileSync(path.join(root, file)), `${entry.id}: ${file}`).not.toThrow();
      }
      for (const d of entry.evidence.docs ?? []) expect(() => readFileSync(path.join(root, d.split('#')[0])), `${entry.id}: ${d}`).not.toThrow();
    }
  });

  it('has a markdown ledger that lists every id', () => {
    const md = readFileSync(path.join(root, 'docs/qualification/continuous-improvement-ledger.md'), 'utf8');
    for (const e of ledger.entries) expect(md).toContain(`\`${e.id}\``);
  });

  it('refuses a FIXED claim without commit or test evidence, and invalid classification', () => {
    const bad = (patch) => ({ ...ledger, entries: [{ ...ledger.entries[0], ...patch }] });
    expect(() => toCandidates(bad({ evidence: { commits: [], tests: [] } }))).toThrow('no evidence');
    expect(() => toCandidates(bad({ candidateType: 'GRANT_AUTHORITY' }))).toThrow('Invalid classification');
    expect(() => toCandidates({ ...ledger, entries: [ledger.entries[0], ledger.entries[0]] })).toThrow('Duplicate');
  });

  it('CLI is dry-run: prints candidates, exits 0, and rejects --apply', () => {
    const run = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('DRY RUN');
    expect(run.stdout).toContain('nothing was written');
    const apply = spawnSync(process.execPath, [script, '--apply'], { encoding: 'utf8' });
    expect(apply.status).toBe(2);
  });
});
