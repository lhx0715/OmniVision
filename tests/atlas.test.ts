import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aliasHints, atlasKey, atlasPath, atlasWindow, buildAtlas, causalLabel,
  clusterAtlas, localAtlas, renameInAtlas, serializeAtlas,
} from '../src/workbench/atlasModel';
import { atlasBounds, atlasLayout, edgeTracks } from '../src/workbench/atlasLayout';
import { kit } from '../src/workbench/kit';
import type { Doc, Draft } from '../src/workbench/types';

function doc(id:string, value:Partial<Draft> = {}):Doc {
  return {
    id, title:'资料'+id, kind:'note', text:'记录', summary:'', folder:'', pinned:false, tags:[], sources:[],
    originId:'', entities:[], relations:[], createdAt:Number(id), updatedAt:Number(id), ...value,
  };
}
const records = kit.map((d,i) => doc(String(i),d));

test('图谱来源按资料去重，修改专题或删除只影响依赖该资料的关系', () => {
  const other = doc('9', {folder:'私人',relations:[records[0].relations[0]]});
  const both = buildAtlas([...records,other]);
  assert.equal(both.edges.length,16);
  assert.equal(both.edges[0].mentions.length,2);
  assert.equal(buildAtlas([...records,other], {folder:'私人'}).edges[0].mentions.length,1);
  const removed = buildAtlas(records.slice(1));
  assert.ok(!removed.nodes.has('乔布斯'));
  assert.ok(removed.nodes.get('苹果')?.edges.length);
  const json = JSON.parse(serializeAtlas(removed));
  assert.equal(json.edges[0].evidence[0].document,'1');
  assert.equal(json.edges[0].evidence[0].url,records[1].sources[0].url);
});

test('最短路径保留原始方向，可选仅沿箭头，局部视图半径按边数计算', () => {
  const g = buildAtlas(records);
  assert.deepEqual(atlasPath(g,'乔布斯','iphone',true)?.ids,['乔布斯','苹果','iphone']);
  assert.equal(atlasPath(g,'iphone','乔布斯',true),null);
  assert.equal(atlasPath(g,'缺失','乔布斯'),null);
  assert.equal(atlasPath(g,'iphone','乔布斯')?.edges[0].from,'苹果');
  assert.equal(localAtlas(g,'苹果',1).nodes.size,7);
  assert.ok(localAtlas(g,'苹果',2).nodes.has('多点触控'));
  const hints = buildAtlas([doc('1',{entities:['甲','乙','丙']})]);
  assert.equal(hints.edges.length,2);
  assert.equal(atlasPath(hints,'丙','乙',true),null);
  assert.equal(buildAtlas([doc('1',{entities:['甲','乙']})],{explicit:true}).edges.length,0);
});

test('回放支持入库顺序和事件年份，因果视图区分推断、共现与否定', () => {
  assert.equal(buildAtlas([...records].reverse(),{count:1}).edges.length,4);
  assert.equal(buildAtlas(records,{maxYear:1976}).edges.length,2);
  const cause = buildAtlas(records,{causal:true});
  assert.equal(cause.edges.length,1);
  assert.equal(cause.edges[0].inferred,true);
  assert.equal(buildAtlas(records,{causal:true,explicit:true}).edges.length,0);
  assert.equal(causalLabel('先后发生'),false);
  assert.equal(causalLabel('没有影响'),false);
});

test('合并实体仅更新图谱标注，保留正文和证据，移除自循环', () => {
  const item = doc('1',{entities:['伊隆·马斯克','Elon Musk'],relations:[
    {from:'Elon Musk', to:'SpaceX', relation:'创立',evidence:'原文'},
    {from:'伊隆·马斯克',to:'Elon Musk',relation:'译名'},
  ]});
  assert.equal(aliasHints(buildAtlas([item])).length,1);
  assert.equal(atlasKey(' Ｅｌｏｎ  MUSK '),'elon musk');
  const plan = renameInAtlas([item],'Elon Musk','伊隆·马斯克');
  assert.equal(plan.loops,1);
  assert.deepEqual(plan.changes[0].changes.entities,['伊隆·马斯克']);
  assert.deepEqual(plan.changes[0].changes.relations,[{...item.relations[0],from:'伊隆·马斯克'}]);
  assert.equal(plan.changes[0].changes.text,undefined);
  assert.equal(item.relations.length,2);
});

test('社群和布局稳定，平行关系可以分别选中，大图显示截断不影响全局寻路', () => {
  const g = buildAtlas(records);
  const groups = clusterAtlas(g);
  assert.ok(groups.length >= 2);
  assert.equal(groups.flat().length,g.nodes.size);
  const dots = atlasLayout(g,'cluster',groups,'',1.6);
  const b = atlasBounds(dots);
  assert.ok(b.width > 0 && b.height > 0 && Number.isFinite(b.x));
  assert.deepEqual(dots,atlasLayout(g,'cluster',groups,'',1.6));
  const edge = g.edges[0];
  const tracks = edgeTracks([edge,{...edge,from:edge.to,to:edge.from}],dots);
  assert.notEqual(tracks[0].y,tracks[1].y);
  const chain = buildAtlas([doc('1',{relations:Array.from({length:900},(_,i)=>({from:String(i),to:String(i+1),relation:'前往'}))})]);
  const win = atlasWindow(chain,['900']);
  assert.equal(win.nodes.size,150);
  assert.ok(win.nodes.has('900') && win.nodes.has('899'));
  assert.equal(atlasPath(chain,'0','900',true)?.edges.length,900);
});
