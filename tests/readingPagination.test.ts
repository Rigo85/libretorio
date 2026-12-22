import {beforeEach, expect, jest, test} from '@jest/globals';
import {historyCursor,historyPage} from '../src/controllers/reading';
import {ReadingError,ReadingSource} from '../src/services/ReadingSource';
import {ReadingRepository} from '../src/repositories/ReadingRepository';
const mockQuery=jest.fn<(...args:any[])=>Promise<any>>();
jest.mock('../src/db/PostgresAdapter',()=>({PostgresAdapter:{getInstance:()=>({pool:{query:mockQuery}})}}));
const cursor={at:'2026-10-07 12:34:56.123456+00',id:'00000000-0000-4000-8000-000000000001'};
const encoded=(value:any)=>Buffer.from(JSON.stringify(value)).toString('base64url');
beforeEach(()=>mockQuery.mockReset().mockResolvedValue({rows:[]}));
const options={user:'user',mode:'continue',filter:'',kind:'',after:false,availableOnly:true};
function record(n:number){
  const item={id:n,name:n+'.pdf',parentPath:'/books'};
  return {id:cursor.id.slice(0,-4)+String(n).padStart(4,'0'),cursor_at:cursor.at,live_id:n,live_item:item,snapshot:{...item},original_archive_id:n,progress:[{representation:'pdf'}]};
}
function sourceWithFailures(ids:number[]){
  const source=new ReadingSource();
  jest.spyOn(source,'resolve').mockImplementation(async item=>{
    if(ids.includes(item.id))throw new ReadingError(409,'SOURCE_UNAVAILABLE');
    return {path:item.name,revision:'x'};
  });
  return source;
}
test('filters stale paths before the limit and fills gaps left by inaccessible files',async()=>{
  const source=sourceWithFailures([23,21]);
  mockQuery.mockResolvedValueOnce({rows:Array.from({length:21},(_,i)=>record(23-i))})
    .mockResolvedValueOnce({rows:[record(2),record(1)]});
  const page=await historyPage(new ReadingRepository(),source,options,()=>false);
  expect(mockQuery.mock.calls[0][0]).toContain(`AND (a.name=h.snapshot->>'name' AND a."parentPath"=h.snapshot->>'parentPath')`);
  expect(mockQuery.mock.calls[1][1][4]).toBe(record(3).id);
  expect(page.items.map(x=>x.archiveId)).toEqual([22,...Array.from({length:19},(_,i)=>20-i)]);
  expect(historyCursor(page.next,undefined)?.id).toBe(record(2).id);
  expect(page.previous).toBeNull();
});
test('previous page uses visible edges and does not link to an inaccessible tail',async()=>{
  mockQuery.mockResolvedValueOnce({rows:[record(2),record(3),record(4)]}).mockResolvedValueOnce({rows:[record(1)]});
  const page=await historyPage(new ReadingRepository(),sourceWithFailures([1,3]),{...options,cursor,after:true},()=>false);
  expect(page.items.map(x=>x.archiveId)).toEqual([4,2]);
  expect(page.previous).toBeNull();expect(page.next).toBeNull();
  expect(mockQuery.mock.calls[1][1][4]).toBe(record(2).id);
});
test('bounds disk checks on a mount failure without claiming the history is empty',async()=>{
  const ids=Array.from({length:105},(_,i)=>105-i);
  for(let i=0;i<ids.length;i+=21)mockQuery.mockResolvedValueOnce({rows:ids.slice(i,i+21).map(record)});
  await expect(historyPage(new ReadingRepository(),sourceWithFailures(ids),options,()=>false)).rejects.toThrow('HISTORY_UNAVAILABLE');
  expect(mockQuery).toHaveBeenCalledTimes(5);
});
test('unfiltered history retains deleted, renamed, moved and temporarily inaccessible items',async()=>{
  mockQuery.mockResolvedValueOnce({rows:[{...record(1),live_id:null},{...record(2),live_item:record(3).live_item},
    {...record(3),live_item:{...record(3).live_item,parentPath:'/other'}},record(4),record(5)]});
  const source=sourceWithFailures([4]);
  const page=await historyPage(new ReadingRepository(),source,{...options,availableOnly:false},()=>false);
  expect(page.items.map(x=>x.availability)).toEqual(['missing','missing','missing','unavailable','available']);
  expect(source.resolve).toHaveBeenCalledTimes(2);
  expect(mockQuery.mock.calls[0][0]).not.toContain('AND (a.name=');
});
test('preserves microseconds and rejects malformed, duplicate and ambiguous cursors',()=>{
  expect(historyCursor(encoded(cursor),undefined)).toEqual(cursor);
  expect(historyCursor(undefined,encoded(cursor))).toEqual(cursor);
  expect(historyCursor(undefined,undefined)).toBeUndefined();
  for(const [before,after] of [[encoded(cursor),encoded(cursor)],[[encoded(cursor)],undefined],['',undefined],['a'.repeat(513),undefined],
    [encoded({...cursor,at:'2026-02-31 00:00:00+00'}),undefined],[encoded({...cursor,at:'tomorrow'}),undefined],['not_json',undefined]])
    expect(()=>historyCursor(before,after)).toThrow();
});
test('fetches the nearest previous rows in ascending order, with a strict cursor and user filter',async()=>{
  await new ReadingRepository().list('user','continue','pdf',cursor,'FILE',true);
  const [sql,values]=mockQuery.mock.calls[0];
  expect(sql).toContain('h.user_id=$1');expect(sql).toContain('(h.last_visited_at,h.id)>');
  expect(sql).toContain('ORDER BY h.last_visited_at ASC,h.id ASC LIMIT 21');
  expect(values).toEqual(['user','continue','pdf',cursor.at,cursor.id,'FILE']);
});
test('keeps the existing forward contract and checks opposite edges without hydrating sources',async()=>{
  const repo=new ReadingRepository();await repo.list('user','recent','',cursor);
  expect(mockQuery.mock.calls[0][0]).toContain('ORDER BY h.last_visited_at DESC,h.id DESC LIMIT 21');
  mockQuery.mockResolvedValue({rows:[{}]});expect(await repo.hasHistory('user','recent','',cursor,'',true)).toBe(true);
  const sql=mockQuery.mock.calls[1][0];expect(sql).toContain('SELECT 1');expect(sql).toContain('LIMIT 1');expect(sql).not.toContain('jsonb_agg');
});
