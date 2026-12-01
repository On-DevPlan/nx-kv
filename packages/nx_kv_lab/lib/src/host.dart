import 'dart:typed_data';

import 'package:flutter/widgets.dart';

/// 发一次请求，返回**完整信封**（`{ok,data}` / `{ok,error}`）的 JSON。
///
/// 与生成客户端的 `NxKvTransport` 同形，但这里是包的公开入口：宿主实现它，
/// 把方法/路径/查询/正文交给自己的链路（应用前缀、设备令牌、桥、HTTP 都由宿主负责）。
typedef NxKvTransport = Future<Object?> Function(
  String method,
  String path,
  Map<String, String> query,
  Object? body,
);

/// 面板的间距 / 圆角刻度。
///
/// 宿主可以整组替换（fr 有自己的 design_tokens），只实现 [NxKvTokens] 的构造即可；
/// 默认值与 nx-kv Web 面板同一套 4pt 栅格。
@immutable
class NxKvTokens {
  const NxKvTokens({
    this.xxs = 4,
    this.xs = 8,
    this.sm = 12,
    this.md = 16,
    this.lg = 24,
    this.xl = 32,
    this.radiusSm = 8,
    this.radiusMd = 12,
    this.radiusLg = 18,
  });

  final double xxs;
  final double xs;
  final double sm;
  final double md;
  final double lg;
  final double xl;
  final double radiusSm;
  final double radiusMd;
  final double radiusLg;

  static const NxKvTokens fallback = NxKvTokens();
}

/// 宿主接管 markdown 编辑时收到的一次请求。
@immutable
class NxKvMarkdownRequest {
  const NxKvMarkdownRequest({
    required this.title,
    required this.initialText,
    required this.submitLabel,
    this.hint,
    this.quote,
  });

  final String title;
  final String initialText;
  final String submitLabel;
  final String? hint;

  /// 段落级评价的锚点原文（有值时编辑器应把它展示在输入框上方）。
  final String? quote;
}

/// 宿主编辑器的返回值。
///
/// [handled] 为 false = 宿主不接管，包用内置对话框；为 true 时 [text] 即结果，
/// null 表示用户取消。
@immutable
class NxKvComposeResult {
  const NxKvComposeResult({required this.handled, this.text});

  const NxKvComposeResult.cancelled() : handled = true, text = null;

  final bool handled;
  final String? text;
}

/// 附件在 UI 里的最小描述（真实字节由宿主按 [id] 自己取）。
@immutable
class NxKvAttachmentRef {
  const NxKvAttachmentRef({
    required this.id,
    required this.name,
    required this.kindLabel,
    required this.isImage,
    this.sizeText,
  });

  final String id;
  final String name;
  final String kindLabel;
  final bool isImage;
  final String? sizeText;
}

/// 宿主选中的一张图（或任意文件）。
///
/// 只给**字节与文件名**：落盘、命名、拼 embed 语法都由包交给服务端（`file.upload`），
/// 宿主不必知道 nx-kv 的附件仓在哪、正文里该写什么语法。
@immutable
class NxKvPickedImage {
  const NxKvPickedImage({required this.bytes, required this.name, this.contentType});

  final Uint8List bytes;
  final String name;
  final String? contentType;
}

/// 宿主必须提供的一切。
///
/// 这是整个包**唯一的对外依赖面**：包不知道 nx-kv 挂在哪、令牌怎么带、主题长什么样。
/// 想换 UI、换主题、换 markdown 渲染，都在这一层接管，不用改包。
///
/// ## 实现方式是 `extends`，不是 `implements`
///
/// 下面那五个可选钩子都写了默认实现，但 Dart 的 `implements` **只承诺形状、
/// 不继承实现体** —— 用 `implements` 会被要求把五个钩子连同签名一起重写一遍，
/// 「宿主只实现两项」当场变成假的（实测踩过：`non_abstract_class_inherits_abstract_member`）。
/// 所以这里声明成 `base` 类，编译期就拦住误用；宿主的写法是：
///
/// ```dart
/// base class MyHost extends NxKvHost {
///   @override
///   final String label;
///   @override
///   NxKvTransport get transport => (m, p, q, b) => ...;
/// }
/// ```
///
/// 实现方通常只有二三十行（fr 的适配器见 README 示例）。
abstract base class NxKvHost {
  /// 必填：怎么发一次请求。
  NxKvTransport get transport;

  /// 必填：界面上怎么称呼这台服务（"我的笔记本" / "127.0.0.1:7877"）。
  String get label;

  /// 间距与圆角。默认 4pt 栅格。
  NxKvTokens get tokens => NxKvTokens.fallback;

  /// 可选：选一张图（或文件）给面板；null = 没选 / 宿主不支持。
  ///
  /// 只需要给字节：上传与正文片段由包负责。传 [context] 是因为宿主往往要自己弹
  /// 一个「相册还是拍照」的选择，没有 context 就没法挂载那层 UI。
  Future<NxKvPickedImage?> pickImage(BuildContext context) async => null;

  /// 可选：接管 markdown 编辑（默认用包内置对话框）。
  Future<NxKvComposeResult> editMarkdown(NxKvMarkdownRequest request) async =>
      const NxKvComposeResult(handled: false);

  /// 可选：接管 markdown 渲染（默认用包内置的轻量渲染器）。
  Widget? buildMarkdown(
    BuildContext context,
    String markdown, {
    ValueChanged<String>? onQuote,
  }) =>
      null;

  /// 可选：打开/下载附件（默认什么也不做）。
  Future<void> openAttachment(NxKvAttachmentRef attachment) async {}

  /// 可选：按附件 id 取**字节**（面板自己画图，不交给宿主画）。
  ///
  /// 正文里的 `![名](id)`、附件区的缩略图、全屏看图都走这里。id 是附件仓的
  /// **不透明键**（不是 http 地址，也不是本机路径），所以 `Image.network` 取不到；
  /// 取一次就够 —— 包内按 id 缓存，同一张图不会因为滚动重取。
  ///
  /// 返回 null = 取不到 / 宿主不支持：面板就地显示「取不回来」，不影响正文其余部分。
  Future<Uint8List?> readAttachment(String id) async => null;
}
