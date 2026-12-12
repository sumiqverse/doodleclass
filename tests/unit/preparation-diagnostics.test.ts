import {expect,it} from 'vitest';
import {PreparationDiagnostics} from '../../apps/desktop/src/main/ai/preparation-diagnostics';
it('records bounded stage durations while excluding learner text and credentials',()=>{
 let now=100;const diagnostics=new PreparationDiagnostics(()=>now,2);
 const first=diagnostics.start({providerId:'groq',modelId:'model-one',requestId:'first',apiKey:'never-log',prompt:'private question'} as any);
 now=130;first.stage('generating');now=180;first.stage('reviewing-answer');now=200;first.finish('completed');
 diagnostics.start({providerId:'groq',modelId:'model-one',requestId:'second'}).finish('failed');
 diagnostics.start({providerId:'gemini',modelId:'model-two',requestId:'third'}).finish('partial');
 const records=diagnostics.snapshot();expect(records).toHaveLength(2);expect(records.map(r=>r.requestId)).toEqual(['second','third']);
 expect(JSON.stringify(records)).not.toMatch(/never-log|private question|apiKey|prompt/);
 const isolated=new PreparationDiagnostics(()=>now);const trace=isolated.start({providerId:'groq',modelId:'model',requestId:'timed'});now=250;trace.stage('generating');now=300;trace.finish('completed');
 expect(isolated.snapshot()[0].stages).toEqual([{stage:'checking-request',durationMs:50},{stage:'generating',durationMs:50}]);
});

it('finishes an abort-bound trace once and excludes subsequent stages',()=>{let now=10;const diagnostics=new PreparationDiagnostics(()=>now),controller=new AbortController();const trace=diagnostics.start({providerId:'chatgpt',modelId:'model',requestId:'cancelled'},now,controller.signal);now=45;controller.abort();trace.stage('generating');trace.finish('failed');expect(diagnostics.snapshot()).toMatchObject([{outcome:'cancelled',durationMs:35,stages:[{stage:'checking-request',durationMs:35}]}]);});
