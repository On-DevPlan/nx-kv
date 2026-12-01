import 'package:flutter/material.dart';

/// 面板的**动效与按压原语**。
///
/// 面板是移动端常驻页，"手感"是能不能用的另一半：列表行按下去要缩一下再弹回、
/// 头像/徽标数字变化要有过渡、而不是硬切。
///
/// ## 为什么曲线写死成 `Cubic`
///
/// `Curves.easeOutBack` 内部也是三次贝塞尔，但读不到控制点 —— 写死之后测试可以直接
/// 采样 `transform(t)`，把「它确实过冲」变成断言（[NxKvMotionTest] 那种采样）。
/// [snap] 的 y2 = 1.56 会让曲线越过 1 再回来，过冲就是「弹」的数学定义。
///
/// ## 为什么不用 `Curves.elasticOut`
///
/// 它过冲 10% 以上还要来回抖两下，在 44dp 的行上像抽筋；[snap] 是「弹一下就停」。
abstract final class NxKvMotion {
  /// 起步猛、收尾软（≈ easeOutQuint）。
  static const Cubic glide = Cubic(0.22, 1.00, 0.36, 1.00);

  /// 过冲回位（≈ easeOutBack）：按下 / 抬起 / 切换都用它。
  static const Cubic snap = Cubic(0.34, 1.56, 0.64, 1.00);

  /// 一次按压的时长。
  static const Duration press = Duration(milliseconds: 110);

  /// 一次状态切换（展开、换选中）的时长。
  static const Duration settle = Duration(milliseconds: 240);
}

/// 按压回弹：按下缩一点，抬起弹回来。
///
/// 为什么不用 `InkWell`：Material 的水波纹是「圆形扩散 + 变暗」，跟面板要的
/// 「整块轻轻缩一下」是两套语言，而且波纹会把圆角矩形的形状糊掉。这里用缩放 +
/// 容器自身的颜色过渡：行是什么形状，按下去还是什么形状。
///
/// 无障碍：纯装饰的按压不要给 [semanticLabel]；可点的物件给了它，读屏才会念出来。
class NxKvPress extends StatefulWidget {
  const NxKvPress({
    super.key,
    required this.child,
    this.onTap,
    this.onLongPress,
    this.scale = 0.97,
    this.semanticLabel,
  });

  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final double scale;
  final String? semanticLabel;

  @override
  State<NxKvPress> createState() => _NxKvPressState();
}

class _NxKvPressState extends State<NxKvPress> {
  bool _down = false;

  bool get _enabled => widget.onTap != null || widget.onLongPress != null;

  void _set(bool v) {
    if (!_enabled || _down == v) return;
    setState(() => _down = v);
  }

  @override
  Widget build(BuildContext context) {
    final body = AnimatedScale(
      scale: _down ? widget.scale : 1,
      duration: NxKvMotion.press,
      curve: _down ? NxKvMotion.glide : NxKvMotion.snap,
      child: widget.child,
    );
    if (!_enabled) return body;
    return Semantics(
      button: true,
      label: widget.semanticLabel,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => _set(true),
        onTapUp: (_) => _set(false),
        onTapCancel: () => _set(false),
        onTap: widget.onTap,
        onLongPress: widget.onLongPress,
        child: body,
      ),
    );
  }
}
