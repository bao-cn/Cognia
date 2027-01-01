import 'package:shadcn_flutter/shadcn_flutter.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:cupertino_ui/cupertino_ui.dart' show CupertinoPageRoute;

import 'controller.dart';
import 'ios_controls.dart';
import 'link.dart';
import 'tasks.dart';

void main() => runApp(const CogniaApp());

class CogniaApp extends StatelessWidget {
  const CogniaApp({super.key});
  ThemeData appTheme(ColorScheme colors) => ThemeData(
    colorScheme: colors,
    radius: usesIOS ? 1.3 : 0.8,
    typography: usesIOS
        ? const Typography.geist(
            sans: TextStyle(fontFamily: '.SF Pro Text'),
            mono: TextStyle(fontFamily: 'Menlo'),
            base: TextStyle(fontSize: 17),
            small: TextStyle(fontSize: 15),
          )
        : const Typography.geist(),
  );

  @override
  Widget build(BuildContext context) => ShadcnApp(
    title: 'Cognia',
    debugShowCheckedModeBanner: false,
    theme: appTheme(ColorSchemes.lightZinc),
    darkTheme: appTheme(ColorSchemes.darkZinc),
    home: const Home(),
  );
}

class Home extends StatefulWidget {
  const Home({super.key});
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> with WidgetsBindingObserver {
  final slots = List.generate(8, (slot) => Companion(slot: slot));
  late Companion model = slots.first;
  bool pairing = false;
  bool all = true;
  List<Companion> get connected =>
      slots.where((m) => m.link != null && m.link!.code == null).toList();
  void select(Companion next, {bool showAll = false}) {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      model = next;
      all = showAll;
      pairing = false;
    });
  }

  Future<void> add() async {
    if (pairing) return;
    final next = slots
        .where((m) => m.link == null && !m.busy && !m.loading)
        .firstOrNull;
    if (next == null) {
      model.error = '连接已满，请先断开一个设备。';
      model.refreshView();
      return;
    }
    pairing = true;
    next.error = null;
    Widget page(BuildContext context) => _PairPage(model: next);
    final accepted = await Navigator.of(context).push<bool>(
      usesIOS && !MediaQuery.disableAnimationsOf(context)
          ? CupertinoPageRoute<bool>(builder: page)
          : PageRouteBuilder<bool>(
              pageBuilder: (context, _, _) => page(context),
              transitionsBuilder: (_, animation, _, child) =>
                  FadeTransition(opacity: animation, child: child),
            ),
    );
    if (!mounted) return;
    if (accepted == true && next.link != null) {
      select(next, showAll: connected.length == 1);
    } else {
      await next.cancelPairing();
      if (mounted) setState(() => pairing = false);
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    for (final m in slots) {
      m.restore();
      m.preferences();
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    for (final m in slots) {
      m.pause(state != AppLifecycleState.resumed);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    for (final m in slots) {
      m.dispose();
    }
    super.dispose();
  }

  void back() => model.navigate();

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge(slots),
    builder: (context, _) {
      if (!pairing &&
          model.link == null &&
          !model.busy &&
          connected.isNotEmpty) {
        model = connected.first;
      }
      final device = model.link;
      final nested = model.creating || model.selected != null;
      if (!model.loading && device != null && device.code == null) {
        return PopScope(
          canPop: !nested,
          onPopInvokedWithResult: (popped, _) {
            if (!popped) back();
          },
          child: Scaffold(
            resizeToAvoidBottomInset: true,
            backgroundColor:
                MediaQuery.platformBrightnessOf(context) == Brightness.dark
                ? const Color(0xff000000)
                : const Color(0xffffffff),
            child: SafeArea(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 720),
                  child: Tasks(
                    key: ObjectKey(model),
                    model: model,
                    devices: connected,
                    all: all,
                    onAdd: add,
                    onSelect: (next, showAll) => select(next, showAll: showAll),
                  ),
                ),
              ),
            ),
          ),
        );
      }

      return Scaffold(
        backgroundColor: usesIOS ? groupedBackground(context) : null,
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 620),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
                child: model.loading
                    ? const Center(child: CircularProgressIndicator())
                    : Welcome(
                        error: model.error,
                        onScan: model.busy ? null : add,
                      ),
              ),
            ),
          ),
        ),
      );
    },
  );
}

class _PairPage extends StatelessWidget {
  const _PairPage({required this.model});
  final Companion model;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: model,
    builder: (context, _) {
      final device = model.link;
      final approved = device != null && device.code == null;
      if (approved) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (context.mounted && ModalRoute.of(context)?.isCurrent == true) {
            Navigator.pop(context, true);
          }
        });
      }
      void back() {
        if (ModalRoute.of(context)?.isCurrent == true) {
          Navigator.pop(context, false);
        }
      }

      return Scaffold(
        backgroundColor: usesIOS ? groupedBackground(context) : null,
        child: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(18, 10, 18, 18),
            child: Column(
              children: [
                Row(
                  children: [
                    if (usesIOS)
                      IOSControl(
                        label: '返回',
                        symbol: 'chevron.backward',
                        iconOnly: true,
                        onPressed: back,
                      )
                    else
                      GhostButton(
                        onPressed: back,
                        child: const Icon(
                          LucideIcons.arrowLeft,
                          semanticLabel: '返回',
                        ),
                      ),
                    Expanded(
                      child: Text(
                        device == null ? '扫描二维码' : '确认连接',
                        textAlign: TextAlign.center,
                      ).semiBold(),
                    ),
                    const SizedBox(width: 46),
                  ],
                ),
                const Gap(16),
                if (model.error != null) NetworkNotice(model.error!),
                if (device?.address.lan == true)
                  const Text('局域网模式 · 断开 Wi-Fi 将无法使用').small().muted(),
                Expanded(
                  child: approved
                      ? const Center(child: Text('已连接'))
                      : device != null
                      ? Pending(link: device)
                      : model.busy
                      ? const Center(child: Text('正在验证连接…'))
                      : ScanPage(
                          onPair: (qr) {
                            if (ModalRoute.of(context)?.isCurrent == true) {
                              model.pair(qr);
                            }
                          },
                        ),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}

class Welcome extends StatelessWidget {
  const Welcome({super.key, required this.onScan, this.error});
  final String? error;
  final VoidCallback? onScan;
  @override
  Widget build(BuildContext context) {
    final accent = dark(context)
        ? const Color(0xff5ae3d4)
        : const Color(0xff00766e);
    final content = <Widget>[
      Gap(error == null ? 24 : 6),
      Center(
        child: ClipRRect(
          borderRadius: BorderRadius.circular(23),
          child: Image.asset(
            'assets/cognia.png',
            width: error == null ? 88 : 62,
            height: error == null ? 88 : 62,
            semanticLabel: 'Cognia',
          ),
        ),
      ),
      const Gap(24),
      const Text(
        '连接你的电脑',
        textAlign: TextAlign.center,
        style: TextStyle(fontSize: 27, fontWeight: FontWeight.w700),
      ),
      const Gap(10),
      const Text('在手机上接着聊，让电脑继续工作。', textAlign: TextAlign.center).muted(),
      if (error != null) ...[
        const Gap(16),
        NetworkNotice(error!, retry: onScan),
      ],
      const Gap(24),
      for (final step in [
        (LucideIcons.monitor, '打开手机控制', '点击桌面端头像，在菜单中选择「手机控制」。'),
        (LucideIcons.scanLine, '扫描配对二维码', '在电脑上生成二维码，然后用手机扫码。'),
        (LucideIcons.shieldCheck, '核对 6 位验证码', '确认两端数字一致，再在电脑上允许连接。'),
      ])
        Padding(
          padding: const EdgeInsets.fromLTRB(6, 8, 6, 16),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 44,
                height: 44,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: accent.withValues(alpha: .11),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(step.$1, size: 22, color: accent),
              ),
              const Gap(16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(step.$2).semiBold(),
                    const Gap(5),
                    Text(step.$3).small().muted(),
                  ],
                ),
              ),
            ],
          ),
        ),
      const Gap(8),
      const Text(
        '本地连接需要同一局域网，断开 Wi-Fi 后将无法使用。公网连接可使用移动数据。',
        textAlign: TextAlign.center,
      ).small().muted(),
    ];
    final label = onScan == null
        ? '连接中…'
        : error == null
        ? '扫码连接电脑'
        : '重新扫码';
    if (usesIOS) {
      return IOSActionList(
        primary: IOSControl(
          label: label,
          symbol: 'qrcode.viewfinder',
          prominent: true,
          onPressed: onScan,
        ),
        children: content,
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(child: ListView(children: content)),
        const Gap(16),
        SizedBox(
          height: 56,
          width: double.infinity,
          child: PrimaryButton(
            onPressed: onScan,
            alignment: Alignment.center,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(LucideIcons.scanLine, size: 21),
                const Gap(10),
                Text(label).semiBold(),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class ScanPage extends StatefulWidget {
  const ScanPage({super.key, required this.onPair});
  final ValueChanged<Pairing> onPair;
  @override
  State<ScanPage> createState() => _ScanState();
}

class _ScanState extends State<ScanPage> {
  bool captured = false;
  String? error;
  @override
  Widget build(BuildContext context) => Column(
    children: [
      const Text('扫描电脑上的配对二维码').large().semiBold(),
      const Gap(20),
      Expanded(
        child: ClipRRect(
          borderRadius: BorderRadius.circular(20),
          child: MobileScanner(
            errorBuilder: (_, _) =>
                const Center(child: Text('相机不可用，请在系统设置中允许相机权限后重试。')),
            onDetect: (capture) {
              if (captured || !mounted) return;
              for (final barcode in capture.barcodes) {
                if (barcode.format != BarcodeFormat.qrCode) continue;
                try {
                  final pairing = Pairing.decode(barcode.rawValue ?? '');
                  captured = true;
                  widget.onPair(pairing);
                  return;
                } on FormatException {
                  setState(() => error = '请扫描 Cognia 桌面端生成的二维码');
                }
              }
            },
          ),
        ),
      ),
      const Gap(20),
      Text(error ?? '仅扫描你信任的电脑。').muted(),
    ],
  );
}

class Pending extends StatelessWidget {
  const Pending({super.key, required this.link});
  final DesktopLink link;
  @override
  Widget build(BuildContext context) => ListView(
    children: [
      const Gap(48),
      const Center(child: Icon(LucideIcons.monitor, size: 50)),
      const Gap(24),
      Center(child: Text(link.name).large().semiBold()),
      const Gap(8),
      Center(child: Text(link.address.api.toString()).small().muted()),
      const Gap(24),
      ContentPanel(
        child: Center(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              link.code!,
              style: const TextStyle(
                fontSize: 36,
                fontWeight: FontWeight.w600,
                letterSpacing: 6,
              ),
            ),
          ),
        ),
      ),
      const Gap(20),
      const Text(
        '请在电脑端确认这 6 位数字一致，再允许连接。',
        textAlign: TextAlign.center,
      ).muted(),
    ],
  );
}
