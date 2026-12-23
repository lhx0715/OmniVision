import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateReportHTML, generateReportMarkdown, type ReportParams } from '../src/lib/exportReport';
import { detectCompare } from '../src/lib/compare';
import { clearArchive, loadArchive, saveArchiveEntry } from '../src/lib/archive';

test('reports preserve precise trend values and provenance, without active markup from titles or links', () => {
  const p: ReportParams = {
    engineMode: 'live', cacheStatus: 'stale', query: '<图谱>', entityType: 'ITEM', fileNo: 'OV-X',
    sources: [{ title: '外部资料', url: 'https://example.org/a?b=1&c=2' }, { title: '坏链接', url: 'data:text/html,bad' }],
    cards: { trends: { trends: [{ label: '收益', points: [{x:'2020', y:3.125}] }] } },
    compare: { query: 'B', entityType: 'EVENT', sources: [], cards: { verdict: {title:'第二项', subtitle:'', tags:[]} } },
    summary: '<div>仅供对照</div>',
  };
  for (const render of [generateReportHTML,generateReportMarkdown]) {
    const output = render(p);
    for (const item of ['3.125','过期','第二项','仅供对照','外部资料']) assert.ok(output.includes(item));
    assert.doesNotMatch(output, /data:text|<图谱>|<div>仅供/);
  }
});

test('aligned single-character items work without splitting ordinary words', () => {
  assert.deepEqual(detectCompare('甲 vs 乙'), {isCompare:true,queryA:'甲',queryB:'乙'});
  assert.equal(detectCompare('和平').isCompare,false);
});

test('archive recovers from bad storage, deduplicates, bounds history, and supports deletion', t => {
  const storage = new Map();
  const historyWindow = Object.assign(new EventTarget(), {localStorage: {
    setItem: (key,value) => storage.set(key,value),
    getItem: key => storage.get(key),
    removeItem: key => storage.delete(key),
  }});
  Object.defineProperty(globalThis,'window',{value:historyWindow,configurable:true});
  t.after(() => Reflect.deleteProperty(globalThis,'window'));
  storage.set('omnivision_archive','invalid');
  assert.deepEqual(loadArchive(),[]);
  for (let i=0;i<55;i++) saveArchiveEntry({query:String(i),entityType:null,engineMode:'live',timestamp:i});
  saveArchiveEntry({query:'10',entityType:null,engineMode:'mock',timestamp:90});
  assert.equal(loadArchive().length,50);
  assert.equal(loadArchive()[0].query,'10');
  clearArchive('10');
  assert.equal(loadArchive().length,49);
  clearArchive();
  assert.deepEqual(loadArchive(),[]);
});
