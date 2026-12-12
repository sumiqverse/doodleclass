import { describe, expect, it } from 'vitest';
import { adaptTeachingBeat, type TeachingBeat } from '../../packages/protocol/src/index';
import * as scheduling from '../../packages/scene/src/timeline';
import * as timeline from '../../packages/scene/src/timeline';
const beat: TeachingBeat = { id:'tail', narration:'One. Two.', chunks:[{id:'a',text:'One. '},{id:'b',text:'Two.'}], canvas:{mode:'replace',entities:[{id:'dot',kind:'circle',x:0,y:0,radius:5}]}, cues:[{id:'last',chunkId:'b',at:'end',action:{type:'path',targetId:'dot',points:[{x:0,y:0},{x:100,y:0}],durationMs:1000}}] };
describe('resolved accepted visual schedule',()=>{
  it('allows positive duration motion at the final audio boundary to finish in its own tail',()=>{
    expect(scheduling).toHaveProperty('resolveVisualSchedule');
    const schedule=scheduling.resolveVisualSchedule(adaptTeachingBeat(beat),{a:1,b:2});
    expect(schedule).toMatchObject({durationMs:4000,chunkStartsMs:{a:0,b:1000},chunkDurationsMs:{a:1000,b:2000},cues:[{cueId:'last',startMs:3000,endMs:4000}],estimated:false});
    expect(timeline.evaluateVisualFrameAtTime(beat,3500,{entities:beat.canvas.entities},schedule).entities[0].x).toBe(50);
    expect(timeline.evaluateVisualFrameAtTime(beat,3500,{entities:beat.canvas.entities},schedule).completedCueIds).toEqual([]);
    expect(timeline.evaluateVisualFrameAtTime(beat,4000,{entities:beat.canvas.entities},schedule).completedCueIds).toEqual(['last']);
  });
  it('retains the full sixty second cue without accelerating it to fit short audio',()=>{
    const long={...beat,cues:[{...beat.cues![0],action:{...beat.cues![0].action,durationMs:60000}}]} as TeachingBeat;
    expect(scheduling).toHaveProperty('resolveVisualSchedule');
    const schedule=scheduling.resolveVisualSchedule(adaptTeachingBeat(long),{a:.1,b:.1});
    expect(schedule.durationMs).toBe(60200);
    expect(timeline.evaluateVisualFrameAtTime(long,30200,{entities:long.canvas.entities},schedule).entities[0].x).toBe(50);
  });
  it('re-resolves anchors against observed durations including a genuinely zero duration chunk',()=>{
    expect(scheduling).toHaveProperty('resolveVisualSchedule');
    expect(scheduling.resolveVisualSchedule(adaptTeachingBeat(beat),{}).estimated).toBe(true);
    expect(scheduling).toHaveProperty('resolveVisualSchedule');
    const schedule=scheduling.resolveVisualSchedule(adaptTeachingBeat(beat),{a:0,b:1});
    expect(schedule.chunkStartsMs.b).toBe(0); expect(schedule.durationMs).toBe(2000); expect(schedule.estimated).toBe(false);
    expect(timeline.evaluateVisualFrameAtTime(beat,1500,{entities:beat.canvas.entities},schedule).entities[0].x).toBe(50);
  });
  it('preserves immutable notes and endpoint fitting when seeking backwards',()=>{
    const baseline={entities:[...beat.canvas.entities,{id:'note',kind:'text' as const,x:7,y:9,text:'My note',semanticRole:'learner-note' as const}]};
    expect(scheduling).toHaveProperty('resolveVisualSchedule');
    const before=JSON.stringify(baseline),schedule=scheduling.resolveVisualSchedule(adaptTeachingBeat(beat),{a:1,b:2});
    const midway=timeline.evaluateVisualFrameAtTime(beat,3500,baseline,schedule);
    timeline.evaluateVisualFrameAtTime(beat,4000,baseline,schedule);
    expect(timeline.evaluateVisualFrameAtTime(beat,3500,baseline,schedule)).toEqual(midway);
    expect(midway.fitEntities).toContainEqual(expect.objectContaining({id:'dot',x:100})); expect(JSON.stringify(baseline)).toBe(before);
  });
});

