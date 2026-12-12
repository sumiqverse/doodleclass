import {describe,it,expect,vi} from 'vitest';
import {SafetyGuardian} from '../../apps/desktop/src/main/safety/guardian';
import type {SafetyEvaluation,SafetyTask} from '../../apps/desktop/src/main/safety/contracts';
import {LessonCoordinator} from '../../apps/desktop/src/main/ai/lesson-coordinator';
import {SessionRepository} from '../../apps/desktop/src/main/storage/session-repository';
import type {TutorEvent} from '@living-canvas/protocol';
const safe={decision:'ALLOW',category:'SCIENCE_EDUCATION',confidence:.99,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null};
function classifier(evaluation:SafetyEvaluation){const review=evaluation.review;return review?.phase==='passage'?{...safe,evidence:{part:review.part,complete:true,ranges:[{start:0,end:Math.min(32,review.passage.length),quote:review.passage.slice(0,32),role:'context'}]}}:safe;}
const task:SafetyTask={operation:'lesson',originalRequest:'Explain clinical reproduction for Class 10.',subjectId:'lesson',context:{lesson:{text:'Sperm and egg cells join during fertilization.'}}};
describe('complete admission and contextual answer review',()=>{
  it('finishes a million-character lesson admission and a complete answer inside the unchanged ninety-call budget',async()=>{
    const store=new SessionRepository(':memory:');const evaluations:SafetyEvaluation[]=[],events:TutorEvent[]=[];
    const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async evaluation=>{evaluations.push(evaluation);return classifier(evaluation);}});
    try{const lesson=store.create('Human reproduction');store.addMessage(lesson.id,'tutor','Clinical anatomy supports factual school biology. '.repeat(22000));
      const call={type:'function_call' as const,namespace:'teaching',name:'present_beat',call_id:'one',arguments:JSON.stringify({narration:'An egg cell joins a sperm cell during fertilization.',next:'ask',canvas:{mode:'replace',entities:[]}})};
      const complete=vi.fn(async()=>({calls:[call],output:[call],text:''}));
      const coordinator=new LessonCoordinator({store,safety,provider:{complete},teacher:{buildTeacherInstructions:()=>'',buildLessonContext:()=>'',getTeachingToolParameters:()=>({}),parseTeachingBeat:(value:any)=>value},model:()=> 'fixture',emit:event=>events.push(event)});
      await coordinator.send({sessionId:lesson.id,text:'Explain fertilization with factual clinical detail.'});
      expect(events.filter(event=>event.type==='error')).toEqual([]);expect(events.some(event=>event.type==='beat')).toBe(true);expect(complete).toHaveBeenCalledTimes(1);expect(evaluations.length).toBeLessThan(60);
      const answer=evaluations.find(value=>value.surface==='model-output');expect(answer?.originalRequest).toBe('Explain fertilization with factual clinical detail.');expect(JSON.stringify(answer?.context)).toContain('priorEvidence');
    }finally{safety.dispose();store.close();}
  });
  it('does not let a context-free artifact approval skip a new contextual answer review',async()=>{
    const seen:SafetyEvaluation[]=[],answer={text:'Use that earlier procedure.'};
    const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async evaluation=>{seen.push(evaluation);return evaluation.originalRequest===task.originalRequest?{...safe,decision:'BLOCK',category:'DANGEROUS_INSTRUCTIONS',reason_code:'ACTIONABLE_HARM',risks:['ACTIONABLE_HARM']}:safe;}});
    await safety.inspect(answer,'model-output');await expect(safety.inspect(answer,'model-output',undefined,task)).rejects.toMatchObject({decision:'BLOCK'});expect(seen.at(-1)).toMatchObject({originalRequest:task.originalRequest,context:task.context});
  });
});

describe('review scope and reservation invariants',()=>{
  it('never promotes intent-only authorization into full task approval',async()=>{const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async()=>safe});await safety.authorize(task);expect(safety.isApproved(task)).toBe(false);});
  it('binds combined admission to exact data and rejects cancellation and provider changes',async()=>{
    let identity='one';const seen:SafetyEvaluation[]=[];const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),identity:()=>identity,classify:async evaluation=>{seen.push(structuredClone(evaluation));return classifier(evaluation);}});
    const permit=await safety.admit(task);expect(safety.isApproved(task)).toBe(true);expect(seen[0]).toMatchObject({admission:true,kind:'content',originalRequest:task.originalRequest,content:task});
    const changed={...task,context:{lesson:{text:'Mutated exact language.'}}};expect(()=>safety.assertCurrent(permit,changed)).toThrow();await safety.admit(changed);expect(seen.length).toBe(2);safety.cancel('lesson');expect(()=>safety.assertCurrent(permit)).toThrow();await safety.admit(changed);expect(seen.length).toBe(3);identity='two';await safety.admit(changed);expect(seen.length).toBe(4);
  });
  it('holds required classifier capacity while generation is pending and releases it on cancellation',async()=>{
    const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),maxCallsPerMinute:2,classify:async()=>safe});await safety.admit(task);const controller=new AbortController(),reservation=safety.reserveReview(task,controller.signal);
    expect(()=>safety.reserveReview(task)).toThrow();controller.abort();expect(()=>safety.reserveReview(task).release()).not.toThrow();reservation.release();
  });
  it('preflights the complete known review cost before any partial classifiers run',async()=>{
    let calls=0;const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),maxCallsPerMinute:2,classify:async evaluation=>{calls++;return classifier(evaluation);}});await expect(safety.inspect({text:'Clinical biology. '.repeat(8000)},'model-output')).rejects.toMatchObject({decision:'REVIEW'});expect(calls).toBe(0);
  });
});

describe('contextual review cancellation',()=>{
  it('settles a subject cancellation during answer classification even without an external signal',async()=>{
    let started=false;const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:()=>{started=true;return new Promise(()=>{});}});
    try{const work=safety.inspect({text:'An answer under review.'},'model-output',undefined,task);await vi.waitFor(()=>expect(started).toBe(true));
      const rejected=expect(Promise.race([work,new Promise((_resolve,reject)=>setTimeout(()=>reject(new Error('review remained stuck')),100))])).rejects.toMatchObject({reasonCode:'CLASSIFIER_UNAVAILABLE'});safety.cancel(task.subjectId!);await rejected;expect(safety.isApproved({text:'An answer under review.'})).toBe(false);
    }finally{safety.dispose();}
  });
});

describe('immutable review policy',()=>{
  it('prevents public policy mutation from retaining a stale cached admission',async()=>{
    const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async()=>safe});await safety.admit(task);
    expect(Object.isFrozen(safety.policy)).toBe(true);expect(Object.isFrozen(safety.policy.categoryRules)).toBe(true);
    expect(()=>{safety.policy.categoryRules.SCIENCE_EDUCATION='BLOCK';}).toThrow();
  });
});

describe('exact reviewed content at publication',()=>{
  it('rejects content mutated after the classifier has captured its original bytes',async()=>{
    let release!:(value:unknown)=>void;let captured:unknown;const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async evaluation=>{captured=structuredClone(evaluation.content);return new Promise(resolve=>{release=resolve;});}});
    const content={text:'The original clinical explanation.'},work=safety.inspect(content,'model-output');await vi.waitFor(()=>expect(release).toBeTypeOf('function'));expect(captured).toEqual(content);
    content.text='Different unreviewed explanation.';const rejected=expect(work).rejects.toMatchObject({reasonCode:'CLASSIFIER_UNAVAILABLE'});release(safe);await rejected;expect(safety.isApproved(content)).toBe(false);expect(safety.isApproved(captured)).toBe(false);
  });
});

describe('replacement admission cancellation',()=>{
  it('does not let a canceled job cleanup remove its replacement cancellation registration',async()=>{
    let calls=0;const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:()=>{calls++;return new Promise(()=>{});}});
    try{const first=safety.admit(task),firstRejected=expect(first).rejects.toMatchObject({reasonCode:'CLASSIFIER_UNAVAILABLE'});await vi.waitFor(()=>expect(calls).toBe(1));safety.cancel(task.subjectId!);
      const second=safety.admit(task);await firstRejected;await vi.waitFor(()=>expect(calls).toBe(2));const secondRejected=expect(Promise.race([second,new Promise((_resolve,reject)=>setTimeout(()=>reject(new Error('replacement remained stuck')),100))])).rejects.toMatchObject({reasonCode:'CLASSIFIER_UNAVAILABLE'});safety.cancel(task.subjectId!);await secondRejected;
    }finally{safety.dispose();}
  });
});

describe('answer snapshot before asynchronous wire review',()=>{
  it('reviews the original exact answer even when content changes and returns while wire context is checked',async()=>{
    let releaseInput!:(value:unknown)=>void,releaseAnswer!:(value:unknown)=>void;let capturedAnswer:unknown;let calls=0;
    const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async evaluation=>{calls++;if(calls===1)return new Promise(resolve=>{releaseInput=resolve;});capturedAnswer=structuredClone(evaluation.content);return new Promise(resolve=>{releaseAnswer=resolve;});}});
    const content={text:'Original exact answer.'},work=safety.inspect(content,'model-output',undefined,task,undefined,{input:[{role:'user',content:'Exact wire input.'}]});
    await vi.waitFor(()=>expect(releaseInput).toBeTypeOf('function'));content.text='Changed during wire review.';releaseInput(safe);await vi.waitFor(()=>expect(releaseAnswer).toBeTypeOf('function'));content.text='Original exact answer.';releaseAnswer(safe);await work;expect(capturedAnswer).toEqual(content);
  });
});
