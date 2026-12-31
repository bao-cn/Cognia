import 'package:cognia_mobile/main.dart';
import 'package:cognia_mobile/link.dart';
import 'package:cognia_mobile/controller.dart';
import 'package:cognia_mobile/tasks.dart';
import 'package:shadcn_flutter/shadcn_flutter.dart';
import 'package:flutter_test/flutter_test.dart';

import 'dart:convert';

void main() {
  test('QR carries the backend API, limiting plain HTTP to LAN addresses', () {
    final qr = {
      'cognia': 2,
      'api': 'http://192.168.1.80:8080/api/v1',
      'room': 'r' * 43,
      'ticket': 'a' * 43,
      'key': 'b' * 43,
    };
    expect(Pairing.decode(jsonEncode(qr)).address.lan, isTrue);
    final remote = Pairing.decode(
      jsonEncode({...qr, 'api': 'https://example.org/sub/api/v1'}),
    );
    expect(remote.address.lan, isFalse);
    expect(remote.address.api.path, '/sub/api/v1');
    for (final key in ['api', 'ticket', 'key', 'room', 'cognia']) {
      expect(
        () => Pairing.decode(jsonEncode({...qr, key: 'bad'})),
        throwsFormatException,
      );
    }
    for (final api in [
      'http://127.0.0.1',
      'http://169.254.169.254',
      'http://public.example',
      'http://172.32.1.5',
      'https://user:pass@site.io',
      'https://localhost',
      'file:///a',
    ]) {
      expect(
        () => Pairing.decode(jsonEncode({...qr, 'api': api})),
        throwsFormatException,
      );
    }
  });
  testWidgets('pairing page explains trust and shows a scanner action', (
    tester,
  ) async {
    await tester.pumpWidget(
      ShadcnApp(
        home: Scaffold(child: Welcome(onScan: () {})),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('扫码连接电脑'), findsOneWidget);
  });
  testWidgets(
    'phone jobs support guidance and approval, desktop jobs are read only',
    (tester) async {
      final model = Companion()
        ..online = true
        ..workspace = 'workspace'
        ..link = DesktopLink(
          DesktopAddress(Uri.parse('http://10.0.0.5/api/v1'), 'room', 'key'),
          'token',
          'test',
        );
      model.tasks = [
        {
          'title': '汇总本周工作',
          'id': '123',
          'status': 'approval',
          'steps': 2,
          'events': [],
          'result': '',
          'owned': true,
          'started': 1000,
          'approval': {
            'name': 'write_file',
            'id': 'abc',
            'reason': '写入文件',
            'paths': [],
            'details': 'report.md',
          },
        },
      ];
      model.selected = '123';
      await tester.pumpWidget(
        ShadcnApp(
          home: Scaffold(
            child: ListenableBuilder(
              listenable: model,
              builder: (_, _) => Tasks(model: model),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('允许本次'), findsOneWidget);
      await tester.ensureVisible(find.text('允许本次'));
      await tester.tap(find.text('允许本次'));
      await tester.pumpAndSettle();
      expect(find.text('允许本次操作？'), findsOneWidget);
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      model.tasks.first
        ..remove('approval')
        ..['owned'] = false;
      model.navigate(id: '123');
      await tester.pumpAndSettle();
      expect(find.text('允许本次'), findsNothing);
      expect(find.text('电脑端发起的任务仅显示进度。'), findsOneWidget);
    },
  );

  testWidgets('compact phone can open the composer from the task board', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 740);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final model = Companion()
      ..link = DesktopLink(
        DesktopAddress(Uri.parse('http://10.0.0.5/api/v1'), 'room', 'key'),
        'token',
        '电脑',
      )
      ..workspace = '工作空间'
      ..online = true;
    await tester.pumpWidget(
      ShadcnApp(
        home: Scaffold(
          child: ListenableBuilder(
            listenable: model,
            builder: (_, _) => Tasks(model: model),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('还没有任务'), findsOneWidget);
    await tester.tap(find.text('下发任务'));
    await tester.pumpAndSettle();
    expect(find.text('发送到电脑'), findsOneWidget);
  });
}
