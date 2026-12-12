import { describe, expect, it } from 'vitest';
import { SessionRepository } from '../../apps/desktop/src/main/storage/session-repository';
import type { TeachingBeat, PlaybackCheckpoint } from '@living-canvas/protocol';
const beat: TeachingBeat = { id:'accepted',narration:'Watch the orbit.',chunks:[{id:'chunk',text:'Watch the orbit.'}],next:'finish',canvas:{mode:'replace',entities:[{id:'earth',kind:'circle',x:0,y:0,radius:8}]},cues:[{id:'move',chunkId:'chunk',at:'end',action:{type:'path',targetId:'earth',points:[{x:0,y:0},{x:100,y:0},{x:0,y:0}],durationMs:1000}}] };
function setup() {const store=new SessionRepository(':memory:');const lesson=store.create('orbit');store.commitBeat(lesson.id,beat,beat.canvas.entities);return {store,lesson};}
describe('independent exploration storage',()=>{
 it('stores visual position separately without inventing narration, scene or receipt',()=>{
  const {store,lesson}=setup();try{
   (store as any).saveVisualExploration(lesson.id,{version:1,beatId:beat.id,elapsedMs:500,rate:2,loop:true});
   const saved=store.load(lesson.id) as any;
   expect(saved.visualExploration).toMatchObject({beatId:beat.id,elapsedMs:500,rate:2});
   expect(saved.messages).toEqual([]);expect(saved.scene).toEqual([]);expect(store.loadPlayback(lesson.id)).toBeUndefined();
  }finally{store.close();}
 });
 it('rejects unknown beats and unsupported speed without changing a valid snapshot',()=>{
  const {store,lesson}=setup();try{
   const save=(value:unknown)=>(store as any).saveVisualExploration(lesson.id,value);
   save({version:1,beatId:beat.id,elapsedMs:0,rate:1,loop:false});
   expect(()=>save({version:1,beatId:'other',elapsedMs:0,rate:1,loop:false})).toThrow(/accepted|unknown/i);
   expect(()=>save({version:1,beatId:beat.id,elapsedMs:0,rate:99,loop:false})).toThrow();
   expect((store.load(lesson.id) as any).visualExploration.rate).toBe(1);
  }finally{store.close();}
 });
 it('rejects visual timing from another chunk and a tail before real narration completion',()=>{
  const {store,lesson}=setup();try{
   const checkpoint:PlaybackCheckpoint={cursor:{beatId:beat.id,chunkId:'chunk',passId:'pass',offsetSeconds:0},baselineScene:beat.canvas.entities,visibleScene:beat.canvas.entities,completedChunkIds:[],appliedCueIds:[],visualTiming:{version:1,elapsedMs:500,chunkDurationsSeconds:{other:1},phase:'narration'}};
   expect(()=>store.savePlayback(lesson.id,checkpoint)).toThrow(/timing|chunk/i);
   checkpoint.visualTiming={version:1,elapsedMs:500,chunkDurationsSeconds:{chunk:1},phase:'tail'};
   expect(()=>store.savePlayback(lesson.id,checkpoint)).toThrow(/tail|heard|narration/i);
  }finally{store.close();}
 });
});
