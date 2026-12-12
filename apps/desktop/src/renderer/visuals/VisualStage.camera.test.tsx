// @vitest-environment jsdom
import React from 'react';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {VisualFrame} from '@living-canvas/scene';
vi.mock('react-konva',()=>{
 const Surface=({children}:{children?:React.ReactNode})=><div>{children}</div>;
 const Stage=({children,scaleX}:{children?:React.ReactNode;scaleX:number})=><div data-painted-scale={scaleX}>{children}</div>;
 return {Stage,Layer:Surface,Group:Surface,Shape:Surface,Text:Surface,Arrow:Surface,Rect:Surface};
});
import VisualStage from './VisualStage';
beforeEach(()=>{
 vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
 vi.stubGlobal('matchMedia',()=>({matches:false}));
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('hands the rendered 2D view back to the accepted camera on an explicit resume or replay view',()=>{
 const frame:VisualFrame={fitKey:'accepted-beat',entities:[],camera:{x:100,y:80,zoom:2},spatialStyles:{},appliedCueIds:[],completedCueIds:[],invalidCueIds:[],highlightedIds:[],experimentValues:{},experimentCues:[],simulationTargetTick:0};
 const props={frame,selected:[],onSelect:vi.fn(),onChange:vi.fn(),interactionEnabled:true};
 const view=render(<VisualStage {...props} viewKey="paused-view"/>);
 fireEvent.click(screen.getByRole('button',{name:'Zoom in'}));
 expect(Number(view.container.querySelector('[data-painted-scale]')?.getAttribute('data-painted-scale'))).toBeCloseTo(2.1);
 view.rerender(<VisualStage {...props} viewKey="resumed-view"/>);
 expect(Number(view.container.querySelector('[data-painted-scale]')?.getAttribute('data-painted-scale'))).toBeCloseTo(2);
});
