import 'dart:ui' show ImageFilter;
import 'dart:io' show File;
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:cupertino_ui/cupertino_ui.dart' show CupertinoPage;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:image_picker/image_picker.dart';
import 'package:file_picker/file_picker.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:flutter_highlight/flutter_highlight.dart';
import 'package:flutter_highlight/themes/github.dart';
import 'package:flutter_highlight/themes/vs2015.dart';
import 'package:url_launcher/url_launcher.dart';

import 'package:shadcn_flutter/shadcn_flutter.dart';

import 'controller.dart';
import 'ios_controls.dart';
import 'link.dart';

part 'task_thread.dart';
part 'task_composer.dart';
part 'task_menus.dart';
part 'task_content.dart';

Future<bool> confirm(
  BuildContext context,
  String title,
  String detail,
  String label, {
  bool destructive = false,
}) async {
  if (usesIOS) {
    return iosConfirm(title, detail, label, destructive: destructive);
  }
  return await showGeneralDialog<bool>(
        context: context,
        pageBuilder: (context, _, _) => Center(
          child: AlertDialog(
            title: Text(title),
            content: Text(detail),
            actions: [
              OutlineButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('取消'),
              ),
              PrimaryButton(
                onPressed: () => Navigator.pop(context, true),
                child: Text(label),
              ),
            ],
          ),
        ),
      ) ??
      false;
}

bool active(Json task) => ['running', 'approval'].contains(task['status']);

bool dark(BuildContext context) =>
    MediaQuery.platformBrightnessOf(context) == Brightness.dark;

class NetworkNotice extends StatelessWidget {
  const NetworkNotice(this.message, {super.key, this.retry});
  final String message;
  final VoidCallback? retry;
  @override
  Widget build(BuildContext context) {
    final ink = dark(context)
        ? const Color(0xffffb5ac)
        : const Color(0xff9f251b);
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: ink.withValues(alpha: .11),
          borderRadius: BorderRadius.circular(16),
        ),
        child: Row(
          children: [
            Icon(LucideIcons.circleAlert, color: ink, size: 19),
            const Gap(10),
            Expanded(
              child: Text(
                message,
                style: TextStyle(color: ink, fontSize: 14, height: 1.45),
              ),
            ),
            if (retry != null) _icon('重试', LucideIcons.refreshCw, retry),
          ],
        ),
      ),
    );
  }
}

Widget _button({
  required Widget child,
  required VoidCallback? onPressed,
  Alignment alignment = Alignment.center,
  Color? color,
  BorderRadius? borderRadius,
  Size minimumSize = const Size(44, 44),
  EdgeInsets padding = EdgeInsets.zero,
}) => DecoratedBox(
  decoration: BoxDecoration(color: color, borderRadius: borderRadius),
  child: GhostButton(
    onPressed: onPressed,
    density: ButtonDensity.compact,
    alignment: alignment,
    child: Container(
      padding: padding,
      constraints: BoxConstraints(
        minWidth: minimumSize.width,
        minHeight: minimumSize.height,
      ),
      child: Align(
        alignment: alignment,
        widthFactor: 1,
        heightFactor: 1,
        child: child,
      ),
    ),
  ),
);

Widget _icon(
  String label,
  IconData icon,
  VoidCallback? action, {
  Color? color,
}) => _button(
  padding: EdgeInsets.zero,
  minimumSize: const Size(44, 44),
  onPressed: action,
  child: Icon(icon, size: 21, semanticLabel: label, color: color),
);

class Tasks extends StatelessWidget {
  const Tasks({
    super.key,
    required this.model,
    this.onAdd,
    this.onSelect,
    this.devices = const [],
    this.all = true,
  });
  final Companion model;
  final VoidCallback? onAdd;
  final void Function(Companion, bool)? onSelect;
  final List<Companion> devices;
  final bool all;
  @override
  Widget build(BuildContext context) {
    Widget page(bool detail) => ColoredBox(
      color: dark(context) ? const Color(0xff000000) : const Color(0xffffffff),
      child: _TaskPage(owner: this, detail: detail),
    );
    if (!usesIOS || MediaQuery.disableAnimationsOf(context)) {
      return page(model.selected != null);
    }
    return Navigator(
      pages: [
        CupertinoPage<void>(
          key: const ValueKey('projects'),
          child: page(false),
        ),
        if (model.selected != null)
          CupertinoPage<void>(key: const ValueKey('thread'), child: page(true)),
      ],
      onDidRemovePage: (page) {
        if (page.key == const ValueKey('thread') && model.selected != null) {
          model.navigate();
        }
      },
    );
  }
}

class _TaskPage extends StatefulWidget {
  const _TaskPage({required this.owner, required this.detail});
  final Tasks owner;
  final bool detail;
  @override
  State<_TaskPage> createState() => _TasksState();
}

class _TasksState extends State<_TaskPage> {
  Companion get model => widget.owner.model;
  List<Companion> get devices =>
      widget.owner.devices.isEmpty ? [model] : widget.owner.devices;
  final focus = FocusNode();
  final collapsed = <String>{};
  String search = '';
  bool searching = false, archived = false;
  final query = TextEditingController();
  List<Companion> get visible => widget.owner.all ? devices : [model];
  void selectDevice(Companion item) {
    if (item != model) widget.owner.onSelect?.call(item, false);
  }

  @override
  void initState() {
    super.initState();
    if (!widget.detail) unawaited(_loadLibrary());
  }

  Future<void> _loadLibrary() async {
    await Future.wait(visible.map((m) => m.loadLibrary()));
  }

  @override
  void dispose() {
    query.dispose();
    focus.dispose();
    super.dispose();
  }

  bool wasCreating = false;
  void compose(String? id) {
    model.navigate(compose: true);
    if (id != null) model.chooseWorkspace(id);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && !widget.detail) focus.requestFocus();
    });
  }

  @override
  void didUpdateWidget(_TaskPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    final started = model.creating && !wasCreating;
    wasCreating = model.creating;
    if (!widget.detail && started && !focus.hasFocus && !model.busy) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted &&
            model.creating &&
            ModalRoute.of(context)?.isCurrent == true) {
          focus.requestFocus();
        }
      });
    }
  }

  void change(VoidCallback fn) => setState(fn);
  Future<void> menu() => _menu(this);
  Widget header(Json? task) {
    final detail = widget.detail;
    void back() {
      focus.unfocus();
      if (usesIOS && Navigator.of(context).canPop()) {
        Navigator.of(context).pop();
      } else {
        model.navigate();
      }
    }

    Widget button(
      String label,
      String symbol,
      IconData icon,
      VoidCallback action,
    ) => usesIOS
        ? IOSControl(
            label: label,
            symbol: symbol,
            onPressed: action,
            iconOnly: true,
          )
        : DecoratedBox(
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: dark(context)
                  ? const Color(0xff222225)
                  : const Color(0xfff2f3f6),
            ),
            child: _icon(label, icon, action),
          );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      child: Row(
        children: [
          if (detail)
            button('返回', 'chevron.backward', LucideIcons.chevronLeft, back)
          else
            const SizedBox(width: 44),
          const Gap(10),
          Expanded(
            child: detail
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        task?['title'] ?? '正在同步…',
                        style: const TextStyle(fontSize: 16),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ).semiBold(),
                      Text(
                        [model.link!.name, ?task?['workspace']].join(' · '),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ).xSmall().muted(),
                    ],
                  )
                : _button(
                    padding: EdgeInsets.zero,
                    onPressed: menu,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          'Cognia',
                          style: TextStyle(
                            color: Theme.of(context).colorScheme.foreground,
                            fontSize: 18,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const Gap(6),
                        const Icon(LucideIcons.chevronDown, size: 15),
                      ],
                    ),
                  ),
          ),
          if (detail) ...[
            _icon(
              '新建任务',
              LucideIcons.squarePen,
              () => compose(task?['workspaceId']),
            ),
            button('更多', 'ellipsis', LucideIcons.ellipsis, menu),
          ] else
            button('更多', 'ellipsis', LucideIcons.ellipsis, menu),
        ],
      ),
    );
  }

  Widget row(
    String title,
    VoidCallback? action, {
    bool project = false,
    String? status,
  }) {
    return _button(
      alignment: Alignment.centerLeft,
      padding: const EdgeInsets.symmetric(vertical: 10),
      onPressed: action,
      child: Row(
        children: [
          if (project) ...[
            const Icon(LucideIcons.folderOpen, size: 20),
            const Gap(10),
          ],
          Expanded(
            child: Text(
              title,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 16,
                height: 1.45,
                fontWeight: project ? FontWeight.w600 : FontWeight.normal,
                color: Theme.of(context).colorScheme.foreground,
              ),
            ),
          ),
          if (status != null) ...[const Gap(6), Text(status).xSmall().muted()],
        ],
      ),
    );
  }

  Widget projects() {
    final rows = <Widget>[];
    final timeline = <(Companion, Json, Json)>[];
    Widget item(Companion device, Json space, Json c) {
      final job = c['status'] != null;
      return row(
        c['title'],
        device.busy
            ? null
            : () {
                focus.unfocus();
                selectDevice(device);
                if (archived) {
                  device.manage('archive', c, false);
                  return;
                }
                if (job) {
                  device.navigate(id: c['id']);
                  unawaited(device.poll());
                } else {
                  device.browse(space, c);
                }
              },
        status: archived
            ? '恢复'
            : switch (c['status']) {
                'running' => '进行中',
                'approval' => '待批准',
                'failed' => '失败',
                'stopped' => '已停止',
                _ => c['pinned'] == true ? '已置顶' : null,
              },
      );
    }

    for (final device in visible) {
      if (!device.online && device.workspaces.isEmpty) continue;
      if (visible.length > 1 && !model.byTime) {
        rows.add(
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text(device.link!.name).small().muted(),
          ),
        );
      }
      final spaces = device.workspaces.isEmpty
          ? <Json>[
              {'id': 'default', 'name': device.workspace},
            ]
          : device.workspaces;
      for (final space in spaces) {
        final String id = space['id'];
        final key = '${device.slot}-$id';
        final seen = <String>{};
        final list =
            <Json>[
                  if (!archived)
                    ...device.tasks.where(
                      (t) => (active(t) || t['owned'] == true),
                    ),
                  ...device.library.where((c) => c['archived'] == archived),
                  if (!archived) ...device.conversations,
                  if (!archived) ...?device.pages[id],
                  if (!archived) ...device.tasks,
                ]
                .where(
                  (t) =>
                      (t['archived'] == true) == archived &&
                      (t['workspaceId'] ?? 'default') == id &&
                      seen.add(t['conversationId'] ?? t['id']) &&
                      (search.isEmpty ||
                          '${space['name']} ${t['title']}'
                              .toLowerCase()
                              .contains(search)),
                )
                .toList();
        if ((archived || searching) && list.isEmpty) continue;
        if (!archived && !model.byTime) {
          final pinned = list.where((c) => c['pinned'] == true).toList();
          list.removeWhere((c) => c['pinned'] == true);
          list.insertAll(0, pinned);
        }
        timeline.addAll(list.map((c) => (device, space, c)));
        if (model.byTime) continue;
        rows.add(
          Row(
            children: [
              Expanded(
                child: row(
                  space['name'],
                  () => setState(() {
                    if (!collapsed.remove(key)) collapsed.add(key);
                  }),
                  project: true,
                  status: collapsed.contains(key) ? '展开' : null,
                ),
              ),
              if (!archived)
                _icon('在${space['name']}新建任务', LucideIcons.squarePen, () {
                  if (device == model) {
                    compose(id);
                  } else {
                    selectDevice(device);
                    device.navigate(compose: true);
                    device.chooseWorkspace(id);
                  }
                }),
            ],
          ),
        );
        if (collapsed.contains(key)) continue;
        for (final c in list) {
          rows.add(
            Padding(
              padding: const EdgeInsets.only(left: 30),
              child: item(device, space, c),
            ),
          );
        }
        rows.add(const Gap(10));
      }
    }
    if (model.byTime || model.recentFirst && !archived && !searching) {
      int time(Json c) =>
          c['started'] ??
          DateTime.tryParse(c['updateTime'] ?? '')?.millisecondsSinceEpoch ??
          0;
      timeline.sort((a, b) => time(b.$3).compareTo(time(a.$3)));
      if (timeline.isNotEmpty) {
        rows.insertAll(0, [
          if (!model.byTime) const Text('最近').small().semiBold(),
          for (final (d, s, c) in timeline.take(
            model.byTime ? timeline.length : 3,
          ))
            item(d, s, c),
          if (!model.byTime) const Gap(18),
        ]);
      }
    }
    Widget tab(String title, bool selected, VoidCallback action) => _button(
      onPressed: action,
      color: selected
          ? (dark(context) ? const Color(0xff39393d) : const Color(0xffe9eaee))
          : null,
      borderRadius: BorderRadius.circular(26),
      padding: const EdgeInsets.symmetric(horizontal: 14),
      child: Text(
        title,
        style: TextStyle(
          fontSize: 15,
          color: selected
              ? Theme.of(context).colorScheme.foreground
              : Theme.of(context).colorScheme.mutedForeground,
        ),
      ),
    );
    return ListView(
      key: const PageStorageKey('projects'),
      padding: const EdgeInsets.fromLTRB(18, 12, 16, 26),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              tab(
                '全部',
                widget.owner.all,
                () => widget.owner.onSelect?.call(model, true),
              ),
              for (final d in devices)
                tab(
                  '${d.online || d == model ? '' : '离线 · '}${d.link!.name}',
                  !widget.owner.all && d == model,
                  () => widget.owner.onSelect?.call(d, false),
                ),
            ],
          ),
        ),
        const Gap(18),
        if (searching)
          Row(
            children: [
              Expanded(
                child: TextField(
                  autofocus: true,
                  controller: query,
                  placeholder: const Text('搜索项目或任务'),
                  onChanged: (v) =>
                      setState(() => search = v.trim().toLowerCase()),
                ),
              ),
              _icon(
                '关闭搜索',
                LucideIcons.x,
                () => setState(() {
                  searching = false;
                  query.clear();
                  search = '';
                }),
              ),
            ],
          ),
        Row(
          children: [
            Expanded(
              child: Text(
                archived
                    ? '已归档任务'
                    : model.byTime
                    ? '最近任务'
                    : '项目',
              ).small().semiBold(),
            ),
            if (archived)
              GhostButton(
                onPressed: () => setState(() => archived = false),
                child: const Text('返回任务'),
              ),
          ],
        ),
        const Gap(10),
        ...rows,
        if (timeline.isEmpty && visible.any((d) => d.online))
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 22),
            child: Text(
              searching
                  ? '没有匹配的任务'
                  : archived
                  ? '暂无已归档任务'
                  : '在下方输入任务，或点项目旁的编辑按钮开始。',
              textAlign: TextAlign.center,
            ).small().muted(),
          ),
        for (final d in visible)
          if (d.hasMore(archived))
            GhostButton(
              onPressed: () => d.loadLibrary(archived: archived, append: true),
              child: Text('查看更多 · ${d.link!.name}'),
            ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final task = widget.detail ? model.focused : null;
    final editing = MediaQuery.viewInsetsOf(context).bottom > 0;
    return Column(
      children: [
        header(task),
        if (model.offline || model.suspended)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
            child: Text(model.suspended ? '已暂停连接' : '电脑不在线').small().muted(),
          )
        else if (model.online &&
            model.link!.address.lan &&
            model.selected == null &&
            !editing)
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Text('局域网模式 · 断开 Wi-Fi 将无法使用', textAlign: TextAlign.center),
          ).small().muted(),
        if (model.error case final String message)
          ConstrainedBox(
            constraints: BoxConstraints(
              maxHeight:
                  (MediaQuery.sizeOf(context).height -
                      MediaQuery.viewInsetsOf(context).bottom) *
                  .16,
            ),
            child: SingleChildScrollView(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: NetworkNotice(
                  message,
                  retry: model.busy ? null : model.poll,
                ),
              ),
            ),
          ),
        Expanded(
          child: !widget.detail
              ? projects()
              : task == null
              ? const Center(child: Text('正在同步任务…'))
              : _Thread(
                  key: ValueKey(model.selected),
                  model: model,
                  task: task,
                ),
        ),
        if (!widget.detail ||
            task != null &&
                (active(task)
                    ? task['owned'] == true
                    : task['conversationId'] != null))
          _Composer(
            key: ValueKey(widget.detail),
            model: model,
            focus: focus,
            task: task,
            onOptions: menu,
          ),
      ],
    );
  }
}
