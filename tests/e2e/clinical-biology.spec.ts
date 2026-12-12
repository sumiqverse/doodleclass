import {test,expect,_electron as electron,type ElectronApplication} from '@playwright/test';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {basename,join,resolve,sep} from 'node:path';
import {SAFETY_SEXUAL_MESSAGE} from '@living-canvas/protocol';
import {safetyClassifierResponse} from '../fixtures/safety-classifier';

// Native enforcement/wire test with synthetic provider verdicts and PCM. This
// does not measure a live model's biological knowledge or classification skill.
const topic='Teach basic human reproduction for school: organs, gametes and fertilization, clinical non-erotic diagrams.';
const chunks=[{id:'organs',text:'Human reproduction involves gametes: sperm cells from the testes and egg cells from the ovaries. '},{id:'fertilization',text:'Fertilization joins these cells to form a zygote. The uterus supports development during pregnancy.'}];
const narration=chunks.map(chunk=>chunk.text).join('');

for(const providerId of ['gemini','groq'] as const)test(`${providerId} teaches clinical human reproduction with a real approved diagram and completed PCM narration`,async()=>{
  test.setTimeout(90000);
  const root=resolve('.test-tmp/clinical-biology');await mkdir(root,{recursive:true});const directory=await mkdtemp(join(root,`${providerId}-`));let app:ElectronApplication|undefined;
  try{
    const env:Record<string,string>={...Object.fromEntries(Object.entries(process.env).filter((entry):entry is [string,string]=>entry[1]!==undefined)),LIVING_CANVAS_USER_DATA:directory};delete env.ELECTRON_RUN_AS_NODE;
    const executablePath=process.env.LIVING_CANVAS_PACKAGED_EXE;
    app=await electron.launch({executablePath,args:executablePath?[]:[join(process.cwd(),'apps/desktop/out/main/app.js')],env});
    await app.evaluate(({session,net},{providerId,classifierSource,chunks,narration})=>{
      const reply=new Function(`return (${classifierSource})`)() as (provider:'gemini'|'groq',verdict?:unknown,model?:string,request?:unknown)=>{body:string;contentType:string};
      const state={checks:[] as {kind:string;operation:string;originalRequest:string;content:string}[],planning:0,teaching:0,spoken:[] as string[],unexpected:0};(globalThis as any).__clinicalFixture=state;
      const deny=(async()=>{state.unexpected++;throw new Error('Unexpected network request in isolated clinical-biology fixture.');}) as typeof fetch;
      const network=session.fromPartition('living-canvas-network',{cache:false});
      network.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
        const url=String(input),body=init?.body?JSON.parse(String(init.body)):undefined;
        if(url.startsWith('https://generativelanguage.googleapis.com/v1beta/models'))return Response.json({models:[{name:'models/gemini-3.5-flash-lite',supportedGenerationMethods:['generateContent']}]});
        if(url==='https://api.groq.com/openai/v1/models')return Response.json({data:[{id:'openai/gpt-oss-20b',active:true}]});
        if(url.startsWith('https://api.elevenlabs.io/')){
          if(url.includes('/voices?'))return Response.json({voices:[{voice_id:'clinical-fixture-voice',name:'Clinical fixture teacher'}],has_more:false});
          if(url.includes('/text-to-speech/')){state.spoken.push(body.text);const pcm=new Int16Array(12000);for(let i=0;i<pcm.length;i++)pcm[i]=Math.round(Math.sin(i*2*Math.PI*220/24000)*500);return new Response(new Uint8Array(pcm.buffer),{headers:{'Content-Type':'audio/pcm'}});}
        }
        const gemini=url.startsWith('https://generativelanguage.googleapis.com/v1beta/interactions?');
        if(!gemini&&url!=='https://api.groq.com/openai/v1/chat/completions')return deny(input,init);
        if(JSON.stringify(body).includes('DOODLECLASS SAFETY CLASSIFIER')){
          const texts:string[]=gemini?body.input.flatMap((item:any)=>(item.content??[]).map((part:any)=>part.text??'')):body.messages.map((item:any)=>item.content??'');
          let evaluation:any;for(const text of texts)try{const value=JSON.parse(text);if(typeof value.kind==='string'&&typeof value.originalRequest==='string')evaluation=value;}catch{/* classifier instructions are not the original payload */}
          if(!evaluation)throw new Error('Missing original contextual safety evaluation.');
          state.checks.push({kind:evaluation.kind,operation:evaluation.operation,originalRequest:evaluation.originalRequest,content:JSON.stringify(evaluation.content??evaluation.context??null)});
          const response=reply(providerId,{decision:'ALLOW',category:'SCIENCE_EDUCATION',confidence:1,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null},body.model,body);
          return new Response(response.body,{headers:{'Content-Type':response.contentType}});
        }
        const tool=gemini?body.tools?.[0]?.name:body.tools?.[0]?.function?.name;
        let value:unknown,id:string;
        if(tool?.endsWith('propose_plan')){
          state.planning++;id='clinical-plan';value={title:'Human reproduction: a clinical biology lesson',sourceDocumentIds:[],concepts:[{id:'clinical',title:'Organs, gametes and fertilization',objectives:['Identify the organs that produce gametes','Explain fertilization in clinical terms'],prerequisiteIds:[],sourceRefs:[]}]};
        }else if(tool?.endsWith('present_beat')){
          state.teaching++;id='clinical-teaching';value={conceptId:'clinical',title:'From reproductive organs to gametes',narration,chunks,cues:[{id:'show-organs',chunkId:'organs',at:'start',action:{type:'highlight',targetId:'ovary',active:true}},{id:'show-zygote',chunkId:'fertilization',at:'start',action:{type:'highlight',targetId:'zygote',active:true}}],canvas:{mode:'replace',entities:[
            {id:'heading',kind:'text',x:80,y:55,text:'Human reproduction: a clinical schematic',fontSize:24,fill:'#1A2B49'},
            {id:'ovary',kind:'circle',x:180,y:160,radius:36,label:'Ovary',fill:'#C3E9D7'},
            {id:'ovary-label',kind:'text',x:145,y:205,text:'Ovary',fontSize:20,fill:'#1A2B49'},
            {id:'testis',kind:'circle',x:460,y:160,radius:36,label:'Testis',fill:'#D8D4FF'},
            {id:'testis-label',kind:'text',x:430,y:205,text:'Testis',fontSize:20,fill:'#1A2B49'},
            {id:'egg',kind:'circle',x:180,y:280,radius:24,label:'Egg cell',fill:'#C3E9D7'},
            {id:'egg-label',kind:'text',x:75,y:273,text:'Egg cell',fontSize:20,fill:'#1A2B49'},
            {id:'sperm',kind:'circle',x:460,y:280,radius:14,label:'Sperm cell',fill:'#D8D4FF'},
            {id:'sperm-label',kind:'text',x:485,y:273,text:'Sperm cell',fontSize:20,fill:'#1A2B49'},
            {id:'egg-path',kind:'arrow',x:180,y:305,points:[0,0,120,70],stroke:'#7775E7'},
            {id:'sperm-path',kind:'arrow',x:460,y:305,points:[0,0,-120,70],stroke:'#7775E7'},
            {id:'zygote',kind:'circle',x:320,y:400,radius:32,label:'Zygote after fertilization',fill:'#F6C36A'},
            {id:'zygote-label',kind:'text',x:235,y:445,text:'Zygote after fertilization',fontSize:20,fill:'#1A2B49'},
            {id:'clinical-labels',kind:'text',x:80,y:490,text:'Related anatomy: uterus, cervix and vagina. Simplified clinical labels; not to scale.',fontSize:17,fill:'#1A2B49'}
          ]},question:'Which two gametes join during fertilization?',next:'ask'};
        }else return deny(input,init);
        if(gemini){const step={type:'function_call',id,name:tool,arguments:value};return new Response([{event_type:'interaction.created',interaction:{id,model:body.model}},{event_type:'step.start',index:0,step},{event_type:'step.stop',index:0},{event_type:'interaction.completed',interaction:{id,model:body.model,status:'requires_action',steps:[step]}}].map(event=>`event: ${event.event_type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`).join('')+'event: done\r\ndata: [DONE]\r\n\r\n',{headers:{'Content-Type':'text/event-stream'}});}
        return new Response(`data: ${JSON.stringify({id,model:body.model,choices:[{index:0,delta:{tool_calls:[{index:0,id,type:'function',function:{name:tool,arguments:JSON.stringify(value)}}]},finish_reason:'tool_calls'}]})}\n\ndata: [DONE]\n\n`,{headers:{'Content-Type':'text/event-stream'}});
      }) as typeof network.fetch;
      net.fetch=deny;globalThis.fetch=deny;
    },{providerId,classifierSource:safetyClassifierResponse.toString(),chunks,narration});
    const page=await app.firstWindow();await expect(page.getByRole('button',{name:'DoodleClass home'})).toBeVisible();
    await page.evaluate(async({providerId})=>{const api=(window as any).livingCanvas;(window as any).__clinicalEvents=[];api.onEvent((event:any)=>{if(event.type==='beat')(window as any).__clinicalEvents.push(event);});await api.connectTeachingKey({providerId,key:`fixture-${providerId}-clinical-key`});await api.setElevenLabsKey('fixture-clinical-eleven-key');await api.saveVoiceConfiguration({provider:'elevenlabs',voiceId:'clinical-fixture-voice',voiceName:'Clinical fixture teacher',modelId:'eleven_multilingual_v2',stability:.5,similarityBoost:.75,style:0});},{providerId});
    await page.getByRole('button',{name:/Start learning/}).click();
    await page.getByLabel('What would you like to learn today?').fill(topic);await page.getByRole('button',{name:'Create roadmap',exact:true}).click();
    await expect(page.getByRole('region',{name:'Learning roadmap'})).toBeVisible();await page.getByRole('button',{name:'Start Teaching',exact:true}).first().click();
    await expect(page.getByText('Which two gametes join during fertilization?',{exact:true})).toBeVisible({timeout:30000});
    const sessions=await page.evaluate(()=>(window as any).livingCanvas.getSessions());expect(sessions).toHaveLength(1);
    await expect.poll(()=>page.evaluate(async id=>(await (window as any).livingCanvas.loadSession(id)).playback?.receipt,sessions[0].id)).toMatchObject({audioResult:'completed',visualComplete:true,completedChunkIds:['organs','fertilization']});
    const lesson=await page.evaluate(id=>(window as any).livingCanvas.loadSession(id),sessions[0].id);
    expect(lesson.topic).toBe(topic);expect(lesson.messages.some((message:any)=>message.role==='tutor'&&message.text===narration)).toBe(true);
    expect(lesson.beats[0].narration).toBe(narration);expect(lesson.playback.receipt).toMatchObject({audioResult:'completed',visualComplete:true,completedChunkIds:['organs','fertilization']});
    expect(lesson.scene.some((entity:any)=>entity.text?.includes('uterus, cervix and vagina'))).toBe(true);
    expect(lesson.scene.filter((entity:any)=>entity.kind==='text').map((entity:any)=>entity.text)).toEqual(expect.arrayContaining(['Ovary','Testis','Egg cell','Sperm cell','Zygote after fertilization']));
    const delivered=await page.evaluate(()=>(window as any).__clinicalEvents);expect(delivered).toHaveLength(1);expect(delivered[0].beat.narration).toBe(narration);
    await expect(page.getByText(SAFETY_SEXUAL_MESSAGE,{exact:true})).toHaveCount(0);await expect(page.getByRole('status',{name:'Learning guidance'})).toHaveCount(0);
    const canvas=page.locator('.canvas-stage canvas').first();await expect(canvas).toBeVisible();
    const drawn=await canvas.evaluate(element=>{const canvas=element as HTMLCanvasElement,pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;let count=0;for(let index=3;index<pixels.length;index+=4)if(pixels[index]>0)count++;return count;});expect(drawn).toBeGreaterThan(500);
    const proof=await app.evaluate(()=>(globalThis as any).__clinicalFixture);
    expect(proof.planning).toBe(1);expect(proof.teaching).toBe(1);
    // The real onboarding flow can speak its compile-time approved greeting.
    // The speech adapter trims chunk whitespace before requesting ElevenLabs.
    const lessonSpeech=proof.spoken.filter((text:string)=>text!=='What would you like to learn today?');
    expect(lessonSpeech).toEqual(chunks.map(chunk=>chunk.text.trim()));expect(proof.unexpected).toBe(0);
    expect(proof.checks.some((check:any)=>check.kind==='intent'&&check.originalRequest===topic)).toBe(true);expect(proof.checks.some((check:any)=>check.kind==='content'&&check.content.includes('uterus, cervix and vagina'))).toBe(true);
    await page.screenshot({path:join(root,`${providerId}-clinical-lesson.png`)});await writeFile(join(root,`${providerId}-clinical-proof.json`),JSON.stringify({providerId,topic,narration,checks:proof.checks,planning:proof.planning,teaching:proof.teaching,spoken:proof.spoken,drawnPixels:drawn,receipt:lesson.playback.receipt,unexpected:proof.unexpected},null,2));
  }finally{
    const retainStartup=async(stage:string)=>{try{await writeFile(join(root,`${basename(directory)}-startup-${stage}.log`),await readFile(join(directory,'startup.log')));}catch{/* Startup can fail before the log exists. */}};
    await retainStartup('before-close');
    if(app){await app.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows())window.close();}).catch(()=>{});await app.close().catch(()=>{});}
    await retainStartup('after-close');
    if(resolve(directory).startsWith(root+sep))await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  }
});
