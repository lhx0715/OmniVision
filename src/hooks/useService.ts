import { createContext, useCallback, useEffect, useState } from 'react';

type Engine = 'mock' | 'live' | 'connecting' | 'offline';
type Service = { engine: Engine; accounts: boolean; modelUnavailable?: boolean };
const initial: Service = { engine: 'connecting', accounts: false };

export const ServiceContext = createContext(initial);

export function useService() {
  const [service, setService] = useState(initial);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    let disposed = false;
    setService(initial);
    fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!data.success || !['live', 'mock'].includes(data.engine)) throw new Error();
        if (!disposed) setService({
          engine: data.engine,
          accounts: data.accounts === true,
          modelUnavailable: data.engine === 'mock' && data.modelUnavailable === true,
        });
      })
      .catch(() => { if (!disposed) setService({ engine: 'offline', accounts: false }); })
      .finally(() => clearTimeout(timer));
    window.addEventListener('online', retry);
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener('online', retry);
    };
  }, [attempt, retry]);
  return { service, retry };
}
