import {currentFactoryObservation} from './sofieFactoryResultState';
import { revokePermit, permitControlDocument, permitControlDigest } from './lib/permitLifecycle';
import { capabilityBindings, capabilityPolicyScope } from './capabilityPolicy';
import { admissionActionDigest, type AdmissionChallenge as PolicyAdmissionChallenge } from './lib/capabilityOrderingWire';
import { requireCapabilityReceiverRecovery } from './lib/capabilityReceiverRecovery';
import { capabilityReceiverConfigured } from './lib/capabilityReceivers';
import { sha256Hex } from '../packages/shared/src/canonicalDigest';
import { capabilityPolicyOwnerId, requireCapabilityAdmission } from './lib/capabilityAdmission';
import { v } from 'convex/values';
import { mutation, query } from './lib/missionScopedFunctions';
import { internalMutation } from './_generated/server';
import { admissionReceipt, canonicalPermitJson, parseAdmissionChallenge, parseExecutionPermit, parsePermitAdmission, parsePermitWork, permitDenied, permitDigest, requirePermitEnrollment } from '../packages/shared/src/executionPermit';
import { enterpriseDigest, SOFIE_APPLICATION } from '../packages/shared/src/sofieEnterprise';
import { authenticatePermitCommand, currentPermit, permitConnection, permitMission, permitLifecycleOwner } from './lib/executionPermitAuthority';
import type { MutationCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';

export const commandEnvelope = v.object({serviceId:v.string(),capability:v.string(),projectId:v.string(),repositoryId:v.string(),commandId:v.string(),issuedAt:v.number(),expiresAt:v.number(),payloadDigest:v.string(),signature:v.string()});
export const approveArgs = { projectId:v.id('projects'), connectionId:v.id('enterpriseAppConnections'), proposalId:v.id('enterpriseMissionProposals'),
  workOrderId:v.id('workOrders'), expectedPlanDigest:v.string(), expectedWorkOrderRevisionId:v.id('workOrderRevisions'), work:v.any(), admission:v.any(), idempotencyKey:v.string() };
export async function approveExecutionPermit(ctx: MutationCtx,args: any) {
  if(!await ctx.auth.getUserIdentity())return permitDenied();
  const live = await permitMission(ctx,args.connectionId,args.proposalId,args.workOrderId,args.expectedPlanDigest,true);
  if (args.projectId !== live.project._id || args.expectedWorkOrderRevisionId !== live.workOrder.currentRevisionId
    || !/^[A-Za-z0-9._:-]{1,160}$/.test(args.idempotencyKey)) return permitDenied();
  const work = parsePermitWork(args.work), admission = parsePermitAdmission(args.admission), now=Date.now();
  const requestDigest=enterpriseDigest({...args,work,admission});
  const prior=await ctx.db.query('enterpriseExecutionPermits').withIndex('by_connection_intent',q=>q.eq('connectionId',args.connectionId).eq('intentKey',args.idempotencyKey)).unique();
  if(prior) {
    if(prior.requestDigest!==requestDigest) return permitDenied();
    const current=await currentPermit(ctx,prior._id,true); return {document:current.document,enrollment:current.enrollment};
  }
  const binding=canonicalPermitJson({installationId:live.enrollment.installationId,missionId:live.mission._id,planId:live.plan._id,
    workOrderId:live.workOrder._id,revisionId:live.workOrder.currentRevisionId,work});
  const existing=await ctx.db.query('enterpriseExecutionPermits').withIndex('by_binding',q=>q.eq('binding',binding)).unique();
  if(existing) {
    const current=await currentPermit(ctx,existing._id,true);
    if(canonicalPermitJson(current.document.admission)!==canonicalPermitJson(admission)) return permitDenied();
    return {document:current.document,enrollment:current.enrollment};
  }
  const expiresAt=Math.min(now+300000,live.enrollment.expiresAt,live.connection.expiresAt,live.proposal.expiresAt);
  const approvalId=await ctx.db.insert('approvalDecisions',{tenantId:live.connection.tenantId,projectId:live.project._id,workOrderId:live.workOrder._id,
    approvalType:'INSTALLED_EXECUTION_PERMIT',requestedAction:'Bind existing MyEve Work to this approved Mission Plan and WorkOrder revision',riskLevel:'HIGH',
    approver:live.owner._id,status:'APPROVED',decision:'APPROVE',workOrderRevisionNumber:live.workOrder.currentRevisionNumber,expiresAt,createdAt:now,decidedAt:now,
    metadata:{authenticatedSubject:live.enrollment.ownerSubject,planDigest:args.expectedPlanDigest,workBinding:canonicalPermitJson(work),admissionBinding:canonicalPermitJson(admission)}});
  const approval=await ctx.db.get(approvalId);
  const permitId=await ctx.db.insert('enterpriseExecutionPermits',{connectionId:args.connectionId,proposalId:args.proposalId,projectId:live.project._id,
    tenantId:live.connection.tenantId,ownerId:live.owner._id,missionId:live.mission._id,workOrderId:live.workOrder._id,approvalId,
    intentKey:args.idempotencyKey,requestDigest,binding,workKey:canonicalPermitJson(work),document:null,permitSha256:'',createdAt:now});
  const e=live.enrollment;
  const document=parseExecutionPermit({schema:'mc-execution-permit/v1',permitId,issuer:e.issuer,audience:e.audience,issuedAt:now,expiresAt,
    installationId:e.installationId,connectionId:e.connectionId,enrollmentRevision:e.revision,ownerId:e.ownerId,ownerSubject:e.ownerSubject,
    missionControlOwnerId:e.missionControlOwnerId,tenantId:e.tenantId,projectId:e.projectId,missionId:live.mission._id,planId:live.plan._id,
    planDigest:args.expectedPlanDigest,workOrderId:live.workOrder._id,workOrderRevisionId:live.workOrder.currentRevisionId,
    approvalId,approvalDigest:enterpriseDigest(approval),work,admission});
  requirePermitEnrollment(document,e,now);
  await ctx.db.patch(permitId,{document,permitSha256:permitDigest(document)});
  await ctx.db.insert('missionEvents',{missionId:live.mission._id,tenantId:live.connection.tenantId,projectId:live.project._id,eventType:'INSTALLED_PERMIT_APPROVED',
    actorType:'HUMAN',actorId:live.owner._id,timestamp:now,summary:'Owner approved exact existing Work binding; backend admission and accounting remain required',
    metadata:{permitId,approvalId,workId:work.id,planDigest:document.planDigest}});
  return {document,enrollment:e};
}
export const approve = mutation({args:approveArgs,handler:approveExecutionPermit});
function permitStatus(row:{revokedAt?:number;control?:{operation:string}|null;document:unknown}) {
  return row.revokedAt!==undefined?(row.control?.operation==='disable_new'?'NEW_ADMISSIONS_DENIED':'REVOKED'):parseExecutionPermit(row.document).expiresAt<=Date.now()?'EXPIRED':'OWNER_APPROVED';
}
export const revoke = mutation({args:{projectId:v.id('projects'),permitId:v.id('enterpriseExecutionPermits')},handler:async(ctx,args)=>{
  if(!await ctx.auth.getUserIdentity())return permitDenied();
  const row=await ctx.db.get(args.permitId); if(!row||row.projectId!==args.projectId) return permitDenied();
  await permitLifecycleOwner(ctx,row.connectionId);
  await revokePermit(ctx,row,'OWNER_REVOKED');
  const updated=await ctx.db.get(row._id);
  return {permitId:row._id,admission:'DENIED_NEW_PERMITS',authority:updated?.control?.acknowledgment?.authority??'PENDING_BACKEND',cleanup:updated?.control?.acknowledgment?.cleanup??'PENDING_BACKEND',accounting:'UNCHANGED'};
}});
export const inspect = query({args:{projectId:v.id('projects'),connectionId:v.id('enterpriseAppConnections')},handler:async(ctx,args)=>{
  if(!await ctx.auth.getUserIdentity())return permitDenied();
  // No writes; the common helper reads only for an authenticated owner.
  const live=await permitLifecycleOwner(ctx as any,args.connectionId); if(live.project._id!==args.projectId) return permitDenied();
  const rows=await ctx.db.query('enterpriseExecutionPermits').withIndex('by_connection_intent',q=>q.eq('connectionId',args.connectionId)).take(101);
  return {mode:'INSTALLED_NONPRODUCTION',installationId:live.enrollment.installationId,truncated:rows.length>100,permits:await Promise.all(rows.slice(0,100).map(async row=>({
    permitId:row._id,missionId:row.missionId,workOrderId:row.workOrderId,work:parseExecutionPermit(row.document).work,
    factoryResult:await currentFactoryObservation(ctx as any,row),
    operation:row.control?.operation??null,status:permitStatus(row),authority:row.control?.acknowledgment?.authority??'PENDING_BACKEND',cleanup:row.control?.acknowledgment?.cleanup??'PENDING_BACKEND'})))};
}});
// Internal-only service transaction authenticates its entire input before reading or writing permit state.
export const authorizeAdmission = internalMutation({args:{envelope:commandEnvelope,payloadJson:v.string()},handler:async(ctx,args)=>{
  let value:unknown; try {value=JSON.parse(args.payloadJson);}catch{return permitDenied();}
  const request=parseAdmissionChallenge(value);
  await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,request.connectionId as Id<'enterpriseAppConnections'>,'enterprise.authorizeAdmission');
  const live=await currentPermit(ctx,request.permitId as Id<'enterpriseExecutionPermits'>,false);
  if(live.connection._id!==request.connectionId) return permitDenied();
  const proposed=admissionReceipt(live.document,request,args.envelope.commandId,Math.min(args.envelope.expiresAt,live.enrollment.expiresAt),Date.now());
  const prior=await ctx.db.query('enterprisePermitAdmissionReceipts').withIndex('by_connection_command',q=>q.eq('connectionId',live.connection._id).eq('commandId',args.envelope.commandId)).unique();
  const policy=await requireCapabilityAdmission(ctx,{...live.mission,ownerMemberId:live.connection.ownerMemberId},false,{
    workId:live.document.work.id,missionId:live.mission._id,generation:live.document.work.generation,capabilityId:'enterprise.fleet',
    args:{operation:'enterprise.authorizeAdmission',permitId:live.row._id,challenge:request.challenge,commandId:args.envelope.commandId},
    nativeSnapshot:{permitSha256:live.row.permitSha256},permits:request.capabilityPermits,
  },{authenticatedOwnerId:live.owner._id,policyOwnerId:capabilityPolicyOwnerId(live.enrollment),installationId:live.enrollment.installationId,replay:!!prior});
  if(!policy||policy.budgetMicros<live.document.admission.maxCostMicrousd) return permitDenied();
  proposed.expiresAt=Math.min(proposed.expiresAt,policy.expiresAt);
  if(proposed.expiresAt<=Date.now())return permitDenied();
  if(prior) {
    if(prior.kind!=='ADMISSION'||prior.payloadDigest!==args.envelope.payloadDigest || prior.permitId!==live.row._id || prior.document.expiresAt<=Date.now()) return permitDenied();
    return {document:prior.document,enrollment:live.enrollment};
  }
  await ctx.db.insert('enterprisePermitAdmissionReceipts',{kind:'ADMISSION',connectionId:live.connection._id,commandId:args.envelope.commandId,permitId:live.row._id,
    payloadDigest:args.envelope.payloadDigest,document:proposed,createdAt:Date.now()});
  return {document:proposed,enrollment:live.enrollment};
}});
export const readForSigning = internalMutation({args:{permitId:v.id('enterpriseExecutionPermits')},handler:async(ctx,args)=>{
  const live=await currentPermit(ctx,args.permitId,true); return {document:live.document,enrollment:live.enrollment};
}});

export const readApproved = internalMutation({args:{envelope:commandEnvelope,payloadJson:v.string()},handler:async(ctx,args)=>{
  let input:any; try{input=JSON.parse(args.payloadJson);}catch{return permitDenied();}
  if(!input||Object.keys(input).sort().join(',')!=='admissionCommandId,challenge,connectionId,schema,work'
    ||input.schema!=='mc-approved-permit-read/v1'||typeof input.connectionId!=='string'
    ||typeof input.admissionCommandId!=='string'||!/^[A-Za-z0-9._:/-]{1,200}$/.test(input.admissionCommandId)
    ||typeof input.challenge!=='string'||!/^[a-f0-9]{32,128}$/.test(input.challenge)) return permitDenied();
  const work=parsePermitWork(input.work);
  await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,input.connectionId,'enterprise.readApprovedPermit');
  const rows=await ctx.db.query('enterpriseExecutionPermits').withIndex('by_connection_work',q=>q.eq('connectionId',input.connectionId).eq('workKey',canonicalPermitJson(work))).take(2);
  if(rows.length!==1) return permitDenied();
  const live=await currentPermit(ctx,rows[0]._id,false);
  const binding=capabilityBindings().find(b=>b.ownerMemberId===live.connection.ownerMemberId&&b.tenantId===live.connection.tenantId&&b.projectId===live.project._id
    &&b.ownerId===capabilityPolicyOwnerId(live.enrollment)&&b.installationId===live.enrollment.installationId);
  if(!binding||!capabilityReceiverConfigured(binding.installationId)) return permitDenied();
  requireCapabilityReceiverRecovery(binding.installationId,binding.incarnation);
  const enrollment=await ctx.db.query('capabilityEnrolledOwners').withIndex('by_owner',q=>q.eq('memberId',binding.ownerMemberId).eq('projectId',binding.projectId)).unique();
  if(!enrollment||enrollment.incarnation!==binding.incarnation||enrollment.installationId!==binding.installationId) return permitDenied();
  const fence=await ctx.db.query('capabilityPolicyFences').withIndex('by_scope',q=>q.eq('scope',capabilityPolicyScope({...binding,authority:'myeve'}))).unique();
  if(!fence||fence.enrollmentVersion!==binding.enrollmentVersion) return permitDenied();
  if(['work','missioncontrol','enterprise.fleet'].includes(fence.capabilityId)&&['disable','pause','revoke'].includes(fence.operation)) return permitDenied();
  const now=Date.now();
  const reference=sha256Hex(args.envelope.commandId+':'+args.envelope.payloadDigest).slice(0,32);
  const challenge:PolicyAdmissionChallenge={kind:'CHALLENGE',authority:'myeve',ownerId:binding.ownerId,organizationId:binding.organizationId,installationId:binding.installationId,
    backendId:binding.backendId,incarnation:binding.incarnation,enrollmentVersion:binding.enrollmentVersion,version:fence.version,policyId:fence.policyId,
    referenceId:[reference.slice(0,8),reference.slice(8,12),reference.slice(12,16),reference.slice(16,20),reference.slice(20)].join('-'),capabilityId:'enterprise.fleet',registryVersion:binding.registryVersion,agentId:binding.agentId,
    workId:work.id,missionId:live.mission._id,workGeneration:work.generation,budgetMicros:live.document.admission.maxCostMicrousd,
    actionDigest:await admissionActionDigest({workId:work.id,missionId:live.mission._id,generation:work.generation,nativeSnapshot:{permitSha256:live.row.permitSha256},
      args:{operation:'enterprise.authorizeAdmission',permitId:live.row._id,challenge:input.challenge,commandId:input.admissionCommandId}}),
    issuedAt:now,expiresAt:Math.min(now+30000,live.document.expiresAt,args.envelope.expiresAt)};
  const prior=await ctx.db.query('enterprisePermitAdmissionReceipts').withIndex('by_connection_command',q=>q.eq('connectionId',live.connection._id).eq('commandId',args.envelope.commandId)).unique();
  if(prior) {
    if(prior.kind!=='CHALLENGE'||prior.payloadDigest!==args.envelope.payloadDigest||prior.permitId!==live.row._id||prior.document.expiresAt<=now
      ||prior.document.version!==fence.version||prior.document.policyId!==fence.policyId) return permitDenied();
    return {document:live.document,enrollment:live.enrollment,challenge:prior.document};
  }
  await ctx.db.insert('enterprisePermitAdmissionReceipts',{kind:'CHALLENGE',connectionId:live.connection._id,commandId:args.envelope.commandId,
    permitId:live.row._id,payloadDigest:args.envelope.payloadDigest,document:challenge,createdAt:now});
  return {document:live.document,enrollment:live.enrollment,challenge};
}});

export const prepare = internalMutation({args:{envelope:commandEnvelope,payloadJson:v.string()},handler:async(ctx,args)=>{
  let input:any;try{input=JSON.parse(args.payloadJson);}catch{return permitDenied();}
  if(!input||Object.keys(input).sort().join(',')!=='admission,connectionId,expectedPlanDigest,expectedWorkOrderRevisionId,idempotencyKey,projectId,proposalId,schema,work,workOrderId'
    ||input.schema!=='mc-permit-request/v1') return permitDenied();
  await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,input.connectionId,'enterprise.preparePermit');
  const live=await permitMission(ctx,input.connectionId,input.proposalId,input.workOrderId,input.expectedPlanDigest,false);
  if(input.projectId!==live.project._id||input.expectedWorkOrderRevisionId!==live.workOrder.currentRevisionId
    ||typeof input.idempotencyKey!=='string'||!/^[A-Za-z0-9._:-]{1,160}$/.test(input.idempotencyKey)) return permitDenied();
  const work=parsePermitWork(input.work),admission=parsePermitAdmission(input.admission),e=live.enrollment;
  if(admission.factoryVersion!==e.factoryVersion||admission.executionContractSha256!==e.executionContractSha256||admission.capabilityPolicySha256!==e.capabilityPolicySha256
    ||admission.maxCostMicrousd>e.maxCostMicrousd||admission.maxDurationSeconds>e.maxDurationSeconds) return permitDenied();
  const {schema:_,...request}=input;
  const requestDigest=enterpriseDigest({...request,work,admission});
  const prior=await ctx.db.query('enterprisePermitRequests').withIndex('by_connection_intent',q=>q.eq('connectionId',live.connection._id).eq('intentKey',input.idempotencyKey)).unique();
  if(prior) {if(prior.requestDigest!==requestDigest)return permitDenied();return {requestId:prior._id,status:'OWNER_APPROVAL_REQUIRED'};}
  const requestId=await ctx.db.insert('enterprisePermitRequests',{connectionId:live.connection._id,projectId:live.project._id,tenantId:live.connection.tenantId,
    ownerId:live.owner._id,missionId:live.mission._id,workOrderId:live.workOrder._id,proposalId:live.proposal._id,intentKey:input.idempotencyKey,
    requestDigest,request:{...request,work,admission},createdAt:Date.now()});
  return {requestId,status:'OWNER_APPROVAL_REQUIRED'};
}});
export const approvePrepared=mutation({args:{projectId:v.id('projects'),requestId:v.id('enterprisePermitRequests')},handler:async(ctx,args)=>{
  const request=await ctx.db.get(args.requestId);if(!request||request.projectId!==args.projectId||enterpriseDigest(request.request)!==request.requestDigest) return permitDenied();
  return approveExecutionPermit(ctx,request.request);
}});
export const pending=query({args:{projectId:v.id('projects'),connectionId:v.id('enterpriseAppConnections')},handler:async(ctx,args)=>{
  if(!await ctx.auth.getUserIdentity())return permitDenied();
  const live=await permitLifecycleOwner(ctx as any,args.connectionId);if(live.project._id!==args.projectId)return permitDenied();
  if(live.connection.revokedAt!==undefined||live.connection.expiresAt<=Date.now()||live.enrollment.revokedAt!==null||live.enrollment.expiresAt<=Date.now())return {truncated:false,requests:[],setupRequired:true};
  const rows=await ctx.db.query('enterprisePermitRequests').withIndex('by_connection_intent',q=>q.eq('connectionId',args.connectionId)).take(101);
  return {truncated:rows.length>100,requests:rows.slice(0,100).map(r=>({requestId:r._id,missionId:r.missionId,workOrderId:r.workOrderId,work:r.request.work,
    planDigest:r.request.expectedPlanDigest,admission:r.request.admission,createdAt:r.createdAt}))};
}});

/** One pending request by id, under exactly the same owner authorization as `pending` (no cap, so a flood of other requests cannot hide it). */
export const pendingRequest=query({args:{projectId:v.id('projects'),connectionId:v.id('enterpriseAppConnections'),requestId:v.id('enterprisePermitRequests')},handler:async(ctx,args)=>{
  if(!await ctx.auth.getUserIdentity())return permitDenied();
  const live=await permitLifecycleOwner(ctx as any,args.connectionId);if(live.project._id!==args.projectId)return permitDenied();
  if(live.connection.revokedAt!==undefined||live.connection.expiresAt<=Date.now()||live.enrollment.revokedAt!==null||live.enrollment.expiresAt<=Date.now())return {request:null,setupRequired:true};
  const r=await ctx.db.get(args.requestId);
  if(!r||r.connectionId!==args.connectionId)return {request:null};
  return {request:{requestId:r._id,missionId:r.missionId,workOrderId:r.workOrderId,work:r.request.work,planDigest:r.request.expectedPlanDigest,admission:r.request.admission,createdAt:r.createdAt}};
}});

export const pendingControl=internalMutation({args:{envelope:commandEnvelope,payloadJson:v.string()},handler:async(ctx,args)=>{
 let input:any;try{input=JSON.parse(args.payloadJson);}catch{return permitDenied();}
 if(!input||Object.keys(input).sort().join(',')!=='connectionId,permitId,schema'||input.schema!=='mc-permit-control-read/v1')return permitDenied();
 const live=await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,input.connectionId,'enterprise.readPermitControl',true);
 const row=await ctx.db.get(input.permitId as Id<'enterpriseExecutionPermits'>);
 if(!row||row.connectionId!==live.connection._id||row.ownerId!==live.owner._id)return permitDenied();
 if(!row.control)return {status:'NO_CONTROL'};
 const document={...permitControlDocument(row),issuedAt:Date.now(),expiresAt:Math.min(Date.now()+30000,args.envelope.expiresAt)};
 return {status:'CONTROL',document,enrollment:live.enrollment,controlDigest:permitControlDigest(permitControlDocument(row))};
}});
export const acknowledgeControl=internalMutation({args:{envelope:commandEnvelope,payloadJson:v.string()},handler:async(ctx,args)=>{
 let input:any;try{input=JSON.parse(args.payloadJson);}catch{return permitDenied();}
 if(!input||Object.keys(input).sort().join(',')!=='authority,cleanup,connectionId,controlDigest,permitId,schema,sequence'
   ||input.schema!=='mc-permit-control-ack/v1'||!['FENCED','NEW_ADMISSIONS_DENIED'].includes(input.authority)||!['PENDING_BACKEND','CONFIRMED'].includes(input.cleanup))return permitDenied();
 const live=await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,input.connectionId,'enterprise.acknowledgePermitControl',true);
 const row=await ctx.db.get(input.permitId as Id<'enterpriseExecutionPermits'>);
 if(!row||row.connectionId!==live.connection._id||row.ownerId!==live.owner._id||!row.control||row.control.sequence!==input.sequence
   ||(row.control.operation==='revoke'?input.authority!=='FENCED':input.authority!=='NEW_ADMISSIONS_DENIED')
   ||permitControlDigest(permitControlDocument(row))!==input.controlDigest)return permitDenied();
 const prior=row.control.acknowledgment;
 if(prior?.cleanup==='CONFIRMED'&&input.cleanup!=='CONFIRMED')return permitDenied();
 if(!prior||prior.cleanup!==input.cleanup)await ctx.db.patch(row._id,{control:{...row.control,acknowledgment:{controlDigest:input.controlDigest,authority:input.authority,cleanup:input.cleanup,acknowledgedAt:Date.now()}}});
 return {permitId:row._id,sequence:row.control.sequence,authority:input.authority,cleanup:input.cleanup,accounting:'UNCHANGED'};
}});

/** Ownership-only lookup: the permit must belong to the authenticated connection and its MissionControl owner. */
async function connectionPermit(ctx:MutationCtx,live:{connection:{_id:Id<'enterpriseAppConnections'>};owner:{_id:Id<'operators'>}},permitId:unknown) {
 if(typeof permitId!=='string'||!permitId.length||permitId.length>200)return permitDenied();
 const row=await ctx.db.get(permitId as Id<'enterpriseExecutionPermits'>);
 if(!row||row.connectionId!==live.connection._id||row.ownerId!==live.owner._id)return permitDenied();
 return row;
}
const CANCEL_REASONS=['OWNER_CANCELED_WORK','WORK_ABANDONED'] as const;
// Server-side state guard: verified, delivered, canceled or superseded work cannot be canceled by the application.
const CANCEL_TERMINAL_WORK_ORDER=['DONE','CANCELED','SUPERSEDED'], CANCEL_TERMINAL_MISSION=['AWAITING_ACCEPTANCE','DONE'];
const refuseTerminal=():never=>{throw Error('PERMIT_CANCEL_REFUSED_TERMINAL_STATE');};
function assertCancelableState(mission:any,workOrder:any){
 if(mission&&CANCEL_TERMINAL_MISSION.includes(mission.state))return refuseTerminal();
 if(workOrder&&CANCEL_TERMINAL_WORK_ORDER.includes(workOrder.state))return refuseTerminal();
}
/** Application-supplied ids are untrusted: a malformed or foreign id reads as absent, never as an error that reveals existence. */
async function safeGet(ctx:MutationCtx,id:unknown):Promise<any>{
 if(typeof id!=='string'||!id.length||id.length>200)return null;
 try{return await ctx.db.get(id as Id<'missions'>);}catch{return null;}
}
/**
 * Mission or WorkOrder scope for an application: the Mission must belong to the connection's owner and project, and must have been
 * submitted through this connection's own proposal. Anything else is indistinguishable from absent.
 */
async function ownedScope(ctx:MutationCtx,live:{connection:{_id:Id<'enterpriseAppConnections'>;tenantId:Id<'tenants'>};owner:{_id:Id<'operators'>};project:{_id:Id<'projects'>}},scopeKind:string,scopeId:string,requireProposal:boolean) {
 const target=await safeGet(ctx,scopeId);
 const workOrder=scopeKind==='WORK_ORDER'?target:null;
 const mission=scopeKind==='WORK_ORDER'?await safeGet(ctx,workOrder?.missionId):target;
 if(!mission||(scopeKind==='WORK_ORDER'&&(!workOrder||workOrder.missionId!==mission._id||workOrder.projectId!==mission.projectId||workOrder.tenantId!==mission.tenantId))
   ||mission.ownerOperatorId!==live.owner._id||mission.projectId!==live.project._id||mission.tenantId!==live.connection.tenantId)return null;
 if(requireProposal){
  const proposal=await safeGet(ctx,mission.metadata?.proposalId);
  if(!proposal||proposal.connectionId!==live.connection._id||proposal.ownerId!==live.owner._id||proposal.missionId!==mission._id)return null;
 }
 return {mission,workOrder};
}
const SCOPE_KINDS=['MISSION','WORK_ORDER'];
const validScope=(input:any)=>SCOPE_KINDS.includes(input.scopeKind)&&typeof input.scopeId==='string'&&input.scopeId.length>0&&input.scopeId.length<=200;
/** Application cancel of a whole Mission or WorkOrder scope: revokes this connection's live permits there, records an owner-visible request; MissionControl keeps the Mission/WorkOrder decision. */
async function scopeCancel(ctx:MutationCtx,args:any,input:any) {
 if(Object.keys(input).sort().join(',')!=='connectionId,correlationId,reason,schema,scopeId,scopeKind'||!validScope(input)
   ||typeof input.correlationId!=='string'||!/^[A-Za-z0-9._:-]{1,160}$/.test(input.correlationId)||!CANCEL_REASONS.includes(input.reason))return permitDenied();
 const live=await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,input.connectionId,'enterprise.requestPermitCancel',true);
 const scope=await ownedScope(ctx,live,input.scopeKind,input.scopeId,true);if(!scope)return permitDenied();
 const {mission,workOrder}=scope,key=`sofie-scope-cancel:${live.connection._id}:${input.correlationId}`;
 const requestDigest=enterpriseDigest({scopeKind:input.scopeKind,scopeId:input.scopeId,correlationId:input.correlationId,reason:input.reason});
 const prior=await ctx.db.query('missionEvents').withIndex('by_idempotency',q=>q.eq('idempotencyKey',key)).first();
 if(prior) {
  if(prior.metadata?.requestDigest!==requestDigest||prior.missionId!==mission._id||!prior.metadata?.result)return permitDenied();
  return {...prior.metadata.result,replay:true};
 }
 assertCancelableState(mission,workOrder);
 const rows=await ctx.db.query('enterpriseExecutionPermits').withIndex('by_mission',q=>q.eq('missionId',mission._id)).take(101);
 if(rows.length>100)throw Error('PERMIT_REVOCATION_RECONCILIATION_REQUIRED');
 const now=Date.now(),revoked:string[]=[],already:string[]=[],skipped:{permitId:string;reason:string}[]=[];
 for(const row of rows.filter(r=>r.connectionId===live.connection._id&&r.ownerId===live.owner._id&&(!workOrder||r.workOrderId===workOrder._id))) {
  const wo=workOrder&&row.workOrderId===workOrder._id?workOrder:await safeGet(ctx,row.workOrderId);
  if(!wo||wo.missionId!==mission._id)return permitDenied();
  if(CANCEL_TERMINAL_WORK_ORDER.includes(wo.state)){skipped.push({permitId:row._id,reason:'WORK_ORDER_TERMINAL'});continue;}
  if(row.control?.operation==='revoke'){already.push(row._id);continue;}
  await revokePermit(ctx,row,`MYEVE_${input.reason}`);
  await ctx.db.insert('enterprisePermitCancelRequests',{connectionId:live.connection._id,permitId:row._id,correlationId:`${input.correlationId}:${row._id}`,
   requestDigest:enterpriseDigest({permitId:row._id,correlationId:input.correlationId,reason:input.reason}),reason:input.reason,commandId:args.envelope.commandId,createdAt:now});
  revoked.push(row._id);
 }
 const result={schema:'mc-scope-cancel/v1',scopeKind:input.scopeKind,scopeId:input.scopeId,correlationId:input.correlationId,replay:false,cancelRequest:'RECORDED',
  revokedPermitIds:revoked.sort(),alreadyRevokedPermitIds:already.sort(),skippedPermits:skipped,admission:'DENIED_NEW_PERMITS',ownerDecisionRequired:true,
  mission:'UNCHANGED',workOrder:'UNCHANGED',accounting:'UNCHANGED',executionAuthority:'NONE'};
 await ctx.db.insert('missionEvents',{missionId:mission._id,projectId:mission.projectId,tenantId:mission.tenantId,...(workOrder?{workOrderId:workOrder._id}:{}),
  eventType:'INSTALLED_SCOPE_CANCEL_REQUESTED',actorType:'SYSTEM',actorId:live.owner._id,timestamp:now,idempotencyKey:key,
  summary:'Installed MyEve application requested cancellation of this scope; new admissions denied. Mission and WorkOrder state, settlement and acceptance remain MissionControl owner decisions',
  metadata:{scopeKind:input.scopeKind,scopeId:input.scopeId,correlationId:input.correlationId,reason:input.reason,requestDigest,commandId:args.envelope.commandId,
   source:SOFIE_APPLICATION,revokedPermitIds:result.revokedPermitIds,result}});
 return result;
}
/** Read-only discovery of this connection's permits for one Mission or WorkOrder. An unowned or unknown scope reads as empty. */
async function listPermits(ctx:MutationCtx,args:any,input:any) {
 if(Object.keys(input).sort().join(',')!=='connectionId,schema,scopeId,scopeKind'||!validScope(input))return permitDenied();
 const live=await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,input.connectionId,'enterprise.readPermitStatus',true);
 const base={schema:'mc-permit-list/v1',scopeKind:input.scopeKind,scopeId:input.scopeId,observedAt:Date.now(),executionAuthority:'NONE'};
 const scope=await ownedScope(ctx,live,input.scopeKind,input.scopeId,false);
 if(!scope)return {...base,permits:[],truncated:false};
 const {mission,workOrder}=scope;
 const rows=await ctx.db.query('enterpriseExecutionPermits').withIndex('by_mission',q=>q.eq('missionId',mission._id)).take(501);
 const mine=rows.filter(r=>r.connectionId===live.connection._id&&r.ownerId===live.owner._id&&(!workOrder||r.workOrderId===workOrder._id));
 const states=new Map<string,string|null>();
 const permits=await Promise.all(mine.slice(0,100).map(async row=>{
  const document=parseExecutionPermit(row.document);
  if(!states.has(row.workOrderId))states.set(row.workOrderId,(await safeGet(ctx,row.workOrderId))?.state??null);
  return {permitId:row._id,permitSha256:row.permitSha256,missionId:row.missionId,workOrderId:row.workOrderId,workOrderRevisionId:document.workOrderRevisionId,planId:document.planId,
   work:document.work,status:permitStatus(row),workOrder:{state:states.get(row.workOrderId)},createdAt:row.createdAt,expiresAt:document.expiresAt,
   control:row.control?{sequence:row.control.sequence,operation:row.control.operation,reason:row.control.reason,requestedAt:row.control.requestedAt,
    authority:row.control.acknowledgment?.authority??'PENDING_BACKEND',cleanup:row.control.acknowledgment?.cleanup??'PENDING_BACKEND'}:null};
 }));
 return {...base,mission:{state:mission.state},...(workOrder?{workOrder:{state:workOrder.state}}:{}),permits,truncated:mine.length>100||rows.length>500};
}
/**
 * MyEve -> MissionControl cancellation. The installed application can only reduce authority on its own permit: MissionControl's
 * existing permit revocation (the owner-revoke and Plan-supersession path) denies new admissions and issues the signed fence that
 * MyEve reads and acknowledges. Mission, Plan, WorkOrder state and accounting stay MissionControl decisions and are not changed here.
 * Retries are correlated by the caller-supplied correlationId (not the per-call commandId); reusing it for another request is denied.
 */
export const requestCancel=internalMutation({args:{envelope:commandEnvelope,payloadJson:v.string()},handler:async(ctx,args)=>{
 let input:any;try{input=JSON.parse(args.payloadJson);}catch{return permitDenied();}
 if(input?.schema==='mc-scope-cancel-request/v1')return scopeCancel(ctx,args,input);
 if(!input||Object.keys(input).sort().join(',')!=='connectionId,correlationId,permitId,reason,schema'||input.schema!=='mc-permit-cancel-request/v1'
   ||typeof input.correlationId!=='string'||!/^[A-Za-z0-9._:-]{1,160}$/.test(input.correlationId)||!CANCEL_REASONS.includes(input.reason))return permitDenied();
 const live=await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,input.connectionId,'enterprise.requestPermitCancel',true);
 const row=await connectionPermit(ctx,live,input.permitId);
 const requestDigest=enterpriseDigest({permitId:row._id,correlationId:input.correlationId,reason:input.reason});
 const prior=await ctx.db.query('enterprisePermitCancelRequests').withIndex('by_connection_correlation',q=>q.eq('connectionId',live.connection._id).eq('correlationId',input.correlationId)).unique();
 if(prior&&prior.requestDigest!==requestDigest)return permitDenied();
 if(!prior){
  const now=Date.now(),[mission,workOrder]=await Promise.all([safeGet(ctx,row.missionId),safeGet(ctx,row.workOrderId)]);
  if(!mission||!workOrder||workOrder.missionId!==mission._id||mission.projectId!==row.projectId||mission.tenantId!==row.tenantId)return permitDenied();
  // A replay of an already-recorded cancellation never reaches here; a new cancellation cannot touch verified or complete work.
  assertCancelableState(mission,workOrder);
  await ctx.db.insert('enterprisePermitCancelRequests',{connectionId:live.connection._id,permitId:row._id,correlationId:input.correlationId,requestDigest,
    reason:input.reason,commandId:args.envelope.commandId,createdAt:now});
  await revokePermit(ctx,row,`MYEVE_${input.reason}`);
  await ctx.db.insert('missionEvents',{missionId:row.missionId,projectId:row.projectId,tenantId:row.tenantId,workOrderId:row.workOrderId,
    eventType:'INSTALLED_PERMIT_CANCEL_REQUESTED',actorType:'SYSTEM',actorId:row.ownerId,timestamp:now,
    summary:'Installed MyEve application canceled its Work; MissionControl revoked the permit. WorkOrder and Mission decisions remain with MissionControl',
    metadata:{permitId:row._id,correlationId:input.correlationId,commandId:args.envelope.commandId,reason:input.reason,source:SOFIE_APPLICATION}});
 }
 const updated=(await ctx.db.get(row._id))!;
 return {schema:'mc-permit-cancel/v1',permitId:row._id,correlationId:input.correlationId,replay:!!prior,admission:'DENIED_NEW_PERMITS',
   control:updated.control?{sequence:updated.control.sequence,operation:updated.control.operation}:null,
   authority:updated.control?.acknowledgment?.authority??'PENDING_BACKEND',cleanup:updated.control?.acknowledgment?.cleanup??'PENDING_BACKEND',
   mission:'UNCHANGED',workOrder:'UNCHANGED',accounting:'UNCHANGED',executionAuthority:'NONE'};
}});

/**
 * Service-authenticated readback of MissionControl's view of one permit, for MyEve reconciliation without an owner session.
 * Read-only and informational (not signed): it grants nothing and cannot replace the signed permit, admission receipt or control.
 */
export const readStatus=internalMutation({args:{envelope:commandEnvelope,payloadJson:v.string()},handler:async(ctx,args)=>{
 let input:any;try{input=JSON.parse(args.payloadJson);}catch{return permitDenied();}
 if(input?.schema==='mc-permit-list-read/v1')return listPermits(ctx,args,input);
 if(!input||Object.keys(input).sort().join(',')!=='connectionId,permitId,schema'||input.schema!=='mc-permit-status-read/v1')return permitDenied();
 const live=await authenticatePermitCommand(ctx,args.envelope,args.payloadJson,input.connectionId,'enterprise.readPermitStatus',true);
 const row=await connectionPermit(ctx,live,input.permitId),document=parseExecutionPermit(row.document);
 const [mission,workOrder]=await Promise.all([ctx.db.get(row.missionId),ctx.db.get(row.workOrderId)]);
 const admissions=await ctx.db.query('enterprisePermitAdmissionReceipts').withIndex('by_permit_kind',q=>q.eq('permitId',row._id).eq('kind','ADMISSION')).take(101);
 return {schema:'mc-permit-status/v1',permitId:row._id,permitSha256:row.permitSha256,missionId:row.missionId,planId:document.planId,
   workOrderId:row.workOrderId,workOrderRevisionId:document.workOrderRevisionId,work:document.work,status:permitStatus(row),
   mission:{state:mission?.state??null,planCurrent:mission?.currentPlanId===document.planId},
   workOrder:{state:workOrder?.state??null,revisionCurrent:workOrder?.currentRevisionId===document.workOrderRevisionId},
   admissions:{commandIds:admissions.slice(0,100).map(a=>a.commandId),truncated:admissions.length>100},
   control:row.control?{sequence:row.control.sequence,operation:row.control.operation,reason:row.control.reason,requestedAt:row.control.requestedAt,
     authority:row.control.acknowledgment?.authority??'PENDING_BACKEND',cleanup:row.control.acknowledgment?.cleanup??'PENDING_BACKEND'}:null,
   observedAt:Date.now(),executionAuthority:'NONE'};
}});
