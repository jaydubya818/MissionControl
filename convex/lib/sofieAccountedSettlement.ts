// Accounted-execution settlement proof for enterprise.result (G1).
//
// The isolated-deterministic path proves a zero-charge settlement from an enterprise reservation. Paid execution on an
// enterprise-accounting project stays fenced (ENTERPRISE_PAID_AUTHORITY_NOT_QUALIFIED); this module never relaxes that.
// For every other project it accepts exactly one basis: GOVERNED_INFERENCE_RECEIPTED, i.e. the attempt's governed
// inference ledger is closed and fully accounted. A stored `actualCost` label, a terminal run status or a narrative
// summary never counts (offlineAttemptBudget.ts: "Neither a terminal state nor a MEASURED label establishes trusted cost
// provenance"). Any missing, unknown, ambiguous, partial, over-limit or out-of-scope fact fails closed with a code.
//
// Read-only. Takes the authoritative database handle (explicit scope checks below replace the lineage filter, which
// would silently drop rows and so could turn a hidden fact into a settled one).
import { enterpriseDigest } from '../../packages/shared/src/sofieEnterprise';

export const ACCOUNTING_READ_LIMIT = 100;
const toMicro = (usd: unknown): number | null => {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) return null;
  const micro = Math.round(usd * 1_000_000);
  return Number.isSafeInteger(micro) && Math.abs(micro / 1_000_000 - usd) <= Number.EPSILON * Math.max(1, usd) ? micro : null;
};
const cost = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export type AccountedSettlement = {
  basis: 'GOVERNED_INFERENCE_RECEIPTED'; settlementDigest: string; totalCostMicrousd: number; authorizedCeilingMicrousd: number;
  reservationIds: string[]; receiptIds: string[]; reconciliationIds: string[]; providerCalls: number;
  verifierAccounting: 'ZERO_SPEND_NO_INFERENCE' | 'GOVERNED_INFERENCE_RECEIPTED';
};
export type AccountedOutcome = { ok: true; accounting: AccountedSettlement } | { ok: false; code: string };
const no = (code: string): AccountedOutcome => ({ ok: false, code });

async function readAttempt(db: any, table: string, runId: string) {
  return await db.query(table).withIndex('by_attempt', (q: any) => q.eq('workflowRunId', runId)).take(ACCOUNTING_READ_LIMIT + 1) as any[];
}

/** Settlement of one attempt's governed inference ledger. */
async function settleAttempt(input: { db: any; run: any; tenantId: string; projectId: string; now: number; requireWorkOrder: boolean }) {
  const { db, run, tenantId, projectId, now } = input;
  const inScope = (row: any) => !!row && row.tenantId === tenantId && row.projectId === projectId;
  const authorization = run.executionCostAuthorization;
  if (authorization?.schema !== 'work-order-cost-authorization/v1' || authorization.enterprise) return no('COST_AUTHORIZATION_MISSING');
  const hard = toMicro(authorization.hardLimitUsd);
  if (hard === null) return no('COST_AUTHORIZATION_MISSING');
  const [reservations, intents, receipts, reconciliations] = await Promise.all(
    ['inferenceReservations', 'inferencePhysicalIntents', 'inferencePhysicalReceipts', 'inferenceReconciliations'].map(t => readAttempt(db, t, run._id)));
  if (intents.length > ACCOUNTING_READ_LIMIT || receipts.length > ACCOUNTING_READ_LIMIT || reconciliations.length > ACCOUNTING_READ_LIMIT
    || reservations.length > ACCOUNTING_READ_LIMIT) return no('RECEIPT_COVERAGE_INCOMPLETE');
  if (![...reservations, ...intents, ...receipts, ...reconciliations].every(inScope)
    || reservations.some(r => r.workflowRunId !== run._id || (run.workOrderId && r.workOrderId !== run.workOrderId))) return no('ACCOUNTING_SCOPE_MISMATCH');
  if (!reservations.length || (!intents.length && !receipts.length)) return no('NO_ACCOUNTED_PROVIDER_ACTIVITY');
  const reservationIds = new Set(reservations.map(r => String(r._id)));
  if ([...intents, ...receipts].some(r => !reservationIds.has(String(r.reservationId)))) return no('ACCOUNTING_SCOPE_MISMATCH');
  // The provider can no longer be called under any of these reservations.
  if (reservations.some(r => r.state === 'ACTIVE' && Math.max(r.deadlineAt ?? Infinity, r.leaseExpiresAt ?? Infinity) > now)) return no('RESERVATION_STILL_OPEN');
  if (intents.some(i => i.state !== 'RECEIPTED' && i.state !== 'CANCELLED')) return no('OPEN_PROVIDER_EXPOSURE');
  const receipted = new Set(intents.filter(i => i.state === 'RECEIPTED').map(i => String(i._id)));
  const receiptIntents = receipts.map(r => String(r.intentId));
  if (new Set(receiptIntents).size !== receiptIntents.length || receiptIntents.length !== receipted.size || receiptIntents.some(id => !receipted.has(id))) return no('RECEIPT_COVERAGE_INCOMPLETE');
  if (!receipts.length) return no('NO_ACCOUNTED_PROVIDER_ACTIVITY');
  if (receipts.some(r => r.violationCodes?.length)) return no('RECEIPT_VIOLATION');
  let total = 0;
  const reconciledIds: string[] = [];
  for (const receipt of receipts) {
    if (receipt.delivery === 'UNKNOWN' || receipt.status === 'UNKNOWN' || receipt.costCompleteness !== 'COMPLETE' || receipt.costClassification === 'UNKNOWN'
      || !cost(receipt.costMicrousd)) return no('RECEIPT_COST_UNKNOWN');
    const complete = reconciliations.filter(r => String(r.receiptId) === String(receipt._id) && r.completeness === 'COMPLETE' && cost(r.observedCostMicrousd));
    if (receipt.costClassification === 'ESTIMATED' && !complete.length) return no('COST_RECONCILIATION_REQUIRED');
    // Provider-observed cost is authoritative over an estimate and never lowers a measured one.
    const observed = complete.length ? complete.reduce((a, b) => (b.reconciledAt ?? 0) >= (a.reconciledAt ?? 0) ? b : a) : null;
    total += receipt.costClassification === 'ESTIMATED' ? observed!.observedCostMicrousd : Math.max(receipt.costMicrousd, observed?.observedCostMicrousd ?? 0);
    if (observed) reconciledIds.push(String(observed._id));
  }
  const ceiling = reservations.reduce((n, r) => n + (cost(r.maxCostMicrousd) ? r.maxCostMicrousd : -Infinity), 0);
  const maxCalls = reservations.reduce((n, r) => n + (cost(r.maxPhysicalCalls) ? r.maxPhysicalCalls : -Infinity), 0);
  const runSpend = run.spentUsd === undefined ? 0 : toMicro(run.spentUsd);
  if (!Number.isSafeInteger(ceiling) || !Number.isSafeInteger(maxCalls) || runSpend === null || total > Math.min(ceiling, hard) || receipts.length > maxCalls || runSpend > hard) return no('SPEND_EXCEEDS_AUTHORITY');
  const byId = (a: any, b: any) => (String(a._id) < String(b._id) ? -1 : 1);
  const settlementDigest = enterpriseDigest({ attemptId: String(run._id), totalCostMicrousd: total, ceiling, hard,
    reservations: [...reservations].sort(byId).map(r => ({ id: String(r._id), digest: r.reservationDigest ?? null, state: r.state })),
    receipts: [...receipts].sort(byId).map(r => ({ id: String(r._id), digest: r.receiptDigest ?? null, cost: r.costMicrousd })),
    reconciliations: reconciledIds.sort() });
  return { ok: true as const, accounting: { basis: 'GOVERNED_INFERENCE_RECEIPTED' as const, settlementDigest, totalCostMicrousd: total, authorizedCeilingMicrousd: Math.min(ceiling, hard),
    reservationIds: [...reservationIds].sort(), receiptIds: receipts.map(r => String(r._id)).sort(), reconciliationIds: reconciledIds.sort(), providerCalls: receipts.length } };
}

export async function evaluateAccountedSettlement(input: { db: any; source: any; verifier: any; tenantId: string; projectId: string; now: number }): Promise<AccountedOutcome> {
  const { db, source, verifier, tenantId, projectId, now } = input;
  if (source.tenantId !== tenantId || source.projectId !== projectId || verifier.tenantId !== tenantId || verifier.projectId !== projectId) return no('ACCOUNTING_SCOPE_MISMATCH');
  const settled = await settleAttempt({ db, run: source, tenantId, projectId, now, requireWorkOrder: true });
  if (!('accounting' in settled)) return settled;
  // The verifier is independent and read-only: either provably spent nothing and made no governed inference call, or its own
  // governed ledger is settled by the same rules. Anything else leaves exposure unaccounted.
  const zero = (verifier.spentUsd ?? 0) === 0 && (verifier.reservedCostUsd ?? 0) === 0 && !verifier.executionCostAuthorization;
  if (zero) {
    const rows = await Promise.all(['inferenceReservations', 'inferencePhysicalIntents', 'inferencePhysicalReceipts'].map(t => readAttempt(db, t, verifier._id)));
    if (rows.every(r => r.length === 0)) return { ok: true, accounting: { ...settled.accounting, verifierAccounting: 'ZERO_SPEND_NO_INFERENCE' } };
    return no('VERIFIER_ACCOUNTING_UNSETTLED');
  }
  if (verifier.executionCostAuthorization) {
    const v = await settleAttempt({ db, run: verifier, tenantId, projectId, now, requireWorkOrder: true });
    if ('accounting' in v) return { ok: true, accounting: { ...settled.accounting, verifierAccounting: 'GOVERNED_INFERENCE_RECEIPTED' } };
  }
  return no('VERIFIER_ACCOUNTING_UNSETTLED');
}
