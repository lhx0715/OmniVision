import { useState, useEffect, useCallback } from 'react';
import { X, FileText, Lock } from 'lucide-react';
import { cn, isWebLink } from '@/lib/utils';
import type { CardType } from '@/types';
import { CARD_META, ENTITY_LABELS, type KnowledgeItem } from '@/lib/cardMeta';
import Collect from './Collect';
import ReportCard from './ReportCard';

const MAX_WIDTH_BY_CARD_TYPE: Record<CardType, string> = {
  verdict: 'max-w-5xl',
  timeline: 'max-w-2xl',
  achievements: 'max-w-4xl',
  trends: 'max-w-4xl',
  darkside: 'max-w-3xl',
  gameplay: 'max-w-3xl',
};

interface LibraryCardDetailProps {
  item: KnowledgeItem;
  onClose: () => void;
}

/**
 * 知识库卡片回看层 — 全屏覆盖
 *
 * 点击知识库条目后弹出，按 cardType 复用对应卡片组件 1:1 复现原始卡片完整内容。
 * 采用 z-[100]/backdrop-blur/角标/scan-line 档案风格，
 * 复用 GalleryCard 的 ESC + 遮罩点击 + body 滚动锁定关闭机制。
 */
export default function LibraryCardDetail({ item, onClose }: LibraryCardDetailProps) {
  const [fadingOut, setFadingOut] = useState(false);
  const meta = CARD_META[item.cardType];

  // 退出动画后再卸载，给淡出过渡留时间（明确退出路径，不会卡住）
  const handleClose = useCallback(() => {
    setFadingOut(true);
    setTimeout(onClose, 280);
  }, [onClose]);

  // ESC 关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleClose]);

  // body 滚动锁定（复用 GalleryCard.tsx:54-58 范式）
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div
      className={cn(
        'fixed inset-0 z-[100] flex flex-col overflow-hidden',
        'bg-zinc-950/80 backdrop-blur-md',
        'transition-opacity duration-300',
        fadingOut ? 'opacity-0' : 'opacity-100 animate-fade-in',
      )}
      role="dialog"
      aria-modal="true"
      aria-label={`档案回看: ${item.entityName}`}
    >
      {/* 背景层 — 档案库质感（采用 bg-grid / scan-line） */}
      <div className="absolute inset-0 bg-grid opacity-10 pointer-events-none" />
      <div className="absolute inset-0 scan-line opacity-20 pointer-events-none" />

      {/* 遮罩点击区 — 点空白关闭；内容容器是其兄弟节点，点卡片不会冒泡到此 */}
      <div className="absolute inset-0" onClick={handleClose} />

      {/* 内容容器 — 居中 + 可滚动 */}
      <div className="relative z-10 flex-1 flex items-start justify-center overflow-y-auto px-4 py-6 md:px-6 md:py-10">
        <div className={cn('w-full', MAX_WIDTH_BY_CARD_TYPE[item.cardType])}>
          <div className="relative">
            {/* 四角档案标记 */}
            <div className="absolute -top-1 -left-1 w-5 h-5 border-t-2 border-l-2 border-cyan-500/40 pointer-events-none" />
            <div className="absolute -top-1 -right-1 w-5 h-5 border-t-2 border-r-2 border-cyan-500/40 pointer-events-none" />
            <div className="absolute -bottom-1 -left-1 w-5 h-5 border-b-2 border-l-2 border-cyan-500/40 pointer-events-none" />
            <div className="absolute -bottom-1 -right-1 w-5 h-5 border-b-2 border-r-2 border-cyan-500/40 pointer-events-none" />

            {/* 档案头 */}
            <header className="relative flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-white/[0.06] bg-zinc-950/60">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="h-4 w-4 text-cyan-400/80 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[9px] font-mono text-zinc-600 tracking-[0.3em] uppercase mb-0.5">
                    DOSSIER · {meta.label}
                  </div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base md:text-lg font-semibold text-zinc-100 truncate">
                      {item.entityName}
                    </h2>
                    {item.entityType && (
                      <span className="text-[9px] font-mono text-zinc-600 border border-white/[0.06] rounded px-1 py-0.5 shrink-0">
                        {ENTITY_LABELS[item.entityType] || item.entityType}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Collect cloud={item} />
                <div className="hidden sm:flex max-w-36 truncate flex-col items-end text-[9px] font-mono text-zinc-600 leading-tight">
                  <span>SOURCE: {item.sourceQuery}</span>
                  <span>FILED: {new Date(item.savedAt).toLocaleString('zh-CN')}</span>
                </div>
                <span
                  className={cn(
                    'inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-mono tracking-wider uppercase',
                    `bg-${meta.color}-500/10 text-${meta.color}-400 border border-${meta.color}-500/20`,
                  )}
                >
                  {meta.label}
                </span>
                <button
                  type="button"
                  onClick={handleClose}
                  title="关闭 (ESC)"
                  aria-label="关闭"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.06] bg-zinc-950/60 text-zinc-400 hover:text-zinc-100 hover:border-white/20 transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </header>

            {/* 卡片渲染区 — 复用卡片组件，data 来自 item.cardPayload */}
            <div className="relative bg-zinc-950/40 p-4 md:p-6 min-h-[50vh]">
              {item.cardPayload ? (
                <ReportCard type={item.cardType} data={item.cardPayload} />
              ) : (
                <div className="py-12 text-center text-zinc-500 text-sm font-mono">
                  档案数据缺失
                </div>
              )}
            </div>

            {!!item.sources?.length&&<section className="px-6 pb-5 text-sm space-y-2">
              <h3>参考来源</h3>
              {item.sources.map((s,i)=>isWebLink(s.url)&&<a key={i} className="block text-emerald-300 break-words"
                href={s.url} target="_blank" rel="noreferrer">{s.title} ↗</a>)}
            </section>}
            {/* 档案脚注 */}
            <footer className="flex items-center justify-between px-5 py-2 border-t border-white/[0.06] bg-zinc-950/60 text-[9px] font-mono text-zinc-600 tracking-wider uppercase">
              <div className="flex items-center gap-2">
                <Lock className="h-3 w-3 text-emerald-500/40" />
                <span>DECRYPTED · ARCHIVE REVIEW</span>
              </div>
              <span>REF. {item.id.slice(0, 8).toUpperCase()}</span>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}
