import 'package:shadcn_flutter/shadcn_flutter.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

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
  final model = Companion();
  bool scanning = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    model.restore();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    model.pause(state != AppLifecycleState.resumed);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    model.dispose();
    super.dispose();
  }

  void back() {
    if (scanning) setState(() => scanning = false);
    model.navigate();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: model,
    builder: (context, _) {
      final device = model.link;
      final nested = scanning || model.creating || model.selected != null;
      Future<void> disconnect() async {
        if (await confirm(
              context,
              '断开电脑连接？',
              '已下发的任务会继续在电脑上运行。',
              '断开连接',
              destructive: true,
            ) &&
            mounted &&
            model.link == device) {
          await model.disconnect();
        }
      }

      return PopScope(
        canPop: !nested,
        onPopInvokedWithResult: (popped, _) {
          if (!popped) back();
        },
        child: Scaffold(
          resizeToAvoidBottomInset: true,
          backgroundColor: usesIOS ? groupedBackground(context) : null,
          child: SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 620),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (usesIOS && (nested || device != null)) ...[
                        Row(
                          children: [
                            if (nested)
                              IOSControl(
                                label: '返回',
                                symbol: 'chevron.backward',
                                iconOnly: true,
                                onPressed: back,
                              )
                            else
                              ClipRRect(
                                borderRadius: BorderRadius.circular(11),
                                child: Image.asset(
                                  'assets/cognia.png',
                                  width: 36,
                                  height: 36,
                                ),
                              ),
                            Expanded(
                              child: Text(
                                scanning
                                    ? '扫描二维码'
                                    : model.creating
                                    ? '下发任务'
                                    : model.selected != null
                                    ? '任务详情'
                                    : 'Cognia',
                                textAlign: TextAlign.center,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 17,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                            if (device != null && !nested)
                              IOSControl(
                                label: '断开连接',
                                symbol: 'power',
                                iconOnly: true,
                                destructive: true,
                                onPressed: disconnect,
                              )
                            else
                              const SizedBox(width: 46),
                          ],
                        ),
                        const Gap(12),
                      ] else if (!usesIOS) ...[
                        Row(
                          children: [
                            if (nested)
                              GhostButton(
                                onPressed: back,
                                child: const Icon(
                                  LucideIcons.arrowLeft,
                                  semanticLabel: '返回',
                                ),
                              )
                            else
                              Image.asset(
                                'assets/cognia.png',
                                width: 36,
                                height: 36,
                              ),
                            const Gap(10),
                            const Expanded(
                              child: Text(
                                'Cognia',
                                style: TextStyle(
                                  fontWeight: FontWeight.w600,
                                  fontSize: 20,
                                ),
                              ),
                            ),
                            if (device != null && !nested)
                              GhostButton(
                                onPressed: disconnect,
                                child: const Text('断开连接'),
                              ),
                          ],
                        ),
                        const Gap(16),
                      ],
                      if (device != null)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Row(
                            children: [
                              Icon(
                                device.address.lan
                                    ? LucideIcons.wifi
                                    : LucideIcons.globe,
                                size: 18,
                              ),
                              const Gap(10),
                              Expanded(
                                child: Text(
                                  device.address.lan
                                      ? '局域网模式 · 断开 Wi-Fi 或切换网络将无法使用。'
                                      : '公网模式 · ${device.address.api.host}',
                                ).small().medium(),
                              ),
                            ],
                          ),
                        ),
                      if (model.error case final String message)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Text(
                            message,
                            style: TextStyle(
                              color: Theme.of(context).colorScheme.destructive,
                            ),
                          ),
                        ),
                      Expanded(
                        child: model.loading
                            ? const Center(child: CircularProgressIndicator())
                            : scanning
                            ? ScanPage(
                                onPair: (qr) {
                                  setState(() => scanning = false);
                                  model.pair(qr);
                                },
                              )
                            : device == null
                            ? Welcome(
                                onScan: model.busy
                                    ? null
                                    : () => setState(() => scanning = true),
                              )
                            : device.code != null
                            ? Pending(link: device)
                            : Tasks(model: model),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    },
  );
}

class Welcome extends StatelessWidget {
  const Welcome({super.key, required this.onScan});
  final VoidCallback? onScan;
  @override
  Widget build(BuildContext context) {
    final content = <Widget>[
      if (usesIOS) ...[
        const Gap(32),
        Center(
          child: ClipRRect(
            borderRadius: BorderRadius.circular(23),
            child: Image.asset(
              'assets/cognia.png',
              height: 96,
              width: 96,
              semanticLabel: 'Cognia',
            ),
          ),
        ),
        const Gap(12),
      ],
      const Gap(16),
      Text(
        '连接你的电脑',
        textAlign: usesIOS ? TextAlign.center : TextAlign.start,
        style: const TextStyle(
          fontSize: 30,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.8,
        ),
      ),
      const Gap(10),
      Text(
        '在手机上下发任务、查看进度和确认操作。任务由电脑端的 Cognia 执行。',
        textAlign: usesIOS ? TextAlign.center : TextAlign.start,
      ).muted(),
      const Gap(32),
      ContentPanel(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final step in const [
              (LucideIcons.wifi, '确认连接方式', '公网后端可跨网络使用。本地后端需要手机和电脑连接同一局域网。'),
              (LucideIcons.monitor, '打开桌面端「手机控制」', '选择电脑网络和工作空间，生成配对二维码。'),
              (LucideIcons.shieldCheck, '核对验证码', '扫码后比对两台设备的数字，在电脑上确认。'),
            ])
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      step.$1,
                      size: 21,
                      color: usesIOS ? const Color(0xff007aff) : null,
                    ),
                    const Gap(14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(step.$2).semiBold(),
                          const Gap(6),
                          Text(step.$3).small().muted(),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    ];
    final label = onScan == null ? '连接中…' : '扫码连接电脑';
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
        const Gap(12),
        SizedBox(
          height: 52,
          child: PrimaryButton(
            onPressed: onScan,
            leading: const Icon(LucideIcons.scanLine),
            child: Text(label),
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
