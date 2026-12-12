import {describe,it,expect,vi} from 'vitest';
import {SessionRepository} from '../../apps/desktop/src/main/storage/session-repository';
import {DocumentRepository} from '../../apps/desktop/src/main/storage/document-repository';
import {CourseRepository} from '../../apps/desktop/src/main/storage/course-repository';
import {CourseCoordinator} from '../../apps/desktop/src/main/ai/course-coordinator';
import {SourceIndex} from '../../apps/desktop/src/main/documents/source-index';
import type {DocumentSection,SourceRef} from '@living-canvas/protocol';

const section:DocumentSection={id:'section',documentId:'doc',extractionVersion:1,page:1,title:'Force',text:'Force changes when distance changes.'};
const ref:SourceRef={documentId:'doc',extractionVersion:1,sectionId:'section',page:1,start:0,end:section.text.length};
const fixture=()=>{
  const sessions=new SessionRepository(':memory:'),documents=new DocumentRepository(sessions.db),courses=new CourseRepository(sessions.db);
  documents.saveDocument({id:'doc',name:'Physics.txt',mimeType:'text/plain',byteSize:100,sha256:'a'.repeat(64),extractionVersion:1,status:'ready',pages:[{index:1,status:'extracted',sectionIds:['section']}],warnings:[],coverage:1,createdAt:new Date().toISOString()},[section]);
  return {sessions,documents,courses};
};
const concept=(id='force',prerequisiteIds:string[]=[])=>({id,title:id,objectives:['Explain force'],prerequisiteIds,sourceRefs:[ref]});
const outline=(concepts=[concept()])=>({title:'Physics',concepts,lessons:[{id:'lesson',title:'Force',objectives:['Explain'],conceptIds:concepts.map(item=>item.id),sourceRefs:[ref]}]});
const output=(name:string,value:unknown)=>({text:'',output:[],calls:[{type:'function_call' as const,namespace:'course',name,call_id:'call',arguments:JSON.stringify(value)}]});

describe('bounded storage work',()=>{
  it('returns the same session summaries without transferring snapshots',()=>{
    const store=new SessionRepository(':memory:');
    try{
      const lesson=store.create('Force');store.addMessage(lesson.id,'student','Why?');store.addMessage(lesson.id,'tutor','Distance matters.');
      const loaded=store.load(lesson.id),prepare=vi.spyOn(store.db,'prepare');
      expect(store.list()).toEqual([{id:loaded.id,title:loaded.title,topic:loaded.topic,updatedAt:loaded.updatedAt,messageCount:2}]);
      const sql=prepare.mock.calls.map(([query])=>query).find(query=>/FROM sessions/i.test(query))!;
      expect(sql).toMatch(/json_array_length/i);expect(sql).not.toMatch(/SELECT\s+snapshot\s+FROM/i);
      const rows=store.db.prepare(sql).all();expect(rows[0]).not.toHaveProperty('snapshot');
    }finally{store.close();}
  });
  it('reads only four provider rounds while preserving the scope boundary and character cap',()=>{
    const store=new SessionRepository(':memory:');
    try{
      const lesson=store.create('Force'),scope={providerId:'groq' as const,modelId:'model',credentialRevision:'one'};
      store.recordProviderRound(lesson.id,['old'],[],undefined,scope);
      store.recordProviderRound(lesson.id,['foreign'],[],undefined,{...scope,credentialRevision:'two'});
      for(let i=0;i<3;i++){store.addMessage(lesson.id,'student','Unrelated '+i);store.recordProviderRound(lesson.id,[i],[{ok:i}],undefined,scope);}
      const prepare=vi.spyOn(store.db,'prepare');
      expect(store.providerHistory(lesson.id,scope)).toEqual([0,{ok:0},1,{ok:1},2,{ok:2}]);
      expect(store.providerHistory(lesson.id)).toEqual(['foreign',0,{ok:0},1,{ok:1},2,{ok:2}]);
      const queries=prepare.mock.calls.map(([query])=>query);
      const recentSql=queries.find(query=>/FROM events/i.test(query)&&/LIMIT 4/i.test(query))!;
      expect(store.db.prepare(recentSql).all(lesson.id)).toHaveLength(4);
      expect(queries.some(query=>/FROM events/i.test(query)&&/LIMIT 4/i.test(query)&&/json_extract/i.test(query))).toBe(true);
      expect(queries.some(query=>/SELECT payload FROM events WHERE session_id=\? ORDER BY seq$/i.test(query))).toBe(false);
      store.recordProviderRound(lesson.id,['x'.repeat(48001)],[],undefined,scope);expect(store.providerHistory(lesson.id,scope)).toEqual([]);
      const plan=store.db.prepare("EXPLAIN QUERY PLAN SELECT payload FROM events WHERE session_id=? AND json_extract(payload,'$.type')='provider-round' ORDER BY seq DESC LIMIT 4").all(lesson.id);
      expect(JSON.stringify(plan)).toMatch(/events_provider_round_recent/);
    }finally{store.close();}
  });
});

describe('source index reuse',()=>{
  it('keeps FTS ranking independent for owners sharing one database',()=>{
    const store=new SessionRepository(':memory:');
    try{
      const index=new SourceIndex(store.db),other=new SourceIndex(store.db);
      index.replace([{...section,id:'long',text:'Force '+ 'background '.repeat(100)}, {...section,id:'short',text:'Force force force.'}]);
      const expected=index.retrieveEvidence({documentIds:['doc'],query:'force'});expect(expected[0].ref.sectionId).toBe('short');
      other.replace([{...section,text:'Force'}]);
      expect(index.retrieveEvidence({documentIds:['doc'],query:'force'})).toEqual(expected);
    }finally{store.close();}
  });
  it('leaves the last successful replacement intact after an index write fails',()=>{
    const store=new SessionRepository(':memory:');
    try{
      const index=new SourceIndex(store.db);index.replace([section]);
      const prepare=store.db.prepare.bind(store.db),fault=vi.spyOn(store.db,'prepare').mockImplementation(sql=>{
        if(/INSERT INTO temp.*source_search/i.test(sql))throw new Error('Synthetic FTS write failure');
        return prepare(sql);
      });
      expect(()=>index.replace([{...section,text:'Gravity replacement.'}])).toThrow('Synthetic FTS write failure');fault.mockRestore();
      expect(index.retrieveEvidence({documentIds:['doc'],query:'force'})[0]?.text).toBe(section.text);
      expect(index.retrieveEvidence({documentIds:['doc'],query:'gravity'})).toEqual([]);
    }finally{store.close();}
  });
  it('performs no writes for equivalent ordered sections and detects mutation and order changes',()=>{
    const store=new SessionRepository(':memory:');
    try{
      const index=new SourceIndex(store.db),sections=[structuredClone(section),{...section,id:'second',text:'Distance and force.'}];
      const changes=()=>Number((store.db.prepare('SELECT total_changes() AS count').get() as {count:number}).count);
      index.replace(sections);const before=changes(),expected=index.retrieveEvidence({documentIds:['doc'],query:'force'});
      index.replace(structuredClone(sections));expect(changes()).toBe(before);expect(index.retrieveEvidence({documentIds:['doc'],query:'force'})).toEqual(expected);
      sections[0].text='Changed gravity passage.';
      expect(index.retrieveEvidence({documentIds:['doc'],query:'force'})).toEqual(expected);
      index.replace(sections);expect(changes()).toBeGreaterThan(before);
      expect(index.retrieveEvidence({documentIds:['doc'],query:'gravity'})[0].text).toBe(sections[0].text);
      const mutated=changes();index.replace([...sections].reverse());expect(changes()).toBeGreaterThan(mutated);
    }finally{store.close();}
  });
  it('repairs a rolled back index replacement without contaminating a second owner',()=>{
    const store=new SessionRepository(':memory:');
    try{
      const index=new SourceIndex(store.db),other=new SourceIndex(store.db);
      index.replace([section]);other.replace([{...section,id:'other',text:'Plants contain chlorophyll.'}]);
      const expected=index.retrieveEvidence({documentIds:['doc'],query:'force'});
      expect(expected[0].text).toBe(section.text);
      expect(()=>store.transaction(()=>{index.replace([{...section,text:'Gravity moves worlds.'}]);throw new Error('rollback');})).toThrow('rollback');
      const beforeRepair=Number((store.db.prepare('SELECT total_changes() AS count').get() as {count:number}).count);
      index.replace([{...section,text:'Gravity moves worlds.'}]);
      expect(Number((store.db.prepare('SELECT total_changes() AS count').get() as {count:number}).count)).toBeGreaterThan(beforeRepair);
      expect(index.retrieveEvidence({documentIds:['doc'],query:'gravity'})[0].text).toBe('Gravity moves worlds.');
      expect(other.retrieveEvidence({documentIds:['doc'],query:'chlorophyll'})[0].text).toBe('Plants contain chlorophyll.');
      const statements=vi.spyOn(store.db,'prepare');index.replace([{...section,text:'Gravity moves worlds.'}]);
      expect(statements.mock.calls.some(([sql])=>/INSERT|DELETE/i.test(sql))).toBe(false);
    }finally{store.close();}
  });
});

describe('course repair and progress',()=>{
  it.each(['unknown','cycle','duplicate'])('repairs a %s prerequisite graph within the existing bounded loop',async kind=>{
    const f=fixture();let outlines=0;
    try{
      const coordinator=new CourseCoordinator({...f,model:()=> 'model',provider:{complete:async request=>{
        const name=(request.tools[0] as {tools:Array<{name:string}>}).tools[0].name;
        if(name==='summarize_source')return output(name,{summary:'Distance changes force.',sourceRefs:[ref]});
        outlines++;const invalid=kind==='unknown'?[concept('force',['missing'])]:kind==='cycle'?[concept('force',['distance']),concept('distance',['force'])]:[concept(),concept()];
        return output(name,outline(outlines===1?invalid:[concept()]));
      }}});
      const course=await coordinator.planCourse({documentIds:['doc']});expect(outlines).toBe(2);expect(course.plan.concepts).toEqual([concept()]);
    }finally{f.sessions.close();}
  });
  it('stops after two repairs without saving an invalid prerequisite graph',async()=>{
    const f=fixture();let outlines=0;
    try{
      const coordinator=new CourseCoordinator({...f,model:()=> 'model',provider:{complete:async request=>{
        const name=(request.tools[0] as {tools:Array<{name:string}>}).tools[0].name;
        if(name==='summarize_source')return output(name,{summary:'Force.',sourceRefs:[ref]});
        outlines++;return output(name,outline([concept('force',['missing'])]));
      }}});
      await expect(coordinator.planCourse({documentIds:['doc']})).rejects.toThrow(/two repairs/);expect(outlines).toBe(3);expect(f.courses.listCourses()).toEqual([]);
    }finally{f.sessions.close();}
  });
  it('returns the same aggregated progress for course list and detail',()=>{
    const f=fixture();
    try{
      const course=f.courses.createCourse({id:'plan',version:1,title:'Physics',sourceDocumentIds:['doc'],concepts:[concept()]},['doc'],outline().lessons);
      const coordinator=new CourseCoordinator({...f,model:()=> 'model',provider:{complete:async()=>output('unused',{})}});
      const lesson=coordinator.startCourseLesson({courseId:course.id,lessonId:'lesson'});
      const progress=f.sessions.loadLearningProgress(lesson.id)!;progress.conceptStates.force='completed';progress.status='completed';
      f.sessions.db.prepare('UPDATE concept_progress SET payload=? WHERE session_id=?').run(JSON.stringify(progress),lesson.id);
      expect(coordinator.listCourses()[0]).toEqual(coordinator.loadCourse(course.id));expect(coordinator.listCourses()[0].progress.status).toBe('completed');
    }finally{f.sessions.close();}
  });
});

describe('notes admission context',()=>{
  it('includes every original passage once while retaining distinct studied diagram labels',async()=>{
    const {NotesCoordinator}=await import('../../apps/desktop/src/main/notes/notes-coordinator');
    const {buildStudiedContent}=await import('../../apps/desktop/src/main/notes/studied-content');
    const original={id:'session',title:'Physics',topic:'Physics',createdAt:'2026-11-01T00:00:00.000Z',updatedAt:'2026-11-01T00:00:00.000Z',messages:[
      {id:'q1',role:'student' as const,text:'FIRST_QUESTION '+ 'a'.repeat(1100),createdAt:'2026-11-01T00:00:00.000Z'},
      {id:'heard',role:'tutor' as const,text:'TEACHER_PASSAGE force varies with distance.',createdAt:'2026-11-01T00:00:00.000Z'},
      {id:'q2',role:'student' as const,text:'LATEST_QUESTION about the picture?',createdAt:'2026-11-01T00:00:00.000Z'}
    ],beats:[{id:'heard',narration:'UNHEARD_NARRATION',canvas:{mode:'replace' as const,entities:[{id:'diagram',kind:'text' as const,x:0,y:0,text:'DISTINCT_DIAGRAM_LABEL',label:'Additional diagram meaning'}]}}],scene:[],controls:{}};
    const tasks:unknown[]=[];
    const permit={token:'permit',policyVersion:'v1',binding:'binding'};
    const safety={
      registerTrusted(){},authorize:async(task:unknown)=>{tasks.push(structuredClone(task));return permit;},
      assertCurrent(_permit:unknown,task:unknown){expect(task).toEqual(tasks[0]);},isApproved:()=>true,assertApproved(){},derive(){},inspect:async()=>{},cancel(){},cancelAll(){}
    };
    const requests:unknown[]=[];
    const coordinator=new NotesCoordinator({sessions:{load:()=>structuredClone(original)},safety,model:()=> 'model',provider:{complete:async request=>{
      requests.push(request);
      return {text:'',output:[],calls:[{type:'function_call',namespace:'notes',name:'create_notes',call_id:'call',arguments:JSON.stringify({
        title:'Physics',overview:'Force varies.',sections:[{title:'Force',evidenceIds:['heard'],explanation:'Distance matters.',keyPoints:[],definitions:[],equations:[],examples:[]}],recap:['Distance matters.'],reviewQuestions:[]
      })}]};
    }}});
    await coordinator.generate('session');
    const serialized=JSON.stringify(tasks[0]);
    for(const phrase of ['FIRST_QUESTION','TEACHER_PASSAGE','LATEST_QUESTION','DISTINCT_DIAGRAM_LABEL','Additional diagram meaning'])expect(serialized.split(phrase)).toHaveLength(2);
    expect(serialized).toContain('a'.repeat(1100));expect(serialized).not.toContain('UNHEARD_NARRATION');
    const task=tasks[0] as {context:{originalConversation:unknown}};expect(task.context.originalConversation).toEqual({topic:original.topic,messages:original.messages});
    const request=requests[0] as {input:Array<{content:string}>;safetyTask:unknown};
    expect(JSON.parse(request.input[0].content)).toEqual((await import('../../apps/desktop/src/main/notes/studied-content')).studiedNotesInput(buildStudiedContent(original)));
    expect(request.safetyTask).toEqual(tasks[0]);
  });
});
