import {useEffect,useState} from 'react';
import {DEFAULT_LEARNING_PREFERENCES,type LearningPreferences} from '@living-canvas/protocol';
import {bridge} from '../bridge';

export default function LearningSettings({desktop}:{desktop:boolean}){
 const [value,setValue]=useState<LearningPreferences>({...DEFAULT_LEARNING_PREFERENCES});
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 useEffect(()=>{
  let active=true;
  if(!desktop||typeof bridge.getLearningPreferences!=='function'){setLoading(false);return;}
  void bridge.getLearningPreferences().then(next=>{if(active)setValue(next);}).catch(error=>{if(active)setError(error instanceof Error?error.message:'Learning preferences could not load.');}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[desktop]);
 const change=(key:keyof LearningPreferences,next:string)=>{setValue(prior=>({...prior,[key]:next}));setSaved(false);};
 const save=async()=>{
  if(saving||loading||!desktop)return;setSaving(true);setSaved(false);setError('');
  try{await bridge.setLearningPreferences(value);setSaved(true);}
  catch(error){setError(error instanceof Error?error.message:'Learning preferences could not be saved.');}
  finally{setSaving(false);}
 };
 return <section className="learning-settings" aria-label="Learning preferences">
  <h3>How you like to learn</h3><p>Set the starting point for new lessons. Detailed explanations remain the default at every pace.</p>
  <div className="learning-preference-fields">
   <label>Starting level<select aria-label="Starting level" value={value.level} disabled={loading||saving||!desktop} onChange={event=>change('level',event.target.value)}><option value="auto">Let the teacher adapt</option><option value="beginner">Build from the basics</option><option value="intermediate">Some prior knowledge</option><option value="advanced">Advanced</option></select></label>
   <label>Teaching pace<select aria-label="Teaching pace" value={value.pace} disabled={loading||saving||!desktop} onChange={event=>change('pace',event.target.value)}><option value="steady">Steady</option><option value="step-by-step">Smaller steps</option></select></label>
   <label>Explanation depth<select aria-label="Explanation depth" value={value.depth} disabled={loading||saving||!desktop} onChange={event=>change('depth',event.target.value)}><option value="detailed">Detailed</option><option value="extra-depth">Extra depth and examples</option></select></label>
  </div>
  <button className="button secondary compact" disabled={loading||saving||!desktop} onClick={()=>void save()}>{saving?'Saving preferences…':'Save learning preferences'}</button>
  {saved&&<p role="status">Saved for new lessons. Existing lessons keep their learning settings.</p>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
