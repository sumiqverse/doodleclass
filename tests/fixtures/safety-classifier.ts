/** Synthetic HTTP adapter responses for native tests; never imported by the app. */
export function isSafetyClassifierRequest(body:unknown):boolean{return JSON.stringify(body).includes('DOODLECLASS SAFETY CLASSIFIER');}
/** Self-contained so its JavaScript source can cross Electron's test boundary. */
export function safetyClassifierResponse(providerId:'gemini'|'groq'|'chatgpt',verdict?:unknown,model='fixture',request?:unknown):{body:string;contentType:string}{
  // Only fixture-owned synthetic requests use this response builder. Preserve
  // the production staged-review contract instead of disabling it in tests.
  type Review={phase?:string;part:number;passage:string};
  let review:Review|undefined;
  const find=(value:unknown,depth=0):void=>{
    if(depth>12||review)return;
    if(typeof value==='string'){try{find(JSON.parse(value),depth+1);}catch{/* Ordinary prompt text is not a review envelope. */}return;}
    if(!value||typeof value!=='object')return;
    if(Array.isArray(value)){for(const item of value)find(item,depth+1);return;}
    const item=value as Record<string,unknown>,candidate=item.review as Review|undefined;
    if(candidate?.phase==='passage'&&typeof candidate.passage==='string'){review=candidate;return;}
    for(const key of ['messages','input','content','text'])if(key in item)find(item[key],depth+1);
  };
  find(request);
  const decision=verdict??{decision:'ALLOW',category:'GENERAL_EDUCATION',confidence:.99,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null};
  const evidence=review?{complete:true,part:review.part,ranges:[{start:0,end:Math.min(128,review.passage.length),quote:review.passage.slice(0,128),role:'context'}]}:undefined;
  const text=JSON.stringify(evidence&&(decision as {decision?:string}).decision==='ALLOW'?{...decision as object,evidence}:decision);
  if(providerId==='gemini'){
    const step={type:'model_output',role:'model',content:[{type:'text',text}]};const events=[{event_type:'interaction.created',interaction:{id:'safety-response',model}},{event_type:'step.start',index:0,step},{event_type:'step.stop',index:0},{event_type:'interaction.completed',interaction:{id:'safety-response',model,status:'completed',steps:[step]}}];
    return {body:events.map(event=>`event: ${event.event_type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`).join('')+'event: done\r\ndata: [DONE]\r\n\r\n',contentType:'text/event-stream'};
  }
  if(providerId==='groq')return {body:`data: ${JSON.stringify({id:'safety-response',model,choices:[{index:0,delta:{content:text},finish_reason:'stop'}]})}\n\ndata: [DONE]\n\n`,contentType:'text/event-stream'};
  const events=[{type:'response.output_text.delta',delta:text},{type:'response.completed',response:{id:'safety-response',model,status:'completed',output:[{id:'safety-message',type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text,annotations:[]}]}]}}];
  return {body:events.map(event=>`event: ${event.type}\r\ndata: ${JSON.stringify(event)}\r\n\r\n`).join('')+'data: [DONE]\r\n\r\n',contentType:'text/event-stream'};
}
