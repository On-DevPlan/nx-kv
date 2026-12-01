import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nx_kv_lab/nx_kv_lab.dart';

import 'support/fake_host.dart';

void main() {
  testWidgets('面板能从 transport 拉出队列与任务', (tester) async {
    tester.view.physicalSize = const Size(1200, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(MaterialApp(
      theme: ThemeData(useMaterial3: true),
      home: NxKvLabPage(host: FakeHost()),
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
      home: NxKvLabPage(host: FakeHost()),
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

  testWidgets('队列总览：一条队列一张卡，点卡进队列', (tester) async {
    tester.view.physicalSize = const Size(1200, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(MaterialApp(
      theme: ThemeData(useMaterial3: true),
      home: NxKvLabPage(host: FakeHost()),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('队列总览'));
    await tester.pumpAndSettle();

    expect(find.text('队列总览'), findsOneWidget);
    expect(find.text('1 待领'), findsOneWidget);
    expect(find.text('0 进行中'), findsOneWidget);
    // 总览把「活属于谁」摆出来：仓库键 + 工作目录。
    expect(find.textContaining('github.com/acme/app'), findsWidgets);

    await tester.tap(find.text('工程 A').last);
    await tester.pumpAndSettle();

    expect(find.text('领取下一条'), findsOneWidget);
  });
}
