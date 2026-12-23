import { useState } from 'react';
import { ArrowUpRight, ChevronDown, Compass, History } from 'lucide-react';
import { useArchive } from '@/hooks/useArchive';
import type { ArchiveEntry } from '@/lib/archive';
import type { DemoTopic } from '@shared/demo';

const topics: { topic: DemoTopic; cover: string; kind: string; hint: string }[] = [
  { topic: '马斯克', cover: 'spacex', kind: '人物', hint: '电动汽车与商业航天' },
  { topic: '比特币', cover: 'bitcoin', kind: '技术', hint: '数字货币与区块链' },
  { topic: '2008 年金融危机', cover: 'finance', kind: '事件', hint: '美国住房市场与就业' },
  { topic: '世界杯', cover: 'cup', kind: '体育', hint: '决赛圈参赛规模的变化' },
  { topic: '乔布斯', cover: 'apple', kind: '人物', hint: '苹果与数字音乐' },
  { topic: 'iPhone', cover: 'iphone', kind: '产品', hint: '触屏手机的早期增长' },
];

interface Props {
  search: (query: string) => void;
  revisit: (entry: ArchiveEntry) => void;
  openArchive: () => void;
}

export default function Discover({ search, revisit, openArchive }: Props) {
  const [all, setAll] = useState(false);
  const recent = useArchive().slice(0, 4);
  return (
    <section className="discover" aria-labelledby="discover-title">
      <div className="section-heading">
        <h2 id="discover-title"><Compass />探索主题</h2>
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? '收起' : '查看全部'}<ChevronDown className={all ? 'rotate-180' : ''} />
        </button>
      </div>
      <div className={`topic-grid ${all ? 'all' : ''}`}>
        {topics.slice(0, all ? topics.length : 4).map(({ topic, cover, kind, hint }) =>
          <button key={topic} className="topic" type="button" onClick={() => search(topic)} aria-label={`检索${topic}`}>
            <img src={`/topics/${cover}.webp`} alt="" width="720" height="450" />
            <span className="topic-kind">{kind}</span>
            <span className="topic-label">{topic === '马斯克' ? '埃隆·马斯克' : topic}</span>
            <span className="topic-hint">{hint}</span>
            <ArrowUpRight aria-hidden />
          </button>)}
      </div>
      {recent.length > 0 && <div className="recent">
        <h2><History />最近检索</h2>
        {recent.map(item => <button key={item.query} onClick={() => revisit(item)}>{item.query}</button>)}
        <button onClick={openArchive}>更多<ArrowUpRight /></button>
      </div>}
    </section>
  );
}
