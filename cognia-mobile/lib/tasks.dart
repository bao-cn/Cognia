import 'package:shadcn_flutter/shadcn_flutter.dart';

import 'controller.dart';
import 'ios_controls.dart';
import 'link.dart';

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

class Tasks extends StatelessWidget {
  const Tasks({super.key, required this.model});
  final Companion model;
  @override
  Widget build(BuildContext context) {
    if (model.creating) return Compose(model: model);
    if (model.selected != null) {
      final task = model.tasks
          .where((t) => t['id'] == model.selected)
          .firstOrNull;
      return task == null
          ? const Center(child: Text('正在同步任务…'))
          : Detail(model: model, task: task);
    }
    return Board(model: model);
  }
}

class Board extends StatefulWidget {
  const Board({super.key, required this.model});
  final Companion model;
  @override
  State<Board> createState() => _BoardState();
}

class _BoardState extends State<Board> {
  int filter = 0;
  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final running = model.tasks.where(active).length;
    final rows = model.tasks
        .where((t) => filter == 0 || active(t) == (filter == 1))
        .toList();
    final labels = ['全部', '进行中 $running', '已结束'];
    final device = ContentPanel(
      child: Row(
        children: [
          const Icon(LucideIcons.monitor, size: 26),
          const Gap(14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  model.link!.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ).semiBold(),
                const Gap(5),
                Text(
                  model.workspace,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ).small().muted(),
              ],
            ),
          ),
          Status(state: model.online ? 'online' : 'offline'),
        ],
      ),
    );
    final empty = Center(
      child: SingleChildScrollView(
        child: Column(
          children: [
            const Icon(LucideIcons.listChecks, size: 36),
            const Gap(14),
            Text(filter == 0 ? '还没有任务' : '此列表暂无任务').semiBold(),
            const Gap(6),
            const Text(
              '这里显示本次连接期间的工作空间任务。',
              textAlign: TextAlign.center,
            ).small().muted(),
          ],
        ),
      ),
    );
    Widget tile(int index) {
      final item = rows[index];
      final time = DateTime.fromMillisecondsSinceEpoch(item['started'])
          .toLocal();
      final clock =
          '${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}';
      return Semantics(
        button: true,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () => model.navigate(id: item['id']),
          child: ContentPanel(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(
                  width: double.infinity,
                  child: Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    runSpacing: 4,
                    children: [
                      Status(state: item['status']),
                      Text('${item['owned'] ? '手机' : '电脑'} · $clock')
                          .small()
                          .muted(),
                    ],
                  ),
                ),
                const Gap(12),
                Text(
                  item['title'],
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ).semiBold(),
                const Gap(10),
                Row(
                  children: [
                    Expanded(
                      child: Text('已执行 ${item['steps']} 步').small().muted(),
                    ),
                    const Icon(LucideIcons.chevronRight, size: 16),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
    }

    void create() => model.navigate(compose: true);
    if (usesIOS) {
      return IOSActionList(
        primary: IOSControl(
          label: '下发任务',
          symbol: 'plus',
          prominent: true,
          onPressed: model.online ? create : null,
        ),
        secondary: IOSControl(
          label: '刷新',
          symbol: 'arrow.clockwise',
          iconOnly: true,
          onPressed: model.poll,
        ),
        children: [
          const Text(
            '任务',
            style: TextStyle(
              fontSize: 34,
              fontWeight: FontWeight.w700,
              letterSpacing: -0.6,
            ),
          ),
          const Gap(16),
          device,
          const Gap(14),
          IOSControl.filter(
            items: labels,
            selected: filter,
            onSelected: (i) => setState(() => filter = i),
          ),
          const Gap(14),
          if (rows.isEmpty)
            Padding(padding: const EdgeInsets.only(top: 56), child: empty)
          else
            for (int i = 0; i < rows.length; i++) ...[tile(i), const Gap(12)],
        ],
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        device,
        const Gap(22),
        Row(
          children: [
            const Expanded(
              child: Text(
                '任务',
                style: TextStyle(fontSize: 26, fontWeight: FontWeight.w700),
              ),
            ),
            GhostButton(
              onPressed: model.poll,
              child: const Icon(
                LucideIcons.refreshCw,
                semanticLabel: '刷新',
                size: 18,
              ),
            ),
          ],
        ),
        const Gap(12),
        Row(
          children: [
            for (final item in labels.indexed)
              Expanded(
                child: filter == item.$1
                    ? SecondaryButton(onPressed: () {}, child: Text(item.$2))
                    : GhostButton(
                        onPressed: () => setState(() => filter = item.$1),
                        child: Text(item.$2),
                      ),
              ),
          ],
        ),
        const Gap(12),

        Expanded(
          child: rows.isEmpty
              ? empty
              : ListView.separated(
                  itemCount: rows.length,
                  separatorBuilder: (_, _) => const Gap(12),
                  itemBuilder: (_, i) => tile(i),
                ),
        ),
        const Gap(12),
        SizedBox(
          height: 50,
          child: PrimaryButton(
            onPressed: model.online ? create : null,
            leading: const Icon(LucideIcons.plus),
            child: const Text('下发任务'),
          ),
        ),
      ],
    );
  }
}

class Status extends StatelessWidget {
  const Status({super.key, required this.state});
  final String state;
  @override
  Widget build(BuildContext context) {
    final (text, color) = switch (state) {
      'online' => ('已连接', const Color(0xff0a9770)),
      'running' => ('执行中', const Color(0xff3478ee)),
      'approval' => ('待批准', const Color(0xffcf8100)),
      'done' => ('已完成', const Color(0xff0a9770)),
      'failed' => ('失败', const Color(0xffdb4646)),
      'stopped' => ('已停止', const Color(0xff808088)),
      _ => ('重连中', const Color(0xffcf8100)),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 8,
          height: 8,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        ),
        const Gap(7),
        Text(text).small().medium(),
      ],
    );
  }
}

class Compose extends StatefulWidget {
  const Compose({super.key, required this.model});
  final Companion model;
  @override
  State<Compose> createState() => _ComposeState();
}

class _ComposeState extends State<Compose> {
  String text = '';
  @override
  Widget build(BuildContext context) {
    final model = widget.model;
    final content = <Widget>[
      if (!usesIOS)
        const Text(
          '下发任务',
          style: TextStyle(fontWeight: FontWeight.w700, fontSize: 26),
        ),
      if (!usesIOS) const Gap(14),
      Row(
        children: [
          const Icon(LucideIcons.folder, size: 18),
          const Gap(8),
          Expanded(child: Text(model.workspace).muted()),
        ],
      ),
      const Gap(22),
      TextField(
        scrollPadding: inputInsets(context),
        minLines: 6,
        maxLines: 12,
        maxLength: 4000,
        enabled: !model.busy,
        placeholder: const Text('描述要电脑完成的工作，例如整理项目文档并列出待办事项。'),
        onChanged: (value) => setState(() => text = value.trim()),
      ),
      const Gap(12),
      const Text('使用电脑当前的模型和工具权限。需要批准的操作会出现在任务详情中。').small().muted(),
      const Gap(24),
    ];
    final label = model.busy ? '发送中…' : '发送到电脑';
    final send = model.online && !model.busy && text.isNotEmpty
        ? () => model.send('start', text: text)
        : null;
    if (usesIOS) {
      return IOSActionList(
        primary: IOSControl(
          label: label,
          symbol: 'paperplane.fill',
          prominent: true,
          onPressed: send,
        ),
        children: content,
      );
    }
    return ListView(
      children: [
        ...content,
        SizedBox(
          height: 50,
          child: PrimaryButton(
            onPressed: send,
            leading: const Icon(LucideIcons.send),
            child: Text(label),
          ),
        ),
      ],
    );
  }
}

class Detail extends StatefulWidget {
  const Detail({super.key, required this.model, required this.task});
  final Companion model;
  final Json task;
  @override
  State<Detail> createState() => _DetailState();
}

class _DetailState extends State<Detail> {
  final instruction = TextEditingController();
  @override
  void dispose() {
    instruction.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final task = widget.task;
    final model = widget.model;
    final enabled = model.online && !model.busy;
    final approval = task['approval'] as Json?;
    final result = task['result'] as String;
    final events = (task['events'] as List).cast<Json>();
    final canControl = task['owned'] == true && active(task);
    final canGuide = canControl && task['phase'] != '正在生成结果';
    Future<void> guide() async {
      if (await model.send('guide', text: instruction.text.trim()) && mounted) {
        setState(instruction.clear);
      }
    }

    Future<void> stop() async {
      if (await confirm(
            context,
            '停止这项任务？',
            '已经执行的操作不会自动撤销。',
            '停止任务',
            destructive: true,
          ) &&
          mounted &&
          model.selected == task['id']) {
        await model.send('stop');
      }
    }

    final sendGuide = enabled && instruction.text.trim().isNotEmpty
        ? guide
        : null;
    final content = <Widget>[
      Wrap(
        alignment: WrapAlignment.spaceBetween,
        runSpacing: 4,
        children: [
          Status(state: task['status']),
          Text('已执行 ${task['steps']} 步').small().muted(),
        ],
      ),
      const Gap(14),
      Text(task['title']).large().semiBold(),
      const Gap(18),
      if (task['status'] == 'running') Text(task['phase']).muted(),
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
                          ? () async {
                              if (await confirm(
                                    context,
                                    '允许本次操作？',
                                    approval['name'],
                                    '允许本次',
                                  ) &&
                                  mounted) {
                                await model.send(
                                  'decide',
                                  approval: approval['id'],
                                  allow: true,
                                );
                              }
                            }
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
      if (events.isNotEmpty) ...[
        const Gap(20),
        const Text('最近步骤').semiBold(),
        const Gap(10),
        for (final event in events)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 7),
            child: Row(
              children: [
                Icon(switch (event['status']) {
                  'done' => LucideIcons.circleCheck,
                  'running' => LucideIcons.clock,
                  _ => LucideIcons.circleAlert,
                }, size: 17),
                const Gap(10),
                Expanded(child: Text(event['title']).small()),
              ],
            ),
          ),
      ],
      if (result.isNotEmpty) ...[
        const Gap(18),
        const Text('执行结果').semiBold(),
        const Gap(8),
        Text(result),
      ],
      if (task['owned'] == false) ...[
        const Gap(18),
        const Text('电脑端发起的任务仅显示进度。').small().muted(),
      ] else if (canGuide) ...[
        const Gap(22),
        TextField(
          controller: instruction,
          scrollPadding: inputInsets(context),
          minLines: 2,
          maxLines: 6,
          maxLength: 4000,
          enabled: enabled,
          placeholder: const Text('补充要求或调整任务方向'),
          onChanged: (_) => setState(() {}),
        ),
      ],
    ];
    if (usesIOS) {
      return IOSActionList(
        primary: canGuide
            ? IOSControl(
                label: '发送补充要求',
                symbol: 'paperplane.fill',
                prominent: true,
                onPressed: sendGuide,
              )
            : null,
        secondary: canControl
            ? IOSControl(
                label: '停止任务',
                symbol: 'stop.fill',
                iconOnly: true,
                destructive: true,
                onPressed: enabled ? stop : null,
              )
            : null,
        children: content,
      );
    }
    return ListView(
      children: [
        ...content,
        if (canGuide) ...[
          const Gap(10),
          OutlineButton(onPressed: sendGuide, child: const Text('发送补充要求')),
        ],
        if (canControl) ...[
          const Gap(12),
          DestructiveButton(
            onPressed: enabled ? stop : null,
            child: const Text('停止任务'),
          ),
        ],
      ],
    );
  }
}
