import { z } from 'zod';
import { controlValuesSchema } from './core';
import { contractIdSchema } from './documents';

export const MAX_EXPERIMENT_OBSERVATION_BYTES = 24 * 1024;
export const experimentObservationSchema = z.object({
  artifactId: contractIdSchema,
  artifactDigest: z.string().regex(/^[a-f0-9]{64}$/),
  tick: z.number().int().min(0).max(36000),
  controls: controlValuesSchema,
  measurements: z.record(z.string().min(1).max(160), z.number().finite()).refine(value => Object.keys(value).length <= 32, 'At most 32 numeric measurements are allowed.'),
  validation: z.enum(['illustrative', 'quantitative_checked', 'unresolved']),
}).strict().superRefine((value, context) => {
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > MAX_EXPERIMENT_OBSERVATION_BYTES) context.addIssue({ code: 'custom', message: 'The experiment observation exceeds its 24 KiB context allowance.' });
});
export type ExperimentObservation = z.infer<typeof experimentObservationSchema>;
