import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:nx_kv_client/nx_kv_client.dart';

import 'host.dart';
import 'serve.dart';

/// 面板的一次会话：连哪台服务、选中哪条队列、正在看哪条任务。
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
  LocaltaskTasksOutput? queue;
  LocaltaskShowOutput? task;

  LocaltaskListTopic? selected;
  String? drift;
  String? error;

  bool loading = true;
  bool busy = false;
  bool _disposed = false;

  /// 面板当前停在哪一层：0 = 队列，1 = 任务正文。
  int get depth => task == null ? 0 : 1;

  Future<void> start() async {
    loading = true;
    error = null;
    _notify();
    try {
      bootstrapInfo = await serve.bootstrap();
      remoteContract = await serve.contract();
      drift = await serve.drift(remoteContract!);
      overview = await serve.topics();
      final first = overview!.topics.isEmpty ? null : overview!.topics.first;
      await _select(first);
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
      overview = await serve.topics();
      if (selected != null) {
        final still = overview!.topics.where((t) => t.key == selected!.key).toList();
        if (still.isEmpty) {
          await _select(overview!.topics.isEmpty ? null : overview!.topics.first);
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

  Future<void> select(String key) async {
    final found = overview?.topics.where((t) => t.key == key).toList() ?? const [];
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
      return '';
    });
  }

  void backToQueue() {
    task = null;
    _notify();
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
    final topic = selected;
    if (topic == null) return '先选一条队列';
    return _guard(() async {
      final r = await serve.done(id, topic.key, summary);
      if (r.status == 'blocked') {
        return r.hint ?? '现在还不能标完成（${r.reason ?? 'blocked'}）';
      }
      await _reload();
      task = await serve.show(id, topic.key);
      return '已标记完成';
    });
  }

  Future<String> feedback(int id, String markdown, {String? quote, String kind = 'reopen'}) async {
    final topic = selected;
    if (topic == null) return '先选一条队列';
    return _guard(() async {
      final r = await serve.feedback(id, topic.key, markdown: markdown, kind: kind, quote: quote);
      await _reload();
      // 反馈派生的是**新任务**：留在旧任务上只会看到一份已被历史压住的正文。
      task = null;
      if (r.id != id) task = await serve.show(r.id, topic.key);
      return kind == 'comment' ? '已提交评价（#${r.id}）' : '已提交反馈，任务重开为 #${r.id}';
    });
  }

  Future<String> edit(int id, String text) async {
    final topic = selected;
    if (topic == null) return '先选一条队列';
    return _guard(() async {
      await serve.edit(id, topic.key, text);
      await _reload();
      task = await serve.show(id, topic.key);
      return '已保存';
    });
  }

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
