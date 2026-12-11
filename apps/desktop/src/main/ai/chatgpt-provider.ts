import {preparationError,retryAfterSeconds} from './preparation-errors';
import type {ModelInfo} from '@living-canvas/protocol';
import {providerError,readResponseStream} from './tool-stream';
import {abortableProviderCall,type AIProvider,type ProviderRequest} from './provider-contract';
export type {ProviderRequest} from './provider-contract';

/** Read only bounded error JSON. Raw provider prose never crosses this boundary. */
async function rejected(response:Response,signal:AbortSignal):Promise<never>{
  let code:unknown,param:unknown;
  const deadline=new AbortController(),active=AbortSignal.any([signal,deadline.signal]);
  const timer=setTimeout(()=>deadline.abort(),5000);
  const reader=response.body?.getReader(),decoder=new TextDecoder();
  const abort=()=>{void reader?.cancel().catch(()=>undefined);};active.addEventListener('abort',abort,{once:true});
  try{
    active.throwIfAborted();let text='',bytes=0;
    if(reader)while(true){
      const chunk=await reader.read();active.throwIfAborted();if(chunk.done)break;
      bytes+=chunk.value.byteLength;if(bytes>16_000)throw new Error('Bounded provider diagnostic.');
      text+=decoder.decode(chunk.value,{stream:true});
    }
    const json=JSON.parse(text+decoder.decode());code=json?.error?.code;param=json?.error?.param;
  }catch{signal.throwIfAborted();}
  finally{clearTimeout(timer);active.removeEventListener('abort',abort);void reader?.cancel().catch(()=>undefined);reader?.releaseLock();}
  throw providerError(code,response.status,param,retryAfterSeconds(response.headers));
}
export class ChatGPTProvider implements AIProvider {
  readonly id='chatgpt' as const;
  constructor(private auth:{accessToken(signal?:AbortSignal):Promise<string>},private request:typeof fetch=fetch){}
  private async send(target:string,init:RequestInit):Promise<Response>{
    try{return await abortableProviderCall(()=>this.request(target,init),init.signal as AbortSignal);}catch{init.signal?.throwIfAborted();throw preparationError(new Error('ChatGPT network connection failed. Check your connection and try again.'),'provider_unavailable',true);}
  }
  async listModels(callerSignal?:AbortSignal):Promise<ModelInfo[]>{
    const signal=callerSignal?AbortSignal.any([callerSignal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000);
    signal.throwIfAborted();const token=await abortableProviderCall(()=>this.auth.accessToken(signal),signal);signal.throwIfAborted();
    const response=await this.send('https://api.openai.com/v1/models',{headers:{Authorization:`Bearer ${token}`},signal});
    if(!response.ok)return rejected(response,signal);
    const json=await abortableProviderCall(()=>response.json(),signal) as {models?:{slug:string;display_name?:string;visibility?:string}[];data?:{id?:string}[]};
    signal.throwIfAborted();
    if(Array.isArray(json.models))return json.models.filter(item=>item.visibility==='list'&&typeof item.slug==='string').map(item=>({id:item.slug,name:item.display_name??item.slug}));
    if(Array.isArray(json.data)){
      const seen=new Set<string>(),models:ModelInfo[]=[];
      for(const item of json.data){
        const id=item?.id;
        if(typeof id!=='string'||!id||id.length>200||seen.has(id)||/whisper|tts|dall-e|embedding|moderation|sora|audio|realtime|transcribe|image/i.test(id))continue;
        seen.add(id);models.push({id,name:id});
      }
      return models;
    }
    throw new Error('ChatGPT returned an unsupported model catalog.');
  }
  async complete(request:ProviderRequest,signal:AbortSignal){
    const requestedModel=request.model;
    const active=AbortSignal.any([signal,AbortSignal.timeout(180000)]);
    active.throwIfAborted();const token=await abortableProviderCall(()=>this.auth.accessToken(active),active);active.throwIfAborted();
    const response=await this.send('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({model:requestedModel,instructions:request.instructions,input:request.input,...(request.tools.length?{tools:request.tools}:{}),store:false,stream:true}),signal:active});
    if(!response.ok)return rejected(response,active);
    if(!response.body)throw new Error('ChatGPT did not return a response stream.');
    const body=response.body;const completed=await abortableProviderCall(()=>readResponseStream(body,active),active);
    return {...completed,modelMetadata:{requestedModel,...(completed.servedModel?{servedModel:completed.servedModel}:{}),...(completed.responseId?{responseId:completed.responseId}:{}),completedAt:new Date().toISOString()}};
  }
}
