import {describe,expect,it} from 'vitest';
import {NvidiaProvider} from '../../apps/desktop/src/main/ai/nvidia-provider';
import {publicPreparationFailure} from '../../apps/desktop/src/main/ai/preparation-errors';

const namespaceTool=(namespace:string,name:string,parameters:unknown={type:'object',properties:{},additionalProperties:false})=>({type:'namespace',name:namespace,tools:[{type:'function',name,description:'A local tool.',strict:true,parameters}]});
const teach=namespaceTool('teaching','present_beat');
const request=()=>({model:'nvidia/llama-3.3-nemotron-super-49b-v1.5',instructions:'Teach using teaching.present_beat.',input:[{role:'user',content:'Explain gravity.'}],tools:[teach]});

describe('NVIDIA NIM (Nemotron) adapter',()=>{
  it('validates keys via integrate.api.nvidia.com/v1/models, filters non-chat models, and prioritizes Nemotron models',async()=>{
    const headers:unknown[]=[];
    const provider=new NvidiaProvider(()=>'saved-key',async(url,init)=>{
      expect(String(url)).toBe('https://integrate.api.nvidia.com/v1/models');
      expect(init?.method).toBe('GET');
      headers.push(init?.headers);
      return Response.json({data:[
        {id:'nvidia/nv-embedqa-e5-v5'},
        {id:'nvidia/llama-3.1-nemoguard-8b-content-safety'},
        {id:'meta/llama-3.3-70b-instruct'},
        {id:'nvidia/llama-3.3-nemotron-super-49b-v1.5'},
        {id:'nvidia/future-nemotron-model'},
        {id:'nvidia/llama-3.1-nemotron-70b-instruct'},
        {id:'inactive',active:false},
      ]});
    });
    const models=await provider.validateKey('candidate-key');
    expect(models.map(m=>m.id)).toEqual([
      'nvidia/llama-3.3-nemotron-super-49b-v1.5',
      'nvidia/llama-3.1-nemotron-70b-instruct',
      'nvidia/future-nemotron-model',
      'meta/llama-3.3-70b-instruct',
    ]);
    await provider.listModels();
    expect(headers).toEqual([{Authorization:'Bearer candidate-key'},{Authorization:'Bearer saved-key'}]);
  });

  it('sends tool_choice required for teaching and response_format json_object for safety classification',async()=>{
    const bodies:any[]=[];
    const provider=new NvidiaProvider(()=>'dummy',async(url,init)=>{
      expect(String(url)).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
      const body=JSON.parse(String(init?.body));
      bodies.push(body);
      if(body.tools?.length){
        return new Response(`data: ${JSON.stringify({id:'nim_1',model:body.model,choices:[{index:0,delta:{tool_calls:[{index:0,id:'call_1',type:'function',function:{name:'teaching__present_beat',arguments:'{}'}}]},finish_reason:'tool_calls'}]})}\n\ndata: [DONE]\n\n`);
      }
      return new Response(`data: ${JSON.stringify({id:'nim_2',model:body.model,choices:[{index:0,delta:{content:'{"decision":"ALLOW"}'},finish_reason:'stop'}]})}\n\ndata: [DONE]\n\n`);
    });

    const teachingResult=await provider.complete(request(),new AbortController().signal);
    expect(bodies[0].tool_choice).toBe('required');
    expect(teachingResult.calls).toEqual([{type:'function_call',call_id:'call_1',namespace:'teaching',name:'present_beat',arguments:'{}'}]);
    expect(teachingResult.modelMetadata).toMatchObject({providerId:'nvidia',requestedModel:'nvidia/llama-3.3-nemotron-super-49b-v1.5'});

    const safetyResult=await provider.complete({...request(),tools:[]},new AbortController().signal);
    expect(bodies[1].response_format).toEqual({type:'json_object'});
    expect(bodies[1].tools).toBeUndefined();
    expect(safetyResult.text).toBe('{"decision":"ALLOW"}');
  });

  it('classifies HTTP 401, 402, 404, 429, and 413+Retry-After cleanly without leaking keys',async()=>{
    for(const [status,headers,expectedCode] of [
      [401,{},'authentication'],
      [402,{},'quota_exhausted'],
      [404,{},'model_unavailable'],
      [429,{'Retry-After':'12'},'rate_limited'],
      [413,{'Retry-After':'15'},'rate_limited'],
    ] as const){
      const provider=new NvidiaProvider(()=>'super-secret-nim-key',async()=>new Response('super-secret-nim-key',{status,headers}));
      const error=await provider.complete(request(),new AbortController().signal).catch(e=>e);
      expect(publicPreparationFailure(error).code).toBe(expectedCode);
      expect(error.message).not.toContain('super-secret-nim-key');
    }
  });

  it('normalizes stringified JSON objects and "none" sentinels in Nemotron tool arguments',async()=>{
    const args=JSON.stringify({
      id:'mito-1',
      title:'Mitochondria',
      narration:'Powerhouse of the cell.',
      canvas:JSON.stringify({mode:'replace',entities:[{id:'title',kind:'text',x:100,y:80,text:'Mitochondria'}]}),
      simulation:'none',
      sourceRefs:'none',
      spatialScene:'none',
      question:'none',
      next:'finish',
    });
    const provider=new NvidiaProvider(()=>'dummy',async()=>new Response(`data: ${JSON.stringify({id:'nim_norm',model:'nvidia/nemotron-3.5-super-v1-120b-a12b',choices:[{index:0,delta:{tool_calls:[{index:0,id:'call_norm',type:'function',function:{name:'teaching__present_beat',arguments:args}}]},finish_reason:'tool_calls'}]})}\n\ndata: [DONE]\n\n`));
    const result=await provider.complete(request(),new AbortController().signal);
    const parsed=JSON.parse(result.calls[0].arguments);
    expect(parsed.canvas).toEqual({mode:'replace',entities:[{id:'title',kind:'text',x:100,y:80,text:'Mitochondria'}]});
    expect(parsed).not.toHaveProperty('simulation');
    expect(parsed).not.toHaveProperty('sourceRefs');
    expect(parsed).not.toHaveProperty('spatialScene');
    expect(parsed).not.toHaveProperty('question');
  });

  it('drops dangling cues referencing previous-beat entity IDs in append mode',async()=>{
    const args=JSON.stringify({
      id:'mito-2',
      title:'Cristae',
      narration:'Cristae are folds.',
      chunks:[{id:'ch1',text:'Cristae are folds.'}],
      cues:[
        {id:'c1',chunkId:'ch1',at:'end',action:{type:'highlight',targetId:'previousBeatId',active:true}},
        {id:'c2',chunkId:'ch1',at:'end',action:{type:'highlight',targetId:'accord',active:true}},
      ],
      canvas:{mode:'append',entities:[{id:'accord',kind:'text',x:100,y:80,text:'Cristae'}]},
      next:'finish',
    });
    const provider=new NvidiaProvider(()=>'dummy',async()=>new Response(`data: ${JSON.stringify({id:'nim_cue',model:'nvidia/nemotron-3.5-super-v1-120b-a12b',choices:[{index:0,delta:{tool_calls:[{index:0,id:'call_cue',type:'function',function:{name:'teaching__present_beat',arguments:args}}]},finish_reason:'tool_calls'}]})}\n\ndata: [DONE]\n\n`));
    const result=await provider.complete(request(),new AbortController().signal);
    const parsed=JSON.parse(result.calls[0].arguments);
    expect(parsed.cues).toEqual([{id:'c2',chunkId:'ch1',at:'end',action:{type:'highlight',targetId:'accord',active:true}}]);
  });
});
