import { useRef, useState } from 'react';
import { Download, X, FileText, Clipboard, Printer } from 'lucide-react';
import { useOmniVisionStore } from '@/store/omnivision';
import { generateReportHTML, generateReportMarkdown, type ReportParams } from '@/lib/exportReport';

export default function ExportButton({ fileNo }: { fileNo: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState('');

  async function save(format: 'html' | 'md' | 'clipboard') {
    try {
      const s = useOmniVisionStore.getState();
      const report: ReportParams = {
        fileNo, engineMode: s.engineMode, cacheStatus: s.cacheStatus, generatedAt: s.generatedAt,
        query: s.compareMode ? s.compareQueryA : s.query, cards: s.cards, entityType: s.entityType, sources: s.sources,
        compare: s.compareMode ? { query: s.compareQueryB, cards: s.cardsB, entityType: s.entityTypeB, sources: s.sourcesB } : undefined,
        summary: s.compareSummary,
      };
      if (format === 'clipboard') {
        await navigator.clipboard.writeText(generateReportMarkdown(report));
        setMessage('已复制 Markdown 文本');
        return;
      }
      const html = format === 'html';
      const body = html ? generateReportHTML(report) : generateReportMarkdown(report);
      const blob = new Blob([body], {type: html ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8'});
      const link = document.createElement('a');
      link.download = `OmniVision_${s.query.replace(/[\\/:*?"<>|]/g,'_').slice(0,54)}_${fileNo}.${format}`;
      link.href = URL.createObjectURL(blob);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      dialog.current?.close();
    } catch {
      setMessage(format === 'clipboard' ? '无法访问剪贴板，请下载 Markdown 文件。' : '下载失败，请重试。');
    }
  }

  return <>
    <button type="button" onClick={() => { setMessage(''); dialog.current?.showModal(); }} className="report-action"><Download />导出报告</button>
    <dialog ref={dialog} className="guide" aria-label="导出报告" onClick={e => {
      if (e.target === dialog.current) dialog.current?.close();
    }}>
      <div>
        <div className="section-heading"><h2>导出报告</h2><button aria-label="关闭导出" onClick={() => dialog.current?.close()}><X /></button></div>
        <p>包含全部结果卡片、趋势数据和来源。选择 HTML 后可在浏览器打印或另存为 PDF。</p>
        <div className="mt-5 grid gap-3">
          <button className="report-action" onClick={() => save('html')}><Printer />下载 HTML 打印版</button>
          <button className="report-action" onClick={() => save('md')}><FileText />下载 Markdown</button>
          <button className="report-action" onClick={() => save('clipboard')}><Clipboard />复制 Markdown</button>
          <span role="status">{message}</span>
        </div>
      </div>
    </dialog>
  </>;
}
