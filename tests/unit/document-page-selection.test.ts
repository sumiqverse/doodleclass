import {describe,it,expect} from 'vitest';
import {parsePdfPageRanges} from '../../packages/protocol/src/documents';
describe('PDF range selection',()=>{
 it('parses a bounded selection without losing physical page numbers',()=>expect(parsePdfPageRanges('201-205, 8')).toEqual([{start:8,end:8},{start:201,end:205}]));
 it('leaves the default full-document selection optional',()=>expect(parsePdfPageRanges('  ')).toBeUndefined());
 it.each(['0','7-2','1-201','1-5,3-6','1,abc','1001'])('rejects invalid or ambiguous range %s',value=>expect(()=>parsePdfPageRanges(value)).toThrow());
});