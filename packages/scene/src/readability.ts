import type { SceneEntity, VisualCue } from '../../protocol/src/index';

export type SceneReadabilityDiagnostic = { code: 'label-size' | 'extreme-spread' | 'invalid-bounds'; entityId?: string; message: string };

function localBounds(entity: SceneEntity): [number, number, number, number] | undefined {
  const numeric = [entity.x, entity.y, entity.width ?? 0, entity.height ?? 0, entity.radius ?? 0, entity.rotation ?? 0, entity.fontSize ?? 22, ...(entity.points ?? [])];
  if (!numeric.every(Number.isFinite) || entity.points && entity.points.length % 2 !== 0) return;
  const font = entity.fontSize ?? 22;
  let left = 0, top = 0, right = entity.width ?? 100, bottom = entity.height ?? 60;
  if (entity.kind === 'text' || entity.kind === 'equation') {
    const lines = (entity.text ?? entity.label ?? '').split('\n');
    const naturalWidth = Math.max(1, ...lines.map(line => line.length)) * font * .65;
    right = entity.width ?? naturalWidth;
    bottom = entity.height ?? font * 1.35 * lines.reduce((count, line) => count + Math.max(1, Math.ceil(line.length * font * .65 / Math.max(1, right))), 0);
  } else if (entity.kind === 'circle') { right = bottom = entity.radius ?? (entity.width ?? 100) / 2; left = top = -right; }
  else if (entity.kind === 'ellipse') { right = (entity.width ?? 100) / 2; bottom = (entity.height ?? 60) / 2; left = -right; top = -bottom; }
  else if (entity.points?.length) {
    const xs = entity.points.filter((_, i) => i % 2 === 0), ys = entity.points.filter((_, i) => i % 2 === 1);
    left = Math.min(...xs); right = Math.max(...xs); top = Math.min(...ys); bottom = Math.max(...ys);
  }
  const angle = (entity.rotation ?? 0) * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const points = [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]);
  return [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
}

/** Gross world-space warnings only. Actual font metrics and viewport fitting belong to the renderer. */
export function assessSceneReadability(entities: SceneEntity[], cues: VisualCue[]): SceneReadabilityDiagnostic[] {
  const diagnostics: SceneReadabilityDiagnostic[] = [];
  const report = (code: SceneReadabilityDiagnostic['code'], entityId: string | undefined, message: string) => {
    if (diagnostics.length < 16 && !diagnostics.some(item => item.code === code && item.entityId === entityId)) diagnostics.push({ code, ...(entityId ? { entityId } : {}), message });
  };
  let sceneLeft = Infinity, sceneTop = Infinity, sceneRight = -Infinity, sceneBottom = -Infinity;
  for (const entity of entities.slice(0, 2000)) {
    if (entity.semanticRole === 'learner-note') continue;
    const variants: SceneEntity[] = [entity];
    const xs = [entity.x], ys = [entity.y];
    let rotates = false;
    for (const { action } of cues.slice(0, 128)) {
      if (!('targetId' in action) || action.targetId !== entity.id) continue;
      if (action.type === 'path') { xs.push(...action.points.map(p => p.x)); ys.push(...action.points.map(p => p.y)); }
      if (action.type === 'tween') {
        if (action.property === 'x') xs.push(action.from, action.to);
        else if (action.property === 'y') ys.push(action.from, action.to);
        else if (action.property !== 'opacity' && action.property !== 'strokeWidth') {
          variants.push({ ...entity, [action.property]: action.from }, { ...entity, [action.property]: action.to });
          rotates ||= action.property === 'rotation';
        }
      }
    }
    const bounds = variants.map(localBounds);
    if (bounds.some(value => !value) || ![...xs, ...ys].every(Number.isFinite)) {
      report('invalid-bounds', entity.id, 'Object has invalid geometric bounds; supply finite coordinates and complete point pairs.');
      continue;
    }
    if (entity.kind === 'text' || entity.kind === 'equation') {
      if (variants.some(item => (item.fontSize ?? (item.kind === 'text' ? 22 : 24)) < 12) || (entity.text?.length ?? 0) > 1000) report('label-size', entity.id, 'Generated label is unusually small or dense; use readable type and progressive focus.');
    }
    const valid = bounds as Array<[number, number, number, number]>;
    let left = Math.min(...valid.map(b => b[0])), top = Math.min(...valid.map(b => b[1]));
    let right = Math.max(...valid.map(b => b[2])), bottom = Math.max(...valid.map(b => b[3]));
    if (rotates) { const radius = Math.hypot(Math.max(Math.abs(left), Math.abs(right)), Math.max(Math.abs(top), Math.abs(bottom))); left = top = -radius; right = bottom = radius; }
    sceneLeft = Math.min(sceneLeft, Math.min(...xs) + left); sceneRight = Math.max(sceneRight, Math.max(...xs) + right);
    sceneTop = Math.min(sceneTop, Math.min(...ys) + top); sceneBottom = Math.max(sceneBottom, Math.max(...ys) + bottom);
  }
  if (sceneRight - sceneLeft > 12000 || sceneBottom - sceneTop > 12000) report('extreme-spread', undefined, 'Drawing and motion span an unusually large world-space area; keep stable references and use progressive focus.');
  return diagnostics;
}
