import type { CardType, CardData, EntityType, IntelSource, SourceStats } from '@/types';

export type CacheStatus = 'fresh' | 'cached' | 'stale' | 'snapshot';

export interface ResultSnapshot {
  query: string;
  entityType: EntityType | null;
  engineMode: 'live' | 'mock' | null;
  cacheStatus?: CacheStatus;
  generatedAt?: number | null;
  cards: Partial<Record<CardType, CardData>>;
  sources: IntelSource[];
  images: string[];
  sourceStats: SourceStats | null;
  savedAt: number;
}

// 仅在当前标签页保留搜索结果。按最近使用顺序淘汰，与服务端缓存的有效期一致。
const MAX_ENTRIES = 20;
const TTL = 24 * 60 * 60 * 1000;
const cache = new Map<string, ResultSnapshot>();

function makeKey(query: string, entityType: EntityType | null): string {
  return JSON.stringify([query.trim(), entityType]);
}

export function saveResultSnapshot(snapshot: Omit<ResultSnapshot, 'savedAt'>): void {
  if (!snapshot.query.trim() || !Object.keys(snapshot.cards).length) return;
  const key = makeKey(snapshot.query, snapshot.entityType);
  cache.delete(key);
  cache.set(key, { ...snapshot, savedAt: Date.now() });
  if (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

export function getResultSnapshot(
  query: string,
  entityType: EntityType | null,
): ResultSnapshot | null {
  const key = makeKey(query, entityType);
  const snapshot = cache.get(key);
  if (!snapshot) return null;
  cache.delete(key);
  if (Date.now() - snapshot.savedAt >= TTL) return null;
  cache.set(key, snapshot);
  // 后端生成时间可能早于本地保存时间。回看时仍需提示已过期。
  if (snapshot.generatedAt && Date.now() - snapshot.generatedAt >= TTL) {
    return { ...snapshot, cacheStatus: 'stale' };
  }
  return snapshot;
}

export function clearResultSnapshots(query?: string): void {
  if (query === undefined) {
    cache.clear();
    return;
  }
  for (const [key, snapshot] of cache) {
    if (snapshot.query.trim() === query.trim()) cache.delete(key);
  }
}
