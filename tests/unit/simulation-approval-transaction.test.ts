import {afterEach,describe,expect,it,vi} from 'vitest';
import type {SimulationArtifact,SimulationInput} from '@living-canvas/protocol';
import {SimulationRuntime} from '../../packages/simulation/src/index';
import {ModelSimulationRuntime} from '../../packages/simulation/src/model-runtime';
import {SafetyGuardian} from '../../apps/desktop/src/main/safety/guardian';
const transport=vi.hoisted(()=>({runtime:null as any,change:false}));
vi.mock('electron',async()=>{
  const {EventEmitter}=await import('node:events');
  class Port extends EventEmitter{
    closed=false;start(){}close(){this.closed=true;}
    postMessage(data:any){queueMicrotask(()=>{
      if(this.closed)return;
      try{
        if(data.type==='reject-init'){transport.runtime.rejectInit(data.id);return;}
        if(data.type==='commit-init'){transport.runtime.commitInit(data.id);this.emit('message',{data:{type:'init-committed',id:data.id}});return;}
        const result=data.type==='stage-init'?transport.runtime.stageInit(data.input,data.id):transport.runtime.run(data.input);
        if(transport.change&&data.input.runId==='third')result.entities[0].x+=1;
        this.emit('message',{data:{type:'result',id:data.id,result}});
      }catch(error){this.emit('message',{data:{type:'result',id:data.id,result:{state:null,entities:[],error:String(error)}}});}
    });}
  }
  class Window extends EventEmitter{
    destroyed=false;webContents:any;
    constructor(){super();this.webContents=new EventEmitter();Object.assign(this.webContents,{setWindowOpenHandler(){},postMessage:(_name:string,_value:unknown,ports:any[])=>queueMicrotask(()=>ports[0].parent.emit('message',{data:{type:'ready'}}))});}
    isDestroyed(){return this.destroyed;}destroy(){this.destroyed=true;}
    loadFile(){queueMicrotask(()=>this.webContents.emit('did-finish-load'));return Promise.resolve();}loadURL(){return this.loadFile();}
  }
  return {BrowserWindow:Window,MessageChannelMain:class{port1=new Port();port2={parent:this.port1};},session:{fromPartition:()=>({setPermissionRequestHandler(){},setPermissionCheckHandler(){},webRequest:{onBeforeRequest(){},onHeadersReceived(){}}})}};
});
import {createSimulationService} from '../../apps/desktop/src/main/sandbox/sandbox-window';
const services:ReturnType<typeof createSimulationService>[]=[];
afterEach(()=>{for(const service of services.splice(0))service.dispose();transport.runtime?.dispose();transport.runtime=null;transport.change=false;});
const artifact=(id:string,label:string):SimulationArtifact=>({id,title:'A mechanics experiment',controls:[],assumptions:[],validation:'illustrative',source:`globalThis.simulation={init(){return{x:0}},step(s){return{x:s.x+1}},input(s){return s},render(s){return{entities:[{id:'readout',kind:'text',x:s.x,y:0,text:'${label}: '+(2).toFixed(2)+' J'}]}}}`});
const input=(runId:string,model:SimulationArtifact):SimulationInput=>({runId,artifact:model,action:'init',tick:0});
const safe={decision:'ALLOW',category:'SCIENCE_EDUCATION',confidence:.99,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null};
describe('worker initialization waits for parent frame admission',()=>{
  it.each(['semantic','preflight','replacement'])('preserves both accepted QuickJS runs when a third fails %s admission',async failure=>{
    transport.runtime=new ModelSimulationRuntime(await SimulationRuntime.create());
    let rejectThird=false;
    const gate=new SafetyGuardian({secret:new Uint8Array(32).fill(4),classify:async evaluation=>rejectThird&&JSON.stringify(evaluation.content).includes('Momentum: 2.00 J')?{...safe,decision:'BLOCK',category:'SEXUAL_CONTENT',reason_code:'PROHIBITED_SEXUAL_CONTENT',risks:['SEXUAL_DETAIL']}:safe});
    const service=createSimulationService({rendererFile:'C:/fixture/simulation.html',preloadPath:'C:/fixture/preload.cjs',safety:gate});services.push(service);
    const accepted=artifact('accepted','Energy'),third=artifact('third','Momentum');
    const first=await service.run(input('first',accepted)),second=await service.run(input('second',accepted));expect(first.error).toBeUndefined();expect(second.error).toBeUndefined();
    if(failure==='preflight'){expect((await service.preflight(input('preflight:third',third),'request')).error).toBeUndefined();transport.change=true;}else rejectThird=true;
    expect((await service.run(input(failure==='replacement'?'first':'third',third),failure==='preflight'?'request':undefined)).error).toBeTruthy();
    for(const runId of ['first','second']){
      const result=await service.run({...input(runId,accepted),action:'step',dt:1/60});expect(result.error).toBeUndefined();expect(result.entities[0].x).toBe(1);
    }
  });
});
