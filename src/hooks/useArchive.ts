import { useEffect, useState } from 'react';
import { loadArchive } from '@/lib/archive';

export function useArchive() {
  const [entries, setEntries] = useState(loadArchive);
  useEffect(() => {
    const sync = () => setEntries(loadArchive());
    window.addEventListener('storage', sync);
    window.addEventListener('omnivision:archive', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('omnivision:archive', sync);
    };
  }, []);
  return entries;
}
