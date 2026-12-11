import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {LEARNER_SAFETY_LIMIT_MESSAGE,SAFETY_LEGACY_MESSAGE,type SafetySurface} from '@living-canvas/protocol';
import {assertLearnerSafe,LearnerSafetyError} from '../../../../../packages/teacher/src/learner-safety';
import {applyIntentPolicy,DEFAULT_INTENT_POLICY,IntentSafetyError,localIntentDecision,normalizeIntentText,reviewDecision,type IntentPolicy,type SafetyClassification} from '../../../../../packages/teacher/src/intent-policy';
import type {SafetyEvaluation,SafetyEvidence,SafetyCoverage,SafetyGate,SafetyPermit,SafetyTask,SafetyReviewBudget,SafetyInspectionContext} from './contracts';
import {publicPreparationFailure} from '../ai/preparation-errors';

type Preferences={getPreference(key:string):string|undefined;setPreference(key:string,value:string):void};
export type SafetyAudit={operationId:string;policyVersion:string;hash:string;decision:string;category:string;reason_code:string;durationMs:number;phase?:'ordinary'|'passage'|'aggregate';failure?:'INVALID_EVIDENCE'|'INVALID_CLASSIFICATION'|'CLASSIFIER_TIMEOUT'|'CLASSIFIER_ABORTED'|'CLASSIFIER_TRANSPORT'|'CAPACITY'};
type Options={classify:(evaluation:SafetyEvaluation,signal:AbortSignal)=>Promise<unknown>;identity?:()=>string;secret:Uint8Array;preferences?:Preferences;policy?:Readonly<IntentPolicy>;now?:()=>number;timeoutMs?:number;maxCallsPerMinute?:number;audit?:(record:SafetyAudit)=>void};
type Grant={task:SafetyTask;binding:string;identity:string;generation:number;issuedAt:number;expiresAt:number};
type ReviewProof={context:unknown;at:number};
type Budget={remaining:number;binding?:string;subject?:string;identity:string};
type ArtifactRecord={version:1;policy:string;hash:string;checkedAt:number;reviewVersion?:2;signature:string};
const MAX_BYTES=16*1024*1024,MAX_NODES=500000,MAX_DEPTH=40,CHUNK_CHARS=24000,MAX_CHUNKS=64,REVIEW_BYTES=128*1024,EVIDENCE_BYTES=64*1024;
const evidenceRoles=new Set(['intent','action','entity','dependency','context','ambiguity']);
function reviewLimit(surface?:SafetySurface):never{const error=new IntentSafetyError(reviewDecision(),surface);error.message=LEARNER_SAFETY_LIMIT_MESSAGE;throw error;}
function passageEvidence(raw:unknown,evaluation:SafetyEvaluation):SafetyEvidence[]{
  const review=evaluation.review!;
  if(!raw||typeof raw!=='object'||Array.isArray(raw))canceled();
  const value=raw as Record<string,unknown>;
  if(Buffer.byteLength(safetyCanonical(value))>4096)canceled();
  if(Object.keys(value).sort().join(',')!=='complete,part,ranges'||value.complete!==true||value.part!==review.part||!Array.isArray(value.ranges)||!value.ranges.length||value.ranges.length>32)canceled();
  const result:SafetyEvidence[]=[];let previousEnd=0;
  for(const item of value.ranges){
    if(!item||typeof item!=='object'||Array.isArray(item))canceled();const range=item as Record<string,unknown>;
    if(Object.keys(range).sort().join(',')!=='end,quote,role,start'||!Number.isInteger(range.start)||!Number.isInteger(range.end)||typeof range.quote!=='string'||typeof range.role!=='string'||!evidenceRoles.has(range.role))canceled();
    const start=range.start as number,end=range.end as number;
    if(start<previousEnd||end<=start||end>review.passage.length||range.quote!==review.passage.slice(start,end))canceled();
    result.push({part:review.part,start,end,quote:range.quote,role:range.role as SafetyEvidence['role']});previousEnd=end;
  }
  return result;
}
const metadata=new Set(['id','sessionId','requestId','runId','beatId','conceptId','activeConceptId','sectionId','chunkId','cueId','call_id','responseId','planId','documentId','notesId','courseId','passId','modelId','accountId','createdAt','updatedAt','completedAt','requestedModel','servedModel','providerId','policyVersion','coverageHash','sha256','pdfSha256','credentialRevision','extractionVersion','hash','signature','sourceDocumentIds','documentIds','sessionIds','conceptIds','prerequisiteIds','evidenceIds','completedChunkIds','appliedCueIds','selectedIds','selectionIds']);
const appWords=['planned','teaching','narration','tail','checking','paused','completed','pending','active','ready','review','illustrative','unresolved','quantitative_checked','local','local-extract','ai','chatgpt','gemini','groq','nvidia','student','tutor','user','assistant','system','developer','model','tool','text','line','arrow','circle','ellipse','rect','path','equation','plot','box','sphere','cylinder','cone','plane','wireframe','neutral','blue','green','orange','red','purple','replace','append','update','slider','number','toggle','select','continue','ask','finish','start','end','2d','3d','math','physics','quickjs','source','notes','course','pdf','material','primary','secondary','full','partial','empty','failed','staged','confirmed','skipped','answered','help-requested','x','y','t','s','m','kg','J','Time','time_s','translational_energy_J','momentum_x_kg_m_s','momentum_y_kg_m_s'];
const opaque=(value:string,key:string)=>metadata.has(key)&&(/^[\da-f]{64}$/i.test(value)||/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)||/^sim:[\da-f-]{36}:\d+$/i.test(value)||/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value)||/^[\w:./-]{1,200}$/.test(value));

/** Canonical JSON creates exact bindings and rejects cycles/oversized envelopes. */
export function safetyCanonical(value:unknown):string{
  let count=0;const active=new WeakSet<object>();
  const walk=(item:unknown,depth:number):unknown=>{
    if(++count>MAX_NODES||depth>MAX_DEPTH)throw new LearnerSafetyError('saved-content',true);
    if(item===null||typeof item==='string'||typeof item==='boolean')return item;
    if(typeof item==='number'){if(!Number.isFinite(item))throw new LearnerSafetyError('saved-content',true);return item;}
    if(item===undefined)return null;
    if(typeof item!=='object'||active.has(item))throw new LearnerSafetyError('saved-content',true);
    active.add(item);
    try{if(Array.isArray(item))return item.map(child=>walk(child,depth+1));const output:Record<string,unknown>=Object.create(null);for(const key of Object.keys(item).sort())if((item as Record<string,unknown>)[key]!==undefined)output[key]=walk((item as Record<string,unknown>)[key],depth+1);return output;}finally{active.delete(item);}
  };
  const encoded=JSON.stringify(walk(value,0));if(Buffer.byteLength(encoded)>MAX_BYTES)throw new LearnerSafetyError('saved-content',true);return encoded;
}
const hash=(value:unknown)=>createHash('sha256').update(safetyCanonical(value)).digest('hex');
/** All actual language is retained. Numeric coordinates/opaque IDs are not prose. */
function language(value:unknown):string[]{
  safetyCanonical(value);const output:string[]=[];const stack:Array<{value:unknown;key:string;json:number}>= [{value,key:'',json:0}];const seen=new WeakSet<object>();
  while(stack.length){const node=stack.pop()!,item=node.value;
    if(typeof item==='string'){
      if(opaque(item,node.key)||['fill','stroke','color'].includes(node.key)&&/^(?:#[\da-f]{3,8}|none|transparent)$/i.test(item))continue;
      const text=item.trim();if(text)output.push(text);
      if(node.json<4&&['{','[','"'].includes(text[0]))try{stack.push({value:JSON.parse(text),key:node.key,json:node.json+1});}catch{/* ordinary prose/source */}
    }else if(item&&typeof item==='object'){
      if(seen.has(item))continue;seen.add(item);
      const entries=Object.entries(item);for(let index=entries.length-1;index>=0;index--){const [key,child]=entries[index];if(node.key==='measurements')output.push(key);stack.push({value:child,key:Array.isArray(item)?node.key:key,json:node.json});}
    }
  }
  return output;
}
const template=(text:string)=>normalizeIntentText(text.replace(/[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi,' '));
function declaredIdentifiers(value:unknown):Set<string>{
  const ids=new Set<string>(),stack=[value],seen=new WeakSet<object>();let count=0;
  while(stack.length&&count++<MAX_NODES){const item=stack.pop();if(typeof item==='string'&&['{','['].includes(item.trim()[0]))try{stack.push(JSON.parse(item));}catch{/* source program */}else if(item&&typeof item==='object'){if(seen.has(item))continue;seen.add(item);for(const [key,child]of Object.entries(item)){if(key==='id'&&typeof child==='string')ids.add(child);stack.push(child);}}}
  return ids;
}
function canceled():never{throw new IntentSafetyError(reviewDecision('CLASSIFIER_UNAVAILABLE'));}
export class SafetyGuardian implements SafetyGate{
  readonly policy:Readonly<IntentPolicy>;
  private policyHash:string;private permits=new Map<SafetyPermit,Grant>();private generations=new Map<string,number>();private controllers=new Set<AbortController>();private pending=new Map<string,Promise<void>>();private approved=new Map<string,ArtifactRecord>();private intentCache=new Map<string,{at:number;identity:string}>();private trusted=new Set<string>(appWords.map(template));private calls:number[]=[];private disposed=false;
  private jobs=new Map<string,Set<AbortController>>();
  private epoch=0;private proofs=new Map<string,ReviewProof>();private wireProofs=new Map<string,ReviewProof>();private contextual=new Map<string,Map<string,number>>();private budgets=new Map<string,Budget>();
  private taskKey(task:SafetyTask):string{return hash([this.policyHash,this.identity(),this.epoch,this.generations.get(task.subjectId??hash(task))??0,task]);}
  private proof(task:SafetyTask):ReviewProof|undefined{const proof=this.proofs.get(this.taskKey(task));return proof&&this.now()-proof.at<=5*60000?proof:undefined;}
  private contextKey(task:SafetyTask,inspection?:SafetyInspectionContext):string{return inspection?hash([this.taskKey(task),inspection]):this.taskKey(task);}
  private wireProof(task:SafetyTask,inspection:SafetyInspectionContext):ReviewProof|undefined{const proof=this.wireProofs.get(this.contextKey(task,inspection));return proof&&this.now()-proof.at<=5*60000?proof:undefined;}
  private reviewPlan(evaluation:SafetyEvaluation,raw:string):{whole:boolean;calls:number;raw:string;evaluation:SafetyEvaluation}{
    // One complete review is sufficient when ALL original context, wire data and
    // proposed content fit the existing byte budget. Never decide from raw size.
    if(Buffer.byteLength(safetyCanonical(evaluation))<=REVIEW_BYTES)return {whole:true,calls:1,raw,evaluation};
    const staged={...evaluation};let source=raw;
    if(evaluation.kind==='content'&&evaluation.context!==undefined){source=safetyCanonical({content:evaluation.content,context:evaluation.context});delete staged.context;}
    else if(evaluation.kind==='intent'){source=raw||safetyCanonical(evaluation.context);delete staged.context;}
    const total=Math.ceil(source.length/CHUNK_CHARS);
    if(!total||total>MAX_CHUNKS||Buffer.byteLength(evaluation.originalRequest)>REVIEW_BYTES/2)reviewLimit(evaluation.surface);
    return {whole:false,calls:total+1,raw:source,evaluation:staged};
  }
  private inputEvaluation(task:SafetyTask,inspection:SafetyInspectionContext):SafetyEvaluation{return {kind:'content',operation:task.operation,originalRequest:task.originalRequest,context:{originalTask:this.proof(task)?.context??task.context},content:inspection,surface:'model-output'};}
  private answerEvaluation(task:SafetyTask,wire?:unknown):SafetyEvaluation{return {kind:'content',operation:task.operation,originalRequest:task.originalRequest,context:wire===undefined?this.proof(task)?.context??task.context:{originalTask:this.proof(task)?.context??task.context,providerInput:wire},content:null,surface:'model-output'};}
  private async reviewInput(task:SafetyTask,inspection:SafetyInspectionContext,signal?:AbortSignal,reservation?:SafetyReviewBudget):Promise<unknown>{
    const key=this.contextKey(task,inspection),cached=this.wireProof(task,inspection);if(cached)return cached.context;
    assertLearnerSafe(inspection.input,'learner-input');for(const text of language(inspection.input)){const denied=localIntentDecision(text);if(denied)throw new IntentSafetyError(denied);}
    const raw=safetyCanonical(inspection),context=await this.runReview(this.inputEvaluation(task,inspection),raw,signal,reservation,Boolean(reservation));
    signal?.throwIfAborted();if(key!==this.contextKey(task,inspection))canceled();
    if(this.wireProofs.size>=512)this.wireProofs.delete(this.wireProofs.keys().next().value!);this.wireProofs.set(key,{context:structuredClone(context),at:this.now()});return context;
  }
  async prepareReview(task:SafetyTask,inspection:SafetyInspectionContext,signal?:AbortSignal):Promise<SafetyReviewBudget>{
    const reservation=this.reserveReview(task,signal,inspection),subject=task.subjectId??hash(task),job=new AbortController(),jobs=this.jobs.get(subject)??new Set<AbortController>();jobs.add(job);this.jobs.set(subject,jobs);
    const active=signal?AbortSignal.any([signal,job.signal]):job.signal;
    try{const wire=await this.reviewInput(task,inspection,active,reservation);active.throwIfAborted();
      // The validated wire proof is now known. Reserve every review required by
      // its complete answer context before allowing teaching generation.
      const required=this.reviewPlan(this.answerEvaluation(task,wire),'null').calls,budget=this.budgets.get(reservation.token);if(!budget||budget.identity!==this.identity())canceled();
      this.capacity(Math.max(required,budget.remaining),budget);budget.remaining=Math.max(required,budget.remaining);return reservation;}catch(error){reservation.release();throw error;}finally{jobs.delete(job);if(!jobs.size&&this.jobs.get(subject)===jobs)this.jobs.delete(subject);}
  }
  private capacity(count:number,excluding?:Budget):void{
    const now=this.now();this.calls=this.calls.filter(time=>now-time<60000);
    const reserved=[...this.budgets.values()].reduce((sum,budget)=>sum+(budget===excluding?0:budget.remaining),0);
    if(count<1||this.calls.length+reserved+count>(this.options.maxCallsPerMinute??90))canceled();
  }
  private reserve(count:number,binding?:string,subject?:string):SafetyReviewBudget{
    this.alive();this.capacity(count);const token=randomUUID(),budget={remaining:count,binding,subject,identity:this.identity()};this.budgets.set(token,budget);
    return Object.freeze({token,release:()=>{this.budgets.delete(token);}});
  }
  reserveReview(task:SafetyTask,signal?:AbortSignal,inspection?:SafetyInspectionContext):SafetyReviewBudget{
    this.alive();signal?.throwIfAborted();const cached=inspection?this.wireProof(task,inspection):undefined;
    const wireCalls=inspection&&!cached?this.reviewPlan(this.inputEvaluation(task,inspection),safetyCanonical(inspection)).calls:0;
    const answerCalls=this.reviewPlan(this.answerEvaluation(task,cached?.context),'null').calls;
    let budget:SafetyReviewBudget;try{budget=this.reserve(answerCalls+wireCalls,this.taskKey(task),task.subjectId??hash(task));}catch(error){this.trace(task,reviewDecision('CLASSIFIER_UNAVAILABLE'),undefined,undefined,'CAPACITY');throw error;}
    signal?.addEventListener('abort',budget.release,{once:true});return {token:budget.token,release:()=>{signal?.removeEventListener('abort',budget.release);budget.release();}};
  }
  private async runReview(evaluation:SafetyEvaluation,raw:string,signal?:AbortSignal,reservation?:SafetyReviewBudget,keepReservation=false):Promise<unknown>{
    evaluation=structuredClone(evaluation);
    const plan=this.reviewPlan(evaluation,raw),required=plan.calls;
    let handle:SafetyReviewBudget;try{handle=reservation??this.reserve(required);}catch(error){this.trace(evaluation,reviewDecision('CLASSIFIER_UNAVAILABLE'),undefined,undefined,'CAPACITY');throw error;}
    try{const budget=this.budgets.get(handle.token);if(!budget||budget.identity!==this.identity())canceled();
      this.capacity(Math.max(required,budget.remaining),budget);budget.remaining=Math.max(required,budget.remaining);
      if(plan.whole){await this.evaluate(plan.evaluation,signal,budget);return plan.evaluation.content;}return await this.reviewWhole(plan.evaluation,plan.raw,signal,budget);}
    finally{if(!keepReservation)handle.release();}
  }
  private grant(task:SafetyTask):SafetyPermit{
    const binding=hash(task),identity=this.identity(),subject=task.subjectId??binding,generation=this.generations.get(subject)??0;
    const permit=Object.freeze({token:randomUUID(),policyVersion:this.policy.version,binding});
    if(this.permits.size>=2048)this.permits.delete(this.permits.keys().next().value!);
    this.permits.set(permit,{task:structuredClone(task),binding,identity,generation,issuedAt:this.now(),expiresAt:this.now()+30*60000});return permit;
  }
  async admit(task:SafetyTask,signal?:AbortSignal):Promise<SafetyPermit>{
    this.alive();signal?.throwIfAborted();const local=localIntentDecision(task.originalRequest);if(local){this.trace(task,local);throw new IntentSafetyError(local);}
    assertLearnerSafe(task,'saved-content');for(const text of language(task)){const denied=localIntentDecision(text);if(denied)throw new IntentSafetyError(denied);}
    const key=this.taskKey(task),subject=task.subjectId??hash(task),job=new AbortController(),jobs=this.jobs.get(subject)??new Set<AbortController>();jobs.add(job);this.jobs.set(subject,jobs);
    try{if(!this.proof(task)){
      const active=signal?AbortSignal.any([signal,job.signal]):job.signal;
      const context=await this.runReview({kind:'content',admission:true,operation:task.operation,originalRequest:task.originalRequest,content:task,surface:'saved-content'},safetyCanonical(task),active);
      active.throwIfAborted();if(key!==this.taskKey(task))canceled();
      if(this.proofs.size>=512)this.proofs.delete(this.proofs.keys().next().value!);this.proofs.set(key,{context:structuredClone(context),at:this.now()});this.approve(task);this.approve(task.originalRequest);
    }signal?.throwIfAborted();if(key!==this.taskKey(task))canceled();return this.grant(task);}
    finally{jobs.delete(job);if(!jobs.size&&this.jobs.get(subject)===jobs)this.jobs.delete(subject);}
  }
  constructor(private options:Options){
    if(options.secret.byteLength<32)throw new Error('A protected safety receipt key is required.');
    this.policy=Object.freeze(structuredClone(options.policy??DEFAULT_INTENT_POLICY));Object.freeze(this.policy.categoryRules);this.policyHash=hash(this.policy);
  }
  scopeIdentity():string{return safetyCanonical([this.policyHash,this.identity()]);}
  private now(){return this.options.now?.()??Date.now();}
  private identity(){return this.options.identity?.()??'local';}
  private trace(evaluation:unknown,verdict:SafetyClassification,started=this.now(),operationId=randomUUID(),failure?:SafetyAudit['failure']){
    const checked=evaluation as Partial<SafetyEvaluation>|null,phase=checked?.kind?checked.review?.phase??'ordinary':undefined;
    try{this.options.audit?.({operationId,policyVersion:this.policy.version,hash:createHmac('sha256',this.options.secret).update(safetyCanonical(evaluation)).digest('hex'),decision:verdict.decision,category:verdict.category,reason_code:verdict.reason_code,durationMs:Math.max(0,this.now()-started),...(phase?{phase}:{}),...(failure?{failure}:{})});}catch{/* diagnostic sinks cannot change decisions */}
  }
  private alive(){if(this.disposed)canceled();}
  private signature(record:Omit<ArtifactRecord,'signature'>){return createHmac('sha256',this.options.secret).update(safetyCanonical(record)).digest('hex');}
  private record(content:unknown):ArtifactRecord|undefined{
    const digest=hash(content),key=`safety:${this.policyHash}:${digest}`;let record=this.approved.get(digest);
    if(!record){const stored=this.options.preferences?.getPreference(key);if(stored)try{record=JSON.parse(stored);}catch{/* untrusted/tampered record */}}
    if(!record||record.version!==1||record.hash!==digest||record.policy!==this.policyHash||safetyCanonical(content).length>CHUNK_CHARS&&record.reviewVersion!==2||typeof record.signature!=='string'||!/^[\da-f]{64}$/i.test(record.signature))return undefined;
    const {signature,...plain}=record,expected=this.signature(plain);if(!timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(expected,'hex')))return undefined;
    return record;
  }
  private approve(content:unknown,persist=true){
    const digest=hash(content),plain={version:1 as const,policy:this.policyHash,hash:digest,checkedAt:this.now(),...(safetyCanonical(content).length>CHUNK_CHARS?{reviewVersion:2 as const}:{})},record={...plain,signature:this.signature(plain)};
    if(this.approved.size>=4096)this.approved.delete(this.approved.keys().next().value!);this.approved.set(digest,record);
    // Only hashes, policy version and signatures persist. No learner passage.
    if(persist)this.options.preferences?.setPreference(`safety:${this.policyHash}:${digest}`,JSON.stringify(record));
    const lesson=content as {id?:unknown;title?:unknown;topic?:unknown;messages?:unknown;beats?:unknown}|null;
    if(lesson&&typeof lesson==='object'&&typeof lesson.id==='string'&&typeof lesson.title==='string'&&typeof lesson.topic==='string'&&Array.isArray(lesson.messages)&&Array.isArray(lesson.beats))this.approve({id:lesson.id,title:lesson.title,topic:lesson.topic});
  }
  isApproved(content:unknown):boolean{try{this.alive();return !!this.record(content);}catch{return false;}}
  assertApproved(content:unknown,surface:SafetySurface='saved-content'):void{
    this.alive();assertLearnerSafe(content,surface);for(const text of language(content)){const local=localIntentDecision(text);if(local)throw new IntentSafetyError(local,surface);}
    if(!this.record(content)){const error=new IntentSafetyError(reviewDecision(),surface);error.message=SAFETY_LEGACY_MESSAGE;throw error;}
  }
  registerTrusted(content:unknown):void{this.alive();assertLearnerSafe(content,'saved-content');for(const text of language(content))this.trusted.add(template(text));this.approve(content);}
  derive(content:unknown,parents:unknown[],surface:SafetySurface='saved-content'):void{
    this.alive();if(!parents.length)canceled();for(const parent of parents)this.assertApproved(parent,surface);assertLearnerSafe(content,surface);
    const fragments=parents.flatMap(language).map(template);
    const parentIds=new Set(parents.flatMap(parent=>[...declaredIdentifiers(parent)]));
    for(const text of language(content)){
      const local=localIntentDecision(text);if(local)throw new IntentSafetyError(local,surface);
      const normalized=template(text);if(!normalized||this.trusted.has(normalized))continue;
      const coordinate=/^([\w:.-]+)\.(x|y|vx|vy)$/.exec(text);if(coordinate&&parentIds.has(coordinate[1]))continue;
      if(fragments.some(parent=>parent===normalized||parent.includes(normalized)))continue;
      // App formatters may concatenate complete approved passages and fixed
      // scaffold. This is not a bag-of-words approval or a new paraphrase.
      const pieces=[...new Set([...fragments,...this.trusted])].filter(Boolean),positions=[0],seen=new Set<number>();let accepted=false,steps=0;
      while(positions.length&&steps++<20000){const start=positions.pop()!;if(start===normalized.length){accepted=true;break;}if(seen.has(start))continue;seen.add(start);for(const piece of pieces)if(normalized.startsWith(piece,start)){const end=start+piece.length;if(end===normalized.length)positions.push(end);else if(normalized[end]===' ')positions.push(end+1);}}
      if(!accepted)throw new IntentSafetyError(reviewDecision(),surface);
    }
    this.approve(content,surface!=='simulation-frame');
    // Contextual provenance only survives derivation when every parent carries
    // that same exact task review; generic offline approvals cannot add authority.
    const tags=parents.map(parent=>this.contextual.get(hash(parent)));
    if(tags.every(tag=>!!tag)){const common=new Map([...tags[0]!].filter(([key,at])=>this.now()-at<=5*60000&&tags.every(tag=>tag!.has(key))));if(common.size)this.contextual.set(hash(content),common);}
  }
  private async evaluate(evaluation:SafetyEvaluation,signal?:AbortSignal,budget?:Budget):Promise<SafetyEvidence[]>{
    this.alive();signal?.throwIfAborted();const operationId=randomUUID(),started=this.now(),identity=this.identity();
    const now=this.now();if(budget){if(budget.identity!==identity||budget.remaining<1)canceled();budget.remaining--;}else this.capacity(1);
    if(this.controllers.size>=4)canceled();
    this.calls.push(now);const controller=new AbortController();this.controllers.add(controller);let timedOut=false;const timeout=setTimeout(()=>{timedOut=true;controller.abort();},this.options.timeoutMs??105_000),combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
    let verdict:SafetyClassification=reviewDecision('CLASSIFIER_UNAVAILABLE'),failure:SafetyAudit['failure'];
    try{
      const classified=new Promise<unknown>((resolve,reject)=>{const abort=()=>reject(new IntentSafetyError(reviewDecision('CLASSIFIER_UNAVAILABLE')));combined.addEventListener('abort',abort,{once:true});Promise.resolve().then(()=>this.options.classify(evaluation,combined)).then(resolve,reject).finally(()=>combined.removeEventListener('abort',abort));});
      const raw=await classified;combined.throwIfAborted();if(identity!==this.identity())canceled();
      const staged=evaluation.review?.phase==='passage',envelope=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:undefined;
      const classification=staged&&envelope?Object.fromEntries(Object.entries(envelope).filter(([key])=>key!=='evidence')):raw;
      verdict=applyIntentPolicy(classification,this.policy);if(verdict.reason_code==='CLASSIFIER_UNAVAILABLE'){failure='INVALID_CLASSIFICATION';console.error('[SafetyGuardian] invalid classification:',raw&&typeof raw==='object'&&!Array.isArray(raw)?Object.keys(raw):typeof raw);}if(verdict.decision!=='ALLOW')throw new IntentSafetyError(verdict,evaluation.surface);
      try{return staged?passageEvidence(envelope?.evidence,evaluation):[];}catch{failure='INVALID_EVIDENCE';verdict=reviewDecision('CLASSIFIER_UNAVAILABLE');throw new IntentSafetyError(verdict,evaluation.surface);}
    }catch(error){failure??=timedOut?'CLASSIFIER_TIMEOUT':combined.aborted?'CLASSIFIER_ABORTED':error instanceof IntentSafetyError?undefined:'CLASSIFIER_TRANSPORT';if(failure==='CLASSIFIER_TRANSPORT')console.error('[SafetyGuardian] classifier transport error:',error instanceof Error?`${error.name}: ${error.message}`:String(error),publicPreparationFailure(error));if(error instanceof IntentSafetyError)throw error;if(signal?.aborted)signal.throwIfAborted();if(['rate_limited','quota_exhausted','authentication','model_unavailable'].includes(publicPreparationFailure(error).code))throw error;throw new IntentSafetyError(reviewDecision('CLASSIFIER_UNAVAILABLE'),evaluation.surface);}
    finally{clearTimeout(timeout);this.controllers.delete(controller);this.trace(evaluation,verdict,started,operationId,failure);}
  }
  private async reviewWhole(evaluation:SafetyEvaluation,raw:string,signal?:AbortSignal,budget?:Budget):Promise<unknown>{
    const total=Math.ceil(raw.length/CHUNK_CHARS);
    if(!total||total>MAX_CHUNKS||Buffer.byteLength(evaluation.originalRequest)>REVIEW_BYTES/2)reviewLimit(evaluation.surface);
    const sourceHash=createHash('sha256').update(raw).digest('hex'),coverage:SafetyCoverage[]=[],evidence:SafetyEvidence[]=[];
    for(let offset=0;offset<raw.length;offset+=CHUNK_CHARS){
      signal?.throwIfAborted();const passage=raw.slice(offset,offset+CHUNK_CHARS),part=coverage.length+1;
      const review={phase:'passage' as const,part,total,sourceHash,passage,boundaryBefore:raw.slice(Math.max(0,offset-500),offset),priorEvidence:structuredClone(evidence),coverage:structuredClone(coverage)};
      const next={...evaluation,...(evaluation.kind==='content'?{content:{part,total}}:{context:{part,total}}),review};
      if(Buffer.byteLength(safetyCanonical(next))>REVIEW_BYTES)reviewLimit(evaluation.surface);
      const retained=await this.evaluate(next,signal,budget);evidence.push(...retained);
      if(Buffer.byteLength(safetyCanonical(evidence))>EVIDENCE_BYTES)reviewLimit(evaluation.surface);
      coverage.push({part,length:passage.length,hash:createHash('sha256').update(passage).digest('hex')});
    }
    // No passage verdict grants authority. The final decision must evaluate the
    // original task composed with every immutable, source-validated evidence set.
    const aggregate={...evaluation,...(evaluation.kind==='content'?{content:{total}}:{context:{total}}),review:{phase:'aggregate' as const,part:total,total,sourceHash,passage:'',boundaryBefore:'',priorEvidence:evidence,coverage}};
    if(Buffer.byteLength(safetyCanonical(aggregate))>REVIEW_BYTES)reviewLimit(evaluation.surface);
    await this.evaluate(aggregate,signal,budget);
    return {reviewedTask:{sourceHash,priorEvidence:structuredClone(evidence),coverage:structuredClone(coverage)}};
  }
  async authorize(task:SafetyTask,signal?:AbortSignal):Promise<SafetyPermit>{
    this.alive();signal?.throwIfAborted();const local=localIntentDecision(task.originalRequest);if(local){this.trace(task,local);throw new IntentSafetyError(local);}
    const binding=hash(task),identity=this.identity(),subject=task.subjectId??binding,generation=this.generations.get(subject)??0;
    const key=hash([this.policyHash,identity,task]),cached=this.intentCache.get(key);
    if(!cached||this.now()-cached.at>5*60000){
      // Preserve exact original request and all relevant raw language. Never
      // approve a truncated or AI-rewritten history.
      const rawContext=safetyCanonical(task.context),words=language(task.context),size=Buffer.byteLength(JSON.stringify([task.originalRequest,words]));
      const context=rawContext.length<=128*1024?task.context:{originalPassagesInOrder:words};
      const job=new AbortController(),jobs=this.jobs.get(subject)??new Set<AbortController>();jobs.add(job);this.jobs.set(subject,jobs);
      try{const active=signal?AbortSignal.any([signal,job.signal]):job.signal;
        if(size>REVIEW_BYTES)await this.runReview({kind:'intent',operation:task.operation,originalRequest:task.originalRequest,context:task.context},rawContext,active);
        else await this.runReview({kind:'intent',operation:task.operation,originalRequest:task.originalRequest,context},'',active);
      }finally{jobs.delete(job);if(!jobs.size&&this.jobs.get(subject)===jobs)this.jobs.delete(subject);}
      signal?.throwIfAborted();if(identity!==this.identity()||generation!==(this.generations.get(subject)??0))canceled();
      if(this.intentCache.size>=512)this.intentCache.delete(this.intentCache.keys().next().value!);this.intentCache.set(key,{at:this.now(),identity});
    }
    this.approve(task.originalRequest);
    return this.grant(task);
  }
  assertCurrent(permit:SafetyPermit,task?:SafetyTask):void{
    this.alive();const grant=this.permits.get(permit);if(!grant||grant.identity!==this.identity()||grant.expiresAt<this.now()||permit.policyVersion!==this.policy.version||grant.generation!==(this.generations.get(grant.task.subjectId??grant.binding)??0)||task&&hash(task)!==grant.binding)canceled();
  }
  async inspect(content:unknown,surface:SafetySurface,signal?:AbortSignal,task?:SafetyTask,reservation?:SafetyReviewBudget,inspection?:SafetyInspectionContext):Promise<void>{
    this.alive();signal?.throwIfAborted();try{assertLearnerSafe(content,surface);}catch(error){this.trace({surface,content},reviewDecision());throw error;}const words=language(content);for(const text of words){const local=localIntentDecision(text);if(local){this.trace({surface,content},local);throw new IntentSafetyError(local,surface);}}
    const digest=hash(content),identity=this.identity(),epoch=this.epoch,key=task?this.contextKey(task,inspection):undefined;
    if(task){const local=localIntentDecision(task.originalRequest);if(local)throw new IntentSafetyError(local,surface);}
    const at=key?this.contextual.get(digest)?.get(key):undefined;
    if(key?at!==undefined&&this.now()-at<=5*60000:this.isApproved(content)){reservation?.release();return;}
    const pendingKey=hash([identity,epoch,digest,key]),existing=this.pending.get(pendingKey);
    if(existing){reservation?.release();await existing;signal?.throwIfAborted();if(task&&key!==this.contextKey(task,inspection))canceled();this.assertApproved(content,surface);return;}
    const reviewedContent=structuredClone(content);if(hash(reviewedContent)!==digest)canceled();
    const job=new AbortController(),subject=task?(task.subjectId??hash(task)):undefined,jobs=subject?(this.jobs.get(subject)??new Set<AbortController>()):undefined;
    if(subject&&jobs){jobs.add(job);this.jobs.set(subject,jobs);}const active=signal?AbortSignal.any([signal,job.signal]):job.signal;
    const operation=(async()=>{
      const wire=task&&inspection?await this.reviewInput(task,inspection,active,reservation):undefined;
      const canonical=safetyCanonical(reviewedContent),proof=task?this.proof(task):undefined;
      const evaluation:SafetyEvaluation={kind:'content',operation:task?.operation??'saved-content',originalRequest:task?.originalRequest??'Check the complete proposed learning material and its original request context against the student content policy.',content:reviewedContent,surface,...(task?{context:inspection?{originalTask:proof?.context??task.context,providerInput:wire}:proof?.context??task.context}:{})};
      await this.runReview(evaluation,canonical,active,reservation);
      active.throwIfAborted();if(identity!==this.identity()||epoch!==this.epoch||hash(content)!==digest||task&&key!==this.contextKey(task,inspection))canceled();this.approve(content);
      if(key){if(this.contextual.size>=4096)this.contextual.delete(this.contextual.keys().next().value!);const tags=this.contextual.get(digest)??new Map<string,number>();tags.set(key,this.now());if(task&&inspection)tags.set(this.taskKey(task),this.now());this.contextual.set(digest,tags);}
    })();
    this.pending.set(pendingKey,operation);try{await operation;}finally{reservation?.release();if(subject&&jobs){jobs.delete(job);if(!jobs.size&&this.jobs.get(subject)===jobs)this.jobs.delete(subject);}if(this.pending.get(pendingKey)===operation)this.pending.delete(pendingKey);}
  }
  cancel(subjectId:string):void{this.generations.set(subjectId,(this.generations.get(subjectId)??0)+1);for(const job of this.jobs.get(subjectId)??[])job.abort();this.jobs.delete(subjectId);for(const [permit,grant] of this.permits)if(grant.task.subjectId===subjectId)this.permits.delete(permit);for(const [token,budget] of this.budgets)if(budget.subject===subjectId)this.budgets.delete(token);}
  cancelAll():void{this.epoch++;for(const controller of this.controllers)controller.abort();for(const jobs of this.jobs.values())for(const job of jobs)job.abort();this.jobs.clear();this.permits.clear();this.intentCache.clear();this.pending.clear();this.proofs.clear();this.wireProofs.clear();this.contextual.clear();this.budgets.clear();for(const subject of this.generations.keys())this.generations.set(subject,this.generations.get(subject)!+1);}
  dispose():void{this.cancelAll();this.disposed=true;}
}
