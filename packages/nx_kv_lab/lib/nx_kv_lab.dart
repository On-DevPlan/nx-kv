/// nx-kv 的面板包：**serve 与 ui 的出口**。
///
/// 宿主只要实现 [NxKvHost]（transport + 称呼，其余可选），然后把
/// [NxKvLabPage] 挂到自己的路由上。契约变化、面板改版、新增动作的入口
/// 都随包升级，宿主代码不需要跟。
library;

// 宿主需要模型类型（比如在自己的 adapter 里做转换），所以一并导出。
// 隐藏客户端的 transport typedef：包对外的同名入口是 host.dart 里那一个。
export 'package:nx_kv_client/nx_kv_client.dart' hide NxKvTransport;

export 'src/controller.dart';
export 'src/host.dart';
export 'src/model/tree.dart';
export 'src/serve.dart';
export 'src/ui/attachment_image.dart';
export 'src/ui/lab_page.dart';
export 'src/ui/markdown.dart';
export 'src/ui/motion.dart';
export 'src/ui/widgets.dart';
