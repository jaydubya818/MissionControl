import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

/**
 * Canonical JSON identical to `canonicalJson` in packages/shared/src/canonicalDigest.ts
 * (sorted object keys, JSON.stringify for scalars). Duplicated here so the verifier
 * runs as a standalone Node script with no build step; the unit test pins equality
 * with the shared implementation.
 */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? "undefined" : serialized;
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "" : canonicalJson(item))).join(",")}]`;
  }
  const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

export function sha256Hex(input) {
  return createHash("sha256").update(input).digest("hex");
}

/** Same shape as `canonicalDigest` in @mission-control/shared: sha256 over {namespace, value}. */
export function canonicalDigest(namespace, value) {
  if (!namespace || !String(namespace).trim()) throw new Error("Canonical digest namespace is required.");
  return `sha256:${sha256Hex(canonicalJson({ namespace, value }))}`;
}

export const CONTRACT_SCHEMA = "mc.acceptance-contract/v1";
export const CONTRACT_DIGEST_NAMESPACE = "mc.acceptance-contract/v1";

export class ContractRefusal extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "ContractRefusal";
    this.details = details;
  }
}

export function contractDigest(contract) {
  return canonicalDigest(CONTRACT_DIGEST_NAMESPACE, contract);
}

/** Structural checks that make criterion IDs stable and every objective clause traceable. */
export function contractIssues(contract) {
  const issues = [];
  if (contract?.schema !== CONTRACT_SCHEMA) issues.push(`schema must be ${CONTRACT_SCHEMA}`);
  if (!contract?.contractId || !contract?.contractVersion) issues.push("contractId and contractVersion are required");
  if (typeof contract?.productObjective !== "string" || !contract.productObjective.trim()) issues.push("productObjective is required");
  const criteria = Array.isArray(contract?.criteria) ? contract.criteria : [];
  if (!criteria.length) issues.push("criteria must be non-empty");
  const ids = new Set();
  for (const criterion of criteria) {
    if (!/^TODO-[A-Z0-9]+-\d{2}$/.test(criterion.id ?? "")) issues.push(`criterion id is not stable: ${criterion.id}`);
    if (ids.has(criterion.id)) issues.push(`duplicate criterion id ${criterion.id}`);
    ids.add(criterion.id);
    const assertionIds = (criterion.assertions ?? []).map((assertion) => assertion.id);
    if (!assertionIds.length) issues.push(`${criterion.id} has no assertions`);
    if (new Set(assertionIds).size !== assertionIds.length) issues.push(`${criterion.id} has duplicate assertion ids`);
  }
  const traced = new Set();
  for (const entry of contract?.objectiveTrace ?? []) {
    if (!contract.productObjective?.includes(entry.clause)) issues.push(`objective clause not found verbatim: ${entry.clause}`);
    for (const id of entry.criterionIds ?? []) {
      if (id === "*") continue;
      if (!ids.has(id)) issues.push(`objectiveTrace references unknown criterion ${id}`);
      traced.add(id);
    }
  }
  for (const id of ids) if (!traced.has(id)) issues.push(`criterion ${id} is not traced to an objective clause`);
  return issues;
}

export function readContractFiles({ contractPath, lockPath }) {
  const bytes = readFileSync(contractPath);
  const contract = JSON.parse(bytes.toString("utf8"));
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  return { contract, lock, fileSha256: `sha256:${sha256Hex(bytes)}`, digest: contractDigest(contract) };
}

/**
 * Refuses unless the contract on disk is byte- and content-identical to the frozen lock,
 * and (when supplied) equal to the digest recorded on the WorkOrder / Verification Contract.
 */
export function assertFrozenContract({ contract, lock, fileSha256, digest }, { expectedDigest } = {}) {
  const reasons = [];
  if (lock?.contractId !== contract?.contractId) reasons.push("lock contractId differs from contract");
  if (lock?.contractVersion !== contract?.contractVersion) reasons.push("lock contractVersion differs from contract");
  if (lock?.canonicalDigest !== digest) reasons.push(`contract canonical digest ${digest} differs from frozen ${lock?.canonicalDigest}`);
  if (lock?.fileSha256 !== fileSha256) reasons.push(`contract file sha256 ${fileSha256} differs from frozen ${lock?.fileSha256}`);
  if (expectedDigest !== undefined && expectedDigest !== digest) reasons.push(`contract digest ${digest} differs from expected ${expectedDigest}`);
  const issues = contractIssues(contract);
  if (issues.length) reasons.push(...issues.map((issue) => `contract invalid: ${issue}`));
  if (reasons.length) throw new ContractRefusal("Acceptance contract is not the frozen contract; refusing to verify.", { reasons });
  return { contractId: contract.contractId, contractVersion: contract.contractVersion, digest, fileSha256 };
}
