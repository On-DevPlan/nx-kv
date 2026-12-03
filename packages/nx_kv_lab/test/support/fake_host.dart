import 'dart:convert';
import 'dart:typed_data';

import 'package:nx_kv_lab/nx_kv_lab.dart';

// 一个最小的「真面板」后端：只实现包会打到的那几条 action，形状与真实信封一致。
//
// 单独成文件是因为它要被多处复用：整页渲染（lab_page_test）与交互用例。
// 改包里的请求路径时，这里会以「假 transport 没覆盖：GET /api/xxx」直接报出来。

Map<String, Object?> ok(Object? data) => {'ok': true, 'data': data};

/// 1×1 透明 PNG：够 Image.memory 真的解出一张图，又不用带素材文件。
final Uint8List tinyPng = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
);

/// 假后端认识的附件 id；其余 id 一律「取不到」，用来验错误态。
const demoImageId = 'file_demo';

base class FakeHost extends NxKvHost {
  @override
  String get label => '测试机';

  /// 面板向宿主索取过的附件 id（断言「取字节确实走了宿主」）。
  final List<String> askedAttachments = [];

  /// 最近一次 feedback / comment 的请求体（断言 kind + quote 有没有带出去）。
  Map<String, Object?>? lastFeedback;

  @override
  NxKvTransport get transport => _send;

  @override
  Future<Uint8List?> readAttachment(String id) async {
    askedAttachments.add(id);
    return id == demoImageId ? tinyPng : null;
  }

  Future<Object?> _send(String method, String path, Map<String, String> query, Object? body) async {
    switch (path) {
      case '/api/bootstrap':
        return ok({
          'app': {'name': 'nx-kv', 'version': '0.77.0'},
          'version': '0.77.0',
          'defaultPort': 7877,
          'projectRoot': '/tmp/nx-kv',
          'commands': const [],
        });
      case '/api/contract':
        return ok({
          'app': 'nx-kv',
          'version': '0.77.0',
          'hash': contractHash,
          'actions': const [],
        });
      case '/api/localtasks':
        return ok({
          'topics': [
            {
              'key': 'github.com/acme/app',
              'name': '工程 A',
              'cwd': '/work/a',
              'summary': '排队中',
              'waiting': false,
              'pending': 1,
              'claimed': 0,
              'done': 3,
              'total': 4,
              'repo': {'name': '工程 A', 'key': 'github.com/acme/app'},
            },
          ],
          'waiting': 1,
          'settings': {
            'timeoutSec': 600,
            'recommendedSec': 300,
            'maxSec': 1800,
            'ackPromptList': const [],
          },
        });
      case '/api/boards':
        return ok({
          'boards': [
            {
              'id': 'b_1',
              'key': 'group/mobile',
              'name': '移动端',
              'desc': '手机上的活',
              'repos': [
                {'key': 'github.com/acme/app', 'name': '工程 A'},
              ],
            },
          ],
        });
      case '/api/localtasks/boardtasks':
        return ok({
          'boards': [
            {
              'id': 'b_1',
              'key': 'group/mobile',
              'name': '移动端',
              'pending': 1,
              'total': 1,
              'tasks': [
                {
                  'id': 7,
                  'status': 'pending',
                  'title': '组里的活',
                  'round': 1,
                  'ready': true,
                  'project': '工程 A',
                  'topicKey': 'github.com/acme/app',
                  'createdAt': '2026-11-30T09:00:00Z',
                  'consumedAt': '',
                  'completedAt': '',
                  'claimedByName': '',
                  'roundSummary': '',
                },
              ],
            },
          ],
        });
      case '/api/localtasks/tasks':
        return ok({
          'key': query['key'] ?? '',
          'name': '工程 A',
          'cwd': '/work/a',
          'total': 1,
          'tasks': [
            {
              'id': 42,
              'status': 'pending',
              'title': '修一下登录',
              'round': 1,
              'board': '',
              'ready': true,
              'reopenCount': 0,
              'createdAt': '2026-11-30T10:00:00Z',
              'consumedAt': '',
              'completedAt': '',
              'claimedByName': '',
              'roundSummary': '',
            },
          ],
        });
      case '/api/localtasks/item':
        return ok({
          'id': 42,
          'text': '## 修一下登录\n\n复现步骤：\n\n- 打开登录页\n- 点提交\n\n![登录截图]($demoImageId)',
          'status': 'pending',
          'round': 1,
          'roundSummary': '',
          'reopenCount': 0,
          'childCount': 0,
          'childRoundCount': 0,
          'createdAt': '2026-11-30T10:00:00Z',
          'consumedAt': '',
          'completedAt': '',
          'doneAt': '',
          'feedback': '',
          'claimedBy': '',
          'claimedByName': '',
          'claimedFrom': 'local',
          'ready': true,
          'blocksFollowing': false,
          'blockBy': const <String>[],
          'deletedAt': '',
          'archivedAt': '',
          'archivedReason': '',
          'attachments': [
            {
              'id': demoImageId,
              'kind': 'file',
              'kindLabel': '图片',
              'name': '登录截图.png',
              'sizeText': '12.3 KB',
              'isImage': true,
            },
          ],
        });
      case '/api/localtasks/get':
        return ok({'status': 'ok', 'taskId': 42, 'name': '工程 A', 'summary': '排队中'});
      case '/api/localtasks/done':
        return ok({'status': 'ok', 'completed': true});
      case '/api/localtasks/feedback':
        lastFeedback = (body as Map?)?.cast<String, Object?>();
        return ok({
          'status': 'ok',
          'id': 43,
          'parentId': 42,
          'kind': lastFeedback?['kind'] ?? 'feedback',
          'name': '工程 A',
        });
    }
    throw StateError('假 transport 没覆盖：$method $path');
  }
}
