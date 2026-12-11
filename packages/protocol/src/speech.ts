import {z} from 'zod';
import {gnaniVoiceSettingsSchema} from './gnani-speech';
export const voiceSettingsSchema=z.object({
  provider:z.enum(['local','gnani']).default('local'),
  voiceId:z.string().max(160).regex(/^[\w-]*$/).default(''),voiceName:z.string().max(160).default(''),
  modelId:z.string().max(80).default('default'),
  stability:z.number().finite().min(0).max(1).default(.5),similarityBoost:z.number().finite().min(0).max(1).default(.75),style:z.number().finite().min(0).max(1).default(0),
  gnani:gnaniVoiceSettingsSchema.optional(),
}).strict();
export type VoiceSettings=z.infer<typeof voiceSettingsSchema>;
export type VoiceConfiguration=VoiceSettings&{hasKey:boolean;hasGnaniKey?:boolean;revision:number};
export const speechJobSchema=z.object({requestId:z.string().min(1).max(160).regex(/^[\w:.-]+$/),purpose:z.enum(['lesson','preview'])}).strict();
export type SpeechJob=z.infer<typeof speechJobSchema>;
export const VOICE_PREVIEW_TEXT='Let us explore this together. We will take it one step at a time, and you can ask a question whenever you need.';
