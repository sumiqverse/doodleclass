import {z} from 'zod';

const levels=['auto','beginner','intermediate','advanced'] as const;
const paces=['steady','step-by-step'] as const;
const depths=['detailed','extra-depth'] as const;

/** Only controlled learning choices may receive app-owned safety provenance. */
export const LEARNING_PREFERENCE_WORDS=Object.freeze([...levels,...paces,...depths]);
export const learningPreferencesSchema=z.object({
  level:z.enum(levels).default('auto'),
  pace:z.enum(paces).default('steady'),
  depth:z.enum(depths).default('detailed'),
}).strict();
export type LearningPreferences=z.infer<typeof learningPreferencesSchema>;
export const DEFAULT_LEARNING_PREFERENCES:Readonly<LearningPreferences>=Object.freeze(learningPreferencesSchema.parse({}));
