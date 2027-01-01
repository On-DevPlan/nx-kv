// 路由面包屑条（挂在**各主面板内部**顶部——#44：不该在窗口顶部，
// 那是侧栏的地盘；路径条该跟着「当前面板」走）。
//
// 组成：[ 组 / 目录 / 页 ]——整段路径就是返回钮（#97：独立「←」已删）
//   · 点路径 = 按**来处**返回（route-history 里的会话内历史），没有来处才退回父级
//   · 路径段由路由 + 队列 + 仓库登记算出（crumbCtxOf）
import { useMemo } from 'react';
import { useApp } from '../../app-context.jsx';
import { crumbsOf, crumbCtxOf, parentRouteOf } from './crumbs.js';
import { popRoute } from './route-history.js';
import Breadcrumb from './breadcrumb.jsx';

export default function RouteBreadcrumb({ repoName }: { repoName?: string } = {}) {
  const app = useApp();
  const route = app.route || {};
  const rows = app.rows || [];
  const repoData = app.repoData || {};

  // 参考仓库不进侧栏数据（app.repoData 只留开发仓库），仓库属性页自己抓到名字后显式补进来
  const ctx = useMemo(() => {
    const base = crumbCtxOf(route, rows, repoData);
    return repoName ? { ...base, repoName } : base;
  }, [route, rows, repoData, repoName]);
  const crumbs = useMemo(() => crumbsOf(route, ctx), [route, ctx]);
  if (!crumbs.length) return null;

  const onBack = () => {
    const prev = popRoute();
    if (prev && app.onNavigate) { app.onNavigate(prev); return; }
    const fallback = parentRouteOf(route, ctx);
    if (fallback && app.onNavigate) app.onNavigate(fallback);
  };

  return (
    <Breadcrumb route={route} ctx={ctx} onNavigate={app.onNavigate} onBack={onBack} inline />
  );
}
