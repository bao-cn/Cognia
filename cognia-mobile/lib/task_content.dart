part of 'tasks.dart';

Future<void> _openWeb(String? url) async {
  final uri = Uri.tryParse(url ?? '');
  if (uri != null &&
      ['https', 'http'].contains(uri.scheme) &&
      uri.host.isNotEmpty) {
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }
}

class _FileCard extends StatefulWidget {
  const _FileCard({super.key, required this.model, required this.card});
  final Companion model;
  final Json card;
  @override
  State<_FileCard> createState() => _FileCardState();
}

class _FileCardState extends State<_FileCard> {
  Uint8List? preview;
  bool loading = false;
  String? error;
  Future<void> open() async {
    final card = widget.card;
    final id = card['id'];
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final data = preview ?? await widget.model.download(id);
      if (!mounted || widget.card['id'] != id) return;
      if (data == null) throw Exception();
      if (card['image'] == true) {
        setState(() {
          preview = data;
          loading = false;
        });
        await showGeneralDialog<void>(
          context: context,
          barrierDismissible: true,
          barrierLabel: '关闭图片',
          pageBuilder: (context, _, _) => ColoredBox(
            color: const Color(0xff000000),
            child: SafeArea(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  InteractiveViewer(
                    maxScale: 6,
                    child: Image.memory(
                      data,
                      cacheWidth: 2048,
                      fit: BoxFit.contain,
                      errorBuilder: (_, _, _) => const Center(
                        child: Text(
                          '无法预览图片',
                          style: TextStyle(color: Color(0xffffffff)),
                        ),
                      ),
                    ),
                  ),
                  Align(
                    alignment: Alignment.topRight,
                    child: _icon(
                      '关闭图片',
                      LucideIcons.x,
                      () => Navigator.pop(context),
                      color: const Color(0xffffffff),
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      } else {
        final name = (card['name'] as String).replaceAll(
          RegExp(r'[/\\:\x00-\x1f]'),
          '_',
        );
        final safe = RegExp(
          r'\.(txt|md|pdf|docx?|xlsx?|pptx?|csv|json|markdown)$',
          caseSensitive: false,
        ).hasMatch(name);
        final dir = await (await getTemporaryDirectory()).createTemp('cognia-');
        final file = await File('${dir.path}/$name${safe ? '' : '.txt'}')
            .writeAsBytes(data);
        final result = await OpenFilex.open(file.path);
        if (result.type != ResultType.done) throw Exception();
      }
    } catch (_) {
      if (mounted) setState(() => error = '无法打开，请检查连接或文件查看器。');
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  @override
  void didUpdateWidget(_FileCard old) {
    super.didUpdateWidget(old);
    if (old.card['id'] != widget.card['id']) {
      preview = null;
      error = null;
      loading = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final image = widget.card['image'] == true;
    final size = widget.card['size'];
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: _button(
        padding: const EdgeInsets.all(12),
        borderRadius: BorderRadius.circular(16),
        color: Theme.of(context).colorScheme.foreground.withValues(alpha: .07),
        onPressed: loading ? null : open,
        child: Row(
          children: [
            if (preview != null)
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Image.memory(
                  preview!,
                  width: 48,
                  height: 48,
                  fit: BoxFit.cover,
                  cacheWidth: 120,
                  errorBuilder: (_, _, _) => const Icon(LucideIcons.image),
                ),
              )
            else
              Icon(image ? LucideIcons.image : LucideIcons.fileText, size: 22),
            const Gap(12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    widget.card['name'],
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ).small().semiBold(),
                  Text(
                    error ??
                        (loading
                            ? '正在接收…'
                            : [
                                image ? '预览图片' : '打开文件',
                                if (size is num) '${(size / 1024).ceil()} KB',
                              ].join(' · ')),
                  ).xSmall().muted(),
                ],
              ),
            ),
            const Icon(LucideIcons.chevronRight, size: 16),
          ],
        ),
      ),
    );
  }
}

class _MessageContent extends StatelessWidget {
  const _MessageContent(this.model, this.text, this.user, this.data);
  final Companion model;
  final String text;
  final bool user;
  final Json data;
  static const body = TextStyle(fontSize: 16, height: 1.55);
  static final fences = RegExp(
    r'^```([^\n]*)\n([\s\S]*?)(?:^```[ \t]*$|(?!.|[\s\S]))',
    multiLine: true,
  );
  static final markers = RegExp(r'`[^`\n]*`|\[(\d+)\](?!\()');

  @override
  Widget build(BuildContext context) {
    final sources = {
      for (final c in (data['citations'] as List? ?? []).cast<Json>())
        '${c['index']}': c,
    };
    void cite(Json source) {
      _panel<void>(
        context,
        (context) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(source['title']).semiBold(),
            const Gap(12),
            if (source['snippet'] != null) Text(source['snippet'], style: body),
            if (source['url'] != null)
              GhostButton(
                onPressed: () => _openWeb(source['url']),
                child: const Text('查看原文'),
              ),
          ],
        ),
        sheet: true,
      );
    }

    Widget markdown(String value) {
      if (!value.contains(RegExp(r'[\n*#`~|_\[>!]'))) {
        return Text(value, style: body);
      }
      final linked = value.replaceAllMapped(
        markers,
        (m) => sources.containsKey(m[1])
            ? '[【${m[1]}】](cognia-cite:${m[1]})'
            : m[0]!,
      );
      final fg = Theme.of(context).colorScheme.foreground;
      return MarkdownBody(
        data: linked,
        styleSheet: MarkdownStyleSheet(
          p: body.copyWith(color: fg),
          tableBody: body.copyWith(color: fg, fontSize: 14),
          a: TextStyle(
            color: dark(context)
                ? const Color(0xff84baff)
                : const Color(0xff0561bf),
          ),
          code: TextStyle(
            color: fg,
            fontFamily: 'monospace',
            backgroundColor: fg.withValues(alpha: .09),
          ),
          blockSpacing: 12,
        ),
        imageBuilder: (uri, title, alt) => GhostButton(
          onPressed: () => _openWeb(uri.toString()),
          child: Text(alt?.isNotEmpty == true ? alt! : '查看图片'),
        ),
        onTapLink: (_, href, _) {
          if (href == null) return;
          final source = sources[href.replaceFirst('cognia-cite:', '')];
          if (href.startsWith('cognia-cite:') && source != null) {
            cite(source);
          } else {
            _openWeb(href);
          }
        },
      );
    }

    Widget code(String language, String content) {
      final view = HighlightView(
        content,
        language: language.isEmpty ? 'plaintext' : language,
        theme: dark(context) ? vs2015Theme : githubTheme,
        padding: const EdgeInsets.all(12),
        textStyle: const TextStyle(fontSize: 13, height: 1.5),
      );
      return Container(
        margin: const EdgeInsets.symmetric(vertical: 10),
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.foreground
              .withValues(alpha: .06),
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Gap(12),
                Expanded(
                  child: Text(
                    language,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ).small().muted(),
                ),
                _icon(
                  '复制代码',
                  LucideIcons.copy,
                  () => Clipboard.setData(ClipboardData(text: content)),
                ),
              ],
            ),
            model.wrapCode
                ? view
                : SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: view,
                  ),
          ],
        ),
      );
    }

    final parts = <Widget>[];
    if (user) {
      parts.add(
        GestureDetector(
          onLongPress: () => Clipboard.setData(ClipboardData(text: text)),
          child: Text(text, style: body),
        ),
      );
    } else {
      var offset = 0;
      for (final m in fences.allMatches(text)) {
        final before = text.substring(offset, m.start).trim();
        if (before.isNotEmpty) parts.add(markdown(before));
        parts.add(
          code(m[1]!.trim().split(' ').first.toLowerCase(), m[2]!.trimRight()),
        );
        offset = m.end;
      }
      if (offset < text.length) {
        parts.add(markdown(text.substring(offset).trim()));
      }
    }
    final info = data['context'];
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: user
          ? CrossAxisAlignment.start
          : CrossAxisAlignment.stretch,
      children: [
        ...parts,
        for (final card in data['files'] ?? [])
          _FileCard(key: ValueKey(card['id']), model: model, card: card),
        for (final source in sources.values)
          _button(
            onPressed: () => cite(source),
            alignment: Alignment.centerLeft,
            child: Row(
              children: [
                const Icon(LucideIcons.bookOpen, size: 16),
                const Gap(8),
                Expanded(
                  child: Text(
                    '[${source['index']}] ${source['title']}${source['page'] != null ? ' · 第 ${source['page']} 页' : ''}',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ).small().muted(),
                ),
                const Icon(LucideIcons.chevronRight, size: 14),
              ],
            ),
          ),
        if (!user && data['status'] != 'running')
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              _icon(
                '复制回答',
                LucideIcons.copy,
                () => Clipboard.setData(ClipboardData(text: text)),
              ),
              if (data['messageId'] != null && model.canRead)
                for (final good in [true, false])
                  _icon(
                    good ? '有帮助' : '没有帮助',
                    good ? LucideIcons.thumbsUp : LucideIcons.thumbsDown,
                    () => model.command({
                      'action': 'feedback',
                      'id': '${data['messageId']}',
                      'value': good ? 'LIKE' : 'DISLIKE',
                    }),
                  ),
              if (model.showContext && info != null)
                Text('${info['usedTokens']} / ${info['maxTokens']} tokens')
                    .xSmall()
                    .muted(),
            ],
          ),
      ],
    );
  }
}
