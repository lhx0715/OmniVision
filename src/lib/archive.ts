import type { EntityType } from '@/types';

export interface ArchiveEntry {
  query: string;
  entityType: EntityType | null;
  engineMode: 'live' | 'mock';
  timestamp: number;
}

const STORAGE_KEY = 'omnivision_archive';
const MAX_ENTRIES = 50;

/** 从 localStorage 加载档案列表 */
export function loadArchive(): ArchiveEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is ArchiveEntry =>
        e &&
        typeof e.query === 'string' && e.query.trim().length > 0 && e.query.length <= 404 &&
        Number.isFinite(e.timestamp) &&
        (e.engineMode === 'live' || e.engineMode === 'mock') &&
        (e.entityType === null || e.entityType === 'HUMAN' || e.entityType === 'EVENT' || e.entityType === 'ITEM'),
    ).slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

function write(entries: ArchiveEntry[]): boolean {
  try {
    if (entries.length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    else window.localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event('omnivision:archive'));
    return true;
  } catch {
    return false;
  }
}

export function saveArchiveEntry(entry: ArchiveEntry): boolean {
  const others = loadArchive().filter(e => e.query !== entry.query);
  return write([entry, ...others].slice(0, MAX_ENTRIES));
}

export function clearArchive(query?: string): boolean {
  return write(query === undefined ? [] : loadArchive().filter(e => e.query !== query));
}

/** 将时间戳格式化为相对时间字符串 */
export function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;
  const sec = Math.floor(diff / 1000);
  const min = Math.floor(sec / 60);
  const hour = Math.floor(min / 60);
  const day = Math.floor(hour / 24);

  if (sec < 60) return '刚刚';
  if (min < 60) return `${min}分钟前`;
  if (hour < 24) return `${hour}小时前`;
  if (day < 30) return `${day}天前`;
  // 超过 30 天显示日期
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}
