import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {voiceSettingsSchema,speechJobSchema,VOICE_PREVIEW_TEXT,GNANI_DEFAULTS,validateGnaniVoice,type GnaniVoiceSettings,type VoiceSettings,type VoiceConfiguration,type SpeechJob,type VoiceStatus} from '@living-canvas/protocol';
import type {AudioSegment,JobContext} from '../../../../../packages/voice/src/contracts';
import {segmentNarration} from '../../../../../packages/voice/src/synthesis';
import {GnaniClient} from './gnani-client';
import {assertLearnerSafe} from '../../../../../packages/teacher/src/learner-safety';
import type {SafetyGate} from '../safety/contracts';

type Local={status():Promise<VoiceStatus>;synthesize(text:string,context?:JobContext):Promise<AudioSegment|null>;transcribe(audio:ArrayBuffer,context?:JobContext):Promise<string>;installModel(id:string):Promise<VoiceStatus>;cancel():void;dispose():void};
type KeyStore={has():boolean;load():string|undefined;save(key:string):void;clear():void};
type Options={local:Local;safety?:SafetyGate;gnaniKeyStore?:KeyStore;preferences:{getPreference(key:string):string|undefined;setPreference(key:string,value:string):void};request?:typeof fetch;onStatus?:(status:VoiceStatus)=>void};

export class SpeechProvider {
  private settings:VoiceSettings=voiceSettingsSchema.parse({});private revision=0;private disposed=false;
  private localStatus:VoiceStatus={recognitionReady:false,synthesisReady:false};
  private jobs=new Map<string,AbortController>();private recognitionJobs=new Map<string,AbortController>();
  private gnaniClient:GnaniClient;private gnaniConnection?:AbortController;private gnaniCredentialEpoch=0;
  constructor(private options:Options){
    this.gnaniClient=new GnaniClient(options.request);
    try{const value=options.preferences.getPreference('speechSettings');if(value)this.settings=voiceSettingsSchema.parse(JSON.parse(value));}catch{/* Invalid preferences revert to local narration. */}
  }
  configuration():VoiceConfiguration{return {...this.settings,hasKey:false,hasGnaniKey:this.options.gnaniKeyStore?.has()??false,revision:this.revision};}
  private assertLive(){if(this.disposed)throw new Error('Voice service is closed.');}
  private snapshot():VoiceStatus{return {...this.localStatus,...(this.settings.provider==='gnani'?{synthesisEngine:'gnani' as const,synthesisReady:!!this.options.gnaniKeyStore?.has()&&!!this.settings.gnani,voiceName:this.settings.gnani?.voiceId||'Gnani AI',error:undefined}:{}),configurationRevision:this.revision};}
  handleLocalStatus(status:VoiceStatus){this.localStatus=status;if(!this.disposed)this.options.onStatus?.(this.snapshot());}
  async status(){if(this.settings.provider==='local')this.localStatus=await this.options.local.status();return this.snapshot();}
  private changed(){this.revision++;for(const job of this.jobs.values())job.abort();this.gnaniConnection?.abort();this.options.onStatus?.(this.snapshot());}
  private gnaniKey(){const key=this.options.gnaniKeyStore?.load();if(!key)throw new Error('Connect your Gnani AI API key in Teacher narration settings first.');return key;}
  async setGnaniKey(value:string,selection:GnaniVoiceSettings=this.settings.gnani??GNANI_DEFAULTS){
    this.assertLive();const key=z.string().trim().min(1).max(512).regex(/^\S+$/).parse(value),settings=validateGnaniVoice(selection),epoch=++this.gnaniCredentialEpoch;
    if(!this.options.gnaniKeyStore)throw new Error('Gnani key storage is unavailable in this app version.');
    this.gnaniConnection?.abort();const work=new AbortController();this.gnaniConnection=work;
    try{
      assertLearnerSafe(VOICE_PREVIEW_TEXT,'narration');this.options.safety?.assertApproved(VOICE_PREVIEW_TEXT,'narration');
      const audio=await this.gnaniClient.synthesize(key,{...settings,text:VOICE_PREVIEW_TEXT},work.signal);
      this.assertLive();work.signal.throwIfAborted();if(epoch!==this.gnaniCredentialEpoch)throw new Error('Gnani connection changed. Connect the intended key again.');
      if(!audio.samples.some(value=>Math.abs(value)>.00001))throw new Error('Gnani returned silent test audio. Choose another voice and reconnect.');
      const next={...this.settings,gnani:settings};
      this.options.preferences.setPreference('speechSettings',JSON.stringify(next));
      try{this.options.gnaniKeyStore.save(key);}catch(error){try{this.options.preferences.setPreference('speechSettings',JSON.stringify(this.settings));}catch{/* Preserve the existing in-memory connection. */}throw error;}
      this.settings=next;this.changed();return this.configuration();
    }finally{if(this.gnaniConnection===work)this.gnaniConnection=undefined;}
  }
  clearGnaniKey(){
    this.assertLive();this.gnaniCredentialEpoch++;this.gnaniConnection?.abort();this.options.gnaniKeyStore?.clear();
    const settings={...this.settings,provider:this.settings.provider==='gnani'?'local' as const:this.settings.provider};
    this.options.preferences.setPreference('speechSettings',JSON.stringify(settings));this.settings=settings;this.changed();return this.configuration();
  }
  async configure(value:VoiceSettings){
    if(this.disposed)throw new Error('Voice service is closed.');let settings=voiceSettingsSchema.parse(value);
    settings={...settings,...(this.settings.gnani?{gnani:this.settings.gnani}:{})};
    if(settings.provider==='gnani'){
      this.gnaniKey();settings={...this.settings,provider:'gnani',gnani:validateGnaniVoice(value.gnani??this.settings.gnani??GNANI_DEFAULTS)};
    }else settings={...this.settings,provider:'local'};
    this.options.preferences.setPreference('speechSettings',JSON.stringify(settings));this.settings=settings;this.changed();return this.configuration();
  }
  cancelSpeech(id:string){this.jobs.get(id)?.abort();}
  cancelRecognition(id:string){this.recognitionJobs.get(id)?.abort();}
  cancel(){for(const job of this.jobs.values())job.abort();for(const job of this.recognitionJobs.values())job.abort();this.gnaniConnection?.abort();this.options.local.cancel();}
  async synthesize(text:string,context:SpeechJob={requestId:randomUUID(),purpose:'lesson'}):Promise<AudioSegment|null>{
    if(this.disposed)throw new Error('Voice service is closed.');z.string().max(8000).parse(text);speechJobSchema.parse(context);
    assertLearnerSafe(context.purpose==='preview'?VOICE_PREVIEW_TEXT:text,'narration');
    const spoken=context.purpose==='preview'?VOICE_PREVIEW_TEXT:text;
    this.options.safety?.assertApproved(spoken,'narration');
    const segments=segmentNarration(spoken);for(const segment of segments)assertLearnerSafe(segment,'narration');
    if(this.jobs.has(context.requestId)||this.jobs.size>=3)throw new Error('Voice is busy. Stop the current preview or retry.');
    const work=new AbortController(),revision=this.revision,settings={...this.settings};this.jobs.set(context.requestId,work);
    const check=()=>{work.signal.throwIfAborted();if(this.disposed||revision!==this.revision)throw new Error('Voice settings changed. Retry this step.');this.options.safety?.assertApproved(spoken,'narration');};
    try{
      if(settings.provider==='local'){const audio=await this.options.local.synthesize(context.purpose==='preview'?VOICE_PREVIEW_TEXT:text,{signal:work.signal});check();return audio;}
      const key=this.gnaniKey(),parts:Float32Array[]=[];let length=0,sampleRate=24000;
      for(const segment of segments){
        check();const audio=await this.gnaniClient.synthesize(key,{...validateGnaniVoice(settings.gnani??GNANI_DEFAULTS),text:segment},work.signal);check();
        if(parts.length===0)sampleRate=audio.sampleRate;else if(audio.sampleRate!==sampleRate)throw new Error('Voice audio changed sample rate between segments. Retry this step.');
        length+=audio.samples.length;if(length>sampleRate*300)throw new Error('Narration exceeds five minutes.');parts.push(audio.samples);
      }
      if(!length)return null;
      const samples=new Float32Array(length);let offset=0;for(const part of parts){samples.set(part,offset);offset+=part.length;}return {samples,sampleRate};
    }finally{this.jobs.delete(context.requestId);}
  }
  async transcribe(audio:ArrayBuffer,context?:{requestId:string}){
    this.assertLive();
    const requestId=context?z.object({requestId:speechJobSchema.shape.requestId}).strict().parse(context).requestId:randomUUID();
    if(this.recognitionJobs.has(requestId)||[...this.recognitionJobs.values()].some(job=>!job.signal.aborted))throw new Error('Local recognition is busy');
    const work=new AbortController();this.recognitionJobs.set(requestId,work);
    try{
      const transcript=await this.options.local.transcribe(audio,{signal:work.signal});
      work.signal.throwIfAborted();this.assertLive();return transcript;
    }finally{if(this.recognitionJobs.get(requestId)===work)this.recognitionJobs.delete(requestId);}
  }
  async installModel(id:string){await this.options.local.installModel(id);return this.status();}
  dispose(){this.disposed=true;this.cancel();this.options.local.dispose();}
}
