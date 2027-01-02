// 悬浮解释小圆点 i：说明从页面正文挪进 tooltip（native title 不可控，用 CSS data-tip）。
// 文案只挂在 aria-label / data-tip 上，页面不再铺成片的 11px 小字。
export function InfoDot({ tip, label }: { tip: string; label?: string }) {
  if (!tip) return null;
  return (
    <span className="pr-i" role="img" aria-label={label || tip} tabIndex={0} data-tip={tip}>
      i
    </span>
  );
}
