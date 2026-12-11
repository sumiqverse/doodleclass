import { afterEach, describe, expect, it } from 'vitest';
import { SpeechProvider } from '../../../apps/desktop/src/main/voice/speech-provider';
import type { JobContext } from '../src/contracts';

const services: SpeechProvider[] = [];
afterEach(() => { for (const service of services.splice(0)) service.dispose(); });
function fixture() {
  const recognitions: Array<{signal?: AbortSignal; resolve: (text: string) => void}> = [];
  let narrationSignal: AbortSignal | undefined;
  let narrationResolve!: (audio: {samples: Float32Array; sampleRate: number}) => void;
  const provider = new SpeechProvider({
    local: {
      status: async () => ({recognitionReady: true, synthesisReady: true}),
      transcribe: async (_audio: ArrayBuffer, context?: JobContext) => new Promise<string>(resolve => {recognitions.push({signal: context?.signal, resolve});}),
      synthesize: async (_text: string, context?: JobContext) => new Promise(resolve => {narrationSignal = context?.signal; narrationResolve = resolve;}),
      installModel: async () => ({recognitionReady: true, synthesisReady: true}), cancel() {}, dispose() {},
    },
    preferences: {getPreference: () => undefined, setPreference() {}},
  });
  services.push(provider);
  return {provider, recognitions, narration: () => narrationSignal, finishNarration: () => narrationResolve({samples: new Float32Array(1), sampleRate: 24000})};
}

describe('recognition cancellation remains independent of narration', () => {
  it('aborts only the requested recognition and drops a late result even when inference ignores abort', async () => {
    const {provider, recognitions, narration, finishNarration} = fixture();
    const speech = provider.synthesize('Explain gravity.', {requestId: 'lesson', purpose: 'lesson'});
    const first = provider.transcribe(new ArrayBuffer(0), {requestId: 'capture-one'});
    const rejected = expect(first).rejects.toThrow(/cancel|abort/i);
    provider.cancelRecognition('unrelated'); expect(recognitions[0].signal?.aborted).toBe(false);
    provider.cancelRecognition('capture-one'); expect(recognitions[0].signal?.aborted).toBe(true);
    expect(narration()?.aborted).toBe(false);
    const second = provider.transcribe(new ArrayBuffer(0), {requestId: 'capture-two'});
    provider.cancelRecognition('capture-one'); expect(recognitions[1].signal?.aborted).toBe(false);
    recognitions[0].resolve('Stale transcript'); await rejected;
    recognitions[1].resolve('Current transcript'); expect(await second).toBe('Current transcript');
    finishNarration(); expect(await speech).toMatchObject({sampleRate: 24000});
  });

  it('rejects malformed or duplicate recognition IDs without dispatching extra inference', async () => {
    const {provider, recognitions} = fixture();
    const first = provider.transcribe(new ArrayBuffer(0), {requestId: 'duplicate'});
    await expect(provider.transcribe(new ArrayBuffer(0), {requestId: 'duplicate'})).rejects.toThrow(/busy|duplicate/i);
    await expect(provider.transcribe(new ArrayBuffer(0), {requestId: 'invalid request id'})).rejects.toThrow();
    expect(recognitions).toHaveLength(1);
    recognitions[0].resolve('Original'); expect(await first).toBe('Original');
  });

  it('rejects pending and new recognition after disposal while preserving legacy calls', async () => {
    const {provider, recognitions} = fixture();
    const pending = provider.transcribe(new ArrayBuffer(0)), rejected = expect(pending).rejects.toThrow(/abort|cancel|closed/i);
    provider.dispose(); expect(recognitions[0].signal?.aborted).toBe(true);
    recognitions[0].resolve('Late'); await rejected;
    await expect(provider.transcribe(new ArrayBuffer(0))).rejects.toThrow(/closed/i);
    expect(recognitions).toHaveLength(1);
  });
});
