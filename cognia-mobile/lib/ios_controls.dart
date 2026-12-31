import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_flutter/shadcn_flutter.dart';

bool get usesIOS => defaultTargetPlatform == TargetPlatform.iOS;

Color groupedBackground(BuildContext context) =>
    MediaQuery.platformBrightnessOf(context) == Brightness.dark
    ? const Color(0xff000000)
    : const Color(0xfff2f2f7);

Future<bool> iosConfirm(
  String title,
  String detail,
  String label, {
  required bool destructive,
}) async {
  return await const MethodChannel('cognia/alerts')
          .invokeMethod<bool>('confirm', {
            'title': title,
            'detail': detail,
            'label': label,
            'destructive': destructive,
          }) ??
      false;
}

/// Keep the native view alive across polls and text edits. Updating an existing
/// control preserves its focus, press animation and VoiceOver position.
class IOSControl extends StatefulWidget {
  const IOSControl({
    super.key,
    required this.label,
    required this.symbol,
    required this.onPressed,
    this.prominent = false,
    this.iconOnly = false,
    this.destructive = false,
  }) : items = null,
       selected = null,
       onSelected = null;

  const IOSControl.filter({
    super.key,
    required this.items,
    required this.selected,
    required this.onSelected,
  }) : label = '',
       symbol = '',
       onPressed = null,
       prominent = false,
       iconOnly = false,
       destructive = false;

  final String label, symbol;
  final bool prominent, iconOnly, destructive;
  final VoidCallback? onPressed;
  final List<String>? items;
  final int? selected;
  final ValueChanged<int>? onSelected;

  @override
  State<IOSControl> createState() => _IOSControlState();
}

class _IOSControlState extends State<IOSControl> {
  MethodChannel? channel;

  Map<String, Object?> get values => {
    'enabled': widget.onPressed != null || widget.onSelected != null,
    if (widget.items != null) ...{
      'items': widget.items,
      'selected': widget.selected,
    } else ...{
      'label': widget.label,
      'symbol': widget.symbol,
      'prominent': widget.prominent,
      'destructive': widget.destructive,
      'iconOnly': widget.iconOnly,
    },
  };

  void connect(int id) {
    if (!mounted) return;
    channel?.setMethodCallHandler(null);
    channel = MethodChannel('cognia/control/$id')
      ..setMethodCallHandler((call) async {
        if (!mounted || call.method != 'activate') return;
        if (widget.items == null) {
          widget.onPressed?.call();
        } else if (call.arguments case final int index) {
          if (index >= 0 && index < widget.items!.length) {
            widget.onSelected?.call(index);
          }
        }
      });
    // Creation is asynchronous and the model may have changed meanwhile.
    channel!.invokeMethod<void>('update', values);
  }

  @override
  void didUpdateWidget(IOSControl oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.label != widget.label ||
        oldWidget.symbol != widget.symbol ||
        oldWidget.iconOnly != widget.iconOnly ||
        oldWidget.prominent != widget.prominent ||
        oldWidget.destructive != widget.destructive ||
        (oldWidget.onPressed == null) != (widget.onPressed == null) ||
        !listEquals(oldWidget.items, widget.items) ||
        oldWidget.selected != widget.selected) {
      channel?.invokeMethod<void>('update', values);
    }
  }

  @override
  void dispose() {
    channel?.setMethodCallHandler(null);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
    width: widget.iconOnly ? 46 : null,
    height: widget.iconOnly
        ? 46
        : widget.items != null
        ? 44
        : null,
    child: UiKitView(
      key: ValueKey(widget.items != null),
      viewType: 'cognia/control',
      creationParamsCodec: const StandardMessageCodec(),
      creationParams: values,
      onPlatformViewCreated: connect,
    ),
  );
}

double _actionHeight(BuildContext context) =>
    MediaQuery.textScalerOf(context).scale(17).clamp(17.0, 44.0) + 37;

EdgeInsets inputInsets(BuildContext context) => usesIOS
    ? EdgeInsets.fromLTRB(20, 20, 20, _actionHeight(context) + 22)
    : const EdgeInsets.all(20);

/// The bottom controls float above the scroll view. Keep the last content
/// reachable above them, including while the keyboard is visible.
class IOSActionList extends StatelessWidget {
  const IOSActionList({
    super.key,
    required this.children,
    this.primary,
    this.secondary,
  });
  final List<Widget> children;
  final IOSControl? primary, secondary;

  @override
  Widget build(BuildContext context) {
    final height = _actionHeight(context);
    final color = groupedBackground(context);
    final hasActions = primary != null || secondary != null;
    return Stack(
      fit: StackFit.expand,
      children: [
        ListView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          physics: const BouncingScrollPhysics(
            parent: AlwaysScrollableScrollPhysics(),
          ),
          padding: EdgeInsets.only(
            top: 8,
            bottom: hasActions ? height + 28 : 16,
          ),
          children: children,
        ),
        if (hasActions) ...[
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            height: height + 40,
            child: IgnorePointer(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      color.withValues(alpha: 0),
                      color.withValues(alpha: 0.9),
                    ],
                  ),
                ),
              ),
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 4,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                ?secondary,
                if (secondary != null && primary != null) const Gap(12),
                if (primary != null)
                  Flexible(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 360),
                      child: SizedBox(height: height, child: primary),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

/// Use solid, grouped surfaces for text, especially tool arguments and results.
class ContentPanel extends StatelessWidget {
  const ContentPanel({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (!usesIOS) return Card(child: child);
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: MediaQuery.platformBrightnessOf(context) == Brightness.dark
            ? const Color(0xff1c1c1e)
            : const Color(0xffffffff),
        borderRadius: BorderRadius.circular(22),
      ),
      child: child,
    );
  }
}
