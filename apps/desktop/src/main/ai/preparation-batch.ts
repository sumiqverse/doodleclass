import type { SceneEntity, TeachingBeat } from '@living-canvas/protocol';
import type { ExperimentMotionEvidence } from './visual-requirements';

type Candidate = { beat: TeachingBeat; parent: unknown; baseline: SceneEntity[]; scene: SceneEntity[]; evidence?: ExperimentMotionEvidence };
function explanation(beat: TeachingBeat): string {
  const { narration, chunks, conceptId, sourceRefs, next, question } = beat;
  return JSON.stringify({ narration, chunks, conceptId, sourceRefs, next, question });
}
function fingerprint(beat: TeachingBeat): string { return JSON.stringify({ ...beat, id: undefined }); }
export function mergeTeachingScene(baseline: SceneEntity[], beat: TeachingBeat): SceneEntity[] {
  const merged = new Map(baseline.map(entity => [entity.id, entity]));
  for (const entity of beat.canvas.entities) merged.set(entity.id, { ...merged.get(entity.id), ...entity });
  return beat.canvas.mode === 'replace' ? structuredClone(beat.canvas.entities) : [...merged.values()];
}
export class PreparationBatch {
  readonly candidates: Candidate[] = [];
  constructor(private readonly initialScene: SceneEntity[]) {}
  get beats(): TeachingBeat[] { return this.candidates.map(c => c.beat); }
  get scene(): SceneEntity[] { return this.candidates.at(-1)?.scene ?? this.initialScene; }
  get evidence(): ExperimentMotionEvidence[] { return this.candidates.flatMap(c => c.evidence ? [c.evidence] : []); }
  acceptCandidate(beat: TeachingBeat, parent: unknown, evidence?: ExperimentMotionEvidence): Candidate {
    const same = this.candidates.find(c => fingerprint(c.beat) === fingerprint(beat));
    if (same) return same;
    const matching = this.candidates.findIndex(c => explanation(c.beat) === explanation(beat));
    if (matching >= 0) {
      const previous = this.candidates[matching];
      const value = { beat: { ...beat, id: previous.beat.id }, parent, evidence, baseline: previous.baseline, scene: mergeTeachingScene(previous.baseline, beat) };
      this.candidates[matching] = value;
      for (let i = matching + 1; i < this.candidates.length; i++) {
        this.candidates[i].baseline = this.candidates[i - 1].scene;
        this.candidates[i].scene = mergeTeachingScene(this.candidates[i].baseline, this.candidates[i].beat);
      }
      return value;
    }
    if (this.candidates.length >= 2) throw new Error('The two explanation slots are full. Add the missing animation to the final accepted step, preserving its exact narration, chunk IDs/text, concept, source references, next action and question. Do not replace or shorten either explanation.');
    const baseline = this.scene;
    const value = { beat, parent, evidence, baseline, scene: mergeTeachingScene(baseline, beat) };
    this.candidates.push(value); return value;
  }
  repairFeedback(diagnostics: string[]): string {
    return JSON.stringify({ instruction: 'Repair only rejected calls or missing animation. Keep valid explanations and do not repeat accepted content. At most two total accepted steps. If full, add animation to the final step with its exact explanation fields unchanged.', diagnostics, accepted: this.beats.map(({ id, narration, chunks, conceptId, sourceRefs, next, question, canvas }) => ({ id, narration, chunks, conceptId, sourceRefs, next, question, canvas })) });
  }
}
