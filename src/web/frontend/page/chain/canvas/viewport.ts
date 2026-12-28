// canvas 相机状态与纯几何坐标换算（移植 ob-ps viewport）。
export interface Viewport {
  /** 世界原点在 canvas CSS 像素中的偏移 */
  tx: number;
  ty: number;
  /** 缩放倍率（1 = 原始大小） */
  scale: number;
}

export const VIEWPORT_CLAMP = { minScale: 0.2, maxScale: 3 } as const;

export function defaultViewport(): Viewport {
  return { tx: 0, ty: 0, scale: 1 };
}

/** 屏幕 CSS 像素坐标 → 世界坐标 */
export function screenToWorld(
  screenX: number,
  screenY: number,
  vp: Viewport,
): { x: number; y: number } {
  return { x: (screenX - vp.tx) / vp.scale, y: (screenY - vp.ty) / vp.scale };
}

/** 缩放指向光标：保持光标下的世界点在缩放前后对应同一屏幕位置 */
export function zoomAt(
  vp: Viewport,
  screenX: number,
  screenY: number,
  factor: number,
): Viewport {
  const w = screenToWorld(screenX, screenY, vp);
  const s = Math.max(
    VIEWPORT_CLAMP.minScale,
    Math.min(VIEWPORT_CLAMP.maxScale, vp.scale * factor),
  );
  return { tx: screenX - w.x * s, ty: screenY - w.y * s, scale: s };
}

export function pan(vp: Viewport, dx: number, dy: number): Viewport {
  return { ...vp, tx: vp.tx + dx, ty: vp.ty + dy };
}

/** 计算铺满给定边界的视口（留 padding）；超宽链可缩到 0.2 以下以完整展示全图 */
export function fitViewport(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  width: number,
  height: number,
  pad = 40,
  extraRight = 24,
): Viewport {
  const bw = bounds.maxX - bounds.minX + extraRight;
  const bh = bounds.maxY - bounds.minY;
  if (width <= 0 || height <= 0 || bw <= 0 || bh <= 0) return defaultViewport();
  const scale = Math.min(VIEWPORT_CLAMP.maxScale, Math.min(width / (bw + pad * 2), height / (bh + pad * 2)));
  const cx = (bounds.minX + bounds.maxX + extraRight) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return { scale, tx: width / 2 - cx * scale, ty: height / 2 - cy * scale };
}

/** 把世界坐标点移到视口中心（保留缩放） */
export function centerViewport(
  vp: Viewport,
  wx: number,
  wy: number,
  width: number,
  height: number,
): Viewport {
  return { ...vp, tx: width / 2 - wx * vp.scale, ty: height / 2 - wy * vp.scale };
}
