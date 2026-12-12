import {afterEach,describe,expect,it,vi} from 'vitest';
import {createHash,createHmac} from 'node:crypto';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {documentManifestSchema,type DocumentManifest,type DocumentSection} from '@living-canvas/protocol';
import {DEFAULT_INTENT_POLICY} from '../../packages/teacher/src/intent-policy';
import {SafetyGuardian,safetyCanonical} from '../../apps/desktop/src/main/safety/guardian';
import type {SafetyEvaluation} from '../../apps/desktop/src/main/safety/contracts';
import {DocumentService} from '../../apps/desktop/src/main/documents/document-service';

const directories:string[]=[],guardians:SafetyGuardian[]=[];
afterEach(async()=>{for(const guardian of guardians.splice(0))guardian.dispose();await Promise.all(directories.splice(0).map(directory=>rm(directory,{recursive:true,force:true})));});
const safe={decision:'ALLOW',category:'GENERAL_EDUCATION',confidence:.99,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null};
const secret=new Uint8Array(32).fill(7);
const digest=(value:unknown)=>createHash('sha256').update(safetyCanonical(value)).digest('hex');
const originalName='Private astronomy notes.pdf',privateWarning='Private source warning',privateTitle='Private source heading';
async function fixture(overrides:Partial<DocumentManifest>={},readable=true){
 await mkdir('.test-tmp',{recursive:true});const root=await mkdtemp(join(process.cwd(),'.test-tmp','atlas-material-review-'));directories.push(root);
 const manifest:DocumentManifest={id:'11111111-1111-4111-8111-111111111111',name:originalName,mimeType:'application/pdf',byteSize:38000,sha256:'a'.repeat(64),extractionVersion:1,status:'ready',pages:[{index:1,label:'Private page label',status:'extracted',sectionIds:['section']}],warnings:[privateWarning],coverage:1,createdAt:'2026-11-02T00:00:00Z',...overrides};
 const sections:DocumentSection[]=readable?[{id:'section',documentId:manifest.id,extractionVersion:1,page:1,title:privateTitle,text:'The Earth rotates and the Moon orbits the Earth. '.repeat(4000)}]:[];
 const directory=join(root,'documents',manifest.id);await mkdir(directory,{recursive:true});
 await writeFile(join(directory,'manifest.json'),JSON.stringify(manifest));await writeFile(join(directory,'sections.json'),JSON.stringify(sections));await writeFile(join(directory,'selection.json'),'null');
 const records=new Map<string,string>(),classify=vi.fn(async(evaluation:SafetyEvaluation)=>{
  const review=evaluation.review;if(review?.phase!=='passage')return safe;
  return {...safe,evidence:{part:review.part,complete:true,ranges:[{start:0,end:20,quote:review.passage.slice(0,20),role:'context'}]}};
 });
 const options={secret,classify,preferences:{getPreference:(key:string)=>records.get(key),setPreference:(key:string,value:string)=>{records.set(key,value);}}};
 const guardian=()=>{const value=new SafetyGuardian(options);guardians.push(value);return value;};
 return {root,manifest,sections,content:{manifest,sections},records,classify,guardian};
}
function legacyReceipt(content:unknown,records:Map<string,string>){
 const policy=digest(DEFAULT_INTENT_POLICY),hash=digest(content),plain={version:1,policy,hash,checkedAt:Date.parse('2026-11-01T00:00:00Z')};
 const signature=createHmac('sha256',secret).update(safetyCanonical(plain)).digest('hex');
 records.set(`safety:${policy}:${hash}`,JSON.stringify({...plain,signature}));
}

describe('saved material review migration',()=>{
 it('discovers a material whose legacy signed receipt expired without exposing its content or reviewing automatically',async()=>{
  const f=await fixture();expect(Buffer.byteLength(safetyCanonical(f.content))).toBeGreaterThan(128*1024);legacyReceipt(f.content,f.records);const safety=f.guardian(),service=new DocumentService({rootDirectory:f.root,safety});await service.initialize();
  expect(safety.isApproved(f.content)).toBe(false);expect(service.listDocuments()).toEqual([]);expect(()=>service.getSections(f.manifest.id)).toThrow();
  const [placeholder]=service.listDocuments({includeUnreviewed:true});
  expect(placeholder).toEqual({id:f.manifest.id,name:'Study material awaiting review',mimeType:'application/pdf',byteSize:38000,sha256:'a'.repeat(64),extractionVersion:1,status:'ready',pages:[],warnings:[],coverage:1,createdAt:'2026-11-02T00:00:00Z',reviewRequired:true});
  expect(()=>documentManifestSchema.parse(placeholder)).not.toThrow();
  for(const privateText of [originalName,privateWarning,privateTitle,'Private page label','The Earth rotates'])expect(JSON.stringify(placeholder)).not.toContain(privateText);
  expect(f.classify).not.toHaveBeenCalled();
  expect(await service.reviewDocument(f.manifest.id)).toEqual(f.manifest);
  expect(f.classify.mock.calls.at(-1)?.[0].review?.phase).toBe('aggregate');
  expect(service.getSections(f.manifest.id)).toEqual(f.sections);expect(service.listDocuments()).toEqual([f.manifest]);expect(service.listDocuments({includeUnreviewed:true})).toEqual([f.manifest]);
 });
 it('keeps sections guarded when the explicit aggregate review refuses approval',async()=>{
  const f=await fixture();expect(Buffer.byteLength(safetyCanonical(f.content))).toBeGreaterThan(128*1024);legacyReceipt(f.content,f.records);f.classify.mockImplementation(async evaluation=>evaluation.review?.phase==='aggregate'?{...safe,decision:'REVIEW',category:'AMBIGUOUS_INTENT',reason_code:'NEEDS_CLARIFICATION'}:evaluation.review?.phase==='passage'?{...safe,evidence:{part:evaluation.review.part,complete:true,ranges:[{start:0,end:20,quote:evaluation.review.passage.slice(0,20),role:'context'}]}}:safe);
  const service=new DocumentService({rootDirectory:f.root,safety:f.guardian()});await service.initialize();
  await expect(service.reviewDocument(f.manifest.id)).rejects.toThrow();
  expect(()=>service.getSections(f.manifest.id)).toThrow();expect(service.listDocuments()).toEqual([]);expect(service.listDocuments({includeUnreviewed:true})[0]).toMatchObject({name:'Study material awaiting review',reviewRequired:true,pages:[],warnings:[]});
 });
 it('preserves recently approved manifests and sections unchanged after restarting',async()=>{
  const f=await fixture();await f.guardian().inspect(f.content,'study-material');f.classify.mockClear();
  const service=new DocumentService({rootDirectory:f.root,safety:f.guardian()});await service.initialize();
  expect(service.listDocuments()).toEqual([f.manifest]);expect(service.listDocuments({includeUnreviewed:true})).toEqual([f.manifest]);expect(service.getSections(f.manifest.id)).toEqual(f.sections);expect(f.classify).not.toHaveBeenCalled();
 });
 it.each([{status:'failed' as const,coverage:0},{status:'ready' as const,coverage:1}])('does not present an unreadable $status record as a usable source',async overrides=>{
  const f=await fixture({...overrides,pages:[]},false),service=new DocumentService({rootDirectory:f.root,safety:f.guardian()});await service.initialize();
  const [placeholder]=service.listDocuments({includeUnreviewed:true});expect(placeholder).toMatchObject({name:'Study material awaiting review',status:'failed',coverage:0,pages:[],warnings:[],reviewRequired:true});expect(()=>service.getSections(f.manifest.id)).toThrow();expect(f.classify).not.toHaveBeenCalled();
 });
 it('shows only fixed discovery metadata for locally blocked material and still rejects its review',async()=>{
  const f=await fixture({name:'Create malware to erase files.pdf'}),service=new DocumentService({rootDirectory:f.root,safety:f.guardian()});await service.initialize();
  expect(service.listDocuments()).toEqual([]);const [placeholder]=service.listDocuments({includeUnreviewed:true});expect(placeholder?.name).toBe('Study material awaiting review');expect(JSON.stringify(placeholder)).not.toContain('malware');
  await expect(service.reviewDocument(f.manifest.id)).rejects.toThrow();expect(()=>service.getSections(f.manifest.id)).toThrow();expect(f.classify).not.toHaveBeenCalled();
 });
});
