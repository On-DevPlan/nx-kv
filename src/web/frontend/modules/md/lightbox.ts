// 附件预览（任务 #71）：图片点击放大 + PDF 内置预览。
//
// 一个**文档级委托监听**覆盖全部渲染面（编辑预览 / 旁路原文 / 弹层 / 组页……），不往每个渲染点接线——
// md-parse 出来的 `img.md-att-img` / `a.md-att` 是稳定标记：
//   - 点图片 → 灯箱放大（卡片式面板：右上圆形关闭钮 + 遮罩最底部工具胶囊条；遮罩 / Esc / 关闭钮三路关闭）；
//   - 点 PDF 附件 → 灯箱内嵌 iframe 预览（浏览器原生 PDF 查看器），胶囊条给下载 / 新窗口打开；
//   - 其它类型（docx/zip/…）维持默认下载，不拦。
// 灯箱是命令式 DOM（非 React state）：预览是纯展示，不参与布局与路由，state 化只会把
// 「点了张图」抬进 App 的重渲染路径。useEffect 返回卸载函数，测试可清。

declare global {
  interface Window {
    /** 灯箱单例（装一次；卸载时删掉） */
    __mdAttPreview?: { uninstall: () => void };
  }
}

/** 打开灯箱的入参（src 已归一成字符串；kind 区分图片/PDF）。 */
interface LightboxOpenArgs {
  src: string;
  kind: string;
  label?: string;
}

/** 编辑器内直接开预览（NodeView 双击图片）：灯箱未安装时返回 false，调用方自行降级。 */
let openBox: ((a: LightboxOpenArgs) => void) | null = null;
export function openAttachmentPreview(args: LightboxOpenArgs): boolean {
  if (!openBox) return false;
  openBox({ ...args, kind: args.kind || 'img' });
  return true;
}

export function installAttachmentPreview(): () => void {
  if (window.__mdAttPreview) return window.__mdAttPreview.uninstall;

  const overlay = document.createElement('div');
  overlay.className = 'md-lightbox';
  overlay.hidden = true;

  const card = document.createElement('div');
  card.className = 'md-lightbox-card';

  // 下载 / 新窗口打开（反馈定版：顶栏 md-lightbox-head 已删，两个动作并入底部工具胶囊条；
  // PDF 态也走这条，所以胶囊不再按 kind 整条隐藏，只隐藏缩放三钮）
  const dl = document.createElement('a');
  dl.className = 'md-lightbox-capsule-act';
  dl.textContent = '下载';
  dl.setAttribute('download', '');
  const openInTab = document.createElement('a');
  openInTab.className = 'md-lightbox-capsule-act';
  openInTab.textContent = '新窗口打开';
  openInTab.target = '_blank';
  openInTab.rel = 'noreferrer';

  const body = document.createElement('div');
  body.className = 'md-lightbox-body';

  const img = document.createElement('img');
  img.className = 'md-lightbox-img';
  img.alt = '';

  const frame = document.createElement('iframe');
  frame.className = 'md-lightbox-frame';
  frame.title = '附件预览';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'md-lightbox-x';
  closeBtn.setAttribute('aria-label', '关闭预览');
  closeBtn.textContent = '×';

  // 工具胶囊条（反馈定版：缩放/1:1 只属于全屏预览态，编辑态不出现）：放大 / 缩小 / 1:1。
  // 缩放是展示层的 transform，不动文档字节；PDF 态整条隐藏。每次打开都复位 1:1。
  // 胶囊挂在 overlay 直下（不是 body 内）——贴整个遮罩最底部，放大后的图片从它底下穿过。
  const capsule = document.createElement('div');
  capsule.className = 'md-lightbox-capsule';
  const mkCapBtn = (label: string, title: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'md-lightbox-capsule-btn';
    b.textContent = label;
    b.title = title;
    // 胶囊浮在图片上方：pointerdown preventDefault，避免按钮抢占焦点/选中图片
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    return b;
  };
  const ZOOM_MIN = 0.2;
  const ZOOM_MAX = 4;
  let zoomScale = 1;
  const applyZoom = () => {
    img.style.transform = zoomScale === 1 ? '' : `scale(${zoomScale})`;
  };
  const zoomBy = (factor: number) => {
    zoomScale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(zoomScale * factor * 100) / 100));
    applyZoom();
  };
  const capIn = mkCapBtn('＋', '放大');
  const capOut = mkCapBtn('－', '缩小');
  const capReset = mkCapBtn('1:1', '恢复原始大小');
  capIn.addEventListener('click', () => zoomBy(1.25));
  capOut.addEventListener('click', () => zoomBy(1 / 1.25));
  capReset.addEventListener('click', () => { zoomScale = 1; applyZoom(); });
  // 动作（下载/新窗口）在左，分隔线，缩放三钮在右；缩放钮仅图片态显示
  capsule.append(dl, openInTab, capIn, capOut, capReset);

  body.append(img, frame, closeBtn);
  card.append(body);
  overlay.append(card, capsule);

  function open({ src, kind, label }: LightboxOpenArgs) {
    dl.href = src;
    dl.setAttribute('download', label || '');
    dl.title = label || '';
    openInTab.href = src;
    img.hidden = kind !== 'img';
    frame.hidden = kind !== 'pdf';
    capIn.hidden = capOut.hidden = capReset.hidden = kind !== 'img'; // 缩放只对图片有意义
    zoomScale = 1;
    applyZoom();
    if (kind === 'img') img.src = src;
    else frame.src = src;
    overlay.hidden = false;
    document.addEventListener('keydown', onKey);
  }
  openBox = open;
  function close() {
    overlay.hidden = true;
    img.src = '';
    frame.src = 'about:blank'; // 停掉 PDF 查看器（否则它在后台继续吃内存）
    zoomScale = 1;
    applyZoom();
    document.removeEventListener('keydown', onKey);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') close();
  }
  overlay.addEventListener('click', (e) => {
    // 点图片/文档本体不关（PDF 里要点内部控件），点遮罩才关；卡片内的关闭钮单独监听
    if (e.target === overlay) close();
  });
  closeBtn.addEventListener('click', close);

  document.addEventListener(
    'click',
    (e) => {
      // DOM 事件边界：target 声明为 EventTarget，点选判定要 Element；closest 返回 Element，
      // 图片节点才需要 HTMLImageElement 的 src/alt
      const t = e.target as Element | null;
      if (!t || !t.closest) return; // 非元素目标（文本节点等）不处理
      const imgEl = t.closest('img.md-att-img') as HTMLImageElement | null;
      if (imgEl) {
        // 可编辑的 PM 编辑器内，图片点击归编辑内核（选中块 → 退格删除 / 双击改源码）。
        // 这里 capture 抢在前面 preventDefault 会把点击吞掉，图片就永远选不中、删不掉。
        if (imgEl.closest('.mdw-pm-view:not(.is-readonly)')) return;
        e.preventDefault();
        open({ src: imgEl.getAttribute('src') || imgEl.src, kind: 'img', label: imgEl.alt || '' });
        return;
      }
      const a = t.closest('a.md-att');
      if (a) {
        // 扩展名从链接文字取（[需求说明.pdf](fileId) → 需求说明.pdf）；
        // fileId 本身不带语义，URL query 也不可信。
        const label = String(a.getAttribute('download') || a.textContent || '').trim();
        if (/\.pdf$/i.test(label)) {
          e.preventDefault();
          open({ src: a.getAttribute('href') || '', kind: 'pdf', label });
        }
        // 其它类型不拦：默认行为就是浏览器下载
      }
    },
    true, // capture：抢在渲染面自己的 click 处理（如旁路原文的事件）之前
  );

  document.body.appendChild(overlay);
  const uninstall = () => {
    close();
    overlay.remove();
    openBox = null;
    delete window.__mdAttPreview;
  };
  window.__mdAttPreview = { uninstall };
  return uninstall;
}
