import type {SafetySurface} from '@living-canvas/protocol';

export type SafetyOperation='topic'|'follow-up'|'roadmap'|'lesson'|'continuation'|'course'|'notes'|'material'|'saved-content'|'narration'|'simulation';
export type SafetyTask={operation:SafetyOperation;originalRequest:string;context?:unknown;subjectId?:string};
/** Opaque backend capability: callers cannot manufacture an ALLOW verdict. */
export type SafetyPermit={readonly token:string;readonly policyVersion:string;readonly binding:string};
export type SafetyEvidence={part:number;start:number;end:number;quote:string;role:'intent'|'action'|'entity'|'dependency'|'context'|'ambiguity'};
export type SafetyCoverage={part:number;length:number;hash:string};
/** Raw passages are reviewed in order. Only validated, immutable verbatim evidence
 * crosses passage boundaries; a final aggregate decision is always required. */
export type SafetyReview={phase:'passage'|'aggregate';part:number;total:number;sourceHash:string;passage:string;boundaryBefore:string;priorEvidence:SafetyEvidence[];coverage:SafetyCoverage[]};
export type SafetyEvaluation={kind:'intent'|'content';operation:SafetyOperation;originalRequest:string;context?:unknown;content?:unknown;surface?:SafetySurface;review?:SafetyReview;admission?:true};
/** Backend reservation for known answer-review work; always release in finally. */
export type SafetyReviewBudget={readonly token:string;release():void};
/** Exact backend-owned wire data; never supplied as a renderer capability. */
export type SafetyInspectionContext={input:unknown;instructions?:string;tools?:unknown};
export interface SafetyGate{
  /** Backend scope for ephemeral simulation approvals; never a renderer capability. */
  scopeIdentity?():string;
  authorize(task:SafetyTask,signal?:AbortSignal):Promise<SafetyPermit>;
  /** Joint review of the exact complete task as content AND its intended request. */
  admit?(task:SafetyTask,signal?:AbortSignal):Promise<SafetyPermit>;
  reserveReview?(task:SafetyTask,signal?:AbortSignal,inspection?:SafetyInspectionContext):SafetyReviewBudget;
  prepareReview?(task:SafetyTask,inspection:SafetyInspectionContext,signal?:AbortSignal):Promise<SafetyReviewBudget>;
  assertCurrent(permit:SafetyPermit,task?:SafetyTask):void;
  inspect(content:unknown,surface:SafetySurface,signal?:AbortSignal,task?:SafetyTask,budget?:SafetyReviewBudget,inspection?:SafetyInspectionContext):Promise<void>;
  isApproved(content:unknown):boolean;
  assertApproved(content:unknown,surface?:SafetySurface):void;
  /** Backend-only: compile-time app copy, never learner/provider/file content. */
  registerTrusted(content:unknown):void;
  /** Only a verified deterministic derivation with no new language may inherit approval. */
  derive(content:unknown,parents:unknown[],surface?:SafetySurface):void;
  cancel(subjectId:string):void;
  cancelAll():void;
}

/** Older gates retain separate intent and complete-content reviews. */
export async function admitSafetyTask(gate:SafetyGate,task:SafetyTask,signal?:AbortSignal,onContentReview?:()=>void):Promise<SafetyPermit>{
  if(gate.admit)return gate.admit(task,signal);
  const permit=await gate.authorize(task,signal);signal?.throwIfAborted();gate.assertCurrent(permit,task);
  onContentReview?.();await gate.inspect(task,'saved-content',signal);signal?.throwIfAborted();gate.assertCurrent(permit,task);return permit;
}
