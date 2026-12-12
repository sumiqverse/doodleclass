import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {GnaniClient} from '../../apps/desktop/src/main/voice/gnani-client';
import {SpeechProvider} from '../../apps/desktop/src/main/voice/speech-provider';

const voice={modelId:'timbre-v2.5' as const,voiceId:'Trupti',language:'en-IN' as const};
function wave(options:{rate?:number;bits?:number;format?:number;channels?:number;extended?:boolean;metadata?:boolean;streamed?:boolean;samples?:number[]}={}){
  const {rate=48000,bits=32,format=3,channels=1,extended=false,metadata=false,streamed=false,samples=[-.5,0,.5]}=options;
  const fmt=new Uint8Array(extended?40:16),f=new DataView(fmt.buffer),width=bits/8,align=channels*width;
  f.setUint16(0,extended?0xfffe:format,true);f.setUint16(2,channels,true);f.setUint32(4,rate,true);f.setUint32(8,rate*align,true);f.setUint16(12,align,true);f.setUint16(14,bits,true);
  if(extended){f.setUint16(16,22,true);f.setUint16(18,bits,true);f.setUint32(20,channels===1?4:3,true);f.setUint32(24,format,true);fmt.set([0,0,16,0,128,0,0,170,0,56,155,113],28);}
  const data=new Uint8Array(samples.length*width),view=new DataView(data.buffer);
  samples.forEach((sample,index)=>{const offset=index*width;if(format===3){if(bits===32)view.setFloat32(offset,sample,true);else view.setFloat64(offset,sample,true);}else if(bits===8)view.setUint8(offset,Math.round(sample*128+128));else if(bits===16)view.setInt16(offset,Math.round(sample*32768),true);else if(bits===24){const n=Math.round(sample*8388608);data.set([n&255,(n>>8)&255,(n>>16)&255],offset);}else view.setInt32(offset,Math.round(sample*2147483648),true);});
  const chunks=[{id:'fmt ',bytes:fmt},...(metadata?[{id:'JUNK',bytes:new Uint8Array([11,22,33])},{id:'fact',bytes:new Uint8Array([3,0,0,0])}]:[]),{id:'data',bytes:data}];
  const result=new Uint8Array(12+chunks.reduce((sum,chunk)=>sum+8+chunk.bytes.length+(chunk.bytes.length%2),0)),header=new DataView(result.buffer);
  result.set(new TextEncoder().encode('RIFF'),0);header.setUint32(4,streamed?0xffffffff:result.length-8,true);result.set(new TextEncoder().encode('WAVE'),8);
  let offset=12;for(const chunk of chunks){result.set(new TextEncoder().encode(chunk.id),offset);header.setUint32(offset+4,streamed&&chunk.id==='data'?0xffffffff:chunk.bytes.length,true);result.set(chunk.bytes,offset+8);offset+=8+chunk.bytes.length+(chunk.bytes.length%2);}
  return result;
}
async function synthesize(bytes:Uint8Array){return new GnaniClient((async()=>new Response(new Uint8Array(bytes).buffer,{headers:{'Content-Type':'audio/wav'}})) as typeof fetch).synthesize('fixture-not-a-real-key',{...voice,text:'Hello'});}

it('accepts a valid 48 kHz float WAV with metadata and preserves samples and rate',async()=>{
  const audio=await synthesize(wave({metadata:true}));expect(audio.sampleRate).toBe(48000);expect([...audio.samples]).toEqual([-.5,0,.5]);
});

it('decodes independent SciPy-generated float WAV files without changing their sample clock',async()=>{
  const fixtures=JSON.parse(readFileSync(new URL('../fixtures/gnani-float-wav.json',import.meta.url),'utf8')) as {rate:number;samples:number[];base64:string}[];
  for(const fixture of fixtures){const audio=await synthesize(Buffer.from(fixture.base64,'base64'));expect(audio.sampleRate).toBe(fixture.rate);expect([...audio.samples]).toEqual(fixture.samples);}
});
it.each([8,16,24,32])('accepts integer PCM with %s-bit containers',async bits=>{
  const audio=await synthesize(wave({format:1,bits,rate:44100,metadata:true}));expect(audio.sampleRate).toBe(44100);expect([...audio.samples]).toEqual([-.5,0,.5]);
});
it.each([32,64])('accepts IEEE float %s-bit audio in an extensible WAV header',async bits=>{
  const audio=await synthesize(wave({format:3,bits,extended:true}));expect([...audio.samples]).toEqual([-.5,0,.5]);expect(audio.sampleRate).toBe(48000);
});
it('accepts extensible integer PCM and downmixes stereo frames without changing duration',async()=>{
  const audio=await synthesize(wave({format:1,bits:16,channels:2,extended:true,samples:[.5,.25,-.5,-.25]}));expect([...audio.samples]).toEqual([.375,-.375]);expect(audio.sampleRate).toBe(48000);
});
it('accepts a complete bounded streamed WAV with sentinel lengths and full aligned frames',async()=>{
  const audio=await synthesize(wave({streamed:true}));expect([...audio.samples]).toEqual([-.5,0,.5]);
});
it.each(['truncated','nonfinite','bad-alignment','bad-guid','unsupported-codec','unsupported-rate'] as const)('rejects %s with useful safe diagnostics',async kind=>{
  let bytes=wave({extended:kind==='bad-guid'});const view=new DataView(bytes.buffer);
  if(kind==='truncated')bytes=bytes.slice(0,-1);
  if(kind==='nonfinite')view.setFloat32(44,NaN,true);
  if(kind==='bad-alignment')view.setUint16(32,3,true);
  if(kind==='bad-guid')bytes[52]=99;
  if(kind==='unsupported-codec')view.setUint16(20,6,true);
  if(kind==='unsupported-rate')view.setUint32(24,96000,true);
  const error=await synthesize(bytes).catch(error=>error as Error);expect(error).toBeInstanceOf(Error);expect(String(error)).toMatch(/Gnani.*audio.*\(/i);expect(String(error)).not.toContain('fixture-not-a-real-key');
});
it('preserves the decoded rate when approved Gnani segments pass through SpeechProvider',async()=>{
  const keyStore={has:()=>true,load:()=>'fixture-key',save:vi.fn(),clear:vi.fn()},preferences=new Map([['speechSettings',JSON.stringify({provider:'gnani',gnani:voice})]]);
  const request=vi.fn(async()=>new Response(wave(),{headers:{'Content-Type':'audio/wav'}}));
  const local={status:vi.fn(),synthesize:vi.fn(),transcribe:vi.fn(),installModel:vi.fn(),cancel:vi.fn(),dispose:vi.fn()};
  const service=new SpeechProvider({local,gnaniKeyStore:keyStore,request:request as typeof fetch,preferences:{getPreference:key=>preferences.get(key),setPreference:(key,value)=>{preferences.set(key,value);}}});
  const audio=await service.synthesize('First explanation. '.repeat(50));expect(request.mock.calls.length).toBeGreaterThan(1);expect(audio?.sampleRate).toBe(48000);expect(audio?.samples.length).toBe(request.mock.calls.length*3);
});
