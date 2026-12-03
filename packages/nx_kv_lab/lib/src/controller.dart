import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:nx_kv_client/nx_kv_client.dart';

import 'host.dart';
import 'model/tree.dart';
import 'serve.dart';

/// 面板的一次会话：连哪台服务、选中哪个项目组 / 哪条队列、正在看哪条任务。
///
/// 全部状态都在这里，UI 只是 [AnimatedBuilder] 的投影 —— 这样同一个会话
/// 可以被窄屏（抽屉）和宽屏（侧栏）两套版式共用，不需要两套状态。
class NxKvLabController extends ChangeNotifier {
  NxKvLabController({required this.host}) : serve = NxKvServe(host);

  final NxKvHost host;
  final NxKvServe serve;

  BootstrapOutput? bootstrapInfo;
  ContractOutput? remoteContract;
  LocaltaskListOutput? overview;

  /// 项目组清单（契约 `board.list`）。
  List<BoardListBoard> boards = const [];

  /// 各组的**组任务**（`localtask.boardtasks`，一次拿全）。
  ///
  /// 拿不到不算错：`boardTasksKnown` 转 false，界面说「数暂时没有」，不报 0。
  List<LocaltaskBoardTasksBoard> boardTasks = const [];
  bool boardTasksKnown = false;

  /// 侧栏的行（组行在前、项目行在后）。
  NxKvSideList side = NxKvSideList.empty;

  /// 侧栏搜索词（空 = 不筛）。
  String query = '';

  /// 项目视图：当前队列。
  LocaltaskListTopic? selected;
  LocaltaskTasksOutput? queue;

  /// 组视图：当前组。与 [selected] 互斥。
  NxKvSideRow? selectedGroup;

  LocaltaskShowOutput? task;

  /// 打开 [task] 时用的队列键。
  ///
  /// 任务正文的写操作（完成 / 反馈 / 编辑）都要按**队列**定位，而组任务是从组视图
  /// 进来的、`selected` 为空 —— 所以打开时把键记下来，别在动作里靠 `selected` 猜。
  String? openKey;
  String? drift;
  String? error;

  bool loading = true;
  bool busy = false;
  bool _disposed = false;

  /// 面板当前停在哪一层：0 = 队列/组，1 = 任务正文。
  int get depth => task == null ? 0 : 1;

  /// 组视图里的任务（已按显示序排好）。
  List<LocaltaskBoardTasksBoardTask> get groupTasks {
    final g = selectedGroup;
    if (g == null) return const [];
    for (final b in boardTasks) {
      if (b.id == g.groupId || b.key == g.groupKey || b.name == g.label) {
        return sortTasksForDisplay<LocaltaskBoardTasksBoardTask>(
          b.tasks,
          (t) => (
            bucket: nxKvTaskBucket(t.status),
            stamp: nxKvTaskStamp(createdAt: t.createdAt, consumedAt: t.consumedAt, completedAt: t.completedAt),
            id: t.id,
          ),
        );
      }
    }
    return const [];
  }

  /// 组视图里「能新建到哪」（只看本机真的有队列的成员项目）。
  List<NxKvSideRow> get groupTargets {
    final g = selectedGroup;
    return g == null ? const [] : side.membersOf(g);
  }

  /// 项目视图里的任务（显示序：待领 → 已领 → 终态，桶内最新在前）。
  List<LocaltaskTasksTask> get projectTasks => sortTasksForDisplay<LocaltaskTasksTask>(
        queue?.tasks ?? const [],
        (t) => (
          bucket: nxKvTaskBucket(t.status),
          stamp: nxKvTaskStamp(createdAt: t.createdAt, consumedAt: t.consumedAt, completedAt: t.completedAt),
          id: t.id,
        ),
      );

  Future<void> start() async {
    loading = true;
    error = null;
    _notify();
    try {
      bootstrapInfo = await serve.bootstrap();
      remoteContract = await serve.contract();
      drift = await serve.drift(remoteContract!);
      await _loadStructure();
      final firstRepo = side.repos.isEmpty ? null : side.repos.first;
      await selectRow(firstRepo);
    } catch (e) {
      error = humanize(e);
    } finally {
      loading = false;
      _notify();
    }
  }

  Future<void> refresh() async {
    if (busy) return;
    busy = true;
    _notify();
    try {
      await _reload();
    } finally {
      busy = false;
      _notify();
    }
  }

  /// 真正的重读。动作内部调用它时 busy 已经是 true，所以不能走 [refresh]
  /// 的防重入判断——否则「标完成 → 刷新」会被自己挡掉。
  Future<void> _reload() async {
    try {
      await _loadStructure();
      // 选中态按**业务 key** 复原：对象每次刷新都是新的，按引用比会静默丢选中。
      if (selectedGroup != null) {
        selectedGroup = side.groupByKey(selectedGroup!.groupKey);
        if (selectedGroup == null) await selectRow(side.rows.isEmpty ? null : side.rows.first);
      } else if (selected != null) {
        final still = overview!.topics.where((t) => t.key == selected!.key).toList();
        if (still.isEmpty) {
          await selectRow(side.repos.isEmpty ? null : side.repos.first);
        } else {
          selected = still.first;
          queue = await serve.tasks(selected!.key);
        }
      }
      error = null;
    } catch (e) {
      error = humanize(e);
    }
  }

  /// 读「结构」：队列清单 + 组清单 + 组任务，然后重算侧栏行。
  ///
  /// 组信息**拿不到不算失败**：没有组只是少了导航装饰，队列照常能看。
  Future<void> _loadStructure() async {
    overview = await serve.topics();
    try {
      boards = (await serve.boards()).boards;
    } catch (_) {
      boards = const [];
    }
    try {
      boardTasks = (await serve.boardTasks()).boards;
      boardTasksKnown = true;
    } catch (_) {
      boardTasks = const [];
      boardTasksKnown = false;
    }
    _rebuildSide();
  }

  void _rebuildSide() {
    side = buildSideList(
      topics: overview?.topics ?? const [],
      boards: boards,
      boardTasks: boardTasks,
      boardTasksKnown: boardTasksKnown,
      query: query,
    );
  }

  /// 侧栏搜索：只筛行，不动选中态。
  void setQuery(String text) {
    if (text == query) return;
    query = text;
    _rebuildSide();
    _notify();
  }

  /// 点侧栏某一行。
  Future<void> selectRow(NxKvSideRow? row) async {
    task = null;
    if (row == null) {
      selected = null;
      selectedGroup = null;
      queue = null;
      _notify();
      return;
    }
    if (row.isGroup) {
      selectedGroup = row;
      selected = null;
      queue = null;
      _notify();
      return;
    }
    selectedGroup = null;
    final key = row.topicKey;
    final found = overview?.topics.where((t) => t.key == key).toList() ?? const [];
    await _select(found.isEmpty ? null : found.first);
    _notify();
  }

  /// 按队列 key 选中（测试与宿主都可能直接按 key 走）。
  Future<void> select(String key) async {
    final found = overview?.topics.where((t) => t.key == key).toList() ?? const [];
    selectedGroup = null;
    await _select(found.isEmpty ? null : found.first);
    _notify();
  }

  Future<void> _select(LocaltaskListTopic? topic) async {
    selected = topic;
    queue = null;
    task = null;
    if (topic == null) return;
    try {
      queue = await serve.tasks(topic.key);
    } catch (e) {
      error = humanize(e);
    }
  }

  Future<void> openTask(int id) async {
    final topic = selected;
    if (topic == null) return;
    await _guard(() async {
      task = await serve.show(id, topic.key);
      openKey = topic.key;
      return '';
    });
  }

  /// 从组视图点进一条组任务：组任务物理上落在某个成员队列，详情要按那条队列定位。
  Future<void> openGroupTask(LocaltaskBoardTasksBoardTask row) async {
    final topicKey = row.topicKey;
    if (topicKey.isEmpty) return;
    await _guard(() async {
      task = await serve.show(row.id, topicKey);
      openKey = topicKey;
      return '';
    });
  }

  void backToQueue() {
    task = null;
    _notify();
  }

  /// 什么都不选：主区换成「队列总览」。
  ///
  /// 与 [selectRow] 传 null 是同一个落点，只是名字从「取消选中」变成用户视角的
  /// 「看总览」—— 总览页需要一个能主动到达的入口，而不是只在空数据时才出现。
  void clearSelection() {
    task = null;
    selected = null;
    selectedGroup = null;
    queue = null;
    _notify();
  }

  /// 总览用的队列清单：持有全部主题，按待领降序（有活排前面）。
  List<LocaltaskListTopic> get allTopics {
    final list = [...?overview?.topics];
    list.sort((a, b) {
      final byPending = b.pending.compareTo(a.pending);
      if (byPending != 0) return byPending;
      return a.name.compareTo(b.name);
    });
    return list;
  }

  Future<String> claimNext() async {
    final topic = selected;
    if (topic == null) return '先选一条队列';
    if (topic.cwd.isEmpty) return '组队列没有工作目录：请到成员项目的队列里领取';
    return _guard(() async {
      final r = await serve.claimNext(topic.cwd);
      if (r.status == LocaltaskGetStatus.ok && r.taskId != null) {
        await _reload();
        return '领到 #${r.taskId}';
      }
      if (r.status == LocaltaskGetStatus.timeout) return '这条队列现在没有待领取的任务';
      return r.summary ?? '领取被挡住（${r.status.name}）';
    });
  }

  Future<String> done(int id, String summary) async {
    final key = openKey ?? selected?.key ?? '';
    if (key.isEmpty) return '先选一条队列';
    return _guard(() async {
      final r = await serve.done(id, key, summary);
      if (r.status == 'blocked') {
        return r.hint ?? '现在还不能标完成（${r.reason ?? 'blocked'}）';
      }
      await _reload();
      task = await serve.show(id, key);
      return '已标记完成';
    });
  }

  Future<String> feedback(int id, String markdown, {String? quote, String kind = 'feedback'}) async {
    final key = openKey ?? selected?.key ?? '';
    if (key.isEmpty) return '先选一条队列';
    return _guard(() async {
      final r = await serve.feedback(id, key, markdown: markdown, kind: kind, quote: quote);
      await _reload();
      // 反馈派生的是**新任务**：留在旧任务上只会看到一份已被历史压住的正文。
      task = null;
      if (r.id != id) task = await serve.show(r.id, key);
      return kind == 'comment' ? '已提交评价（#${r.id}）' : '已提交反馈，任务重开为 #${r.id}';
    });
  }

  Future<String> edit(int id, String text) async {
    final key = openKey ?? selected?.key ?? '';
    if (key.isEmpty) return '先选一条队列';
    return _guard(() async {
      await serve.edit(id, key, text);
      await _reload();
      task = await serve.show(id, key);
      return '已保存';
    });
  }

  /// 项目视图新建：落进当前队列的目录。
  Future<String> add(String text) async {
    final topic = selected;
    if (topic == null) return '先选一条队列';
    if (topic.cwd.isEmpty) return '组队列没有工作目录：新建请到成员项目的队列里';
    return _guard(() async {
      final r = await serve.add(text, topic.cwd);
      await _reload();
      return r.delivered == true ? '已投递给等待中的 agent（#${r.id}）' : '已入队（#${r.id}）';
    });
  }

  /// 组视图新建：选一个成员项目当**落点**，归属写进库里的组关联。
  ///
  /// 不给 cwd —— 由 `project` 推导落点，免得队列目录与仓库路径不一致时报错。
  Future<String> addToGroup(String text, NxKvSideRow target) async {
    final g = selectedGroup;
    if (g == null) return '先选一个项目组';
    if (target.repoKey.isEmpty) return '这个成员项目没有登记仓库键，选不了落点';
    return _guard(() async {
      final r = await serve.api.localtaskAdd(text: text, board: g.groupId, project: target.repoKey);
      await _reload();
      return r.delivered == true ? '已投递给等待中的 agent（#${r.id}）' : '已入组并排队（#${r.id}）';
    });
  }

  /// 把宿主选中的图（或文件）传上去，返回可直接插进正文的片段。
  ///
  /// 宿主只给字节；命名、落盘、embed 语法全在服务端（`file.upload`）。
  Future<String?> uploadMarkdown(NxKvPickedImage picked) async {
    final r = await serve.upload(
      base64Encode(picked.bytes),
      picked.name,
      contentType: picked.contentType,
    );
    return r.isImage ? r.markdown.image : r.markdown.file;
  }

  /// 附件字节的**会话内缓存**：同一张图在正文、缩略图、全屏之间共用一份。
  ///
  /// 缓存的是一整个 Future 而不只是结果 —— 正文里同一张图出现在两处时只发一次请求。
  /// 失败也照样留在表里，重试要显式 [refresh]。
  final Map<String, Future<Uint8List?>> _attachmentBytes = {};

  /// 取附件本体。null = 宿主不支持 / 取不到。
  ///
  /// [refresh] 为 true 时丢掉旧结果重取（错误态的「重试」走这条）。
  Future<Uint8List?> attachmentBytes(String id, {bool refresh = false}) {
    final key = id.trim();
    if (key.isEmpty) return Future.value(null);
    if (refresh) _attachmentBytes.remove(key);
    return _attachmentBytes.putIfAbsent(key, () => host.readAttachment(key));
  }

  /// 统一处理「忙 / 出错 / 提示」：动作返回一句给人看的结果，异常转成同一句话。
  Future<String> _guard(Future<String> Function() action) async {
    if (busy) return '上一个动作还没结束';
    busy = true;
    _notify();
    try {
      final message = await action();
      error = null;
      return message;
    } catch (e) {
      error = humanize(e);
      return humanize(e);
    } finally {
      busy = false;
      _notify();
    }
  }

  static String humanize(Object e) {
    if (e is NxKvApiException) return e.message;
    final text = e.toString();
    return text.startsWith('Exception: ') ? text.substring(11) : text;
  }

  void _notify() {
    if (_disposed) return;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
