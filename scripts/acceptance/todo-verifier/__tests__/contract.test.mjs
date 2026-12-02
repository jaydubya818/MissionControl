import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  canonicalDigest as sharedCanonicalDigest,
  canonicalJson as sharedCanonicalJson,
} from "../../../../packages/shared/src/canonicalDigest.ts";
import {
  ContractRefusal,
  assertFrozenContract,
  canonicalDigest,
  canonicalJson,
  contractDigest,
  contractIssues,
  readContractFiles,
} from "../lib/contract.mjs";
import { CRITERIA, unimplementedCriteria } from "../lib/criteria.mjs";
import { DEFAULT_CONTRACT, DEFAULT_LOCK } from "../lib/identity.mjs";

const OBJECTIVE = "Build a complete, polished, accessible and responsive to-do application that supports creating, editing, completing, reopening, deleting and filtering tasks, accurate counts, persistent state, input validation, Unicode and long-text handling, safe rendering, keyboard navigation and explicit persistence failure handling. The application must be independently verified through actual browser interaction and delivered as a running candidate with traceable source code.";

const frozen = () => readContractFiles({ contractPath: DEFAULT_CONTRACT, lockPath: DEFAULT_LOCK });
const clone = (value) => JSON.parse(JSON.stringify(value));

describe("canonical digest", () => {
  it("is byte-identical to @mission-control/shared canonicalJson and canonicalDigest", () => {
    const samples = [
      { b: 1, a: [3, { d: "é", c: null }], e: "👩‍👩‍👧" },
      [1, "two", { z: true, y: false }],
      "plain",
      { nested: { deeper: { list: [{ k: 2, j: 1 }] } } },
      frozen().contract,
    ];
    for (const sample of samples) {
      expect(canonicalJson(sample)).toBe(sharedCanonicalJson(sample));
      expect(canonicalDigest("mc.acceptance-contract/v1", sample)).toBe(sharedCanonicalDigest("mc.acceptance-contract/v1", sample));
    }
  });

  it("ignores key order but not values", () => {
    expect(contractDigest({ a: 1, b: 2 })).toBe(contractDigest({ b: 2, a: 1 }));
    expect(contractDigest({ a: 1, b: 2 })).not.toBe(contractDigest({ a: 1, b: 3 }));
  });
});

describe("frozen to-do acceptance contract", () => {
  it("matches its lock and records the verbatim product objective", () => {
    const files = frozen();
    expect(assertFrozenContract(files)).toMatchObject({ digest: files.lock.canonicalDigest, fileSha256: files.lock.fileSha256 });
    expect(files.contract.productObjective).toBe(OBJECTIVE);
    expect(contractIssues(files.contract)).toEqual([]);
  });

  it("traces every clause of the objective to at least one criterion", () => {
    const { contract } = frozen();
    const clauses = ["complete, polished", "accessible", "responsive", "creating", "editing", "completing", "reopening", "deleting",
      "filtering tasks", "accurate counts", "persistent state", "input validation", "Unicode", "long-text handling", "safe rendering",
      "keyboard navigation", "explicit persistence failure handling", "independently verified through actual browser interaction",
      "delivered as a running candidate with traceable source code"];
    for (const clause of clauses) {
      const entry = contract.objectiveTrace.find((item) => item.clause === clause);
      expect(entry, clause).toBeDefined();
      expect(entry.criterionIds.length, clause).toBeGreaterThan(0);
    }
  });

  it("is fully implemented by this verifier build and nothing more", () => {
    const { contract } = frozen();
    expect(unimplementedCriteria(contract)).toEqual([]);
    expect(Object.keys(CRITERIA).sort()).toEqual(contract.criteria.map((criterion) => criterion.id).sort());
  });

  it("refuses when any contract content changes", () => {
    const files = frozen();
    const changed = clone(files.contract);
    changed.parameters.maxTitleLength = 5000;
    const tampered = { ...files, contract: changed, digest: contractDigest(changed) };
    expect(() => assertFrozenContract(tampered)).toThrow(ContractRefusal);
    try {
      assertFrozenContract(tampered);
    } catch (error) {
      expect(error.details.reasons.join("\n")).toMatch(/canonical digest .* differs from frozen/);
    }
  });

  it("refuses when the file bytes differ even if the content is equivalent", () => {
    const files = frozen();
    expect(() => assertFrozenContract({ ...files, fileSha256: "sha256:" + "0".repeat(64) })).toThrow(/not the frozen contract/);
  });

  it("refuses when the digest bound on the WorkOrder differs", () => {
    const files = frozen();
    expect(() => assertFrozenContract(files, { expectedDigest: "sha256:" + "1".repeat(64) })).toThrow(ContractRefusal);
    expect(assertFrozenContract(files, { expectedDigest: files.lock.canonicalDigest }).digest).toBe(files.lock.canonicalDigest);
  });

  it("refuses a lock that was regenerated for edited content (lock and content agree, WorkOrder digest does not)", () => {
    const files = frozen();
    const changed = clone(files.contract);
    changed.criteria = changed.criteria.filter((criterion) => criterion.id !== "TODO-SAFE-01");
    changed.objectiveTrace = changed.objectiveTrace.map((entry) => ({ ...entry, criterionIds: entry.criterionIds.filter((id) => id !== "TODO-SAFE-01") }));
    const digest = contractDigest(changed);
    const relocked = { contract: changed, digest, fileSha256: files.fileSha256, lock: { ...files.lock, canonicalDigest: digest } };
    expect(() => assertFrozenContract(relocked, { expectedDigest: files.lock.canonicalDigest })).toThrow(ContractRefusal);
  });

  it("reports structural issues", () => {
    const { contract } = frozen();
    const duplicate = clone(contract);
    duplicate.criteria.push(clone(duplicate.criteria[0]));
    expect(contractIssues(duplicate)).toContain(`duplicate criterion id ${contract.criteria[0].id}`);
    const untraced = clone(contract);
    untraced.objectiveTrace = untraced.objectiveTrace.filter((entry) => entry.clause !== "safe rendering");
    expect(contractIssues(untraced)).toContain("criterion TODO-SAFE-01 is not traced to an objective clause");
    const unknown = clone(contract);
    unknown.objectiveTrace[0].criterionIds.push("TODO-NOPE-01");
    expect(contractIssues(unknown)).toContain("objectiveTrace references unknown criterion TODO-NOPE-01");
    const paraphrased = clone(contract);
    paraphrased.objectiveTrace[0].clause = "nice looking";
    expect(contractIssues(paraphrased)).toContain("objective clause not found verbatim: nice looking");
  });

  it("keeps the lock in sync with the committed contract bytes", () => {
    const lock = JSON.parse(readFileSync(DEFAULT_LOCK, "utf8"));
    const files = frozen();
    expect(lock.fileSha256).toBe(files.fileSha256);
    expect(lock.criteria).toBe(files.contract.criteria.length);
  });
});
