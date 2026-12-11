import {randomUUID} from 'node:crypto';
import {PreparationBatch} from './preparation-batch';
import {preparationDiagnostics,type PreparationTrace} from './preparation-diagnostics';
import {publicPreparationFailure} from './preparation-errors';
import type {ExperimentObservation} from '@living-canvas/protocol';
import {artifactDigest,assessMotion,resolveVisualRequirement,type ExperimentMotionEvidence} from './visual-requirements';
import {assessSceneReadability} from '../../../../../packages/scene/src/readability';
import {canvasSchema,LIMITS,adaptTeachingBeat,playbackCheckpointSchema,type PlaybackCheckpoint,type LessonSession,type TeachingBeat,type TutorEvent,type SourceExcerpt} from '@living-canvas/protocol';
import type {SessionRepository} from '../storage/session-repository';
import {completeTeaching,type TeachingProvider} from './provider-contract';
import {RequestEpochs} from './request-epochs';
import { assertSuppliedSourceRefs } from '../../../../../packages/teacher/src/index';
import {assertLearnerSafe,LearnerSafetyError} from '../../../../../packages/teacher/src/learner-safety';
import {admitSafetyTask,type SafetyGate,type SafetyPermit,type SafetyTask} from '../safety/contracts';
import type {ProviderScope} from './provider-contract';

type Teacher={buildTeacherInstructions():string;buildLessonContext(session:LessonSession,request:string,selectedIds?:string[],evidence?:SourceExcerpt[],experimentObservation?:ExperimentObservation):string;getTeachingToolParameters():unknown;parseTeachingBeat(value:unknown):TeachingBeat};
type Options={onRequest?:(key:string)=>void;observation?:(session:LessonSession,signal:AbortSignal)=>Promise<ExperimentObservation|undefined>;store:SessionRepository;provider:TeachingProvider;teacher:Teacher;model():string|undefined;emit(event:TutorEvent):void;prepareSimulation?:(beat:TeachingBeat,signal:AbortSignal,requestKey:string,motionRequired?:boolean)=>Promise<TeachingBeat|{beat:TeachingBeat;motionEvidence?:ExperimentMotionEvidence}>;cancelLocal?:()=>void;evidence?:(session:LessonSession,request:string)=>Promise<SourceExcerpt[]>;validateSources?:(beat:TeachingBeat,session:LessonSession,evidence:SourceExcerpt[])=>void;safety?:SafetyGate};
type Admission={trace:PreparationTrace;requestId:string;startedAt:number;epoch:number;signal:AbortSignal;model:string;scope?:ProviderScope;identity?:string;permit:SafetyPermit;task:SafetyTask;assertUnchanged():void};
export class LessonCoordinator {
  private epochs=new RequestEpochs();
  private animationRecovery=new Map<string,{token:string;text:string;signature:string;identity?:string;epoch:number}>();
  private prepared=new Map<string,Map<string,{epoch:number;beat:TeachingBeat;narration:string;complete:boolean;readOnly?:boolean}>>();
  private continuations=new Map<string,{epoch:number;model:string;selectionIds?:string[];conceptId?:string}>();
  private focus=new Map<string,string[]>();
  private continuousRounds=new Map<string,number>();
  private activeSessions=new Set<string>();
  constructor(private options:Options){}
  private async admit(sessionId:string,originalRequest:string,operation:SafetyTask['operation'],details?:unknown):Promise<Admission>{
    const requestId=randomUUID(),startedAt=performance.now(),model=this.options.model();
    if(!model){preparationDiagnostics.start({providerId:this.options.provider.id??'chatgpt',modelId:'unknown',requestId},startedAt).finish('failed');throw new Error('Choose an available teaching model in Settings before starting your lesson.');}
    const {epoch,signal}=this.epochs.begin(sessionId),selectedScope=this.options.provider.scope?.(),scope=selectedScope?{...selectedScope}:undefined,identity=this.options.provider.identity?.();
    const trace=preparationDiagnostics.start({providerId:scope?.providerId??this.options.provider.id??'chatgpt',modelId:model,requestId},startedAt,signal);let stale=false;
    try{
      this.options.emit({type:'preparation',sessionId,epoch,requestId,stage:'checking-request',attempt:0,elapsedMs:0});
      this.activeSessions.add(sessionId);this.continuations.delete(sessionId);this.prepared.delete(sessionId);this.options.cancelLocal?.();
      const lesson=this.options.store.load(sessionId);assertLearnerSafe(originalRequest,'learner-input');assertLearnerSafe(lesson,'saved-content');
      const snapshot=JSON.stringify(lesson),task:SafetyTask={operation,originalRequest,subjectId:sessionId,context:{lesson,...(details?{details}:{})}};
      const current=()=>{signal.throwIfAborted();if(!this.epochs.isCurrent(sessionId,epoch)||model!==this.options.model()||identity!==this.options.provider.identity?.()||JSON.stringify(scope)!==JSON.stringify(this.options.provider.scope?.())){stale=true;throw new Error('The lesson request was canceled because the teaching connection changed.');}if(JSON.stringify(this.options.store.load(sessionId))!==snapshot){stale=true;throw new Error('Your lesson changed while the request was being checked. Try again.');}};
      const permit=await admitSafetyTask(this.options.safety!,task,signal,()=>trace.stage('reviewing-request'));current();this.options.safety!.assertCurrent(permit,task);this.options.safety!.derive(lesson,[task],'saved-content');
      return {trace,requestId,startedAt,epoch,signal,model,scope,identity,permit,task,assertUnchanged:()=>{current();this.options.safety!.assertCurrent(permit,task);}};
    }catch(error){trace.finish(signal.aborted||stale?'cancelled':'failed');if(this.epochs.isCurrent(sessionId,epoch))this.activeSessions.delete(sessionId);throw error;}
  }
  private async withAdmissionTrace(admission:Admission|undefined,work:()=>Promise<void>):Promise<void>{
    try{await work();admission?.trace.finish('completed');}catch(error){admission?.trace.finish(admission.signal.aborted?'cancelled':'failed');throw error;}
  }
  async startConcept(input:{sessionId:string;conceptId:string}):Promise<void>{
    const lesson=this.options.store.load(input.sessionId),plan=lesson.plan;
    if(!this.options.safety)assertLearnerSafe(lesson,'saved-content');
    if(!plan||!plan.concepts.some(concept=>concept.id===input.conceptId))throw new Error('Choose a concept from this lesson roadmap.');
    const admission=this.options.safety?await this.admit(lesson.id,lesson.topic,'lesson',{conceptId:input.conceptId}):undefined;
    return this.withAdmissionTrace(admission,async()=>{
    admission?.assertUnchanged();
    const progress=this.options.store.loadLearningProgress(lesson.id)!;
    progress.activeConceptId=input.conceptId;if(progress.conceptStates[input.conceptId]!=='completed')progress.conceptStates[input.conceptId]='teaching';progress.status='teaching';delete progress.pendingCheck;delete progress.branchReturnPoint;
    this.options.store.saveLearningProgress(lesson.id,progress);this.options.store.clearBranchPlayback(lesson.id);this.continuousRounds.set(lesson.id,0);
    await this.run({sessionId:lesson.id,text:lesson.topic},lesson.messages.some(message=>message.role==='student'),admission);
    });
  }
  savePlayback(input:{sessionId:string;epoch:number;checkpoint:PlaybackCheckpoint}){
    if(!this.epochs.isCurrent(input.sessionId,input.epoch))throw new Error('Playback belongs to a stale lesson turn.');
    const checkpoint=playbackCheckpointSchema.parse(input.checkpoint);
    const prepared=this.prepared.get(input.sessionId)?.get(checkpoint.cursor.beatId);
    if(!prepared||prepared.epoch!==input.epoch)throw new Error('This playback step was not accepted.');
    const beat=adaptTeachingBeat(prepared.beat),completed=checkpoint.completedChunkIds;
    if(completed.some((id,index)=>beat.chunks[index]?.id!==id))throw new Error('Heard chunks must form the accepted narration prefix.');
    if(!beat.chunks.some(chunk=>chunk.id===checkpoint.cursor.chunkId)||checkpoint.appliedCueIds.some(id=>!beat.cues.some(cue=>cue.id===id)))throw new Error('Playback references an unknown chunk or visual cue.');
    const lesson=this.options.store.load(input.sessionId);
    if(this.options.safety){this.options.safety.assertApproved(lesson);this.options.safety.assertApproved(prepared.beat);if(!this.options.safety.isApproved(checkpoint))this.options.safety.derive(checkpoint,[lesson,prepared.beat],'saved-content');}
    this.options.store.transaction(()=>{this.options.store.savePlayback(input.sessionId,checkpoint);this.options.safety?.derive(this.options.store.load(input.sessionId),[lesson,checkpoint],'saved-content');});this.refreshRecovery(input.sessionId);
  }
  resumePlayback(input:{sessionId:string;mode:'resume'|'replay'}){
    const checkpoint=this.options.store.loadPlayback(input.sessionId);
    if(!checkpoint)throw new Error('There is no saved explanation to resume yet.');
    assertLearnerSafe(checkpoint,'saved-content');
    const beat=this.options.store.loadAcceptedBeat(input.sessionId,checkpoint.cursor.beatId);
    if(!beat)throw new Error('The saved explanation is unavailable. Ask your teacher to continue.');
    assertLearnerSafe(beat,'saved-content');
    this.options.safety?.assertApproved(checkpoint);this.options.safety?.assertApproved(beat);
    this.animationRecovery.delete(input.sessionId);
    const {epoch}=this.epochs.begin(input.sessionId);this.continuations.delete(input.sessionId);
    const mode=input.mode==='replay'||this.hasFullReceipt(beat,checkpoint)?'replay':'resume';
    const narration=mode==='resume'?beat.chunks.filter(chunk=>checkpoint.completedChunkIds.includes(chunk.id)).map(chunk=>chunk.text).join(''):'';
    this.prepared.set(input.sessionId,new Map([[beat.id,{epoch,beat,narration,complete:false,readOnly:mode==='replay'}]]));this.activeSessions.add(input.sessionId);
    return {beat,epoch,checkpoint,mode};
  }
  private hasFullReceipt(beat:TeachingBeat,checkpoint:PlaybackCheckpoint):boolean{
    const receipt=checkpoint.receipt,accepted=adaptTeachingBeat(beat);
    return !!receipt&&receipt.audioResult==='completed'&&receipt.visualComplete&&accepted.chunks.every(chunk=>receipt.completedChunkIds.includes(chunk.id))&&accepted.cues.every(cue=>receipt.appliedCueIds.includes(cue.id));
  }
  returnToLesson(input:{sessionId:string}){
    const saved=this.options.store.loadBranchPlayback(input.sessionId);if(!saved)throw new Error('There is no interrupted explanation to return to.');
    assertLearnerSafe(saved,'saved-content');
    const current=this.options.store.load(input.sessionId),progress=saved.progress;
    assertLearnerSafe(current,'saved-content');
    this.options.safety?.assertApproved(saved);this.options.safety?.assertApproved(current);
    const approvedSaved=this.options.safety?structuredClone(saved):saved;
    for(const [id,state] of Object.entries(current.learningProgress?.conceptStates??{}))if(state==='completed')progress.conceptStates[id]='completed';
    delete progress.branchReturnPoint;
    const notes=current.scene.filter(entity=>entity.semanticRole==='learner-note'),visibleScene=[...saved.checkpoint.visibleScene.filter(entity=>entity.semanticRole!=='learner-note'),...notes];
    const checkpoint={...saved.checkpoint,visibleScene,progress};
    assertLearnerSafe(checkpoint,'saved-content');
    if(this.options.safety){this.options.safety.derive(checkpoint,[approvedSaved,current],'saved-content');this.options.safety.derive(visibleScene,[approvedSaved,current],'saved-content');}
    this.options.store.transaction(()=>{
      this.options.store.savePlayback(input.sessionId,checkpoint);
      this.options.store.saveScene(input.sessionId,visibleScene,checkpoint.simulation?.values??{},checkpoint.simulation??null);
      this.options.store.clearBranchPlayback(input.sessionId);
      this.options.safety?.derive(this.options.store.load(input.sessionId),[approvedSaved,current,checkpoint],'saved-content');
    });this.options.cancelLocal?.();
    return this.resumePlayback({sessionId:input.sessionId,mode:'resume'});
  }
  interrupt(sessionId:string){this.animationRecovery.delete(sessionId);const epoch=this.epochs.interrupt(sessionId);this.options.safety?.cancel(sessionId);this.activeSessions.delete(sessionId);this.prepared.delete(sessionId);this.continuations.delete(sessionId);this.focus.delete(sessionId);this.options.cancelLocal?.();this.options.emit({type:'status',sessionId,epoch,phase:'paused'});}
  cancelAll(){
    const paused=[...this.activeSessions].map(sessionId=>({sessionId,epoch:this.epochs.interrupt(sessionId)}));
    this.epochs.cancelAll();this.animationRecovery.clear();this.activeSessions.clear();this.prepared.clear();this.continuations.clear();this.focus.clear();this.options.cancelLocal?.();
    for(const {sessionId,epoch} of paused)this.options.emit({type:'status',sessionId,epoch,phase:'paused'});
  }
  presentProgress(input:{sessionId:string;epoch:number;beatId:string;scene:TeachingBeat['canvas']['entities'];narration:string;complete:boolean}){
    if(!this.epochs.isCurrent(input.sessionId,input.epoch))throw new Error('Presentation progress belongs to a stale lesson turn.');
    const prepared=this.prepared.get(input.sessionId)?.get(input.beatId);
    if(!prepared||prepared.epoch!==input.epoch)throw new Error('This teaching step was not accepted for presentation.');
    if(!prepared.beat.narration.startsWith(input.narration)||!input.narration.startsWith(prepared.narration))throw new Error('Presentation transcript must extend the actual accepted narration prefix.');
    if(input.complete&&input.narration!==prepared.beat.narration)throw new Error('A completed step must include its full presented narration.');
    const lesson=this.options.store.load(input.sessionId);
    if(this.options.safety){this.options.safety.assertApproved(lesson);this.options.safety.assertApproved(prepared.beat);if(!this.options.safety.isApproved(input.scene))this.options.safety.derive(input.scene,[lesson,prepared.beat],'saved-content');}
    if(input.complete&&lesson.plan){
      const receipt=this.options.store.loadPlayback(input.sessionId)?.receipt,chunks=adaptTeachingBeat(prepared.beat).chunks;
      if(!receipt||receipt.beatId!==prepared.beat.id||receipt.planId!==lesson.plan.id||receipt.planVersion!==lesson.plan.version||receipt.audioResult!=='completed'||!receipt.visualComplete||receipt.completedChunkIds.length!==chunks.length||chunks.some((chunk,index)=>receipt.completedChunkIds[index]!==chunk.id))throw new Error('Audio and visual playback receipts are required before completing this concept.');
    }
    canvasSchema.parse({mode:'replace',entities:input.scene});if(JSON.stringify(input.scene).length>LIMITS.sceneBytes)throw new Error('Presentation checkpoint exceeds the local size limit.');
    this.options.store.transaction(()=>{
      this.options.store.presentProgress(input.sessionId,prepared.beat,input);
      if(input.complete&&lesson.plan&&!prepared.readOnly){
        const progress=this.options.store.loadLearningProgress(lesson.id)!;
        if(progress.branchReturnPoint){progress.status='paused';}
        else if(prepared.beat.next==='ask'){
          progress.status='checking';if(progress.conceptStates[progress.activeConceptId]!=='completed')progress.conceptStates[progress.activeConceptId]='checking';
          progress.pendingCheck={conceptId:progress.activeConceptId,question:prepared.beat.question??prepared.beat.narration};
        }else if(prepared.beat.next==='finish'){
          progress.conceptStates[progress.activeConceptId]='completed';progress.status=lesson.plan.concepts.every(concept=>progress.conceptStates[concept.id]==='completed')?'completed':'paused';
        }
        this.options.store.saveLearningProgress(lesson.id,progress);
      }
      this.options.safety?.derive(this.options.store.load(input.sessionId),[lesson,prepared.beat,input.scene],'saved-content');
    });this.refreshRecovery(input.sessionId);prepared.narration=input.narration;prepared.complete=prepared.complete||input.complete;
    const steps=[...this.prepared.get(input.sessionId)!.values()];
    if(steps.length&&steps.every(step=>step.complete)){
      if(steps.at(-1)!.readOnly){this.activeSessions.delete(input.sessionId);}
      else if(steps.at(-1)!.beat.next==='continue'){
        const model=this.options.model();if(model)this.continuations.set(input.sessionId,{epoch:input.epoch,model,selectionIds:this.focus.get(input.sessionId)});
      }else if(steps.at(-1)!.beat.next==='finish'&&lesson.plan){
        const progress=this.options.store.loadLearningProgress(lesson.id)!;
        const next=!progress.branchReturnPoint&&lesson.plan.concepts.find(concept=>progress.conceptStates[concept.id]!=='completed');const model=this.options.model();
        if(next&&model)this.continuations.set(input.sessionId,{epoch:input.epoch,model,conceptId:next.id});else this.activeSessions.delete(input.sessionId);
      }else this.activeSessions.delete(input.sessionId);
    }
  }
  async send(input:{sessionId:string;text:string;selectionIds?:string[];visualIntent?:'animate'}):Promise<void>{
    if(!this.options.safety){assertLearnerSafe(input.text,'learner-input');assertLearnerSafe(this.options.store.load(input.sessionId),'saved-content');}
    const admission=this.options.safety?await this.admit(input.sessionId,input.text,'follow-up',{selectionIds:input.selectionIds??[],visualIntent:input.visualIntent}):undefined;
    return this.withAdmissionTrace(admission,async()=>{
    admission?.assertUnchanged();
    const progress=this.options.store.loadLearningProgress(input.sessionId);
    if(progress){
      const checkpoint=this.options.store.loadPlayback(input.sessionId);
      this.options.store.transaction(()=>{
        if(progress.pendingCheck){
          const evidence={kind:input.text==='Skip this understanding check and continue.'?'skipped' as const:/explain.*simpl|help me/i.test(input.text)?'help-requested' as const:'answered' as const,answer:input.text,createdAt:new Date().toISOString()};
          this.options.store.recordLearnerEvidence({id:randomUUID(),sessionId:input.sessionId,planId:progress.planId,planVersion:progress.planVersion,conceptId:progress.pendingCheck.conceptId,question:progress.pendingCheck.question,...evidence});
          delete progress.pendingCheck;
        }else if(checkpoint&&!progress.branchReturnPoint){this.options.store.saveBranchPlayback(input.sessionId,{checkpoint,progress});if(admission)this.options.safety!.derive(this.options.store.loadBranchPlayback(input.sessionId),[admission.task],'saved-content');progress.branchReturnPoint=checkpoint.cursor;}
        progress.status='teaching';this.options.store.saveLearningProgress(input.sessionId,progress);
      });
    }
    this.continuousRounds.set(input.sessionId,0);this.focus.set(input.sessionId,[...(input.selectionIds??[])]);await this.run(input,false,admission);
    });
  }
  async continueLesson(input:{sessionId:string;epoch:number}):Promise<void>{
    const permit=this.continuations.get(input.sessionId);
    if(!permit||permit.epoch!==input.epoch||!this.epochs.isCurrent(input.sessionId,input.epoch)||permit.model!==this.options.model())return;
    const lesson=this.options.store.load(input.sessionId);
    const request=[...lesson.messages].reverse().find(message=>message.role==='student')?.text??lesson.topic;
    const admission=this.options.safety?await this.admit(input.sessionId,request,'continuation',{conceptId:permit.conceptId,selectionIds:permit.selectionIds??[]}):undefined;
    return this.withAdmissionTrace(admission,async()=>{
    admission?.assertUnchanged();
    this.continuations.delete(input.sessionId);
    if(permit.conceptId){const progress=this.options.store.loadLearningProgress(input.sessionId)!;progress.activeConceptId=permit.conceptId;progress.conceptStates[permit.conceptId]='teaching';progress.status='teaching';delete progress.pendingCheck;this.options.store.saveLearningProgress(input.sessionId,progress);this.continuousRounds.set(input.sessionId,0);}
    const rounds=this.continuousRounds.get(input.sessionId)??0;if(rounds>=8){this.activeSessions.delete(input.sessionId);this.options.emit({type:'status',sessionId:input.sessionId,epoch:input.epoch,phase:'ready'});return;}
    this.continuousRounds.set(input.sessionId,rounds+1);
    await this.run({sessionId:input.sessionId,text:request,selectionIds:permit.selectionIds},true,admission);
    });
  }
  private recoverySignature(sessionId: string): string {
    const lesson = this.options.store.load(sessionId);
    return artifactDigest({ scene: lesson.scene, controls: lesson.controls, simulation: lesson.simulation, concept: lesson.learningProgress?.activeConceptId, student: lesson.messages.filter(m => m.role === 'student').at(-1)?.id });
  }
  private refreshRecovery(sessionId: string): void {
    const recovery = this.animationRecovery.get(sessionId);
    if (recovery) recovery.signature = this.recoverySignature(sessionId);
  }
  async retryAnimation(input: { sessionId: string; token: string }): Promise<void> {
    const recovery = this.animationRecovery.get(input.sessionId);
    if (!recovery || !this.epochs.isCurrent(input.sessionId, recovery.epoch) || recovery.token !== input.token || recovery.signature !== this.recoverySignature(input.sessionId) || recovery.identity !== this.options.provider.identity?.()) throw new Error('This animation retry is no longer current. Use Animate this for your current diagram.');
    this.animationRecovery.delete(input.sessionId);
    const request = { sessionId: input.sessionId, text: recovery.text, visualIntent: 'animate' as const, retryOnly: true };
    const admission = this.options.safety ? await this.admit(input.sessionId, recovery.text, 'follow-up', { visualIntent: 'animate', retryOnly: true }) : undefined;
    await this.withAdmissionTrace(admission,()=>this.run(request,true,admission));
  }
  private async run(input: { sessionId: string; text: string; selectionIds?: string[]; visualIntent?: 'animate'; retryOnly?: boolean }, continuation: boolean, admission?: Admission): Promise<void> {
    const model = admission?.model ?? this.options.model(); if (!model) throw new Error('Choose an available teaching model in Settings before starting your lesson.');
    const scope = admission?.scope ?? this.options.provider.scope?.();
    assertLearnerSafe(this.options.store.load(input.sessionId), 'saved-content');
    const { epoch, signal } = admission ?? this.epochs.begin(input.sessionId); this.options.cancelLocal?.();
    this.activeSessions.add(input.sessionId); this.continuations.delete(input.sessionId); this.animationRecovery.delete(input.sessionId);
    this.prepared.set(input.sessionId, new Map());
    const requestId=admission?.requestId??randomUUID(),started=admission?.startedAt??performance.now();
    const trace=admission?.trace??preparationDiagnostics.start({providerId:scope?.providerId??this.options.provider.id??'chatgpt',modelId:model,requestId},started,signal);
    const emit = (event: TutorEvent) => { if (this.epochs.isCurrent(input.sessionId, epoch)) this.options.emit(event); };
    const stage = (value: 'finding-material' | 'generating' | 'reviewing-answer' | 'validating-visual' | 'repairing', attempt = 0) => {trace.stage(value);emit({ type: 'preparation', sessionId: input.sessionId, epoch, requestId, stage: value, attempt, elapsedMs: Math.max(0, performance.now() - started) });};
    if (!continuation) this.options.store.addMessage(input.sessionId, 'student', input.text);
    const lesson = this.options.store.load(input.sessionId), initialScene = lesson.scene.filter(e => e.semanticRole !== 'learner-note');
    const batch = new PreparationBatch(initialScene);
    let sceneRevision = this.options.store.sceneRevision(lesson.id);
    emit({ type: 'status', sessionId: lesson.id, epoch, phase: 'thinking' });
    if (admission) this.options.safety!.derive(lesson, [admission.task], 'saved-content');
    let expectedSnapshot = JSON.stringify(lesson);
    const current = () => {
      signal.throwIfAborted();
      if (!this.epochs.isCurrent(lesson.id, epoch)) throw new Error('The lesson request was canceled.');
      if (this.options.store.sceneRevision(lesson.id) !== sceneRevision) throw new Error('Your canvas changed while the teacher was preparing a step. Ask your next question to continue from your edits.');
      if (admission) {
        if (model !== this.options.model() || admission.identity !== this.options.provider.identity?.() || JSON.stringify(scope) !== JSON.stringify(this.options.provider.scope?.())) throw new Error('Your teaching connection changed. Ask your question again.');
        this.options.safety!.assertCurrent(admission.permit, admission.task);
        if (JSON.stringify(this.options.store.load(lesson.id)) !== expectedSnapshot) throw new Error('Your lesson changed while the teacher was preparing a step. Ask your next question to continue.');
      }
    };
    const requestKey = artifactDigest({ requestId, epoch, scope, snapshot: expectedSnapshot });this.options.onRequest?.(requestKey);
    const requirement = continuation && !input.retryOnly ? 'standard' : resolveVisualRequirement(input.text, input.visualIntent);
    const tool = { type: 'namespace', name: 'teaching', description: 'Present complete validated teaching steps on the learner’s local canvas.', tools: [{ type: 'function', name: 'present_beat', description: 'Present one digestible step of a substantive explanation with a meaningful editable visual.', strict: true, parameters: this.options.teacher.getTeachingToolParameters() }] };
    try {
      stage('finding-material');
      const evidence = await this.options.evidence?.(lesson, input.text); current();
      if (this.options.safety && evidence?.length) { await this.options.safety.inspect(evidence, 'study-material', signal); current(); }
      const observation=await this.options.observation?.(lesson,signal);current();
      const context = this.options.teacher.buildLessonContext(lesson, input.text, input.selectionIds, evidence,observation);
      let suppliedEvidence: SourceExcerpt[] = [];
      if (lesson.plan?.sourceDocumentIds.length) { try { suppliedEvidence = JSON.parse(context).sourceEvidence ?? []; } catch { throw new Error('Teaching source context could not be validated.'); } }
      const items: unknown[] = [...this.options.store.providerHistory(lesson.id, scope), { role: continuation ? 'developer' : 'user', content: context }];
      if (input.retryOnly) items.push({ role: 'developer', content: 'Retry only the missing animation for the current visible diagram. Do not repeat previously presented explanations or add a learner message. Preserve the current topic and requested depth.' });
      else if (continuation) items.push({ role: 'developer', content: `Continue the ongoing lesson after previous steps were actually presented. Build on the visible explanation: deepen the mechanism, formal relationship or worked example as appropriate. This is internal progression, not a learner message. Automatic continuation round ${this.continuousRounds.get(lesson.id) ?? 1}; pause with a purposeful prediction/application question before round 8. Use next=continue while developing the explanation, next=ask for a purposeful check, or next=finish for a natural completion.` });
      if (requirement === 'animation') items.push({ role: 'developer', content: 'The learner explicitly requested animation. Include meaningful subject movement: a nonzero path, meaningful nonconstant numeric tween or a validated changing simulation. Camera motion, highlights, fades and decorative pulses alone do not satisfy this request. Preserve detailed explanations.' });
      let diagnostics: string[] = [];
      for (let round = 0; round <= LIMITS.maxRepairAttempts; round++) {
        current(); stage(round ? 'repairing' : 'generating', round);
        const response = await completeTeaching(this.options.provider, { model, instructions: this.options.teacher.buildTeacherInstructions(), input: items, tools: [tool], scope, safetyPermit: admission?.permit, safetyTask: admission?.task }, signal,value=>stage(value,round));
        current(); stage('reviewing-answer', round);
        if (this.options.safety) { await this.options.safety.inspect(response, 'model-output', signal,admission?.task); current(); }
        if (response.modelMetadata) emit({ type: 'model', sessionId: lesson.id, epoch, metadata: response.modelMetadata });
        items.push(...response.output);
        const feedback: unknown[] = []; diagnostics = [];
        for (const call of response.calls) {
          if (call.namespace !== 'teaching' || call.name !== 'present_beat') throw new Error('The teaching service requested an unsupported action.');
          let output: Record<string, unknown>, checkingSafety = false;
          try {
            stage('validating-visual', round);
            let beat: TeachingBeat = { ...this.options.teacher.parseTeachingBeat(JSON.parse(call.arguments)), id: randomUUID() };
            if (lesson.plan) {
              const progress = this.options.store.loadLearningProgress(lesson.id)!;
              if (beat.conceptId && beat.conceptId !== progress.activeConceptId) throw new Error('Teach only the active roadmap concept.');
              if (!beat.chunks?.length) throw new Error('Provide short narration chunks and teaching cues for this planned concept.');
              beat = { ...beat, conceptId: progress.activeConceptId };
              if (lesson.plan.sourceDocumentIds.length) assertSuppliedSourceRefs(beat.sourceRefs ?? [], suppliedEvidence.map(e => e.ref));
              this.options.validateSources?.(beat, lesson, suppliedEvidence);
            }
            if (!beat.next || !['continue', 'ask', 'finish'].includes(beat.next)) throw new Error('Set next explicitly to continue, ask or finish.');
            if (this.options.safety) { checkingSafety = true; this.options.safety.derive(beat, [response, lesson], 'model-output'); checkingSafety = false; }
            if(input.retryOnly&&(beat.simulation||beat.cues?.some(cue=>cue.action.type==='experiment')))throw new Error('This retry is visual-only. Use declarative path/tween animation without a new experiment.');
            let motionEvidence: ExperimentMotionEvidence | undefined;
            if (beat.simulation) {
              if (!this.options.prepareSimulation) throw new Error('Local experiment runtime is unavailable. Use a declarative diagram.');
              const prepared = await this.options.prepareSimulation(beat, signal, requestKey,requirement==='animation');
              if ('beat' in prepared) { beat = prepared.beat; motionEvidence = prepared.motionEvidence; } else beat = prepared;
            }
            current();
            const readability = assessSceneReadability(beat.canvas.entities, beat.cues ?? []);
            if (readability.some(d => d.code === 'invalid-bounds')) throw new Error(readability[0].message);
            if (round < LIMITS.maxRepairAttempts && readability.some(d => d.code === 'label-size' || d.code === 'extreme-spread')) throw new Error(readability.map(d => d.message).join(' '));
            if (
              round < LIMITS.maxRepairAttempts &&
              beat.canvas.mode === 'replace' &&
              !beat.simulation &&
              !beat.spatialScene &&
              beat.canvas.entities.length > 0 &&
              beat.canvas.entities.length < 4 &&
              beat.canvas.entities.every(e => e.kind === 'text' || e.kind === 'equation')
            ) {
              throw new Error('Your canvas only has plain text with no visual diagram. Draw a clear diagram using rect, circle, line, arrow, path, or plot shapes with pastel fills (#E8EAFF, #DDF5E8, #FFF3D6, #FFE8E2) and labeled elements.');
            }
            const parents = [response, lesson, ...batch.beats];
            if (this.options.safety) { checkingSafety = true; this.options.safety.derive(beat, parents, 'model-output'); this.options.safety.derive(beat.narration, [beat], 'narration'); for (const chunk of adaptTeachingBeat(beat).chunks) this.options.safety.derive(chunk.text, [beat], 'narration'); checkingSafety = false; }
            const accepted = batch.acceptCandidate(beat, response, motionEvidence);
            if (this.options.safety) { checkingSafety = true; this.options.safety.derive(accepted.beat, [beat, ...parents], 'model-output'); for(const candidate of batch.candidates)this.options.safety.derive(candidate.scene, [lesson, ...batch.beats], 'saved-content'); checkingSafety = false; }
            output = { ok: true, prepared: true, presented: false, beatId: accepted.beat.id, entityIds: accepted.beat.canvas.entities.map(e => e.id), ...(beat.simulation ? { simulationValidation: beat.simulation.validation } : {}) };
          } catch (error) {
            if (signal.aborted) return;
            if (checkingSafety || error instanceof LearnerSafetyError) throw error;
            const diagnostic = error instanceof Error ? error.message : 'Teaching step could not be validated.';
            diagnostics.push(diagnostic);
            output = { ok: false, presented: false, diagnostics: diagnostic, repairAttemptsRemaining: LIMITS.maxRepairAttempts - round };
          }
          feedback.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(output) });
        }
        items.push(...feedback); current();
        this.options.store.transaction(() => {
          this.options.store.recordProviderRound(lesson.id, response.output, feedback, response.modelMetadata, response.historyScope);
          this.options.safety?.derive(this.options.store.load(lesson.id), [lesson, response, ...batch.beats], 'saved-content');
        });
        expectedSnapshot = JSON.stringify(this.options.store.load(lesson.id)); sceneRevision = this.options.store.sceneRevision(lesson.id);
        const motion = assessMotion(batch.beats, initialScene, batch.evidence, requestKey);
        const missingMotion = requirement === 'animation' && motion.status !== 'satisfied';
        if (missingMotion) diagnostics.push(...motion.diagnostics);
        if (!response.calls.length) diagnostics.push(response.repairDiagnostic ?? 'Use teaching.present_beat to provide a complete teaching step and visual.');
        if (batch.beats.length && !diagnostics.length || round === LIMITS.maxRepairAttempts) {
          if (!batch.beats.length) throw new Error('This teaching step could not be prepared after two repairs. Your canvas is saved. Try another explanation.');
          current();
          this.options.store.transaction(() => {
            for (const candidate of batch.candidates) {
              this.options.store.commitBeat(lesson.id, candidate.beat, candidate.scene);
              this.options.safety?.derive(adaptTeachingBeat(candidate.beat), [candidate.beat], 'saved-content');
            }
            this.options.safety?.derive(this.options.store.load(lesson.id), [lesson, ...batch.beats], 'saved-content');
          });
          for (const candidate of input.retryOnly ? [] : batch.candidates) this.prepared.get(lesson.id)!.set(candidate.beat.id, { epoch, beat: candidate.beat, narration: '', complete: false });
          emit({ type: 'status', sessionId: lesson.id, epoch, phase: 'drawing' });
          if(input.retryOnly){
            const candidate=batch.candidates.find(c=>assessMotion([c.beat],c.baseline,c.evidence?[c.evidence]:[],requestKey).status==='satisfied');
            if(candidate)emit({type:'animation-preview',sessionId:lesson.id,epoch,beat:candidate.beat,baselineScene:this.options.store.loadAcceptedBaseline(lesson.id,candidate.beat.id)??candidate.baseline});
            this.activeSessions.delete(lesson.id);
          }else for (const candidate of batch.candidates) emit({ type: 'beat', sessionId: lesson.id, epoch, beat: candidate.beat, baselineScene: this.options.store.loadAcceptedBaseline(lesson.id, candidate.beat.id) });
          if (missingMotion || diagnostics.length) {
            const token = randomUUID();
            this.animationRecovery.set(lesson.id, { token, text: input.text, signature: this.recoverySignature(lesson.id), identity: this.options.provider.identity?.(), epoch });
            emit({ type: 'animation-recovery', sessionId: lesson.id, epoch, token, message: 'The explanation is ready, but the animation could not be prepared. You can retry the animation.' });
          }
          emit({ type: 'status', sessionId: lesson.id, epoch, phase: 'ready' }); emit({ type: 'done', sessionId: lesson.id, epoch });trace.finish(missingMotion||diagnostics.length?'partial':'completed');return;
        }
        items.push({ role: 'developer', content: batch.repairFeedback(diagnostics) });
      }
    } catch (error) {
      trace.finish(signal.aborted?'cancelled':'failed');
      if (signal.aborted || !this.epochs.isCurrent(lesson.id, epoch)) return;
      this.activeSessions.delete(lesson.id);
      const failure=publicPreparationFailure(error);const message=error instanceof Error?error.message:'The lesson could not continue. Your canvas is saved.';
      emit({ type: 'error', sessionId: lesson.id, epoch, ...failure, message: message+(failure.retryAfterSeconds?` Try again after ${failure.retryAfterSeconds} seconds.`:'') });
      emit({ type: 'status', sessionId: lesson.id, epoch, phase: 'paused' });
    }
  }
}
