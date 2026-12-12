import { test, expect, _electron as electron } from '@playwright/test'
import { join, resolve } from 'node:path'
import type { TeachingBeat } from '@living-canvas/protocol'
import { SessionRepository } from '../../apps/desktop/src/main/storage/session-repository'
import { installNativeSafety, nativeSafetyCounts } from '../fixtures/native-safety'

const utterances = ['Today I would like to learn about gravitation.', 'Gravity weakens as the distance between objects increases.']
const cancellationText = 'An extended explanation should stop promptly when the learner interrupts. '.repeat(5)

/** Represent an older saved lesson, then review it through real IPC after launch. */
function seedLocalVoiceTrial(profile: string) {
  const store = new SessionRepository(join(profile, 'lessons.sqlite'))
  try {
    const trials = [...utterances, cancellationText].map((text, index) => {
      const lesson = store.create(`Local neural voice verification ${index + 1}`)
      const beat: TeachingBeat = { id: `local-neural-verification-${index + 1}`, narration: text, next: 'ask', canvas: { mode: 'replace', entities: [] } }
      store.commitBeat(lesson.id, beat, [])
      const accepted = store.loadAcceptedBeat(lesson.id, beat.id)!
      store.savePlayback(lesson.id, { cursor: { beatId: beat.id, chunkId: accepted.chunks[0].id, offsetSeconds: 0, passId: 'local-neural-trial' }, completedChunkIds: [], appliedCueIds: [], baselineScene: [], visibleScene: [] })
      return { sessionId: lesson.id, text }
    })
    return { sessionId: trials[2].sessionId, trials, utterances: [...utterances], cancellationText }
  } finally { store.close() }
}

test('installed female neural voice produces offline PCM, recognizes a fresh phrase, and cancels', async () => {
  test.skip(!process.env.LIVING_CANVAS_LOCAL_VOICE_PROFILE, 'Opt-in disposable installed-model profile; model files remain unchanged')
  test.setTimeout(90000)
  const profile=resolve(process.env.LIVING_CANVAS_LOCAL_VOICE_PROFILE!),seeded=seedLocalVoiceTrial(profile)
  const executablePath=process.env.LIVING_CANVAS_PACKAGED_EXE
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),LIVING_CANVAS_USER_DATA:profile};delete env.ELECTRON_RUN_AS_NODE
  const app=await electron.launch({executablePath,args:executablePath?[]:[join(process.cwd(),'apps/desktop/out/main/app.js')],env})
  try{
    const page=await app.firstWindow();await page.getByRole('button',{name:'DoodleClass home'}).waitFor()
    await installNativeSafety(app)
    const approved=await page.evaluate(async({trials})=>{
      const bridge=(window as any).livingCanvas,approved:string[]=[]
      for(const {sessionId} of trials){
        await bridge.loadSession(sessionId)
        const resumed=await bridge.resumePlayback({sessionId,mode:'replay'})
        approved.push(resumed.beat.narration)
      }
      await bridge.clearTeachingKey('groq')
      return approved
    },seeded)
    expect(approved).toEqual([...seeded.utterances,seeded.cancellationText])
    const reviewed=await nativeSafetyCounts(app);expect(reviewed.classifierRequests).toBeGreaterThan(0);expect(reviewed.generationRequests).toBe(0);expect(reviewed.unexpectedFetches).toBe(0)
    await installNativeSafety(app,true)
    expect(await page.evaluate(()=>(window as any).livingCanvas.getStatus())).toMatchObject({teachingConnected:false,teachingReady:false})
    const status=await page.evaluate(()=>(window as any).livingCanvas.voiceStatus())
    expect(status).toMatchObject({recognitionReady:true,synthesisReady:true,neuralReady:true,synthesisEngine:'kokoro'})
    expect(status.voiceName).toMatch(/Heart.*female/i)
    const metrics=await page.evaluate(async({texts,cancelText,sessionId})=>{
      const bridge=(window as any).livingCanvas
      const results:Array<{synthesisMs:number;durationSeconds:number;sampleRate:number;peak:number;transcript?:string;recognitionMs?:number}>=[]
      for(const text of texts){
        const start=performance.now();const pcm=await bridge.synthesizeSpeech(text)
        if(!pcm||pcm.sampleRate!==24000)throw Error('Expected neural PCM')
        const samples=Float32Array.from(pcm.samples);let peak=0;for(const sample of samples)peak=Math.max(peak,Math.abs(sample))
        results.push({synthesisMs:Math.round(performance.now()-start),durationSeconds:samples.length/pcm.sampleRate,sampleRate:pcm.sampleRate,peak})
        if(results.length===1){
          const frames=Math.floor(samples.length*16000/24000);const wav=new ArrayBuffer(44+frames*2);const view=new DataView(wav)
          const word=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i))}
          word(0,'RIFF');view.setUint32(4,36+frames*2,true);word(8,'WAVE');word(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);word(36,'data');view.setUint32(40,frames*2,true)
          for(let i=0;i<frames;i++)view.setInt16(44+i*2,Math.max(-32768,Math.min(32767,Math.round(samples[Math.floor(i*1.5)]*32767))),true)
          const asr=performance.now();const transcript=await bridge.transcribeAudio(wav)
          Object.assign(results[0],{transcript,recognitionMs:Math.round(performance.now()-asr)})
        }
      }
      const start=performance.now();const pending=bridge.synthesizeSpeech(cancelText).then(()=>({canceled:false}),()=>({canceled:true}))
      await new Promise(resolve=>setTimeout(resolve,50));await bridge.interrupt(sessionId)
      return {results,cancellation:{...await pending,elapsedMs:Math.round(performance.now()-start)}}
    },{texts:seeded.utterances,cancelText:seeded.cancellationText,sessionId:seeded.sessionId})
    expect(metrics.results).toHaveLength(2)
    for(const pcm of metrics.results){expect(pcm.peak).toBeGreaterThan(.001);expect(pcm.durationSeconds).toBeGreaterThan(1)}
    expect(metrics.results[0].transcript).toMatch(/gravitation/i)
    expect(metrics.cancellation.canceled).toBe(true)
    expect(await nativeSafetyCounts(app)).toEqual({catalogRequests:0,classifierRequests:0,generationRequests:0,unexpectedFetches:0,blockedHttp:0})
    console.log(JSON.stringify({neuralVoiceTrial:metrics}))
  }finally{await app.close()}
})
