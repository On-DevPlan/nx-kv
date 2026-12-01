import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:nx_kv_client/nx_kv_client.dart';

import '../controller.dart';
import '../host.dart';
import '../model/tree.dart';
import 'attachment_image.dart';
import 'markdown.dart';
import 'motion.dart';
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
                tooltip: '队列总览',
                onPressed: _c.clearSelection,
                icon: const Icon(Icons.dashboard_outlined, size: 20),
              ),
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
    if (controller.selectedGroup != null) {
      return _GroupView(controller: controller);
    }
    if (controller.selected != null) {
      return _QueueView(controller: controller);
    }
    // 什么都没选 = 队列总览：一屏看清「这活属于谁、现在什么状态、点进去看什么」。
    return _TopicsOverview(controller: controller);
  }
}

// ───────────────────────────── 总览 ─────────────────────────────

/// 队列总览：一条队列一张卡（领域、现状、计数、入口）。
///
/// 这页不是「另一份侧栏」：侧栏答「在哪条队列上干活」，总览答「一共有什么活、哪条
/// 最急」—— 所以按待领降序排，并且把仓库键与工作目录一起摆出来（那是 agent 要的
/// 事实，不是装饰）。
class _TopicsOverview extends StatelessWidget {
  const _TopicsOverview({required this.controller});

  final NxKvLabController controller;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final topics = controller.allTopics;
    if (topics.isEmpty) {
      return NxKvEmpty(
        icon: Icons.inbox_outlined,
        title: '还没有队列',
        hint: controller.error ?? '先在 nx-kv 里登记一个仓库或目录，队列会自动出现在左侧。',
        action: FilledButton.tonal(onPressed: controller.start, child: const Text('重试')),
      );
    }
    return RefreshIndicator(
      onRefresh: controller.refresh,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
        children: [
          Row(
            children: [
              Text('队列总览', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: cs.onSurface)),
              const SizedBox(width: 8),
              Text('${topics.length} 条', style: TextStyle(fontSize: 11, color: cs.onSurfaceVariant)),
              const Spacer(),
              Text(
                '待领 ${topics.fold<int>(0, (s, t) => s + t.pending)} · 进行中 ${topics.fold<int>(0, (s, t) => s + t.claimed)}',
                style: TextStyle(fontSize: 11, color: cs.onSurfaceVariant),
              ),
            ],
          ),
          const SizedBox(height: 12),
          for (final t in topics)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: _TopicCard(topic: t, onTap: () => controller.select(t.key)),
            ),
        ],
      ),
    );
  }
}

class _TopicCard extends StatelessWidget {
  const _TopicCard({required this.topic, required this.onTap});

  final LocaltaskListTopic topic;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final repo = topic.repo;
    final dim = TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant);
    return NxKvPress(
      onTap: onTap,
      semanticLabel: '打开队列 ${topic.name}',
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
        decoration: BoxDecoration(
          color: cs.surfaceContainerHighest.withValues(alpha: 0.28),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: cs.outlineVariant.withValues(alpha: 0.45)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    topic.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600),
                  ),
                ),
                const SizedBox(width: 8),
                Text('${topic.pending} 待领', style: dim.copyWith(color: topic.pending > 0 ? cs.primary : null)),
                Text(' · ', style: dim),
                Text('${topic.claimed} 进行中', style: dim),
                Text(' · ', style: dim),
                Text('${topic.total} 条', style: dim),
                const SizedBox(width: 4),
                Icon(Icons.chevron_right_rounded, size: 16, color: cs.onSurfaceVariant),
              ],
            ),
            if (topic.summary.trim().isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  topic.summary,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 11.5, height: 1.5, color: cs.onSurfaceVariant),
                ),
              ),
            const SizedBox(height: 6),
            Row(
              children: [
                Icon(Icons.folder_outlined, size: 12, color: cs.onSurfaceVariant),
                const SizedBox(width: 4),
                Expanded(
                  child: Text(
                    [if (repo != null) repo.key, if (topic.cwd.isNotEmpty) topic.cwd].join(' · '),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 10, color: cs.onSurfaceVariant.withValues(alpha: 0.9)),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

// ───────────────────────────── 侧栏 ─────────────────────────────

class _Sidebar extends StatefulWidget {
  const _Sidebar({required this.controller, required this.onPicked});

  final NxKvLabController controller;
  final VoidCallback onPicked;

  @override
  State<_Sidebar> createState() => _SidebarState();
}

class _SidebarState extends State<_Sidebar> {
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _pick(NxKvSideRow row) async {
    final c = widget.controller;
    if (row.isGroup) {
      await c.selectRow(row);
      widget.onPicked();
      return;
    }
    if (row.queues.length > 1) {
      final chosen = await showModalBottomSheet<LocaltaskListTopic>(
        context: context,
        showDragHandle: true,
        builder: (ctx) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text('${row.label} · 选一条队列',
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                ),
              ),
              for (final t in row.queues)
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.list_alt_rounded, size: 18),
                  title: Text(t.name, style: const TextStyle(fontSize: 13)),
                  subtitle: t.cwd.isEmpty ? null : Text(t.cwd, style: const TextStyle(fontSize: 10.5)),
                  trailing: NxKvCount(value: t.pending, color: Theme.of(ctx).colorScheme.primary),
                  onTap: () => Navigator.of(ctx).pop(t),
                ),
            ],
          ),
        ),
      );
      if (chosen == null) return;
      await c.select(chosen.key);
    } else {
      await c.selectRow(row);
    }
    widget.onPicked();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    final cs = Theme.of(context).colorScheme;
    final rows = c.side.rows;
    final groups = rows.where((r) => r.isGroup).toList();
    final repos = rows.where((r) => !r.isGroup).toList();
    final searching = c.query.trim().isNotEmpty;
    return Container(
      color: cs.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('队列', style: TextStyle(fontSize: 11, letterSpacing: 1.2, color: cs.onSurfaceVariant)),
                const SizedBox(height: 6),
                Text(
                  '待领 ${c.overview?.waiting ?? 0} 条队列在等',
                  style: TextStyle(fontSize: 11.5, color: cs.onSurfaceVariant),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _search,
                  onChanged: c.setQuery,
                  style: const TextStyle(fontSize: 12.5),
                  decoration: InputDecoration(
                    isDense: true,
                    hintText: '搜索项目组 / 项目 / 队列',
                    hintStyle: TextStyle(fontSize: 12, color: cs.onSurfaceVariant),
                    prefixIcon: const Icon(Icons.search_rounded, size: 17),
                    prefixIconConstraints: const BoxConstraints(minWidth: 34),
                    suffixIcon: searching
                        ? IconButton(
                            icon: const Icon(Icons.close_rounded, size: 15),
                            tooltip: '清除',
                            onPressed: () {
                              _search.clear();
                              c.setQuery('');
                            },
                          )
                        : null,
                    suffixIconConstraints: const BoxConstraints(minWidth: 30, minHeight: 30),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(9)),
                    contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 9),
                  ),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: rows.isEmpty
                ? NxKvEmpty(
                    icon: Icons.inbox_outlined,
                    title: searching ? '没有匹配项' : '队列为空',
                    hint: searching ? '换个关键词，或清空搜索' : null,
                  )
                : ListView(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    children: [
                      if (groups.isNotEmpty) ...[
                        _SideSection(title: '项目组', count: groups.length, tokens: c.host.tokens),
                        for (final r in groups)
                          _SideRow(
                            row: r,
                            selected: c.selectedGroup?.id == r.id,
                            onTap: () => _pick(r),
                          ),
                      ],
                      if (repos.isNotEmpty) ...[
                        _SideSection(title: '项目', count: repos.length, tokens: c.host.tokens),
                        for (final r in repos)
                          _SideRow(
                            row: r,
                            selected: c.selectedGroup == null && r.contains(c.selected?.key ?? ''),
                            onTap: () => _pick(r),
                          ),
                      ],
                      if (searching)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 10, 16, 4),
                          child: Text(
                            '命中 ${c.side.matched} 行',
                            style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant),
                          ),
                        ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

class _SideSection extends StatelessWidget {
  const _SideSection({required this.title, required this.count, required this.tokens});

  final String title;
  final int count;
  final NxKvTokens tokens;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: EdgeInsets.fromLTRB(tokens.md, tokens.sm, tokens.md, 4),
      child: Row(
        children: [
          Text(
            title,
            style: TextStyle(
              fontSize: 10.5,
              letterSpacing: 0.8,
              fontWeight: FontWeight.w600,
              color: cs.onSurfaceVariant,
            ),
          ),
          const SizedBox(width: 6),
          Text('$count', style: TextStyle(fontSize: 10, color: cs.onSurfaceVariant.withValues(alpha: 0.7))),
        ],
      ),
    );
  }
}

/// 侧栏的一行（组或项目）—— 渲染完全由 [NxKvSideRow] 的口径决定。
class _SideRow extends StatelessWidget {
  const _SideRow({required this.row, required this.selected, required this.onTap});

  final NxKvSideRow row;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final badge = row.badgeText;
    return Material(
      color: selected ? cs.primary.withValues(alpha: 0.07) : Colors.transparent,
      child: NxKvPress(
        onTap: onTap,
        semanticLabel: row.label,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 9, 12, 9),
          child: Row(
            children: [
              Icon(
                row.isGroup
                    ? Icons.folder_copy_outlined
                    : (row.pending > 0 ? Icons.bolt_rounded : Icons.folder_outlined),
                size: 16,
                color: selected ? cs.primary : cs.onSurfaceVariant,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      row.label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                        color: selected ? cs.primary : cs.onSurface,
                      ),
                    ),
                    Text(
                      row.isGroup
                          ? (row.desc.isNotEmpty ? row.desc : row.hint)
                          : (row.queues.length > 1 ? '${row.queues.length} 条队列 · ${row.hint}' : row.hint),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 10, height: 1.5, color: cs.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
              if (badge != null) ...[
                const SizedBox(width: 6),
                Tooltip(
                  message: row.badgeHint,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                    decoration: BoxDecoration(
                      color: (row.badgeEmphasized ? cs.primary : cs.onSurfaceVariant).withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(
                      badge,
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w600,
                        color: row.badgeEmphasized ? cs.primary : cs.onSurfaceVariant,
                      ),
                    ),
                  ),
                ),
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
      controller,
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
    final tasks = controller.projectTasks;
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


// ───────────────────────────── 项目组 ─────────────────────────────

/// 组视图：**组自己的清单**，不是成员清单。
///
/// 「点组不跳项目」是面板的语义：组有组任务，成员表只用来在新建时挑落点。
class _GroupView extends StatelessWidget {
  const _GroupView({required this.controller});

  final NxKvLabController controller;

  Future<void> _composeNew(BuildContext context) async {
    final targets = controller.groupTargets;
    if (targets.isEmpty) {
      await _toast(context, '这个组还没有本机可用的成员项目：先在 nx-kv 里登记仓库');
      return;
    }
    final target = await _pickTarget(context, targets);
    if (target == null || !context.mounted) return;
    final text = await _compose(
      context,
      controller,
      title: '新建到 ${target.label}',
      initialText: '## 要做什么\n\n- \n\n## 验收\n\n- \n',
      submitLabel: '入队',
      hint: '任务会落进 ${target.label} 的队列，归属记在这个组里。',
    );
    if (text == null || text.trim().isEmpty) return;
    final message = await controller.addToGroup(text, target);
    if (!context.mounted) return;
    await _toast(context, message);
  }

  @override
  Widget build(BuildContext context) {
    final g = controller.selectedGroup!;
    final cs = Theme.of(context).colorScheme;
    final tasks = controller.groupTasks;
    final compact = MediaQuery.sizeOf(context).width < 620;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: cs.outlineVariant))),
          child: Row(
            children: [
              Icon(Icons.folder_copy_outlined, size: 18, color: cs.primary),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(g.label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 2),
                    Text(
                      g.desc.isNotEmpty ? g.desc : g.hint,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 10.5, height: 1.5, color: cs.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
              if (compact)
                IconButton.filledTonal(
                  tooltip: '在组里新建',
                  onPressed: controller.busy ? null : () => _composeNew(context),
                  icon: const Icon(Icons.add_rounded, size: 18),
                )
              else
                FilledButton.tonalIcon(
                  onPressed: controller.busy ? null : () => _composeNew(context),
                  icon: const Icon(Icons.add_rounded, size: 16),
                  label: const Text('在组里新建'),
                ),
            ],
          ),
        ),
        if (!g.statsKnown)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: Text(
              '组任务数暂时拿不到（服务端 boardtasks 失败）：清单可能不全',
              style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant),
            ),
          ),
        if (tasks.isEmpty)
          const Expanded(
            child: NxKvEmpty(
              icon: Icons.done_all_rounded,
              title: '这个组还没有任务',
              hint: '点右上角「在组里新建」，选一个成员项目当落点。',
            ),
          )
        else
          Expanded(
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(vertical: 4),
              itemCount: tasks.length,
              separatorBuilder: (_, __) => Divider(height: 1, color: cs.outlineVariant.withValues(alpha: 0.6)),
              itemBuilder: (context, i) {
                final t = tasks[i];
                return NxKvPress(
                  onTap: () => controller.openGroupTask(t),
                  semanticLabel: t.title,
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
                            decoration: BoxDecoration(color: statusColor(t.status, cs), shape: BoxShape.circle),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                t.title.isEmpty ? '（无标题）' : t.title,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 13.5,
                                  height: 1.45,
                                  fontWeight: t.status == 'pending' ? FontWeight.w600 : FontWeight.w400,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                [
                                  '#${t.id}',
                                  if (t.round > 1) '第 ${t.round} 轮',
                                  if (t.project.isNotEmpty) t.project,
                                  if (t.createdAt.isNotEmpty) humanTime(t.createdAt),
                                ].join(' · '),
                                style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        NxKvStatusTag(t.status, compact: true),
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
      ],
    );
  }
}

/// 组里新建时选落点项目：只看**本机真的有队列**的成员。
Future<NxKvSideRow?> _pickTarget(BuildContext context, List<NxKvSideRow> targets) {
  return showModalBottomSheet<NxKvSideRow>(
    context: context,
    showDragHandle: true,
    builder: (ctx) {
      final cs = Theme.of(ctx).colorScheme;
      return SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 6),
              child: Text(
                '任务落到哪个项目',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: cs.onSurface),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Text(
                '组的成员表只用于挑落点：任务物理上进那个项目的队列，归属记在这个组。',
                style: TextStyle(fontSize: 11, height: 1.5, color: cs.onSurfaceVariant),
              ),
            ),
            for (final r in targets)
              ListTile(
                dense: true,
                leading: const Icon(Icons.folder_outlined, size: 18),
                title: Text(r.label, style: const TextStyle(fontSize: 13)),
                subtitle: r.hint.isEmpty ? null : Text(r.hint, style: const TextStyle(fontSize: 10.5)),
                onTap: () => Navigator.of(ctx).pop(r),
              ),
          ],
        ),
      );
    },
  );
}

class _TaskRow extends StatelessWidget {
  const _TaskRow({required this.task, required this.onTap});

  final LocaltaskTasksTask task;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return NxKvPress(
      onTap: onTap,
      semanticLabel: task.title,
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
      controller,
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
      controller,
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
      controller,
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

  /// 段落级评价：长按正文里的一段 → 选「评价这段」。
  ///
  /// 锚定的是**这一整段原文**（`quote`），不是一次文本选区 —— 手机上的选区控制柄
  /// 又小又抖，用它当锚点等于把「评价哪儿」交给手速。服务端把 quote 记进反馈里，
  /// 下一轮的 agent 就知道这句话对应正文的哪一段。
  Future<void> _quote(BuildContext context, String quote) async {
    final action = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
              child: Text(
                quote.length > 160 ? '${quote.substring(0, 160)}…' : quote,
                maxLines: 4,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 12,
                  height: 1.6,
                  color: Theme.of(ctx).colorScheme.onSurfaceVariant,
                  fontStyle: FontStyle.italic,
                ),
              ),
            ),
            ListTile(
              dense: true,
              leading: const Icon(Icons.rate_review_outlined, size: 18),
              title: const Text('评价这一段', style: TextStyle(fontSize: 13)),
              subtitle: const Text('作为反馈记在任务上，带这段原文作锚点', style: TextStyle(fontSize: 10.5)),
              onTap: () => Navigator.of(ctx).pop('comment'),
            ),
            ListTile(
              dense: true,
              leading: const Icon(Icons.copy_rounded, size: 18),
              title: const Text('复制原文', style: TextStyle(fontSize: 13)),
              onTap: () => Navigator.of(ctx).pop('copy'),
            ),
            const SizedBox(height: 6),
          ],
        ),
      ),
    );
    if (!context.mounted || action == null) return;
    if (action == 'copy') {
      await Clipboard.setData(ClipboardData(text: quote));
      if (!context.mounted) return;
      await _toast(context, '已复制');
      return;
    }
    final text = await _compose(
      context,
      controller,
      title: '评价这一段',
      initialText: '',
      submitLabel: '提交评价',
      quote: quote,
      hint: '说清这段哪里不对、期望是什么。提交后作为本轮反馈记在任务上。',
    );
    if (text == null || text.trim().isEmpty) return;
    final message = await controller.feedback(task.id, text, kind: 'comment', quote: quote);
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
                  child: NxKvMarkdown(
                    text: task.text,
                    host: host,
                    imageBytes: controller.attachmentBytes,
                    onQuote: (q) => _quote(context, q),
                  ),
                ),
                if (task.roundSummary.isNotEmpty)
                  NxKvSection(
                    tokens: host.tokens,
                    title: '本轮总结',
                    child: NxKvMarkdown(
                      text: task.roundSummary,
                      host: host,
                      imageBytes: controller.attachmentBytes,
                    ),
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
                            imageBytes: controller.attachmentBytes,
                            onOpen: () => host.openAttachment(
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

/// 附件一行 + （图片的话）缩略图。
///
/// 图片**就地画出来**：一行「截图.png · PNG · 65.8 KB」在手机上等于没有信息，
/// 用户要看的就是那张图。非图片仍是「点了交给宿主」（下载 / 系统打开）。
class _AttachmentRow extends StatelessWidget {
  const _AttachmentRow({
    required this.attachment,
    required this.imageBytes,
    required this.onOpen,
  });

  final LocaltaskShowAttachment attachment;
  final NxKvImageBytes imageBytes;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final showImage = attachment.isImage && attachment.id.isNotEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        NxKvPress(
          onTap: onOpen,
          semanticLabel: '附件 ${attachment.name}',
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
        ),
        if (showImage)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: NxKvInlineImage(
              id: attachment.id,
              name: attachment.name,
              load: imageBytes,
              height: 160,
              onFallback: onOpen,
            ),
          ),
      ],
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
  NxKvLabController controller, {
  required String title,
  required String initialText,
  required String submitLabel,
  String? hint,
  String? quote,
}) async {
  final host = controller.host;
  final custom = await host.editMarkdown(NxKvMarkdownRequest(
    title: title,
    initialText: initialText,
    submitLabel: submitLabel,
    hint: hint,
    quote: quote,
  ));
  if (custom.handled) return custom.text;
  if (!context.mounted) return null;
  return showDialog<String>(
    context: context,
    builder: (ctx) => _ComposeDialog(
      title: title,
      initialText: initialText,
      submitLabel: submitLabel,
      hint: hint,
      quote: quote,
      onPickImage: () async {
        final picked = await host.pickImage(context);
        if (picked == null) return null;
        return controller.uploadMarkdown(picked);
      },
    ),
  );
}

/// 包内置的 markdown 编辑器。
///
/// 「插图」这条路是包自己走完的：宿主只给字节，上传 + 拼 embed 语法在包内完成
/// （服务端 `file.upload` 返回现成片段），所以宿主接一次 `pickImage()` 就够。
class _ComposeDialog extends StatefulWidget {
  const _ComposeDialog({
    required this.title,
    required this.initialText,
    required this.submitLabel,
    this.hint,
    this.quote,
    this.onPickImage,
  });

  final String title;
  final String initialText;
  final String submitLabel;
  final String? hint;

  /// 段落级评价的锚点：有值时把它压在输入框上方，用户看得见自己在评哪一段。
  final String? quote;

  /// 选图并上传，返回要插进正文的片段；null = 没选（或宿主不支持）。
  final Future<String?> Function()? onPickImage;

  @override
  State<_ComposeDialog> createState() => _ComposeDialogState();
}

class _ComposeDialogState extends State<_ComposeDialog> {
  late final TextEditingController _text =
      TextEditingController(text: widget.initialText)
        ..selection = TextSelection.collapsed(offset: widget.initialText.length);
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _pickImage() async {
    if (_busy || widget.onPickImage == null) return;
    setState(() => _busy = true);
    try {
      final md = await widget.onPickImage!();
      if (!mounted) return;
      if (md == null) return;
      // 插在光标处，并把光标移到片段后面 —— 连贴两张图不会互相插队。
      final sel = _text.selection;
      final at = sel.isValid ? sel.start : _text.text.length;
      final end = sel.isValid ? sel.end : _text.text.length;
      final text = _text.text.replaceRange(at, end, md);
      _text.value = TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: at + md.length),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(SnackBar(
          content: Text(NxKvLabController.humanize(e), style: const TextStyle(fontSize: 12.5)),
          behavior: SnackBarBehavior.floating,
        ));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return AlertDialog(
      title: Text(widget.title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
      content: SizedBox(
        // 窄屏别用固定 560：AlertDialog 的左右留白会把它顶出屏幕。
        width: (MediaQuery.sizeOf(context).width - 80).clamp(240.0, 560.0),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (widget.hint != null) ...[
              Text(widget.hint!, style: TextStyle(fontSize: 11.5, height: 1.5, color: cs.onSurfaceVariant)),
              const SizedBox(height: 8),
            ],
            if (widget.quote != null) ...[
              Container(
                padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
                constraints: const BoxConstraints(maxHeight: 96),
                decoration: BoxDecoration(
                  color: cs.onSurfaceVariant.withValues(alpha: 0.05),
                  borderRadius: BorderRadius.circular(8),
                  border: Border(left: BorderSide(color: cs.primary.withValues(alpha: 0.5), width: 3)),
                ),
                child: Text(
                  widget.quote!,
                  maxLines: 4,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 11.5,
                    height: 1.55,
                    fontStyle: FontStyle.italic,
                    color: cs.onSurfaceVariant,
                  ),
                ),
              ),
              const SizedBox(height: 8),
            ],
            TextField(
              controller: _text,
              minLines: 8,
              maxLines: 14,
              autofocus: true,
              style: const TextStyle(fontSize: 13, height: 1.6),
              decoration: const InputDecoration(
                border: OutlineInputBorder(),
                isDense: true,
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                TextButton.icon(
                  onPressed: _busy ? null : _pickImage,
                  icon: _busy
                      ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.image_outlined, size: 17),
                  label: const Text('插图', style: TextStyle(fontSize: 12.5)),
                ),
                const Spacer(),
                Text(
                  '插图会传到本机附件仓',
                  style: TextStyle(fontSize: 10.5, color: cs.onSurfaceVariant),
                ),
              ],
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('取消')),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(_text.text),
          child: Text(widget.submitLabel),
        ),
      ],
    );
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
