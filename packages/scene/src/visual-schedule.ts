import type { AdaptedTeachingBeat } from '../../protocol/src/index';
export type ResolvedVisualSchedule = {
  durationMs: number;
  chunkStartsMs: Record<string, number>;
  chunkDurationsMs: Record<string, number>;
  cues: Array<{ cueId: string; startMs: number; endMs: number }>;
  estimated: boolean;
};
/** Resolve once from accepted cue anchors. Missing audio durations are estimates, never hearing evidence. */
export function resolveVisualSchedule(beat: AdaptedTeachingBeat, chunkDurationsSeconds: Record<string, number>): ResolvedVisualSchedule {
  const chunkStartsMs: Record<string, number> = {}, chunkDurationsMs: Record<string, number> = {};
  let narrationMs = 0, estimated = false;
  for (const chunk of beat.chunks) {
    const observed = chunkDurationsSeconds[chunk.id];
    const known = observed !== undefined && Number.isFinite(observed) && observed >= 0 && observed <= 86400;
    const duration = known ? observed : Math.max(.4, chunk.text.trim().split(/\s+/).length / 2.6);
    estimated ||= !known;
    chunkStartsMs[chunk.id] = narrationMs; chunkDurationsMs[chunk.id] = duration * 1000;
    narrationMs += duration * 1000;
  }
  const cues = beat.cues.filter(cue => Object.hasOwn(chunkStartsMs, cue.chunkId)).map(cue => {
    const anchor = cue.at === 'start' ? 0 : cue.at === 'end' ? 1 : cue.at;
    const startMs = chunkStartsMs[cue.chunkId] + anchor * chunkDurationsMs[cue.chunkId];
    const duration = 'durationMs' in cue.action ? cue.action.durationMs : 0;
    return { cueId: cue.id, startMs, endMs: startMs + (Number.isFinite(duration) ? Math.max(0, Math.min(60000, duration)) : 0) };
  });
  return { durationMs: Math.max(narrationMs, ...cues.map(cue => cue.endMs)), chunkStartsMs, chunkDurationsMs, cues, estimated };
}
