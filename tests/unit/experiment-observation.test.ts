import { describe, expect, it } from 'vitest';
import type { LessonSession, SimulationCheckpoint, SimulationResult, SourceRef } from '@living-canvas/protocol';
import { buildLessonContext, MAX_CONTEXT_BYTES, assertSuppliedSourceRefs } from '../../packages/teacher/src/index';

const artifact = { id: 'model', title: 'Gravity', source: 'globalThis.simulation={}', controls: [{ id: 'mass', label: 'Mass', type: 'number' as const, value: 1, min: 1, max: 10, unit: 'kg' }], assumptions: ['Illustrative model'], validation: 'illustrative' as const };
const checkpoint: SimulationCheckpoint = { artifact, state: { secret: 'guest state never enters context' }, tick: 120, values: { mass: 7 }, initialValues: { mass: 1 }, inputs: [{ tick: 120, values: { mass: 7 } }] };
const lesson = (): LessonSession => ({ id: 'lesson', title: 'Gravity', topic: 'Gravity', createdAt: '', updatedAt: '', messages: [], beats: [], scene: [], controls: { mass: 1 }, simulation: structuredClone(checkpoint) });
const capture = async (...args: Parameters<typeof import('../../apps/desktop/src/main/ai/experiment-observation')['captureExperimentObservation']>) => (await import('../../apps/desktop/src/main/ai/experiment-observation')).captureExperimentObservation(...args);
const approvedFrame: SimulationResult = { state: { ignored: true }, entities: [], measurements: { force: 68.6, text: 'not a numeric measurement', bad: Number.NaN } };

it('captures final committed tick and controls, independent of stale renderer values, without exposing guest state', async () => {
  const session = lesson(); const seen: SimulationCheckpoint[] = [];
  const observation = await capture(session, new AbortController().signal, async saved => { seen.push(saved); return approvedFrame; });
  expect(seen).toEqual([checkpoint]); expect(seen[0]).not.toBe(session.simulation);
  expect(observation).toMatchObject({ artifactId: 'model', tick: 120, controls: { mass: 7 }, measurements: { force: 68.6 }, validation: 'illustrative' });
  expect(observation?.artifactDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(observation)).not.toContain('secret'); expect(JSON.stringify(observation)).not.toContain('source');
});
it('reports unavailable numeric measurements honestly instead of inventing zero', async () => {
  const observation = await capture(lesson(), new AbortController().signal, async () => ({ state: null, entities: [] }));
  expect(observation?.measurements).toEqual({}); expect(observation?.validation).toBe('illustrative');
});
it('returns no observation for a lesson without a committed experiment', async () => {
  const session = lesson(); delete session.simulation;
  expect(await capture(session, new AbortController().signal, async () => { throw new Error('No hidden experiment may be created'); })).toBeUndefined();
});
it('rejects cancellation and failed approved replay without using a stale measurement', async () => {
  const controller = new AbortController(); controller.abort();
  await expect(capture(lesson(), controller.signal, async () => approvedFrame)).rejects.toThrow(/cancel|abort/i);
  await expect(capture(lesson(), new AbortController().signal, async () => ({ state: null, entities: [], error: 'Approval unavailable' }))).rejects.toThrow(/Approval unavailable/);
});
it('rejects a checkpoint that changes while its approved observation is pending', async () => {
  const session = lesson();
  await expect(capture(session, new AbortController().signal, async () => { session.simulation!.tick = 121; return approvedFrame; })).rejects.toThrow(/changed|stale/i);
});
it('bounds numeric measurements and preserves quantitative validation without claiming illustrative output is checked', async () => {
  const session = lesson(); session.simulation!.artifact.validation = 'quantitative_checked';
  const observation = await capture(session, new AbortController().signal, async () => ({ state: null, entities: [], measurements: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`m${i}`, i])) }));
  expect(Object.keys(observation!.measurements)).toHaveLength(32); expect(observation!.measurements.m31).toBe(31); expect(observation!.validation).toBe('quantitative_checked');
});

const supplied = (length: number) => Array.from({ length: Math.ceil(length / 14000) }, (_, i) => { const count = Math.min(14000, length - i * 14000); return { ref: { documentId: 'doc', extractionVersion: 1, sectionId: `section${i}`, start: 0, end: count }, text: 'a'.repeat(count), warnings: [] }; });
describe('required experiment context', () => {
  it('reserves the exact observation and supplied grounding before optional history and visible geometry', async () => {
    const session = lesson(); session.messages = Array.from({ length: 14 }, (_, i) => ({ id: `message${i}`, role: 'student', text: '文'.repeat(1000), createdAt: '' }));
    session.scene = Array.from({ length: 180 }, (_, i) => ({ id: `label${i}`, kind: 'text', x: i, y: 0, text: '文'.repeat(500) }));
    const observation = await capture(session, new AbortController().signal, async () => approvedFrame);
    const evidence = supplied(42000);
    const text = buildLessonContext(session, 'Explain the current force in detail', [], evidence, observation);
    const context = JSON.parse(text);
    expect(context.experimentObservation).toEqual(observation); expect(context.sourceEvidence).toEqual(evidence);
    expect(context.controls).toEqual({ mass: 7 }); expect(context.contextTruncated).toBe(true);
    expect(context.experiments[0].controls).toContainEqual(expect.objectContaining({ id: 'mass', unit: 'kg' }));
    expect(context.experiments[0].assumptions).toEqual(['Illustrative model']);
    expect(new TextEncoder().encode(text).byteLength).toBeLessThanOrEqual(MAX_CONTEXT_BYTES);
    expect(context.guidance).toMatch(/missing|unavailable/i); expect(text).not.toContain('guest state never enters context');
    expect(() => assertSuppliedSourceRefs([{ ...evidence[0].ref, end: 42001 }], context.sourceEvidence.map((e: { ref: SourceRef }) => e.ref))).toThrow(/supplied/);
  });
  it('fails actionably when required observation and source grounding exceed the context budget', async () => {
    const session = lesson(), observation = await capture(session, new AbortController().signal, async () => approvedFrame);
    const evidence = [...supplied(40000), ...supplied(30000).map(e => ({ ...e, ref: { ...e.ref, sectionId: 'other' } }))];
    expect(() => buildLessonContext(session, 'Explain', [], evidence, observation)).toThrow(/source|evidence|grounding/i);
    expect(() => buildLessonContext(session, 'Explain', [], evidence, observation)).toThrow(/narrow|fewer|reduce/i);
  });
});

it('validates finite bounded observation data and rejects oversized serialized observations', async () => {
  const { experimentObservationSchema } = await import('../../packages/protocol/src/experiment-observation');
  const base = { artifactId: 'model', artifactDigest: 'a'.repeat(64), tick: 120, controls: { mass: 7 }, measurements: { force: 68.6 }, validation: 'illustrative' };
  expect(experimentObservationSchema.safeParse(base).success).toBe(true);
  expect(experimentObservationSchema.safeParse({ ...base, measurements: { force: Infinity } }).success).toBe(false);
  expect(experimentObservationSchema.safeParse({ ...base, measurements: Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`m${i}`, i])) }).success).toBe(false);
  const controls = Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`${i}${'x'.repeat(155)}`, '文'.repeat(200)]));
  expect(experimentObservationSchema.safeParse({ ...base, controls }).success).toBe(false);
});
