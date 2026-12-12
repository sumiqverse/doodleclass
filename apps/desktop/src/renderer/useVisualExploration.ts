import { useCallback, useEffect, useRef, useState } from 'react';
import type { AdaptedTeachingBeat, SimulationCheckpoint, VisualExplorationSnapshot } from '@living-canvas/protocol';
import { evaluateVisualFrameAtTime, type ResolvedVisualSchedule, type VisualBaseline, type VisualFrame } from '@living-canvas/scene';
export type ExplorationRate = .5 | 1 | 1.5 | 2;
export type ExplorationStatus = 'ready' | 'playing' | 'paused' | 'completed' | 'unavailable';
export type VisualExplorationOptions = { beat: AdaptedTeachingBeat; baseline: VisualBaseline; schedule: ResolvedVisualSchedule; initialElapsedMs?: number; reducedMotion: boolean };
export function classifyExploration(beat: AdaptedTeachingBeat, activeSimulation?: SimulationCheckpoint): 'diagram' | 'experiment' | 'none' {
  if (activeSimulation || beat.simulation || beat.cues.some(cue => cue.action.type === 'experiment')) return 'experiment';
  return beat.cues.some(cue => ['path', 'tween', 'camera', 'visibility'].includes(cue.action.type)) ? 'diagram' : 'none';
}
function canLoop(options: VisualExplorationOptions): boolean {
  const paths = options.beat.cues.filter(cue => cue.action.type === 'path');
  return !options.reducedMotion && paths.length > 0 && options.beat.cues.every(cue => cue.action.type === 'path' || cue.action.type === 'highlight') && paths.every(cue => {
    if (cue.action.type !== 'path') return false;
    const points = cue.action.points, first = points[0], last = points.at(-1)!;
    return first.x === last.x && first.y === last.y && points.some(point => point.x !== first.x || point.y !== first.y);
  });
}
type State = { status: ExplorationStatus; elapsedMs: number; durationMs: number; rate: ExplorationRate; loop: boolean; loopAvailable: boolean; frame?: VisualFrame; snapshot?: VisualExplorationSnapshot };
/** A silent declarative-only clock. It has no narration, provider, experiment, or progress callback surface. */
export function useVisualExploration() {
  const [state, setState] = useState<State>({ status: 'unavailable', elapsedMs: 0, durationMs: 0, rate: 1, loop: false, loopAvailable: false });
  const current = useRef(state), prepared = useRef<VisualExplorationOptions | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined), anchor = useRef({ wallMs: 0, elapsedMs: 0 });
  const publish = useCallback((patch: Partial<State>) => {
    const next = { ...current.current, ...patch }, options = prepared.current;
    next.snapshot = options ? { version: 1, beatId: options.beat.id, elapsedMs: next.elapsedMs, rate: next.rate, loop: next.loop } : undefined;
    current.current = next; setState(next);
  }, []);
  const clear = useCallback(() => { clearInterval(timer.current); timer.current = undefined; }, []);
  const pose = useCallback((elapsedMs: number) => {
    const options = prepared.current;
    if (!options) return undefined;
    const frame = evaluateVisualFrameAtTime(options.beat, elapsedMs, { ...options.baseline, reducedMotion: options.reducedMotion }, options.schedule);
    // Even a future caller consuming the whole frame cannot advance an experiment.
    return { ...frame, simulationTargetTick: 0, experimentValues: {}, experimentCues: [] };
  }, []);
  const tick = useCallback(() => {
    const options = prepared.current, value = current.current;
    if (!options || value.status !== 'playing') return;
    const duration = options.schedule.durationMs;
    const elapsed = anchor.current.elapsedMs + Math.max(0, Date.now() - anchor.current.wallMs) * value.rate;
    const elapsedMs = value.loop && duration > 0 ? elapsed % duration : Math.min(duration, elapsed);
    const completed = !value.loop && elapsed >= duration;
    if (completed) clear();
    publish({ elapsedMs, frame: pose(elapsedMs), ...(completed ? { status: 'completed' } : {}) });
  }, [clear, pose, publish]);
  const pause = useCallback(() => { tick(); clear(); if (prepared.current && current.current.status !== 'completed') publish({ status: 'paused' }); }, [clear, publish, tick]);
  const prepare = useCallback((options: VisualExplorationOptions) => {
    clear(); prepared.current = undefined;
    if (classifyExploration(options.beat) !== 'diagram') { publish({ status: 'unavailable', elapsedMs: 0, durationMs: 0, frame: undefined, loop: false, loopAvailable: false }); return false; }
    prepared.current = structuredClone(options);
    const elapsedMs = Math.min(options.schedule.durationMs, Math.max(0, Number.isFinite(options.initialElapsedMs) ? options.initialElapsedMs! : 0));
    publish({ status: 'paused', elapsedMs, durationMs: options.schedule.durationMs, frame: pose(elapsedMs), loop: false, loopAvailable: canLoop(options) }); return true;
  }, [clear, pose, publish]);
  const play = useCallback(() => {
    const options = prepared.current;
    if (!options || current.current.status === 'playing' || document.hidden) return;
    if (options.reducedMotion) { clear(); publish({ status: 'completed', elapsedMs: options.schedule.durationMs, frame: pose(options.schedule.durationMs), loop: false }); return; }
    if (current.current.elapsedMs >= options.schedule.durationMs) publish({ elapsedMs: 0, frame: pose(0) });
    anchor.current = { wallMs: Date.now(), elapsedMs: current.current.elapsedMs };
    publish({ status: 'playing' }); clear(); timer.current = setInterval(tick, 16);
  }, [clear, pose, publish, tick]);
  const replay = useCallback(() => { clear(); if (!prepared.current) return; publish({ elapsedMs: 0, frame: pose(0), status: 'paused' }); play(); }, [clear, play, pose, publish]);
  const seek = useCallback((positionMs: number) => {
    if (!Number.isFinite(positionMs)) throw new Error('Animation position must be a finite time.');
    if (!prepared.current) return;
    clear();
    const elapsedMs = Math.min(prepared.current.schedule.durationMs, Math.max(0, positionMs));
    publish({ status: 'paused', elapsedMs, frame: pose(elapsedMs) });
  }, [clear, pose, publish]);
  const setRate = useCallback((rate: ExplorationRate) => {
    if (![.5, 1, 1.5, 2].includes(rate)) throw new Error('Animation speed must be 0.5, 1, 1.5, or 2.');
    tick(); anchor.current = { wallMs: Date.now(), elapsedMs: current.current.elapsedMs }; publish({ rate });
  }, [publish, tick]);
  const setLoop = useCallback((loop: boolean) => { tick(); anchor.current = { wallMs: Date.now(), elapsedMs: current.current.elapsedMs }; publish({ loop: loop && current.current.loopAvailable }); }, [publish, tick]);
  const getSnapshot = useCallback(() => current.current.snapshot ? structuredClone(current.current.snapshot) : undefined, []);
  useEffect(() => {
    const hidden = () => { if (document.hidden) pause(); };
    document.addEventListener('visibilitychange', hidden);
    return () => { clear(); document.removeEventListener('visibilitychange', hidden); };
  }, [clear, pause]);
  return { ...state, prepare, play, pause, replay, seek, setRate, setLoop, stop: pause, getSnapshot };
}
