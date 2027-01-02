// 底部抽屉高度拖拽手感（纯函数）——指针位移 → 目标高度 + 顶部吸附相位。
//
// 语义对齐左侧目录的宽度拖拽（components/sidebar/width-drag.ts）：
//   - 跟手段：高度 = 起拖高 +（向上位移），上下都夹在 [DOCK_MIN, 宿主高]；
//   - 顶部吸附带：距满高 SNAP_BAND_PX 以内 → 直接锁到满高（"刚性"，像侧栏越线切轨）；
//   - 迟滞：已吸附后必须再往下拖出 DEADZONE 才退出，防指针在阈值上横跳时高度闪。
//
// 为什么单独成文件：阈值 + 迟滞是纯判定，放 hook 里只能靠面板手测；纯函数可被单测钉住。

/** 抽屉最小高度（px）：再矮就只剩面板头，没有信息量。 */
export const DOCK_MIN = 96;
/** 顶部吸附带（px）：距满高这一段内直接算满高。 */
export const SNAP_BAND_PX = 56;
/** 退出满高的死区（px）：已吸附后要再往下拖出这段才回落。 */
export const SNAP_EXIT_PX = SNAP_BAND_PX + 24;

/** 一次拖拽会话：起拖高度 + 宿主可用高（满高）。 */
export interface DockDragState {
  baseH: number;
  maxH: number;
  /** 当前是否已吸附到满高（进入靠 SNAP_BAND_PX，退出靠 SNAP_EXIT_PX）。 */
  snapped: boolean;
}

/** 拖拽阶段：free = 跟手；snap = 刚触发吸附；full = 停在满高。 */
export type DockPhase = 'free' | 'snap' | 'full';

export interface DockDragStep {
  state: DockDragState;
  /** 目标高度（px），已夹在 [DOCK_MIN, maxH]。 */
  height: number;
  phase: DockPhase;
}

export function startDockDrag(baseH: number, maxH: number): DockDragState {
  const max = Math.max(DOCK_MIN, Math.round(maxH) || DOCK_MIN);
  const base = Math.max(DOCK_MIN, Math.min(max, Math.round(baseH) || DOCK_MIN));
  return { baseH: base, maxH: max, snapped: base >= max };
}

/** 一次 mousemove 的判定：target 从起拖点线性映射，不重锚（重锚会让指针与边缘漂移）。 */
export function stepDockDrag(state: DockDragState, startY: number, clientY: number): DockDragStep {
  const target = state.baseH + (startY - clientY);
  const full = state.maxH;

  if (state.snapped) {
    // 已满高：往下拖出死区才回落，否则锁在满高（防阈值上横跳 = 高度闪）。
    if (target > full - SNAP_EXIT_PX) return { state, height: full, phase: 'full' };
    return {
      state: { ...state, snapped: false },
      height: Math.max(DOCK_MIN, Math.round(target)),
      phase: 'free',
    };
  }

  if (target >= full - SNAP_BAND_PX) {
    return { state: { ...state, snapped: true }, height: full, phase: 'snap' };
  }

  return {
    state,
    height: Math.max(DOCK_MIN, Math.min(full, Math.round(target))),
    phase: 'free',
  };
}
