import type {ModelInfo} from '@living-canvas/protocol';
import type {ApiKeyAIProvider,ProviderRequest} from './provider-contract';
import type {CompletedResponse} from './tool-stream';
import {GroqStreamError,groqAbortable,groqBodyText,groqDeadline,readGroqStream} from './groq-stream';
import {groqMessages,groqTools} from './groq-tools';
import {GroqAPIError,GroqToolGenerationError} from './groq-errors';
import {preparationError,retryAfterSeconds} from './preparation-errors';

const endpoint='https://integrate.api.nvidia.com/v1';
const preferredNemotronModels=new Map([
  'nvidia/llama-3.3-nemotron-super-49b-v1.5',
  'nvidia/llama-3.3-nemotron-super-49b-v1',
  'nvidia/llama-3.1-nemotron-70b-instruct',
  'nvidia/nvidia-nemotron-nano-9b-v2',
  'nvidia/llama-3.1-nemotron-ultra-253b-v1',
  'nvidia/nemotron-4-340b-instruct',
].map((id,index)=>[id,index]));

function incompatibleModel(id:string):boolean{
  return /embed|rerank|guard|shield|safety|reward|vila|neva|kosmos|parse|ocr|deplot|steerlm|riva|tts|asr|whisper|audio|image|flux|sdxl|diffusion|protein|esm|bionemo|molmim|diffdock|corrdiff|fourcastnet/i.test(id);
}

function modelRank(id:string):number{
  const exact=preferredNemotronModels.get(id);
  if(exact!==undefined)return exact;
  if(/^nvidia\/.*nemotron/i.test(id))return preferredNemotronModels.size;
  if(/nemotron/i.test(id))return preferredNemotronModels.size+1;
  return preferredNemotronModels.size+2;
}

function nvidiaHttpError(status:number,retryAfter?:number):Error{
  if(status===401)return preparationError(new Error('NVIDIA NIM rejected the API key. Replace the key in Teaching settings.'),'authentication',false);
  if(status===403||status===404)return preparationError(new Error('NVIDIA NIM model or project access is unavailable. Choose an available model in Teaching settings.'),'model_unavailable',false);
  if(status===402)return preparationError(new Error('NVIDIA NIM credits or quota are exhausted. Review billing and limits, then try again.'),'quota_exhausted',false);
  if(status===429||(status===413&&retryAfter!==undefined))return preparationError(new Error('NVIDIA NIM request or token rate limit reached. Wait for quota to recover, then try again.'),'rate_limited',true,retryAfter);
  if(status===413)return preparationError(new Error('NVIDIA NIM rejected the teaching request because its size is too large. Use a shorter topic or smaller source excerpt.'),'unknown',false);
  if(status>=500)return preparationError(new Error('NVIDIA NIM service is temporarily unavailable. Your lesson is saved; try again later.'),'provider_unavailable',true,retryAfter);
  return preparationError(new Error('NVIDIA NIM could not complete this request. Your lesson is saved; try again or choose another model in Teaching settings.'),'unknown',false);
}

const optionalSentinelKeys=new Set(['simulation','sourceRefs','spatialScene','question','conceptId','mathFrame']);

function normalizeNimValue(value:unknown,depth=0):unknown{
  if(depth>6)return value;
  if(typeof value==='string'){
    const trimmed=value.trim();
    if((trimmed.startsWith('{')&&trimmed.endsWith('}'))||(trimmed.startsWith('[')&&trimmed.endsWith(']'))){
      try{return normalizeNimValue(JSON.parse(trimmed),depth+1);}catch{return value;}
    }
    return value;
  }
  if(Array.isArray(value))return value.map(item=>normalizeNimValue(item,depth+1));
  if(value&&typeof value==='object'){
    const out:Record<string,unknown>={};
    for(const [k,v] of Object.entries(value)){
      if(v===null)continue;
      if(typeof v==='string'&&optionalSentinelKeys.has(k)&&/^(?:none|null|undefined|n\/a)$/i.test(v.trim()))continue;
      out[k]=normalizeNimValue(v,depth+1);
    }
    return out;
  }
  return value;
}

function normalizeNimCallArguments(raw:string,toolName?:string):string{
  try{
    const parsed=JSON.parse(raw);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return raw;
    const normalized=normalizeNimValue(parsed) as Record<string,any>;
    if(toolName==='present_beat'&&Array.isArray(normalized.cues)&&normalized.canvas&&typeof normalized.canvas==='object'&&Array.isArray(normalized.canvas.entities)){
      const targets=new Set<string>([
        ...normalized.canvas.entities.map((e:any)=>e?.id).filter((id:unknown):id is string=>typeof id==='string'),
        ...(Array.isArray(normalized.spatialScene?.nodes)?normalized.spatialScene.nodes.map((n:any)=>n?.id).filter((id:unknown):id is string=>typeof id==='string'):[]),
      ]);
      const chunkIds=Array.isArray(normalized.chunks)?new Set<string>(normalized.chunks.map((c:any)=>c?.id).filter((id:unknown):id is string=>typeof id==='string')):undefined;
      normalized.cues=normalized.cues.filter((cue:any)=>{
        if(!cue||typeof cue!=='object')return false;
        if(chunkIds&&typeof cue.chunkId==='string'&&!chunkIds.has(cue.chunkId))return false;
        const targetId=cue.action&&typeof cue.action==='object'?cue.action.targetId:undefined;
        if(typeof targetId==='string'&&!targets.has(targetId))return false;
        return true;
      });
    }
    return JSON.stringify(normalized);
  }catch{return raw;}
}

/** OpenAI-compatible NVIDIA NIM adapter prioritizing Nemotron models. */
export class NvidiaProvider implements ApiKeyAIProvider {
  readonly id='nvidia' as const;
  constructor(private getKey:()=>string|undefined,private request:typeof fetch=fetch){}
  private key():string{const key=this.getKey();if(!key?.trim())throw preparationError(new Error('Connect an NVIDIA NIM API key in Teaching settings.'),'authentication',false);return key;}
  private async send(url:string,init:RequestInit,signal:AbortSignal):Promise<Response>{
    try{
      signal.throwIfAborted();const pending=this.request(url,{...init,signal});
      void pending.then(response=>{if(signal.aborted)void response.body?.cancel().catch(()=>undefined);},()=>undefined);
      const response=await groqAbortable(pending,signal);signal.throwIfAborted();return response;
    }catch{if(signal.aborted)throw signal.reason;throw preparationError(new Error('NVIDIA NIM network connection failed. Check your connection and try again.'),'provider_unavailable',true);}
  }
  private async check(response:Response,signal:AbortSignal):Promise<void>{
    if(response.ok)return;
    void response.body?.cancel().catch(()=>undefined);
    signal.throwIfAborted();
    throw nvidiaHttpError(response.status,retryAfterSeconds(response.headers));
  }
  async listModels(signal?:AbortSignal):Promise<ModelInfo[]>{return this.validateKey(this.key(),signal);}
  async validateKey(key:string,signal?:AbortSignal):Promise<ModelInfo[]>{
    if(!key.trim())throw preparationError(new Error('Connect an NVIDIA NIM API key in Teaching settings.'),'authentication',false);
    return groqDeadline(signal,30_000,async active=>{
      const response=await this.send(`${endpoint}/models`,{method:'GET',headers:{Authorization:`Bearer ${key}`}},active);
      await this.check(response,active);if(!response.body)throw new Error('NVIDIA NIM returned an unsupported model catalog.');
      let json:any;try{json=JSON.parse(await groqBodyText(response.body,active));}catch{if(active.aborted)throw active.reason;throw new Error('NVIDIA NIM returned an unsupported model catalog.');}
      if(!Array.isArray(json?.data))throw new Error('NVIDIA NIM returned an unsupported model catalog.');
      const ids=new Set<string>(),models:ModelInfo[]=[];
      for(const item of json.data){
        const id=item?.id;
        if(typeof id!=='string'||id.length>200||!/^[a-zA-Z0-9][\w:./-]*$/.test(id)||item.active===false||ids.has(id)||incompatibleModel(id))continue;
        ids.add(id);models.push({id,name:id});
      }
      return models.sort((a,b)=>modelRank(a.id)-modelRank(b.id));
    });
  }
  async complete(request:ProviderRequest,signal:AbortSignal):Promise<CompletedResponse>{
    signal.throwIfAborted();
    const requestedModel=request.model,key=this.key(),scope=request.scope?{...request.scope}:undefined;
    if(incompatibleModel(requestedModel))throw new Error('Selected NVIDIA NIM model does not meet DoodleClass teaching requirements. Choose an available Nemotron or instruct model in Teaching settings.');
    if(scope&&(scope.providerId!=='nvidia'||scope.modelId!==requestedModel))throw new Error('NVIDIA NIM teaching context has an incompatible provider scope.');
    const {tools,allowed}=groqTools(request.tools),messages=groqMessages(request,allowed);
    const payload=JSON.stringify({model:requestedModel,messages,...(tools.length?{tools,tool_choice:'required'}:{response_format:{type:'json_object'}}),stream:true});
    if(new TextEncoder().encode(payload).byteLength>4_000_000)throw new Error('NVIDIA NIM teaching request exceeded the allowed size.');
    return groqDeadline(signal,180_000,async active=>{
      const response=await this.send(`${endpoint}/chat/completions`,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:payload},active);
      await this.check(response,active);if(!response.body)throw new Error('NVIDIA NIM did not return a response stream.');
      let completed:CompletedResponse;
      try{completed=await readGroqStream(response.body,active,allowed);}
      catch(error){if(active.aborted)throw active.reason;if(error instanceof GroqStreamError||error instanceof GroqAPIError||error instanceof GroqToolGenerationError)throw error;throw new GroqStreamError('NVIDIA NIM response stream failed. Your lesson is saved; try again.');}
      const calls=completed.calls.map(call=>({...call,arguments:normalizeNimCallArguments(call.arguments,call.name)}));
      const byId=new Map(calls.map(call=>[call.call_id,call.arguments]));
      const output=completed.output.map(item=>item.type==='function_call'&&typeof item.call_id==='string'&&byId.has(item.call_id)?{...item,arguments:byId.get(item.call_id)!}:item);
      return {...completed,calls,output,...(scope?{historyScope:scope}:{}),modelMetadata:{providerId:'nvidia',requestedModel,...(completed.servedModel?{servedModel:completed.servedModel}:{}),...(completed.responseId?{responseId:completed.responseId}:{}),completedAt:new Date().toISOString()}};
    });
  }
}
