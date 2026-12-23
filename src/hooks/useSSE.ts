import { useEffect } from 'react';
import { searchSession } from '@/lib/searchSession';

export function useSSE() {
  useEffect(() => searchSession.abort, []);
  return searchSession;
}
