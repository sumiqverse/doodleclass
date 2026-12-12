import { describe, expect, it } from 'vitest';
import { assessMotion, resolveVisualRequirement } from '../../apps/desktop/src/main/ai/visual-requirements';
import type { TeachingBeat, VisualCue } from '@living-canvas/protocol';
const cue = (action: VisualCue['action']): VisualCue => ({ id: 'move', chunkId: 'sentence', at: 'start', action });
const beat = (action: VisualCue['action']): TeachingBeat => ({ id: 'beat', narration: 'Watch the subject move.', chunks: [{ id: 'sentence', text: 'Watch the subject move.' }], canvas: { mode: 'replace', entities: [{ id: 'body', kind: 'circle', x: 0, y: 0, radius: 8 }] }, cues: [cue(action)] });
const assess = (value: TeachingBeat) => assessMotion([value], [], [], 'request').status;
describe('natural animation intent', () => {
 it.each(['Explain orbital motion with an animation', 'Please create an animation of an orbit.', 'Could you explain this using animation?', 'Can you make an animation showing photosynthesis?'])('requires motion for %s', text => expect(resolveVisualRequirement(text)).toBe('animation'));
 it.each(['Do not animate the orbit', 'Please do not create an animation', 'Explain without animation', '"Animate the orbit" is the title', 'What does animation mean?', 'Explain the term animation'])('preserves ordinary or excluded intent for %s', text => expect(resolveVisualRequirement(text)).toBe('standard'));
});
describe('visible motion evidence', () => {
 it('recognizes spatial translation supported by the timeline', () => {
  const value = beat({ type: 'tween', targetId: 'box', property: 'x', from: 0, to: 2, durationMs: 1000 });
  value.spatialScene = { nodes: [{ id: 'box', kind: 'box', position: [0,0,0], material: 'blue' }], camera: { position: [3,3,5], target: [0,0,0] }, fallbackDescription: 'A moving box.' };
  expect(assess(value)).toBe('satisfied');
  value.cues!.unshift({ id: 'hide', chunkId: 'sentence', at: 'start', action: { type: 'visibility', targetId: 'box', visible: false } });
  expect(assess(value)).toBe('missing');
 });
 it('does not alias eight complete circuits into a stationary path', () => {
  const vertices = [{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}];
  const points = Array.from({length:33}, (_, i) => vertices[i%4]);
  expect(assess(beat({type:'path',targetId:'body',points,durationMs:1000}))).toBe('satisfied');
 });
 it('rejects hidden, no-op and symmetric rotations', () => {
  const value = beat({type:'tween',targetId:'body',property:'rotation',from:0,to:360,durationMs:1000});
  expect(assess(value)).toBe('missing');
  value.cues = [cue({type:'path',targetId:'body',points:[{x:0,y:0},{x:0,y:0}],durationMs:1000})];
  expect(assess(value)).toBe('missing');
  value.cues = [{id:'hide',chunkId:'sentence',at:'start',action:{type:'visibility',targetId:'body',visible:false}},cue({type:'path',targetId:'body',points:[{x:0,y:0},{x:10,y:0}],durationMs:1000})];
  expect(assess(value)).toBe('missing');
 });
});

describe('animation request review regressions', () => {
 it.each(['Explain why there is no air resistance with an animation','Explain motion without friction using an animation','Explain why we do not observe gravity directly with an animation'])('keeps affirmative animation intent when the topic is negated: %s', text => expect(resolveVisualRequirement(text)).toBe('animation'));
 it.each(['No animation please','Explain without an animation','Please do not create an animation','Never use animation'])('still excludes animation-directed negation: %s', text => expect(resolveVisualRequirement(text)).toBe('standard'));
 it.each([0,45])('does not treat local Y scaling of a spatial line rotated %s degrees as motion', rotation => {
  const value = beat({type:'tween',targetId:'line',property:'height',from:1,to:2,durationMs:1000});
  value.spatialScene = {nodes:[{id:'line',kind:'line',position:[0,0,0],rotation:[0,0,rotation*Math.PI/180],material:'blue'}],camera:{position:[3,3,5],target:[0,0,0]},fallbackDescription:'A line.'};
  expect(assess(value)).toBe('missing');
  value.cues = [cue({type:'tween',targetId:'line',property:'width',from:1,to:2,durationMs:1000})];
  expect(assess(value)).toBe('satisfied');
  value.cues = [cue({type:'tween',targetId:'line',property:'rotation',from:0,to:90,durationMs:1000})];
  expect(assess(value)).toBe('satisfied');
  value.spatialScene.nodes[0].kind = 'box';
  value.cues = [cue({type:'tween',targetId:'line',property:'height',from:1,to:2,durationMs:1000})];
  expect(assess(value)).toBe('satisfied');
 });
});

describe('mixed natural animation requests', () => {
 it.each([
  'Explain the orbit, and animate the planet around the Sun.',
  'I am studying waves. Please show the wave moving.',
  'Can you explain photosynthesis and include an animation?',
  '"Orbital motion" is my topic; animate an orbit for me.',
  'I would like an animation of the pendulum alongside an explanation.',
 ])('requires motion from an explicit request anywhere in the message: %s', text => expect(resolveVisualRequirement(text)).toBe('animation'));
 it.each([
  'Explain what "animate the orbit" means.',
  'The phrase ‘show an animation’ is in my assignment. Explain that phrase.',
  'Explain the orbit, but do not animate it.',
  'Explain the orbit without animation; show the reference diagram.',
  "Explain the title 'animate the orbit' in plain language.",
  "Please don't animate the orbit. Explain its period.",
 ])('does not interpret quoted instructions or negated animation as a request: %s', text => expect(resolveVisualRequirement(text)).toBe('standard'));
});

describe('animation instructions versus references',()=>{
 it.each([
  'Explain what animate means in CSS',
  'What does the animate method return?',
  'Explain how to create an animation in CSS.',
  'Describe how to animate an element using JavaScript.',
 ])('keeps instructional references as ordinary teaching: %s',text=>expect(resolveVisualRequirement(text)).toBe('standard'));
 it.each([
  'Teach me orbital mechanics and animate the planet.',
  'Explain the concept, please animate its changing shape.',
  'I would like you to animate the pendulum.',
 ])('still recognizes an explicit animation clause: %s',text=>expect(resolveVisualRequirement(text)).toBe('animation'));
});
