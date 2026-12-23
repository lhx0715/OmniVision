import { useEffect } from 'react';
import { useOmniVisionStore, ALL_CARD_TYPES, EXPANDABLE_CARDS } from '@/store/omnivision';
import { useExpand } from '@/hooks/useCardInteraction';

function focusSearch() {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="搜索查询"]');
  input?.focus();
  input?.select();
}

export function useKeyboardNav(abort?: () => void) {
  const { expand } = useExpand();

  useEffect(() => {
    let focusTimer: ReturnType<typeof setTimeout>;
    const onKeyDown = (event: KeyboardEvent) => {
      // 对话框和输入法优先处理按键，尤其是关闭弹层和取消中文输入时的 Esc。
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (document.querySelector('dialog[open], [role="dialog"]:not([aria-hidden="true"])')) return;
      const state = useOmniVisionStore.getState();
      if (state.archiveOpen) return;
      const key = event.key.toLowerCase();
      const active = document.activeElement;
      const editing = active instanceof HTMLElement &&
        (active.matches('input, textarea, select') || active.isContentEditable);

      if (key === 'escape') {
        if (state.phase === 'searching') abort?.();
        if (editing) active.blur();
        clearTimeout(focusTimer);
        state.setFocusedCardIndex(null);
        state.setExpandedCard(null);
        state.setFocusedTimelineIndex(null);
        return;
      }

      if (key === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        focusSearch();
        return;
      }
      if (editing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (key === 'q' || key === '/') {
        event.preventDefault();
        focusSearch();
        return;
      }

      if (state.phase !== 'results') return;
      if (/^[1-6]$/.test(key)) {
        const index = Number(key) - 1;
        const card = document.querySelector(`[data-card-type="${ALL_CARD_TYPES[index]}"]`);
        if (!card) return;
        clearTimeout(focusTimer);
        card.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
          block: 'center',
        });
        state.setFocusedCardIndex(index);
        focusTimer = setTimeout(() => state.setFocusedCardIndex(null), 2000);
        return;
      }

      if (state.compareMode) return;
      if (key === 'e' && !event.repeat && state.engineMode === 'live') {
        if (state.focusedCardIndex === null) return;
        const type = ALL_CARD_TYPES[state.focusedCardIndex];
        const card = state.cards[type];
        if (!card || !EXPANDABLE_CARDS.includes(type)) return;
        if (state.expandedCard === type) state.setExpandedCard(null);
        else void expand(type, card);
        return;
      }

      if (key === 'arrowleft' || key === 'arrowright') {
        const timeline = state.cards.timeline;
        if (!timeline || !('events' in timeline) || !timeline.events.length) return;
        if (!document.querySelector('[data-card-type="timeline"]')) return;
        event.preventDefault();
        const index = state.focusedTimelineIndex;
        const next = index === null ? 0 : index + (key === 'arrowleft' ? -1 : 1);
        state.setFocusedTimelineIndex(Math.max(0, Math.min(timeline.events.length - 1, next)));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearTimeout(focusTimer);
    };
  }, [abort, expand]);
}
