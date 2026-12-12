import { describe, expect, it } from 'vitest';
import { SafetyGuardian } from '../../apps/desktop/src/main/safety/guardian';
import { LessonCoordinator } from '../../apps/desktop/src/main/ai/lesson-coordinator';
import { SessionRepository } from '../../apps/desktop/src/main/storage/session-repository';
import * as teacher from '../../packages/teacher/src/index';
import type { TutorEvent } from '@living-canvas/protocol';

const makeBeat = (moving = false, narration = 'Earth follows an orbit.') => ({
  id: 'generated', narration, chunks: [{ id: 'sentence', text: narration }],
  next: 'finish', canvas: { mode: 'replace', entities: [{ id: 'earth', kind: 'circle', x: 0, y: 0, radius: 8 }] },
  cues: moving ? [{ id: 'orbit', chunkId: 'sentence', at: 'start', action: { type: 'path', targetId: 'earth', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 0 }], durationMs: 1000 } }] : [],
});
function setup(rounds: unknown[][], safety?: import('../../apps/desktop/src/main/safety/contracts').SafetyGate) {
  const store = new SessionRepository(':memory:'), lesson = store.create('Earth orbit');
  const events: TutorEvent[] = [], requests: any[] = [];
  const provider = { complete: async (request: any) => {
    requests.push(structuredClone(request));
    const calls = rounds[Math.min(requests.length - 1, rounds.length - 1)].map((value, i) => ({
      type: 'function_call' as const, call_id: `round-${requests.length}-${i}`, namespace: 'teaching', name: 'present_beat', arguments: JSON.stringify(value),
    }));
    return { calls, output: calls, text: '' };
  }};
  const coordinator = new LessonCoordinator({ store, provider, teacher, safety, model: () => 'same-model', emit: e => events.push(e) });
  const send = () => coordinator.send({ sessionId: lesson.id, text: 'Please animate the orbit.', visualIntent: 'animate' } as any);
  const beats = () => events.flatMap(e => e.type === 'beat' ? [e.beat] : []);
  return { store, lesson, coordinator, events, requests, send, beats };
}
describe('explicit animation preparation', () => {
  it('repairs a static answer instead of silently satisfying an animation request', async () => {
    const f = setup([[makeBeat()], [makeBeat(true)]]);
    try { await f.send(); expect(f.requests).toHaveLength(2); expect(f.beats().some(b => b.cues?.some(c => c.action.type === 'path'))).toBe(true); }
    finally { f.store.close(); }
  });
  it('repairs a rejected moving sibling while preserving the valid explanation', async () => {
    const invalid = { ...makeBeat(true), canvas: { mode: 'replace', entities: [{ id: 'bad', kind: 'unsupported', x: 0, y: 0 }] } };
    const f = setup([[makeBeat(), invalid], [makeBeat(true, 'Watch Earth move around its path.')]]);
    try { await f.send(); expect(f.requests).toHaveLength(2); expect(f.beats()).toHaveLength(2); expect(f.beats()[0].narration).toBe('Earth follows an orbit.'); }
    finally { f.store.close(); }
  });
  it('adds motion to the last full-batch step without dropping either detailed narration', async () => {
    const first = makeBeat(false, 'First we distinguish rotation from revolution.');
    const second = makeBeat(false, 'Then we follow the complete yearly journey.');
    const f = setup([[first, second], [makeBeat(true, second.narration)]]);
    try {
      await f.send(); expect(f.requests).toHaveLength(2);
      expect(f.beats().map(b => b.narration)).toEqual([first.narration, second.narration]);
      expect(f.beats()[1].cues?.some(c => c.action.type === 'path')).toBe(true);
    } finally { f.store.close(); }
  });
  it('bounds missing-motion repair and retains a recoverable valid explanation', async () => {
    const f = setup([[makeBeat()], [makeBeat()], [makeBeat()]]);
    try {
      await f.send(); expect(f.requests).toHaveLength(3); expect(f.beats()).toHaveLength(1);
      expect(f.events.some(e => (e as any).type === 'animation-recovery' && typeof (e as any).token === 'string')).toBe(true);
    } finally { f.store.close(); }
  });
  it('accepts an actual closed path whose final pose equals its starting pose', async () => {
    const f = setup([[makeBeat(true)]]);
    try { await f.send(); expect(f.requests).toHaveLength(1); expect(f.beats()).toHaveLength(1); }
    finally { f.store.close(); }
  });
  it('keeps normal detailed static teaching valid', async () => {
    const f = setup([[makeBeat(false)]]);
    try { await f.coordinator.send({ sessionId: f.lesson.id, text: 'Explain the terminology in detail.' }); expect(f.requests).toHaveLength(1); expect(f.beats()).toHaveLength(1); }
    finally { f.store.close(); }
  });
});

it('keeps exact signed approval when augmenting a previously accepted explanation', async () => {
 const safety=new SafetyGuardian({secret:new Uint8Array(32).fill(8),classify:async()=>({decision:'ALLOW',category:'SCIENCE_EDUCATION',confidence:.99,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null})});
 const f=setup([[makeBeat()],[makeBeat(true)]],safety);
 try {await f.send();expect(f.beats()).toHaveLength(1);expect(f.beats()[0].cues?.some(c=>c.action.type==='path')).toBe(true);expect(()=>safety.assertApproved(f.beats()[0])).not.toThrow();}
 finally{f.store.close();safety.dispose();}
});
it.each(['hidden','ineffective-height'] as const)('repairs %s cues that cannot visibly animate their subject',async(kind)=>{
 const invalid=makeBeat(true) as any;
 invalid.cues=kind==='hidden'?[{id:'hide',chunkId:'sentence',at:'start',action:{type:'visibility',targetId:'earth',visible:false}},...invalid.cues]:[{id:'height',chunkId:'sentence',at:'start',action:{type:'tween',targetId:'earth',property:'height',from:10,to:100,durationMs:1000}}];
 const f=setup([[invalid],[makeBeat(true)]]);
 try{await f.send();expect(f.requests).toHaveLength(2);}finally{f.store.close();}
});
it('applies a successful explicit retry as visual-only without repeating the explanation',async()=>{
 const f=setup([[makeBeat()],[makeBeat()],[makeBeat()],[makeBeat(true)]]);
 try{
  await f.send();const recovery=f.events.find(e=>e.type==='animation-recovery')! as any;const original=f.beats()[0];
  const epoch=(f.events.find(e=>e.type==='beat')! as any).epoch;
  f.coordinator.presentProgress({sessionId:f.lesson.id,epoch,beatId:original.id,scene:original.canvas.entities,narration:original.narration,complete:true});
  await f.coordinator.retryAnimation({sessionId:f.lesson.id,token:recovery.token});
  expect(f.beats()).toHaveLength(1);expect(f.events.some(e=>(e as any).type==='animation-preview')).toBe(true);
  expect(f.store.load(f.lesson.id).messages.filter(m=>m.role==='tutor')).toHaveLength(1);
 }finally{f.store.close();}
});
it('invalidates an animation recovery token when playback ownership changes',async()=>{
 const f=setup([[makeBeat()],[makeBeat()],[makeBeat()]]);
 try{
  await f.send();const recovery=f.events.find(e=>e.type==='animation-recovery')! as any;const e=f.events.find(e=>e.type==='beat')! as any;
  f.coordinator.savePlayback({sessionId:f.lesson.id,epoch:e.epoch,checkpoint:{cursor:{beatId:e.beat.id,chunkId:'sentence',offsetSeconds:0,passId:'pass'},baselineScene:e.beat.canvas.entities,visibleScene:e.beat.canvas.entities,completedChunkIds:[],appliedCueIds:[]}});
  f.coordinator.resumePlayback({sessionId:f.lesson.id,mode:'resume'});
  await expect(f.coordinator.retryAnimation({sessionId:f.lesson.id,token:recovery.token})).rejects.toThrow(/current|stale|changed/i);
  expect(f.requests).toHaveLength(3);
 }finally{f.store.close();}
});
