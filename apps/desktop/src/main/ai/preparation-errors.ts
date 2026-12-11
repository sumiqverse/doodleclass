export type PreparationFailureCode='rate_limited'|'quota_exhausted'|'authentication'|'model_unavailable'|'provider_unavailable'|'invalid_visual'|'voice_unavailable'|'safety_unavailable'|'cancelled'|'unknown';
export type PublicPreparationFailure={code:PreparationFailureCode;retryable:boolean;retryAfterSeconds?:number};
// Only locally classified errors enter this registry. No remote prose or payload
// is retained, and arbitrary objects cannot impersonate a public failure.
const failures=new WeakMap<Error,Readonly<PublicPreparationFailure>>();
export function preparationError<T extends Error>(error:T,code:PreparationFailureCode,retryable:boolean,retryAfterSeconds?:number):T{
  failures.set(error,Object.freeze({code,retryable,...(typeof retryAfterSeconds==='number'&&Number.isInteger(retryAfterSeconds)&&retryAfterSeconds>=0&&retryAfterSeconds<=86_400?{retryAfterSeconds}:{})}));
  return error;
}
/** Retry-After accepts delta seconds or an HTTP date, never arbitrary prose. */
export function retryAfterSeconds(headers:Headers,now=Date.now()):number|undefined{
  const value=headers.get('retry-after')?.trim();if(!value||value.length>128)return undefined;
  if(/^\d+$/.test(value)){const seconds=Number(value);return Number.isFinite(seconds)?Math.min(seconds,86_400):undefined;}
  if(!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value))return undefined;
  const milliseconds=Date.parse(value)-now;
  return Number.isFinite(milliseconds)&&milliseconds>=0?Math.min(Math.ceil(milliseconds/1000),86_400):undefined;
}
export function publicPreparationFailure(error:unknown):PublicPreparationFailure{
  if(error instanceof Error){
    const known=failures.get(error);if(known)return {...known};
    if(error.name==='AbortError')return {code:'cancelled',retryable:false};
    if(error.name==='TimeoutError')return {code:'provider_unavailable',retryable:true};
  }
  return {code:'unknown',retryable:false};
}
