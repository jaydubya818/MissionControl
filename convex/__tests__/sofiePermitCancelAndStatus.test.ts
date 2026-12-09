import {createHmac,randomUUID} from 'node:crypto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {getFunctionName} from 'convex/server';
import {requestCancel,readStatus} from '../sofieExecutionPermitState';
import {requestCancel as requestCancelAction,readStatus as readStatusAction} from '../sofieExecutionPermits';
import {canonicalServiceCommand} from '../lib/serviceCommandAuth';
import {sha256Hex} from '../../packages/shared/src/canonicalDigest';
import {permitDigest} from '../../packages/shared/src/executionPermit';
import {permitFixture} from './executionPermitFixture.fixture';

// MyEve -> MissionControl cancellation and permit status readback for an installed Sofie connection.
// Real envelope authentication (HMAC over the canonical service command) against an in-memory database.
const SECRET='s'.repeat(48);
type Row=Record<string,any>;
function database(rows:Record<string,Row>) {
  const tables:Record<string,Row[]>={};let next=0;
  const find=(id:string)=>rows[id]??Object.values(tables).flat().find(r=>r._id===id)??null;
  return {tables,
    get:vi.fn(async(id:string)=>find(id)),
    insert:vi.fn(async(table:string,doc:Row)=>{const _id=`${table}:${++next}`;(tables[table]??=[]).push({_id,...doc});return _id;}),
    patch:vi.fn(async(id:string,patch:Row)=>{const row=find(id);if(!row)throw Error('missing '+id);Object.assign(row,patch);}),
    query:(table:string)=>({withIndex:(_index:string,build?:(q:any)=>any)=>{
      const eqs:[string,unknown][]=[],q:any={eq:(field:string,value:unknown)=>{eqs.push([field,value]);return q;}};build?.(q);
      const match=()=>(tables[table]??[]).filter(r=>eqs.every(([f,v])=>r[f]===v));
      return {unique:async()=>{const m=match();if(m.length>1)throw Error('not unique');return m[0]??null;},first:async()=>match()[0]??null,take:async(n:number)=>match().slice(0,n)};
    }}),
  };
}
function setup() {
  const f=permitFixture();vi.spyOn(Date,'now').mockReturnValue(f.now);
  const rows:Record<string,Row>={
    connection:{_id:'connection',installedEnrollment:f.enrollment,ownerId:'operator',projectId:'project',tenantId:'tenant',keyId:'key-1',expiresAt:f.now+600000},
    operator:{_id:'operator',authId:'clerk-subject',tenantId:'tenant',active:true},
    project:{_id:'project',tenantId:'tenant',metadata:{sofieMode:'INSTALLED_NONPRODUCTION',productionAuthority:false}},
    mission:{_id:'mission',state:'IN_PROGRESS',currentPlanId:'plan',tenantId:'tenant',projectId:'project',ownerOperatorId:'operator',metadata:{proposalId:'proposal'}},
    proposal:{_id:'proposal',connectionId:'connection',ownerId:'operator',projectId:'project',tenantId:'tenant',missionId:'mission'},
    workorder:{_id:'workorder',state:'IN_PROGRESS',currentRevisionId:'revision',missionId:'mission',tenantId:'tenant',projectId:'project'},
    workorder2:{_id:'workorder2',state:'DONE',currentRevisionId:'revision-b',missionId:'mission',tenantId:'tenant',projectId:'project'},
    foreignMission:{_id:'foreignMission',state:'IN_PROGRESS',tenantId:'tenant',projectId:'project',ownerOperatorId:'someone-else',metadata:{proposalId:'proposal'}},
    unsubmittedMission:{_id:'unsubmittedMission',state:'IN_PROGRESS',tenantId:'tenant',projectId:'project',ownerOperatorId:'operator',metadata:{proposalId:'other-proposal'}},
    otherProposal:{_id:'other-proposal',connectionId:'foreign-connection',ownerId:'operator',projectId:'project',tenantId:'tenant',missionId:'unsubmittedMission'},
    foreignWorkOrder:{_id:'foreignWorkOrder',state:'IN_PROGRESS',missionId:'foreignMission',tenantId:'tenant',projectId:'project'},
    approval:{_id:'approval',status:'APPROVED'},
    permit:{_id:'permit',connectionId:'connection',ownerId:'operator',projectId:'project',tenantId:'tenant',missionId:'mission',workOrderId:'workorder',
      approvalId:'approval',document:f.document,permitSha256:permitDigest(f.document)},
    other:{_id:'other',connectionId:'foreign-connection',ownerId:'operator',projectId:'project',tenantId:'tenant',missionId:'mission',workOrderId:'workorder',
      approvalId:'approval',document:f.document,permitSha256:permitDigest(f.document)},
  };
  const db=database(rows);db.tables.enterpriseExecutionPermits=['permit','other'].map(id=>rows[id]);
  const ctx:any={db,auth:{getUserIdentity:async()=>null},scheduler:{runAfter:vi.fn()}};
  return {f,rows,db,ctx};
}
function signed(capability:string,payload:unknown,options:{commandId?:string;secret?:string;now:number}) {
  const payloadJson=JSON.stringify(payload);
  const unsigned={serviceId:'myeve-sofie-readiness-v1',capability,projectId:'project',repositoryId:'connection:connection',commandId:options.commandId??randomUUID(),
    issuedAt:options.now,expiresAt:options.now+60000,payloadDigest:`sha256=${sha256Hex(payloadJson)}`};
  const signature='sha256='+createHmac('sha256',options.secret??SECRET).update(canonicalServiceCommand(unsigned)).digest('hex');
  return {envelope:{...unsigned,signature},payloadJson};
}
const handler=(fn:unknown)=>(fn as {_handler:(ctx:any,args:any)=>Promise<any>})._handler;
const cancelPayload=(over:Record<string,unknown>={})=>({schema:'mc-permit-cancel-request/v1',connectionId:'connection',permitId:'permit',correlationId:'myeve-work:work:cancel:1',reason:'OWNER_CANCELED_WORK',...over});
const statusPayload=(over:Record<string,unknown>={})=>({schema:'mc-permit-status-read/v1',connectionId:'connection',permitId:'permit',...over});
const cancel=(s:ReturnType<typeof setup>,payload:unknown=cancelPayload(),options:{commandId?:string;secret?:string;capability?:string}={})=>
  handler(requestCancel)(s.ctx,signed(options.capability??'enterprise.requestPermitCancel',payload,{...options,now:s.f.now}));
const status=(s:ReturnType<typeof setup>,payload:unknown=statusPayload(),options:{secret?:string;capability?:string}={})=>
  handler(readStatus)(s.ctx,signed(options.capability??'enterprise.readPermitStatus',payload,{...options,now:s.f.now}));

beforeEach(()=>{
  vi.stubEnv('MC_SOFIE_INSTALLED_ORIGINS',JSON.stringify({environment:'APPROVED_NONPRODUCTION',issuer:'https://mc.example.test',audience:'https://eve.example.test'}));
  vi.stubEnv('MC_SOFIE_CONNECTION_SECRETS',JSON.stringify({connection:{secret:SECRET,keyId:'key-1'}}));
  vi.stubEnv('MC_SOFIE_CONTROL_DELIVERY_ENABLED','false');
});
afterEach(()=>{vi.unstubAllEnvs();vi.restoreAllMocks();});

it('MyEve cancel revokes only its own permit through the MissionControl permit authority, leaving Mission, WorkOrder and accounting to MissionControl',async()=>{
  const s=setup();
  const result=await cancel(s);
  expect(result).toMatchObject({schema:'mc-permit-cancel/v1',permitId:'permit',correlationId:'myeve-work:work:cancel:1',replay:false,
    admission:'DENIED_NEW_PERMITS',control:{sequence:1,operation:'revoke'},authority:'PENDING_BACKEND',cleanup:'PENDING_BACKEND',
    mission:'UNCHANGED',workOrder:'UNCHANGED',accounting:'UNCHANGED',executionAuthority:'NONE'});
  expect(s.rows.permit.revokedAt).toBe(s.f.now);
  expect(s.rows.permit.control).toMatchObject({sequence:1,operation:'revoke',reason:'MYEVE_OWNER_CANCELED_WORK'});
  expect(s.rows.approval.revokedAt).toBe(s.f.now);
  expect(s.rows.mission.state).toBe('IN_PROGRESS');
  expect(s.rows.workorder.state).toBe('IN_PROGRESS');
  expect(s.db.tables.enterprisePermitCancelRequests).toHaveLength(1);
  expect(s.db.tables.missionEvents.map(e=>e.eventType)).toEqual(['INSTALLED_PERMIT_REVOKE_REQUESTED','INSTALLED_PERMIT_CANCEL_REQUESTED']);
  expect(s.db.tables.missionEvents[1]).toMatchObject({workOrderId:'workorder',metadata:{permitId:'permit',correlationId:'myeve-work:work:cancel:1',reason:'OWNER_CANCELED_WORK'}});
});

it('correlates retries by the caller-supplied correlation id, not the per-call command id',async()=>{
  const s=setup();
  await cancel(s,cancelPayload(),{commandId:'first-command'});
  const retry=await cancel(s,cancelPayload(),{commandId:'second-command'});
  expect(retry).toMatchObject({replay:true,control:{sequence:1,operation:'revoke'}});
  expect(s.db.tables.enterprisePermitCancelRequests).toHaveLength(1);
  expect(s.db.tables.enterprisePermitCancelRequests[0]).toMatchObject({commandId:'first-command',correlationId:'myeve-work:work:cancel:1'});
  expect(s.db.tables.missionEvents.filter(e=>e.eventType==='INSTALLED_PERMIT_CANCEL_REQUESTED')).toHaveLength(1);
});

it('denies reuse of a correlation id for a different cancellation',async()=>{
  const s=setup();
  await cancel(s);
  await expect(cancel(s,cancelPayload({reason:'WORK_ABANDONED'}))).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
});

it('upgrades a Plan-supersession disable_new control to a revoke fence',async()=>{
  const s=setup();
  s.rows.permit.revokedAt=s.f.now-10;s.rows.permit.control={sequence:1,operation:'disable_new',reason:'PLAN_SUPERSEDED',requestedAt:s.f.now-10};
  expect(await cancel(s)).toMatchObject({control:{sequence:2,operation:'revoke'}});
});

for(const [name,run] of Object.entries({
  'a permit of another connection':(s:any)=>cancel(s,cancelPayload({permitId:'other'})),
  'a wrong connection secret':(s:any)=>cancel(s,cancelPayload(),{secret:'x'.repeat(48)}),
  'an envelope signed for another capability':(s:any)=>cancel(s,cancelPayload(),{capability:'enterprise.readPermitControl'}),
  'an unknown reason':(s:any)=>cancel(s,cancelPayload({reason:'CANCEL_MISSION'})),
  'an unsafe correlation id':(s:any)=>cancel(s,cancelPayload({correlationId:'has space'})),
  'an extra field':(s:any)=>cancel(s,{...cancelPayload(),workOrderState:'CANCELED'}),
  'a wrong schema':(s:any)=>cancel(s,cancelPayload({schema:'mc-permit-control-read/v1'})),
}))it(`denies cancellation with ${name} and changes nothing`,async()=>{
  const s=setup();
  await expect(run(s)).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  expect(s.db.insert).not.toHaveBeenCalled();expect(s.db.patch).not.toHaveBeenCalled();
});

it('status readback reports MissionControl-side truth and admission correlation without writing',async()=>{
  const s=setup();
  s.db.tables.enterprisePermitAdmissionReceipts=[
    {_id:'r1',kind:'CHALLENGE',permitId:'permit',commandId:'read-1'},
    {_id:'r2',kind:'ADMISSION',permitId:'permit',commandId:'admit-1'},
    {_id:'r3',kind:'ADMISSION',permitId:'permit',commandId:'admit-2'},
  ];
  const result=await status(s);
  expect(result).toMatchObject({schema:'mc-permit-status/v1',permitId:'permit',permitSha256:s.rows.permit.permitSha256,missionId:'mission',planId:'plan',
    workOrderId:'workorder',workOrderRevisionId:'revision',work:{id:'work',version:1,generation:1},status:'OWNER_APPROVED',
    mission:{state:'IN_PROGRESS',planCurrent:true},workOrder:{state:'IN_PROGRESS',revisionCurrent:true},
    admissions:{commandIds:['admit-1','admit-2'],truncated:false},control:null,observedAt:s.f.now,executionAuthority:'NONE'});
  expect(s.db.insert).not.toHaveBeenCalled();expect(s.db.patch).not.toHaveBeenCalled();
});

it('status readback exposes stale bindings and pending cancellation',async()=>{
  const s=setup();
  s.rows.workorder.currentRevisionId='revision-2';s.rows.mission.currentPlanId='plan-2';
  await cancel(s);
  expect(await status(s)).toMatchObject({status:'REVOKED',mission:{planCurrent:false},workOrder:{revisionCurrent:false},
    control:{sequence:1,operation:'revoke',reason:'MYEVE_OWNER_CANCELED_WORK',authority:'PENDING_BACKEND',cleanup:'PENDING_BACKEND'}});
});

for(const [name,run] of Object.entries({
  'a permit of another connection':(s:any)=>status(s,statusPayload({permitId:'other'})),
  'a wrong connection secret':(s:any)=>status(s,statusPayload(),{secret:'x'.repeat(48)}),
  'an envelope signed for another capability':(s:any)=>status(s,statusPayload(),{capability:'enterprise.requestPermitCancel'}),
  'an extra field':(s:any)=>status(s,{...statusPayload(),include:'all'}),
}))it(`denies status readback with ${name}`,async()=>{const s=setup();await expect(run(s)).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');});

it('public actions authenticate the exact capability before reaching MissionControl state',async()=>{
  const s=setup(),runMutation=vi.fn(async()=>({ok:true}));
  const cancelArgs=signed('enterprise.requestPermitCancel',cancelPayload(),{now:s.f.now});
  expect(await handler(requestCancelAction)({runMutation},cancelArgs)).toEqual({ok:true});
  expect(getFunctionName((runMutation.mock.calls[0] as any)[0])).toBe('sofieExecutionPermitState:requestCancel');
  const statusArgs=signed('enterprise.readPermitStatus',statusPayload(),{now:s.f.now});
  await handler(readStatusAction)({runMutation},statusArgs);
  expect(getFunctionName((runMutation.mock.calls[1] as any)[0])).toBe('sofieExecutionPermitState:readStatus');
  runMutation.mockClear();
  await expect(handler(requestCancelAction)({runMutation},statusArgs)).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  await expect(handler(readStatusAction)({runMutation},cancelArgs)).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  expect(runMutation).not.toHaveBeenCalled();
});

// ---- Server-side state guard (requestCancel cannot cancel verified or complete work) ----
for(const [name,mutate] of Object.entries({
  'a DONE WorkOrder':(s:any)=>{s.rows.workorder.state='DONE';},
  'a CANCELED WorkOrder':(s:any)=>{s.rows.workorder.state='CANCELED';},
  'a SUPERSEDED WorkOrder':(s:any)=>{s.rows.workorder.state='SUPERSEDED';},
  'a Mission awaiting acceptance':(s:any)=>{s.rows.mission.state='AWAITING_ACCEPTANCE';},
  'a DONE Mission':(s:any)=>{s.rows.mission.state='DONE';},
}))it(`refuses to cancel ${name} and changes nothing`,async()=>{
  const s=setup();mutate(s);
  await expect(cancel(s)).rejects.toThrow('PERMIT_CANCEL_REFUSED_TERMINAL_STATE');
  expect(s.db.insert).not.toHaveBeenCalled();expect(s.db.patch).not.toHaveBeenCalled();
  expect(s.rows.permit.revokedAt).toBeUndefined();
});
it('still cancels non-terminal work in every other state',async()=>{
  for(const [m,w] of [['READY','DRAFT'],['IN_PROGRESS','BLOCKED'],['AWAITING_VALIDATION','AWAITING_VERIFICATION'],['PLANNING','REOPENED']]){
    const s=setup();s.rows.mission.state=m;s.rows.workorder.state=w;
    expect(await cancel(s)).toMatchObject({replay:false,admission:'DENIED_NEW_PERMITS'});
  }
});
it('keeps a recorded cancellation idempotent after the work later becomes terminal',async()=>{
  const s=setup();
  const first=await cancel(s,cancelPayload(),{commandId:'c1'});
  s.rows.workorder.state='DONE';s.rows.mission.state='AWAITING_ACCEPTANCE';
  expect(await cancel(s,cancelPayload(),{commandId:'c2'})).toMatchObject({replay:true,permitId:first.permitId,control:first.control});
  expect(s.db.tables.enterprisePermitCancelRequests).toHaveLength(1);
});
it('denies a changed cancellation under an existing correlation id even once work is terminal',async()=>{
  const s=setup();await cancel(s);s.rows.workorder.state='DONE';
  await expect(cancel(s,cancelPayload({reason:'WORK_ABANDONED'}))).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
});

// ---- Permit discovery by Mission or WorkOrder (rides the existing readStatus capability; no new public function) ----
const listPayload=(over:Record<string,unknown>={})=>({schema:'mc-permit-list-read/v1',connectionId:'connection',scopeKind:'MISSION',scopeId:'mission',...over});
it('lists this connection\'s permits for a Mission, read-only, never another connection\'s',async()=>{
  const s=setup();
  const r=await status(s,listPayload());
  expect(r).toMatchObject({schema:'mc-permit-list/v1',scopeKind:'MISSION',scopeId:'mission',truncated:false,observedAt:s.f.now,executionAuthority:'NONE',
    mission:{state:'IN_PROGRESS'}});
  expect(r.permits).toHaveLength(1);
  expect(r.permits[0]).toMatchObject({permitId:'permit',permitSha256:s.rows.permit.permitSha256,missionId:'mission',workOrderId:'workorder',planId:'plan',
    workOrderRevisionId:'revision',work:{id:'work'},status:'OWNER_APPROVED',control:null,workOrder:{state:'IN_PROGRESS'}});
  expect(s.db.insert).not.toHaveBeenCalled();expect(s.db.patch).not.toHaveBeenCalled();
});
it('lists permits for one WorkOrder and reports revocation state',async()=>{
  const s=setup();await cancel(s);
  const r=await status(s,listPayload({scopeKind:'WORK_ORDER',scopeId:'workorder'}));
  expect(r.permits.map((p:any)=>[p.permitId,p.status])).toEqual([['permit','REVOKED']]);
  expect(r.permits[0].control).toMatchObject({operation:'revoke',reason:'MYEVE_OWNER_CANCELED_WORK'});
  expect(r.workOrder).toMatchObject({state:'IN_PROGRESS'});
});
it('returns an empty list, not an error or a leak, for a scope this connection does not own',async()=>{
  for(const p of [listPayload({scopeId:'foreignMission'}),listPayload({scopeId:'nope'}),listPayload({scopeKind:'WORK_ORDER',scopeId:'foreignWorkOrder'}),listPayload({scopeKind:'WORK_ORDER',scopeId:'nope'})]){
    const s=setup();expect((await status(s,p)).permits).toEqual([]);
  }
});
it('flags truncation instead of silently dropping permits',async()=>{
  const s=setup();s.db.tables.enterpriseExecutionPermits=Array.from({length:101},(_,i)=>({...s.rows.permit,_id:`p${i}`}));
  const r=await status(s,listPayload());expect(r.permits).toHaveLength(100);expect(r.truncated).toBe(true);
});
for(const [name,payload] of Object.entries({
  'an unknown scope kind':listPayload({scopeKind:'PLAN'}),'an extra field':{...listPayload(),include:'all'},'a missing scope id':{schema:'mc-permit-list-read/v1',connectionId:'connection',scopeKind:'MISSION'},
  'an overlong scope id':listPayload({scopeId:'x'.repeat(201)}),
}))it(`denies permit discovery with ${name}`,async()=>{const s=setup();await expect(status(s,payload)).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');});
it('denies permit discovery with a wrong secret or capability',async()=>{
  const s=setup();
  await expect(status(s,listPayload(),{secret:'x'.repeat(48)})).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  await expect(status(s,listPayload(),{capability:'enterprise.requestPermitCancel'})).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
});

// ---- Mission / WorkOrder scope cancel for the application (reduces authority; MissionControl keeps the decision) ----
const scopePayload=(over:Record<string,unknown>={})=>({schema:'mc-scope-cancel-request/v1',connectionId:'connection',correlationId:'myeve-scope:1',reason:'OWNER_CANCELED_WORK',scopeKind:'MISSION',scopeId:'mission',...over});
it('cancels a Mission scope: revokes only this connection\'s live permits and records an owner-visible request, leaving state to MissionControl',async()=>{
  const s=setup();
  const r=await cancel(s,scopePayload());
  expect(r).toMatchObject({schema:'mc-scope-cancel/v1',scopeKind:'MISSION',scopeId:'mission',correlationId:'myeve-scope:1',replay:false,cancelRequest:'RECORDED',
    revokedPermitIds:['permit'],skippedPermits:[],admission:'DENIED_NEW_PERMITS',mission:'UNCHANGED',workOrder:'UNCHANGED',accounting:'UNCHANGED',ownerDecisionRequired:true,executionAuthority:'NONE'});
  expect(s.rows.permit.revokedAt).toBe(s.f.now);
  expect(s.rows.other.revokedAt).toBeUndefined();
  expect(s.rows.mission.state).toBe('IN_PROGRESS');expect(s.rows.workorder.state).toBe('IN_PROGRESS');
  const events=s.db.tables.missionEvents.filter(e=>e.eventType==='INSTALLED_SCOPE_CANCEL_REQUESTED');
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({missionId:'mission',idempotencyKey:'sofie-scope-cancel:connection:myeve-scope:1',metadata:{scopeKind:'MISSION',reason:'OWNER_CANCELED_WORK',revokedPermitIds:['permit']}});
  expect(s.db.tables.enterprisePermitCancelRequests).toHaveLength(1);
});
it('cancels a WorkOrder scope and touches no other WorkOrder\'s permit',async()=>{
  const s=setup();s.rows.permit2={...s.rows.permit,_id:'permit2',workOrderId:'workorder2'};s.db.tables.enterpriseExecutionPermits.push(s.rows.permit2);
  s.rows.workorder2.state='IN_PROGRESS';
  const r=await cancel(s,scopePayload({scopeKind:'WORK_ORDER',scopeId:'workorder'}));
  expect(r).toMatchObject({scopeKind:'WORK_ORDER',revokedPermitIds:['permit']});
  expect(s.rows.permit2.revokedAt).toBeUndefined();
  expect(s.db.tables.missionEvents.find(e=>e.eventType==='INSTALLED_SCOPE_CANCEL_REQUESTED')).toMatchObject({workOrderId:'workorder'});
});
it('a Mission-scope cancel skips permits on verified or terminal WorkOrders instead of canceling them',async()=>{
  const s=setup();s.rows.permit2={...s.rows.permit,_id:'permit2',workOrderId:'workorder2'};s.db.tables.enterpriseExecutionPermits.push(s.rows.permit2);
  const r=await cancel(s,scopePayload());
  expect(r.revokedPermitIds).toEqual(['permit']);
  expect(r.skippedPermits).toEqual([{permitId:'permit2',reason:'WORK_ORDER_TERMINAL'}]);
  expect(s.rows.permit2.revokedAt).toBeUndefined();
});
it('is idempotent by correlation id, including a scope with no live permit and after the work becomes terminal',async()=>{
  const s=setup();
  const first=await cancel(s,scopePayload(),{commandId:'a'});
  s.rows.mission.state='AWAITING_ACCEPTANCE';
  const retry=await cancel(s,scopePayload(),{commandId:'b'});
  expect(retry).toMatchObject({replay:true,revokedPermitIds:first.revokedPermitIds,cancelRequest:'RECORDED'});
  expect(s.db.tables.missionEvents.filter(e=>e.eventType==='INSTALLED_SCOPE_CANCEL_REQUESTED')).toHaveLength(1);
  expect(s.db.tables.enterprisePermitCancelRequests).toHaveLength(1);
  const empty=setup();empty.db.tables.enterpriseExecutionPermits=[];
  expect(await cancel(empty,scopePayload())).toMatchObject({replay:false,revokedPermitIds:[],cancelRequest:'RECORDED'});
  expect(await cancel(empty,scopePayload())).toMatchObject({replay:true});
  expect(empty.db.tables.missionEvents.filter(e=>e.eventType==='INSTALLED_SCOPE_CANCEL_REQUESTED')).toHaveLength(1);
});
it('denies reuse of a scope correlation id for a different scope or reason',async()=>{
  const s=setup();await cancel(s,scopePayload());
  await expect(cancel(s,scopePayload({reason:'WORK_ABANDONED'}))).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  await expect(cancel(s,scopePayload({scopeKind:'WORK_ORDER',scopeId:'workorder'}))).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
});
for(const [name,mutate,payload] of [
  ['a Mission awaiting acceptance',(s:any)=>{s.rows.mission.state='AWAITING_ACCEPTANCE';},scopePayload()],
  ['a DONE Mission',(s:any)=>{s.rows.mission.state='DONE';},scopePayload()],
  ['a DONE WorkOrder',(s:any)=>{s.rows.workorder.state='DONE';},scopePayload({scopeKind:'WORK_ORDER',scopeId:'workorder'})],
  ['a CANCELED WorkOrder',(s:any)=>{s.rows.workorder.state='CANCELED';},scopePayload({scopeKind:'WORK_ORDER',scopeId:'workorder'})],
  ['a SUPERSEDED WorkOrder',(s:any)=>{s.rows.workorder.state='SUPERSEDED';},scopePayload({scopeKind:'WORK_ORDER',scopeId:'workorder'})],
] as const)it(`refuses scope cancel of ${name} and changes nothing`,async()=>{
  const s=setup();mutate(s);
  await expect(cancel(s,payload)).rejects.toThrow('PERMIT_CANCEL_REFUSED_TERMINAL_STATE');
  expect(s.db.insert).not.toHaveBeenCalled();expect(s.db.patch).not.toHaveBeenCalled();
});
for(const [name,payload] of Object.entries({
  'a Mission owned by someone else':scopePayload({scopeId:'foreignMission'}),
  'a Mission this connection never submitted':scopePayload({scopeId:'unsubmittedMission'}),
  'a WorkOrder of a foreign Mission':scopePayload({scopeKind:'WORK_ORDER',scopeId:'foreignWorkOrder'}),
  'an unknown scope':scopePayload({scopeId:'nope'}),
  'an unknown scope kind':scopePayload({scopeKind:'PLAN'}),
  'an extra field':{...scopePayload(),state:'CANCELED'},
  'an unsafe correlation id':scopePayload({correlationId:'has space'}),
  'an unknown reason':scopePayload({reason:'CANCEL_MISSION'}),
}))it(`denies scope cancel for ${name} and changes nothing`,async()=>{
  const s=setup();
  await expect(cancel(s,payload)).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  expect(s.db.insert).not.toHaveBeenCalled();expect(s.db.patch).not.toHaveBeenCalled();
});
it('denies scope cancel under a wrong secret or capability',async()=>{
  const s=setup();
  await expect(cancel(s,scopePayload(),{secret:'x'.repeat(48)})).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  await expect(cancel(s,scopePayload(),{capability:'enterprise.readPermitStatus'})).rejects.toThrow('MISSIONCONTROL_PERMIT_DENIED');
  expect(s.db.insert).not.toHaveBeenCalled();
});
