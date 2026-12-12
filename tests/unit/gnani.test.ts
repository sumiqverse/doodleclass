import {afterEach,expect,it,vi} from 'vitest';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {VOICE_PREVIEW_TEXT,voiceSettingsSchema} from '@living-canvas/protocol';
import {GnaniClient} from '../../apps/desktop/src/main/voice/gnani-client';
import {GnaniKeyStore} from '../../apps/desktop/src/main/voice/gnani-key-store';
import {SpeechProvider} from '../../apps/desktop/src/main/voice/speech-provider';

const key='fixture-gnani-key-not-real';
const gnani={modelId:'timbre-v3.0' as const,voiceId:'Shivani',language:'auto' as const};
const localBase={provider:'local' as const,voiceId:'',voiceName:'',modelId:'default',stability:.5,similarityBoost:.75,style:0};
const directories:string[]=[];
afterEach(()=>{for(const directory of directories.splice(0))rmSync(directory,{recursive:true,force:true});});
function wav(){
  const buffer=new ArrayBuffer(50),view=new DataView(buffer),bytes=new Uint8Array(buffer);
  for(const [offset,text] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']] as const)bytes.set(new TextEncoder().encode(text),offset);
  view.setUint32(4,42,true);view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,24000,true);view.setUint32(28,48000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);view.setUint32(40,6,true);
  view.setInt16(44,-32768,true);view.setInt16(46,0,true);view.setInt16(48,32767,true);return bytes;
}
const response=()=>new Response(wav(),{headers:{'Content-Type':'audio/wav'}});
function setup(request:typeof fetch=vi.fn(async()=>response())){
  let gnaniKey:string|undefined;
  const values=new Map([['speechSettings',JSON.stringify(localBase)]]);
  const gnaniKeyStore={has:()=>!!gnaniKey,load:()=>gnaniKey,save:(value:string)=>{gnaniKey=value;},clear:()=>{gnaniKey=undefined;}};
  const local={status:vi.fn(async()=>({recognitionReady:true,synthesisReady:true,synthesisEngine:'kokoro' as const})),synthesize:vi.fn(),transcribe:vi.fn(async()=>'Local transcript'),cancel:vi.fn(),dispose:vi.fn(),installModel:vi.fn()};
  const options={gnaniKeyStore,local,request,preferences:{getPreference:(name:string)=>values.get(name),setPreference:(name:string,value:string)=>{values.set(name,value);}}};
  return {service:new SpeechProvider(options),options,gnaniKeyStore,values,local};
}
it('accepts Gnani settings alongside local voice defaults',()=>{
  expect(voiceSettingsSchema.parse(localBase)).toEqual(localBase);
  expect(voiceSettingsSchema.parse({...localBase,provider:'gnani',gnani})).toMatchObject({provider:'gnani',gnani});
});
it('sends the documented key/model/language and decodes WAV rather than playing its header',async()=>{
  const request=vi.fn(async()=>response()),client=new GnaniClient(request as typeof fetch);
  const audio=await client.synthesize(key,{...gnani,text:'Explain gravity.'});
  expect(audio.sampleRate).toBe(24000);expect([...audio.samples]).toEqual([-1,0,32767/32768]);
  const [url,init]=request.mock.calls[0] as unknown as [string,RequestInit];
  expect(url).toBe('https://api.vachana.ai/api/v1/tts/inference');expect(init.headers).toMatchObject({'X-API-Key-ID':key});expect(init.redirect).toBe('error');
  expect(JSON.parse(String(init.body))).toMatchObject({text:'Explain gravity.',voice:'Shivani',model:'timbre-v3.0',language:'auto',speed:1,audio_config:{container:'wav',sample_rate:24000,num_channels:1,sample_width:2}});
});
it.each([401,402,403,429,500,503])('redacts Gnani error %s and offers an actionable message',async status=>{
  const client=new GnaniClient((async()=>Response.json({message:key},{status})) as typeof fetch);
  await expect(client.synthesize(key,{...gnani,text:'Hello'})).rejects.toThrow(/Gnani/);
  const error=await client.synthesize(key,{...gnani,text:'Hello'}).catch(error=>error as Error);expect(String(error)).not.toContain(key);
});
it('rejects model/voice mismatch before sending a paid request',async()=>{
  const request=vi.fn(async()=>response()),client=new GnaniClient(request as typeof fetch);
  await expect(client.synthesize(key,{...gnani,voiceId:'Nalini',text:'Hello'})).rejects.toThrow(/voice|model/i);expect(request).not.toHaveBeenCalled();
});
it('rejects JSON, truncated WAV, inconsistent sample-rate fields and excessive response bodies',async()=>{
  for(const make of [()=>Response.json({audio:'not-wave'}),()=>new Response(wav().slice(0,47)),()=>{const bytes=wav();new DataView(bytes.buffer).setUint32(24,48000,true);return new Response(bytes);},()=>new Response(wav(),{headers:{'content-length':String(8*1024*1024+1)}})]){
    await expect(new GnaniClient((async()=>make()) as typeof fetch).synthesize(key,{...gnani,text:'Hello'})).rejects.toThrow(/audio|WAV|limit/i);
  }
});
it('serializes requests, cancels queued work without sending it, and still drains the queue',async()=>{
  let release!:(value:Response)=>void;const request=vi.fn(()=>request.mock.calls.length===1?new Promise<Response>(resolve=>{release=resolve;}):Promise.resolve(response()));
  const client=new GnaniClient(request as typeof fetch),first=client.synthesize(key,{...gnani,text:'First'});
  await vi.waitFor(()=>expect(request).toHaveBeenCalledOnce());
  const controller=new AbortController(),second=client.synthesize(key,{...gnani,text:'Canceled'},controller.signal),canceled=expect(second).rejects.toThrow(/cancel/i);
  const third=client.synthesize(key,{...gnani,text:'Third'});controller.abort();await canceled;expect(request).toHaveBeenCalledOnce();
  release(response());await first;await third;expect(request).toHaveBeenCalledTimes(2);
});
it('cancels stalled body reads and never exposes a transport-owned secret',async()=>{
  const controller=new AbortController(),client=new GnaniClient((async()=>new Response(new ReadableStream<Uint8Array>({start(){}}))) as typeof fetch);
  const pending=client.synthesize(key,{...gnani,text:'Hello'},controller.signal),canceled=expect(pending).rejects.toThrow(/cancel/i);await Promise.resolve();controller.abort();await canceled;
  const failing=new GnaniClient((async()=>{throw new Error(key);}) as typeof fetch);
  const error=await failing.synthesize(key,{...gnani,text:'Hello'}).catch(error=>error as Error);expect(String(error)).not.toContain(key);
});
it('encrypts Gnani independently and never removes the ElevenLabs key',()=>{
  const directory=mkdtempSync(join(tmpdir(),'atlas-gnani-key-'));directories.push(directory);const path=join(directory,'gnani-key.enc'),other=join(directory,'elevenlabs-key.enc');writeFileSync(other,'existing encrypted data');
  const protection={isEncryptionAvailable:()=>true,encryptString:(value:string)=>Buffer.from(Buffer.from(value).map(x=>x^97)),decryptString:(value:Buffer)=>Buffer.from(value).map(x=>x^97).toString()};
  const store=new GnaniKeyStore(path,protection);store.save(key);expect(readFileSync(path).toString()).not.toContain(key);expect(store.load()).toBe(key);store.clear();expect(store.has()).toBe(false);expect(readFileSync(other).toString()).toBe('existing encrypted data');
  expect(()=>new GnaniKeyStore(path,{...protection,isEncryptionAvailable:()=>false}).save(key)).toThrow(/protect|encrypt/i);
});
it('connects Gnani without replacing the active local selection and restores after restart',async()=>{
  const {service,options,values}=setup();
  await service.setGnaniKey(key,gnani);expect(service.configuration()).toMatchObject({...localBase,hasGnaniKey:true});
  await service.configure({...localBase,provider:'gnani',gnani});await service.synthesize('Explain gravity.');
  const restored=new SpeechProvider(options);expect(restored.configuration()).toMatchObject({...localBase,provider:'gnani',gnani,hasGnaniKey:true});
  await restored.configure({...localBase,gnani});expect(restored.configuration()).toMatchObject(localBase);expect([...values.keys()]).toEqual(['speechSettings']);
});
it('removing Gnani key reverts to local narration cleanly',async()=>{
  const {service,gnaniKeyStore}=setup();await service.setGnaniKey(key,gnani);service.clearGnaniKey();expect(service.configuration()).toMatchObject({...localBase,hasGnaniKey:false});
  await service.setGnaniKey(key,gnani);await service.configure({...localBase,provider:'gnani',gnani});service.clearGnaniKey();expect(service.configuration()).toMatchObject({provider:'local',hasGnaniKey:false});expect(gnaniKeyStore.has()).toBe(false);
});
it('does not save a rejected Gnani key or erase existing connections on a failed replacement',async()=>{
  const request=vi.fn(async()=>response()),{service,gnaniKeyStore}=setup(request as typeof fetch);await service.setGnaniKey(key,gnani);
  request.mockResolvedValueOnce(Response.json({},{status:401}));await expect(service.setGnaniKey('replacement-fixture-key',gnani)).rejects.toThrow(/key/i);expect(gnaniKeyStore.load()).toBe(key);expect(service.configuration()).toMatchObject(localBase);
});
it('uses only the trusted preview phrase to validate a Gnani connection',async()=>{
  const request=vi.fn(async()=>response()),{service}=setup(request as typeof fetch);await service.setGnaniKey(key,gnani);
  const init=(request.mock.calls[0] as unknown as [string,RequestInit])[1];expect(JSON.parse(String(init.body)).text).toBe(VOICE_PREVIEW_TEXT);
});

it('does not resurrect a removed Gnani key when its connection check returns late',async()=>{
  let release!:(value:Response)=>void;const request=vi.fn(()=>new Promise<Response>(resolve=>{release=resolve;})),{service,gnaniKeyStore}=setup(request as typeof fetch);
  const pending=service.setGnaniKey(key,gnani),canceled=expect(pending).rejects.toThrow(/cancel|abort|changed/i);await vi.waitFor(()=>expect(request).toHaveBeenCalledOnce());service.clearGnaniKey();release(response());await canceled;
  expect(gnaniKeyStore.has()).toBe(false);expect(service.configuration()).toMatchObject(localBase);
});

it('rejects pending Gnani narration after switching back to local',async()=>{
  let release!:(value:Response)=>void;const request=vi.fn(()=>request.mock.calls.length===1?Promise.resolve(response()):new Promise<Response>(resolve=>{release=resolve;}));
  const {service,local}=setup(request as typeof fetch);await service.setGnaniKey(key,gnani);await service.configure({...localBase,provider:'gnani',gnani});
  const pending=service.synthesize('Explain gravity.',{requestId:'switch-pending',purpose:'lesson'}),canceled=expect(pending).rejects.toThrow(/cancel|abort|changed/i);await vi.waitFor(()=>expect(request).toHaveBeenCalledTimes(2));await service.configure(localBase);release(response());await canceled;
  expect(local.cancel).not.toHaveBeenCalled();expect(service.configuration()).toMatchObject({...localBase,hasGnaniKey:true});
});

it('restores saved settings if Gnani protected storage rejects a replacement',async()=>{
  const {service,options,gnaniKeyStore}=setup();await service.setGnaniKey(key,gnani);await service.configure({...localBase,provider:'gnani',gnani});
  gnaniKeyStore.save=()=>{throw new Error('Protected storage is unavailable');};await expect(service.setGnaniKey('replacement-fixture-key',{...gnani,voiceId:'Lakshmi'})).rejects.toThrow(/storage/i);
  expect(gnaniKeyStore.load()).toBe(key);expect(new SpeechProvider(options).configuration()).toMatchObject({provider:'gnani',gnani:{voiceId:'Shivani'}});
});
