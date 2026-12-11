import type { ProviderId } from '@living-canvas/protocol';
type Stage = 'checking-request' | 'reviewing-request' | 'finding-material' | 'generating' | 'reviewing-answer' | 'validating-visual' | 'repairing';
type Outcome = 'completed' | 'partial' | 'failed' | 'cancelled';
type Metadata = { providerId: ProviderId; modelId: string; requestId: string };
type RecordEntry = Metadata & { stages: Array<{ stage: Stage; durationMs: number }>; outcome: Outcome; durationMs: number };
export class PreparationDiagnostics {
  private records: RecordEntry[] = [];
  constructor(private readonly now: () => number = () => performance.now(), private readonly limit = 64) {}
  snapshot(): RecordEntry[] { return structuredClone(this.records); }
  start(metadata: Metadata, startedAt = this.now(), signal?: AbortSignal) {
    const meta = { providerId: metadata.providerId, modelId: /^[\w./:-]{1,160}$/.test(metadata.modelId) ? metadata.modelId : 'unknown', requestId: metadata.requestId.slice(0,160) };
    const stages: RecordEntry['stages'] = []; let last = startedAt, current: Stage = 'checking-request', done = false;
    const mark = (stage: Stage) => { if(done)return;const time=this.now();stages.push({stage:current,durationMs:Math.max(0,time-last)});last=time;current=stage; };
    const finish = (outcome: Outcome) => {if(done)return;mark(current);done=true;signal?.removeEventListener('abort',abort);this.records.push({...meta,stages:stages.slice(-128),outcome,durationMs:Math.max(0,this.now()-startedAt)});this.records=this.records.slice(-Math.max(1,Math.min(256,this.limit)));};
    const abort = () => finish('cancelled');
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    return {stage:mark,finish};
  }
}
export const preparationDiagnostics = new PreparationDiagnostics();

export type PreparationTrace=ReturnType<PreparationDiagnostics['start']>;
