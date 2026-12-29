// canvas 树图控制器：挂载 canvas 到容器、投影→布局→绘制管线、平移/缩放/命中/折叠/平滑定位（移植 ob-ps link-tree-canvas）。
import { CanvasRenderer, type DrawEdge, type DrawNode, type ThemeColors } from './canvas-renderer.js';
import { layoutTree, toLayoutNode, type LayoutNode, type NodePos } from './tree-layout.js';
import { boundsWithToggle, edgeAnchors, toggleHitAt } from './layout-orientation.js';
import {
  centerViewport, defaultViewport, fitViewport, pan, screenToWorld, zoomAt,
  VIEWPORT_CLAMP, type Viewport,
} from './viewport.js';
import { kindLabelOf } from '../chain-model.js';
import type { ChainTreeNode } from '../../dir/task-utils.js';

export interface CanvasCallbacks {
  /** 单击节点 = 立刻在主区打开该任务 */
  onOpen: (node: ChainTreeNode) => void;
  /** 折叠集合变化（回写给 React 状态） */
  onCollapseChange?: (collapsed: Set<string>) => void;
}

export interface CanvasSnapshot {
  vp: Viewport;
  nodes: DrawNode[];
  edges: DrawEdge[];
  positions: Map<string, NodePos>;
  collapsed: Set<string>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  firstUpdate: boolean;
}

const ANIM_MS = 320;

export class ChainTreeCanvas {
  private canvas: HTMLCanvasElement | null = null;
  private renderer: CanvasRenderer | null = null;
  private vp: Viewport = defaultViewport();
  private collapsed: Set<string> = new Set();
  private cb: CanvasCallbacks | null = null;
  private nodes: DrawNode[] = [];
  private edges: DrawEdge[] = [];
  private positions = new Map<string, NodePos>();
  private nodeById = new Map<string, ChainTreeNode>();
  private bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private hoverId: string | null = null;
  private clickedId: string | null = null;
  private activeId: string | null = null;
  private firstUpdate = true;
  private animRaf: number | null = null;
  private clickTimer: number | null = null;
  private drag = false;
  private moved = false;
  private p0: [number, number] = [0, 0];
  private pL: [number, number] = [0, 0];
  private ro: ResizeObserver | null = null;

  mount(container: HTMLElement, cb: CanvasCallbacks): void {
    this.cb = cb;
    const canvas = document.createElement('canvas');
    canvas.className = 'kchain-canvas';
    canvas.dataset.kchainCanvas = '1';
    container.appendChild(canvas);
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    this.renderer = new CanvasRenderer(ctx);
    this.bindEvents();
    window.addEventListener('resize', this.onResize);
    try {
      this.ro = new ResizeObserver(() => {
        if (this.canvas && this.canvas.clientWidth > 0 && this.canvas.clientHeight > 0) {
          this.fitToView();
          this.firstUpdate = false;
        }
        this.render();
      });
      this.ro.observe(canvas);
    } catch {
      // ResizeObserver 不可用时的降级：靠 window.resize 兜底
    }
  }

  update(tree: ChainTreeNode, activeId: string | null, collapsed: Set<string>, theme?: ThemeColors): void {
    if (theme) this.renderer?.setTheme(theme);
    this.collapsed = collapsed;
    const prevActive = this.activeId;
    this.activeId = activeId;
    this.nodeById.clear();
    const walk = (n: ChainTreeNode): void => {
      this.nodeById.set(String(n.id), n);
      for (const c of n.children || []) walk(c);
    };
    walk(tree);

    const layout = layoutTree([toLayoutNode(tree, collapsed)]);
    this.positions = layout.nodes;
    this.bounds = layout.bounds;

    const nd: DrawNode[] = [];
    const ed: DrawEdge[] = [];
    const build = (n: LayoutNode): void => {
      const pos = layout.nodes.get(n.id);
      const src = this.nodeById.get(n.id);
      if (!pos || !src) return;
      const isSpine = src.forkKind === 'feedback' || src.forkKind === 'origin' || !src.forkKind;
      nd.push({
        id: n.id,
        x: pos.x,
        y: pos.y,
        w: pos.w,
        h: pos.h,
        label: `#${src.id} · R${src.round ?? 1} · ${kindLabelOf(src.forkKind, pos.depth === 0 ? 0 : 1) || '派生'}`,
        excerpt: String(src.excerpt || ''),
        status: String(src.status || ''),
        isSpine,
        missing: !!src.missing,
        hasChildren: pos.hasChildren,
        collapsed: pos.collapsed,
        descendantCount: pos.descendantCount,
      });
      for (const c of n.children) {
        const cp = layout.nodes.get(c.id);
        if (!cp) continue;
        const cs = this.nodeById.get(c.id);
        ed.push({
          ...edgeAnchors(pos, cp),
          isSpine: isSpine && (cs?.forkKind === 'feedback' || cs?.forkKind === 'origin' || !cs?.forkKind),
        });
      }
      for (const c of n.children) build(c);
    };
    build(toLayoutNode(tree, collapsed));
    this.nodes = nd;
    this.edges = ed;

    const w = this.canvas?.clientWidth ?? 0;
    const h = this.canvas?.clientHeight ?? 0;
    if (w > 0 && h > 0 && this.firstUpdate) {
      // 首次加载：fit 到全景，随后把 active 节点居中（几十轮主干仍需能完整缩放查看）
      this.fit();
      this.centerOnActive();
      this.firstUpdate = false;
    } else if (w > 0 && h > 0 && this.activeId && this.positions.has(this.activeId)) {
      if (this.activeId !== prevActive) this.panToActive();
    }
    this.render();
  }

  /** 暴露给 React 包装与测试探针：折叠状态、视口与当前绘制数据 */
  snapshot(): CanvasSnapshot {
    return {
      vp: { ...this.vp },
      nodes: this.nodes.map((n) => ({ ...n })),
      edges: this.edges.map((e) => ({ ...e })),
      positions: new Map(this.positions),
      collapsed: new Set(this.collapsed),
      bounds: { ...this.bounds },
      firstUpdate: this.firstUpdate,
    };
  }

  /** 把当前快照挂到 canvas 上，便于隔离环境探针断言（只读数据，不参与渲染） */
  private exposeSnapshot(): void {
    if (this.canvas) (this.canvas as HTMLCanvasElement & { __kchainSnap?: CanvasSnapshot }).__kchainSnap = this.snapshot();
  }

  /** 同步折叠集合并重算布局（React 状态回写后调用，避免旧闭包覆盖） */
  setCollapsed(collapsed: Set<string>, tree: ChainTreeNode, activeId: string | null): void {
    this.collapsed = collapsed;
    this.update(tree, activeId, collapsed);
  }

  private viewW(): number { return this.canvas?.clientWidth ?? 0; }
  private viewH(): number { return this.canvas?.clientHeight ?? 0; }

  /** 面板尺寸变化：重新 fit 全景并居中 active（保留上一轮缩放偏好） */
  private fitToView(): void {
    const w = this.viewW(), h = this.viewH();
    if (!w || !h || !this.positions.size) return;
    const fit = fitViewport(boundsWithToggle(this.bounds), w, h, 40, 0);
    this.vp.scale = Math.min(VIEWPORT_CLAMP.maxScale, Math.max(this.vp.scale, fit.scale));
    this.centerOnActive();
  }

  fit(): void {
    if (!this.canvas || !this.positions.size) return;
    this.vp = fitViewport(boundsWithToggle(this.bounds), this.canvas.clientWidth, this.canvas.clientHeight, 40, 0);
  }

  /**
   * 重新定位（#406）：把整棵树 fit 回视口——误拖拽/误缩放后树跑出视区时，
   * 一键找回（根节点随之回到可视区）。不碰折叠状态与当前任务。
   */
  recenter(): void {
    if (!this.canvas || !this.positions.size) return;
    this.fit();
    this.render();
  }

  private bindEvents(): void {
    const c = this.canvas!;
    c.addEventListener('pointerdown', this.onPointerDown);
    c.addEventListener('pointermove', this.onPointerMove);
    c.addEventListener('pointerup', this.onPointerUp);
    c.addEventListener('pointerleave', this.onPointerLeave);
    c.addEventListener('wheel', this.onWheel, { passive: false });
    c.addEventListener('dblclick', this.onDblClick);
  }

  private pos(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.canvas!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.canvas!.setPointerCapture(e.pointerId);
    this.drag = true;
    this.moved = false;
    this.p0 = this.pos(e);
    this.pL = this.p0;
  };

  private onPointerMove = (e: PointerEvent): void => {
    const [px, py] = this.pos(e);
    if (this.drag) {
      const dx = px - this.pL[0], dy = py - this.pL[1];
      if (Math.hypot(px - this.p0[0], py - this.p0[1]) > 3) this.moved = true;
      if (this.moved) {
        this.vp = pan(this.vp, dx, dy);
        this.render();
      }
      this.pL = [px, py];
    } else {
      const w = screenToWorld(px, py, this.vp);
      const hit = this.hitNode(w.x, w.y);
      this.hoverId = hit;
      this.canvas!.style.cursor = hit || this.toggleAt(w.x, w.y) ? 'pointer' : 'grab';
      this.render();
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.moved && this.drag) {
      const [px, py] = this.pos(e);
      const w = screenToWorld(px, py, this.vp);
      const toggleId = this.toggleAt(w.x, w.y);
      if (toggleId) {
        this.drag = false;
        this.toggleNode(toggleId);
        return;
      }
      const hit = this.hitNode(w.x, w.y);
      if (hit) {
        this.clickedId = hit;
        if (this.clickTimer !== null) window.clearTimeout(this.clickTimer);
        this.clickTimer = window.setTimeout(() => {
          this.clickedId = null;
          this.clickTimer = null;
          this.render();
        }, 320);
        const node = this.nodeById.get(hit);
        if (node) this.cb?.onOpen(node);
        this.render();
      }
    }
    this.drag = false;
  };

  private onPointerLeave = (): void => {
    this.drag = false;
    this.hoverId = null;
    this.render();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const [px, py] = this.pos(e);
    this.vp = zoomAt(this.vp, px, py, Math.exp(-e.deltaY * 0.0015));
    this.render();
  };

  private onDblClick = (): void => {
    this.fit();
    this.render();
  };

  private onResize = (): void => this.render();

  private hitNode(wx: number, wy: number): string | null {
    for (const [id, n] of this.positions) {
      if (wx >= n.x && wx <= n.x + n.w && wy >= n.y && wy <= n.y + n.h) return id;
    }
    return null;
  }

  /**
   * 命中的折叠圆钮（节点 id）——**只读**：悬停判光标与点击判定都走这里，
   * 真正的折叠动作由 toggleNode 执行（悬停不该改状态）。
   */
  private toggleAt(wx: number, wy: number): string | null {
    return toggleHitAt(this.positions.values(), wx, wy, this.vp.scale);
  }

  /** 折叠 / 展开一个节点，并把新集合回写给 React。 */
  private toggleNode(id: string): void {
    const next = new Set(this.collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.collapsed = next;
    this.cb?.onCollapseChange?.(next);
  }

  private centerOnActive(): void {
    const n = this.activeId ? this.positions.get(this.activeId) : null;
    if (!n || !this.canvas) return;
    this.vp = centerViewport(this.vp, n.x + n.w / 2, n.y + n.h / 2, this.canvas.clientWidth, this.canvas.clientHeight);
  }

  /** 换当前任务：保留缩放，320ms 缓动平移到新 active 节点 */
  private panToActive(): void {
    if (this.animRaf !== null) {
      window.cancelAnimationFrame(this.animRaf);
      this.animRaf = null;
    }
    const target = this.activeId ? this.positions.get(this.activeId) : null;
    if (!target || !this.canvas) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    let scale = this.vp.scale;
    if (scale < 0.6 || scale > 1.2) scale = 1;
    const to = centerViewport({ tx: 0, ty: 0, scale }, target.x + target.w / 2, target.y + target.h / 2, w, h);
    const from = { ...this.vp };
    const t0 = performance.now();
    const step = (now: number): void => {
      const t = Math.min(1, (now - t0) / ANIM_MS);
      const k = 1 - Math.pow(1 - t, 3);
      this.vp = {
        tx: from.tx + (to.tx - from.tx) * k,
        ty: from.ty + (to.ty - from.ty) * k,
        scale: from.scale + (to.scale - from.scale) * k,
      };
      this.render();
      this.animRaf = t < 1 ? window.requestAnimationFrame(step) : null;
    };
    this.animRaf = window.requestAnimationFrame(step);
  }

  private render(): void {
    if (!this.canvas || !this.renderer) return;
    this.renderer.render(this.canvas, this.vp, this.nodes, this.edges, this.clickedId, this.activeId, this.hoverId);
    this.exposeSnapshot();
  }

  destroy(): void {
    if (this.animRaf !== null) window.cancelAnimationFrame(this.animRaf);
    if (this.clickTimer !== null) window.clearTimeout(this.clickTimer);
    this.animRaf = null;
    this.clickTimer = null;
    if (this.canvas) {
      const c = this.canvas;
      c.removeEventListener('pointerdown', this.onPointerDown);
      c.removeEventListener('pointermove', this.onPointerMove);
      c.removeEventListener('pointerup', this.onPointerUp);
      c.removeEventListener('pointerleave', this.onPointerLeave);
      c.removeEventListener('wheel', this.onWheel);
      c.removeEventListener('dblclick', this.onDblClick);
      c.parentElement?.removeChild(c);
      this.canvas = null;
    }
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.onResize);
    try { this.ro?.disconnect(); } catch { /* ResizeObserver 可能已销毁 */ }
    this.ro = null;
    this.renderer = null;
  }
}
