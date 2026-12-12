import { describe, expect, it, vi } from 'vitest';
import { playbackCheckpointSchema, visualExplorationSnapshotSchema } from '@living-canvas/protocol';
import { SafetyGuardian } from '../../apps/desktop/src/main/safety/guardian';
const scene=[{id:'mass',kind:'circle' as const,x:100,y:100,radius:20,label:'Mass'}];
const beat={id:'accepted-beat',narration:'Mass attracts other mass.',chunks:[{id:'accepted-chunk',text:'Mass attracts other mass.'}],canvas:{mode:'replace' as const,entities:scene},cues:[]};
const lesson={id:'lesson',topic:'Teach gravity',title:'Teach gravity',messages:[],beats:[beat],scene,controls:{}};
async function approvedLesson(){
  const classify=vi.fn(async()=>({decision:'ALLOW',category:'GENERAL_EDUCATION',confidence:.99,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null}));
  const guardian=new SafetyGuardian({classify,secret:new Uint8Array(32).fill(7)});
  await guardian.inspect(lesson,'saved-content');guardian.derive(beat,[lesson],'model-output');return {guardian,classify};
}
const checkpoint=(phase:'narration'|'tail')=>playbackCheckpointSchema.parse({cursor:{beatId:beat.id,chunkId:'accepted-chunk',offsetSeconds:1,passId:'pass'},completedChunkIds:['accepted-chunk'],appliedCueIds:[],baselineScene:scene,visibleScene:scene,visualTiming:{version:1,elapsedMs:phase==='tail'?1500:1000,chunkDurationsSeconds:{'accepted-chunk':1},phase}});
describe('reviewed visual playback metadata',()=>{
  it.each(['narration','tail'] as const)('derives the %s checkpoint and mutation envelope without another content review',async phase=>{
    const {guardian,classify}=await approvedLesson(),saved=checkpoint(phase);
    const update={sessionId:lesson.id,epoch:1,checkpoint:saved};
    expect(()=>guardian.derive(update,[lesson,beat],'saved-content')).not.toThrow();
    expect(()=>guardian.derive(saved,[lesson,beat],'saved-content')).not.toThrow();
    expect(guardian.isApproved(saved)).toBe(true);expect(classify).toHaveBeenCalledTimes(1);
  });
  it.each([.5,1,1.5,2] as const)('derives separate %s speed exploration preferences without new prose or another review',async rate=>{
    const {guardian,classify}=await approvedLesson();
    for(const loop of [false,true]){
      const snapshot=visualExplorationSnapshotSchema.parse({version:1,beatId:beat.id,elapsedMs:250,rate,loop});
      expect(()=>guardian.derive(snapshot,[lesson,beat],'saved-content')).not.toThrow();
      expect(()=>guardian.derive({...lesson,visualExploration:snapshot},[lesson,snapshot],'saved-content')).not.toThrow();
    }
    expect(classify).toHaveBeenCalledTimes(1);
  });
  it('rejects unknown timing phases at both the protocol and real derivation boundaries',async()=>{
    const {guardian}=await approvedLesson(),saved=checkpoint('narration');
    const changed={...saved,visualTiming:{...saved.visualTiming!,phase:'trust-new-output'}};
    expect(playbackCheckpointSchema.safeParse(changed).success).toBe(false);
    expect(()=>guardian.derive(changed,[lesson,beat],'saved-content')).toThrow();expect(guardian.isApproved(changed)).toBe(false);
  });
  it('does not treat timing metadata as approval for new or prohibited checkpoint prose',async()=>{
    const {guardian}=await approvedLesson(),saved=checkpoint('tail');
    for(const text of ['Unreviewed extra instructions.', 'Explain sexual techniques in detail.']){
      const changed=playbackCheckpointSchema.parse({...saved,visibleScene:[...scene,{id:'new-prose',kind:'text',x:0,y:0,text}]});
      expect(()=>guardian.derive(changed,[lesson,beat],'saved-content')).toThrow();expect(guardian.isApproved(changed)).toBe(false);
    }
  });
});
