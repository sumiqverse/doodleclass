import {afterEach,describe,it,expect} from 'vitest';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {NotesRepository} from '../../apps/desktop/src/main/notes/notes-repository';
import {notesFixture} from '../fixtures/lesson-notes';
import {safetyGateFixture} from '../fixtures/safety-gate';

const roots:string[]=[];
afterEach(async()=>{for(const root of roots.splice(0))if(resolve(root).startsWith(resolve(tmpdir())+sep))await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:50});});
const pdf=Buffer.from('%PDF-1.7\n% history fixture\n%%EOF\n');
async function setup(safety?:ReturnType<typeof safetyGateFixture>['gate']){
 const rootDirectory=await mkdtemp(join(tmpdir(),'atlas-notes-history-'));roots.push(rootDirectory);const values=new Map<string,string>();
 const preferences={getPreference:(key:string)=>values.get(key),setPreference:(key:string,value:string)=>{values.set(key,value);}};
 return {repository:new NotesRepository({rootDirectory,preferences,safety}),rootDirectory,preferences,values};
}
describe('verified saved notes history',()=>{
 it('discovers legacy UUID copies on restart and pages by creation time rather than save order',async()=>{
  const {repository,rootDirectory,preferences}=await setup();
  const versions=[];
  for(const day of [3,5,1,4,2]){
   const document={...notesFixture(),id:randomUUID(),createdAt:`2026-10-0${day}T12:00:00.000Z`,content:{...notesFixture().content,title:`Notes day ${day}`}};
   versions.push(await repository.save(document,pdf));
  }
  const reopened=new NotesRepository({rootDirectory,preferences}),first=await reopened.history({sessionId:'lesson-1',limit:2});
  expect(first.records.map(record=>record.title)).toEqual(['Notes day 5','Notes day 4']);expect(first.records.every(record=>!('path'in record))).toBe(true);expect(first.nextCursor).toBeTruthy();
  const second=await reopened.history({sessionId:'lesson-1',limit:2,before:first.nextCursor});
  expect(second.records.map(record=>record.title)).toEqual(['Notes day 3','Notes day 2']);
  const third=await reopened.history({sessionId:'lesson-1',limit:2,before:second.nextCursor});
  expect(third.records.map(record=>record.title)).toEqual(['Notes day 1']);expect(third.nextCursor).toBeUndefined();
  for(const version of versions)expect(Buffer.from(await reopened.pdfBytes(version.sessionId,version.id))).toEqual(pdf);
 });
 it('skips malformed, cross-session and corrupt copies while preserving their files',async()=>{
  const {repository,rootDirectory}=await setup();const good=await repository.save(notesFixture(),pdf);
  const directory=join(rootDirectory,createHash('sha256').update('lesson-1').digest('hex'));
  const malformed=randomUUID(),foreign=randomUUID(),corrupt=randomUUID();
  await writeFile(join(directory,malformed+'.json'),'{bad');
  await writeFile(join(directory,foreign+'.json'),JSON.stringify({...notesFixture(),id:foreign,sessionId:'another-lesson'}));
  await writeFile(join(directory,foreign+'.pdf'),pdf);
  await writeFile(join(directory,corrupt+'.json'),JSON.stringify({...notesFixture(),id:corrupt}));
  await writeFile(join(directory,corrupt+'.pdf'),'not a PDF');
  await writeFile(join(directory,'outside.json'),'not a UUID');
  const result=await repository.history({sessionId:'lesson-1'});
  expect(result.records.map(record=>record.id)).toEqual([good.id]);expect(result.skipped).toBe(3);
  expect(await readFile(join(directory,malformed+'.json'),'utf8')).toBe('{bad');expect(await readFile(join(directory,corrupt+'.pdf'),'utf8')).toBe('not a PDF');
 });
 it('never returns unreviewed titles or changed artifacts and never invokes semantic review',async()=>{
  const f=safetyGateFixture(),{repository,rootDirectory,preferences}=await setup(f.gate);
  const document=notesFixture();f.allow(document);await repository.save(document,pdf);
  const unapproved={...document,id:randomUUID(),content:{...document.content,title:'UNREVIEWED_TITLE'}};
  const directory=join(rootDirectory,createHash('sha256').update('lesson-1').digest('hex'));
  await writeFile(join(directory,unapproved.id+'.json'),JSON.stringify(unapproved));await writeFile(join(directory,unapproved.id+'.pdf'),pdf);
  const result=await new NotesRepository({rootDirectory,preferences,safety:f.gate}).history({sessionId:'lesson-1'});
  expect(result.records.map(record=>record.id)).toEqual([document.id]);expect(result.skipped).toBe(1);expect(JSON.stringify(result)).not.toContain('UNREVIEWED_TITLE');
  await writeFile(join(directory,document.id+'.pdf'),Buffer.from('%PDF-1.7\n% changed bytes\n%%EOF\n'));
  const changed=await repository.history({sessionId:'lesson-1'});expect(changed.records).toEqual([]);expect(changed.skipped).toBe(2);
  expect(f.gate.inspect).not.toHaveBeenCalled();expect(f.gate.authorize).not.toHaveBeenCalled();
 });
 it('bounds page sizes and rejects malformed, path-shaped and cross-session cursor targets',async()=>{
  const {repository}=await setup();expect(await repository.history({sessionId:'no-notes'})).toEqual({records:[],skipped:0});
  for(let index=0;index<23;index++)await repository.save({...notesFixture(),id:randomUUID(),createdAt:new Date(Date.UTC(2026,9,1,0,index)).toISOString()},pdf);
  const page=await repository.history({sessionId:'lesson-1',limit:20});expect(page.records).toHaveLength(20);expect(page.nextCursor).toBeTruthy();
  await expect(repository.history({sessionId:'another-lesson',before:page.nextCursor})).rejects.toThrow(/history|position/i);
  await expect(repository.history({sessionId:'lesson-1',before:'../outside'})).rejects.toThrow(/history|position/i);
  await expect(repository.history({sessionId:'../outside'})).rejects.toThrow();
  await expect(repository.history({sessionId:'lesson-1',limit:21})).rejects.toThrow();
 });
});
