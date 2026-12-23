import type {
  CardType,
  CardData,
  VerdictCardData,
  TimelineCardData,
  AchievementsCardData,
  DarksideCardData,
  GameplayCardData,
  TrendCardData,
} from '@/types';
import VerdictCard from './cards/VerdictCard';
import TimelineCard from './cards/TimelineCard';
import AchievementsCard from './cards/AchievementsCard';
import DarksideCard from './cards/DarksideCard';
import GameplayCard from './cards/GameplayCard';
import TrendCard from './cards/TrendCard';

interface Props {
  type: CardType;
  data: CardData;
  onTagClick?: (tag: string) => void;
}

export default function ReportCard({ type, data, onTagClick }: Props) {
  switch (type) {
    case 'verdict':
      return <VerdictCard data={data as VerdictCardData} onTagClick={onTagClick} />;
    case 'timeline':
      return <TimelineCard data={data as TimelineCardData} />;
    case 'achievements':
      return <AchievementsCard data={data as AchievementsCardData} />;
    case 'darkside':
      return <DarksideCard data={data as DarksideCardData} />;
    case 'gameplay':
      return <GameplayCard data={data as GameplayCardData} />;
    case 'trends':
      return <TrendCard data={data as TrendCardData} />;
    default:
      return null;
  }
}
