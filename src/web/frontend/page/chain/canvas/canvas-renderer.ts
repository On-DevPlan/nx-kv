// canvas 渲染器：网格点阵、三次贝塞尔连线、圆角节点卡、状态色条与折叠圆钮（移植 ob-ps canvas-renderer）。
import type { Viewport } from './viewport.js';

export interface ThemeColors {
  paper: string;
  ink: string;
  ink2: string;
  mid: string;
  line: string;
  soft2: string;
  accent: string;
  accentSoft: string;
  accentLine: string;
  gridDot: string;
  status: Record<string, string>;
}

const FALLBACK: ThemeColors = {
  paper: '#ffffff',
  ink: '#16181c',
  ink2: '#4b515a',
  mid: '#838a93',
  line: '#e7e5e0',
  soft2: '#e5e3de',
  accent: '#2f6f5e',
  accentSoft: '#e8f2ee',
  accentLine: '#b7d4c8',
  gridDot: '#eceef1',
  status: {
    pending: '#8a8f98',
    claimed: '#c99a2e',
    done: '#2f6f5e',
    cancelled: '#c0392b',
    plan: '#9aa0a8',
  },
};

/** 优先读 nx-kv 面板 CSS 变量；拿不到（SSR / 测试环境）时退回同色板。 */
export function readTheme(): ThemeColors {
  if (typeof document === 'undefined') return { ...FALLBACK, status: { ...FALLBACK.status } };
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback;
  return {
    paper: v('--paper', FALLBACK.paper),
    ink: v('--ink', FALLBACK.ink),
    ink2: v('--ink-2', FALLBACK.ink2),
    mid: v('--mid', FALLBACK.mid),
    line: v('--line', FALLBACK.line),
    soft2: v('--soft-2', FALLBACK.soft2),
    accent: v('--mdw-accent', FALLBACK.accent),
    accentSoft: v('--mdw-accent-soft', FALLBACK.accentSoft),
    accentLine: v('--mdw-accent-line', FALLBACK.accentLine),
    gridDot: FALLBACK.gridDot,
    status: { ...FALLBACK.status },
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(47,111,94,${alpha})`;
  let h = m[1] ?? '';
  h = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export interface DrawNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  excerpt: string;
  status: string;
  isSpine: boolean;
  missing: boolean;
  hasChildren: boolean;
  collapsed: boolean;
  descendantCount: number;
}

export interface DrawEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isSpine: boolean;
}

export const TOGGLE_R = 9;
export const TOGGLE_DX = 13;

export class CanvasRenderer {
  private ctx: CanvasRenderingContext2D;
  private theme: ThemeColors = readTheme();

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  setTheme(t: ThemeColors): void {
    this.theme = t;
  }

  render(
    canvas: HTMLCanvasElement,
    vp: Viewport,
    nodes: DrawNode[],
    edges: DrawEdge[],
    clickedId: string | null,
    activeId: string | null,
    hoveredId: string | null,
  ): void {
    const w = canvas.clientWidth | 0;
    const h = canvas.clientHeight | 0;
    if (w <= 0 || h <= 0) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = this.theme.paper;
    ctx.fillRect(0, 0, w, h);

    this.drawGrid(w, h, vp);
    ctx.save();
    ctx.translate(vp.tx, vp.ty);
    ctx.scale(vp.scale, vp.scale);
    for (const e of edges) this.drawEdge(e);
    for (const n of nodes) this.drawNodeBox(n, clickedId, activeId, hoveredId);
    for (const n of nodes) this.drawLabel(n);
    for (const n of nodes) this.drawToggle(n);
    ctx.restore();
  }

  private drawGrid(w: number, h: number, vp: Viewport): void {
    const gap = Math.max(10, 24 * vp.scale);
    const ox = ((vp.tx % gap) + gap) % gap;
    const oy = ((vp.ty % gap) + gap) % gap;
    const ctx = this.ctx;
    ctx.fillStyle = this.theme.gridDot;
    for (let x = ox; x < w; x += gap) {
      for (let y = oy; y < h; y += gap) ctx.fillRect(x, y, 1, 1);
    }
  }

  private drawEdge(e: DrawEdge): void {
    const ctx = this.ctx;
    const mx = (e.x1 + e.x2) / 2;
    ctx.strokeStyle = e.isSpine ? this.theme.accentLine : this.theme.soft2;
    ctx.lineWidth = e.isSpine ? 1.8 : 1.2;
    ctx.beginPath();
    ctx.moveTo(e.x1, e.y1);
    ctx.bezierCurveTo(mx, e.y1, mx, e.y2, e.x2, e.y2);
    ctx.stroke();
  }

  private drawNodeBox(
    n: DrawNode,
    clickedId: string | null,
    activeId: string | null,
    hoveredId: string | null,
  ): void {
    const ctx = this.ctx;
    const t = this.theme;
    const color = t.status[String(n.status || '')] || t.status.pending!;
    const rgba = hexToRgba(t.accent, 1);
    const glow = (a: number) => rgba.replace(/,\s*1\)$/, `,${a})`);

    if (n.id === hoveredId) {
      ctx.fillStyle = glow(0.07);
      this.rr(n.x - 5, n.y - 5, n.w + 10, n.h + 10, 11);
      ctx.fill();
    }
    if (n.id === activeId) {
      ctx.fillStyle = t.accentSoft;
      this.rr(n.x - 5, n.y - 5, n.w + 10, n.h + 10, 11);
      ctx.fill();
    }
    if (n.id === clickedId) {
      ctx.fillStyle = glow(0.14);
      this.rr(n.x - 8, n.y - 8, n.w + 16, n.h + 16, 13);
      ctx.fill();
    }

    ctx.fillStyle = t.paper;
    this.rr(n.x, n.y, n.w, n.h, 8);
    ctx.fill();

    ctx.fillStyle = color;
    this.rr(n.x, n.y, 4, n.h, 2);
    ctx.fill();

    ctx.lineWidth = n.id === activeId ? 2 : 1;
    ctx.strokeStyle = n.id === activeId || n.id === clickedId ? t.accent : t.line;
    this.rr(n.x, n.y, n.w, n.h, 8);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(n.x + 17, n.y + 17, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawLabel(n: DrawNode): void {
    const ctx = this.ctx;
    const t = this.theme;
    ctx.fillStyle = n.missing ? t.mid : t.ink;
    ctx.font = '600 12px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
    this.fillText(ctx, n.label, n.x + 28, n.y + 21, n.w - 38);
    if (n.excerpt) {
      ctx.fillStyle = t.ink2;
      ctx.font = '10px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
      this.fillText(ctx, n.excerpt, n.x + 28, n.y + 38, n.w - 38);
    }
  }

  private drawToggle(n: DrawNode): void {
    if (!n.hasChildren) return;
    const ctx = this.ctx;
    const t = this.theme;
    const cx = n.x + n.w + TOGGLE_DX;
    const cy = n.y + n.h / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, TOGGLE_R, 0, Math.PI * 2);
    ctx.fillStyle = t.paper;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = n.collapsed ? t.accent : t.soft2;
    ctx.stroke();

    ctx.fillStyle = n.collapsed ? t.accent : t.mid;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 10px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(n.collapsed ? String(n.descendantCount) : '−', cx, cy + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private rr(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  private fillText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxW: number,
  ): void {
    if (ctx.measureText(text).width <= maxW) {
      ctx.fillText(text, x, y);
      return;
    }
    let lo = 0, hi = text.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (ctx.measureText(text.slice(0, m) + '…').width <= maxW) lo = m + 1;
      else hi = m;
    }
    ctx.fillText(text.slice(0, Math.max(0, lo - 1)) + '…', x, y);
  }
}
