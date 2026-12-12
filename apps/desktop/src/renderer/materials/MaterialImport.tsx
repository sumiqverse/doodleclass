import {useEffect,useRef,useState} from 'react';
import {parsePdfPageRanges,type CourseRecord,type DocumentManifest} from '@living-canvas/protocol';

type Props = {
  documents:DocumentManifest[];course:CourseRecord|null;importing:boolean;progress?:string;busy:boolean;
  selectedIds?:string[];onSelect?:(id:string)=>void;readyMessage?:string;planning?:boolean;onChooseMaterials?:()=>void;
  onImport:(pageRanges?:Array<{start:number;end:number}>)=>void;onCancel:()=>void;onPlan:()=>void;onStart:(lessonId:string)=>void;
};
export default function MaterialImport({documents,course,importing,progress,busy,selectedIds,onSelect,readyMessage,planning,onImport,onCancel,onPlan,onStart,onChooseMaterials}:Props) {
  const [range,setRange]=useState(''),[rangeError,setRangeError]=useState('');
  const nextAction=useRef<HTMLButtonElement>(null);
  const eligible=documents.filter(document=>document.coverage>0&&['ready','partial'].includes(document.status));
  const selected=eligible.filter(document=>selectedIds===undefined||selectedIds.includes(document.id));
  useEffect(()=>{if(readyMessage&&!importing){nextAction.current?.focus();nextAction.current?.scrollIntoView?.({block:'nearest',behavior:'smooth'});}},[readyMessage,importing]);
  const upload=()=>{try{const ranges=parsePdfPageRanges(range);setRangeError('');onImport(ranges);}catch(error){setRangeError(error instanceof Error?error.message:'Choose a valid PDF page range.');}};
  return <section className="material-import" aria-label="Study materials">
    <span className="eyebrow">LEARN FROM YOUR MATERIAL</span><h2>Bring your own starting point.</h2>
    <p>PDF up to 25 MiB · text or Markdown up to 1 MiB · five materials per course</p>
    <label className="field-label" htmlFor="material-pages">PDF pages (optional)</label>
    <input id="material-pages" value={range} onChange={event=>setRange(event.target.value)} disabled={busy||importing} placeholder="For example: 1-12, 18" aria-describedby="material-pages-hint"/>
    <p id="material-pages-hint" className="subtle small-copy">Leave blank for the whole PDF, up to 200 pages. A range applies to each PDF you choose.</p>
    {rangeError&&<p className="inline-error" role="alert">{rangeError}</p>}
    <button type="button" className="button secondary" disabled={busy||importing} onClick={upload}>Upload Study Material</button>
    {importing&&<div role="status"><p>{progress??'Choose a file to extract on this device…'}</p><button type="button" className="text-button" onClick={onCancel}>Cancel import</button></div>}
    {!course&&documents.length>0&&<div className="material-next-step">
      {readyMessage&&<p role="status">{readyMessage}</p>}
      <p>{selected.length} of 5 materials selected. Choose the files you want your teacher to use.</p>
      <button ref={nextAction} type="button" className="button primary" disabled={busy||importing||selected.length<1||selected.length>5} onClick={onPlan}>Create course outline</button>
      {planning&&<p role="status">Preparing a study roadmap from your selected material…</p>}
    </div>}
    {documents.length>0&&<ul className="material-list">{documents.map(document=><li key={document.id}>
      {onSelect&&!course?<label className="material-choice"><input type="checkbox" aria-label={`Use ${document.name}`} checked={selectedIds?.includes(document.id)??false} disabled={busy||importing||!eligible.some(item=>item.id===document.id)} onChange={()=>onSelect(document.id)}/><strong>{document.name}</strong></label>:<strong>{document.name}</strong>}
      <span>{Math.round(document.coverage*100)}% readable · {document.status}</span>
      {document.warnings.map(warning=><p key={warning} className="material-warning">{warning}</p>)}
      {document.coverage===0&&<p className="material-warning">No readable text was found. Export a text-based PDF or use text or Markdown.</p>}
    </li>)}</ul>}
    {course&&<div className="course-outline">{onChooseMaterials&&<button type="button" className="text-button" disabled={busy||importing} onClick={onChooseMaterials}>Choose different materials</button>}<span className="eyebrow">COURSE OUTLINE</span><h3>{course.title}</h3><p>Your roadmap is ready. Open a lesson, then choose Start Teaching.</p><ol>{course.lessons?.map(lesson=><li key={lesson.id}><div><strong>{lesson.title}</strong><p>{lesson.objectives.join(' · ')}</p></div><button type="button" className="button secondary compact" disabled={busy} onClick={()=>onStart(lesson.id)}>Open lesson</button></li>)}</ol></div>}
  </section>;
}
