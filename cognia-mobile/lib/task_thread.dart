part of 'tasks.dart';

class _Thread extends StatefulWidget {
  const _Thread({super.key, required this.model, required this.task});
  final Companion model;
  final Json task;
  @override
  State<_Thread> createState() => _ThreadState();
}

class _ThreadState extends State<_Thread> {
  bool expanded = false;
  Widget message(String text, bool user, [Json? data]) => Padding(
    padding: const EdgeInsets.only(bottom: 18),
    child: Align(
      alignment: user ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: user
            ? BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * .76)
            : null,
        decoration: user
            ? BoxDecoration(
                color: dark(context)
                    ? const Color(0xff0c155e)
                    : const Color(0xffe8eeff),
                borderRadius: BorderRadius.circular(22),
              )
            : null,
        padding: user
            ? const EdgeInsets.symmetric(horizontal: 16, vertical: 12)
            : null,
        child: _MessageContent(widget.model, text, user, data ?? {}),
      ),
    ),
  );
  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final task = widget.task;
    final enabled = model.online && !model.busy;
    final approval = task['approval'] as Json?;
    final events = (task['events'] as List?)?.cast<Json>() ?? [];
    final messages = (task['messages'] as List?)?.cast<Json>() ?? [];
    final content = <Widget>[
      if (messages.isEmpty) message(task['title'], true),
      for (final m in messages) message(m['text'], m['role'] == 'user', m),
      for (final queued in task['queued'] ?? []) message(queued, true),
      if (events.isNotEmpty) ...[
        _button(
          padding: EdgeInsets.zero,
          onPressed: () => setState(() => expanded = !expanded),
          child: Row(
            children: [
              const Icon(LucideIcons.bookOpen, size: 16),
              const Gap(8),
              Expanded(
                child: Text(
                  '已执行 ${task['steps']} 步 · ${events.last['title']}',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ).small().muted(),
              ),
              Icon(
                expanded ? LucideIcons.chevronDown : LucideIcons.chevronRight,
                size: 16,
              ),
            ],
          ),
        ),
        if (expanded)
          for (final e in events)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Text(
                '${e['title']} · ${switch (e['status']) {
                  'done' => '完成',
                  'failed' => '失败',
                  'running' => '进行中',
                  'denied' => '已拒绝',
                  _ => '已结束',
                }}',
              ).small().muted(),
            ),
        const Gap(8),
      ],
      if ((task['result'] ?? '').isNotEmpty ||
          (task['files'] as List?)?.isNotEmpty == true)
        message(task['result'] ?? '', false, task),
      if (task['status'] == 'running') Text(task['phase']).small().muted(),
      if (task['status'] == 'stopped') const Text('任务已停止').small().muted(),
      if (task['owned'] == false && !model.canRead)
        const Text('电脑端发起的任务仅显示进度。').small().muted(),
      if (approval != null)
        ContentPanel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('允许执行 ${approval['name']}？').semiBold(),
              const Gap(8),
              Text(approval['reason']).small(),
              for (final path in approval['paths']) Text(path).small().muted(),
              const Gap(8),
              Text(approval['details']).mono().small(),
              const Gap(16),
              Row(
                children: [
                  Expanded(
                    child: OutlineButton(
                      onPressed: enabled
                          ? () => model.send(
                              'decide',
                              approval: approval['id'],
                              allow: false,
                            )
                          : null,
                      child: const Text('拒绝'),
                    ),
                  ),
                  const Gap(10),
                  Expanded(
                    child: PrimaryButton(
                      onPressed: enabled
                          ? () => model.send(
                              'decide',
                              approval: approval['id'],
                              allow: true,
                            )
                          : null,
                      child: const Text('允许本次'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        )
      else if (task['status'] == 'approval')
        const Text('请在电脑端查看并处理审批。'),
    ];
    return LayoutBuilder(
      builder: (context, size) => SingleChildScrollView(
        reverse: true,
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: size.maxHeight),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: content,
            ),
          ),
        ),
      ),
    );
  }
}
