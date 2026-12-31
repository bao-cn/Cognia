import 'package:cognia_mobile/controller.dart';
import 'package:cognia_mobile/ios_controls.dart';
import 'package:cognia_mobile/link.dart';
import 'package:cognia_mobile/main.dart';
import 'package:cognia_mobile/tasks.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_flutter/shadcn_flutter.dart';

void main() {
  for (final brightness in Brightness.values) {
    testWidgets(
      'iOS controls handle pairing, filtering and keyboard in $brightness',
      (tester) async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        tester.view.physicalSize = const Size(360, 760);
        tester.view.devicePixelRatio = 1;
        tester.platformDispatcher.platformBrightnessTestValue = brightness;
        if (brightness == Brightness.dark) {
          tester.platformDispatcher.textScaleFactorTestValue = 1.8;
        }
        addTearDown(() {
          debugDefaultTargetPlatformOverride = null;
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
          tester.view.resetViewInsets();
          tester.platformDispatcher.clearPlatformBrightnessTestValue();
          tester.platformDispatcher.clearTextScaleFactorTestValue();
        });
        final messenger = tester.binding.defaultBinaryMessenger;
        final controls = <int, Map>{};
        messenger.setMockMethodCallHandler(SystemChannels.platform_views, (
          call,
        ) async {
          if (call.method == 'create') {
            final id = call.arguments['id'] as int;
            expect(call.arguments['viewType'], 'cognia/control');
            messenger.setMockMethodCallHandler(
              MethodChannel('cognia/control/$id'),
              (update) async {
                expect(update.method, 'update');
                controls[id] = update.arguments as Map;
                return null;
              },
            );
          }
          return null;
        });
        Future<void> press(int id, [int? selected]) async {
          await messenger.handlePlatformMessage(
            'cognia/control/$id',
            const StandardMethodCodec().encodeMethodCall(
              MethodCall('activate', selected),
            ),
            (_) {},
          );
          await tester.pumpAndSettle();
        }

        int button(String label) =>
            controls.keys.lastWhere((id) => controls[id]!['label'] == label);
        Widget app(Widget child) => ShadcnApp(
          theme: const CogniaApp().appTheme(ColorSchemes.lightZinc),
          darkTheme: const CogniaApp().appTheme(ColorSchemes.darkZinc),
          home: Scaffold(
            resizeToAvoidBottomInset: true,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: child,
            ),
          ),
        );
        var scanned = false;
        await tester.pumpWidget(app(Welcome(onScan: () => scanned = true)));
        await tester.pumpAndSettle();
        final scan = button('扫码连接电脑');
        expect(controls[scan]!['prominent'], isTrue);
        await press(scan);
        expect(scanned, isTrue);
        final model = Companion()
          ..link = DesktopLink(
            DesktopAddress(
              Uri.parse('https://example.org/api/v1'),
              'room',
              'key',
            ),
            'token',
            'Mac',
          )
          ..online = true
          ..workspace = '我的工作空间';
        addTearDown(model.dispose);
        await tester.pumpWidget(
          app(
            ListenableBuilder(
              listenable: model,
              builder: (_, _) => Tasks(model: model),
            ),
          ),
        );
        await tester.pumpAndSettle();
        await press(
          controls.keys.singleWhere((id) => controls[id]!['items'] != null),
          2,
        );
        expect(find.text('此列表暂无任务'), findsOneWidget);
        await press(button('下发任务'));
        expect(model.creating, isTrue);
        final send = button('发送到电脑');
        expect(controls[send]!['enabled'], isFalse);
        await tester.enterText(find.byType(EditableText), '整理项目文档');
        tester.view.viewInsets = const FakeViewPadding(bottom: 310);
        await tester.pumpAndSettle();
        expect(controls[send]!['enabled'], isTrue);
        expect(
          tester.getBottomLeft(find.byType(IOSControl)).dy,
          lessThanOrEqualTo(450),
        );
        tester.view.resetViewInsets();
        model.tasks = [
          {
            'title': '整理项目文档',
            'id': 'demo',
            'status': 'running',
            'phase': '正在执行',
            'owned': true,
            'steps': 2,
            'events': [],
            'result': '',
            'started': 1,
          },
        ];
        model.navigate(id: 'demo');
        await tester.pumpAndSettle();
        expect(controls[button('停止任务')]!['destructive'], isTrue);
        messenger.setMockMethodCallHandler(
          const MethodChannel('cognia/alerts'),
          (call) async {
            expect(call.arguments['destructive'], isTrue);
            expect(call.arguments['label'], '停止任务');
            return false;
          },
        );
        await press(button('停止任务'));
        expect(model.selected, 'demo');
        model.tasks.first
          ..['status'] = 'approval'
          ..['approval'] = {
            'name': 'write_file',
            'id': 'example',
            'paths': ['report.md'],
            'details': '测试',
            'reason': '写入文件',
          };
        model.navigate(id: 'demo');
        await tester.pumpAndSettle();
        await tester.ensureVisible(find.text('允许本次'));
        expect(find.text('允许本次'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }
}
