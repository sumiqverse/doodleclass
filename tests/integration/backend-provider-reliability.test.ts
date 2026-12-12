import {describe,it,expect,vi} from 'vitest';
import {generateKeyPair,SignJWT} from 'jose';
import {ChatGPTAuth,type CredentialRecord} from '../../apps/desktop/src/main/auth/chatgpt-auth';
import {ChatGPTProvider} from '../../apps/desktop/src/main/ai/chatgpt-provider';
import {readResponseStream} from '../../apps/desktop/src/main/ai/tool-stream';
const discovery={issuer:'https://auth.openai.com',authorization_endpoint:'https://auth.openai.com/authorize',token_endpoint:'https://auth.openai.com/token',jwks_uri:'https://auth.openai.com/jwks'};
const credential=():CredentialRecord=>({issuer:discovery.issuer,subject:'student',clientId:'client',hostId:'host',accessToken:'old',refreshToken:'refresh',idToken:'old-id',scopes:['chatgpt.tokens.use.direct'],expiresAt:0});
const stream=(events:unknown[])=>new Response(events.map(event=>`data: ${JSON.stringify(event)}\n\n`).join('')).body!;
const call={id:'fc1',type:'function_call',call_id:'call1',name:'present_beat',namespace:'teaching',arguments:'{"hello":1}'};
describe('backend provider cancellation and terminal integrity',()=>{
  it.each(['discovery','token','jwks'])('aborts credential renewal during %s without saving credentials',async stage=>{
    const keys=await generateKeyPair('RS256');const idToken=await new SignJWT({}).setProtectedHeader({alg:'RS256',kid:'test'}).setIssuer(discovery.issuer).setAudience('client').setSubject('student').setIssuedAt().setExpirationTime('1h').sign(keys.privateKey);
    const current=credential(),save=vi.fn(),controller=new AbortController();let networkSignal:AbortSignal|undefined;
    const auth=new ChatGPTAuth({store:{load:()=>current,save,clear(){},getSetting:()=>undefined,setSetting(){}},openExternal:async()=>{},fetch:async(url,init)=>{
      const address=String(url),blocked=stage==='discovery'?address.endsWith('openid-configuration'):stage==='token'?address.endsWith('/token'):address.endsWith('/jwks');
      if(blocked){networkSignal=init?.signal as AbortSignal;return new Promise((_resolve,reject)=>networkSignal!.addEventListener('abort',()=>reject(networkSignal!.reason),{once:true}));}
      return Response.json(address.endsWith('openid-configuration')?discovery:{access_token:'renewed',refresh_token:'rotated',token_type:'Bearer',expires_in:3600,id_token:idToken});
    }});
    const work=auth.accessToken(controller.signal),rejected=expect(work).rejects.toThrow(/abort/i);
    await vi.waitFor(()=>expect(networkSignal).toBeDefined());controller.abort();await rejected;expect(networkSignal?.aborted).toBe(true);expect(save).not.toHaveBeenCalled();expect(auth.status().connected).toBe(true);
  });
  it('keeps a shared renewal alive for another caller when one catalog caller cancels',async()=>{
    let release!:(response:Response)=>void,networkSignal:AbortSignal|undefined;const save=vi.fn();
    const auth=new ChatGPTAuth({store:{load:credential,save,clear(){},getSetting:()=>undefined,setSetting(){}},openExternal:async()=>{},fetch:async(url,init)=>{if(String(url).endsWith('openid-configuration'))return Response.json(discovery);networkSignal=init?.signal as AbortSignal;return new Promise(resolve=>{release=resolve;});}});
    const canceled=new AbortController(),first=auth.accessToken(canceled.signal),rejected=expect(first).rejects.toThrow(/abort/i),second=auth.accessToken();
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));canceled.abort();await rejected;expect(networkSignal?.aborted).toBe(false);
    release(Response.json({access_token:'renewed',refresh_token:'rotated',token_type:'Bearer',expires_in:3600}));expect(await second).toBe('renewed');expect(save).toHaveBeenCalledTimes(1);
  });
  it('propagates a catalog deadline through authorization and skips the model request after cancellation',async()=>{
    const controller=new AbortController();let authSignal:AbortSignal|undefined;const fetcher=vi.fn();
    const provider=new ChatGPTProvider({accessToken:async(signal?:AbortSignal)=>{authSignal=signal;return new Promise((_resolve,reject)=>signal?.addEventListener('abort',()=>reject(signal.reason),{once:true}));}},fetcher);
    const work=provider.listModels(controller.signal),rejected=expect(work).rejects.toThrow(/abort/i);await vi.waitFor(()=>expect(authSignal).toBeDefined());controller.abort();await rejected;expect(authSignal?.aborted).toBe(true);expect(fetcher).not.toHaveBeenCalled();
  });
  it('propagates catalog cancellation into the model fetch',async()=>{
    let networkSignal:AbortSignal|undefined;const controller=new AbortController();
    const provider=new ChatGPTProvider({accessToken:async()=> 'token'},async(_url,init)=>{networkSignal=init?.signal as AbortSignal;return new Promise((_resolve,reject)=>networkSignal!.addEventListener('abort',()=>reject(networkSignal!.reason),{once:true}));});
    const work=provider.listModels(controller.signal),rejected=expect(work).rejects.toThrow(/abort/i);await vi.waitFor(()=>expect(networkSignal).toBeDefined());controller.abort();await rejected;expect(networkSignal?.aborted).toBe(true);
  });
  it.each([{output:[]},{output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'No tool call.'}]}]}])('rejects streamed calls omitted from canonical terminal output $output',async({output})=>{
    await expect(readResponseStream(stream([{type:'response.output_item.done',item:call},{type:'response.completed',response:{output}}]),new AbortController().signal)).rejects.toThrow(/conflict|canonical|terminal/i);
  });
  it('rejects calls after terminal completion and duplicate terminal events',async()=>{
    for(const tail of [{type:'response.output_item.done',item:call},{type:'response.completed',response:{output:[call]}}])await expect(readResponseStream(stream([{type:'response.completed',response:{output:[]} },tail]),new AbortController().signal)).rejects.toThrow(/terminal|completed/i);
  });
});

describe('terminal tool membership with malformed output',()=>{
  it.each([{output:undefined},{output:null},{output:{}},{output:'not-an-array'}])('rejects streamed calls when completed output is $output',async({output})=>{await expect(readResponseStream(stream([{type:'response.output_item.done',item:call},{type:'response.completed',response:{output}}]),new AbortController().signal)).rejects.toThrow(/canonical|terminal|complete/i);});
  it('preserves no-tool completion compatibility when no canonical output is supplied',async()=>{const result=await readResponseStream(stream([{type:'response.completed',response:{status:'completed'}}]),new AbortController().signal);expect(result.calls).toEqual([]);expect(result.output).toEqual([]);});
});

describe('ChatGPT ignored cancellation transport',()=>{
  it('settles an aborted generation even when fetch ignores AbortSignal',async()=>{
    const controller=new AbortController();let started=false;const provider=new ChatGPTProvider({accessToken:async()=> 'token'},async()=>{started=true;return new Promise(()=>{});});
    const work=provider.complete({model:'fixture',instructions:'Teach',input:[],tools:[]},controller.signal);await vi.waitFor(()=>expect(started).toBe(true));
    const rejected=expect(Promise.race([work,new Promise((_resolve,reject)=>setTimeout(()=>reject(new Error('transport remained stuck')),100))])).rejects.toThrow(/abort|cancel/i);controller.abort();await rejected;
  });
});
