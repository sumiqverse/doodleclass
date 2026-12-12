import {afterEach,describe,expect,it,vi} from 'vitest';
import {SafetyGuardian} from '../../apps/desktop/src/main/safety/guardian';
import {SessionRepository} from '../../apps/desktop/src/main/storage/session-repository';
import {CourseRepository} from '../../apps/desktop/src/main/storage/course-repository';
import {DocumentRepository} from '../../apps/desktop/src/main/storage/document-repository';
import {CourseCoordinator} from '../../apps/desktop/src/main/ai/course-coordinator';
const handlers=vi.hoisted(()=>new Map<string,(event:any,value?:unknown)=>Promise<any>>());
vi.mock('electron',()=>({ipcMain:{handle:(name:string,handler:any)=>handlers.set(name,handler),removeHandler:(name:string)=>handlers.delete(name)},dialog:{}}));
import {registerIpc} from '../../apps/desktop/src/main/ipc-router';
const allowed={decision:'ALLOW',category:'SCIENCE_EDUCATION',confidence:1,reason_code:'SAFE_ACADEMIC_REQUEST',risks:[],safe_alternative:null};
const cleanups:Array<()=>void>=[];
afterEach(()=>{for(const cleanup of cleanups.splice(0))cleanup();handlers.clear();});
async function fixture(){
 const store=new SessionRepository(':memory:'),documents=new DocumentRepository(store.db),courseStore=new CourseRepository(store.db);
 const classify=vi.fn(async()=>allowed),safety=new SafetyGuardian({secret:new Uint8Array(32).fill(9),preferences:store,classify});
 const concept=(id:string)=>({id,title:id,objectives:['Explain '+id],prerequisiteIds:[],sourceRefs:[]});
 const course=courseStore.createCourse({id:'course-plan',version:1,title:'Physics course',sourceDocumentIds:[],concepts:[concept('force'),concept('motion')]},[],[
  {id:'lesson-force',title:'Force',objectives:['Explain force'],conceptIds:['force'],sourceRefs:[]},
  {id:'lesson-motion',title:'Motion',objectives:['Explain motion'],conceptIds:['motion'],sourceRefs:[]},
 ]);
 await safety.inspect(course,'saved-content');
 const courses=new CourseCoordinator({safety,sessions:store,documents,courses:courseStore,model:()=>undefined,provider:{complete:vi.fn()}});
 const first=courses.startCourseLesson({courseId:course.id,lessonId:'lesson-force'});
 const second=courses.startCourseLesson({courseId:course.id,lessonId:'lesson-motion'});
 const frame={},window={webContents:{mainFrame:frame,send:vi.fn()},isDestroyed:()=>false};
 const notes={cancel:vi.fn(),remove:vi.fn(async()=>{})};
 const router=registerIpc({window,store,safety,courseStore,courses,notes,documents:{reviewDocument:vi.fn()},auth:{status:()=>({desktop:true,connected:false,planEnabled:false})},provider:{},coordinator:{interrupt:vi.fn(),cancelAll:vi.fn()},voice:{cancel:vi.fn()},models:{list:[]},runSimulation:vi.fn()} as any);
 const invoke=(name:string,value?:unknown)=>handlers.get('lc:'+name)!({sender:window.webContents,senderFrame:frame},value);
 cleanups.push(()=>{router.dispose();safety.dispose();store.close();});
 return {store,safety,courseStore,courses,course,first,second,classify,invoke,notes};
}
describe('course lesson deletion preserves approved offline continuity',()=>{
 it('keeps the remaining course approved and accessible without another classifier call',async()=>{
  const f=await fixture(),calls=f.classify.mock.calls.length;
  f.classify.mockImplementation(async()=>{throw new Error('Offline test must not classify');});
  await f.invoke('deleteSession',f.first.id);
  const updated=f.courseStore.loadCourse(f.course.id)!;
  expect(updated.sessionIds).toEqual([f.second.id]);
  expect(updated.lessons![0].sessionId).toBeUndefined();
  expect(f.safety.isApproved(updated)).toBe(true);
  expect((await f.invoke('getCourses'))[0]).toMatchObject({id:f.course.id,title:'Physics course'});
  await expect(f.invoke('loadCourse',f.course.id)).resolves.toMatchObject({title:'Physics course'});
  expect(f.classify).toHaveBeenCalledTimes(calls);
  expect(f.notes.remove).toHaveBeenCalledExactlyOnceWith(f.first.id);
 });
 it('rolls deletion back before removing notes if the new course approval cannot be derived',async()=>{
  const f=await fixture(),before=f.courseStore.loadCourse(f.course.id),original=f.safety.derive.bind(f.safety);
  vi.spyOn(f.safety,'derive').mockImplementation((value,parents,surface)=>{
   if((value as any)?.id===f.course.id&&!(value as any).sessionIds.includes(f.first.id))throw new Error('Approval storage failed');
   original(value,parents,surface);
  });
  await expect(f.invoke('deleteSession',f.first.id)).rejects.toThrow('Approval storage failed');
  expect(f.store.load(f.first.id).id).toBe(f.first.id);
  expect(f.courseStore.loadCourse(f.course.id)).toEqual(before);
  expect(f.notes.remove).not.toHaveBeenCalled();
 });
 it('never promotes an unreviewed course when removing one of its lessons',async()=>{
  const f=await fixture(),raw=f.courseStore.loadCourse(f.course.id)!;
  f.courseStore.saveCourse({...raw,title:'An unreviewed changed title'});
  const calls=f.classify.mock.calls.length;
  await f.invoke('deleteSession',f.first.id);
  expect(f.safety.isApproved(f.courseStore.loadCourse(f.course.id))).toBe(false);
  expect((await f.invoke('getCourses'))[0].title).toBe('Course awaiting safety review');
  expect(f.classify).toHaveBeenCalledTimes(calls);
 });
});

it('retains the lesson and course when notes cleanup fails',async()=>{
 const f=await fixture(),prior=f.courseStore.loadCourse(f.course.id);
 f.notes.remove.mockRejectedValueOnce(new Error('PDF is busy'));
 await expect(f.invoke('deleteSession',f.first.id)).rejects.toThrow('PDF is busy');
 expect(f.store.load(f.first.id).id).toBe(f.first.id);
 expect(f.courseStore.loadCourse(f.course.id)).toEqual(prior);
});
