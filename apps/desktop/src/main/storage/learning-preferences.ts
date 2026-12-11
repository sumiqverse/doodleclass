import {learningPreferencesSchema,type LearningPreferences} from '@living-canvas/protocol';

type PreferenceReader={getPreference(key:string):string|undefined};
type PreferenceWriter={setPreference(key:string,value:string):void};

/** Unconfigured or corrupt global settings never rewrite existing lessons. */
export function readLearningPreferences(store:PreferenceReader):LearningPreferences|undefined{
  const raw=store.getPreference('learningPreferences');if(raw===undefined)return;
  try{return learningPreferencesSchema.parse(JSON.parse(raw));}catch{return;}
}
export function writeLearningPreferences(store:PreferenceWriter,input:LearningPreferences):void{
  const preferences=learningPreferencesSchema.parse(input);
  store.setPreference('learningPreferences',JSON.stringify(preferences));
}
