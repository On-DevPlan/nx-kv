import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nx_kv_lab/nx_kv_lab.dart';

import 'support/fake_host.dart';

// 正文里的两条交互：图片（经宿主取字节内联画 + 全屏看）与段落级评价（长按锚定原文）。
// 这两条以前是宿主自己写的（fr 侧约 490 行 _RemoteImage + _QuoteSheet），
// 现在归包：宿主只提供「按 id 取字节」这一件事。

void main() {
  Widget wrap(Widget child) => MaterialApp(
        theme: ThemeData(useMaterial3: true),
        home: Scaffold(body: SingleChildScrollView(child: child)),
      );

  testWidgets('独立成行的图片：经宿主取字节，内联画出来', (tester) async {
    final asked = <String>[];
    await tester.pumpWidget(wrap(NxKvMarkdown(
      text: '看图：\n\n![原型](file_demo)\n',
      imageBytes: (id) async {
        asked.add(id);
        return tinyPng;
      },
    )));
    await tester.pumpAndSettle();

    expect(asked, ['file_demo']);
    expect(find.byType(NxKvInlineImage), findsOneWidget);
    expect(find.byType(Image), findsWidgets);
    // 无宿主实现时不画图，只留一行文件名 —— 也不能崩。
    expect(tester.takeException(), isNull);
  });

  testWidgets('图取不回来：就地报错 + 重试，正文其余块照旧', (tester) async {
    await tester.pumpWidget(wrap(NxKvMarkdown(
      text: '![坏的](missing_id)\n\n后面这段要能读',
      imageBytes: (_) async => null,
    )));
    await tester.pumpAndSettle();

    expect(find.textContaining('取不回来'), findsOneWidget);
    expect(find.text('重试'), findsOneWidget);
    expect(find.textContaining('后面这段要能读'), findsOneWidget);
  });

  testWidgets('没挂 imageBytes：`![名](id)` 退化成一行文件名', (tester) async {
    await tester.pumpWidget(wrap(const NxKvMarkdown(text: '![原型](file_demo)')));
    await tester.pumpAndSettle();

    expect(find.byType(NxKvInlineImage), findsNothing);
    expect(find.text('原型'), findsOneWidget);
  });

  testWidgets('长按段落：交出去的是去掉 markdown 记号的原文', (tester) async {
    String? quoted;
    await tester.pumpWidget(wrap(NxKvMarkdown(
      text: '## 修一下 **登录**\n\n- 点 `提交` 后没反应\n\n> 这一段是引用',
      onQuote: (q) => quoted = q,
    )));
    await tester.pumpAndSettle();

    await tester.longPress(find.textContaining('修一下'));
    expect(quoted, '修一下 登录');

    await tester.longPress(find.textContaining('没反应'));
    expect(quoted, '点 提交 后没反应');

    await tester.longPress(find.textContaining('这一段是引用'));
    expect(quoted, '这一段是引用');
  });

  testWidgets('任务正文：长按 → 评价这一段 → 带 quote 提交 comment', (tester) async {
    tester.view.physicalSize = const Size(1200, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final host = FakeHost();
    await tester.pumpWidget(MaterialApp(
      theme: ThemeData(useMaterial3: true),
      home: NxKvLabPage(host: host),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.text('修一下登录'));
    await tester.pumpAndSettle();

    // 正文里的图与附件缩略图都经宿主取字节（同一 id 只取一次）。
    expect(find.byType(NxKvInlineImage), findsNWidgets(2));
    expect(host.askedAttachments, [demoImageId]);

    await tester.longPress(find.textContaining('复现步骤'));
    await tester.pumpAndSettle();
    expect(find.text('评价这一段'), findsOneWidget);

    await tester.tap(find.text('评价这一段'));
    await tester.pumpAndSettle();

    // 编辑器里看得见「在评哪一段」。
    expect(find.textContaining('复现步骤'), findsWidgets);

    await tester.enterText(find.byType(TextField).last, '这段少了重试按钮');
    await tester.tap(find.text('提交评价'));
    await tester.pumpAndSettle();

    expect(host.lastReopen?['kind'], 'comment');
    expect(host.lastReopen?['quote'], '复现步骤：');
    expect(host.lastReopen?['feedback'], '这段少了重试按钮');
  });
}
