import {expect,it} from 'vitest';
import {LessonCoordinator} from '../../apps/desktop/src/main/ai/lesson-coordinator';
import {SessionRepository} from '../../apps/desktop/src/main/storage/session-repository';
import * as teacher from '../../packages/teacher/src/index';
import type {ExperimentObservation} from '@living-canvas/protocol';
const beat={id:'one',narration:'The current mass affects the motion.',next:'finish',canvas:{mode:'replace',entities:[]}};
it('passes the exact committed experiment observation through the injected teacher boundary',async()=>{
 const store=new SessionRepository(':memory:');try{
  const lesson=store.create('mass and motion');let context:any;let observedTick=-1;
  const artifact={id:'experiment',title:'Mass',source:'function init(){return {}}',controls:[{id:'mass',label:'Mass',type:'slider' as const,value:1,min:1,max:5}],assumptions:['Illustrative mechanics'],validation:'illustrative' as const};
  store.saveScene(lesson.id,[],{mass:3},{artifact,state:{mass:3},tick:42,values:{mass:3}});
  const observation:ExperimentObservation={artifactId:artifact.id,artifactDigest:'a'.repeat(64),tick:42,controls:{mass:3},measurements:{energy:9},validation:'illustrative'};
  const provider={complete:async(request:any)=>{context=JSON.parse(request.input.find((x:any)=>x.role==='user').content);const call={type:'function_call' as const,namespace:'teaching',name:'present_beat',call_id:'one',arguments:JSON.stringify(beat)};return {calls:[call],output:[call],text:''};}};
  const coordinator=new LessonCoordinator({store,provider,teacher,model:()=> 'same',emit:()=>{},observation:async(saved:any)=>{observedTick=saved.simulation.tick;return observation;}} as any);
  await coordinator.send({sessionId:lesson.id,text:'Why did my experiment change?'});
  expect(observedTick).toBe(42);expect(context.experimentObservation).toEqual(observation);
 }finally{store.close();}
});
it('withholds generation when the committed experiment cannot be observed',async()=>{
 const store=new SessionRepository(':memory:');try{
  const lesson=store.create('motion');let generated=0;const errors:string[]=[];
  const coordinator=new LessonCoordinator({store,provider:{complete:async()=>{generated++;return {calls:[],output:[],text:''};}},teacher,model:()=> 'same',emit:(e:any)=>{if(e.type==='error')errors.push(e.message);},observation:async()=>{throw new Error('Save or reset the experiment before asking.');}} as any);
  await coordinator.send({sessionId:lesson.id,text:'Why this state?'});
  expect(generated).toBe(0);expect(errors).toContain('Save or reset the experiment before asking.');
 }finally{store.close();}
});
