import 'dart:convert';

import 'package:cognia_mobile/controller.dart';
import 'package:cognia_mobile/link.dart';
import 'package:cognia_mobile/tasks.dart';
import 'package:flutter_highlight/flutter_highlight.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:shadcn_flutter/shadcn_flutter.dart';
import 'package:flutter_test/flutter_test.dart';

class _Desktop extends DesktopLink {
  _Desktop(String name)
    : super(
        DesktopAddress(Uri.parse('https://example.org/api/v1'), 'room', 'key'),
        'token',
        name,
      );
  @override
  Future<Json> request(String path, [Json body = const {}]) async {
    if (body['action'] == 'file') {
      const png =
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      return {'data': png, 'size': base64Decode(png).length};
    }
    return {};
  }
}

class _RestartingDesktop extends _Desktop {
  _RestartingDesktop() : super('Mac') {
    remember = true;
    expires = 1;
  }
  int attempts = 0;

  @override
  Future<Json> request(String path, [Json body = const {}]) async {
    if (++attempts == 1) throw const LinkFailure('电脑不在线');
    return {'workspace': '重新连接的项目', 'tasks': <Json>[]};
  }
}

void main() {
  test('restored credentials keep only trusted LAN candidates and forget the epoch', () {
    final saved = DesktopLink.restore(
      jsonEncode({
        'api': 'http://10.1.0.3:8080/site/api/v1',
        'room': 'r' * 43,
        'token': 't' * 43,
        'key': 'k' * 43,
        'name': 'PC',
        'remember': true,
        'expires': 1,
        'hosts': ['8.8.8.8', '10.1.0.4'],
      }),
    );
    saved.epoch = 'old';
    final restored = DesktopLink.restore(saved.encode());
    expect(restored.remember, isTrue);
    expect(restored.epoch, isNull);
    restored.nextAddress();
    expect(restored.address.api.toString(), 'http://10.1.0.4:8080/site/api/v1');
    saved.close();
    restored.close();
  });

  testWidgets('offline computers remain paired and resume without a QR', (
    tester,
  ) async {
    final desktop = _RestartingDesktop();
    final m = Companion()
      ..link = desktop
      ..online = true;
    addTearDown(m.dispose);
    await tester.pumpWidget(
      ShadcnApp(
        home: Scaffold(
          child: ListenableBuilder(
            listenable: m,
            builder: (_, _) => Tasks(model: m),
          ),
        ),
      ),
    );
    await m.poll();
    await tester.pump();
    expect(m.link, same(desktop));
    expect(find.text('电脑不在线'), findsOneWidget);
    expect(find.textContaining('扫码'), findsNothing);
    expect(m.online, isFalse);
    await tester.pump(const Duration(seconds: 5));
    await tester.pump();
    expect(m.online, isTrue);
    expect(m.workspace, '重新连接的项目');
    expect(find.text('电脑不在线'), findsNothing);
    m.pause(true);
  });

  test('LAN candidates keep port and prefix and reject loopback, duplicates and public substitutes', () {
    final qr = Pairing.decode(
      jsonEncode({
        'cognia': 2,
        'api': 'http://10.1.0.3:8080/site/api/v1',
        'room': 'a' * 43,
        'key': 'b' * 43,
        'ticket': 't' * 43,
        'hosts': [
          '127.0.0.1',
          '10.1.0.3',
          '100.95.176.222',
          '100.95.176.222',
          '8.8.8.8',
          '10.example.org',
          'localhost',
        ],
      }),
    );
    expect(qr.candidates.map((a) => a.api.toString()), [
      'http://10.1.0.3:8080/site/api/v1',
      'http://100.95.176.222:8080/site/api/v1',
    ]);
  });
  Future<Companion> show(WidgetTester tester, {bool thread = false}) async {
    tester.view.physicalSize = const Size(360, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final m = Companion()
      ..link = _Desktop('Mac')
      ..online = true
      ..workspace = '项目 A'
      ..ceiling = 'auto'
      ..models = [
        {
          'id': '1',
          'name': 'Astra',
          'levels': ['low', 'high'],
          'effort': 'low',
        },
      ];
    final other = Companion(slot: 1)
      ..link = _Desktop('PC')
      ..online = true
      ..workspace = '项目 B';
    addTearDown(m.dispose);
    addTearDown(other.dispose);
    if (thread) {
      m.selected = 'demo';
      m.tasks = [
        {
          'title': '阅读资料',
          'id': 'demo',
          'status': 'done',
          'owned': true,
          'conversationId': 'conv',
          'result':
              '**结果** [1]\n\n|A|B|\n|-|-|\n|1|2|\n\n```dart\nfinal n = 1;\n```',
          'files': [
            {'id': '123', 'name': '结果.png', 'image': true},
          ],
          'citations': [
            {'index': 1, 'title': '资料', 'snippet': '这是引用片段', 'page': 3},
          ],
        },
      ];
    }
    await tester.pumpWidget(
      ShadcnApp(
        home: Scaffold(
          child: ListenableBuilder(
            listenable: m,
            builder: (_, _) => Tasks(model: m, devices: [m, other]),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    return m;
  }

  testWidgets('Markdown, code, citation and image open on the phone', (
    tester,
  ) async {
    await show(tester, thread: true);
    expect(find.byType(HighlightView), findsOneWidget);
    final md = tester.widget<MarkdownBody>(find.byType(MarkdownBody));
    expect(md.data, contains('[【1】](cognia-cite:1)'));
    md.onTapLink!('【1】', 'cognia-cite:1', '');
    await tester.pumpAndSettle();
    expect(find.text('这是引用片段'), findsOneWidget);
    await tester.tapAt(const Offset(3, 3));
    await tester.pumpAndSettle();
    await tester.tap(find.text('结果.png'));
    await tester.pumpAndSettle();
    expect(find.byType(InteractiveViewer), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('关闭图片').last);
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('更多'));
    await tester.pumpAndSettle();
    expect(find.text('复制对话串 ID'), findsOneWidget);
    expect(find.text('重命名'), findsOneWidget);
    expect(find.text('剩余用量'), findsNothing);
  });
  testWidgets(
    'Device groups, settings and composer actions obey desktop limits',
    (tester) async {
      final m = await show(tester);
      expect(find.text('Mac'), findsNWidgets(2));
      expect(find.text('PC'), findsNWidgets(2));
      await tester.tap(find.bySemanticsLabel('更多'));
      await tester.pumpAndSettle();
      expect(find.text('剩余用量'), findsNothing);
      await tester.tap(find.text('设置'));
      await tester.pumpAndSettle();
      expect(find.text('全部断开'), findsOneWidget);
      expect(find.text('添加连接'), findsOneWidget);
      await tester.tapAt(const Offset(3, 3));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('添加附件与工具'));
      await tester.pumpAndSettle();
      expect(find.text('照片'), findsOneWidget);
      expect(find.text('文件'), findsOneWidget);
      await tester.tap(find.text('审批模式'));
      await tester.pumpAndSettle();
      expect(find.textContaining('完全访问'), findsNothing);
      await tester.tap(find.text('替我批准'));
      await tester.pumpAndSettle();
      expect(m.mode, 'auto');
      expect(find.textContaining('Astra'), findsNothing);
      final modelButton = find.bySemanticsLabel('模型与推理强度');
      expect(modelButton, findsOneWidget);
      expect(tester.getSize(modelButton).width, lessThanOrEqualTo(44));
      await tester.tap(modelButton);
      await tester.pumpAndSettle();
      expect(find.text('Astra'), findsOneWidget);
      await tester.pumpAndSettle();
      expect(find.byType(Slider), findsOneWidget);
      await tester.tap(find.text('应用'));
      await tester.pumpAndSettle();
      expect(m.modelId, '1');
      expect(m.effort, 'low');
      expect(find.textContaining('Astra'), findsNothing);
    },
  );
}
