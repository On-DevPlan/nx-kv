import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nx_kv_lab/nx_kv_lab.dart';

void main() {
  testWidgets('面板能从 transport 拉出队列与任务', (tester) async {
    tester.view.physicalSize = const Size(1200, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(MaterialApp(
      theme: ThemeData(useMaterial3: true),
      home: NxKvLabPage(host: _FakeHost()),
    ));
    await tester.pumpAndSettle();

    expect(find.text('测试机 · 0.77.0'), findsOneWidget);
    expect(find.text('工程 A'), findsWidgets);
    expect(find.text('修一下登录'), findsOneWidget);

    await tester.tap(find.text('修一下登录'));
    await tester.pumpAndSettle();

    expect(find.text('#42'), findsOneWidget);
    expect(find.text('待领取'), findsWidgets);
    expect(find.textContaining('复现步骤'), findsOneWidget);
  });

  testWidgets('窄屏用抽屉，任务页不溢出', (tester) async {
    tester.view.physicalSize = const Size(390, 780);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(MaterialApp(
      theme: ThemeData(useMaterial3: true),
      home: NxKvLabPage(host: _FakeHost()),
    ));
    await tester.pumpAndSettle();

    // 窄屏没有常驻侧栏，先开抽屉；抽屉里的主题行与主区标题同名，得限定在 Drawer 里点。
    await tester.tap(find.byIcon(Icons.menu));
    await tester.pumpAndSettle();
    await tester.tap(find.descendant(of: find.byType(Drawer), matching: find.text('工程 A')));
    await tester.pumpAndSettle();

    expect(find.text('修一下登录'), findsOneWidget);
    await tester.tap(find.text('修一下登录'));
    await tester.pumpAndSettle();

    expect(find.text('#42'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

Map<String, Object?> _ok(Object? data) => {'ok': true, 'data': data};

base class _FakeHost extends NxKvHost {
  @override
  String get label => '测试机';

  @override
  NxKvTransport get transport => _send;

  Future<Object?> _send(String method, String path, Map<String, String> query, Object? body) async {
    switch (path) {
      case '/api/bootstrap':
        return _ok({
          'app': {'name': 'nx-kv', 'version': '0.77.0'},
          'version': '0.77.0',
          'defaultPort': 7877,
          'projectRoot': '/tmp/nx-kv',
          'commands': const [],
        });
      case '/api/contract':
        return _ok({
          'app': 'nx-kv',
          'version': '0.77.0',
          'hash': contractHash,
          'actions': const [],
        });
      case '/api/localtasks':
        return _ok({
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
              'repo': {'name': 'acme', 'key': 'github.com/acme/app'},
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
      case '/api/localtasks/tasks':
        return _ok({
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
        return _ok({
          'id': 42,
          'text': '## 修一下登录\n\n复现步骤：\n\n- 打开登录页\n- 点提交',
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
        });
      case '/api/localtasks/get':
        return _ok({'status': 'ok', 'taskId': 42, 'name': '工程 A', 'summary': '排队中'});
      case '/api/localtasks/done':
        return _ok({'status': 'ok', 'completed': true});
    }
    throw StateError('假 transport 没覆盖：$method $path');
  }
}
