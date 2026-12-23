import { useCallback, useEffect, useRef } from 'react';
import { useOmniVisionStore as store } from '@/store/omnivision';
import { streamError, streamText } from '@/lib/postSse';
import type { CardType, CardData } from '@/types';

/** 关闭卡片、切换结果和组件卸载都要中止请求，避免旧回答写到新卡片上。 */
function useCardStream() {
  const active = useRef<(() => void) | null>(null);
  const cancel = useCallback(() => active.current?.(), []);
  useEffect(() => cancel, [cancel]);

  const run = useCallback(async (
    cardType: CardType,
    payload: CardData,
    question?: string,
  ) => {
    const state = store.getState();
    const { query, entityType } = state;
    const expanding = question === undefined;
    const isCurrent = () => {
      const current = store.getState();
      return current.phase === 'results' && !current.compareMode && current.engineMode === 'live'
        && current.query === query && current.cards[cardType] === payload;
    };
    if (!isCurrent()) return;
    if (expanding) {
      state.setExpandedCard(cardType);
      if (state.expansions[cardType]?.complete || state.expansions[cardType]?.loading) return;
    }

    cancel();
    const controller = new AbortController();
    const { signal } = controller;
    const update = (text: string, loading: boolean, complete = false) => {
      if (!isCurrent()) return;
      if (expanding) {
        state.setExpansion(cardType, { content: text, loading, complete });
      } else {
        state.setAsk(cardType, { question, answer: text, loading });
      }
    };
    const abort = () => {
      if (signal.aborted) return;
      controller.abort();
      update('已取消', false);
    };
    active.current = abort;
    const unsubscribe = store.subscribe((current) => {
      if (!isCurrent() || (expanding && current.expandedCard !== cardType)) abort();
    });

    update('', true);
    let content = '';
    try {
      await streamText(
        expanding ? '/api/expand' : '/api/ask',
        { cardType, payload, query, entityType, question },
        signal,
        (text) => {
          content = text;
          update(text, true);
        },
      );
      if (!signal.aborted) update(content, false, true);
    } catch (error) {
      if (!signal.aborted) update(streamError(error), false);
    } finally {
      unsubscribe();
      if (active.current === abort) active.current = null;
    }
  }, [cancel]);

  return { run, cancel };
}

export function useExpand() {
  const { run, cancel } = useCardStream();
  return { expand: run, cancel };
}

export function useAsk() {
  const { run, cancel } = useCardStream();
  const ask = useCallback((type: CardType, data: CardData, question: string) => {
    if (question.trim()) return run(type, data, question.trim());
  }, [run]);
  return { ask, cancel };
}
