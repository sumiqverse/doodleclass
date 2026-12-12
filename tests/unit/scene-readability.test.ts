import { describe, expect, it } from 'vitest';
import type { SceneEntity, VisualCue } from '@living-canvas/protocol';

// Removing the diagnostic must lose real tiny-label and swept-geometry warnings.
const assess = async (entities: SceneEntity[], cues: VisualCue[] = []) => {
  const module = await import('../../packages/scene/src/readability');
  return module.assessSceneReadability(entities, cues);
};
const label: SceneEntity = { id: 'reference', kind: 'text', x: 30, y: 20, text: 'Stable reference', fontSize: 22, width: 200 };
const cue = (action: VisualCue['action']): VisualCue => ({ id: 'motion', chunkId: 'chunk', at: 'start', action });

describe('gross teacher-scene readability diagnostics', () => {
  it('reports tiny accepted labels and tiny tween endpoints without claiming viewport legibility', async () => {
    expect(await assess([{ ...label, fontSize: 5 }])).toEqual([expect.objectContaining({ code: 'label-size', entityId: 'reference' })]);
    expect(await assess([label], [cue({ type: 'tween', targetId: 'reference', property: 'fontSize', from: 22, to: 4, durationMs: 1000 })])).toEqual([expect.objectContaining({ code: 'label-size', entityId: 'reference' })]);
  });
  it('includes intermediate closed-path poses in extreme-spread diagnostics', async () => {
    expect(await assess([{ id: 'body', kind: 'circle', x: 0, y: 0, radius: 10 }], [cue({ type: 'path', targetId: 'body', points: [{ x: 0, y: 0 }, { x: 30000, y: 0 }, { x: 0, y: 0 }], durationMs: 2000 })])).toEqual([expect.objectContaining({ code: 'extreme-spread' })]);
  });
  it('rejects invalid geometric bounds before a fit can produce NaN', async () => {
    expect(await assess([{ ...label, x: Number.NaN }])).toEqual([expect.objectContaining({ code: 'invalid-bounds', entityId: 'reference' })]);
    expect(await assess([{ ...label, points: [0, 1, 2] }])).toEqual([expect.objectContaining({ code: 'invalid-bounds', entityId: 'reference' })]);
  });
  it('ignores learner notes and never rewrites accepted geometry or cue data', async () => {
    const entities: SceneEntity[] = [label, { ...label, id: 'note', semanticRole: 'learner-note', x: 900000, fontSize: 2 }];
    const cues = [cue({ type: 'tween', targetId: 'note', property: 'x', from: 900000, to: -900000, durationMs: 1000 })];
    const before = structuredClone({ entities, cues });
    expect(await assess(entities, cues)).toEqual([]);
    expect({ entities, cues }).toEqual(before);
  });
  it('accepts compact geometry even when its world-space origin is far away', async () => {
    expect(await assess([{ ...label, x: 900000, y: 900000 }, { id: 'body', kind: 'circle', x: 900300, y: 900050, radius: 30 }])).toEqual([]);
  });
  it('bounds repeated diagnostics for dense invalid output', async () => {
    const result = await assess(Array.from({ length: 2000 }, (_, i) => ({ ...label, id: `label-${i}`, fontSize: 2 })));
    expect(result.length).toBeGreaterThan(0);
    expect(result.length).toBeLessThanOrEqual(16);
  });
});
