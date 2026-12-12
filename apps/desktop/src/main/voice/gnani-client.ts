import {validateGnaniVoice,type GnaniVoiceSettings} from '@living-canvas/protocol';
import {decodeGnaniWav} from './gnani-wav';

const LIMIT=8*1024*1024;
const canceled=(signal:AbortSignal)=>new Error(signal.reason instanceof DOMException&&signal.reason.name==='TimeoutError'?'Gnani request timed out. Retry or select another saved voice provider.':'Gnani voice request canceled.');
function check(signal:AbortSignal){if(signal.aborted)throw canceled(signal);}
async function interruptible<T>(promise:Promise<T>,signal:AbortSignal):Promise<T>{
  check(signal);let abort:(()=>void)|undefined;
  try{return await Promise.race([promise,new Promise<never>((_,reject)=>{abort=()=>reject(canceled(signal));signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();})]);}
  finally{if(abort)signal.removeEventListener('abort',abort);}
}
async function readAudio(response:Response,signal:AbortSignal){
  if(Number(response.headers.get('content-length'))>LIMIT){void response.body?.cancel().catch(()=>{});throw new Error('Gnani audio exceeded the response limit.');}
  if(!response.body)throw new Error('Gnani returned empty audio.');
  const reader=response.body.getReader(),parts:Uint8Array[]=[];let length=0;
  try{
    while(true){const item=await interruptible(reader.read(),signal);if(item.done)break;length+=item.value.byteLength;if(length>LIMIT)throw new Error('Gnani audio exceeded the response limit.');parts.push(item.value);}
  }catch(error){
    void reader.cancel().catch(()=>{});if(signal.aborted)throw canceled(signal);
    if(error instanceof Error&&error.message==='Gnani audio exceeded the response limit.')throw error;
    // eslint-disable-next-line preserve-caught-error -- A transport failure may include secrets; expose only a fixed provider message.
    throw new Error('Gnani returned incomplete audio. Retry this step.');
  }finally{reader.releaseLock();}
  check(signal);const bytes=new Uint8Array(length);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}return bytes;
}

/** One shared queue for connection tests, previews and speculative lesson audio. */
export class GnaniClient {
  private tail:Promise<void>=Promise.resolve();
  constructor(private request:typeof fetch=fetch){}
  async synthesize(key:string,input:GnaniVoiceSettings&{text:string},signal?:AbortSignal){
    const settings=validateGnaniVoice({modelId:input.modelId,voiceId:input.voiceId,language:input.language});
    if(!input.text.trim()||input.text.length>600)throw new Error('Gnani narration must contain between 1 and 600 characters per segment.');
    const active=AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(90000)]),previous=this.tail;
    let release!:()=>void;const slot=new Promise<void>(resolve=>{release=resolve;});this.tail=previous.then(()=>slot);
    try{
      await interruptible(previous,active);check(active);let response:Response;
      try{response=await interruptible(this.request('https://api.vachana.ai/api/v1/tts/inference',{
        method:'POST',headers:{'X-API-Key-ID':key,'Content-Type':'application/json',Accept:'audio/wav'},
        redirect:'error',credentials:'omit',signal:active,
        body:JSON.stringify({text:input.text,model:settings.modelId,voice:settings.voiceId,language:settings.language,speed:1,audio_config:{encoding:'linear_pcm',container:'wav',sample_rate:24000,num_channels:1,sample_width:2}}),
      }),active);}catch{if(active.aborted)throw canceled(active);throw new Error('Could not reach Gnani AI. Check your connection and retry.');}
      check(active);
      if(!response.ok){
        void response.body?.cancel().catch(()=>{});
        throw new Error(response.status===401?'Gnani rejected the API key. Replace it in Teacher narration settings.':response.status===402?'Gnani account credits are unavailable. Check your Gnani account balance.':response.status===403?'Gnani denied access. Check this key’s text-to-speech permissions and account credits.':response.status===429?'Gnani is busy or an account limit was reached. Wait for other Gnani requests to finish, then retry.':response.status===400||response.status===404||response.status===422?'Gnani could not use this model, language or voice. Choose a supported combination in Teacher narration settings.':'Gnani is temporarily unavailable. Retry or select another saved voice provider.');
      }
      const type=response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase();
      if(type&&!['audio/wav','audio/wave','audio/x-wav','application/octet-stream'].includes(type)){void response.body?.cancel().catch(()=>{});throw new Error('Gnani returned invalid audio instead of WAV. Retry this step.');}
      return decodeGnaniWav(await readAudio(response,active));
    }finally{void previous.then(release);}
  }
  async transcribe(key:string,wav:Uint8Array,language='indic-auto',signal?:AbortSignal):Promise<string>{
    if(!key.trim())throw new Error('Connect a Gnani AI API key to use voice input.');
    if(!wav.byteLength||wav.byteLength>LIMIT)throw new Error('Recorded audio is empty or exceeds the size limit.');
    const active=AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(45000)]);
    const form=new FormData();
    const copy=new Uint8Array(wav.byteLength);copy.set(wav);
    form.append('audio_file',new Blob([copy.buffer],{type:'audio/wav'}),'recording.wav');
    form.append('model','prisma-v3.0');
    form.append('language_code',language&&language!=='auto'&&language!=='hi-en'?language:'indic-auto');
    let response:Response;
    try{
      response=await interruptible(this.request('https://api.vachana.ai/stt/v3',{method:'POST',headers:{'X-API-Key-ID':key},redirect:'error',credentials:'omit',signal:active,body:form}),active);
    }catch{if(active.aborted)throw canceled(active);throw new Error('Could not reach Gnani AI Speech-to-Text. Check your connection and retry.');}
    check(active);
    if(!response.ok){
      void response.body?.cancel().catch(()=>{});
      throw new Error(response.status===401?'Gnani rejected the API key. Replace it in Gnani.ai settings.':response.status===402||response.status===403?'Gnani Speech-to-Text credits or permissions are unavailable.':response.status===429?'Gnani Speech-to-Text is busy. Wait a moment and try again.':'Gnani Speech-to-Text failed. Please try speaking again.');
    }
    const json=await response.json() as Record<string,any>;
    const text=typeof json?.transcript==='string'?json.transcript:typeof json?.text==='string'?json.text:typeof json?.data?.transcript==='string'?json.data.transcript:'';
    return text.trim();
  }
}
