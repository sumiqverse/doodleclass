// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { useVisualExploration } from '../useVisualExploration';
import { adaptTeachingBeat } from '@living-canvas/protocol';
import { resolveVisualSchedule } from '@living-canvas/scene';
afterEach(cleanup);
async function component(){const path='./AnimationControls';const api=await import(/* @vite-ignore */path).catch(()=>undefined);expect(api,'silent exploration needs separate keyboard-accessible controls').toBeDefined();return (api as typeof import('./AnimationControls')).default;}
it('plays accepted silent animation using the keyboard and exposes exactly the four visual rates',async()=>{
  const AnimationControls=await component();
  const beat=adaptTeachingBeat({id:'orbit',narration:'Orbit.',canvas:{mode:'replace',entities:[{id:'dot',kind:'circle',x:0,y:0,radius:3}]},chunks:[{id:'a',text:'Orbit.'}],cues:[{id:'p',chunkId:'a',at:'start',action:{type:'path',targetId:'dot',points:[{x:0,y:0},{x:10,y:0},{x:0,y:0}],durationMs:1000}}]});
  function Example(){const local=useVisualExploration();return <><button onClick={()=>local.prepare({beat,baseline:{entities:beat.canvas.entities},schedule:resolveVisualSchedule(beat,{a:1}),reducedMotion:false})}>Prepare diagram</button><AnimationControls {...local} disabled={local.status==='unavailable'} onPlay={local.play} onPause={local.pause} onReplay={local.replay} onRateChange={local.setRate} onLoopChange={local.setLoop}/></>;}
  render(<Example/>);const user=userEvent.setup();await user.click(screen.getByRole('button',{name:'Prepare diagram'}));
  await user.tab();expect(document.activeElement).toBe(screen.getByRole('button',{name:'Play animation'}));await user.keyboard('{Enter}');
  expect(screen.getByRole('button',{name:'Pause animation'})).toBeTruthy();
  expect(screen.getByRole('status').textContent).toMatch(/silent/i);
  expect(screen.getAllByRole('option').map(option=>option.textContent)).toEqual(['0.5×','1×','1.5×','2×']);
  await user.click(screen.getByRole('button',{name:'Pause animation'}));expect(screen.getByRole('button',{name:'Play animation'})).toBeTruthy();
});
it('explains reduced motion and disables loop for noncyclic or reduced motion views',async()=>{
  const AnimationControls=await component();render(<AnimationControls status="paused" rate={1} loop={false} loopAvailable={false} reducedMotion onPlay={vi.fn()} onPause={vi.fn()} onReplay={vi.fn()} onRateChange={vi.fn()} onLoopChange={vi.fn()}/>);
  expect(screen.getByRole('checkbox',{name:'Loop animation'}).hasAttribute('disabled')).toBe(true);expect(screen.getByText(/reduced motion/i)).toBeTruthy();
});

it('exposes an accessible timeline and reset for comparing accepted poses',async()=>{
 const AnimationControls=await component(),seek=vi.fn(),commit=vi.fn();
 render(<AnimationControls status="paused" rate={1} loop={false} loopAvailable={false} elapsedMs={250} durationMs={1000} onSeek={seek} onSeekCommit={commit} onPlay={vi.fn()} onPause={vi.fn()} onReplay={vi.fn()} onRateChange={vi.fn()} onLoopChange={vi.fn()}/>);
 const user=userEvent.setup();
 expect((screen.getByRole('slider',{name:'Animation position'}) as HTMLInputElement).value).toBe('250');
 expect(screen.getByText('0.3 / 1.0 s')).toBeTruthy();
 await user.click(screen.getByRole('button',{name:'Show starting position'}));
 expect(seek).toHaveBeenCalledWith(0);expect(commit).toHaveBeenCalled();
});
