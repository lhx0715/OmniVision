import { AlertCircle } from 'lucide-react';

export default function AccountNotice({ error, retry, dismiss }: {
  error: string | null;
  retry?: () => void;
  dismiss?: () => void;
}) {
  if (!error) return null;
  return (
    <div role="alert" className="relative z-30 my-3 flex items-center gap-2 rounded-lg border border-amber-400/25 bg-zinc-950 px-3 py-2 text-xs text-amber-200">
      <AlertCircle className="size-4 shrink-0" />
      <span className="flex-1 break-words">{error}</span>
      {retry && <button className="shrink-0 underline" onClick={retry}>重新加载</button>}
      {dismiss && <button className="shrink-0 underline" onClick={dismiss}>关闭</button>}
    </div>
  );
}
