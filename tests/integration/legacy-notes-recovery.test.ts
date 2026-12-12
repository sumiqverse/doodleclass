import {afterEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {LessonSession,StudyNotesDocument} from '@living-canvas/protocol';
import {SafetyGuardian} from '../../apps/desktop/src/main/safety/guardian';
import {NotesRepository} from '../../apps/desktop/src/main/notes/notes-repository';
import {NotesCoordinator} from '../../apps/desktop/src/main/notes/notes-coordinator';
import {LessonNotesService} from '../../apps/desktop/src/main/notes/notes-service';
import {notesFixture} from '../fixtures/lesson-notes';
const roots:string[]=[];
afterEach(async()=>{for(const root of roots.splice(0))await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});});
const allowed={decision:'ALLOW',category:'SCIENCE_EDUCATION',confidence:1,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null};
const originalPdf=Buffer.from('%PDF-1.7\n% original legacy PDF\n%%EOF\n'),freshPdf=Buffer.from('%PDF-1.7\n% fresh from approved lesson\n%%EOF\n');
async function fixture(){
 await mkdir('.test-tmp',{recursive:true});const root=await mkdtemp(join(process.cwd(),'.test-tmp','atlas-notes-recover-'));roots.push(root);
 const values=new Map<string,string>(),preferences={getPreference:(key:string)=>values.get(key),setPreference:(key:string,value:string)=>{values.set(key,value);}};
 const options={secret:new Uint8Array(32).fill(27),preferences,classify:async()=>allowed};
 const current=new SafetyGuardian(options),old=new SafetyGuardian({...options,policy:{...current.policy,version:'legacy-fixture-policy'}});
 const legacy=notesFixture();await old.inspect(legacy,'saved-content');await new NotesRepository({rootDirectory:root,preferences,safety:old}).save(legacy,originalPdf);
 const session:LessonSession={id:legacy.sessionId,title:'Earth',topic:'Earth',createdAt:legacy.createdAt,updatedAt:legacy.createdAt,messages:[{id:'heard',role:'tutor',text:'Earth follows its yearly orbit around the Sun.',createdAt:legacy.createdAt}],beats:[],scene:[],controls:{}};
 const repository=new NotesRepository({rootDirectory:root,preferences,safety:current}),complete=vi.fn(async()=>{throw new Error('No AI request permitted');});
 const coordinator=new NotesCoordinator({sessions:{load:()=>session},safety:current,provider:{complete},model:()=>undefined});
 const renderer={render:vi.fn(async(_document:StudyNotesDocument)=>freshPdf),open:async()=>{},dispose:()=>{}};
 const service=new LessonNotesService({sessions:{load:()=>session},safety:current,coordinator,pdf:renderer,repository});
 const directory=join(root,createHash('sha256').update(session.id).digest('hex'));
 return {root,values,preferences,current,session,legacy,repository,service,renderer,complete,directory,options};
}
describe('explicit rebuilding of unverifiable legacy notes',()=>{
 it.each(['json','pdf','signature'] as const)('keeps %s-tampered original artifacts withheld and creates a distinct approved offline copy',async tamper=>{
  const f=await fixture(),jsonPath=join(f.directory,f.legacy.id+'.json'),pdfPath=join(f.directory,f.legacy.id+'.pdf');
  if(tamper==='json')await writeFile(jsonPath,JSON.stringify({...f.legacy,content:{...f.legacy.content,overview:'UNTRUSTED_LEGACY_EDIT'}}));
  if(tamper==='pdf')await writeFile(pdfPath,Buffer.from('%PDF-1.7\n% UNTRUSTED_LEGACY_EDIT\n%%EOF\n'));
  if(tamper==='signature')for(const [key,value] of f.values)if(key.startsWith('safety:'))f.values.set(key,JSON.stringify({...JSON.parse(value),signature:'0'.repeat(64)}));
  const beforeJson=await readFile(jsonPath),beforePdf=await readFile(pdfPath);
  await expect(f.repository.pdfBytes(f.session.id,f.legacy.id)).rejects.toThrow();
  await f.current.inspect(f.session,'saved-content');
  const recovered=await f.service.recoverLegacy(f.session.id);
  expect(recovered.id).not.toBe(f.legacy.id);expect(recovered.providerId).toBe('local');
  const rendered=f.renderer.render.mock.calls[0]![0];expect(JSON.stringify(rendered)).toContain('Earth follows its yearly orbit around the Sun.');expect(JSON.stringify(rendered)).not.toContain('UNTRUSTED_LEGACY_EDIT');
  expect(await readFile(jsonPath)).toEqual(beforeJson);expect(await readFile(pdfPath)).toEqual(beforePdf);
  await expect(f.repository.pdfBytes(f.session.id,f.legacy.id)).rejects.toThrow();
  const offline=new NotesRepository({rootDirectory:f.root,preferences:f.preferences,safety:new SafetyGuardian({...f.options,classify:async()=>{throw new Error('offline');}})});
  expect(Buffer.from(await offline.pdfBytes(f.session.id,recovered.id))).toEqual(freshPdf);
  expect(f.complete).not.toHaveBeenCalled();
 });
 it('requires authentic current approval of the lesson before rebuilding',async()=>{
  const f=await fixture();await expect(f.service.recoverLegacy(f.session.id)).rejects.toThrow(/review/i);
  expect(f.renderer.render).not.toHaveBeenCalled();expect((await f.repository.history({sessionId:f.session.id})).records).toEqual([]);expect(f.complete).not.toHaveBeenCalled();
 });
});
