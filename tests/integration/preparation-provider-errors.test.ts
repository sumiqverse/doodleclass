import {describe,it,expect,vi,afterEach} from 'vitest';
import {GroqProvider} from '../../apps/desktop/src/main/ai/groq-provider';
import {GeminiProvider} from '../../apps/desktop/src/main/ai/gemini-provider';
import {ChatGPTProvider} from '../../apps/desktop/src/main/ai/chatgpt-provider';
import {groqAPIError} from '../../apps/desktop/src/main/ai/groq-errors';

const request={model:'selected',instructions:'private-prompt',input:[],tools:[]};
const providers=[['groq',(transport:typeof fetch)=>new GroqProvider(()=>'private-key',transport)],['gemini',(transport:typeof fetch)=>new GeminiProvider(()=>'private-key',transport)],['chatgpt',(transport:typeof fetch)=>new ChatGPTProvider({accessToken:async()=>'private-key'},transport)]] as const;
afterEach(()=>vi.useRealTimers());
describe('safe preparation provider recovery',()=>{
  it('preserves known Groq quota classification on HTTP429 instead of reporting a transient rate limit',()=>{
    expect(groqAPIError({code:'insufficient_quota',message:'private-prompt'},429)).toMatchObject({kind:'quota'});
  });
  it.each(providers)('%s exposes an ordinary429 as retryable rate limit without retaining remote content',async(_id,create)=>{
    const {publicPreparationFailure}=await import('../../apps/desktop/src/main/ai/preparation-errors');
    const transport=vi.fn(async()=>Response.json({error:{message:'private-key private-prompt',code:'unknown-private-code'}},{status:429,headers:{'Retry-After':'23'}}));
    const error=await create(transport).complete(request,new AbortController().signal).catch(error=>error);
    expect(publicPreparationFailure(error)).toEqual({code:'rate_limited',retryable:true,retryAfterSeconds:23});
    expect(error.message).not.toMatch(/private|exhausted/i);expect(JSON.stringify(error)).not.toMatch(/private/);expect(transport).toHaveBeenCalledTimes(1);
  });
  it.each(providers)('%s retains known quota body codes without suggesting an automatic retry',async(_id,create)=>{
    const {publicPreparationFailure}=await import('../../apps/desktop/src/main/ai/preparation-errors');
    const error=await create(async()=>Response.json({error:{code:'insufficient_quota',message:'private-key'}},{status:429})).complete(request,new AbortController().signal).catch(error=>error);
    expect(publicPreparationFailure(error)).toEqual({code:'quota_exhausted',retryable:false});expect(error.message).not.toContain('private-key');
  });
  it.each(providers)('%s bounds Retry-After dates and discards malformed or negative values',async(_id,create)=>{
    const {publicPreparationFailure}=await import('../../apps/desktop/src/main/ai/preparation-errors');
    vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    for(const [value,want] of [['Sun, 01 Nov 2026 12:01:30 GMT',90],['999999999',86400],['Tue, 03 Nov 2026 12:00:00 GMT',86400],['yesterday-secret',undefined],['-1',undefined],['1.5',undefined],['1e3',undefined],['Sun, 01 Nov 2026 11:59:00 GMT',undefined]] as const){
      const error=await create(async()=>new Response('',{status:429,headers:{'Retry-After':value}})).complete(request,new AbortController().signal).catch(error=>error);
      expect(publicPreparationFailure(error)).toEqual({code:'rate_limited',retryable:true,...(want===undefined?{}:{retryAfterSeconds:want})});
    }
  });
  it.each(providers)('%s maps authentication, model access and temporary service failure without raw diagnostics',async(id,create)=>{
    const {publicPreparationFailure}=await import('../../apps/desktop/src/main/ai/preparation-errors');
    for(const [status,code,retryable] of [[401,'authentication',false],[404,'model_unavailable',false],[503,'provider_unavailable',true]] as const){
      const error=await create(async()=>new Response('private-key private-prompt',{status})).complete(request,new AbortController().signal).catch(error=>error);
      expect(publicPreparationFailure(error)).toEqual({code,retryable});expect(error.message).not.toContain('private');
    }
    const missing=id==='chatgpt'?undefined:await (id==='groq'?new GroqProvider(()=>undefined):new GeminiProvider(()=>undefined)).complete(request,new AbortController().signal).catch(error=>error);
    if(missing)expect(publicPreparationFailure(missing)).toEqual({code:'authentication',retryable:false});
  });
  it.each(providers)('%s sanitizes rejected network transports including provider-prefixed prose',async(_id,create)=>{
    const {publicPreparationFailure}=await import('../../apps/desktop/src/main/ai/preparation-errors');
    const transport=vi.fn(async()=>{throw new Error('Gemini private-key private-prompt');});
    const error=await create(transport).complete(request,new AbortController().signal).catch(error=>error);
    expect(error.message).not.toMatch(/private/);expect(JSON.stringify(error)).not.toMatch(/private/);
    expect(publicPreparationFailure(error)).toEqual({code:'provider_unavailable',retryable:true});expect(transport).toHaveBeenCalledTimes(1);
  });
  it('does not infer public details from arbitrary remote-shaped objects or private error prose',async()=>{
    const {publicPreparationFailure,preparationError}=await import('../../apps/desktop/src/main/ai/preparation-errors');
    expect(publicPreparationFailure({code:'rate_limited',retryable:true,retryAfterSeconds:9,message:'private-key'})).toEqual({code:'unknown',retryable:false});
    expect(publicPreparationFailure(new Error('private-key authentication rate_limit_exceeded'))).toEqual({code:'unknown',retryable:false});
    expect(publicPreparationFailure(new DOMException('private-prompt','AbortError'))).toEqual({code:'cancelled',retryable:false});
    expect(publicPreparationFailure(new DOMException('private-prompt','TimeoutError'))).toEqual({code:'provider_unavailable',retryable:true});
    for(const code of ['invalid_visual','voice_unavailable','safety_unavailable'] as const)expect(publicPreparationFailure(preparationError(new Error('Fixed local message.'),code,false))).toEqual({code,retryable:false});
  });
});
