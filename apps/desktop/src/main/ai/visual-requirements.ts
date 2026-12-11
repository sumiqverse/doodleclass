import { createHash } from 'node:crypto';
import {adaptTeachingBeat,type SceneEntity,type TeachingBeat,type VisualCue} from '@living-canvas/protocol';
import {evaluateVisualFrameAtTime,resolveVisualSchedule} from '@living-canvas/scene';

export type ExperimentMotionEvidence = {
  artifactId: string; artifactDigest: string; initialControlsDigest: string; runId: string;
  requestKey: string; sampledTicks: number[]; status: 'changing' | 'static' | 'inconclusive'; validated: boolean;
};
export type MotionAssessment = { status: 'satisfied' | 'missing' | 'inconclusive'; diagnostics: string[] };
export const artifactDigest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function resolveVisualRequirement(text: string, visualIntent?: 'animate'): 'standard' | 'animation' {
  if (visualIntent === 'animate') return 'animation';
  // Quoted examples/titles are content, while instructions around them still count.
  // Only paired single quotes are removed so contractions such as "don't" survive.
  const request = text.replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|(?<!\w)'[^'\n]*'(?!\w)/g, ' ').trim();
  // Negation must apply to the requested presentation, not to its topic
  // (for example, "no air resistance ... with an animation").
  const excludesAnimation = /\b(?:do not|don't|never)\s+(?:animate\b|(?:create|make|show|use|include|add|play|generate|render)\s+(?:(?:an?|any|the)\s+)?(?:decorative\s+)?animation\b)|\b(?:without|no)\s+(?:(?:an?|any|the)\s+)?(?:decorative\s+)?animat(?:ion|ions|ing)\b/i.test(request);
  if (excludesAnimation) return 'standard';
  // Look for a requested presentation at a command/clause boundary. A word
  // such as animate inside "what animate means" describes the lesson's subject.
  return /(?:^|[.!?;:,\n]\s*|\b(?:and|then|also)\s+)(?:(?:please|can you|could you|would you|will you)\s+)*(?:animate\b|(?:show|create|make|include|add|play|generate|render)\b[^.!?;\n]{0,100}\b(?:in motion|moving|animation)\b|(?:explain|illustrate|demonstrate|teach)\b[^.!?;\n]{0,160}\b(?:with|using|through)\s+(?:an?\s+)?animation\b|(?:i\s+)?(?:want|would like|need)\s+(?:(?:you\s+)?to\s+animate\b|(?:an?\s+)?animation\b))/i.test(request) ? 'animation' : 'standard';
}
function affectsGeometry(target: SceneEntity, property: string): boolean {
  if (property === 'x' || property === 'y') return true;
  if (property === 'rotation') return target.kind !== 'circle' && !(target.kind === 'ellipse' && (target.width ?? 100) === (target.height ?? 60));
  if (target.kind === 'circle') return property === 'radius' || property === 'width' && target.radius === undefined;
  if (target.kind === 'ellipse' || target.kind === 'rect') return property === 'width' || property === 'height';
  if (['line', 'arrow', 'path', 'plot'].includes(target.kind)) return !target.points?.length && (property === 'width' || property === 'height');
  return false;
}
function affectsSpatialGeometry(node: NonNullable<TeachingBeat['spatialScene']>['nodes'][number], property: string): boolean {
  if (property === 'x' || property === 'y' || property === 'width' || property === 'radius') return true;
  // The renderer's line has local vertices [0,0,0] and [1,0,0].
  // Scaling local Y leaves both vertices unchanged, before any Euler rotation.
  if (property === 'height') return node.kind !== 'line';
  return property === 'rotation' && !(node.kind === 'sphere' && (node.scale?.[0] ?? 1) === (node.scale?.[1] ?? 1));
}
function visibleMovement(beat: TeachingBeat, action: Extract<VisualCue['action'], {type: 'path' | 'tween'}>, cueId: string, baseline: SceneEntity[]): boolean {
  const targetId = action.targetId;
  const schedule = resolveVisualSchedule(adaptTeachingBeat(beat), {});
  const timing = schedule.cues.find(cue => cue.cueId === cueId); if (!timing || timing.endMs <= timing.startMs) return false;
  const samples = new Set([0, .125, .5, .875, 1]);
  if (action.type === 'path') {
    const lengths = action.points.slice(1).map((point, i) => Math.hypot(point.x - action.points[i].x, point.y - action.points[i].y));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    let travelled = 0;
    // Sample accepted vertices and segment interiors: fixed fractions can alias complete circuits.
    if (total > 0) for (const length of lengths) { samples.add((travelled + length / 2) / total); travelled += length; samples.add(travelled / total); }
  }
  const poses = [...samples].flatMap(amount => {
    const frame = evaluateVisualFrameAtTime(beat, timing.startMs + (timing.endMs - timing.startMs) * amount, { entities: baseline }, schedule);
    const target = frame.entities.find(entity => entity.id === targetId && entity.opacity !== 0);
    if (frame.invalidCueIds.includes(cueId)) return [];
    if (target) return [JSON.stringify({ ...target, opacity: undefined, stroke: undefined, strokeWidth: undefined, fill: undefined })];
    const node = frame.spatialScene?.nodes.find(item => item.id === targetId);
    const style = frame.spatialStyles[targetId];
    return node && style?.visible && style.opacity > 0 ? [JSON.stringify(node)] : [];
  });
  return new Set(poses).size > 1;
}
export function assessMotion(beats: TeachingBeat[], baseline: SceneEntity[], evidence: ExperimentMotionEvidence[], requestKey: string): MotionAssessment {
  const scene = new Map(baseline.filter(e => e.semanticRole !== 'learner-note').map(e => [e.id, e]));
  let uncertain = false;
  for (const beat of beats) {
    if (beat.canvas.mode === 'replace') scene.clear();
    for (const entity of beat.canvas.entities) scene.set(entity.id, entity);
    for (const cue of beat.cues ?? []) {
      const action = cue.action;
      if (action.type === 'path' || action.type === 'tween') {
        const target = scene.get(action.targetId);
        const node = beat.spatialScene?.nodes.find(item => item.id === action.targetId);
        if (action.durationMs <= 0 || target?.semanticRole === 'learner-note' || target?.opacity === 0) continue;
        const spatialGeometry = node && action.type === 'tween' && affectsSpatialGeometry(node, action.property);
        if (action.type === 'path' && target && action.points.some((p, i) => i > 0 && (p.x !== action.points[i - 1].x || p.y !== action.points[i - 1].y)) && visibleMovement(beat, action, cue.id, [...scene.values()])) return { status: 'satisfied', diagnostics: [] };
        if (action.type === 'tween' && action.from !== action.to && (target && affectsGeometry(target, action.property) || spatialGeometry) && visibleMovement(beat, action, cue.id, [...scene.values()])) return { status: 'satisfied', diagnostics: [] };
      }
    }
    if (beat.simulation) {
      const controls = Object.fromEntries(beat.simulation.controls.map(c => [c.id, c.value]));
      const matching = evidence.find(e => e.validated && e.requestKey === requestKey && e.artifactId === beat.simulation!.id && e.artifactDigest === artifactDigest(beat.simulation) && e.initialControlsDigest === artifactDigest(controls));
      if (matching?.status === 'changing') return { status: 'satisfied', diagnostics: [] };
      if (!matching || matching.status === 'inconclusive') uncertain = true;
    }
  }
  return { status: uncertain ? 'inconclusive' : 'missing', diagnostics: [uncertain ? 'Motion could not be verified in the bounded experiment preview. Use a clear nonzero path or meaningful numeric motion.' : 'The learner requested animation. Include a visible moving subject using a nonzero path or meaningful tween; highlights, camera motion and fades alone do not satisfy this request.'] };
}
