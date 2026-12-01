import 'dart:typed_data';

import 'package:flutter/material.dart';

import 'motion.dart';

/// 取附件字节的口径：给 id，回字节；null = 取不到 / 宿主不支持。
typedef NxKvImageBytes = Future<Uint8List?> Function(String id);

/// 正文里的图：`![说明](fileId)` 的目标是**附件仓的不透明 id**，
/// 通用渲染器（`Image.network` / `Image.file`）画不了 —— 所以先经宿主取字节，
/// 再 `Image.memory` 内联画出来，点开全屏可缩放。
///
/// 三态都有话说：取的过程中说「正取图」、取不到说「取不回来 + 重试」、空文件说
/// 「这张图是空的」—— 一张图坏了不该把整页正文拖成空白。
class NxKvInlineImage extends StatefulWidget {
  const NxKvInlineImage({
    super.key,
    required this.id,
    required this.name,
    required this.load,
    this.height = 180,
    this.radius = 12,
    this.onFallback,
  });

  final String id;
  final String name;
  final NxKvImageBytes load;
  final double height;
  final double radius;

  /// 取不到字节时的兜底动作（通常是宿主的「用系统打开」）；null = 不给这个按钮。
  final VoidCallback? onFallback;

  @override
  State<NxKvInlineImage> createState() => _NxKvInlineImageState();
}

class _NxKvInlineImageState extends State<NxKvInlineImage> {
  late Future<Uint8List?> _future = widget.load(widget.id);

  @override
  void didUpdateWidget(covariant NxKvInlineImage old) {
    super.didUpdateWidget(old);
    if (old.id != widget.id) _future = widget.load(widget.id);
  }

  void _retry() => setState(() => _future = widget.load(widget.id));

  Future<void> _open(Uint8List bytes) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
      fullscreenDialog: true,
      builder: (_) => NxKvImageViewer(name: widget.name, bytes: bytes),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return FutureBuilder<Uint8List?>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return Container(
            height: widget.height * 0.55,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: cs.onSurfaceVariant.withValues(alpha: 0.04),
              borderRadius: BorderRadius.circular(widget.radius),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2)),
                const SizedBox(width: 8),
                Text('正取图…', style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant)),
              ],
            ),
          );
        }
        if (snap.hasError) return _failed(context, NxKvLabHumanize.of(snap.error!));
        final bytes = snap.data;
        if (bytes == null) return _failed(context, '宿主没有提供这张图的字节');
        if (bytes.isEmpty) {
          return Text('（这张图是空的）', style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant));
        }
        return NxKvPress(
          semanticLabel: '查看图片 ${widget.name}',
          scale: 0.985,
          onTap: () => _open(bytes),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(widget.radius),
            child: Image.memory(
              bytes,
              height: widget.height,
              width: double.infinity,
              fit: BoxFit.cover,
              gaplessPlayback: true,
              errorBuilder: (_, __, ___) => Text(
                '这张图画不出来（格式不支持）',
                style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _failed(BuildContext context, String reason) {
    final cs = Theme.of(context).colorScheme;
    return Row(
      children: [
        Icon(Icons.broken_image_rounded, size: 15, color: cs.error),
        const SizedBox(width: 4),
        Expanded(
          child: Text(
            '取不回来：$reason',
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 10.5, color: cs.error),
          ),
        ),
        if (widget.onFallback != null)
          TextButton(
            onPressed: widget.onFallback,
            style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
            child: const Text('交给宿主', style: TextStyle(fontSize: 10)),
          ),
        TextButton(
          onPressed: _retry,
          style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
          child: const Text('重试', style: TextStyle(fontSize: 10)),
        ),
      ],
    );
  }
}

/// 全屏看图：黑底 + 双指缩放，四角都能拖。
///
/// 不挂 AppBar：看图页的标题是「哪张图」，一行淡色文件名就够；常驻的 56dp 黑条
/// 只会把图往下压，与「可视空间最大化」相抵。
class NxKvImageViewer extends StatelessWidget {
  const NxKvImageViewer({super.key, required this.name, required this.bytes});

  final String name;
  final Uint8List bytes;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          Positioned.fill(
            child: GestureDetector(
              onTap: () => Navigator.of(context).maybePop(),
              child: InteractiveViewer(
                maxScale: 6,
                child: Center(child: Image.memory(bytes, fit: BoxFit.contain)),
              ),
            ),
          ),
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: SafeArea(
              bottom: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(8, 6, 12, 6),
                child: Row(
                  children: [
                    IconButton(
                      tooltip: '关闭',
                      onPressed: () => Navigator.of(context).maybePop(),
                      icon: const Icon(Icons.close_rounded, color: Colors.white70, size: 20),
                    ),
                    const SizedBox(width: 4),
                    Expanded(
                      child: Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.white70, fontSize: 12),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// 把异常翻成一句人话。
///
/// 单独抽出来是因为图片这条链路会被正文、附件区、全屏三处共用，而它们都不该
/// 引 controller（那会把「渲染」绑到「会话」上）。
abstract final class NxKvLabHumanize {
  static String of(Object e) {
    final text = e.toString();
    return text.startsWith('Exception: ') ? text.substring(11) : text;
  }
}

/// 一张「图片附件」在正文里用的最小描述。
@immutable
class NxKvImageTarget {
  const NxKvImageTarget({required this.id, required this.name});
  final String id;
  final String name;
}
