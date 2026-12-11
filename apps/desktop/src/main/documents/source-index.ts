import {createHash} from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { assertSourceRef, type DocumentSection, type SourceExcerpt, type SourceRef } from '@living-canvas/protocol';

const encoder = new TextEncoder();
const tokens = (text: string) => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])].slice(0, 32);
let indexOwner=0;
export class SourceIndex {
  private sections: DocumentSection[] = [];
  private fingerprint='';
  private fullText = false;
  private readonly tableName=`atlas_source_search_${++indexOwner}`;
  private readonly revisionTable=`${this.tableName}_revision`;
  constructor(private db?: DatabaseSync) {
    if (db) try {
      db.exec(`CREATE VIRTUAL TABLE temp.${this.tableName} USING fts5(key UNINDEXED, text); CREATE TEMP TABLE ${this.revisionTable}(fingerprint TEXT NOT NULL)`);
      this.fullText = true;
    } catch { /* Deterministic lexical retrieval remains available. */ }
  }
  replace(sections: DocumentSection[]) {
    const filtered=sections.filter(section=>section.text.trim()),hash=createHash('sha256');
    for(const section of filtered)hash.update(JSON.stringify([section.documentId,section.extractionVersion,section.id,section.page,section.title,section.text]));
    const fingerprint=hash.digest('hex');
    const previousSections=this.sections,previousFingerprint=this.fingerprint;
    if(fingerprint!==this.fingerprint){
      // Retain our own immutable values so mutation of a caller's array cannot
      // change retrieval before its replacement has been indexed.
      this.sections=filtered.map(section=>({...section}));this.fingerprint=fingerprint;
    }
    try{this.ensureFullText();}catch(error){
      this.sections=previousSections;this.fingerprint=previousFingerprint;throw error;
    }
  }
  private ensureFullText(){
    if(!this.fullText||!this.db)return;
    const revision=this.db.prepare(`SELECT fingerprint FROM temp.${this.revisionTable}`).get() as {fingerprint:string}|undefined;
    if(revision?.fingerprint===this.fingerprint)return;
    // A transactional marker detects an enclosing transaction's later rollback.
    // Each owner has separate temporary tables on the shared connection.
    const savepoint=`${this.tableName}_replace`;
    this.db.exec(`SAVEPOINT ${savepoint}`);
    try{
      this.db.exec(`DELETE FROM temp.${this.tableName}; DELETE FROM temp.${this.revisionTable}`);
      const insert=this.db.prepare(`INSERT INTO temp.${this.tableName}(key,text) VALUES(?,?)`);
      this.sections.forEach((section,index)=>insert.run(String(index),section.text));
      this.db.prepare(`INSERT INTO temp.${this.revisionTable}(fingerprint) VALUES(?)`).run(this.fingerprint);
      this.db.exec(`RELEASE ${savepoint}`);
    }catch(error){
      this.db.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);throw error;
    }
  }
  retrieveEvidence(input: { documentIds: string[]; query: string; sourceRefs?: SourceRef[] }, budgetBytes = 32 * 1024): SourceExcerpt[] {
    this.ensureFullText();
    const allowed = this.sections.filter(section => input.documentIds.includes(section.documentId));
    const words = tokens(input.query);
    const scores = new Map<DocumentSection, number>();
    allowed.forEach(section => scores.set(section, words.reduce((score, word) => score + (section.text.toLowerCase().includes(word) ? 1 : 0) + (section.title?.toLowerCase().includes(word) ? 3 : 0), 0)));
    if (this.fullText && words.length && this.db) try {
      const rows = this.db.prepare(`SELECT key FROM temp.${this.tableName} WHERE text MATCH ? ORDER BY bm25(${this.tableName}) LIMIT 24`).all(words.map(word => `"${word.replaceAll('"', '""')}"`).join(' OR ')) as { key: string }[];
      rows.forEach((row, rank) => { const section = this.sections[Number(row.key)]; if (scores.has(section)) scores.set(section, 100 - rank); });
    } catch { /* Unsupported tokenizer/query: keep lexical ranking. */ }
    const result: SourceExcerpt[] = [];
    const add = (ref: SourceRef,capBytes=budgetBytes) => {
      assertSourceRef(ref, allowed); const section = allowed.find(section => section.id === ref.sectionId && section.documentId === ref.documentId)!;
      if (result.some(item => item.ref.documentId === ref.documentId && item.ref.sectionId === ref.sectionId && item.ref.start === ref.start)) return;
      let end = Math.min(ref.end, ref.start + 12000);
      if (/[\uD800-\uDBFF]/.test(section.text[end - 1] ?? '')) end--;
      const excerptAt=(limit:number):SourceExcerpt=>{
        if (/[\uD800-\uDBFF]/.test(section.text[limit - 1] ?? '')&&/[\uDC00-\uDFFF]/.test(section.text[limit]??''))limit--;
        return {ref:{...ref,end:limit},text:section.text.slice(ref.start,limit),warnings:limit<ref.end?['This excerpt is partial; the remaining source is available locally.']:[]};
      };
      const fits=(limit:number)=>encoder.encode(JSON.stringify([...result,excerptAt(limit)])).byteLength<=capBytes;
      if(!fits(end)){let low=ref.start,high=end;while(low<high){const middle=Math.ceil((low+high)/2);if(fits(middle))low=middle;else high=middle-1;}end=low;}
      const excerpt=excerptAt(end);if(excerpt.ref.end<=ref.start)return;assertSourceRef(excerpt.ref,allowed);result.push(excerpt);
    };
    const matchOffsets=(section:DocumentSection)=>words.map(word=>new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'iu').exec(section.text)?.index).filter((index):index is number=>index!==undefined);
    const deepMatch=allowed.some(section=>matchOffsets(section).some(offset=>offset>=12000));
    for (const ref of input.sourceRefs ?? []) if (input.documentIds.includes(ref.documentId)) add(ref,deepMatch?Math.floor(budgetBytes/2):budgetBytes);
    if (!result.length && ![...scores.values()].some(score => score > 0)) return [];
    for (const section of [...allowed].sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0))) {
      if (!(scores.get(section) ?? 0)) continue;
      // Lowercasing may change UTF-16 length (for example capital dotted I).
      // Match on the canonical text so reference offsets remain exact.
      const matches=matchOffsets(section);
      for(const offset of matches.length?matches.reverse():[0]){
        if(result.some(item=>item.ref.documentId===section.documentId&&item.ref.sectionId===section.id&&offset>=item.ref.start&&offset<item.ref.end))continue;
        let start=Math.max(0,offset-128);
        if(start>0&&/[\uD800-\uDBFF]/.test(section.text[start-1])&&/[\uDC00-\uDFFF]/.test(section.text[start]))start--;
        add({ documentId: section.documentId, extractionVersion: section.extractionVersion, sectionId: section.id, ...(section.page ? { page: section.page } : {}), start, end: section.text.length });
        if(result.length>=8)break;
      }
      if (result.length >= 8) break;
    }
    return result;
  }
}
