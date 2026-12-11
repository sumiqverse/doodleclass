import type {SimulationResult} from '@living-canvas/protocol';
import {IntentSafetyError,reviewDecision} from '../../../../../packages/teacher/src/intent-policy';

const deny=():never=>{const error=new IntentSafetyError(reviewDecision(),'simulation-frame');error.message='This experiment changed its approved wording or units. Reset it for a safety review.';throw error;};
/** Only standalone finite numeric tokens are slots. H2O, CO2 and point2 are words. */
function numericParts(text:string):string[]{
  const parts:string[]=[];let end=0;
  // Subscripts and exponents belong to the surrounding formula/identifier.
  // Keep the entire annotated term fixed, including nested/spaced KaTeX braces.
  const annotations:boolean[]=[];let annotated=false,depth=0,awaitingAtom=false;
  for(let index=0;index<text.length;index++){
    const character=text[index];
    if(character==='_'||character==='^'){annotated=true;awaitingAtom=true;}
    if(annotated&&character==='{')depth++;
    if(annotated&&depth===0&&!awaitingAtom&&/\s/.test(character))annotated=false;
    if(character!=='_'&&character!=='^'&&!/\s/.test(character))awaitingAtom=false;
    annotations[index]=annotated;
    if(annotated&&character==='}')depth=Math.max(0,depth-1);
  }
  const tokens=/(?<![\p{L}\p{M}\p{N}_.+^/-])[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?(?![\p{L}\p{M}\p{N}_.+^/-])/gu;
  for(const match of text.matchAll(tokens)){
    if(annotations[match.index])continue;
    if(!Number.isFinite(Number(match[0])))deny();
    parts.push(text.slice(end,match.index));end=match.index+match[0].length;
  }
  parts.push(text.slice(end));return parts;
}
function sameWording(before:string,after:string):void{
  const left=numericParts(before),right=numericParts(after);
  if(left.length!==right.length||left.some((part,index)=>part!==right[index]))deny();
}
/** A narrow prerequisite to generic derive, never an approval on its own. */
export function assertNumericFrameContinuation(previous:SimulationResult,next:SimulationResult):void{
  const before=new Map(previous.entities.map(entity=>[entity.id,entity]));
  if(before.size!==previous.entities.length||new Set(next.entities.map(entity=>entity.id)).size!==next.entities.length)deny();
  for(const entity of next.entities){
    const prior=before.get(entity.id);
    for(const key of ['text','label','semanticRole'] as const){
      const value=entity[key],old=prior?.[key];
      if(value===undefined){if(old!==undefined)deny();continue;}
      if(old===undefined){deny();continue;}
      if(prior?.kind!==entity.kind)deny();
      if(key==='semanticRole'){if(value!==old)deny();}else sameWording(old,value);
    }
  }
  const left=previous.measurements??{},right=next.measurements??{};
  if(Object.keys(left).length!==Object.keys(right).length)deny();
  for(const [key,value] of Object.entries(right)){
    if(!Object.hasOwn(left,key)||typeof value!==typeof left[key])deny();
    if(typeof value==='string')sameWording(left[key] as string,value);
    else if(!Number.isFinite(value)||!Number.isFinite(left[key]))deny();
  }
}
