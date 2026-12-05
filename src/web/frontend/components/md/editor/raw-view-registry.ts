// 活着的渲染态块视图登记表：附件刷新与右键菜单入口都从这里走。
// 单独成文件是为了不让宿主（pm-editor）反向 import 视图实现——视图已经够重，
// 且 pm-editor 顶在 600 行门禁上，任何间接依赖都该挑最薄的一层。
export interface RawViewHandle {
  refresh(): void;
  blockId(): string;
  /** 'source' 进源码态 / 'preview' 看大图；不支持时返回 false。 */
  menu(action: 'source' | 'preview'): boolean;
}

const live = new Set<RawViewHandle>();

/** 返回注销函数：NodeView.destroy 里调，避免登记表留下死视图。 */
export function registerRawView(view: RawViewHandle): () => void {
  live.add(view);
  return () => live.delete(view);
}

/** 附件表变了（上传/改名）时原地重渲染：换 nodeViews ctor 会把正在点击/双击的块 DOM 换掉。 */
export function refreshRawViews(): void {
  live.forEach((v) => v.refresh());
}

export function rawBlockMenu(id: string, action: 'source' | 'preview'): boolean {
  for (const v of live) if (v.blockId() === id) return v.menu(action);
  return false;
}
