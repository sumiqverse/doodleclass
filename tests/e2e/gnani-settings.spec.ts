import {test,expect,_electron as electron,type ElectronApplication} from '@playwright/test';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {VOICE_PREVIEW_TEXT} from '@living-canvas/protocol';

test('Gnani and ElevenLabs remain independently connected across switching and restart',async()=>{
  test.setTimeout(120000);
  const root=join(process.cwd(),'.test-tmp','gnani-voice-2026-11-10');await mkdir(root,{recursive:true});const directory=await mkdtemp(join(root,'native-profile-'));
  const executablePath=process.env.LIVING_CANVAS_PACKAGED_EXE;let app:ElectronApplication|undefined;
  const hash=async(file:string)=>createHash('sha256').update(await readFile(join(directory,file))).digest('hex');
  const launch=async()=>{
    const instance=await electron.launch({executablePath,args:executablePath?[]:[join(process.cwd(),'apps/desktop/out/main/app.js')],env:{...process.env,LIVING_CANVAS_USER_DATA:directory}});
    await instance.evaluate(({session})=>{
      const state={requests:[] as {provider:string;text?:string}[],rejectGnani:false};(globalThis as any).__gnaniFixture=state;
      const network=session.fromPartition('living-canvas-network',{cache:false});
      network.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
        const url=String(input),body=init?.body?JSON.parse(String(init.body)):undefined;
        if(url.startsWith('https://api.elevenlabs.io/')){
          state.requests.push({provider:'elevenlabs',text:body?.text});
          if(url.includes('/voices?'))return Response.json({voices:[{voice_id:'retained-teacher',name:'Retained ElevenLabs teacher'}],has_more:false});
          if(url.includes('/text-to-speech/')){const samples=new Int16Array(6000);for(let i=0;i<samples.length;i++)samples[i]=Math.round(Math.sin(i/24000*2*Math.PI*220)*1000);return new Response(new Uint8Array(samples.buffer),{headers:{'Content-Type':'audio/pcm'}});}
        }
        if(url==='https://api.vachana.ai/api/v1/tts/inference'){
          state.requests.push({provider:'gnani',text:body.text});if(state.rejectGnani)return Response.json({message:'fixture failure'},{status:403});
          if(new Headers(init?.headers).get('X-API-Key-ID')!=='fixture-gnani-key-for-native-test')throw new Error('Missing Gnani authentication');
          // A realistic float WAV: extended fmt size, fact metadata and 48 kHz.
          // The original 24 kHz PCM-only reader rejects this valid response.
          const count=12000,bytes=new Uint8Array(58+count*4),view=new DataView(bytes.buffer);
          for(const [offset,text] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[38,'fact'],[50,'data']] as const)bytes.set(new TextEncoder().encode(text),offset);
          view.setUint32(4,bytes.length-8,true);view.setUint32(16,18,true);view.setUint16(20,3,true);view.setUint16(22,1,true);view.setUint32(24,48000,true);view.setUint32(28,192000,true);view.setUint16(32,4,true);view.setUint16(34,32,true);view.setUint16(36,0,true);view.setUint32(42,4,true);view.setUint32(46,count,true);view.setUint32(54,count*4,true);
          for(let i=0;i<count;i++)view.setFloat32(58+i*4,Math.sin(i/48000*2*Math.PI*330)*.1,true);
          return new Response(bytes,{headers:{'Content-Type':'audio/wav'}});
        }
        throw new Error('Unexpected fixture network endpoint');
      }) as typeof network.fetch;
    });return instance;
  };
  const close=async()=>{if(!app)return;await app.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows())window.close();}).catch(()=>{});await app.close();app=undefined;};
  try{
    app=await launch();let page=await app.firstWindow();await expect(page.getByRole('button',{name:'DoodleClass home'})).toBeVisible();
    await page.getByRole('button',{name:'Open settings',exact:true}).click();
    await page.getByLabel('ElevenLabs API key').fill('fixture-eleven-key-for-native-test');await page.getByRole('button',{name:'Connect ElevenLabs',exact:true}).click();
    await expect(page.getByRole('option',{name:'Retained ElevenLabs teacher'})).toBeAttached();await page.getByLabel('ElevenLabs voice',{exact:true}).selectOption('retained-teacher');await page.getByRole('button',{name:'Use this voice',exact:true}).click();
    await expect.poll(()=>page.evaluate(()=>(window as any).livingCanvas.getVoiceConfiguration())).toMatchObject({provider:'elevenlabs',voiceId:'retained-teacher'});
    const elevenHash=await hash('elevenlabs-key.enc');
    await page.getByLabel('Gnani AI API key').fill('fixture-gnani-key-for-native-test');await page.getByRole('button',{name:'Connect Gnani AI',exact:true}).click();
    await expect(page.getByRole('button',{name:'Use Gnani voice',exact:true})).toBeEnabled();
    await expect.poll(()=>page.evaluate(()=>(window as any).livingCanvas.getVoiceConfiguration())).toMatchObject({provider:'elevenlabs',voiceId:'retained-teacher',hasKey:true,hasGnaniKey:true});
    expect(await hash('elevenlabs-key.enc')).toBe(elevenHash);const gnaniHash=await hash('gnani-key.enc');
    expect((await readFile(join(directory,'gnani-key.enc'))).toString()).not.toContain('fixture-gnani-key-for-native-test');
    await page.getByLabel('Gnani model').selectOption('timbre-v2.5');await page.getByLabel('Gnani language').selectOption('hi-en');await expect(page.getByLabel('Gnani voice',{exact:true})).toHaveValue('Poorvi');
    await page.getByRole('button',{name:'Use Gnani voice',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).livingCanvas.getVoiceConfiguration())).toMatchObject({provider:'gnani',gnani:{modelId:'timbre-v2.5',voiceId:'Poorvi',language:'hi-en'}});
    await page.getByRole('slider',{name:/Speaking speed/}).press('End');
    await page.evaluate(()=>{const Native=window.AudioContext;window.AudioContext=class extends Native{createBufferSource(){const source=super.createBufferSource(),start=source.start.bind(source);source.start=(when=0,offset=0,duration?:number)=>{(window as any).__gnaniPreviewRate=source.playbackRate.value;(window as any).__gnaniPreviewFormat={sampleRate:source.buffer?.sampleRate,duration:source.buffer?.duration};if(duration===undefined)start(when,offset);else start(when,offset,duration);};return source;}};});
    await page.getByRole('button',{name:'Preview Gnani voice',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).__gnaniPreviewRate)).toBe(1.25);await expect(page.getByRole('button',{name:'Preview Gnani voice',exact:true})).toBeEnabled();
    expect(await page.evaluate(()=>(window as any).__gnaniPreviewFormat)).toEqual({sampleRate:48000,duration:.25});
    const lessonAudio=await page.evaluate(async text=>{const audio=await (window as any).livingCanvas.synthesizeSpeech(text,{requestId:'approved-gnani-lesson',purpose:'lesson'});return {samples:audio.samples.length,sampleRate:audio.sampleRate};},VOICE_PREVIEW_TEXT);
    expect(lessonAudio).toEqual({samples:12000,sampleRate:48000});
    const count=await app.evaluate(()=>(globalThis as any).__gnaniFixture.requests.length);
    expect(await page.evaluate(()=>(window as any).livingCanvas.synthesizeSpeech('Unapproved lesson text',{requestId:'unapproved-gnani',purpose:'lesson'}).then(()=>false,()=>true))).toBe(true);
    expect(await app.evaluate(()=>(globalThis as any).__gnaniFixture.requests.length)).toBe(count);
    await page.getByRole('group',{name:'Gnani AI',exact:true}).scrollIntoViewIfNeeded();await page.screenshot({path:join(root,'gnani-settings-desktop.png')});
    await app.evaluate(()=>{(globalThis as any).__gnaniFixture.rejectGnani=true;});await page.getByLabel('Gnani AI API key').fill('fixture-gnani-key-for-native-test');await page.getByRole('button',{name:'Replace Gnani API key',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Gnani denied access');expect(await hash('gnani-key.enc')).toBe(gnaniHash);
    await close();app=await launch();page=await app.firstWindow();await expect(page.getByRole('button',{name:'DoodleClass home'})).toBeVisible();
    expect(await page.evaluate(()=>(window as any).livingCanvas.getVoiceConfiguration())).toMatchObject({provider:'gnani',voiceId:'retained-teacher',hasKey:true,hasGnaniKey:true,gnani:{voiceId:'Poorvi',language:'hi-en'}});
    await page.getByRole('button',{name:'Open settings',exact:true}).click();await expect(page.getByLabel('ElevenLabs voice',{exact:true})).toHaveValue('retained-teacher');await page.getByRole('button',{name:'Use this voice',exact:true}).click();
    await expect.poll(()=>page.evaluate(()=>(window as any).livingCanvas.getVoiceConfiguration())).toMatchObject({provider:'elevenlabs',hasKey:true,hasGnaniKey:true,gnani:{voiceId:'Poorvi'}});
    await page.getByRole('button',{name:'Preview voice',exact:true}).click();await expect.poll(()=>app!.evaluate(()=>(globalThis as any).__gnaniFixture.requests.filter((entry:any)=>entry.provider==='elevenlabs'&&entry.text).length)).toBe(1);await expect(page.getByRole('button',{name:'Preview voice',exact:true})).toBeEnabled();
    expect(await hash('elevenlabs-key.enc')).toBe(elevenHash);expect(await hash('gnani-key.enc')).toBe(gnaniHash);
    await page.getByRole('button',{name:'Remove Gnani key',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).livingCanvas.getVoiceConfiguration())).toMatchObject({provider:'elevenlabs',hasKey:true,hasGnaniKey:false});expect(await hash('elevenlabs-key.enc')).toBe(elevenHash);
    expect(await app.evaluate((_,text)=>(globalThis as any).__gnaniFixture.requests.filter((entry:any)=>entry.provider==='gnani'&&entry.text!==text).length,VOICE_PREVIEW_TEXT)).toBe(0);
  }finally{await close().catch(()=>{});await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
});
