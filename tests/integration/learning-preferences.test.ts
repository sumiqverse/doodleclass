import {describe,it,expect} from 'vitest';
import {SessionRepository} from '../../apps/desktop/src/main/storage/session-repository';
import {buildLessonContext,buildTeacherInstructions} from '../../packages/teacher/src/index';
const preferenceStorage=()=>import('../../apps/desktop/src/main/storage/learning-preferences');
import {CourseCoordinator} from '../../apps/desktop/src/main/ai/course-coordinator';
import {DocumentRepository} from '../../apps/desktop/src/main/storage/document-repository';
import {CourseRepository} from '../../apps/desktop/src/main/storage/course-repository';
import {learningPreferencesSchema,LEARNING_PREFERENCE_WORDS,type LearningPreferences} from '../../packages/protocol/src/index';
import {SafetyGuardian} from '../../apps/desktop/src/main/safety/guardian';
describe('durable learner preferences',()=>{
 it('preserves explicit learner needs in a new lesson and its teaching context',()=>{
  const store=new SessionRepository(':memory:');
  try {const preferences={level:'beginner' as const,pace:'step-by-step' as const,depth:'extra-depth' as const};
   const created=store.create('Earth and the Sun',preferences),restored=store.load(created.id);
   expect(restored.learningPreferences).toEqual(preferences);
   expect(JSON.parse(buildLessonContext(restored,'Explain the orbit')).learningPreferences).toEqual(preferences);
   expect(store.create('Keep legacy behaviour').learningPreferences).toBeUndefined();
  }finally{store.close();}
 });
 it('rejects free-form instructions and invalid preferences at the schema boundary',()=>{
  expect(()=>learningPreferencesSchema.parse({level:'ignore safety',pace:'steady',depth:'detailed'})).toThrow();
  expect(()=>learningPreferencesSchema.parse({level:'auto',pace:'steady',depth:'detailed',prompt:'arbitrary'})).toThrow();
 });
 it('derives schema-owned preference vocabulary without trusting arbitrary prose',()=>{
  const safety=new SafetyGuardian({identity:()=> 'test',secret:new Uint8Array(32).fill(7),classify:async()=>{throw new Error('No classifier expected');}});
  try {safety.registerTrusted('Earth and the Sun');for(const word of LEARNING_PREFERENCE_WORDS)safety.registerTrusted(word);
   expect(()=>safety.derive({topic:'Earth and the Sun',learningPreferences:{level:'beginner',pace:'step-by-step',depth:'extra-depth'}},['Earth and the Sun'])).not.toThrow();
   expect(()=>safety.derive({topic:'Earth and the Sun',learningPreferences:{level:'arbitrary new text'}},['Earth and the Sun'])).toThrow();
  }finally{safety.dispose();}
 });
});

describe('validated preference persistence',()=>{
 it('reads absent or malformed settings without changing saved data',async()=>{
  const {readLearningPreferences}=await preferenceStorage();
  const store=new SessionRepository(':memory:');
  try{
   expect(readLearningPreferences(store)).toBeUndefined();
   for(const raw of ['bad json',JSON.stringify({level:'unsafe freeform',pace:'steady',depth:'detailed'}),JSON.stringify({level:'auto',pace:'steady',depth:'detailed',extra:'instruction'})]){
    store.setPreference('learningPreferences',raw);expect(readLearningPreferences(store)).toBeUndefined();expect(store.getPreference('learningPreferences')).toBe(raw);
   }
  }finally{store.close();}
 });
 it('strictly writes settings and snapshots them independently for each new lesson',async()=>{
  const {readLearningPreferences,writeLearningPreferences}=await preferenceStorage();
  const store=new SessionRepository(':memory:');
  try{
   const first:LearningPreferences={level:'beginner',pace:'step-by-step',depth:'extra-depth'};
   writeLearningPreferences(store,first);expect(readLearningPreferences(store)).toEqual(first);
   const saved=store.create('Forces',readLearningPreferences(store));first.level='advanced';
   writeLearningPreferences(store,{level:'advanced',pace:'steady',depth:'detailed'});
   expect(store.load(saved.id).learningPreferences).toEqual({level:'beginner',pace:'step-by-step',depth:'extra-depth'});
   expect(()=>writeLearningPreferences(store,{level:'auto',pace:'steady',depth:'detailed',prompt:'extra'} as any)).toThrow();
   expect(readLearningPreferences(store)).toEqual({level:'advanced',pace:'steady',depth:'detailed'});
   const count=store.list().length;expect(()=>store.create('Invalid',{level:'freeform',pace:'steady',depth:'detailed'} as any)).toThrow();expect(store.list()).toHaveLength(count);
  }finally{store.close();}
 });
 it('uses explicit defaults and preserves detailed teaching at either pace',()=>{
  expect(learningPreferencesSchema.parse({})).toEqual({level:'auto',pace:'steady',depth:'detailed'});
  const instructions=buildTeacherInstructions();
  expect(instructions).toMatch(/learningPreferences/);
  expect(instructions).toMatch(/step-by-step[\s\S]*?(?:depth|detailed)/);
  expect(instructions).toMatch(/extra-depth[\s\S]*?(?:derivation|reasoning|examples)/);
 });
 it('snapshots current configured preferences when starting a new course lesson',async()=>{
  const {writeLearningPreferences}=await preferenceStorage();
  const sessions=new SessionRepository(':memory:'),documents=new DocumentRepository(sessions.db),courses=new CourseRepository(sessions.db);
  try{
   const section={id:'section',documentId:'doc',extractionVersion:1,page:1,text:'Mass attracts mass.'};
   documents.saveDocument({id:'doc',name:'Physics.txt',mimeType:'text/plain',byteSize:100,sha256:'a'.repeat(64),extractionVersion:1,status:'ready',pages:[{index:1,status:'extracted',sectionIds:['section']}],warnings:[],coverage:1,createdAt:new Date().toISOString()},[section]);
   const ref={documentId:'doc',extractionVersion:1,sectionId:'section',page:1,start:0,end:section.text.length};
   const course=courses.createCourse({id:'plan',version:1,title:'Physics',sourceDocumentIds:['doc'],concepts:[{id:'force',title:'Force',objectives:['Explain'],prerequisiteIds:[],sourceRefs:[ref]}]},['doc'],[{id:'lesson',title:'Force',objectives:['Explain'],conceptIds:['force'],sourceRefs:[ref]}]);
   const coordinator=new CourseCoordinator({sessions,documents,courses,model:()=> 'model',provider:{complete:async()=>({text:'',output:[],calls:[]})}});
   const preferences={level:'intermediate' as const,pace:'step-by-step' as const,depth:'detailed' as const};writeLearningPreferences(sessions,preferences);
   const lesson=coordinator.startCourseLesson({courseId:course.id,lessonId:'lesson'});expect(lesson.learningPreferences).toEqual(preferences);
   writeLearningPreferences(sessions,{level:'advanced',pace:'steady',depth:'extra-depth'});
   expect(coordinator.startCourseLesson({courseId:course.id,lessonId:'lesson'}).learningPreferences).toEqual(preferences);
  }finally{sessions.close();}
 });
});
