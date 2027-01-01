part of 'tasks.dart';

class _Composer extends StatefulWidget {
  const _Composer({
    super.key,
    required this.model,
    required this.focus,
    required this.task,
    required this.onOptions,
  });
  final Companion model;
  final FocusNode focus;
  final Json? task;
  final VoidCallback onOptions;
  @override
  State<_Composer> createState() => _ComposerState();
}

class _ComposerState extends State<_Composer> {
  final input = TextEditingController();
  final fieldKey = GlobalKey();
  Companion get model => widget.model;
  @override
  void initState() {
    super.initState();
    widget.focus.addListener(changed);
  }

  void changed() {
    if (widget.focus.hasFocus && widget.task == null && !model.creating) {
      model.navigate(compose: true);
    }
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    widget.focus.removeListener(changed);
    input.dispose();
    super.dispose();
  }

  Future<void> choose() async {
    if (widget.task != null) {
      widget.onOptions();
      return;
    }
    if (!model.creating) model.navigate(compose: true);
    final id = await showGeneralDialog<String>(
      context: context,
      barrierDismissible: true,
      barrierLabel: '关闭',
      pageBuilder: (context, _, _) => Center(
        child: AlertDialog(
          title: const Text('任务工作空间'),
          content: SizedBox(
            width: 300,
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(context).height * .42,
              ),
              child: ListView(
                shrinkWrap: true,
                children: [
                  for (final space in model.workspaces)
                    GhostButton(
                      alignment: Alignment.centerLeft,
                      onPressed: () => Navigator.pop(context, space['id']),
                      leading: Icon(
                        space['id'] == model.targetWorkspaceId
                            ? LucideIcons.check
                            : LucideIcons.folder,
                        size: 18,
                      ),
                      child: Text(
                        space['name'],
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                ],
              ),
            ),
          ),
          actions: [
            OutlineButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('取消'),
            ),
          ],
        ),
      ),
    );
    if (mounted && id != null) {
      model.chooseWorkspace(id);
      widget.focus.requestFocus();
    }
  }

  Future<void> attachments() async {
    final activeTask = widget.task != null && active(widget.task!);
    final pick = await _options(context, [
      if (!activeTask) ...[
        ('camera', LucideIcons.camera, '相机'),
        ('photos', LucideIcons.image, '照片'),
        ('files', LucideIcons.paperclip, '文件'),
        ('channels', LucideIcons.hash, '引用频道'),
        ('skills', LucideIcons.puzzle, '技能'),
        null,
      ],
      if (widget.task == null) ('workspace', LucideIcons.folder, '切换工作空间'),
      ('permissions', LucideIcons.shieldCheck, '审批模式'),
      if (!activeTask) ...[
        if (model.currentModel != null) ('model', LucideIcons.gauge, '模型与推理强度'),
        if (model.webAvailable)
          (
            'web',
            model.webSearch ? LucideIcons.check : LucideIcons.globe,
            '联网搜索',
          ),
        if ((widget.task?['workspaceId'] ??
                model.targetWorkspaceId ??
                model.workspaceId) ==
            'default')
          (
            'research',
            model.research ? LucideIcons.check : LucideIcons.telescope,
            '深度研究',
          ),
      ],
    ], alignment: Alignment.bottomLeft);
    if (!mounted || pick == null) return;
    if (widget.task == null && !model.creating) model.navigate(compose: true);
    Future<void> sendFile(
      String name,
      Future<int> length,
      Future<Uint8List> Function() read,
    ) async {
      if (await length > 10485760 || model.uploads.length >= 6) {
        model.error = '最多 6 个附件，每个不超过 10 MB。';
        model.refreshView();
        return;
      }
      final bytes = await read();
      if (mounted) await model.upload(name, bytes);
    }

    try {
      switch (pick) {
        case 'channels':
        case 'skills':
          await chooseSources(pick);
        case 'workspace':
          await choose();
        case 'permissions':
          await permissions();
        case 'model':
          await models();
        case 'web':
          model.webSearch = !model.webSearch;
          model.refreshView();
        case 'research':
          model.research = !model.research;
          model.refreshView();
        case 'camera':
          final shot = await ImagePicker().pickImage(
            source: ImageSource.camera,
            requestFullMetadata: false,
            imageQuality: 88,
          );
          if (shot != null && mounted) {
            await sendFile(shot.name, shot.length(), shot.readAsBytes);
          }
        case 'photos':
          final images = await ImagePicker().pickMultiImage(
            requestFullMetadata: false,
            imageQuality: 90,
          );
          for (final file in images) {
            if (!mounted) break;
            await sendFile(file.name, file.length(), file.readAsBytes);
          }
        case 'files':
          final files = await FilePicker.pickFiles();
          for (final file in files) {
            if (!mounted) break;
            await sendFile(file.name, file.xFile.length(), file.readAsBytes);
          }
      }
    } catch (_) {
      if (mounted) {
        model.error = '无法读取附件，请检查文件和系统权限。';
        model.refreshView();
      }
    }
  }

  Future<void> chooseSources(String key) async {
    final options = await model.command({'action': 'options'});
    if (options == null || !mounted) return;
    final channels = key == 'channels';
    final items = (options[key] as List? ?? []).cast<Json>();
    final selected = channels ? model.channels : model.skills;
    final draft = Map.of(selected);
    final result = await _panel<bool>(
      context,
      (context) => StatefulBuilder(
        builder: (context, update) {
          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                channels ? '引用频道' : '技能',
                textAlign: TextAlign.center,
              ).semiBold(),
              const Gap(12),
              if (items.isEmpty) const Text('暂无可用选项，请检查电脑端配置。').small().muted(),
              for (final item in items)
                _button(
                  onPressed: () => update(() {
                    if (draft.remove(item['id']) == null &&
                        draft.length < (channels ? 50 : 8)) {
                      draft[item['id']] = item['name'];
                    }
                  }),
                  child: Row(
                    children: [
                      Icon(
                        channels ? LucideIcons.hash : LucideIcons.puzzle,
                        size: 18,
                      ),
                      const Gap(12),
                      Expanded(child: Text(item['name'])),
                      if (draft.containsKey(item['id']))
                        const Icon(LucideIcons.check, size: 18),
                    ],
                  ),
                ),
              const Gap(10),
              PrimaryButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('应用'),
              ),
            ],
          );
        },
      ),
      sheet: true,
    );
    if (result == true && mounted) {
      selected
        ..clear()
        ..addAll(draft);
      if (channels) model.customChannels = true;
      model.refreshView();
    }
  }

  String get mode => widget.task != null && active(widget.task!)
      ? (widget.task!['mode'] ?? model.mode)
      : model.mode;
  Future<void> permissions() async {
    final value = await _options(
      context,
      [
        ('ask', LucideIcons.hand, '请求批准'),
        if (model.ceiling != 'ask') ('auto', LucideIcons.shieldCheck, '替我批准'),
        if (model.ceiling == 'full')
          ('full', LucideIcons.shieldAlert, '完全访问（风险较高）'),
      ],
      title: '应如何批准 Cognia 操作？\n可选模式由电脑端权限上限决定。',
      alignment: Alignment.bottomCenter,
      sheet: true,
      selected: mode,
    );
    if (value != null && mounted) await model.setMode(value);
  }

  static const levels = {
    'off': '关闭',
    'none': '关闭',
    'minimal': '极低',
    'low': '低',
    'medium': '中',
    'high': '高',
    'xhigh': '极高',
    'max': '最高',
  };
  Future<void> models() async {
    var selected = model.currentModel!;
    String? effort = model.effort ?? selected['effort'];
    await _panel<void>(
      context,
      (context) => StatefulBuilder(
        builder: (context, update) {
          final choices = (selected['levels'] as List? ?? []).cast<String>();
          final index = choices.indexOf(effort ?? '');
          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('模型', textAlign: TextAlign.center).semiBold(),
              const Gap(8),
              for (final item in model.models)
                _button(
                  onPressed: () => update(() {
                    selected = item;
                    effort = item['effort'];
                  }),
                  child: Row(
                    children: [
                      const Gap(10),
                      Expanded(child: Text(item['name'])),
                      if (item['vision'] == true)
                        const Icon(LucideIcons.image, size: 16),
                      const Gap(12),
                      if (item['id'] == selected['id'])
                        const Icon(LucideIcons.check, size: 18),
                      const Gap(10),
                    ],
                  ),
                ),
              if (choices.isNotEmpty) ...[
                const Divider(),
                const Gap(12),
                Text(
                  '推理强度 · ${levels[effort] ?? effort}',
                  textAlign: TextAlign.center,
                ).semiBold(),
                const Gap(12),
                if (choices.length > 1)
                  Slider(
                    value: SliderValue.single(
                      index.clamp(0, choices.length - 1).toDouble(),
                    ),
                    min: 0,
                    max: choices.length - 1.0,
                    divisions: choices.length - 1,
                    onChanged: (v) =>
                        update(() => effort = choices[v.value.round()]),
                  ),
                const Gap(8),
                const Text(
                  '较低强度通常回复更快。',
                  textAlign: TextAlign.center,
                ).small().muted(),
              ],
              const Gap(14),
              PrimaryButton(
                onPressed: () {
                  model.modelId = selected['id'];
                  model.effort = choices.contains(effort) ? effort : null;
                  model.refreshView();
                  Navigator.pop(context);
                },
                child: const Text('应用'),
              ),
            ],
          );
        },
      ),
      sheet: true,
    );
  }

  Future<void> stop() async {
    final id = model.selected;
    if (await confirm(
          context,
          '停止这项任务？',
          '已经执行的操作不会自动撤销。',
          '停止任务',
          destructive: true,
        ) &&
        mounted &&
        model.selected == id) {
      await model.send('stop');
    }
  }

  @override
  Widget build(BuildContext context) {
    final task = widget.task;
    final running = task != null && active(task);
    final typed = input.text.trim().isNotEmpty || model.uploads.isNotEmpty;
    final stopping = running && !typed;
    final enabled =
        model.online &&
        !model.busy &&
        (stopping ||
            typed &&
                model.targetName != null &&
                (!running || task['phase'] != '正在生成结果'));
    final label = stopping
        ? '停止任务'
        : running
        ? '发送补充要求'
        : task == null
        ? '发送到电脑'
        : '跟进';
    Future<void> submit() async {
      if (stopping) {
        await stop();
        return;
      }
      if (await model.send(
            running ? 'guide' : 'start',
            text: input.text.trim().isEmpty ? '请查看附件' : input.text.trim(),
          ) &&
          mounted) {
        if (model.hideKeyboard) widget.focus.unfocus();
        setState(input.clear);
      }
    }

    final expanded =
        widget.focus.hasFocus ||
        model.uploads.isNotEmpty ||
        model.transfer != null ||
        input.text.contains('\n') ||
        (task == null && model.creating);
    final bg = dark(context)
        ? const Color(0xff232325)
        : const Color(0xfff2f3f6);
    final fg = Theme.of(context).colorScheme.foreground;
    final action = usesIOS
        ? IOSControl(
            key: const ValueKey('primary'),
            label: label,
            symbol: stopping ? 'stop.fill' : 'arrow.up',
            prominent: true,
            iconOnly: true,
            onPressed: enabled ? submit : null,
          )
        : _icon(
            label,
            stopping ? LucideIcons.square : LucideIcons.arrowUp,
            enabled ? submit : null,
            color: const Color(0xffffffff),
          );
    final field = TextField(
      key: fieldKey,
      controller: input,
      focusNode: widget.focus,
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(16)),
      enabled: true,
      style: TextStyle(fontSize: 16, height: 1.3, color: fg),
      placeholder: Text(
        task == null ? '向 Cognia 提问' : '跟进',
        style: TextStyle(
          fontSize: 16,
          color: dark(context)
              ? const Color(0xffb8b8bf)
              : const Color(0xff62636b),
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
      maxLength: 4000,
      minLines: 1,
      maxLines: expanded
          ? (MediaQuery.sizeOf(context).height -
                        MediaQuery.viewInsetsOf(context).bottom <
                    480
                ? 2
                : 4)
          : 1,
      keyboardType: TextInputType.multiline,
      onChanged: (_) => setState(() {}),
    );
    return Padding(
      padding: EdgeInsets.fromLTRB(
        expanded ? 10 : 16,
        6,
        expanded ? 10 : 16,
        10,
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(expanded ? 24 : 32),
        child: BackdropFilter(
          enabled: usesIOS,
          filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
          child: Container(
            padding: const EdgeInsets.fromLTRB(6, 5, 6, 5),
            decoration: BoxDecoration(
              color: bg.withValues(alpha: .95),
              border: Border.all(
                color: widget.focus.hasFocus
                    ? const Color(0xff3987eb)
                    : fg.withValues(alpha: .12),
              ),
              borderRadius: BorderRadius.circular(expanded ? 24 : 32),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (model.transfer != null)
                  Text('正在上传 ${(model.transfer! * 100).round()}%')
                      .small()
                      .muted(),
                if (!running &&
                    (model.channels.isNotEmpty ||
                        model.skills.isNotEmpty ||
                        model.webSearch))
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        if (model.webSearch)
                          _button(
                            child: const Text('联网搜索 ×').small(),
                            onPressed: () {
                              model.webSearch = false;
                              model.refreshView();
                            },
                          ),
                        for (final list in [model.channels, model.skills])
                          for (final entry in list.entries)
                            _button(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                              ),
                              onPressed: () {
                                list.remove(entry.key);
                                model.refreshView();
                              },
                              child: Text(
                                '${list == model.channels ? '#' : '/'}${entry.value} ×',
                              ).small(),
                            ),
                      ],
                    ),
                  ),
                if (model.uploads.isNotEmpty)
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        for (final a in model.uploads)
                          _button(
                            onPressed: model.busy
                                ? null
                                : () {
                                    model.uploads.remove(a);
                                    model.refreshView();
                                  },
                            padding: const EdgeInsets.symmetric(horizontal: 10),
                            child: Row(
                              children: [
                                const Icon(LucideIcons.paperclip, size: 15),
                                const Gap(4),
                                ConstrainedBox(
                                  constraints: const BoxConstraints(
                                    maxWidth: 144,
                                  ),
                                  child: Text(
                                    a['name'],
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ).small(),
                                ),
                                const Gap(6),
                                const Icon(LucideIcons.x, size: 14),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                if (expanded)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: Theme(
                      data: Theme.of(context).copyWith(
                        colorScheme: () =>
                            Theme.of(context).colorScheme
                                .copyWith(ring: () => const Color(0x00000000)),
                      ),
                      child: field,
                    ),
                  ),
                Row(
                  children: [
                    _icon(
                      '添加附件与工具',
                      LucideIcons.plus,
                      model.busy || !model.online ? null : attachments,
                      color: fg,
                    ),
                    if (!expanded)
                      Expanded(child: field)
                    else if (task == null)
                      Expanded(
                        child: _button(
                          alignment: Alignment.centerLeft,
                          padding: EdgeInsets.zero,
                          onPressed: model.busy ? null : choose,
                          child: Text(
                            model.targetName ?? '项目不可用，请切换',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ).small().muted(),
                        ),
                      )
                    else
                      const Spacer(),
                    if (expanded) ...[
                      _icon(
                        '审批模式',
                        mode == 'ask'
                            ? LucideIcons.hand
                            : mode == 'auto'
                            ? LucideIcons.shieldCheck
                            : LucideIcons.shieldAlert,
                        model.busy ? null : permissions,
                        color: mode == 'full' ? const Color(0xffea6710) : fg,
                      ),
                      if (!running && model.currentModel != null)
                        _icon(
                          '模型与推理强度',
                          LucideIcons.gauge,
                          model.busy ? null : models,
                          color: fg,
                        ),
                    ],
                    if (usesIOS)
                      action
                    else
                      DecoratedBox(
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: enabled
                              ? const Color(0xff1768df)
                              : const Color(0xff606671),
                        ),
                        child: action,
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
