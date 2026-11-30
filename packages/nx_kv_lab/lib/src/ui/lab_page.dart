import 'package:flutter/material.dart';
import 'package:nx_kv_client/nx_kv_client.dart';

import '../controller.dart';
import '../host.dart';
import 'markdown.dart';
import 'widgets.dart';

/// **ui 出口**：一整块可以直接 `push` 进宿主路由的 nx-kv 面板。
///
/// 宿主只需要两样东西：一台服务（[NxKvHost.transport]）、一个称呼
/// （[NxKvHost.label]）。其余全在包里 —— 包括契约对账、队列树、任务正文、
/// 新建 / 完成 / 反馈 / 编辑这几条主链路。
///
/// 版式是自适应的：宽度 ≥ 860 用常驻侧栏，否则收进抽屉。窄屏的返回键先回到
/// 队列、再交给宿主路由，不会「点一下直接退出面板」。
class NxKvLabPage extends StatefulWidget {
  const NxKvLabPage({super.key, required this.host});

  final NxKvHost host;

  @override
  State<NxKvLabPage> createState() => _NxKvLabPageState();
}

class _NxKvLabPageState extends State<NxKvLabPage> {
  late final NxKvLabController _c;
  final _scaffold = GlobalKey<ScaffoldState>();

  @override
  void initState() {
    super.initState();
    _c = NxKvLabController(host: widget.host);
    _c.start();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) {
        final wide = MediaQuery.sizeOf(context).width >= 860;
        final sidebar = _Sidebar(
          controller: _c,
          onPicked: () {
            if (!wide) Navigator.of(context).pop();
          },
        );
        return Scaffold(
          key: _scaffold,
          appBar: AppBar(
            titleSpacing: wide ? 16 : 0,
            title: _Header(controller: _c),
            actions: [
              IconButton(
                tooltip: '契约与能力',
                onPressed: () => _showContract(context, _c),
                icon: const Icon(Icons.verified_outlined, size: 20),
              ),
              IconButton(
                tooltip: '刷新',
                onPressed: _c.busy ? null : _c.refresh,
                icon: _c.busy
                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.refresh_rounded, size: 20),
              ),
              const SizedBox(width: 4),
            ],
          ),
          drawer: wide ? null : Drawer(width: 320, child: SafeArea(child: sidebar)),
          body: wide
              ? Row(
                  children: [
                    SizedBox(width: 320, child: sidebar),
                    const VerticalDivider(width: 1),
                    Expanded(child: _Content(controller: _c, wide: wide)),
                  ],
                )
              : _Content(controller: _c, wide: wide),
        );
      },
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({required this.controller});

  final NxKvLabController controller;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final boot = controller.bootstrapInfo;
    return Row(
      children: [
        Icon(Icons.account_tree_outlined, size: 18, color: cs.primary),
        const SizedBox(width: 8),
        Flexible(
          child: Text(
            boot == null ? controller.host.label : '${controller.host.label} · ${boot.version}',
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600),
          ),
        ),
        if (controller.drift != null) ...[
          const SizedBox(width: 8),
          Tooltip(
            message: controller.drift!,
            child: Icon(Icons.warning_amber_rounded, size: 16, color: cs.error),
          ),
        ],
      ],
    );
  }
}

class _Content extends StatelessWidget {
  const _Content({required this.controller, required this.wide});

  final NxKvLabController controller;
  final bool wide;

  @override
  Widget build(BuildContext context) {
    if (controller.loading && controller.overview == null) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2.4));
    }
    if (controller.overview == null) {
      return NxKvEmpty(
        icon: Icons.cloud_off_outlined,
        title: '连不上这台服务',
        hint: controller.error ?? '检查宿主注入的 transport 是否可用',
        action: FilledButton.tonal(onPressed: controller.start, child: const Text('重试')),
      );
    }
    final task = controller.task;
    if (task != null) {
      return _TaskView(controller: controller, task: task, wide: wide);
    }
    if (controller.selected != null) {
      return _QueueView(controller: controller);
    }
    return const NxKvEmpty(
      icon: Icons.inbox_outlined,
      title: '还没有队列',
      hint: '先在 nx-kv 里登记一个仓库或目录，队列会自动出现在左侧。',
    );
  }
}

// ───────────────────────────── 侧栏 ─────────────────────────────

class _Sidebar extends StatelessWidget {
  const _Sidebar({required this.controller, required this.onPicked});

  final NxKvLabController controller;
  final VoidCallback onPicked;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final topics = controller.overview?.topics ?? const <LocaltaskListTopic>[];
    final groups = <String, List<LocaltaskListTopic>>{};
    for (final t in topics) {
      groups.putIfAbsent(t.repo?.name ?? '本地目录', () => []).add(t);
    }
    return Container(
      color: cs.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('队列', style: TextStyle(fontSize: 11, letterSpacing: 1.2, color: cs.onSurfaceVariant)),
                const SizedBox(height: 6),
                Text(
                  '待领 ${controller.overview?.waiting ?? 0} 条队列在等',
                  style: TextStyle(fontSize: 11.5, color: cs.onSurfaceVariant),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: topics.isEmpty
                ? const NxKvEmpty(icon: Icons.inbox_outlined, title: '队列为空')
                : ListView(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    children: [
                      for (final entry in groups.entries) ...[
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 10, 16, 4),
                          child: Text(
                            entry.key,
                            style: TextStyle(
                              fontSize: 10.5,
                              letterSpacing: 0.8,
                              fontWeight: FontWeight.w600,
                              color: cs.onSurfaceVariant,
                            ),
                          ),
                        ),
                        for (final t in entry.value)
                          _TopicRow(
                            topic: t,
                            selected: controller.selected?.key == t.key,
                            onTap: () {
                              controller.select(t.key);
                              onPicked();
                            },
                          ),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

class _TopicRow extends StatelessWidget {
  const _TopicRow({required this.topic, required this.selected, required this.onTap});

  final LocaltaskListTopic topic;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Material(
      color: selected ? cs.primary.withValues(alpha: 0.07) : Colors.transparent,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 9, 12, 9),
          child: Row(
            children: [
              Icon(
                topic.waiting ? Icons.bolt_rounded : Icons.folder_outlined,
                size: 16,
                color: selected ? cs.primary : cs.onSurfaceVariant,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      topic.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                        color: selected ? cs.primary : cs.onSurface,
                      ),
                    ),
                    if (topic.cwd.isNotEmpty)
                      Text(
                        topic.cwd,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 10, height: 1.5, color: cs.onSurfaceVariant),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              NxKvCount(value: topic.pending, color: cs.primary),
              if (topic.claimed > 0) ...[
                const SizedBox(width: 4),
                NxKvCount(value: topic.claimed, color: cs.tertiary),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

// ───────────────────────────── 队列 ─────────────────────────────

class _QueueView extends StatelessWidget {
  const _QueueView({required this.controller});

  final NxKvLabController controller;

  Future<void> _composeNew(BuildContext context) async {
    final text = await _compose(
      context,
      controller.host,
      title: '新建任务',
      initialText: '## 要做什么\n\n- \n\n## 验收\n\n- \n',
      submitLabel: '入队',
      hint: '第一行标题会作为列表里的任务名。',
    );
    if (text == null || text.trim().isEmpty) return;
    final message = await controller.add(text);
    if (!context.mounted) return;
    await _toast(context, message);
  }

  @override
  Widget build(BuildContext context) {
    final t = controller.selected!;
    final cs = Theme.of(context).colorScheme;
    final tasks = controller.queue?.tasks ?? const <LocaltaskTasksTask>[];
    // 组队列（cwd 为空）只做聚合展示：领取/新建都要落到成员项目，服务端没有 cwd 可定位。
    final writable = t.cwd.isNotEmpty;
    final compact = MediaQuery.sizeOf(context).width < 620;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: cs.outlineVariant))),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(t.name, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 2),
                    Text(
                      t.cwd.isEmpty ? t.key : t.cwd,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant),
                    ),
                    if (!writable)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          '组队列只做聚合：领取 / 新建请到成员项目的队列',
                          style: TextStyle(fontSize: 10, color: cs.onSurfaceVariant),
                        ),
                      ),
                  ],
                ),
              ),
              if (compact) ...[
                IconButton.filledTonal(
                  tooltip: '领取下一条',
                  onPressed: controller.busy || !writable
                      ? null
                      : () async {
                          final message = await controller.claimNext();
                          if (!context.mounted) return;
                          await _toast(context, message);
                        },
                  icon: const Icon(Icons.download_done_rounded, size: 18),
                ),
                const SizedBox(width: 6),
                IconButton.filledTonal(
                  tooltip: '新建任务',
                  onPressed: controller.busy || !writable ? null : () => _composeNew(context),
                  icon: const Icon(Icons.add_rounded, size: 18),
                ),
              ] else ...[
                OutlinedButton.icon(
                  onPressed: controller.busy || !writable
                      ? null
                      : () async {
                          final message = await controller.claimNext();
                          if (!context.mounted) return;
                          await _toast(context, message);
                        },
                  icon: const Icon(Icons.download_done_rounded, size: 16),
                  label: const Text('领取下一条'),
                ),
                const SizedBox(width: 8),
                FilledButton.tonalIcon(
                  onPressed: controller.busy || !writable ? null : () => _composeNew(context),
                  icon: const Icon(Icons.add_rounded, size: 16),
                  label: const Text('新建'),
                ),
              ],
            ],
          ),
        ),
        if (controller.queue == null)
          const Expanded(child: Center(child: CircularProgressIndicator(strokeWidth: 2.2)))
        else if (tasks.isEmpty)
          const Expanded(
            child: NxKvEmpty(
              icon: Icons.done_all_rounded,
              title: '这条队列没有待办',
              hint: 'agent 领取后会出现在这里；也可以点右上角「新建」先排一条。',
            ),
          )
        else
          Expanded(
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(vertical: 4),
              itemCount: tasks.length,
              separatorBuilder: (_, __) => Divider(height: 1, color: cs.outlineVariant.withValues(alpha: 0.6)),
              itemBuilder: (context, i) {
                final task = tasks[i];
                return _TaskRow(
                  task: task,
                  onTap: () => controller.openTask(task.id),
                );
              },
            ),
          ),
      ],
    );
  }
}

class _TaskRow extends StatelessWidget {
  const _TaskRow({required this.task, required this.onTap});

  final LocaltaskTasksTask task;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 11, 16, 11),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 3),
              child: Container(
                width: 7,
                height: 7,
                decoration: BoxDecoration(color: statusColor(task.status, cs), shape: BoxShape.circle),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    task.title.isEmpty ? '（无标题）' : task.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13.5,
                      height: 1.45,
                      fontWeight: task.status == 'pending' ? FontWeight.w600 : FontWeight.w400,
                      color: cs.onSurface,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    taskMeta(task),
                    style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            NxKvStatusTag(task.status, compact: true),
          ],
        ),
      ),
    );
  }
}

// ───────────────────────────── 任务正文 ─────────────────────────────

class _TaskView extends StatelessWidget {
  const _TaskView({required this.controller, required this.task, required this.wide});

  final NxKvLabController controller;
  final LocaltaskShowOutput task;
  final bool wide;

  Future<void> _done(BuildContext context) async {
    final text = await _compose(
      context,
      controller.host,
      title: '完成 #${task.id}',
      initialText: '## 本轮做了什么\n\n- \n\n## 怎么验的\n\n- \n\n## 遗留\n\n- 无\n',
      submitLabel: '标记完成',
      hint: '这段会直接进任务链，别写「已完成」三个字。',
    );
    if (text == null || text.trim().isEmpty) return;
    final message = await controller.done(task.id, text);
    if (!context.mounted) return;
    await _toast(context, message);
  }

  Future<void> _feedback(BuildContext context) async {
    final text = await _compose(
      context,
      controller.host,
      title: '验收反馈 · #${task.id}',
      initialText: '',
      submitLabel: '提交反馈',
      hint: '说清哪里不对、期望是什么。提交后任务会重开为下一轮。',
    );
    if (text == null || text.trim().isEmpty) return;
    final message = await controller.feedback(task.id, text);
    if (!context.mounted) return;
    await _toast(context, message);
  }

  Future<void> _edit(BuildContext context) async {
    final text = await _compose(
      context,
      controller.host,
      title: '编辑 #${task.id}',
      initialText: task.text,
      submitLabel: '保存',
      hint: '这是任务原文：开头 `---` 那段是归属信息，别删。',
    );
    if (text == null || text.trim().isEmpty) return;
    if (!context.mounted) return;
    if (text.trim() == task.text.trim()) {
      await _toast(context, '没有改动');
      return;
    }
    final message = await controller.edit(task.id, text);
    if (!context.mounted) return;
    await _toast(context, message);
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final host = controller.host;
    final compact = MediaQuery.sizeOf(context).width < 620;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.fromLTRB(8, 10, 12, 10),
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: cs.outlineVariant))),
          child: Row(
            children: [
              IconButton(
                tooltip: '回到队列',
                onPressed: controller.backToQueue,
                icon: const Icon(Icons.arrow_back_rounded, size: 20),
              ),
              Expanded(
                child: Row(
                  children: [
                    Text('#${task.id}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                    const SizedBox(width: 8),
                    NxKvStatusTag(task.status),
                    if (task.round > 1) ...[
                      const SizedBox(width: 6),
                      Text('第 ${task.round} 轮', style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant)),
                    ],
                  ],
                ),
              ),
              if (compact) ...[
                IconButton(
                  tooltip: '编辑',
                  onPressed: controller.busy ? null : () => _edit(context),
                  icon: const Icon(Icons.edit_outlined, size: 19),
                ),
                IconButton(
                  tooltip: '反馈',
                  onPressed: controller.busy ? null : () => _feedback(context),
                  icon: const Icon(Icons.rate_review_outlined, size: 19),
                ),
                IconButton.filled(
                  tooltip: '标记完成',
                  onPressed: controller.busy || task.status == 'done' ? null : () => _done(context),
                  icon: const Icon(Icons.check_rounded, size: 19),
                ),
              ] else ...[
                TextButton.icon(
                  onPressed: controller.busy ? null : () => _edit(context),
                  icon: const Icon(Icons.edit_outlined, size: 16),
                  label: const Text('编辑'),
                ),
                const SizedBox(width: 4),
                OutlinedButton.icon(
                  onPressed: controller.busy ? null : () => _feedback(context),
                  icon: const Icon(Icons.rate_review_outlined, size: 16),
                  label: const Text('反馈'),
                ),
                const SizedBox(width: 8),
                FilledButton.icon(
                  onPressed: controller.busy || task.status == 'done' ? null : () => _done(context),
                  icon: const Icon(Icons.check_rounded, size: 17),
                  label: const Text('完成'),
                ),
              ],
            ],
          ),
        ),
        Expanded(
          child: SingleChildScrollView(
            padding: EdgeInsets.fromLTRB(wide ? 28 : 16, 18, wide ? 28 : 16, 40),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                NxKvSection(
                  tokens: host.tokens,
                  title: '状态',
                  child: Column(
                    children: [
                      NxKvMetaRow('创建', humanTime(task.createdAt)),
                      if (task.consumedAt.isNotEmpty)
                        NxKvMetaRow('领取', '${humanTime(task.consumedAt)}${task.pickupSec == null ? '' : '（等 ${task.pickupSec}s）'}'),
                      if (task.completedAt.isNotEmpty) NxKvMetaRow('完成', humanTime(task.completedAt)),
                      if (task.claimedByName.isNotEmpty) NxKvMetaRow('领取方', task.claimedByName),
                      if (task.blockBy.isNotEmpty) NxKvMetaRow('依赖', task.blockBy.join('、')),
                    ],
                  ),
                ),
                NxKvSection(
                  tokens: host.tokens,
                  title: '正文',
                  child: NxKvMarkdown(text: task.text, host: host),
                ),
                if (task.roundSummary.isNotEmpty)
                  NxKvSection(
                    tokens: host.tokens,
                    title: '本轮总结',
                    child: NxKvMarkdown(text: task.roundSummary, host: host),
                  ),
                if (task.attachments != null && task.attachments!.isNotEmpty)
                  NxKvSection(
                    tokens: host.tokens,
                    title: '附件 · ${task.attachments!.length}',
                    child: Column(
                      children: [
                        for (final a in task.attachments!)
                          _AttachmentRow(
                            attachment: a,
                            onTap: () => host.openAttachment(
                              NxKvAttachmentRef(
                                id: a.id,
                                name: a.name,
                                kindLabel: a.kindLabel,
                                isImage: a.isImage,
                                sizeText: a.sizeText,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _AttachmentRow extends StatelessWidget {
  const _AttachmentRow({required this.attachment, required this.onTap});

  final LocaltaskShowAttachment attachment;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
        child: Row(
          children: [
            Icon(
              attachment.isImage ? Icons.image_outlined : Icons.attach_file_rounded,
              size: 16,
              color: cs.onSurfaceVariant,
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                attachment.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 12.5),
              ),
            ),
            Text(
              '${attachment.kindLabel}${attachment.sizeText.isEmpty ? '' : ' · ${attachment.sizeText}'}',
              style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant),
            ),
          ],
        ),
      ),
    );
  }
}

// ───────────────────────────── 契约面板 ─────────────────────────────

Future<void> _showContract(BuildContext context, NxKvLabController c) async {
  final contract = c.remoteContract;
  if (contract == null) return;
  await showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (ctx) {
      final cs = Theme.of(ctx).colorScheme;
      return DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.6,
        maxChildSize: 0.92,
        builder: (ctx, scroll) => ListView(
          controller: scroll,
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 28),
          children: [
            Text('契约与能力', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: cs.onSurface)),
            const SizedBox(height: 10),
            NxKvMetaRow('服务端', 'nx-kv ${contract.version}'),
            NxKvMetaRow('指纹', contract.hash),
            NxKvMetaRow('端侧', '${c.serve.clientContractHash}（nx_kv_lab ${c.serve.clientContractVersion}）'),
            const SizedBox(height: 8),
            if (c.drift == null)
              Text('端侧与服务端一致', style: TextStyle(fontSize: 12, color: cs.primary))
            else
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: cs.error.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: cs.error.withValues(alpha: 0.3)),
                ),
                child: Text(c.drift!, style: TextStyle(fontSize: 12, height: 1.6, color: cs.error)),
              ),
            const SizedBox(height: 16),
            Text('动作 · ${contract.actions.length}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            for (final a in contract.actions)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(
                      width: 170,
                      child: Text(a.id, style: const TextStyle(fontSize: 11.5, fontFamily: 'monospace')),
                    ),
                    Expanded(
                      child: Text(
                        a.http ?? '仅 CLI',
                        style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant, fontFamily: 'monospace'),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      );
    },
  );
}

// ───────────────────────────── 输入与提示 ─────────────────────────────

/// 先问宿主要不要接管编辑器，不接管再用包内置对话框。
Future<String?> _compose(
  BuildContext context,
  NxKvHost host, {
  required String title,
  required String initialText,
  required String submitLabel,
  String? hint,
}) async {
  final custom = await host.editMarkdown(NxKvMarkdownRequest(
    title: title,
    initialText: initialText,
    submitLabel: submitLabel,
    hint: hint,
  ));
  if (custom.handled) return custom.text;
  if (!context.mounted) return null;
  return _askText(
    context,
    title: title,
    initialText: initialText,
    submitLabel: submitLabel,
    hint: hint,
  );
}

Future<String?> _askText(
  BuildContext context, {
  required String title,
  required String initialText,
  required String submitLabel,
  String? hint,
}) async {
  final controller = TextEditingController(text: initialText);
  controller.selection = TextSelection.collapsed(offset: initialText.length);
  try {
    return await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
        content: SizedBox(
          // 窄屏别用固定 560：AlertDialog 的左右留白会把它顶出屏幕。
          width: (MediaQuery.sizeOf(ctx).width - 80).clamp(240.0, 560.0),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (hint != null) ...[
                Text(hint, style: TextStyle(fontSize: 11.5, height: 1.5, color: Theme.of(ctx).colorScheme.onSurfaceVariant)),
                const SizedBox(height: 8),
              ],
              TextField(
                controller: controller,
                minLines: 8,
                maxLines: 14,
                autofocus: true,
                style: const TextStyle(fontSize: 13, height: 1.6),
                decoration: const InputDecoration(
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('取消')),
          FilledButton(onPressed: () => Navigator.of(ctx).pop(controller.text), child: Text(submitLabel)),
        ],
      ),
    );
  } finally {
    controller.dispose();
  }
}

Future<void> _toast(BuildContext context, String message) async {
  if (!context.mounted) return;
  ScaffoldMessenger.of(context)
    ..clearSnackBars()
    ..showSnackBar(SnackBar(
      content: Text(message, style: const TextStyle(fontSize: 12.5)),
      behavior: SnackBarBehavior.floating,
      duration: const Duration(seconds: 3),
    ));
}
