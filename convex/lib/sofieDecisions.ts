// Structured governance decisions for the Sofie enterprise.read path (G4).
// Derived only from stored Mission, WorkOrder and Attempt records. These are read-only records:
// Sofie cannot answer a decision; the owner decides in Mission Control (responseChannel).
// The legacy free-text `needsYou` is unchanged and still emitted by projectMission.
import { enterpriseDigest } from '../../packages/shared/src/sofieEnterprise';
import { missionDraftNextAction } from './missionDraft';

export const SOFIE_DECISION_KINDS = ['MANDATORY_HUMAN_DECISION', 'FINAL_ACCEPTANCE', 'PUBLICATION_APPROVAL', 'BLOCKED_EXECUTION', 'ROUTINE_EXECUTION'] as const;
export type SofieDecisionKind = typeof SOFIE_DECISION_KINDS[number];
export interface SofieDecision {
  schema: 'sofie-decision/v1'; decisionId: string; kind: SofieDecisionKind; status: 'OPEN' | 'INFORMATIONAL'; actionable: boolean;
  requiredFrom: 'OWNER' | 'OPERATOR' | 'NONE'; subject: { type: 'MISSION' | 'PLAN' | 'WORK_ORDER' | 'ATTEMPT'; id: string };
  code: string; summary: string; binding: { planDigest: string | null; workOrderRevisionId: string | null; candidateRevision: string | null };
  responseChannel: 'MISSION_CONTROL'; expiresAt: number | null; observedAt: number;
}
const MAX_DECISIONS = 100;
const ROUTINE_STATES = new Set(['READY', 'DISPATCHED', 'IN_PROGRESS', 'AWAITING_VERIFICATION', 'REOPENED']);

export function projectDecisions(input: { mission: any; planId: string | null; planDigest: string | null; workOrders: any[]; attempts: any[]; now: number }): SofieDecision[] {
  const { mission, planDigest, now } = input;
  const out: SofieDecision[] = [];
  const add = (d: { kind: SofieDecisionKind; code: string; subject: SofieDecision['subject']; summary: string; requiredFrom?: SofieDecision['requiredFrom'];
    workOrderRevisionId?: string | null; candidateRevision?: string | null; expiresAt?: number | null }) => {
    const routine = d.kind === 'ROUTINE_EXECUTION';
    out.push({ schema: 'sofie-decision/v1', decisionId: enterpriseDigest({ missionId: String(mission._id), kind: d.kind, code: d.code, subject: d.subject }),
      kind: d.kind, status: routine ? 'INFORMATIONAL' : 'OPEN', actionable: !routine, requiredFrom: routine ? 'NONE' : d.requiredFrom ?? 'OWNER',
      subject: d.subject, code: d.code, summary: d.summary,
      binding: { planDigest: planDigest ?? null, workOrderRevisionId: d.workOrderRevisionId ?? null, candidateRevision: d.candidateRevision ?? null },
      responseChannel: 'MISSION_CONTROL', expiresAt: d.expiresAt ?? null, observedAt: now });
  };
  const missionSubject = { type: 'MISSION' as const, id: String(mission._id) };
  if (mission.state === 'DRAFT') add({ kind: 'MANDATORY_HUMAN_DECISION', code: 'MISSION_DRAFT_NEXT_ACTION', subject: missionSubject, summary: missionDraftNextAction(mission) });
  if (mission.state === 'AWAITING_PLAN_APPROVAL') add({ kind: 'MANDATORY_HUMAN_DECISION', code: 'PLAN_APPROVAL_REQUIRED',
    subject: input.planId ? { type: 'PLAN', id: String(input.planId) } : missionSubject, summary: 'Review and approve the canonical Plan before execution.' });
  if (mission.state === 'PLANNING') add({ kind: 'ROUTINE_EXECUTION', code: 'PLANNING_IN_PROGRESS', subject: missionSubject, summary: 'Mission Control is preparing the canonical Plan.' });
  if (mission.requiredHumanAction) add({ kind: 'MANDATORY_HUMAN_DECISION', code: 'MISSION_HUMAN_ACTION_REQUIRED', subject: missionSubject, summary: String(mission.requiredHumanAction) });
  if (mission.blockingReason) add({ kind: 'BLOCKED_EXECUTION', code: 'MISSION_BLOCKED', subject: missionSubject, summary: String(mission.blockingReason), requiredFrom: 'OPERATOR' });
  if (mission.state === 'AWAITING_ACCEPTANCE') add({ kind: 'FINAL_ACCEPTANCE', code: 'MISSION_ACCEPTANCE_REQUIRED', subject: missionSubject,
    summary: 'Owner acceptance of the verified outcome is required. Verification success is evidence, not acceptance.' });
  for (const wo of input.workOrders) {
    const subject = { type: 'WORK_ORDER' as const, id: String(wo._id) }, workOrderRevisionId = wo.currentRevisionId ? String(wo.currentRevisionId) : null;
    if (wo.state === 'BLOCKED' || wo.blockingIssue) add({ kind: 'BLOCKED_EXECUTION', code: 'WORK_ORDER_BLOCKED', subject, workOrderRevisionId, requiredFrom: 'OPERATOR',
      summary: wo.blockingIssue ? `WorkOrder blocked: ${wo.blockingIssue}` : 'WorkOrder is blocked.' });
    else if (wo.state === 'AWAITING_APPROVAL') add({ kind: 'MANDATORY_HUMAN_DECISION', code: 'WORK_ORDER_APPROVAL_REQUIRED', subject, workOrderRevisionId, summary: 'WorkOrder approval is required before execution.' });
    else if (ROUTINE_STATES.has(wo.state)) add({ kind: 'ROUTINE_EXECUTION', code: 'EXECUTION_IN_PROGRESS', subject, workOrderRevisionId, summary: `WorkOrder is ${String(wo.state).toLowerCase().replace(/_/g, ' ')}; no human decision is required.` });
  }
  for (const run of input.attempts) {
    const subject = { type: 'ATTEMPT' as const, id: String(run._id) }, workOrderRevisionId = run.workOrderRevisionId ? String(run.workOrderRevisionId) : null;
    const c = run.factoryContinuation;
    if (c?.status === 'AWAITING_HUMAN_REVIEW') add({ kind: 'MANDATORY_HUMAN_DECISION', code: 'HUMAN_REVIEW_REQUIRED', subject, workOrderRevisionId, candidateRevision: c.candidateRevision ?? null,
      summary: 'Human review of the candidate is required before it can be published.' });
    if (c?.status === 'READY_TO_PUBLISH') add({ kind: 'PUBLICATION_APPROVAL', code: 'PUBLICATION_APPROVAL_REQUIRED', subject, workOrderRevisionId, candidateRevision: c.candidateRevision ?? null,
      expiresAt: c.publicationValidUntil ?? null, summary: 'Publication of the verified candidate requires owner approval. It is separate from Mission acceptance.' });
    if (run.executionQuarantine) add({ kind: 'BLOCKED_EXECUTION', code: 'ATTEMPT_QUARANTINED', subject, workOrderRevisionId, requiredFrom: 'OPERATOR',
      summary: `Attempt quarantined: ${run.executionQuarantine.reason}` });
  }
  const priority = new Map(SOFIE_DECISION_KINDS.map((k, i) => [k, i]));
  return out.sort((a, b) => priority.get(a.kind)! - priority.get(b.kind)! || (a.decisionId < b.decisionId ? -1 : 1)).slice(0, MAX_DECISIONS);
}
