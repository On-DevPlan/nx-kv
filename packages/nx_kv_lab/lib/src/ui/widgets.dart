import 'package:flutter/material.dart';
import 'package:nx_kv_client/nx_kv_client.dart';

import '../host.dart';

Color statusColor(String status, ColorScheme cs) => switch (status) {
      'pending' => cs.primary,
      'claimed' => cs.tertiary,
      'done' => cs.outline,
      'cancelled' => cs.error,
      'blocked' => cs.error,
      'timeout' => cs.outline,
      _ => cs.outline,
    };

String statusLabel(String status) => switch (status) {
      'pending' => '待领取',
      'claimed' => '进行中',
      'done' => '已完成',
      'cancelled' => '已取消',
      'blocked' => '被挡住',
      'timeout' => '没活',
      _ => status,
    };

/// 状态胶囊：只表达状态，不做整块底色（和 Web 面板同一口径）。
class NxKvStatusTag extends StatelessWidget {
  const NxKvStatusTag(this.status, {super.key, this.compact = false});

  final String status;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final color = statusColor(status, cs);
    return Container(
      padding: EdgeInsets.symmetric(horizontal: compact ? 6 : 8, vertical: compact ? 1 : 2),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.09),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        statusLabel(status),
        style: TextStyle(fontSize: compact ? 10 : 11, height: 1.3, fontWeight: FontWeight.w500, color: color),
      ),
    );
  }
}

/// 计数徽标（待领 / 进行）。
class NxKvCount extends StatelessWidget {
  const NxKvCount({super.key, required this.value, required this.color, this.suffix});

  final int value;
  final Color color;
  final String? suffix;

  @override
  Widget build(BuildContext context) {
    if (value == 0) return const SizedBox.shrink();
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        suffix == null ? '$value' : '$value$suffix',
        style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: color),
      ),
    );
  }
}

class NxKvMetaRow extends StatelessWidget {
  const NxKvMetaRow(this.label, this.value, {super.key});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 64,
            child: Text(label, style: TextStyle(fontSize: 11.5, height: 1.6, color: cs.onSurfaceVariant)),
          ),
          Expanded(
            child: Text(value, style: TextStyle(fontSize: 11.5, height: 1.6, color: cs.onSurface)),
          ),
        ],
      ),
    );
  }
}

/// 分区卡片：描边、不填色，标题带上分割线。
class NxKvSection extends StatelessWidget {
  const NxKvSection({super.key, required this.title, required this.child, this.trailing, this.tokens});

  final String title;
  final Widget child;
  final Widget? trailing;
  final NxKvTokens? tokens;

  @override
  Widget build(BuildContext context) {
    final t = tokens ?? NxKvTokens.fallback;
    final cs = Theme.of(context).colorScheme;
    return Container(
      margin: EdgeInsets.only(bottom: t.sm),
      decoration: BoxDecoration(
        border: Border.all(color: cs.outlineVariant.withValues(alpha: 0.7)),
        borderRadius: BorderRadius.circular(t.radiusMd),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: EdgeInsets.fromLTRB(t.sm, t.xs, t.sm, t.xs),
            decoration: BoxDecoration(border: Border(bottom: BorderSide(color: cs.outlineVariant))),
            child: Row(
              children: [
                Expanded(
                  child: Text(title, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                ),
                if (trailing != null) trailing!,
              ],
            ),
          ),
          Padding(padding: EdgeInsets.all(t.sm), child: child),
        ],
      ),
    );
  }
}

/// 空态：一句话 + 可选动作。
class NxKvEmpty extends StatelessWidget {
  const NxKvEmpty({super.key, required this.icon, required this.title, this.hint, this.action});

  final IconData icon;
  final String title;
  final String? hint;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 34, color: cs.outline),
            const SizedBox(height: 12),
            Text(title, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: cs.onSurface)),
            if (hint != null) ...[
              const SizedBox(height: 6),
              Text(
                hint!,
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12, height: 1.6, color: cs.onSurfaceVariant),
              ),
            ],
            if (action != null) ...[const SizedBox(height: 16), action!],
          ],
        ),
      ),
    );
  }
}

/// 一行小字的时间：服务端给的是 ISO 串，面板只显示到分钟。
String humanTime(String iso) {
  if (iso.isEmpty) return '';
  final t = DateTime.tryParse(iso);
  if (t == null) return iso;
  final l = t.toLocal();
  String two(int v) => v.toString().padLeft(2, '0');
  return '${l.month}-${two(l.day)} ${two(l.hour)}:${two(l.minute)}';
}

/// 把「第几轮 / 领取人」压成一行次要信息。
String taskMeta(LocaltaskTasksTask t) {
  final parts = <String>['#${t.id}'];
  if (t.round > 1) parts.add('第 ${t.round} 轮');
  if (t.claimedByName.isNotEmpty) parts.add(t.claimedByName);
  if (t.createdAt.isNotEmpty) parts.add(humanTime(t.createdAt));
  return parts.join(' · ');
}
