import { ALL_CARD_TYPES, type ViewMode } from '@/store/omnivision';
import type { CardType } from '@/types';

export const VIEW_CARDS: Record<ViewMode, CardType[]> = {
  all: ALL_CARD_TYPES,
  positive: ['verdict', 'timeline', 'achievements', 'trends'],
  critical: ['verdict', 'darkside'],
  game: ['verdict', 'gameplay'],
};

// 有完整时间线和两张数据卡时采用非对称布局。其他维度按现有资料成对排列。
export function reportSpan(type: CardType, visible: CardType[]) {
  if (type === 'verdict') return 'md:col-span-6';
  const dataCards = VIEW_CARDS.positive;
  const complete = dataCards.every(t => visible.includes(t));
  if (complete && dataCards.includes(type)) {
    return type === 'timeline' ? 'md:col-span-2 md:row-span-2' : 'md:col-span-4';
  }
  const rest = visible.filter(t => t !== 'verdict' && !(complete && dataCards.includes(t)));
  return rest.length % 2 && rest.at(-1) === type ? 'md:col-span-6' : 'md:col-span-3';
}
