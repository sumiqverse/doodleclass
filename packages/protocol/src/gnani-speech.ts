import {z} from 'zod';

export const GNANI_LANGUAGES=[
  {id:'auto',name:'Auto-detect'}, {id:'en-IN',name:'English'}, {id:'hi-IN',name:'Hindi'},
  {id:'hi-en',name:'Hinglish'}, {id:'ta-IN',name:'Tamil'}, {id:'te-IN',name:'Telugu'},
  {id:'kn-IN',name:'Kannada'}, {id:'ml-IN',name:'Malayalam'}, {id:'mr-IN',name:'Marathi'},
  {id:'pa-IN',name:'Punjabi'}, {id:'bn-IN',name:'Bengali'}, {id:'gu-IN',name:'Gujarati'},
] as const;
export const gnaniVoiceSettingsSchema=z.object({
  modelId:z.enum(['timbre-v3.0','timbre-v2.5']).default('timbre-v3.0'),
  voiceId:z.string().min(1).max(80).regex(/^[A-Za-z]+$/).default('Shivani'),
  language:z.enum(GNANI_LANGUAGES.map(value=>value.id)).default('auto'),
}).strict();
export type GnaniVoiceSettings=z.infer<typeof gnaniVoiceSettingsSchema>;
export const GNANI_DEFAULTS:GnaniVoiceSettings=gnaniVoiceSettingsSchema.parse({});

// Versioned supported voices, not an invented account-catalog endpoint.
// Source: https://docs.gnani.ai/api/TTS/available-voices (verified 2026-11-10).
const v3=['Shivani','Lakshmi','Kalpana','Chetana','Vasudha','Riyaa','Tarika','Avinash','Shubham','Prakash','Devansh','Yashraj','Harshad'];
const v25:Record<string,string[]>={
  'en-IN':['Kaveri','Trupti','Devika','Pranav','Shlok','Girish'],
  'hi-IN':['Nalini','Bhavna','Yashvi','Urmila','Jwala','Chitra','Ambuja','Deepak','Roopesh','Vikrant','Hemraj','Jalaj','Omkar'],
  'hi-en':['Poorvi'],'ta-IN':['Asmita','Trisha','Brinda','Vedika','Noopur'],
  'te-IN':['Suhana','Lehara','Lavanya','Yukti','Varuni'],'kn-IN':['Saanvi','Kavin'],
  'ml-IN':['Reshma','Riyaan'],'mr-IN':['Zahira','Ishaan'],'bn-IN':['Kirra','Dhruva'],
  'gu-IN':['Falak','Veera'],'pa-IN':['Mehuli','Zayan'],
};
export function gnaniVoices(settings:Pick<GnaniVoiceSettings,'modelId'|'language'>):string[]{
  // Hinglish has a dedicated v2.5 voice; v3 mixed-language speech uses auto.
  if(settings.modelId==='timbre-v3.0')return settings.language==='hi-en'?[]:[...v3];
  return settings.language==='auto'?Object.values(v25).flat():[...(v25[settings.language]??[])];
}
export function validateGnaniVoice(value:unknown):GnaniVoiceSettings{
  const settings=gnaniVoiceSettingsSchema.parse(value);
  if(!gnaniVoices(settings).includes(settings.voiceId))throw new Error('Choose a Gnani voice supported by this model and language.');
  return settings;
}
