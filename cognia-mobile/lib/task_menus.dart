part of 'tasks.dart';

typedef _Option = (String, IconData, String);

Future<T?> _panel<T>(
  BuildContext context,
  WidgetBuilder builder, {
  Alignment alignment = Alignment.bottomCenter,
  bool sheet = false,
}) => showGeneralDialog<T>(
  context: context,
  barrierDismissible: true,
  barrierLabel: '关闭',
  barrierColor: const Color(0x45000000),
  transitionDuration: Duration(
    milliseconds: MediaQuery.disableAnimationsOf(context) ? 0 : 180,
  ),
  transitionBuilder: (context, animation, _, child) {
    final curve = animation.drive(CurveTween(curve: Curves.easeOutCubic));
    return FadeTransition(
      opacity: curve,
      child: sheet
          ? SlideTransition(
              position: Tween(
                begin: const Offset(0, .1),
                end: Offset.zero,
              ).animate(curve),
              child: child,
            )
          : ScaleTransition(
              scale: Tween(begin: .94, end: 1.0).animate(curve),
              alignment: alignment,
              child: child,
            ),
    );
  },
  pageBuilder: (context, _, _) => SafeArea(
    child: Padding(
      padding: EdgeInsets.fromLTRB(
        12,
        alignment == Alignment.topRight ? 56 : 12,
        12,
        MediaQuery.viewInsetsOf(context).bottom + 12,
      ),
      child: Align(
        alignment: alignment,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: sheet ? 550 : 300),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(usesIOS ? 30 : 22),
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
              enabled: usesIOS,
              child: Container(
                decoration: BoxDecoration(
                  color:
                      (dark(context)
                              ? const Color(0xff222226)
                              : const Color(0xfffafafa))
                          .withValues(alpha: usesIOS ? .86 : 1),
                  borderRadius: BorderRadius.circular(usesIOS ? 30 : 22),
                  border: Border.all(
                    color: Theme.of(context).colorScheme.foreground
                        .withValues(alpha: .10),
                  ),
                ),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 12,
                  ),
                  child: builder(context),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  ),
);

Future<String?> _options(
  BuildContext context,
  List<_Option?> options, {
  String? title,
  Alignment alignment = Alignment.topRight,
  String? selected,
  bool sheet = false,
}) => _panel<String>(
  context,
  (context) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      if (title != null)
        Padding(
          padding: const EdgeInsets.fromLTRB(10, 6, 10, 12),
          child: Text(
            title,
            maxLines: 3,
            overflow: TextOverflow.ellipsis,
          ).small().muted(),
        ),
      for (final option in options)
        if (option == null)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 6),
            child: Divider(),
          )
        else
          _button(
            alignment: Alignment.centerLeft,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
            onPressed: () => Navigator.pop(context, option.$1),
            child: Row(
              children: [
                Icon(option.$2, size: 19),
                const Gap(15),
                Expanded(
                  child: Text(
                    option.$3,
                    style: TextStyle(
                      fontSize: 16,
                      height: 1.4,
                      fontWeight: FontWeight.w500,
                      color: option.$1 == 'archive' || option.$1 == 'full'
                          ? (dark(context)
                                ? const Color(0xffff9583)
                                : const Color(0xffba341b))
                          : null,
                    ),
                  ),
                ),
                if (option.$1 == selected)
                  const Icon(LucideIcons.check, size: 18),
              ],
            ),
          ),
    ],
  ),
  alignment: alignment,
  sheet: sheet,
);

Future<void> _preference(
  List<Companion> devices,
  String key,
  bool value,
) async {
  for (final model in devices) {
    switch (key) {
      case 'recentFirst':
        model.recentFirst = value;
      case 'byTime':
        model.byTime = value;
      case 'hideKeyboard':
        model.hideKeyboard = value;
      case 'showContext':
        model.showContext = value;
      case 'wrapCode':
        model.wrapCode = value;
    }
    model.refreshView();
  }
  await SharedPreferencesAsync().setBool(key, value);
}

Future<void> _settings(_TasksState page) async {
  final m = page.model;
  final devices = page.devices;
  Future<void> disconnect(Companion? device) async {
    if (!await confirm(
      page.context,
      device == null ? '断开所有连接？' : '断开电脑连接？',
      '下次连接需重新扫码。已下发的任务会继续执行。',
      '断开连接',
      destructive: true,
    )) {
      return;
    }
    if (!page.mounted) return;
    await Future.wait(
      (device == null ? devices : [device]).map((d) => d.disconnect()),
    );
  }

  final result = await _panel<String>(
    page.context,
    (context) => StatefulBuilder(
      builder: (context, update) {
        Widget toggle(String key, String label, bool enabled) => Row(
          children: [
            Expanded(child: Text(label)),
            Switch(
              value: enabled,
              onChanged: (v) {
                _preference(devices, key, v);
                update(() {});
              },
            ),
          ],
        );
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                _icon('关闭', LucideIcons.x, () => Navigator.pop(context)),
                const Expanded(
                  child: Text('Cognia', textAlign: TextAlign.center),
                ).semiBold(),
                const SizedBox(width: 44),
              ],
            ),
            Row(
              children: [
                const Expanded(child: Text('连接')).semiBold(),
                GhostButton(
                  onPressed: () => Navigator.pop(context, 'disconnect'),
                  child: const Text('全部断开'),
                ),
              ],
            ),
            for (final d in devices)
              Row(
                children: [
                  const Icon(LucideIcons.monitor, size: 22),
                  const Gap(12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(d.link?.name ?? '已断开').semiBold(),
                        Text(
                          '${d.suspended
                              ? '已暂停'
                              : d.online
                              ? '已连接'
                              : '离线'} · ${d.link?.address.api.authority ?? ''}',
                        ).small().muted(),
                      ],
                    ),
                  ),
                  Switch(
                    value: !d.suspended,
                    onChanged: (v) {
                      d.suspend(!v);
                      update(() {});
                    },
                  ),
                  _icon(
                    '断开连接',
                    LucideIcons.unlink,
                    () => Navigator.pop(context, 'remove-${d.slot}'),
                  ),
                ],
              ),
            _button(
              alignment: Alignment.centerLeft,
              onPressed: () => Navigator.pop(context, 'add'),
              child: const Row(
                children: [Icon(LucideIcons.plus), Gap(10), Text('添加连接')],
              ),
            ),
            const Divider(),
            const Gap(14),
            const Text('编写器').small().muted(),
            const Gap(8),
            toggle('hideKeyboard', '发送后收起键盘', m.hideKeyboard),
            const Gap(14),
            toggle('showContext', '显示上下文窗口使用情况', m.showContext),
            const Gap(20),
            const Text('行为').small().muted(),
            const Gap(8),
            toggle('recentFirst', '优先显示“最近”', m.recentFirst),
            const Gap(14),
            toggle('wrapCode', '代码自动换行', m.wrapCode),
            const Gap(14),
            GhostButton(
              onPressed: () => Navigator.pop(context, 'sync'),
              child: const Text('刷新任务'),
            ),
          ],
        );
      },
    ),
    sheet: true,
  );
  if (!page.mounted) return;
  if (result == 'add') page.widget.owner.onAdd?.call();
  if (result == 'disconnect') await disconnect(null);
  if (result == 'sync') {
    await m.poll();
    await m.loadLibrary();
  }
  if (result?.startsWith('remove-') == true) {
    await disconnect(devices.firstWhere((d) => result == 'remove-${d.slot}'));
  }
}

Future<void> _menu(_TasksState page) async {
  final m = page.model;
  final t = m.focused;
  final pinned = t?['pinned'] == true;
  final choice = await _options(
    page.context,
    t == null
        ? [
            ('search', LucideIcons.search, '搜索'),
            ('project', LucideIcons.folder, '按项目'),
            ('time', LucideIcons.clock, '按时间倒序排列'),
            null,
            (
              'recent',
              m.recentFirst ? LucideIcons.check : LucideIcons.history,
              '优先显示“最近”',
            ),
            null,
            ('archived', LucideIcons.archive, '已归档任务'),
            ('add', LucideIcons.plus, '添加连接'),
            ('settings', LucideIcons.settings, '设置'),
          ]
        : [
            if (t['conversationId'] != null) ...[
              ('pin', LucideIcons.pin, pinned ? '取消置顶' : '置顶'),
              ('rename', LucideIcons.pencil, '重命名'),
              ('copy', LucideIcons.copy, '复制对话串 ID'),
              if (!active(t)) ('archive', LucideIcons.archive, '归档'),
              null,
            ],
            ('changes', LucideIcons.gitBranch, '更改'),
            ('files', LucideIcons.folder, '文件'),
            ('settings', LucideIcons.settings, '设置'),
          ],
    selected: t == null ? (m.byTime ? 'time' : 'project') : null,
    title: t?['title'],
  );
  if (!page.mounted || choice == null) return;
  switch (choice) {
    case 'search':
      page.change(() {
        page.searching = true;
      });
      await page._loadLibrary();
    case 'project':
    case 'time':
      await _preference(page.devices, 'byTime', choice == 'time');
    case 'recent':
      await _preference(page.devices, 'recentFirst', !m.recentFirst);
    case 'archived':
      page.change(() {
        page.archived = true;
      });
      await Future.wait(page.visible.map((d) => d.loadLibrary(archived: true)));
    case 'settings':
      await _settings(page);
    case 'add':
      page.widget.owner.onAdd?.call();
    case 'pin':
      await m.manage('pin', t!, !pinned);
    case 'copy':
      await Clipboard.setData(ClipboardData(text: t!['conversationId']));
    case 'archive':
      await m.manage('archive', t!, true);
    case 'rename':
      var name = t!['title'] as String;
      final title = await _panel<String>(
        page.context,
        (context) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('重命名对话').semiBold(),
            const Gap(14),
            TextField(
              initialValue: name,
              maxLength: 60,
              autofocus: true,
              onChanged: (v) => name = v,
            ),
            const Gap(14),
            PrimaryButton(
              onPressed: () => Navigator.pop(context, name.trim()),
              child: const Text('保存'),
            ),
          ],
        ),
      );
      if (title != null && title.isNotEmpty) {
        await m.manage('rename', t, true, title: title);
      }
    case 'changes':
      final changes = [
        for (final item in [...?t?['messages'], t])
          ...?item?['changes'] as List?,
      ];
      await _panel<void>(
        page.context,
        (context) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('文件更改', textAlign: TextAlign.center).semiBold(),
            const Gap(12),
            if (changes.isEmpty) const Text('当前对话没有记录到文件写入。').muted(),
            for (final title in changes)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(
                  children: [
                    const Icon(LucideIcons.filePen, size: 18),
                    const Gap(12),
                    Expanded(child: Text(title)),
                  ],
                ),
              ),
          ],
        ),
        sheet: true,
      );
    case 'files':
      final cards = [
        for (final item in [...?t?['messages'], t]) ...?item?['files'] as List?,
      ];
      await _panel<void>(
        page.context,
        (context) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (cards.isEmpty) const Text('此对话暂无文件'),
            for (final card in cards) _FileCard(model: m, card: card),
          ],
        ),
        sheet: true,
      );
  }
}
