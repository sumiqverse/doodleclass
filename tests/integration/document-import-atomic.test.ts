import {afterEach,describe,expect,it,vi} from 'vitest';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile,cp} from 'node:fs/promises';
import {join,basename,dirname} from 'node:path';
const fault=vi.hoisted(()=>({promotion:0,failAt:0,cleanupFailure:false,rollbackFailure:false,journalWriteFailure:false,pauseJournalWrite:undefined as undefined|((path:string)=>Promise<void>),afterPromotion:undefined as undefined|(()=>void)}));
vi.mock('node:fs/promises',async original=>{
 const real=await original<typeof import('node:fs/promises')>();
 const journal=(path:string)=>basename(dirname(path))==='.imports'&&(path.endsWith('.json')||path.endsWith('.json.tmp'));
 return {...real,
  writeFile:async(path:string,data:any,options:any)=>{
   if(fault.journalWriteFailure&&journal(path)){await real.writeFile(path,'{partial journal',options);throw new Error('Injected partial journal write failure');}
   return real.writeFile(path,data,options);
  },
  open:async(path:string,flags:any,...args:any[])=>{
   const handle=await real.open(path,flags,...args as []);
   if(journal(path)&&(fault.journalWriteFailure||fault.pauseJournalWrite)){
    handle.writeFile=async()=>{
     await handle.write('{partial journal');
     if(fault.pauseJournalWrite)await fault.pauseJournalWrite(path);
     throw new Error('Injected partial journal write failure');
    };
   }
   return handle;
  },
  rm:async(path:string,options:any)=>{
   if(fault.rollbackFailure&&basename(dirname(path))==='documents')throw new Error('Injected rollback removal failure');
   if(fault.cleanupFailure&&basename(dirname(path))==='.imports'&&path.endsWith('.json'))throw new Error('Injected journal cleanup failure');
   return real.rm(path,options);
  },
  rename:async(from:string,to:string)=>{
   if(basename(dirname(to))==='documents'){
    fault.promotion++;if(fault.failAt===fault.promotion)throw new Error('Injected promotion failure');
    await real.rename(from,to);fault.afterPromotion?.();return;
   }
   return real.rename(from,to);
  },
 };
});
import {DocumentService} from '../../apps/desktop/src/main/documents/document-service';
const directories:string[]=[];
afterEach(async()=>{fault.failAt=0;fault.promotion=0;fault.cleanupFailure=false;fault.rollbackFailure=false;fault.journalWriteFailure=false;fault.pauseJournalWrite=undefined;fault.afterPromotion=undefined;for(const dir of directories.splice(0))await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:50});});
async function fixture(){
 await mkdir('.test-tmp',{recursive:true});const dir=await mkdtemp(join(process.cwd(),'.test-tmp','atlas-import-atomic-'));directories.push(dir);
 const store=join(dir,'private'),service=new DocumentService({rootDirectory:store,isReferenced:()=>false});await service.initialize();
 const file=async(name:string,text:string)=>{const path=join(dir,name);await writeFile(path,text);return path;};
 const [prior]=await service.importPaths([await file('prior.txt','Previous source')]);fault.promotion=0;
 return {store,service,file,prior};
}
describe('all-or-nothing material publication',()=>{
 it('rolls back the first promoted record when the second filesystem rename fails',async()=>{
  const {store,service,file,prior}=await fixture();fault.failAt=2;
  await expect(service.importPaths([await file('one.txt','First source'),await file('two.txt','Second source')])).rejects.toThrow(/promotion failure/);
  expect(service.listDocuments()).toEqual([prior]);expect(await readdir(join(store,'documents'))).toEqual([prior.id]);
  expect(await readdir(join(store,'.staging'))).toEqual([]);fault.failAt=0;
  const reopened=new DocumentService({rootDirectory:store});await reopened.initialize();expect(reopened.listDocuments()).toEqual([prior]);
 });
 it('removes an incompletely written initial journal and leaves restart usable',async()=>{
  const {store,service,file,prior}=await fixture();fault.journalWriteFailure=true;
  await expect(service.importPaths([await file('one.txt','First source')])).rejects.toThrow(/partial journal/);
  expect(service.listDocuments()).toEqual([prior]);expect(await readdir(join(store,'.imports'))).toEqual([]);
  fault.journalWriteFailure=false;const reopened=new DocumentService({rootDirectory:store});await reopened.initialize();expect(reopened.listDocuments()).toEqual([prior]);
 });
 it('restarts from a crash snapshot taken during an unfinished initial journal write',async()=>{
  const {store,service,file,prior}=await fixture();
  let release!:()=>void,unfinishedPath:string|undefined;
  const paused=new Promise<void>(resolve=>{release=resolve;});
  fault.pauseJournalWrite=async path=>{unfinishedPath=path;await paused;};
  const pending=service.importPaths([await file('interrupted.txt','Interrupted original source')]);
  const rejected=expect(pending).rejects.toThrow(/partial journal/);
  try{
   await vi.waitFor(()=>expect(unfinishedPath).toBeTruthy());
   // Copy the live disk state without allowing the service's catch cleanup.
   const crashRoot=join(dirname(store),'crash-snapshot');
   await cp(store,crashRoot,{recursive:true});
   const reopened=new DocumentService({rootDirectory:crashRoot});
   await expect(reopened.initialize()).resolves.toBeUndefined();
   expect(reopened.listDocuments().find(record=>record.id===prior.id)).toEqual(prior);
   const interrupted=reopened.listDocuments().find(record=>record.id!==prior.id)!;
   expect(interrupted).toMatchObject({status:'failed',coverage:0,pages:[]});
   expect(await readFile(join(crashRoot,'documents',interrupted.id,'original'),'utf8')).toBe('Interrupted original source');
   expect((await readdir(join(store,'.imports'))).some(name=>name.endsWith('.json'))).toBe(false);
  }finally{release();await rejected;fault.pauseJournalWrite=undefined;}
 });
 it('retains a recovery journal if rollback removal fails and completes rollback on restart',async()=>{
  const {store,service,file,prior}=await fixture();fault.failAt=2;fault.rollbackFailure=true;
  await expect(service.importPaths([await file('one.txt','First source'),await file('two.txt','Second source')])).rejects.toThrow(/rollback removal/);
  expect(service.listDocuments()).toEqual([prior]);expect(await readdir(join(store,'.imports'))).toHaveLength(1);
  fault.failAt=0;fault.rollbackFailure=false;
  const reopened=new DocumentService({rootDirectory:store});await reopened.initialize();
  expect(reopened.listDocuments()).toEqual([prior]);expect(await readdir(join(store,'documents'))).toEqual([prior.id]);expect(await readdir(join(store,'.staging'))).toEqual([]);expect(await readdir(join(store,'.imports'))).toEqual([]);
 });
 it('checks cancellation between filesystem promotions and restores prior records',async()=>{
  const {store,service,file,prior}=await fixture();fault.afterPromotion=()=>service.cancelImport('cancel-at-commit');
  await expect(service.importPaths([await file('one.txt','First source'),await file('two.txt','Second source')],{jobId:'cancel-at-commit'})).rejects.toThrow(/cancel/i);
  expect(service.listDocuments()).toEqual([prior]);expect(await readdir(join(store,'documents'))).toEqual([prior.id]);
 });
 it('rolls back every new file when atomic SQLite publication rejects the batch',async()=>{
  const {store,file,prior}=await fixture();
  const service=new DocumentService({rootDirectory:store,publication:{isCommitted:()=>false,commit:()=>{throw new Error('Injected SQLite failure');}}} as any);await service.initialize();
  await expect(service.importPaths([await file('one.txt','First source'),await file('two.txt','Second source')])).rejects.toThrow(/SQLite failure/);
  expect(service.listDocuments()).toEqual([prior]);expect(await readdir(join(store,'documents'))).toEqual([prior.id]);
 });
 it.each([false,true])('recovers a process interruption according to the atomic database marker (committed=%s)',async committed=>{
  const {store,service,file,prior}=await fixture();
  const batch=await service.importPaths([await file('one.txt','First source'),await file('two.txt','Second source')]);
  const batchId='55555555-5555-4555-8555-555555555555';
  await mkdir(join(store,'.imports'),{recursive:true});
  for(const record of batch)await writeFile(join(store,'documents',record.id,'.import-batch'),batchId);
  // A previous document must never be rolled back even if a journal lists it.
  await writeFile(join(store,'.imports',batchId+'.json'),JSON.stringify({version:1,ids:[prior.id,...batch.map(record=>record.id)],committed:false}));
  const reopened=new DocumentService({rootDirectory:store,publication:{isCommitted:(id:string)=>id===batchId&&committed,commit:()=>{}}} as any);await reopened.initialize();
  expect(reopened.listDocuments().map(record=>record.id).sort()).toEqual((committed?[prior,...batch]:[prior]).map(record=>record.id).sort());
  expect(await readFile(join(store,'documents',prior.id,'original'),'utf8')).toBe('Previous source');
  expect(await readdir(join(store,'.imports'))).toEqual([]);
 });
});

import {SessionRepository} from '../../apps/desktop/src/main/storage/session-repository';
import {DocumentRepository} from '../../apps/desktop/src/main/storage/document-repository';
describe('material publication with real SQLite transactions',()=>{
 it('rolls back SQLite rows, its batch marker and every file when the second row fails',async()=>{
  const f=await fixture();await f.service.removeDocument(f.prior.id);
  const sessions=new SessionRepository(':memory:'),documents=new DocumentRepository(sessions.db);
  let attemptedBatch='';
  const publication={isCommitted:(id:string)=>Boolean(sessions.getPreference('document-import:'+id)),commit:(id:string,records:Array<{manifest:any;sections:any[]}>)=>{
   attemptedBatch=id;sessions.transaction(()=>{
    documents.saveDocument(records[0]!.manifest,records[0]!.sections);
    sessions.setPreference('document-import:'+id,JSON.stringify(records.map(record=>record.manifest.id)));
    throw new Error('Injected second SQLite row failure');
   });
  }};
  try{
   const service=new DocumentService({rootDirectory:f.store,publication});await service.initialize();
   await expect(service.importPaths([await f.file('one.txt','First source'),await f.file('two.txt','Second source')])).rejects.toThrow(/second SQLite/);
   expect(documents.listDocuments()).toEqual([]);expect(sessions.getPreference('document-import:'+attemptedBatch)).toBeUndefined();
   expect(service.listDocuments()).toEqual([]);expect(await readdir(join(f.store,'documents'))).toEqual([]);
   const reopened=new DocumentService({rootDirectory:f.store,publication});await reopened.initialize();expect(reopened.listDocuments()).toEqual([]);
  }finally{sessions.close();}
 });
 it('retains files after durable publication despite progress and journal cleanup faults, then recovers on restart',async()=>{
  const f=await fixture();await f.service.removeDocument(f.prior.id);
  const sessions=new SessionRepository(':memory:'),documents=new DocumentRepository(sessions.db);
  const publication={isCommitted:(id:string)=>Boolean(sessions.getPreference('document-import:'+id)),commit:(id:string,records:Array<{manifest:any;sections:any[]}>,signal:AbortSignal)=>sessions.transaction(()=>{
   for(const record of records)documents.saveDocument(record.manifest,record.sections);
   sessions.setPreference('document-import:'+id,JSON.stringify(records.map(record=>record.manifest.id)));signal.throwIfAborted();
  })};
  try{
   const service=new DocumentService({rootDirectory:f.store,publication,onProgress:()=>{throw new Error('Injected UI listener failure');}});await service.initialize();
   fault.cleanupFailure=true;
   const batch=await service.importPaths([await f.file('one.txt','First source'),await f.file('two.txt','Second source')]);
   expect(batch).toHaveLength(2);expect(documents.listDocuments()).toHaveLength(2);expect(service.listDocuments()).toHaveLength(2);
   expect(await readdir(join(f.store,'.imports'))).toHaveLength(1);
   for(const record of batch)expect(await readFile(join(f.store,'documents',record.id,'original'),'utf8')).toMatch(/source/);
   fault.cleanupFailure=false;
   const reopened=new DocumentService({rootDirectory:f.store,publication});await reopened.initialize();
   expect(reopened.listDocuments()).toHaveLength(2);expect(await readdir(join(f.store,'.imports'))).toEqual([]);
  }finally{fault.cleanupFailure=false;sessions.close();}
 });
});
