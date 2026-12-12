import {useEffect,useRef,useState} from 'react';
import {Download,FileText,LoaderCircle} from 'lucide-react';
import {isLearnerSafetyMessage,type LessonNotesRecord,type LessonSession} from '@living-canvas/protocol';
import {bridge} from '../bridge';
import './lesson-notes.css';

type Props={session:LessonSession;desktop:boolean;canGenerate:boolean;connectionKey:string;disabled?:boolean;beforeGenerate():Promise<LessonSession>;onSafetyBlocked?:(message:string)=>void};
type Job={sessionId:string;connectionKey:string;requested:boolean;mode:'ai'|'local';recovery:boolean};
const mergeVersions=(records:LessonNotesRecord[],additional:LessonNotesRecord[])=>[...new Map([...records,...additional].map(record=>[record.id,record])).values()].sort((left,right)=>Date.parse(right.createdAt)-Date.parse(left.createdAt)||(left.id<right.id?1:left.id>right.id?-1:0));
const versionLabel=(record:LessonNotesRecord)=>`${record.title} · ${new Date(record.createdAt).toLocaleString('en',{dateStyle:'medium',timeStyle:'short'})} · ${record.providerId==='local'?'Offline record':'AI notes'}`;
const hasStudy=(lesson:LessonSession)=>lesson.messages.some(message=>message.role==='tutor'&&message.text.trim().length>0);
const message=(error:unknown)=>(error instanceof Error?error.message:String(error)).replace(/^Error invoking remote method 'lc:[A-Za-z][A-Za-z0-9]*': Error: /,'');

export default function LessonNotes({session,desktop,canGenerate,connectionKey,disabled=false,beforeGenerate,onSafetyBlocked}:Props){
  const [record,setRecord]=useState<LessonNotesRecord|null>(null);
  const [historyRecords,setHistoryRecords]=useState<LessonNotesRecord[]>([]);
  const [historyCursor,setHistoryCursor]=useState<string|undefined>();
  const [historySkipped,setHistorySkipped]=useState(false);
  const [historyLoading,setHistoryLoading]=useState(false);
  const [historyError,setHistoryError]=useState<string|null>(null);
  const historyRequest=useRef<{sessionId:string;version:number}|null>(null),historyVersion=useRef(0);
  const [running,setRunning]=useState<'preparing'|'generating'|null>(null);
  const [fileAction,setFileAction]=useState<'open'|'save'|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);
  const pending=useRef<Job|null>(null),filePending=useRef<{sessionId:string}|null>(null),readVersion=useRef(0);
  const scope=useRef({sessionId:session.id,connectionKey});scope.current={sessionId:session.id,connectionKey};
  const current=(job:Job)=>pending.current===job&&scope.current.sessionId===job.sessionId&&scope.current.connectionKey===job.connectionKey;

  const loadHistory=async(before?:string)=>{
    if(!desktop||typeof bridge.listLessonNotes!=='function'||historyRequest.current)return;
    const job={sessionId:session.id,version:historyVersion.current};historyRequest.current=job;
    const active=()=>historyRequest.current===job&&scope.current.sessionId===job.sessionId&&historyVersion.current===job.version;
    setHistoryLoading(true);setHistoryError(null);
    try{
      const page=await bridge.listLessonNotes({sessionId:job.sessionId,...(before?{before}:{}),limit:10});if(!active())return;
      if(page.records.some(item=>item.sessionId!==job.sessionId))throw new Error('Saved notes history belongs to another lesson. Reload this lesson.');
      setHistoryRecords(previous=>mergeVersions(previous,page.records));setHistoryCursor(page.nextCursor);setHistorySkipped(previous=>previous||page.skipped>0);
      setRecord(previous=>previous??page.records[0]??null);
    }catch(error){if(active())setHistoryError(message(error));}
    finally{if(active()){historyRequest.current=null;setHistoryLoading(false);}}
  };

  useEffect(()=>{
    setRunning(null);setError(null);setNotice(null);
    return ()=>{
      const job=pending.current;
      if(job&&job.sessionId===session.id&&job.connectionKey===connectionKey){
        pending.current=null;
        if(job.requested&&typeof bridge.cancelLessonNotes==='function')void bridge.cancelLessonNotes(job.sessionId).catch(()=>{});
      }
    };
  },[session.id,connectionKey]);
  useEffect(()=>{
    const version=++readVersion.current;historyVersion.current++;let mounted=true;setRecord(null);setFileAction(null);filePending.current=null;
    historyRequest.current=null;setHistoryRecords([]);setHistoryCursor(undefined);setHistorySkipped(false);setHistoryError(null);setHistoryLoading(false);
    void loadHistory();
    if(desktop&&typeof bridge.getLessonNotes==='function')void bridge.getLessonNotes(session.id).then(value=>{
      if(mounted&&version===readVersion.current&&(!value||value.sessionId===session.id))setRecord(previous=>previous??value);
    }).catch(error=>{if(mounted&&version===readVersion.current)setError(message(error));});
    return ()=>{mounted=false;filePending.current=null;historyRequest.current=null;};
  },[session.id,desktop]);

  const generate=async(mode:'ai'|'local'='ai',recovery=false)=>{
    if(pending.current||disabled||!desktop||(mode==='ai'&&!canGenerate)||!hasStudy(session))return;
    const job:Job={sessionId:session.id,connectionKey,requested:false,mode,recovery};pending.current=job;
    setRunning('preparing');setError(null);setNotice(null);
    try{
      const saved=await beforeGenerate();if(!current(job))return;
      if(saved.id!==job.sessionId)throw new Error('The lesson changed. Return to it before generating notes.');
      if(!hasStudy(saved))throw new Error('Study part of this lesson to generate notes.');
      if(typeof (recovery?bridge.recoverLessonNotes:bridge.generateLessonNotes)!=='function')throw new Error('Notes are unavailable. Restart DoodleClass to load the updated feature.');
      setRunning('generating');job.requested=true;
      const next=recovery?await bridge.recoverLessonNotes({sessionId:job.sessionId}):await bridge.generateLessonNotes({sessionId:job.sessionId,...(mode==='local'?{mode}:{})});if(!current(job))return;
      if(next.sessionId!==job.sessionId)throw new Error('The notes belong to another lesson. Please try again.');
      readVersion.current++;setHistoryRecords(previous=>mergeVersions(previous,[next]));setError(null);setRecord(next);setNotice(`${mode==='local'?'Offline study record ready':'Notes ready'} · ${next.studiedSteps} studied ${next.studiedSteps===1?'step':'steps'}`);
    }catch(error){if(current(job)){setError(message(error));if(isLearnerSafetyMessage(error))onSafetyBlocked?.(message(error));}}
    finally{if(current(job)){pending.current=null;setRunning(null);}}
  };
  const cancel=()=>{
    const job=pending.current;if(!job)return;
    pending.current=null;setRunning(null);setError(null);setNotice('Notes generation canceled.');
    if(job.requested&&typeof bridge.cancelLessonNotes==='function')void bridge.cancelLessonNotes(job.sessionId).catch(()=>{});
  };
  const usePdf=async(action:'open'|'save')=>{
    if(!record||record.sessionId!==session.id||filePending.current)return;
    const fileJob={sessionId:session.id};filePending.current=fileJob;setFileAction(action);setError(null);setNotice(null);
    const sessionId=session.id,notesId=record.id;
    const currentFile=()=>filePending.current===fileJob&&scope.current.sessionId===sessionId;
    try{
      if(action==='open')await bridge.openLessonNotes({sessionId,notesId});
      else{const result=await bridge.exportLessonNotes({sessionId,notesId});if(!result.canceled&&currentFile())setNotice('PDF saved.');}
    }catch(error){if(currentFile())setError(message(error));}
    finally{if(currentFile()){filePending.current=null;setFileAction(null);}}
  };
  const saved=record?.sessionId===session.id?record:null;
  const versions=mergeVersions(historyRecords,saved?[saved]:[]);
  const recoveryBusy=Boolean(running)&&Boolean(pending.current?.recovery),localBusy=Boolean(running)&&pending.current?.mode==='local'&&!recoveryBusy,aiBusy=Boolean(running)&&!localBusy&&!recoveryBusy;
  const hint=!desktop?'Notes are available in the desktop app.':saved?.providerId==='local'?'Offline study record · No AI request used.':!hasStudy(session)?'Study part of this lesson to generate notes.':!canGenerate?'Create an offline study record from saved explanations. No AI request used.':'Uses your selected AI service.';
  return <section className="lesson-notes" aria-label="Lesson notes">
    <div className="lesson-notes-actions">
      <button type="button" className="button secondary compact notes-generate" disabled={disabled||Boolean(running)||!desktop||!canGenerate||!hasStudy(session)} onClick={()=>void generate()} aria-busy={aiBusy} aria-describedby="lesson-notes-hint">{aiBusy?<LoaderCircle size={15} className="spin"/>:<FileText size={15}/>}<span>{aiBusy?'Generating notes…':'Generate notes'}</span></button>
      <button type="button" className="text-button notes-offline" disabled={disabled||Boolean(running)||!desktop||!hasStudy(session)} onClick={()=>void generate('local')} aria-busy={localBusy} aria-describedby="lesson-notes-hint" title="Create a study record from saved explanations on this device. No AI request or quota is used.">{localBusy&&<LoaderCircle size={13} className="spin"/>}{localBusy?'Creating offline record…':'Create notes offline'}</button>
      {running&&<button type="button" className="text-button" onClick={cancel} aria-label="Cancel notes">Cancel</button>}
      {saved&&<><button type="button" className="text-button" disabled={Boolean(fileAction)} onClick={()=>void usePdf('open')}>Open PDF</button><button type="button" className="text-button notes-save" disabled={Boolean(fileAction)} onClick={()=>void usePdf('save')}><Download size={13}/>Save PDF</button></>}
    </div>
    {desktop&&(versions.length>0||historyLoading||historyError)&&<div className="lesson-notes-history">
      {versions.length>0&&<label className="notes-version-field"><span>Saved version</span><select aria-label="Saved version" value={saved?.id??''} disabled={Boolean(fileAction)} onChange={event=>{const selected=versions.find(item=>item.id===event.target.value);if(selected){setRecord(selected);setError(null);setNotice(null);}}}>{versions.map(item=><option key={item.id} value={item.id}>{versionLabel(item)}</option>)}</select></label>}
      {historyCursor&&<button type="button" className="text-button" disabled={historyLoading} onClick={()=>void loadHistory(historyCursor)}>Load older versions</button>}
      {historyLoading&&<span className="notes-history-status" role="status">Loading saved versions…</span>}
      {historyError&&<><p className="lesson-notes-error" role="alert">{historyError}</p><button type="button" className="text-button" disabled={historyLoading} onClick={()=>void loadHistory(historyCursor)}>Retry saved versions</button></>}
    </div>}
    {historySkipped&&<div><p className="lesson-notes-hint">Some saved copies are unavailable or need safety review. Their files were kept.</p><p className="lesson-notes-hint">Rebuild creates a new offline record from approved studied explanations. Original PDFs stay unchanged.</p><button type="button" className="text-button" disabled={disabled||Boolean(running)||!desktop||!hasStudy(session)} aria-busy={recoveryBusy} onClick={()=>void generate('local',true)}>{recoveryBusy?'Rebuilding saved notes…':'Rebuild saved notes'}</button></div>}
    <p id="lesson-notes-hint" className="lesson-notes-hint" aria-live="polite">{fileAction?(fileAction==='open'?'Opening PDF…':'Choose where to save the PDF…'):running?(running==='preparing'?'Saving your study progress…':recoveryBusy?'Rebuilding a new offline record from studied explanations…':localBusy?'Creating an offline study record on this device…':'Creating notes from what you studied…'):hint}</p>
    {notice&&<p className="lesson-notes-feedback" role="status">{notice}</p>}
    {error&&<p className="lesson-notes-error" role="alert">{error}</p>}
  </section>;
}
