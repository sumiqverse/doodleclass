// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { adaptTeachingBeat, type SimulationCheckpoint, type TeachingBeat } from '@living-canvas/protocol';
import { resolveVisualSchedule } from '@living-canvas/scene';
const beat=adaptTeachingBeat({id:'orbit',narration:'An orbit.',chunks:[{id:'a',text:'An orbit.'}],canvas:{mode:'replace',entities:[{id:'planet',kind:'circle',x:0,y:0,radius:5}]},cues:[{id:'orbit-path',chunkId:'a',at:'start',action:{type:'path',targetId:'planet',points:[{x:0,y:0},{x:100,y:0},{x:0,y:0}],durationMs:1000}}]} satisfies TeachingBeat);
const options={beat,baseline:{entities:[...beat.canvas.entities,{id:'note',kind:'text' as const,x:2,y:3,text:'My note',semanticRole:'learner-note' as const}]},schedule:resolveVisualSchedule(beat,{a:1}),reducedMotion:false};
async function load(){const file='./useVisualExploration';const api=await import(/* @vite-ignore */file).catch(()=>undefined);expect(api,'accepted diagrams need an independent local visual clock').toBeDefined();return api as typeof import('./useVisualExploration');}
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals();});
it('plays and pauses a visible intermediate orbit pose without changing accepted notes or emitting experiment work',async()=>{
  const {useVisualExploration}=await load();vi.useFakeTimers();const original=JSON.stringify(options);
  const {result}=renderHook(()=>useVisualExploration());
  act(()=>result.current.prepare(options));act(()=>result.current.play());
  await act(async()=>{await vi.advanceTimersByTimeAsync(250);});
  act(()=>result.current.pause());
  expect(result.current.frame?.entities.find(e=>e.id==='planet')?.x).toBe(50);
  expect(result.current.frame?.experimentCues).toEqual([]);expect(result.current.frame?.simulationTargetTick).toBe(0);
  act(()=>result.current.pause());const pose=result.current.frame;
  await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});expect(result.current.frame).toEqual(pose);expect(JSON.stringify(options)).toBe(original);
  expect(result.current.frame?.entities.find(e=>e.id==='note')?.text).toBe('My note');
});
it('uses exactly the visual speed presets and deterministic replay and loops without drift',async()=>{
  const {useVisualExploration}=await load();vi.useFakeTimers();const {result}=renderHook(()=>useVisualExploration());
  act(()=>{result.current.prepare(options);result.current.setRate(2);result.current.setLoop(true);result.current.play();});
  await act(async()=>{await vi.advanceTimersByTimeAsync(2250);});
  act(()=>result.current.pause());
  expect(result.current.elapsedMs).toBe(500);expect(result.current.frame?.entities[0].x).toBe(100);
  act(()=>result.current.pause());act(()=>result.current.replay());await act(async()=>{await vi.advanceTimersByTimeAsync(125);});
  act(()=>result.current.pause());
  expect(result.current.elapsedMs).toBe(250);expect(result.current.frame?.entities[0].x).toBe(50);
  expect(()=>result.current.setRate(3 as 2)).toThrow(/speed/i);
});
it('rejects experiment beats and inherited experiments before any clock can run',async()=>{
  const {useVisualExploration,classifyExploration}=await load();const experiment={...beat,cues:[{id:'control',chunkId:'a',at:'start',action:{type:'experiment',controlId:'mass',value:2}}]} as typeof beat;
  expect(classifyExploration(experiment)).toBe('experiment');expect(classifyExploration(beat,{} as SimulationCheckpoint)).toBe('experiment');
  const {result}=renderHook(()=>useVisualExploration());
  act(()=>result.current.prepare({...options,beat:experiment}));act(()=>result.current.play());
  expect(result.current.status).toBe('unavailable');expect(result.current.frame).toBeUndefined();
});
it('restores a silent position paused, with loop inactive, and uses endpoint poses for reduced motion',async()=>{
  const {useVisualExploration}=await load();vi.useFakeTimers();const {result}=renderHook(()=>useVisualExploration());
  act(()=>result.current.prepare({...options,initialElapsedMs:250,reducedMotion:true}));
  expect(result.current.status).toBe('paused');expect(result.current.frame?.entities[0].x).toBe(0);expect(result.current.loop).toBe(false);
  act(()=>result.current.setLoop(true));expect(result.current.loop).toBe(false);
  act(()=>result.current.play());await act(async()=>{await vi.advanceTimersByTimeAsync(3000);});
  expect(result.current.status).toBe('completed');expect(result.current.elapsedMs).toBe(1000);expect(result.current.frame?.entities[0].x).toBe(0);
});
it('pauses when the view is hidden and stops its timer on unmount',async()=>{
  const {useVisualExploration}=await load();vi.useFakeTimers();const {result,unmount}=renderHook(()=>useVisualExploration());
  act(()=>{result.current.prepare(options);result.current.play();});
  await act(async()=>{await vi.advanceTimersByTimeAsync(250);});
  vi.spyOn(document,'hidden','get').mockReturnValue(true);act(()=>document.dispatchEvent(new Event('visibilitychange')));
  expect(result.current.status).toBe('paused');const time=result.current.elapsedMs;await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});expect(result.current.elapsedMs).toBe(time);
  unmount();expect(vi.getTimerCount()).toBe(0);vi.restoreAllMocks();
});

it('scrubs accepted motion to exact poses and resets without running a clock or altering the lesson',async()=>{
 const {useVisualExploration}=await load();vi.useFakeTimers();const original=JSON.stringify(options);
 const {result}=renderHook(()=>useVisualExploration());act(()=>result.current.prepare(options));
 act(()=>result.current.play());await act(async()=>{await vi.advanceTimersByTimeAsync(100);});
 act(()=>result.current.seek(250));expect(result.current.status).toBe('paused');expect(result.current.elapsedMs).toBe(250);
 expect(result.current.frame?.entities[0].x).toBe(50);expect(vi.getTimerCount()).toBe(0);
 act(()=>result.current.seek(0));expect(result.current.frame?.entities[0].x).toBe(0);
 act(()=>result.current.seek(100000));expect(result.current.elapsedMs).toBe(1000);
 expect(()=>result.current.seek(Number.NaN)).toThrow(/position/i);
 expect(result.current.durationMs).toBe(1000);expect(result.current.frame?.experimentCues).toEqual([]);
 expect(result.current.getSnapshot()?.elapsedMs).toBe(1000);expect(JSON.stringify(options)).toBe(original);
});
