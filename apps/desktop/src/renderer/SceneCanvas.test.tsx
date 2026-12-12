// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneEntity } from '@living-canvas/protocol';
const resizing = vi.hoisted(() => ({ update: () => {} }));

vi.mock('react-konva', () => {
  const Surface = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const Text = ({ text, fill, textDecoration }: { text: string; fill?: string; textDecoration?: string }) => <span data-canvas-text style={{ color: fill, textDecoration }}>{text}</span>;
  const Stage = ({children,x,y,scaleX}: {children?:React.ReactNode;x:number;y:number;scaleX:number}) => <div data-stage data-x={x} data-y={y} data-scale={scaleX}>{children}</div>;
  return { Stage, Layer: Surface, Shape: Surface, Text, Arrow: Surface, Rect: Surface, Group: Surface };
});
import SceneCanvas from './SceneCanvas';
import rough from 'roughjs';
import katex from 'katex';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { constructor(update: () => void) { resizing.update = update; } observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const object = (id: string): SceneEntity => ({ id, kind: 'text', x: 10, y: 10, text: id });

describe('revealed scene acknowledgements', () => {
  it('never acknowledges new board objects using the previous board reveal count', () => {
    const visible: string[][] = [];
    const props = { onChange: vi.fn(), selected: [], onSelect: vi.fn(), onVisible: (entities: SceneEntity[]) => visible.push(entities.map((entity) => entity.id)) };
    const view = render(<SceneCanvas {...props} entities={[object('old')]} />);
    expect(visible.at(-1)).toEqual(['old']);
    const before = visible.length;
    const board = [object('new-a'), object('new-b'), object('new-c')];
    view.rerender(<SceneCanvas {...props} entities={board} />);
    expect(visible[before]).toEqual([]);
    act(() => vi.advanceTimersByTime(140));
    expect(visible.at(-1)).toEqual(['new-a']);
    // A transcript or selection rerender with the same IDs must not reveal future marks.
    view.rerender(<SceneCanvas {...props} entities={[...board]} selected={['new-a']} />);
    expect(visible.at(-1)).toEqual(['new-a']);
    act(() => vi.advanceTimersByTime(280));
    expect(visible.at(-1)).toEqual(['new-a', 'new-b', 'new-c']);
  });
});

it('renders timeline-controlled frames immediately and retains equation opacity/transforms', () => {
  const onVisible = vi.fn();
  const props = { onChange: vi.fn(), selected: [], onSelect: vi.fn(), onVisible, timelineControlled: true, cameraOverride: { x: 5, y: 7, zoom: 2 } };
  const view = render(<SceneCanvas {...props} entities={[object('old')]} />);
  const equation: SceneEntity = { id: 'eq', kind: 'equation', x: 10, y: 20, text: 'x^2', opacity: .25, rotation: 30 };
  view.rerender(<SceneCanvas {...props} entities={[equation]} />);
  expect(onVisible.mock.calls.at(-1)?.[0]).toEqual([equation]);
  const overlay = view.container.querySelector('.equations-layer > div') as HTMLDivElement;
  expect(overlay.style.opacity).toBe('0.25'); expect(overlay.style.left).toBe('25px'); expect(overlay.style.top).toBe('47px'); expect(overlay.style.transformOrigin).toBe('0 0');
});

it('fits the first drawing to its actual bounds so compact-window equations remain legible', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(260);
  const view = render(<SceneCanvas entities={[
    { id: 'body', kind: 'circle', x: 270, y: 300, radius: 42 },
    { id: 'equation', kind: 'equation', x: 300, y: 340, text: 'F=ma', fontSize: 28, width: 180, height: 48 },
  ]} onChange={vi.fn()} selected={[]} onSelect={vi.fn()} timelineControlled />);
  const equation = view.container.querySelector('.equations-layer > div') as HTMLDivElement;
  expect(parseFloat(equation.style.fontSize)).toBeGreaterThanOrEqual(24);
  expect(parseFloat(equation.style.left)).toBeGreaterThan(0);
  expect(parseFloat(equation.style.top)).toBeGreaterThan(0);
});

it('restores readable scale when space returns after a temporary spatial view', () => {
  let height = 300;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height);
  const view = render(<SceneCanvas entities={[
    { id: 'body', kind: 'circle', x: 270, y: 300, radius: 42 },
    { id: 'equation', kind: 'equation', x: 300, y: 420, text: 'F=ma', fontSize: 28, width: 180, height: 48 },
  ]} onChange={vi.fn()} selected={[]} onSelect={vi.fn()} timelineControlled />);
  const equation = view.container.querySelector('.equations-layer > div') as HTMLDivElement;
  const initial = parseFloat(equation.style.fontSize);
  act(() => { height = 200; resizing.update(); });
  expect(parseFloat(equation.style.fontSize)).toBeLessThan(initial);
  act(() => { height = 300; resizing.update(); });
  expect(parseFloat(equation.style.fontSize)).toBeCloseTo(initial);
});

it('refits a new accepted step and keeps its equation above the floating tools', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const props = { onChange: vi.fn(), selected: [], onSelect: vi.fn(), timelineControlled: true };
  const view = render(<SceneCanvas {...props} fitKey="first" entities={[{ id: 'eq', kind: 'equation', x: 0, y: 0, width: 100, height: 48, fontSize: 28, text: 'F=ma' }]} />);
  view.rerender(<SceneCanvas {...props} fitKey="second" entities={[{ id: 'eq-2', kind: 'equation', x: 1000, y: 1000, width: 200, height: 48, fontSize: 28, text: 'F=ma' }]} />);
  const equation = view.container.querySelector('.equations-layer > div') as HTMLDivElement;
  expect(parseFloat(equation.style.left)).toBeGreaterThanOrEqual(24);
  expect(parseFloat(equation.style.left)).toBeLessThan(300);
  expect(parseFloat(equation.style.top) + parseFloat(equation.style.fontSize) * 1.5).toBeLessThan(228);
});

it('uses the previous viewport origin when React batches a wider resize', () => {
  let width = 520, height = 260;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height);
  const view = render(<SceneCanvas entities={[
    { id: 'eq', kind: 'equation', x: 200, y: 300, width: 200, height: 48, fontSize: 28, text: 'F=ma' },
    { id: 'extent', kind: 'rect', x: 600, y: 500, width: 200, height: 48 },
  ]} onChange={vi.fn()} selected={[]} onSelect={vi.fn()} timelineControlled />);
  act(() => { width = 900; height = 460; resizing.update(); });
  const equation = view.container.querySelector('.equations-layer > div') as HTMLDivElement;
  expect(parseFloat(equation.style.left)).toBeGreaterThanOrEqual(24);
  expect(parseFloat(equation.style.top)).toBeGreaterThanOrEqual(24);
});


it('emphasizes an explicitly filled label with an underline without changing accepted text', () => {
  const label: SceneEntity = { id: 'sun-label', kind: 'text', x: 20, y: 20, text: 'The Sun is the stable reference', fill: '#18243B' };
  const before = structuredClone(label);
  const view = render(<SceneCanvas entities={[label]} highlightedIds={['sun-label']} onChange={vi.fn()} selected={[]} onSelect={vi.fn()} timelineControlled />);
  const text = view.container.querySelector('[data-canvas-text]') as HTMLElement;
  expect(text.textContent).toBe('The Sun is the stable reference');
  expect(text.style.textDecoration).toContain('underline');
  expect(text.style.color).not.toBe('rgb(24, 36, 59)');
  expect(label).toEqual(before);
});

it('adds non-colour equation emphasis without changing its measured position', () => {
  const equation: SceneEntity = { id: 'eq', kind: 'equation', x: 20, y: 30, text: 'F=ma', fontSize: 28 };
  const props = { entities: [equation], onChange: vi.fn(), selected: [], onSelect: vi.fn(), timelineControlled: true };
  const view = render(<SceneCanvas {...props} />);
  const overlay = view.container.querySelector('.equations-layer > div') as HTMLElement;
  const left = overlay.style.left;
  view.rerender(<SceneCanvas {...props} highlightedIds={['eq']} />);
  expect(overlay.style.outlineStyle).toBe('solid');
  expect(parseFloat(overlay.style.outlineWidth)).toBeGreaterThanOrEqual(2);
  expect(overlay.style.left).toBe(left);
});

it.each([1280, 1920])('fits wide accepted motion at a %ipx viewport and keeps the camera stable between poses', (width) => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(720);
  const equation: SceneEntity = { id: 'eq', kind: 'equation', x: 7000, y: 40, text: 'x', fontSize: 28, width: 200, height: 48 };
  const fitEntities: SceneEntity[] = [{ id: 'body', kind: 'circle', x: 0, y: 50, radius: 30 }, { id: 'body', kind: 'circle', x: 7000, y: 50, radius: 30 }, equation];
  const props = { fitKey: 'orbit', fitEntities, onChange: vi.fn(), selected: [], onSelect: vi.fn(), timelineControlled: true };
  const view = render(<SceneCanvas {...props} entities={[fitEntities[0], equation]} />);
  const overlay = view.container.querySelector('.equations-layer > div') as HTMLElement;
  const firstLeft = parseFloat(overlay.style.left), fontSize = parseFloat(overlay.style.fontSize);
  expect(firstLeft).toBeGreaterThanOrEqual(24);
  expect(firstLeft + 200 * fontSize / 28).toBeLessThanOrEqual(width - 24);
  view.rerender(<SceneCanvas {...props} entities={[fitEntities[1], equation]} />);
  expect(parseFloat(overlay.style.left)).toBe(firstLeft);
});

it('fits the measured height of a long wrapped label rather than only its explicit newlines', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(520);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
    return { x: 0, y: 0, top: 0, left: 0, right: 220, bottom: this.dataset.sceneMeasure === 'text' ? 500 : 48, width: 220, height: this.dataset.sceneMeasure === 'text' ? 500 : 48, toJSON: () => ({}) };
  });
  const view = render(<SceneCanvas entities={[
    { id: 'long', kind: 'text', x: 0, y: 0, width: 220, fontSize: 22, text: 'A long explanation '.repeat(20) },
    { id: 'eq', kind: 'equation', x: 0, y: 0, text: 'F=ma', fontSize: 28 },
  ]} onChange={vi.fn()} selected={[]} onSelect={vi.fn()} timelineControlled />);
  const overlay = view.container.querySelector('.equations-layer > div') as HTMLElement;
  expect(parseFloat(overlay.style.fontSize)).toBeLessThanOrEqual(12);
});

it('fits a complete rotational sweep in a short viewport and retains that fit between poses', async () => {
 const {evaluateVisualFrame} = await import('../../../../packages/scene/src/timeline');
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(1000);
 vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(300);
 const board:SceneEntity[] = [{id:'bar',kind:'rect',x:0,y:0,width:800,height:10}];
 const beat = {id:'spin',narration:'Spin the bar.',chunks:[{id:'sentence',text:'Spin the bar.'}],canvas:{mode:'replace' as const,entities:board},cues:[{id:'turn',chunkId:'sentence',at:'start' as const,action:{type:'tween' as const,targetId:'bar',property:'rotation' as const,from:0,to:360,durationMs:1000}}]};
 const frame = evaluateVisualFrame(beat,{beatId:'spin',chunkId:'sentence',offsetSeconds:0,passId:'p'},board);
 const props = {fitEntities:frame.fitEntities,fitKey:frame.fitKey,onChange:vi.fn(),selected:[],onSelect:vi.fn(),timelineControlled:true};
 const view = render(<SceneCanvas {...props} entities={frame.entities}/>);
 const stage = view.container.querySelector('[data-stage]') as HTMLElement;
 const y = Number(stage.dataset.y), scale = Number(stage.dataset.scale);
 expect(y-800*scale).toBeGreaterThanOrEqual(24-1e-6);
 expect(y+800*scale).toBeLessThanOrEqual(228+1e-6);
 const before = stage.dataset.scale;
 view.rerender(<SceneCanvas {...props} entities={[{...board[0],rotation:90}]}/>);
 expect(stage.dataset.scale).toBe(before);
});

it('reuses rough geometry while an unchanged shape moves, then regenerates a resized shape', () => {
 const generated = vi.spyOn(rough,'generator');
 const rectangle:SceneEntity = {id:'body',kind:'rect',x:0,y:0,width:100,height:40};
 const props = {onChange:vi.fn(),selected:[],onSelect:vi.fn(),timelineControlled:true};
 const view = render(<SceneCanvas {...props} entities={[rectangle]}/>);
 const first = generated.mock.calls.length;
 for(let i=1;i<=60;i++) view.rerender(<SceneCanvas {...props} entities={[{...rectangle,x:i,y:i,rotation:i}]}/>);
 expect(generated.mock.calls.length-first).toBe(0);
 view.rerender(<SceneCanvas {...props} entities={[{...rectangle,width:200}]}/>);
 expect(generated.mock.calls.length-first).toBe(1);
});
it('reuses rendered equation HTML for moving poses and renders changed learner text immediately', () => {
 const parsed = vi.spyOn(katex,'renderToString');
 const equation:SceneEntity = {id:'eq',kind:'equation',x:0,y:0,text:'F=ma'};
 const props = {onChange:vi.fn(),selected:[],onSelect:vi.fn(),timelineControlled:true};
 const view = render(<SceneCanvas {...props} entities={[equation]}/>);
 const first = parsed.mock.calls.length;
 for(let i=1;i<=60;i++) view.rerender(<SceneCanvas {...props} entities={[{...equation,x:i,y:i,rotation:i,opacity:.5}]}/>);
 expect(parsed.mock.calls.length-first).toBe(0);
 view.rerender(<SceneCanvas {...props} entities={[{...equation,text:'E=mc^2'}]}/>);
 expect(parsed.mock.calls.length-first).toBe(1);
 expect(view.container.querySelector('.equations-layer')?.textContent).toContain('E');
});

it('fits the simultaneous widest and tallest rotating pose', () => {
 vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(1000);
 vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(300);
 const body:SceneEntity = {id:'bar',kind:'rect',x:0,y:0,width:1,height:1};
 const view = render(<SceneCanvas entities={[body]} fitEntities={[body,{...body,width:100},{...body,height:100},{...body,rotation:360}]} onChange={vi.fn()} selected={[]} onSelect={vi.fn()} timelineControlled />);
 const stage = view.container.querySelector('[data-stage]') as HTMLElement;
 const y = Number(stage.dataset.y), scale = Number(stage.dataset.scale);
 expect(y-Math.sqrt(20000)*scale).toBeGreaterThanOrEqual(24-1e-6);
 expect(y+Math.sqrt(20000)*scale).toBeLessThanOrEqual(228+1e-6);
});

describe('manual camera after a narrated cue', () => {
 beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
 });
 it('zooms from the rendered cue, retains the chosen view on audio frames and hands back on a new step', () => {
  const equation: SceneEntity = {id:'camera-equation',kind:'equation',x:10,y:20,text:'F=ma'};
  const props={entities:[equation],onChange:vi.fn(),selected:[],onSelect:vi.fn(),timelineControlled:true};
  const view=render(<SceneCanvas {...props} fitKey="cue-step" cameraOverride={{x:100,y:80,zoom:2}}/>);
  expect(view.container.querySelector('.zoom-value')?.textContent).toBe('200%');
  fireEvent.click(screen.getByRole('button',{name:'Zoom in'}));
  expect(Number(view.container.querySelector('[data-stage]')?.getAttribute('data-scale'))).toBeCloseTo(2.1);
  expect(view.container.querySelector('.equations-layer > div')?.getAttribute('style')).toContain('left: 121px');
  view.rerender(<SceneCanvas {...props} fitKey="cue-step" cameraOverride={{x:100,y:80,zoom:2}}/>);
  expect(Number(view.container.querySelector('[data-stage]')?.getAttribute('data-scale'))).toBeCloseTo(2.1);
  view.rerender(<SceneCanvas {...props} fitKey="next-step" cameraOverride={{x:20,y:30,zoom:1.2}}/>);
  expect(Number(view.container.querySelector('[data-stage]')?.getAttribute('data-scale'))).toBeCloseTo(1.2);
  view.rerender(<SceneCanvas {...props} fitKey="cue-step" cameraOverride={{x:100,y:80,zoom:2}}/>);
  expect(Number(view.container.querySelector('[data-stage]')?.getAttribute('data-scale'))).toBeCloseTo(2);
 });
 it('places a new note at the visible center and makes Fit affect a cued camera', () => {
  const onChange=vi.fn();
  const view=render(<SceneCanvas entities={[object('subject')]} onChange={onChange} selected={[]} onSelect={vi.fn()} fitKey="note-step" cameraOverride={{x:100,y:80,zoom:2}} timelineControlled/>);
  fireEvent.click(screen.getByRole('button',{name:'Add your note'}));
  expect(onChange.mock.calls.at(-1)?.[0].at(-1)).toMatchObject({x:100,y:60,semanticRole:'learner-note'});
  fireEvent.click(screen.getByRole('button',{name:'Fit drawing to canvas'}));
  expect(Number(view.container.querySelector('[data-stage]')?.getAttribute('data-scale'))).toBeCloseTo(1.5);
  expect(view.container.querySelector('.zoom-value')?.textContent).toBe('150%');
 });
});

it('restores the accepted camera for a new presentation pass of the same beat',()=>{
 const props={entities:[object('subject')],onChange:vi.fn(),selected:[],onSelect:vi.fn(),timelineControlled:true,fitKey:'same-beat',cameraOverride:{x:100,y:80,zoom:2}};
 const view=render(<SceneCanvas {...props} viewKey="first-pass"/>);
 fireEvent.click(screen.getByRole('button',{name:'Zoom in'}));
 expect(Number(view.container.querySelector('[data-stage]')?.getAttribute('data-scale'))).toBeCloseTo(2.1);
 view.rerender(<SceneCanvas {...props} viewKey="second-pass"/>);
 expect(Number(view.container.querySelector('[data-stage]')?.getAttribute('data-scale'))).toBeCloseTo(2);
});
