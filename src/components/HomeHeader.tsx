import { useContext, useRef } from 'react';
import { Link } from 'react-router-dom';
import { BookMarked, CircleHelp, History, Network, X } from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { ServiceContext } from '@/hooks/useService';
import UserMenu from './UserMenu';

const labels = { mock: '演示模式', live: '联网检索', connecting: '连接中', offline: '服务未连接' };

export default function HomeHeader({ reset, archive, retry }: { reset: () => void; archive: () => void; retry: () => void }) {
  const { engine, accounts, modelUnavailable } = useContext(ServiceContext);
  const user = useAuthStore(s => s.user);
  const help = useRef<HTMLDialogElement>(null);
  const show = () => help.current?.showModal();

  return (
    <header className="home-header">
      <div className="home-width">
        <button type="button" className="home-brand" onClick={reset} aria-label="OmniVision 返回首页"><img src="/favicon.svg" alt="" />OmniVision</button>
        <nav aria-label="主导航">
          <Link to="/studio" aria-label="个人知识库" title="个人知识库"><BookMarked /><span>知识库</span></Link>
          <Link to="/studio/atlas" aria-label="知识图谱" title="知识图谱"><Network /><span>知识图谱</span></Link>
          {user && accounts && <Link className="cloud-shortcut" to="/library">云端收藏</Link>}
          <button className="archive-link" onClick={archive} aria-label="打开情报档案库"><History /><span>档案库</span></button>
          <button className="help-link" onClick={show} aria-label="使用指南"><CircleHelp /><span>使用指南</span></button>
          <button type="button" className={`engine ${engine}`} onClick={show}><i />{labels[engine]}</button>
          {accounts && <UserMenu />}
        </nav>
      </div>
      <dialog className="guide" ref={help} aria-labelledby="guide-heading" onClick={e => {
        if (e.target === help.current) help.current?.close();
      }}>
        <div>
          <div className="section-heading">
            <h2 id="guide-heading">使用指南</h2>
            <button aria-label="关闭指南" onClick={() => help.current?.close()}><X /></button>
          </div>
          <h3>{labels[engine]}</h3>
          {modelUnavailable && <p>模型暂不可用。仍可检索和对比六个示例主题，或选择「公开资料」并提交关键词，联网阅读原文、收藏摘要。关键词会发送给公开资料源。模型恢复后刷新页面即可继续使用。</p>}
          {engine === 'mock' && !modelUnavailable && <p>当前可检索首页的六个示例主题，内容来自本地整理的历史资料。输入「苹果」可以体验消歧。「公开资料」可联网查找更多主题，关键词会发给公开资料源。需要模型生成看板时，在服务器的 .env 中配置 LLM_API_KEY、LLM_BASE_URL 和 LLM_MODEL 后重启服务。</p>}
          {engine === 'live' && <p>检索词会发送给已配置的模型和搜索服务。请勿输入隐私信息。生成内容可能有误，重要结论请打开参考来源核实。</p>}
          {engine === 'offline' && <p>无法连接后端，请检查服务是否已启动。<button onClick={retry}>重新连接</button></p>}
          <h3>检索与对比</h3>
          <p>输入主题回车检索，或切换到双项对比，分别输入两个主题。直接输入「马斯克 vs 乔布斯」也可以对比。</p>
          <h3>个人知识库</h3>
          <p>点击「收藏报告」保存到当前浏览器。进入知识库可以导入文件、建立知识图谱、追问、订阅主题和备份。清除站点数据会移除本机资料。</p>
          <h3>档案与报告</h3>
          <p>档案库在此浏览器保留最近 50 条检索记录，可随时删除。刷新页面后回看会重新发起检索。需要永久保留内容时，请导出报告。</p>
          <h3>快捷键</h3>
          <p><kbd>/</kbd> 聚焦检索框 <kbd>Esc</kbd> 取消检索或关闭弹窗<br /><kbd>1 – 6</kbd> 定位对应卡片 <kbd>← →</kbd> 浏览时间线</p>
        </div>
      </dialog>
    </header>
  );
}
