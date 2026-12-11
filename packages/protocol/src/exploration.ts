import { z } from 'zod';
import { contractIdSchema } from './documents';
export const visualExplorationSnapshotSchema = z.object({
  version: z.literal(1), beatId: contractIdSchema, elapsedMs: z.number().finite().min(0).max(691200060000),
  rate: z.union([z.literal(0.5), z.literal(1), z.literal(1.5), z.literal(2)]), loop: z.boolean(),
}).strict();
export type VisualExplorationSnapshot = z.infer<typeof visualExplorationSnapshotSchema>;
