import {createHmac} from 'node:crypto';
import {afterEach,expect,it,vi} from 'vitest';
import {authorizeAdmission} from '../sofieExecutionPermitState';
import {currentConnection} from '../lib/sofieEnterpriseAuthority';
import {installedEnrollment,installedServiceSecret} from '../lib/installedSofieConnection';
import {requireCapabilityAdmission} from '../lib/capabilityAdmission';
import {canonicalServiceCommand} from '../lib/serviceCommandAuth';
import {sha256Hex} from '../../packages/shared/src/canonicalDigest';
import {enterpriseDigest} from '../../packages/shared/src/sofieEnterprise';
import {canonicalPermitJson,permitDigest} from '../../packages/shared/src/executionPermit';
import {permitFixture} from './executionPermitFixture.fixture';

// Service-path admission (enterprise.authorizeAdmission) for an installed Sofie permit: stale WorkOrder bindings and
// repeated admissions under fresh command ids. Real envelope HMAC; connection/enrollment/policy lookups are stubbed.
vi.mock('../lib/sofieEnterpriseAuthority',async original=>({...await original<any>(),currentConnection:vi.fn()}));
vi.mock('../lib/installedSofieConnection',async original=>({...await original<any>(),installedEnrollment:vi.fn(),installedServiceSecret:vi.fn()}));
vi.mock('../lib/capabilityAdmission',async original=>({...await original<any>(),requireCapabilityAdmission:vi.fn(),capabilityPolicyOwnerId:()=>'eve-owner'}));
const SECRET='s'.repeat(48);
afterEach(()=>vi.restoreAllMocks());
function setup() {
  const f=permitFixture(),clock={now:f.now};vi.spyOn(Date,'now').mockImplementation(()=>clock.now);
  const connection={_id:'connection',ownerId:'operator',projectId:'project',tenantId:'tenant',ownerMemberId:'member'},owner={_id:'operator',authId:'clerk-subject',tenantId:'tenant',active:true},project={_id:'project'};
  vi.mocked(currentConnection).mockResolvedValue({connection,owner,project} as any);
  vi.mocked(installedEnrollment).mockResolvedValue({enrollment:f.enrollment} as any);
  vi.mocked(installedServiceSecret).mockReturnValue(SECRET);
  vi.mocked(requireCapabilityAdmission).mockResolvedValue({budgetMicros:2_000_000,expiresAt:f.now+600000} as any);
  const proposal:any={_id:'proposal',connectionId:'connection',tenantId:'tenant',projectId:'project',ownerId:'operator',intentKey:'intent',proposal:{title:'delivery'},authorizedAt:f.now,expiresAt:f.now+600000,missionId:'mission'};
  proposal.digest=enterpriseDigest({connectionId:'connection',tenantId:'tenant',projectId:'project',ownerId:'operator',intentKey:'intent',proposal:proposal.proposal});proposal.authorizedDigest=proposal.digest;
  const plan:any={_id:'plan',tenantId:'tenant',projectId:'project',missionId:'mission',status:'APPROVED',revisionNumber:1,approvedBy:'operator',decidedActorSource:'AUTHENTICATED',approvedAt:f.now,releasedWorkOrderIds:['workorder']};
  f.document.planDigest=enterpriseDigest(plan);
  const approval:any={_id:'approval',tenantId:'tenant',projectId:'project',workOrderId:'workorder',workOrderRevisionNumber:1,approvalType:'INSTALLED_EXECUTION_PERMIT',approver:'operator',status:'APPROVED',decision:'APPROVE',expiresAt:f.now+300000,
    metadata:{authenticatedSubject:'clerk-subject',planDigest:f.document.planDigest,workBinding:canonicalPermitJson(f.document.work),admissionBinding:canonicalPermitJson(f.document.admission)}};
  f.document.approvalDigest=enterpriseDigest(approval);
  const rows:Record<string,any>={operator:owner,proposal,plan,approval,
    mission:{_id:'mission',ownerOperatorId:'operator',tenantId:'tenant',projectId:'project',currentPlanId:'plan',state:'IN_PROGRESS'},
    workorder:{_id:'workorder',tenantId:'tenant',projectId:'project',missionId:'mission',missionPlanId:'plan',missionPlanRevision:1,currentRevisionId:'revision',currentRevisionNumber:1,state:'READY'},
    revision:{_id:'revision',workOrderId:'workorder',tenantId:'tenant',projectId:'project',status:'APPLIED',revisionNumber:1},
    permit:{_id:'permit',connectionId:'connection',proposalId:'proposal',ownerId:'operator',workOrderId:'workorder',missionId:'mission',approvalId:'approval',document:f.document,permitSha256:permitDigest(f.document)}};
  const receipts:any[]=[];let next=0;
  const db={get:async(id:string)=>rows[id]??receipts.find(r=>r._id===id)??null,
    insert:vi.fn(async(table:string,doc:any)=>{if(table!=='enterprisePermitAdmissionReceipts')throw Error('unexpected '+table);const _id='receipt:'+(++next);receipts.push({_id,...doc});return _id;}),
    patch:vi.fn(),
    query:(table:string)=>({withIndex:(_i:string,build:(q:any)=>any)=>{
      if(table!=='enterprisePermitAdmissionReceipts')throw Error('unexpected '+table);
      const eqs:[string,unknown][]=[],q:any={eq:(k:string,v:unknown)=>{eqs.push([k,v]);return q;}};build(q);
      let match=receipts.filter(r=>eqs.every(([k,v])=>r[k]===v));
      const api:any={order:(o:string)=>{if(o==='desc')match=[...match].reverse();return api;},first:async()=>match[0]??null,
        unique:async()=>{if(match.length>1)throw Error('not unique');return match[0]??null;},take:async(n:number)=>match.slice(0,n)};
      return api;}})};
  const admit=(commandId:string)=>{
    const payloadJson=JSON.stringify({schema:'mc-admission-challenge/v1',connectionId:'connection',permitId:'permit',permitSha256:rows.permit.permitSha256,
      challenge:'ab'.repeat(16),work:f.document.work,capabilityPermits:{myeve:{message:'m',keyId:'k',signature:'s'},relay:{message:'m',keyId:'k',signature:'s'}}});
    const unsigned={serviceId:'myeve-sofie-readiness-v1',capability:'enterprise.authorizeAdmission',projectId:'project',repositoryId:'connection:connection',commandId,
      issuedAt:clock.now,expiresAt:clock.now+60000,payloadDigest:`sha256=${sha256Hex(payloadJson)}`};
    const envelope={...unsigned,signature:'sha256='+createHmac('sha256',SECRET).update(canonicalServiceCommand(unsigned)).digest('hex')};
    return (authorizeAdmission as any)._handler({db,auth:{getUserIdentity:async()=>null}},{envelope,payloadJson});
  };
  return {f,rows,receipts,db,clock,admit};
}

it('admits the current exact binding once',async()=>{
  const s=setup();
  expect((await s.admit('admit-1')).document).toMatchObject({schema:'mc-admission-receipt/v1',commandId:'admit-1',permitId:'permit'});
  expect(s.receipts).toHaveLength(1);
});

for(const [name,change] of Object.entries({
  'superseded WorkOrder':(s:any)=>{s.rows.workorder.state='SUPERSEDED';},
  'canceled WorkOrder':(s:any)=>{s.rows.workorder.state='CANCELED';},
  'applied revision change':(s:any)=>{s.rows.workorder.currentRevisionId='revision-2';s.rows.workorder.currentRevisionNumber=2;
    s.rows['revision-2']={_id:'revision-2',workOrderId:'workorder',tenantId:'tenant',projectId:'project',status:'APPLIED',revisionNumber:2};},
}))it(`denies new admission for a ${name} without writing a receipt (permit not revoked, no control)`,async()=>{
  const s=setup();change(s);
  await expect(s.admit('admit-1')).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  expect(s.db.insert).not.toHaveBeenCalled();
  expect(s.rows.permit.revokedAt).toBeUndefined();expect(s.rows.permit.control).toBeUndefined();
});

it('replays the same command id without a new receipt',async()=>{
  const s=setup();
  const first=await s.admit('admit-1');
  expect((await s.admit('admit-1')).document).toEqual(first.document);
  expect(s.receipts).toHaveLength(1);
});

// CHARACTERIZATION of an open defect (ws-F lead 2, CONFIRMED): a fresh command id obtains a second concurrently live
// ADMISSION receipt for the same permit. Not fixed here: scripts/qualification/installed-permit-convex.mjs:61-77
// legitimately re-admits under a fresh id within the receipt lifetime after a policy epoch change, so a per-permit
// live-receipt rule needs a coordinated design (supersede on epoch change, or MyEve reuses its admission command id).
// When that fix lands, invert this expectation.
it('currently issues a second live admission receipt for the same permit under a fresh command id',async()=>{
  const s=setup();
  const first=await s.admit('admit-1'),second=await s.admit('admit-2');
  expect(second.document.expiresAt).toBeGreaterThan(Date.now());expect(first.document.expiresAt).toBeGreaterThan(Date.now());
  expect(s.receipts.filter(r=>r.kind==='ADMISSION').map(r=>r.commandId)).toEqual(['admit-1','admit-2']);
});
