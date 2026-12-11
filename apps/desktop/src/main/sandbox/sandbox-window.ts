import { BrowserWindow, MessageChannelMain, session, type MessagePortMain } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LIMITS, assertBoundedJson, parseScene, type VisualCue,type SimulationArtifact,type SimulationInput, type SimulationResult } from '@living-canvas/protocol'
import {assertLearnerSafe,LearnerSafetyError} from '../../../../../packages/teacher/src/learner-safety'
import type {SafetyGate} from '../safety/contracts'
import {IntentSafetyError} from '../../../../../packages/teacher/src/intent-policy'
import {safetyCanonical} from '../safety/guardian'
import {assertNumericFrameContinuation} from '../safety/numeric-frame-continuation'

interface Options { rendererUrl?: string; rendererFile: string; preloadPath: string;safety?:SafetyGate;getRequestKey?:()=>string|undefined }
interface Pending { resolve: (value: SimulationResult) => void; timer: ReturnType<typeof setTimeout>;runId:string;artifact:SimulationArtifact;action:SimulationInput['action'];input:SimulationInput;requestKey?:string;scope:string;generation:number;signal:AbortSignal;prepared?:SimulationResult;reviewing?:boolean;staged:boolean }
export type MotionProbeEvidence={status:'changing'|'static'|'inconclusive';runId:string;sampledTicks:number[]}
interface ProbePending{resolve:(value:MotionProbeEvidence)=>void;timer:ReturnType<typeof setTimeout>;input:SimulationInput;initial:SimulationResult;scope:string;requestKey:string;generation:number;signal:AbortSignal}
const errorResult = (message: string): SimulationResult => ({ state: null, entities: [], error: message })

/** The generated program never enters Electron or a Chromium JS realm. The hidden
 * renderer is a second boundary around a terminable worker and its QuickJS VM. */
export function createSimulationService(options: Options) {
  let host: BrowserWindow | undefined
  let port: MessagePortMain | undefined
  let starting: Promise<void> | undefined
  let rejectStarting: ((reason: Error) => void) | undefined
  let bootTimer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  let disposed = false
  const pending = new Map<string, Pending>()
  const probes=new Map<string,ProbePending>()
  const commits=new Map<string,{resolve:()=>void;reject:(reason:Error)=>void;timer:ReturnType<typeof setTimeout>}>()
  const admitted=new Map<string,{identity:string;artifact:SimulationArtifact;frame:SimulationResult;scope:string;requestKey?:string;blocked?:boolean}>()
  const prepared=new Map<string,SimulationResult>()
  const scope=()=>options.safety?.scopeIdentity?.()??'local'
  const binding=(input:SimulationInput,requestKey?:string)=>createHash('sha256').update(safetyCanonical({artifact:input.artifact,tick:input.tick,values:{...Object.fromEntries(input.artifact.controls.map(control=>[control.id,control.value])),...input.values},replay:input.replay,state:input.state,scope:scope(),requestKey})).digest('hex')
  let safetyWork=new AbortController()
  let serial: Promise<unknown> = Promise.resolve()
  const reset = (reason: string) => {
    generation++
    safetyWork.abort();safetyWork=new AbortController();admitted.clear();prepared.clear()
    if (bootTimer) { clearTimeout(bootTimer); bootTimer = undefined }
    rejectStarting?.(new Error(reason)); rejectStarting = undefined
    for (const request of pending.values()) { clearTimeout(request.timer); request.resolve(errorResult(reason)) }
    pending.clear()
    for(const commit of commits.values()){clearTimeout(commit.timer);commit.reject(new Error(reason))}commits.clear()
    for(const probe of probes.values()){clearTimeout(probe.timer);probe.resolve({status:'inconclusive',runId:probe.input.runId,sampledTicks:[]})}probes.clear()
    port?.close(); port = undefined
    const previous = host; host = undefined; starting = undefined
    if (previous && !previous.isDestroyed()) previous.destroy()
  }
  const commitInitialization=(id:string):Promise<void>=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{commits.delete(id);reject(new Error('The experiment initialization could not commit. Reset it to continue.'));},LIMITS.watchdogMs);
    commits.set(id,{resolve,reject,timer});port!.postMessage({type:'commit-init',id});
  })
  const ensure = (): Promise<void> => {
    if (disposed) return Promise.reject(new Error('The experiment runner has closed'))
    if (starting) return starting
    const bootGeneration = generation
    starting = new Promise<void>((accept, reject) => {
      rejectStarting = reject
      const partition = session.fromPartition('simulation-' + randomUUID(), { cache: false })
      const root = resolve(dirname(options.rendererFile))
      partition.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
      partition.setPermissionCheckHandler(() => false)
      partition.webRequest.onBeforeRequest((details, callback) => {
        let allowed = false
        try {
          const url = new URL(details.url)
          if (url.protocol === 'file:') { const path = resolve(fileURLToPath(url)); allowed = path.startsWith(root + sep) }
          else if (url.protocol === 'blob:' || url.protocol === 'data:') allowed = true
          else if (options.rendererUrl) allowed = url.origin === new URL(options.rendererUrl).origin && url.protocol === 'http:'
        } catch { /* Malformed and remote requests are denied. */ }
        callback({ cancel: !allowed })
      })
      partition.webRequest.onHeadersReceived((details, callback) => callback({ responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': ["default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'none'; style-src 'none'; img-src 'none'; object-src 'none'; base-uri 'none'; frame-src 'none'"],
      } }))
      const window = new BrowserWindow({ show: false, width: 32, height: 32, webPreferences: {
        session: partition, preload: options.preloadPath, sandbox: true, contextIsolation: true,
        nodeIntegration: false, nodeIntegrationInWorker: false, webviewTag: false,
        webSecurity: true, allowRunningInsecureContent: false, backgroundThrottling: false,
      } })
      host = window
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-navigate', event => event.preventDefault())
      window.webContents.on('will-redirect', event => event.preventDefault())
      window.webContents.on('will-attach-webview', event => event.preventDefault())
      const bootTimeout = setTimeout(() => { if (host === window) reset('The experiment runner did not start') }, LIMITS.workerReadyMs + 5000)
      bootTimer = bootTimeout
      window.webContents.once('did-finish-load', () => {
        if (host !== window || generation !== bootGeneration) return
        const channel = new MessageChannelMain(); port = channel.port1
        port.on('message', ({ data }) => {
          if (host !== window || generation !== bootGeneration) return
          if (data?.type === 'ready') { clearTimeout(bootTimeout); bootTimer = undefined; rejectStarting = undefined; accept(); return }
          if (data?.type === 'boot-error') { clearTimeout(bootTimeout); reject(new Error('The isolated experiment engine could not start')); reset('The isolated experiment engine could not start'); return }
          if((data?.type==='init-committed'||data?.type==='init-commit-error')&&typeof data.id==='string'){
            const commit=commits.get(data.id);if(!commit)return;commits.delete(data.id);clearTimeout(commit.timer);
            if(data.type==='init-committed')commit.resolve();else commit.reject(new Error('The experiment initialization could not commit. Reset it to continue.'));return;
          }
          if(data?.type==='probe-result'&&typeof data.id==='string'){
            const probe=probes.get(data.id);if(!probe)return;probes.delete(data.id);clearTimeout(probe.timer)
            const evidence:MotionProbeEvidence={status:'inconclusive',runId:probe.input.runId,sampledTicks:[]}
            try{
              if(probe.generation!==generation||probe.signal.aborted||probe.scope!==scope()||options.getRequestKey&&options.getRequestKey()!==probe.requestKey)throw new Error('Stale motion sample')
              assertBoundedJson(JSON.stringify(data.result),LIMITS.sceneBytes)
              const sampled=data.result.frames as Array<{tick:number;frame:SimulationResult}>
              if(data.result.runId!==probe.input.runId||!Array.isArray(sampled)||sampled.length<1||sampled.length>31)throw new Error('Invalid motion sample')
              let prior=probe.initial,changing=false
              for(const [index,item] of sampled.entries()){
                if(item.tick!==index||item.frame.error)throw new Error('Invalid motion sample tick')
                const validated={...item.frame,entities:parseScene(item.frame.entities)}
                assertLearnerSafe(validated,'simulation-frame')
                if(index===0&&safetyCanonical(validated)!==safetyCanonical(probe.initial))throw new Error('Motion sample initialization changed')
                assertNumericFrameContinuation(prior,validated)
                options.safety?.derive(validated,[probe.input.artifact,prior],'simulation-frame')
                const before=new Map(prior.entities.map(entity=>[entity.id,entity]))
                for(const entity of validated.entities){
                  const old=before.get(entity.id)
                  if(!old||old.kind!==entity.kind||['text','equation'].includes(entity.kind)||(old.opacity??1)<=0||(entity.opacity??1)<=0)continue
                  if(['x','y','width','height','radius','rotation','points'].some(key=>JSON.stringify(old[key as keyof typeof old])!==JSON.stringify(entity[key as keyof typeof entity])))changing=true
                }
                prior=validated;evidence.sampledTicks.push(item.tick)
              }
              if(changing&&data.result.complete===true&&sampled.length===31)evidence.status='changing'
            }catch{/* A partial, unsafe or unavailable probe is never evidence of motion. */}
            probe.resolve(evidence);return
          }
          if (data?.type !== 'result' || typeof data.id !== 'string') return
          const request = pending.get(data.id)
          if (!request||request.reviewing) return
          request.reviewing=true;clearTimeout(request.timer)
          void (async()=>{
            const finish=(result:SimulationResult)=>{if(pending.get(data.id)===request){if(result.error&&request.staged)port?.postMessage({type:'reject-init',id:data.id});pending.delete(data.id);request.resolve(result)}}
            const current=()=>request.generation===generation&&!request.signal.aborted&&request.scope===scope()&&(!options.getRequestKey||options.getRequestKey()===request.requestKey)
            try {
              assertBoundedJson(JSON.stringify(data.result), LIMITS.sceneBytes)
              assertLearnerSafe(data.result,'simulation-frame')
              if(data.result.error){finish(errorResult(String(data.result.error).slice(0,500)));return}
              let validated:SimulationResult={...data.result,entities:parseScene(data.result.entities)}
              if(options.safety){
                if(!current())throw new Error('The experiment approval changed. Reset it to continue.')
                const prior=request.action==='init'?undefined:admitted.get(request.runId)?.frame
                if(prior)assertNumericFrameContinuation(prior,validated)
                if(request.prepared){
                  if(safetyCanonical(validated)!==safetyCanonical(request.prepared))throw new Error('The experiment initialization changed after review. Reset it to continue.')
                  options.safety.assertApproved(request.prepared,'simulation-frame')
                  validated=structuredClone(request.prepared)
                }else{
                  try{options.safety.derive(validated,[request.artifact,...(prior?[prior]:[])],'simulation-frame')}
                  catch(error){
                    // An explicit local rejection or later frame can never gain a new review here.
                    if(request.action!=='init'||!(error instanceof IntentSafetyError)||error.decision!=='REVIEW'||error.reasonCode!=='NEEDS_CLARIFICATION')throw error
                    const review={frame:validated,initialization:{artifactDigest:createHash('sha256').update(safetyCanonical(request.artifact)).digest('hex'),inputDigest:binding(request.input,request.requestKey),runId:request.runId,requestId:request.requestKey,policyVersion:request.scope}}
                    await options.safety.inspect(review,'simulation-frame',request.signal)
                    if(!current())throw new Error('The experiment approval changed. Reset it to continue.',{cause:error})
                    options.safety.derive(validated,[review],'simulation-frame')
                  }
                }
                if(!current())throw new Error('The experiment approval changed. Reset it to continue.')
              }
              if(!current()){finish(errorResult('The experiment was stopped'));return}
              if(request.staged)await commitInitialization(data.id)
              if(!current())throw new Error('The experiment approval changed. Reset it to continue.')
              if(options.safety){
                if(request.action==='init'&&!request.runId.startsWith('preflight:')){
                  admitted.delete(request.runId);if(admitted.size>=2)admitted.delete(admitted.keys().next().value!)
                  admitted.set(request.runId,{identity:safetyCanonical(request.artifact),artifact:request.artifact,frame:structuredClone(validated),scope:request.scope,requestKey:request.requestKey})
                }else{const run=admitted.get(request.runId);if(run)run.frame=structuredClone(validated)}
              }
              finish(validated)
            }catch(error){
              const run=admitted.get(request.runId);if(run&&request.action!=='init')run.blocked=true
              const message=error instanceof Error?error.message:'The experiment returned an invalid frame'
              finish(errorResult(message))
              if(request.action!=='init'&&error instanceof LearnerSafetyError&&!(error instanceof IntentSafetyError))reset(message)
            }
          })()
        })
        port.start(); window.webContents.postMessage('sandbox:port', null, [channel.port2])
      })
      window.webContents.once('render-process-gone', () => { if (host === window) reset('The isolated experiment engine stopped; reset the experiment to continue') })
      const loading = options.rendererUrl ? window.loadURL(options.rendererUrl) : window.loadFile(options.rendererFile)
      void loading.catch(() => { if (host === window) reset('The experiment runner could not load') })
    })
    return starting
  }
  async function dispatch(input: SimulationInput, enqueuedGeneration: number, requestKey?:string, signal:AbortSignal=safetyWork.signal): Promise<SimulationResult> {
    try {
      if (enqueuedGeneration !== generation || disposed) return errorResult('The experiment was stopped')
      signal.throwIfAborted();const requestScope=scope()
      if(options.getRequestKey&&options.getRequestKey()!==requestKey)return errorResult('The experiment request changed. Reset it to continue.')
      assertBoundedJson(JSON.stringify(input), LIMITS.simulationRequestBytes, { maxNodes: LIMITS.simulationRequestNodes, maxDepth: LIMITS.envelopeDepth })
      assertLearnerSafe(input,'saved-content')
      if(options.safety){
        if(input.action==='init'){
          if(!options.safety.isApproved(input.artifact))await options.safety.inspect(input.artifact,'model-output',signal)
          options.safety.assertApproved(input.artifact,'saved-content')
        }else{
          const run=admitted.get(input.runId)
          if(!run||run.identity!==safetyCanonical(input.artifact)||run.scope!==requestScope||run.requestKey!==requestKey||run.blocked)throw new Error('The experiment definition changed. Reset it to continue.')
          options.safety.assertApproved(input.artifact,'saved-content')
        }
      }
      if(signal.aborted||requestScope!==scope()||enqueuedGeneration!==generation||disposed)return errorResult('The experiment was stopped')
      await ensure()
      if (signal.aborted||requestScope!==scope()||enqueuedGeneration !== generation || disposed) return errorResult('The experiment was stopped')
      return await new Promise<SimulationResult>(accept => {
        const id = randomUUID()
        const timer = setTimeout(() => reset('The experiment exceeded its time limit; reset it to continue'), input.replay ? 2500 : LIMITS.watchdogMs + 1000)
        pending.set(id, { resolve: accept, timer,runId:input.runId,artifact:input.artifact,action:input.action,input,requestKey,scope:requestScope,generation:enqueuedGeneration,signal,staged:input.action==='init'&&!input.runId.startsWith('preflight:'),prepared:input.action==='init'?prepared.get(binding(input,requestKey)):undefined })
        port!.postMessage({ type: input.action==='init'&&!input.runId.startsWith('preflight:')?'stage-init':'run', id, input })
      })
    } catch (error) { return errorResult(error instanceof Error ? error.message : 'The experiment could not run') }
  }
  return {
    async probe(input:SimulationInput,requestKey:string,cues:VisualCue[],signal?:AbortSignal,firstChunkId?:string):Promise<MotionProbeEvidence>{
      const copy=structuredClone({...input,runId:`preflight:probe:${randomUUID()}`}),enqueuedGeneration=generation,requestScope=scope();
      const combined=signal?AbortSignal.any([safetyWork.signal,signal]):safetyWork.signal;
      const inconclusive=():MotionProbeEvidence=>({status:'inconclusive',runId:copy.runId,sampledTicks:[]});
      const operation=serial.then(async()=>{
        try{
          if(input.action!=='init'||input.tick!==0||input.replay||combined.aborted||enqueuedGeneration!==generation||disposed||options.getRequestKey&&options.getRequestKey()!==requestKey)return inconclusive();
          assertBoundedJson(JSON.stringify({input:copy,cues}),LIMITS.simulationRequestBytes,{maxNodes:LIMITS.simulationRequestNodes,maxDepth:LIMITS.envelopeDepth});
          const initial=prepared.get(binding(copy,requestKey));if(!initial)return inconclusive();
          options.safety?.assertApproved(input.artifact,'saved-content');options.safety?.assertApproved(initial,'simulation-frame');
          await ensure();if(combined.aborted||enqueuedGeneration!==generation||requestScope!==scope())return inconclusive();
          return await new Promise<MotionProbeEvidence>(accept=>{
            const id=randomUUID(),timer=setTimeout(()=>{probes.delete(id);accept(inconclusive());},LIMITS.workerReadyMs+LIMITS.watchdogMs+1000);
            probes.set(id,{resolve:accept,timer,input:copy,initial:structuredClone(initial),scope:requestScope,requestKey,generation:enqueuedGeneration,signal:combined});
            port!.postMessage({type:'probe',id,input:copy,cues:structuredClone(cues),firstChunkId});
          });
        }catch{return inconclusive();}
      });
      serial=operation.catch(()=>undefined);return operation;
    },
    async preflight(input:SimulationInput,requestKey:string,signal?:AbortSignal):Promise<SimulationResult>{
      if(input.action!=='init'||!input.runId.startsWith('preflight:')||!requestKey)return errorResult('Invalid experiment preparation request')
      const enqueuedGeneration=generation,requestScope=scope(),copy=structuredClone(input),key=binding(copy,requestKey)
      const combined=signal?AbortSignal.any([safetyWork.signal,signal]):safetyWork.signal
      const result=serial.then(()=>dispatch(copy,enqueuedGeneration,requestKey,combined));serial=result.catch(()=>undefined)
      const frame=await result
      if(!frame.error&&enqueuedGeneration===generation&&requestScope===scope()&&!combined.aborted){
        if(prepared.size>=4)prepared.delete(prepared.keys().next().value!)
        prepared.set(key,structuredClone(frame))
      }
      return frame
    },
    run(input: SimulationInput,requestKey=options.getRequestKey?.()): Promise<SimulationResult> {
      const enqueuedGeneration = generation
      const copy=structuredClone(input)
      const result = serial.then(() => dispatch(copy, enqueuedGeneration,requestKey)); serial = result.catch(() => undefined); return result
    },
    cancelAll(): void { reset('The experiment was stopped') },
    dispose(): void { disposed = true; reset('The experiment runner has closed') },
  }
}
