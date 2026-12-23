import { useOmniVisionStore as store, ALL_CARD_TYPES, type AgentProgress } from '@/store/omnivision';
import { detectCompare } from '@/lib/compare';
import { postSse, streamError, streamText } from '@/lib/postSse';
import type { CardType, CardData, EntityType, ClarifyOption, IntelSource, SourceStats } from '@/types';

interface SearchEvent extends Partial<AgentProgress> {
  type?: string;
  engine?: 'live' | 'mock';
  needsClarify?: boolean;
  done?: boolean;
  cached?: boolean;
  stale?: boolean;
  generatedAt?: number;
  blocked?: boolean;
  reason?: string;
  layer?: 'dict' | 'llm';
  options?: ClarifyOption[];
  cardType?: CardType;
  payload?: CardData;
  entityType?: EntityType;
  sources?: IntelSource[];
  images?: string[];
  source_stats?: SourceStats;
}

type Side = 'A' | 'B';

function handleEvent(event: SearchEvent, side: Side, query: string): boolean | void {
  const state = store.getState();
  const primary = side === 'A';
  if (event.blocked) {
    state.clearCards();
    store.setState({
      phase: 'blocked',
      blockInfo: {
        reason: event.reason || '请修改输入内容后重试',
        layer: event.layer ?? 'llm',
        query,
        inCompare: state.compareMode,
        compareSide: state.compareMode ? side : undefined,
        timestamp: Date.now(),
      },
    });
    return true;
  }

  if (event.type === 'clarify' || event.needsClarify) {
    if (state.compareMode) throw new Error('存在多种含义，请使用更具体的名称后再对比');
    if (!event.options?.length) throw new Error('请使用更具体的名称后再搜索');
    store.setState({ phase: 'clarifying', clarifyOptions: event.options, streamingCards: [] });
    return true;
  }

  // 两路对比仅共用 A 的进度条。B 的图片和信源统计不能覆盖 A 的内容。
  if (
    primary && event.type === 'agent_step' &&
    typeof event.step === 'number' && typeof event.maxSteps === 'number' && event.maxSteps > 0
  ) {
    state.setAgentProgress({
      ...event,
      step: event.step,
      maxSteps: event.maxSteps,
      thought: event.thought ?? '',
      timestamp: Date.now(),
    });
  }
  if (event.engine && (primary || !state.engineMode)) state.setEngineMode(event.engine);
  if (primary && event.source_stats) state.setSourceStats(event.source_stats);
  if (primary && event.images) state.setImages(event.images);
  if (event.sources) (primary ? state.setSources : state.setSourcesB)(event.sources);
  if (event.entityType) (primary ? state.setEntityType : state.setEntityTypeB)(event.entityType);
  if (event.cardType && ALL_CARD_TYPES.includes(event.cardType) && event.payload) {
    (primary ? state.addCard : state.addCardB)(event.cardType, event.payload);
  }

  if (event.done || event.type === 'done') {
    const current = store.getState();
    if (!Object.keys(primary ? current.cards : current.cardsB).length) {
      throw new Error('未获取到卡片，请换个关键词或稍后重试');
    }
    (primary ? state.setStreamingCards : state.setStreamingCardsB)([]);
    // 对比时保守展示两侧最早的生成时间和最旧的缓存状态。
    if (event.stale) state.setCacheStatus('stale');
    else if (event.cached && current.cacheStatus === 'fresh') state.setCacheStatus('cached');
    if (typeof event.generatedAt === 'number' && event.generatedAt > 0) {
      store.setState({ generatedAt: Math.min(event.generatedAt, current.generatedAt ?? Infinity) });
    }
  }
}

async function search(
  query: string,
  side: Side,
  signal: AbortSignal,
  refresh: boolean,
  entityType?: EntityType,
) {
  try {
    await postSse<SearchEvent>('/api/search', { query, entityType, refresh }, signal, (event) =>
      handleEvent(event, side, query),
    );
  } catch (error) {
    if (!store.getState().compareMode || signal.aborted) throw error;
    throw new Error(`「${query}」${streamError(error)}`);
  }
}

async function summarize(queryA: string, queryB: string, signal: AbortSignal) {
  const state = store.getState();
  state.setCompareSummaryLoading(true);
  try {
    await streamText(
      '/api/compare',
      { queryA, queryB, cardsA: state.cards, cardsB: state.cardsB },
      signal,
      state.setCompareSummary,
    );
  } catch (error) {
    // 摘要失败仍可阅读双方的卡片。
    if (!signal.aborted) {
      state.setCompareSummary('');
      state.setError(`对比摘要未生成。${streamError(error)}`);
    }
  } finally {
    if (!signal.aborted) state.setCompareSummaryLoading(false);
  }
}

/** 与唯一的看板 store 对应，一次搜索（包括两路对比和摘要）只由一个控制器管理。 */
let active: AbortController | null = null;

async function run(
  query: string,
  refresh: boolean,
  entityType?: EntityType,
  compare?: [string, string],
) {
  active?.abort();
  const controller = new AbortController();
  const { signal } = controller;
  active = controller;
  store.getState().beginSearch(query, entityType ?? null, compare);

  // 重置、快照恢复或某一侧被拦截时，也要立即停止仍在进行的请求。
  const unsubscribe = store.subscribe((state) => {
    if (state.phase !== 'searching') controller.abort();
  });

  try {
    if (compare) {
      await Promise.all([
        search(compare[0], 'A', signal, refresh),
        search(compare[1], 'B', signal, refresh),
      ]);
      if (signal.aborted) return;
      await summarize(compare[0], compare[1], signal);
    } else {
      await search(query, 'A', signal, refresh, entityType);
    }
    if (signal.aborted) return;
    const state = store.getState();
    state.pushHistory(query, compare ? null : state.entityType);
    state.setPhase('results');
  } catch (error) {
    if (!signal.aborted) store.getState().cancelSearch(streamError(error));
  } finally {
    unsubscribe();
    if (active === controller) active = null;
  }
}

export const searchSession = {
  start(query: string, entityType?: EntityType, refresh = false) {
    return run(query.trim(), refresh, entityType);
  },
  startCompare(a: string, b: string, refresh = false) {
    const original = store.getState().query;
    const parsed = detectCompare(original);
    const query = parsed.queryA === a && parsed.queryB === b ? original : `${a} vs ${b}`;
    return run(query, refresh, undefined, [a, b]);
  },
  abort() {
    if (!active || active.signal.aborted) return;
    active.abort();
    active = null;
    store.getState().cancelSearch();
  },
};
