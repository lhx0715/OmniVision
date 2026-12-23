import { useWatch } from '@/hooks/useWatch'
import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter as Router, Link, Routes, Route } from 'react-router-dom';
import { useAuthStore } from '@/store/auth';
import Home from '@/pages/Home';

const Workspace = lazy(() => import('@/workbench/Workspace'));
const Library = lazy(() => import('@/pages/Library'));
const Graph = lazy(() => import('@/pages/Graph'));
const Explore = lazy(() => import('@/pages/Explore'));
const GraphLibrary = lazy(() => import('@/pages/GraphLibrary'));
const FolderDetail = lazy(() => import('@/pages/FolderDetail'));
const FolderGraph = lazy(() => import('@/pages/FolderGraph'));

export default function App() {
  useWatch()
  const restoreSession = useAuthStore((s) => s.restoreSession);
  useEffect(() => { void restoreSession(); }, [restoreSession]);

  return (
    <Router>
      <Suspense fallback={<div role="status" className="p-10 text-center text-sm text-zinc-400">正在加载页面…</div>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/studio/:tab?" element={<Workspace />} />
          <Route path="/library" element={<Library />} />
          <Route path="/folder/:id" element={<FolderDetail />} />
          <Route path="/folder/:id/graph" element={<FolderGraph />} />
          <Route path="/graph" element={<Graph />} />
          <Route path="/explore" element={<Explore />} />
          <Route path="/graph-library" element={<GraphLibrary />} />
          <Route path="*" element={<main className="p-10 text-center">页面不存在，<Link className="text-emerald-300" to="/">返回检索</Link></main>} />
        </Routes>
      </Suspense>
    </Router>
  );
}
