import 'package:flutter/material.dart';

import '../host.dart';

/// 正文渲染：默认一个**轻量**渲染器（标题 / 列表 / 代码块 / 引用 / 粗体 / 行内码），
/// 宿主可以用 [NxKvHost.buildMarkdown] 整个换掉。
///
/// 为什么包内不引第三方 markdown 包：这层只是「把任务正文读给人看」，
/// 引一个渲染引擎会把包的依赖面从 1 个（生成客户端）变成一层树；
/// 真需要完整语法时，宿主接管即可 —— 这也是「出口可接入」的一部分。
class NxKvMarkdown extends StatelessWidget {
  const NxKvMarkdown({super.key, required this.text, this.host, this.onQuote});

  final String text;
  final NxKvHost? host;
  final ValueChanged<String>? onQuote;

  @override
  Widget build(BuildContext context) {
    final custom = host?.buildMarkdown(context, text, onQuote: onQuote);
    if (custom != null) return custom;
    return _DefaultMarkdown(text: text, tokens: host?.tokens ?? NxKvTokens.fallback);
  }
}

class _DefaultMarkdown extends StatelessWidget {
  const _DefaultMarkdown({required this.text, required this.tokens});

  final String text;
  final NxKvTokens tokens;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final blocks = _parse(text);
    final children = <Widget>[];
    for (final b in blocks) {
      if (children.isNotEmpty) {
        children.add(SizedBox(height: b.kind == _Kind.meta ? tokens.xs : tokens.sm));
      }
      children.add(_render(context, theme, b));
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
  }

  Widget _render(BuildContext context, ThemeData theme, _Block b) {
    final cs = theme.colorScheme;
    switch (b.kind) {
      case _Kind.meta:
        return Container(
          padding: EdgeInsets.symmetric(horizontal: tokens.xs, vertical: tokens.xxs + 2),
          decoration: BoxDecoration(
            color: cs.surfaceContainerHighest.withValues(alpha: 0.45),
            borderRadius: BorderRadius.circular(tokens.radiusSm),
          ),
          child: Text(
            b.text.trim(),
            style: TextStyle(
              fontSize: 11,
              height: 1.5,
              fontFamily: 'monospace',
              color: cs.onSurfaceVariant,
            ),
          ),
        );
      case _Kind.code:
        return Container(
          padding: EdgeInsets.all(tokens.sm),
          decoration: BoxDecoration(
            color: cs.surfaceContainerHighest.withValues(alpha: 0.55),
            borderRadius: BorderRadius.circular(tokens.radiusSm),
            border: Border.all(color: cs.outlineVariant.withValues(alpha: 0.5)),
          ),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Text(
              b.text,
              style: TextStyle(fontSize: 12, height: 1.6, fontFamily: 'monospace', color: cs.onSurface),
            ),
          ),
        );
      case _Kind.rule:
        return Divider(height: tokens.md, color: cs.outlineVariant);
      case _Kind.quote:
        return Container(
          padding: EdgeInsets.only(left: tokens.sm),
          decoration: BoxDecoration(
            border: Border(left: BorderSide(color: cs.outlineVariant, width: 3)),
          ),
          child: _inline(b.text, theme, italic: true),
        );
      case _Kind.heading:
        final size = switch (b.level) {
          1 => 19.0,
          2 => 16.5,
          3 => 15.0,
          _ => 14.0,
        };
        return Padding(
          padding: EdgeInsets.only(top: b.level == 1 ? tokens.xs : tokens.xxs),
          child: _inline(b.text, theme, size: size, weight: FontWeight.w700, height: 1.4),
        );
      case _Kind.bullet:
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 18,
              child: Text('•', style: TextStyle(fontSize: 14, height: 1.6, color: cs.onSurfaceVariant)),
            ),
            Expanded(child: _inline(b.text, theme)),
          ],
        );
      case _Kind.ordered:
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 26,
              child: Text('${b.level}.', style: TextStyle(fontSize: 12.5, height: 1.7, color: cs.onSurfaceVariant)),
            ),
            Expanded(child: _inline(b.text, theme)),
          ],
        );
      case _Kind.paragraph:
        return _inline(b.text, theme);
    }
  }

  Widget _inline(
    String source,
    ThemeData theme, {
    double size = 14,
    FontWeight weight = FontWeight.w400,
    double height = 1.75,
    bool italic = false,
  }) {
    final cs = theme.colorScheme;
    final spans = <TextSpan>[];
    final pattern = RegExp(r'\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*');
    var cursor = 0;
    for (final m in pattern.allMatches(source)) {
      if (m.start > cursor) {
        spans.add(TextSpan(text: source.substring(cursor, m.start)));
      }
      if (m.group(1) != null) {
        spans.add(TextSpan(text: m.group(1), style: const TextStyle(fontWeight: FontWeight.w700)));
      } else if (m.group(2) != null) {
        spans.add(TextSpan(
          text: m.group(2),
          style: TextStyle(
            fontFamily: 'monospace',
            fontSize: size - 1,
            color: cs.primary,
            backgroundColor: cs.primary.withValues(alpha: 0.06),
          ),
        ));
      } else if (m.group(3) != null) {
        spans.add(TextSpan(text: m.group(3), style: const TextStyle(fontStyle: FontStyle.italic)));
      }
      cursor = m.end;
    }
    if (cursor < source.length) spans.add(TextSpan(text: source.substring(cursor)));

    return SelectableText.rich(
      TextSpan(
        children: spans,
        style: TextStyle(
          fontSize: size,
          height: height,
          fontWeight: weight,
          fontStyle: italic ? FontStyle.italic : FontStyle.normal,
          color: italic ? cs.onSurfaceVariant : cs.onSurface,
        ),
      ),
    );
  }
}

enum _Kind { meta, heading, paragraph, bullet, ordered, code, quote, rule }

class _Block {
  const _Block(this.kind, this.text, {this.level = 1});
  final _Kind kind;
  final String text;
  final int level;
}

/// 解析顺序是「一层层剥」：frontmatter → 围栏代码 → 标题/列表/引用/分隔线 → 段落。
/// 不追求完整 CommonMark：面板要读的是任务正文，不是渲染比赛。
List<_Block> _parse(String raw) {
  final lines = raw.replaceAll('\r\n', '\n').split('\n');
  final blocks = <_Block>[];
  var i = 0;

  // frontmatter：任务正文开头的 `---` 归属块，读的时候压暗，不参与正文排版。
  if (lines.isNotEmpty && lines.first.trim() == '---') {
    final end = lines.indexWhere((l) => l.trim() == '---', 1);
    if (end > 0 && end <= 24) {
      blocks.add(_Block(_Kind.meta, lines.sublist(1, end).join('\n')));
      i = end + 1;
    }
  }

  final paragraph = <String>[];

  void flush() {
    if (paragraph.isEmpty) return;
    blocks.add(_Block(_Kind.paragraph, paragraph.join('\n')));
    paragraph.clear();
  }

  while (i < lines.length) {
    final line = lines[i];
    final trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      flush();
      final lang = trimmed.substring(3).trim();
      final code = <String>[];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code.add(lines[i]);
        i++;
      }
      i++; // 跳过收尾围栏
      blocks.add(_Block(_Kind.code, code.join('\n'), level: lang.isEmpty ? 0 : 1));
      continue;
    }

    if (trimmed.isEmpty) {
      flush();
      i++;
      continue;
    }

    final heading = RegExp(r'^(#{1,6})\s+(.*)$').firstMatch(trimmed);
    if (heading != null) {
      flush();
      blocks.add(_Block(_Kind.heading, heading.group(2)!, level: heading.group(1)!.length));
      i++;
      continue;
    }

    if (RegExp(r'^(-{3,}|\*{3,}|_{3,})$').hasMatch(trimmed)) {
      flush();
      blocks.add(const _Block(_Kind.rule, ''));
      i++;
      continue;
    }

    final bullet = RegExp(r'^[-*+]\s+(.*)$').firstMatch(trimmed);
    if (bullet != null) {
      flush();
      blocks.add(_Block(_Kind.bullet, bullet.group(1)!));
      i++;
      continue;
    }

    final ordered = RegExp(r'^(\d{1,3})[.)]\s+(.*)$').firstMatch(trimmed);
    if (ordered != null) {
      flush();
      blocks.add(_Block(_Kind.ordered, ordered.group(2)!, level: int.parse(ordered.group(1)!)));
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      flush();
      blocks.add(_Block(_Kind.quote, trimmed.substring(1).trim()));
      i++;
      continue;
    }

    paragraph.add(trimmed);
    i++;
  }
  flush();
  return blocks;
}
