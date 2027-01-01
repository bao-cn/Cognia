import 'package:cognia_mobile/controller.dart';
import 'package:cognia_mobile/link.dart';
import 'package:cognia_mobile/tasks.dart';
import 'package:shadcn_flutter/shadcn_flutter.dart';
import 'package:flutter_test/flutter_test.dart';

class TestDesktop extends DesktopLink {
  TestDesktop()
    : super(
        DesktopAddress(Uri.parse('http://10.0.0.2/api/v1'), 'room', 'key'),
        'token',
        'Cognia Desktop',
      );
  final commands = <Json>[];
  @override
  Future<Json> request(String path, [Json body = const {}]) async {
    if (path == '/state') {
      return {
        'workspace': '默认工作空间',
        'workspaceId': 'default',
        'canRead': true,
        'workspaces': [
          {'id': 'default', 'name': '默认工作空间'},
          {'id': 'project', 'name': '应用项目'},
        ],
        'conversations': [
          {'id': 'abc', 'title': '优化登录页', 'workspaceId': 'project'},
        ],
        'tasks': [],
      };
    }
    commands.add(body);
    if (body['action'] == 'history') {
      return {
        'messages': [
          {'role': 'user', 'text': '检查登录问题'},
          {'role': 'assistant', 'text': '已修复登录问题'},
        ],
      };
    }
    return {};
  }
}

void main() {
  testWidgets(
    'browse another project and continue in that project on a narrow phone',
    (tester) async {
      tester.view.physicalSize = const Size(320, 700);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetViewInsets);
      final device = TestDesktop();
      final model = Companion()..link = device;
      addTearDown(model.dispose);
      await model.poll();
      await tester.pumpWidget(
        ShadcnApp(
          home: Scaffold(
            resizeToAvoidBottomInset: true,
            child: ListenableBuilder(
              listenable: model,
              builder: (_, _) => Tasks(model: model),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('默认工作空间'), findsOneWidget);
      expect(find.text('应用项目'), findsOneWidget);
      await tester.tap(find.text('优化登录页'));
      await tester.pumpAndSettle();
      expect(find.text('已修复登录问题'), findsOneWidget);
      await tester.enterText(find.byType(EditableText), '请补充测试');
      tester.view.viewInsets = const FakeViewPadding(bottom: 300);
      await tester.pumpAndSettle();
      expect(tester.getBottomLeft(find.byType(EditableText)).dy, lessThan(400));
      await tester.tap(find.bySemanticsLabel('跟进'));
      await tester.pumpAndSettle();
      expect(device.commands.last, containsPair('conversationId', 'abc'));
      expect(device.commands.last, containsPair('workspaceId', 'project'));
      expect(device.commands.last, containsPair('text', '请补充测试'));
      expect(tester.takeException(), isNull);
    },
  );
}
