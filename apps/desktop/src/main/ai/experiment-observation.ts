import { createHash } from 'node:crypto';
import { controlSchema, simulationCheckpointSchema, type LessonSession, type SimulationCheckpoint, type SimulationResult } from '@living-canvas/protocol';
import { experimentObservationSchema, type ExperimentObservation } from '../../../../../packages/protocol/src/experiment-observation';
import { safetyCanonical } from '../safety/guardian';

export type ObserveCommittedExperiment = (checkpoint: SimulationCheckpoint, signal: AbortSignal) => Promise<SimulationResult>;
const canceled = (signal: AbortSignal) => { if (signal.aborted) throw new Error('The experiment observation was canceled.'); };

/** Observe an approved replay of the exact committed checkpoint; never step or trust renderer measurements. */
export async function captureExperimentObservation(session: LessonSession, signal: AbortSignal, observe: ObserveCommittedExperiment): Promise<ExperimentObservation | undefined> {
  canceled(signal);
  if (!session.simulation) return;
  const saved = simulationCheckpointSchema.parse(structuredClone(session.simulation));
  const sessionId = session.id, identity = safetyCanonical(saved);
  const controls: ExperimentObservation['controls'] = Object.create(null);
  for (const control of saved.artifact.controls) {
    const value = saved.values[control.id] ?? control.value;
    if (!controlSchema.safeParse({ ...control, value }).success) throw new Error('The saved experiment controls are invalid. Save or reset the experiment before asking.');
    controls[control.id] = value;
  }
  if (Object.keys(saved.values).some(id => !saved.artifact.controls.some(control => control.id === id))) throw new Error('The saved experiment controls do not match its artifact. Save or reset the experiment before asking.');
  // The observer is supplied by the approved sandbox owner and must replay without advancing.
  const result = await observe(structuredClone(saved), signal);
  canceled(signal);
  if (session.id !== sessionId || !session.simulation || safetyCanonical(session.simulation) !== identity) throw new Error('The experiment changed while its observation was being prepared. Pause and ask again.');
  if (result.error) throw new Error(`The current experiment could not be observed: ${result.error}`);
  const measurements: Record<string, number> = Object.create(null);
  for (const [name, value] of Object.entries(result.measurements ?? {})) {
    if (Object.keys(measurements).length >= 32) break;
    if (name.length > 0 && name.length <= 160 && typeof value === 'number' && Number.isFinite(value)) measurements[name] = value;
  }
  return experimentObservationSchema.parse({
    artifactId: saved.artifact.id,
    artifactDigest: createHash('sha256').update(safetyCanonical(saved.artifact)).digest('hex'),
    tick: saved.tick, controls, measurements, validation: saved.artifact.validation,
  });
}
