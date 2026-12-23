import type { CardType } from '@/types';

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : null;
}

function text(value: unknown, key: string): string {
  const result = field(value, key);
  return typeof result === 'string' || typeof result === 'number' ? String(result).trim() : '';
}

function rows(value: unknown, name: string): unknown[] {
  const list = field(value, name);
  return Array.isArray(list) ? list : [];
}

const join = (parts: string[], separator = ' · ') => parts.filter(Boolean).join(separator);

/** 支持历史收藏的旧版字段。缺失或损坏的卡片不会显示原始 JSON。 */
export function cardPreview(type: CardType, data: unknown): string {
  switch (type) {
    case 'verdict':
      return join([text(data, 'title'), text(data, 'subtitle')]) ||
        text(data, 'summary') || text(data, 'definition') || text(data, 'verdict');
    case 'timeline':
      return join(rows(data, 'events').slice(0, 2).map(e => join([text(e, 'year'), text(e, 'title')], ' ')));
    case 'achievements':
      return join(rows(data, 'items').slice(0, 2).map(i =>
        join([text(i, 'label') || text(i, 'title'), text(i, 'metric')], ' ')));
    case 'trends': {
      const series = rows(data, 'trends')[0];
      const points = rows(series, 'points');
      const latest = points[points.length - 1];
      return join([text(series, 'label'), text(latest, 'x'), text(latest, 'y')]) ||
        text(data, 'summary') || text(data, 'description');
    }
    case 'darkside':
      return join(rows(data, 'controversies').slice(0, 2).map(c => text(c, 'title')));
    case 'gameplay':
      return text(data, 'dynamics') || join(rows(data, 'relations').slice(0, 2).map(r =>
        join([text(r, 'from'), text(r, 'relation'), text(r, 'to')], ' '))) ||
        join(rows(data, 'stakeholders').slice(0, 3).map(s => text(s, 'name')));
    default:
      return '';
  }
}
