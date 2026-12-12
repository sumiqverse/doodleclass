import {test,expect,_electron as electron} from '@playwright/test';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';

test('physical microphone capture opens locally and releases its tracks',async()=>{
 test.skip(process.env.CANVAS_ATLAS_MIC_TRIAL!=='1','Opt-in hardware capture trial; no audio is saved or transmitted');
 const root=resolve('.test-tmp/microphone-trials');await mkdir(root,{recursive:true});
 const directory=await mkdtemp(join(root,'isolated-'));
 let app:Awaited<ReturnType<typeof electron.launch>>|undefined;
 try{
  const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),LIVING_CANVAS_USER_DATA:directory};
  for(const name of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL'])delete env[name];
  const executablePath=process.env.LIVING_CANVAS_PACKAGED_EXE;
  app=await electron.launch({executablePath,args:executablePath?[]:[process.cwd()],env});
  expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(directory);
  const page=await app.firstWindow();await page.getByRole('button',{name:'DoodleClass home'}).waitFor();
  const result=await page.evaluate(async()=>{
   let stream:MediaStream|undefined,context:AudioContext|undefined,source:MediaStreamAudioSourceNode|undefined;
   try{
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true},video:false});
    context=new AudioContext();await context.resume();source=context.createMediaStreamSource(stream);
    const analyser=context.createAnalyser();source.connect(analyser);
    const samples=new Float32Array(analyser.fftSize);let peak=0,frames=0;
    for(let i=0;i<10;i++){await new Promise(resolve=>setTimeout(resolve,100));analyser.getFloatTimeDomainData(samples);for(const value of samples)peak=Math.max(peak,Math.abs(value));frames+=samples.length;}
    const tracks=stream.getAudioTracks(),settings=tracks[0]?.getSettings();tracks.forEach(track=>track.stop());
    return {available:true as const,frames,peak,sampleRate:settings?.sampleRate,channels:settings?.channelCount,released:tracks.every(track=>track.readyState==='ended')};
   }catch(error){return {available:false as const,reason:error instanceof Error?error.name:'UnknownCaptureFailure'};}
   finally{stream?.getTracks().forEach(track=>track.stop());source?.disconnect();if(context&&context.state!=='closed')await context.close();}
  });
  if(!result.available){
   test.skip(['NotFoundError','NotSupportedError'].includes(result.reason),'No supported microphone is available');
   throw new Error('Microphone capture failed: '+result.reason);
  }
  expect(result.frames).toBeGreaterThan(0);expect(result.released).toBe(true);
 }finally{
  await app?.close();
  if(resolve(directory).startsWith(root+sep))await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200});
 }
});
