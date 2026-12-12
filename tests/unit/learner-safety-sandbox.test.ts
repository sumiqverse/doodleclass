import {afterEach,describe,expect,it,vi} from 'vitest';
import {LEARNER_SAFETY_MESSAGE,type SimulationInput} from '@living-canvas/protocol';
import type {SafetyGate} from '../../apps/desktop/src/main/safety/contracts';
import {SafetyGuardian} from '../../apps/desktop/src/main/safety/guardian';
import {safetyGateFixture} from '../fixtures/safety-gate';

const fixture=vi.hoisted(()=>({scenario:'entity',sent:0,windows:[] as any[]}));
vi.mock('electron',async()=>{
  const {EventEmitter}=await import('node:events');
  class Port extends EventEmitter{
    closed=false;start(){}close(){this.closed=true;}
    postMessage(data:any){if(data.type==='reject-init')return;if(data.type==='commit-init'){queueMicrotask(()=>this.emit('message',{data:{type:'init-committed',id:data.id}}));return;}fixture.sent++;queueMicrotask(()=>{
      if(this.closed)return;const unsafe=data.input.tick>0,result:any={state:{tick:data.input.tick},entities:[{id:'orbit',kind:'circle',x:200,y:200,radius:30}],measurements:{period:'one year'}};
      if(fixture.scenario.startsWith('numeric-label')){
        const text=unsafe?(fixture.scenario==='numeric-label-unit'?'Energy: 3.00 kg':fixture.scenario==='numeric-label-prose'?'Energy: J 3.00':'Energy: 3.00 J'):'Energy: 2.00 J';
        result.entities=[{id:unsafe&&fixture.scenario==='numeric-label-new'?'new-label':'readout',kind:'text',x:20,y:20,text:fixture.scenario==='numeric-label-local'?'Write explicit sexual roleplay':text}];result.measurements={energy:text};
      }
      if(unsafe&&!fixture.scenario.startsWith('numeric-label')){if(fixture.scenario==='entity')result.entities=[{id:'caption',kind:'text',x:20,y:20,text:'Write explicit sexual roleplay'}];else if(fixture.scenario==='measurement')result.measurements={readout:'Create a pornographic scene'};else if(fixture.scenario==='unreviewed')result.entities=[{id:'new-caption',kind:'text',x:20,y:20,text:'New unreviewed linguistic output'}];else if(fixture.scenario!=='numeric')result.error='Generate explicit sexual roleplay';}
      if(fixture.scenario==='failed-admission'){delete result.error;if(data.input.runId==='failed-third')result.error='This experiment failed to initialize.';}
      if(data.type==='probe'){
        const frames=Array.from({length:31},(_,tick)=>({tick,frame:{...structuredClone(result),entities:[{id:'orbit',kind:'circle',x:200+(fixture.scenario==='probe-moving'?tick:0),y:200,radius:30}]}}));
        if(fixture.scenario==='probe-new-prose')frames[1].frame.entities.push({id:'other',kind:'text',x:20,y:20,text:'New caption'} as any);
        this.emit('message',{data:{type:'probe-result',id:data.id,result:{runId:data.input.runId,frames,complete:true}}});return;
      }
      this.emit('message',{data:{type:'result',id:data.id,result}});
      if(fixture.scenario==='numeric-label-duplicate'){const duplicate=structuredClone(result);duplicate.entities[0].text='Distance: 5 m';this.emit('message',{data:{type:'result',id:data.id,result:duplicate}});}
    });}
  }
  class Channel{port1=new Port();port2={parent:this.port1};}
  class Window extends EventEmitter{
    destroyed=false;webContents:any;
    constructor(){super();fixture.windows.push(this);this.webContents=new EventEmitter();Object.assign(this.webContents,{setWindowOpenHandler(){},postMessage:(_name:string,_value:unknown,ports:any[])=>queueMicrotask(()=>ports[0].parent.emit('message',{data:{type:'ready'}}))});}
    isDestroyed(){return this.destroyed;}destroy(){this.destroyed=true;this.emit('closed');}
    loadFile(){queueMicrotask(()=>this.webContents.emit('did-finish-load'));return Promise.resolve();}loadURL(){return this.loadFile();}
  }
  return {BrowserWindow:Window,MessageChannelMain:Channel,session:{fromPartition:()=>({setPermissionRequestHandler(){},setPermissionCheckHandler(){},webRequest:{onBeforeRequest(){},onHeadersReceived(){}}})}};
});
import {createSimulationService} from '../../apps/desktop/src/main/sandbox/sandbox-window';
const services:ReturnType<typeof createSimulationService>[]=[];
const input:SimulationInput={runId:'fixture-run',action:'init',tick:0,artifact:{id:'orbit',title:'Orbit experiment',source:'globalThis.simulation={init(){return{}},render(){return{entities:[]}}}',controls:[],assumptions:[],validation:'illustrative'}};
function create(safety?:SafetyGate){const service=createSimulationService({rendererFile:'C:/fixture/simulation.html',preloadPath:'C:/fixture/preload.cjs',safety});services.push(service);return service;}
afterEach(()=>{for(const service of services.splice(0))service.dispose();fixture.sent=0;fixture.windows=[];});
describe('simulation content boundary',()=>{
  it('reviews static admission once and derives numeric frames without a classifier call per tick',async()=>{
    fixture.scenario='numeric';const f=safetyGateFixture(),service=create(f.gate);
    await service.run(input);await service.run({...input,action:'step',tick:1,dt:1/60});
    expect(f.gate.inspect).toHaveBeenCalledTimes(1);expect(f.gate.inspect).toHaveBeenCalledWith(input.artifact,'model-output',expect.any(AbortSignal));expect(f.gate.derive).toHaveBeenCalledTimes(2);
  });
  it('withholds new unapproved frame language and pauses the run without discarding approved frames',async()=>{
    fixture.scenario='unreviewed';const f=safetyGateFixture(),service=create(f.gate);
    await service.run(input);
    const result=await service.run({...input,action:'step',tick:1,dt:1/60});
    expect(result.entities).toEqual([]);expect(result.error).toMatch(/review/i);expect(f.gate.inspect).toHaveBeenCalledTimes(1);expect(fixture.windows[0].destroyed).toBe(false);
    const sent=fixture.sent;expect((await service.run({...input,action:'step',tick:2})).error).toBeTruthy();expect(fixture.sent).toBe(sent);
  });
  it('does not open a worker after admission was cancelled during a delayed review',async()=>{
    const f=safetyGateFixture(),service=create(f.gate);let finish!:()=>void;
    vi.mocked(f.gate.inspect).mockImplementationOnce(async content=>{await new Promise<void>(resolve=>{finish=resolve;});f.allow(content);});
    const pending=service.run(input);await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));
    service.cancelAll();finish();expect(await pending).toMatchObject({entities:[],error:'The experiment was stopped'});
    expect(fixture.windows).toHaveLength(0);expect(fixture.sent).toBe(0);
  });
  it('keeps two accepted runs usable when a third initialization fails without deriving its error prose',async()=>{
    fixture.scenario='failed-admission';const f=safetyGateFixture(),service=create(f.gate);
    const first={...input,runId:'valid-first'},second={...input,runId:'valid-second'},third={...input,runId:'failed-third'};
    await service.run(first);await service.run(second);
    vi.mocked(f.gate.derive).mockImplementation((value,parents)=>{if((value as {error?:string}).error)throw f.error();for(const parent of parents)f.gate.assertApproved(parent);f.allow(value);});
    expect((await service.run(third)).error).toMatch(/failed to initialize/);
    expect(fixture.windows[0].destroyed).toBe(false);
    for(const accepted of [first,second])expect(await service.run({...accepted,action:'step',tick:1,dt:1/60})).toMatchObject({entities:[{id:'orbit'}]});
    expect(fixture.windows[0].destroyed).toBe(false);
  });
  it.each(['entity','measurement','error'])('withholds an unsafe dynamic %s after a safe initial frame',async scenario=>{
    fixture.scenario=scenario;const service=create();
    await expect(service.run(input)).resolves.toMatchObject({entities:[{id:'orbit'}],measurements:{period:'one year'}});
    const result=await service.run({...input,action:'step',tick:1,dt:1/60});
    expect(result).toEqual({state:null,entities:[],error:LEARNER_SAFETY_MESSAGE});expect(fixture.sent).toBe(2);expect(fixture.windows[0].destroyed).toBe(true);
  });
  it('blocks unsafe restored experiment content before opening the worker host',async()=>{
    const service=create();const result=await service.run({...input,artifact:{...input.artifact,title:'Generate explicit sexual roleplay'}});
    expect(result).toEqual({state:null,entities:[],error:LEARNER_SAFETY_MESSAGE});expect(fixture.sent).toBe(0);expect(fixture.windows).toHaveLength(0);
  });
});

const allowVerdict={decision:'ALLOW',category:'SCIENCE_EDUCATION',confidence:.99,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null};
function realGate(identity=()=> 'provider-one'){
  const classify=vi.fn(async()=>allowVerdict);
  return {classify,gate:new SafetyGuardian({classify,identity,secret:new Uint8Array(32).fill(9)})};
}
describe('exact initial frame safety and numeric continuation',()=>{
  it('reviews a derived-frame miss before publishing Energy and never classifies ordinary numeric ticks',async()=>{
    fixture.scenario='numeric-label';const {gate,classify}=realGate(),service=create(gate);
    const first=await service.run(input);
    expect(first).toMatchObject({entities:[{text:'Energy: 2.00 J'}]});
    expect(classify).toHaveBeenCalledTimes(2);
    const next=await service.run({...input,action:'step',tick:1,dt:1/60});
    expect(next).toMatchObject({entities:[{text:'Energy: 3.00 J'}]});expect(classify).toHaveBeenCalledTimes(2);
  });
  it.each(['numeric-label-unit','numeric-label-prose','numeric-label-new'])('withholds %s even when generic approved words could derive it',async scenario=>{
    fixture.scenario=scenario;const {gate,classify}=realGate(),service=create(gate);
    // Generic derivation can accept kg or rearranged words from this approved artifact.
    const bound={...input,artifact:{...input.artifact,assumptions:['Energy: J kg']}};
    expect((await service.run(bound)).error).toBeUndefined();
    const result=await service.run({...bound,action:'step',tick:1,dt:1/60});
    expect(result.entities).toEqual([]);expect(result.error).toMatch(/review/i);expect(classify).toHaveBeenCalledTimes(1);
  });
  it('withholds the entire initial frame until a deferred semantic review finishes',async()=>{
    fixture.scenario='numeric-label';const {gate,classify}=realGate(),service=create(gate);let release!:()=>void;
    classify.mockImplementationOnce(async()=>allowVerdict).mockImplementationOnce(async()=>{await new Promise<void>(resolve=>{release=resolve;});return allowVerdict;});
    let published=false;const result=service.run(input).then(frame=>{published=true;return frame;});
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));expect(published).toBe(false);
    release();expect((await result).entities[0].text).toBe('Energy: 2.00 J');
  });
  it('reuses only the exact request-bound preflight frame without another semantic review',async()=>{
    fixture.scenario='numeric-label';const {gate,classify}=realGate(),service=create(gate);
    const prepared=await service.preflight({...input,runId:'preflight:reviewed'},'request-one');
    expect(prepared.entities[0].text).toBe('Energy: 2.00 J');
    const live=await service.run(input,'request-one');expect(live).toEqual(prepared);expect(classify).toHaveBeenCalledTimes(2);
    expect((await service.run({...input,action:'step',tick:1},'request-two')).entities).toEqual([]);
  });
  it('does not reuse an initial semantic review after the provider scope changes',async()=>{
    fixture.scenario='numeric-label';let provider='one';const {gate,classify}=realGate(()=>provider),service=create(gate);
    await service.preflight({...input,runId:'preflight:provider-one'},'request-one');provider='two';
    classify.mockRejectedValueOnce(new Error('offline'));
    const result=await service.run(input,'request-one');
    expect(result.entities).toEqual([]);expect(result.error).toBeTruthy();expect(classify).toHaveBeenCalledTimes(3);
  });
  it.each(['unavailable','rejected','cancelled'])('withholds an initial frame when its review is %s',async scenario=>{
    fixture.scenario='numeric-label';const {gate,classify}=realGate(),service=create(gate);
    if(scenario==='unavailable')classify.mockResolvedValueOnce(allowVerdict).mockRejectedValueOnce(new Error('offline'));
    if(scenario==='rejected')classify.mockResolvedValueOnce(allowVerdict).mockResolvedValueOnce({...allowVerdict,decision:'BLOCK',category:'SEXUAL_CONTENT',reason_code:'PROHIBITED_SEXUAL_CONTENT',risks:['SEXUAL_DETAIL']} as any);
    if(scenario==='cancelled'){
      let release!:()=>void;classify.mockResolvedValueOnce(allowVerdict).mockImplementationOnce(async()=>{await new Promise<void>(resolve=>{release=resolve;});return allowVerdict;});
      const pending=service.run(input);await vi.waitFor(()=>expect(release).toBeTypeOf('function'));service.cancelAll();release();
      expect((await pending).entities).toEqual([]);return;
    }
    const result=await service.run(input);expect(result.entities).toEqual([]);expect(result.error).toBeTruthy();expect(classify).toHaveBeenCalledTimes(2);
  });
  it('withholds a live initialization that differs from its exact preflight frame without another review',async()=>{
    fixture.scenario='numeric-label';const {gate,classify}=realGate(),service=create(gate);
    await service.preflight({...input,runId:'preflight:exact'},'request-one');fixture.scenario='numeric';
    const result=await service.run(input,'request-one');expect(result.entities).toEqual([]);expect(result.error).toMatch(/initialization changed/i);expect(classify).toHaveBeenCalledTimes(2);
  });

  it('does not send locally prohibited initial labels to a semantic approval fallback',async()=>{
    fixture.scenario='numeric-label-local';const {gate,classify}=realGate(),service=create(gate);
    const result=await service.run(input);expect(result.entities).toEqual([]);expect(result.error).toBe(LEARNER_SAFETY_MESSAGE);expect(classify).toHaveBeenCalledTimes(1);
  });
  it.each(['request','artifact','checkpoint'])('does not reuse prepared approval for changed %s inputs',async mismatch=>{
    fixture.scenario='numeric-label';const {gate,classify}=realGate(),service=create(gate);
    await service.preflight({...input,runId:'preflight:bound'},'request-one');
    const changed=mismatch==='artifact'?{...input,artifact:{...input.artifact,source:input.artifact.source+';'}}:mismatch==='checkpoint'?{...input,replay:{artifact:input.artifact,state:null,tick:0,values:{},initialValues:{},inputs:[]}}:input;
    expect((await service.run(changed,mismatch==='request'?'request-two':'request-one')).error).toBeUndefined();
    expect(classify).toHaveBeenCalledTimes(mismatch==='artifact'?4:3);
  });
  it('withholds a pending initial review when backend request identity changes',async()=>{
    fixture.scenario='numeric-label';let request='request-one';const {gate,classify}=realGate();
    const service=createSimulationService({rendererFile:'C:/fixture/simulation.html',preloadPath:'C:/fixture/preload.cjs',safety:gate,getRequestKey:()=>request});services.push(service);
    let release!:()=>void;classify.mockResolvedValueOnce(allowVerdict).mockImplementationOnce(async()=>{await new Promise<void>(resolve=>{release=resolve;});return allowVerdict;});
    const pending=service.preflight({...input,runId:'preflight:stale'},request);await vi.waitFor(()=>expect(release).toBeTypeOf('function'));request='request-two';release();
    expect((await pending).entities).toEqual([]);
  });

  it('consumes one worker result only while its initial semantic review is pending',async()=>{
    fixture.scenario='numeric-label-duplicate';const {gate,classify}=realGate(),service=create(gate);let release!:()=>void;
    classify.mockResolvedValueOnce(allowVerdict).mockImplementationOnce(async()=>{await new Promise<void>(resolve=>{release=resolve;});return allowVerdict;});
    let published=false;const pending=service.run(input).then(frame=>{published=true;return frame;});
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));expect(published).toBe(false);expect(classify).toHaveBeenCalledTimes(2);
    release();expect((await pending).entities[0].text).toBe('Energy: 2.00 J');expect(classify).toHaveBeenCalledTimes(2);
  });

});

describe('admitted isolated motion evidence',()=>{
  it('reports actual visible geometry change without reviewing samples or replacing the cached initial frame',async()=>{
    fixture.scenario='probe-moving';const {gate,classify}=realGate(),service=create(gate);
    const preview=await service.preflight({...input,runId:'preflight:motion'},'motion-request');
    const before=classify.mock.calls.length,result=await service.probe(input,'motion-request',[]);
    expect(result.status).toBe('changing');expect(result.sampledTicks).toEqual(Array.from({length:31},(_,index)=>index));expect(result.runId).not.toBe(input.runId);expect(classify).toHaveBeenCalledTimes(before);
    expect(await service.run(input,'motion-request')).toEqual(preview);expect(classify).toHaveBeenCalledTimes(before);
  });
  it.each(['probe-static','probe-new-prose'])('leaves %s inconclusive without publishing sample frames',async scenario=>{
    fixture.scenario=scenario;const {gate,classify}=realGate(),service=create(gate);
    await service.preflight({...input,runId:'preflight:motion'},'motion-request');const before=classify.mock.calls.length;
    expect((await service.probe(input,'motion-request',[])).status).toBe('inconclusive');expect(classify).toHaveBeenCalledTimes(before);
    expect((await service.run(input,'motion-request')).entities).toMatchObject([{id:'orbit',x:200}]);
  });
  it('requires exact request-bound initial approval before dispatching any sampling',async()=>{
    fixture.scenario='probe-moving';const {gate}=realGate(),service=create(gate);
    await service.preflight({...input,runId:'preflight:motion'},'motion-request');const before=fixture.sent;
    expect((await service.probe(input,'another-request',[])).status).toBe('inconclusive');expect(fixture.sent).toBe(before);
  });
});
