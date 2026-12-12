import {describe,expect,it} from 'vitest';
import type {SimulationResult} from '@living-canvas/protocol';
import {assertNumericFrameContinuation} from '../../apps/desktop/src/main/safety/numeric-frame-continuation';
const frame=(text:string):SimulationResult=>({state:null,entities:[{id:'energy',kind:'text',x:0,y:0,text}]});
describe('finite numeric continuation slots',()=>{
  it.each([['Energy: 2.00 J','Energy: -3.25e2 J'],['x = .25 m','x = +1.5 m'],['t: 0 s, v: 2 m/s','t: 1 s, v: 3 m/s'],['H_{2}O: 1 mol','H_{2}O: 2 mol']])('permits numeric values with identical wording %s', (before,after)=>{
    expect(()=>assertNumericFrameContinuation(frame(before),frame(after))).not.toThrow();
  });
  it.each([['H2O: 1 mol','H3O: 2 mol'],['CO2: 1 mol','CO3: 2 mol'],['Carbon-14: 1 mol','Carbon-15: 2 mol'],['point2: 1 m','point3: 2 m'],['Area: 2 m^2','Area: 3 m^3'],['Area: 2 m2','Area: 3 m3'],['Energy: 2 J','Energy: 3 kg'],['Energy: 2 J','Energy: NaN J'],['Energy: 2 J','Energy: 1e999 J'],['Energy: 2 J','Energy: 2 J.']])('rejects changed identifiers, units or nonfinite values %s',(before,after)=>{
    expect(()=>assertNumericFrameContinuation(frame(before),frame(after))).toThrow();
  });
  it('compares text by stable entity identity and measurements by unchanged keys',()=>{
    const prior={...frame('Energy: 2 J'),measurements:{energy:'Energy: 2 J',time:1}};
    expect(()=>assertNumericFrameContinuation(prior,{...frame('Energy: 3 J'),measurements:{energy:'Energy: 3 J',time:2}})).not.toThrow();
    expect(()=>assertNumericFrameContinuation(prior,{...frame('Energy: 3 J'),measurements:{work:'Energy: 3 J',time:2}})).toThrow();
    expect(()=>assertNumericFrameContinuation(prior,{...frame('Energy: 3 J'),measurements:{energy:'Energy: 3 J',time:Infinity}})).toThrow();
    expect(()=>assertNumericFrameContinuation(frame('Energy: 2 J'),{state:null,entities:[{...frame('Energy: 3 J').entities[0],id:'other'}]})).toThrow();
  });
  it.each([['H_{2}O = 1 mol','H_{3}O = 2 mol'],['point_{2}: 1 m','point_{3}: 2 m'],['H_{ 2 }O: 1 mol','H_{ 3 }O: 2 mol'],['H_ {2}O: 1 mol','H_ {3}O: 2 mol'],['point_{{2}}: 1 m','point_{{3}}: 2 m'],['v = 2 m^{2}','v = 3 m^{3}']])('keeps rendered equation subscripts and unit exponents fixed %s',(before,after)=>{
    const equation=(text:string):SimulationResult=>({state:null,entities:[{id:'formula',kind:'equation',x:0,y:0,text}]});
    expect(()=>assertNumericFrameContinuation(equation(before),equation(after))).toThrow();
  });

});
