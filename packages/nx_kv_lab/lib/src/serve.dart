import 'package:nx_kv_client/nx_kv_client.dart';

import 'host.dart';

/// **serve 出口**：把生成客户端包成「面板需要的那几件事」。
///
/// 这里刻意不缓存任何状态：会话（选中哪条队列、正在看哪条任务）属于 UI，
/// 属于 [NxKvLabController]。serve 只保证「一次调用 = 一次请求」，
/// 这样同一个 host 可以被多个面板实例同时用（多窗口、预览卡片）。
class NxKvServe {
  NxKvServe(this.host) : api = NxKvClientApi(host.transport);

  final NxKvHost host;

  /// 生成客户端。视图层不直接碰它，但保留出口给需要新 action 的宿主扩展。
  final NxKvClientApi api;

  /// 生成物里钉死的契约指纹（编译期常量）。
  String get clientContractHash => contractHash;

  /// 生成物对应的 nx-kv 版本。
  String get clientContractVersion => contractVersion;

  Future<BootstrapOutput> bootstrap() => api.systemBootstrap();

  Future<ContractOutput> contract() => api.systemContract();

  Future<LocaltaskListOutput> topics() => api.localtaskList();

  /// 项目组清单（契约 `board.list`）：侧栏的组行、组页抬头、新建时的落点候选。
  Future<BoardListOutput> boards() => api.boardList();

  /// 全部组的「本组任务」：侧栏徽标 + 组页列表一次拿全（`localtask.boardtasks`）。
  Future<LocaltaskBoardTasksOutput> boardTasks({String? board}) =>
      api.localtaskBoardtasks(board: board);

  /// 上传一份内容（base64）→ 服务端生成的嵌入片段。
  ///
  /// 面板的贴图走这条：宿主只负责「选一张图给我字节」，落盘、命名、拼语法都在服务端。
  Future<FileUploadOutput> upload(String base64, String name, {String? contentType}) =>
      api.fileUpload(content: base64, name: name, contentType: contentType);

  Future<LocaltaskTasksOutput> tasks(String key) => api.localtaskTasks(key: key);

  Future<LocaltaskShowOutput> show(int id, String key) =>
      api.localtaskShow(id: id, key: key);

  /// 领取**该队列的队首**：服务端 `get` 的口径就是「给我下一条」，
  /// 没有「领指定 id」这种动作（先领后看是它的设计）。
  Future<LocaltaskGetOutput> claimNext(String cwd) =>
      api.localtaskGet(cwd: cwd, noOpen: true);

  Future<LocaltaskDoneOutput> done(int id, String key, String summary) =>
      api.localtaskDone(id: id, key: key, summary: summary);

  Future<LocaltaskFeedbackOutput> feedback(
    int id,
    String key, {
    required String markdown,
    String kind = 'feedback',
    String? quote,
  }) =>
      api.localtaskFeedback(id: id, key: key, kind: kind, quote: quote, feedback: markdown);

  Future<LocaltaskUpdateOutput> edit(int id, String key, String text) =>
      api.localtaskUpdate(id: id, key: key, text: text);

  Future<LocaltaskAddOutput> add(String text, String cwd) =>
      api.localtaskAdd(text: text, cwd: cwd);

  /// 契约对账：null = 端侧与服务端一致；否则一句人话。
  ///
  /// 这是「包自己在管版本」的关键：宿主不需要知道契约是什么，
  /// 面板会把「端侧跑在旧契约上」直接摆在界面上。
  Future<String?> drift(ContractOutput remote) async {
    if (remote.hash == contractHash) return null;
    return '端侧契约 $contractHash 与服务端 ${remote.hash} 不一致'
        '（nx-kv ${remote.version}）：升级 nx_kv_lab 后重开面板';
  }
}
