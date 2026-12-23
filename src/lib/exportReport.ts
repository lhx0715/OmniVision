import type { CardData, CardType, EntityType, IntelSource } from '@/types';
import type { CacheStatus } from './resultCache';
import { isWebLink } from './utils';

export interface ReportSection {
  query: string;
  entityType: EntityType | null;
  cards: Partial<Record<CardType, CardData>>;
  sources: IntelSource[];
}

export interface ReportParams extends ReportSection {
  fileNo: string;
  engineMode: 'live' | 'mock' | null;
  cacheStatus: CacheStatus;
  generatedAt?: number;
  compare?: ReportSection;
  summary?: string;
}

type Row = [string, string, string?];
type Block = { title: string; rows: Row[] };

// Both formats use every available card, independent of the selected tab or page.
export function blocks({ cards }: ReportSection): Block[] {
  const { verdict, timeline, achievements, trends, darkside, gameplay } = cards;
  const out: Block[] = [];
  if (verdict && 'title' in verdict) out.push({
    title: '全景概览',
    rows: [[verdict.title, verdict.subtitle, verdict.tags?.join(' · ')]],
  });
  if (timeline && 'events' in timeline) out.push({
    title: '关键时间线',
    rows: timeline.events.map(e => [e.year, e.title, e.description]),
  });
  if (achievements && 'items' in achievements) out.push({
    title: '关键数据',
    rows: achievements.items.map(i => [i.label, i.metric, i.context]),
  });
  if (trends && 'trends' in trends) for (const series of trends.trends) out.push({
    title: ['趋势分析', series.label, trends.xLabel, trends.yLabel].filter(Boolean).join(' · '),
    rows: series.points.map(p => [p.x, String(p.y)]),
  });
  if (darkside && 'controversies' in darkside) out.push({
    title: '争议与局限',
    rows: darkside.controversies.map(c => [c.title, c.detail]),
  });
  if (gameplay && 'stakeholders' in gameplay) {
    out.push({
      title: '利益相关方',
      rows: [...gameplay.stakeholders.map<Row>(s => [s.name, s.position, s.interest]), ['相互影响', gameplay.dynamics]],
    });
    if (gameplay.relations?.length) out.push({
      title: '关系网络', rows: gameplay.relations.map(r => [r.from, r.relation, r.to]),
    });
  }
  return out;
}

function text(value: string) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function md(value: string) {
  return text(value).replace(/([\\`*_[\]{}#|!~])/g, '\\$1').replace(/\r?\n/g, ' ');
}

function report(p: ReportParams) {
  const sections = p.compare ? [p, p.compare] : [p];
  const modes = { fresh: '', cached: '服务器缓存', stale: '已过期的缓存，请重新核实', snapshot: '本次会话快照' };
  const note = [
    p.engineMode === 'live' ? '模型生成，请核对原始来源' : '本地历史示例，非实时资料',
    modes[p.cacheStatus],
    p.generatedAt && (p.compare ? '较早生成于 ' : '生成于 ') + new Date(p.generatedAt).toLocaleString('zh-CN'),
    '导出于 ' + new Date().toLocaleString('zh-CN'), p.fileNo,
  ].filter(Boolean).join(' · ');
  return { title: sections.map(s => s.query).join(' vs '), note, sections };
}

export function generateReportMarkdown(p: ReportParams) {
  const { title, note, sections } = report(p);
  const lines = [`# ${md(title)}`, '', `OmniVision · ${md(note)}`, ''];
  if (p.summary) lines.push('## 对比摘要', '', ...p.summary.replace(/\*\*/g, '').split('\n').map(md), '');
  for (const section of sections) {
    if (p.compare) lines.push(`## ${md(section.query)}`, '');
    for (const block of blocks(section)) {
      lines.push(`### ${md(block.title)}`, '');
      for (const [name, value, detail] of block.rows) {
        lines.push(`- **${md(name)}** ${md(value)}${detail ? ' · ' + md(detail) : ''}`);
      }
      lines.push('');
    }
    if (section.sources.length) lines.push('### 参考来源', '');
    for (const source of section.sources) {
      if (!isWebLink(source.url)) continue;
      const href = new URL(source.url).href.replace(/\(/g, '%28').replace(/\)/g, '%29');
      lines.push(`- [${md(source.title)}](${href})`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function generateReportHTML(p: ReportParams) {
  const { title, note, sections } = report(p);
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<title>${text(title)} · 全知视界</title>
<style>
  body{max-width:780px;margin:3rem auto;padding:0 5%;font:15px/1.7 system-ui,sans-serif;color:#182936;overflow-wrap:anywhere}
  header{border-bottom:2px solid #157e74;padding-bottom:18px}h1,h2,h3{line-height:1.4;break-after:avoid}h2{margin-top:2em}h3,b,a{color:#12655e}
  h3{margin:1.8em 0 .4em}p{white-space:pre-wrap}small,header div{color:#506472;font-size:13px}
  li{padding:6px 0;border-bottom:1px solid #dce5ee;break-inside:avoid}ul{list-style:none;padding:0}
  ul strong{margin-right:1em}small{display:block}ol{padding-left:1.5em}ol small{font-size:11px}
  @media print{body{margin:0;padding:0;font-size:11pt}}@page{size:A4;margin:1.8cm}
</style></head><body>
<header><b>OmniVision 全知视界</b><h1>${text(title)}</h1><div>${text(note)}</div></header>
${p.summary ? '<h2>对比摘要</h2><p>' + text(p.summary.replace(/\*\*/g,'')) + '</p>' : ''}
${sections.map(section => {
  const links = section.sources.filter(s => isWebLink(s.url));
  return `${p.compare ? '<h2>' + text(section.query) + '</h2>' : ''}
    ${blocks(section).map(block => `<h3>${text(block.title)}</h3><ul>
      ${block.rows.map(([name,value,detail]) => `<li><strong>${text(name)}</strong>${text(value)}
        ${detail ? '<small>' + text(detail) + '</small>' : ''}</li>`).join('')}
    </ul>`).join('')}
    ${links.length ? '<h3>参考来源</h3><ol>' + links.map(s => `<li><a rel="noreferrer" href="${text(s.url)}">${text(s.title)}</a><small>${text(s.url)}</small></li>`).join('') + '</ol>' : ''}`;
}).join('')}
</body></html>`;
}
