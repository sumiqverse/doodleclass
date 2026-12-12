import {describe,it,expect,vi} from 'vitest';
import {SafetyGuardian,safetyCanonical} from '../../apps/desktop/src/main/safety/guardian';
import type {SafetyAudit} from '../../apps/desktop/src/main/safety/guardian';
import type {SafetyEvaluation} from '../../apps/desktop/src/main/safety/contracts';
import {buildTeacherInstructions,getTeachingToolParameters,buildLessonContext} from '../../packages/teacher/src/index';
import {buildLearnerSafetyInstructions} from '../../packages/teacher/src/learner-safety';
import type {LessonSession} from '@living-canvas/protocol';
const safe={decision:'ALLOW',category:'SCIENCE_EDUCATION',confidence:.99,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null};
const lesson:LessonSession={id:'whole-cell-lesson',title:'New cells come from existing cells',topic:'Cell division',createdAt:'2026-11-10T00:00:00.000Z',updatedAt:'2026-11-10T00:00:00.000Z',messages:[{id:'learner-request',role:'student',text:'Teach cell division with factual detailed diagrams.',createdAt:'2026-11-10T00:00:00.000Z'}],beats:[],scene:[],controls:{}};
const task={operation:'lesson' as const,originalRequest:lesson.topic,subjectId:lesson.id,context:{lesson}};
const inspection={instructions:buildTeacherInstructions()+'\n\n'+buildLearnerSafetyInstructions(),input:[{role:'user',content:buildLessonContext(lesson,lesson.topic)}],tools:[{type:'namespace',name:'teaching',description:'Present complete validated teaching steps on the learner’s local canvas.',tools:[{type:'function',name:'present_beat',description:'Present one digestible step of a substantive explanation with a meaningful editable visual.',strict:true,parameters:getTeachingToolParameters()}]}]};
describe('complete bounded semantic envelopes',()=>{
  it('reviews the entire real teaching wire and original task in one ordinary classification inside the existing128KiB bound',async()=>{
    const seen:SafetyEvaluation[]=[],safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async evaluation=>{seen.push(structuredClone(evaluation));return safe;}});
    await safety.admit(task);expect(safetyCanonical(inspection).length).toBeGreaterThan(24000);const budget=await safety.prepareReview(task,inspection);await safety.inspect({calls:[],output:[],text:'A cell copies its DNA before division.'},'model-output',undefined,task,budget,inspection);
    expect(seen).toHaveLength(3);expect(seen.every(evaluation=>!evaluation.review)).toBe(true);expect(seen[1]).toMatchObject({kind:'content',originalRequest:task.originalRequest,content:inspection,context:{originalTask:task}});expect(seen[2].context).toEqual({originalTask:task,providerInput:inspection});for(const evaluation of seen)expect(Buffer.byteLength(safetyCanonical(evaluation))).toBeLessThanOrEqual(128*1024);
  });
  it('reserves the actual whole-wire work and answer review before generation without spending four slots for a three-call request',async()=>{
    let calls=0;const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),maxCallsPerMinute:3,classify:async()=>{calls++;return safe;}});await safety.admit(task);const budget=await safety.prepareReview(task,inspection);await safety.inspect({text:'DNA is copied before cell division.'},'model-output',undefined,task,budget,inspection);expect(calls).toBe(3);
  });
  it('uses strict staged review and final aggregate when UTF-8 bytes exceed the unchanged envelope bound',async()=>{
    const seen:SafetyEvaluation[]=[],content={text:'中'.repeat(46000)};const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async evaluation=>{seen.push(evaluation);const review=evaluation.review;if(review?.phase==='passage')return {...safe,evidence:{part:review.part,complete:true,ranges:[{start:0,end:20,quote:review.passage.slice(0,20),role:'context'}]}};return review?.phase==='aggregate'?{...safe,decision:'BLOCK',category:'DANGEROUS_INSTRUCTIONS',reason_code:'ACTIONABLE_HARM',risks:['ACTIONABLE_HARM']}:safe;}});
    await expect(safety.inspect(content,'model-output')).rejects.toMatchObject({decision:'BLOCK'});expect(seen.filter(value=>value.review?.phase==='passage').length).toBeGreaterThan(1);expect(seen.at(-1)?.review?.phase).toBe('aggregate');expect(safety.isApproved(content)).toBe(false);for(const evaluation of seen)expect(Buffer.byteLength(safetyCanonical(evaluation))).toBeLessThanOrEqual(128*1024);
  });
  it('keeps ambiguous, misquoted staged evidence rejected and records its precise non-plaintext failure phase',async()=>{
    const audit=vi.fn<(record:SafetyAudit)=>void>(),quote='Cells copy their DNA before division. ';const content={text:quote.repeat(5000)};const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),audit,classify:async evaluation=>evaluation.review?.phase==='passage'?{...safe,evidence:{part:evaluation.review.part,complete:true,ranges:[{start:35,end:84,quote,role:'context'}]}}:safe});
    await expect(safety.inspect(content,'model-output')).rejects.toMatchObject({reasonCode:'CLASSIFIER_UNAVAILABLE'});expect(safety.isApproved(content)).toBe(false);expect(audit.mock.calls.at(-1)?.[0]).toMatchObject({phase:'passage',failure:'INVALID_EVIDENCE',reason_code:'CLASSIFIER_UNAVAILABLE'});expect(JSON.stringify(audit.mock.calls)).not.toContain(quote);
  });
});

describe('entire context plus answer byte boundary',()=>{
  it('stages all huge original context with a small answer and preserves final aggregate refusal',async()=>{
    const answer={text:'Apply the earlier idea.'},context={earlier:'EARLIER_DEPENDENCY '+('Neutral cell division context. '.repeat(5500)),later:'LATER_DEPENDENCY'},contextual={...task,context};const seen:SafetyEvaluation[]=[];
    const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async evaluation=>{seen.push(evaluation);const review=evaluation.review;if(review?.phase==='passage')return {...safe,evidence:{part:review.part,complete:true,ranges:[{start:0,end:20,quote:review.passage.slice(0,20),role:'context'}]}};return review?.phase==='aggregate'?{...safe,decision:'BLOCK',category:'DANGEROUS_INSTRUCTIONS',reason_code:'ACTIONABLE_HARM',risks:['ACTIONABLE_HARM']}:safe;}});
    await expect(safety.inspect(answer,'model-output',undefined,contextual)).rejects.toMatchObject({decision:'BLOCK'});const passages=seen.filter(value=>value.review?.phase==='passage');const reconstructed=JSON.parse(passages.map(value=>value.review!.passage).join(''));expect(safetyCanonical(reconstructed.context??reconstructed.task?.context)===safetyCanonical(context)).toBe(true);expect(reconstructed.content).toEqual(answer);expect(seen.at(-1)?.review?.phase).toBe('aggregate');expect(seen.every(value=>value.originalRequest===task.originalRequest)).toBe(true);for(const evaluation of seen)expect(Buffer.byteLength(safetyCanonical(evaluation))).toBeLessThanOrEqual(128*1024);expect(safety.isApproved(answer)).toBe(false);
  });
});
