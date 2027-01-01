import 'dart:async';
import 'dart:convert';

import 'dart:math';
import 'dart:typed_data' show BytesBuilder;

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'link.dart';

/// The computer owns task state. Only a confirmed device credential survives a
/// phone restart. Never cache prompts, results, QR tickets or approval details.
class Companion extends ChangeNotifier {
  static const _storage = FlutterSecureStorage();
  Companion({this.slot = 0});
  final int slot;
  String get _key =>
      slot == 0 ? 'cognia.desktop.v1' : 'cognia.desktop.v1.$slot';
  StreamSubscription<Json>? _events;
  int _sequence = 0;
  String? _epoch, _stream;
  void _stopEvents() {
    _events?.cancel();
    _events = null;
    _stream = null;
  }

  String? modelId, effort;
  String mode = 'ask', ceiling = 'ask';
  bool webSearch = false, webAvailable = false, research = true;
  List<Json> models = [];
  Json? get currentModel =>
      models.where((m) => m['id'] == modelId).firstOrNull ?? models.firstOrNull;
  final uploads = <Json>[];
  final channels = <String, String>{}, skills = <String, String>{};
  bool customChannels = false;
  int _pairGeneration = 0;
  Future<void> cancelPairing() async {
    _pairGeneration++;
    if (link != null) await disconnect();
  }

  double? transfer;
  bool suspended = false, offline = false;
  void refreshView() => _emit();

  void _listen(DesktopLink device, String? capability) {
    if (capability == null ||
        _events != null ||
        _paused ||
        suspended ||
        _disposed) {
      return;
    }
    _stream = capability;
    _events = device
        .events(capability)
        .listen(
          (event) {
            if (_disposed || device != link || event['seq'] <= _sequence) {
              return;
            }
            _sequence = event['seq'];
            final update = event['update'] as Json;
            if (update['id'] == selected &&
                focused != null &&
                !['done', 'failed', 'stopped'].contains(focused!['status'])) {
              focused!.addAll({...update}..removeWhere((k, v) => v == null));
              _emit();
            }
          },
          onError: (Object e) {
            _events = null;
          },
          onDone: () {
            _events = null;
          },
          cancelOnError: true,
        );
  }

  void suspend(bool value) {
    suspended = value;
    if (value) {
      online = false;
      _timer?.cancel();
      _events?.cancel();
      _events = null;
    } else {
      unawaited(poll());
    }
    _emit();
  }

  Future<Json?> command(Json body) async {
    final device = link;
    if (!online || device == null) return null;
    try {
      final r = await device.request('/command', body);
      return device == link ? r : null;
    } catch (e) {
      if (device == link) {
        error = e is LinkFailure ? e.message : '操作失败，请检查连接后重试';
        _emit();
      }
      return null;
    }
  }

  Future<void> upload(String name, Uint8List bytes) async {
    if (uploads.length >= 6 || bytes.isEmpty || bytes.length > 10485760) {
      error = '最多 6 个附件，每个不超过 10 MB。';
      _emit();
      return;
    }
    if (busy || !online) return;
    final device = link;
    final id = taskId();
    final target = selected;
    busy = true;
    error = null;
    transfer = 0;
    _emit();
    try {
      for (int start = 0; start < bytes.length;) {
        final end = min(start + 192 * 1024, bytes.length);
        final r = await command({
          'action': 'upload',
          'id': id,
          'name': name,
          'offset': start,
          'data': base64.encode(Uint8List.sublistView(bytes, start, end)),
          'last': end == bytes.length,
        });
        if (device != link || target != selected || r?['offset'] != end) return;
        start = end;
        transfer = start / bytes.length;
        _emit();
      }
      uploads.add({'id': id, 'name': name});
    } finally {
      transfer = null;
      busy = false;
      _emit();
    }
  }

  Future<Uint8List?> download(String id) async {
    final device = link;
    final buf = BytesBuilder(copy: false);
    do {
      final chunk = await command({
        'action': 'file',
        'id': id,
        'offset': buf.length,
      });
      if (chunk == null || device != link || chunk['size'] > 67108864) {
        return null;
      }
      final bytes = base64.decode(chunk['data']);
      if (bytes.isEmpty || buf.length + bytes.length > chunk['size']) {
        return null;
      }
      buf.add(bytes);
      if (buf.length == chunk['size']) return buf.takeBytes();
    } while (buf.length < 67108864);
    return null;
  }

  Future<void> setMode(String value) async {
    final task = focused;
    if (task != null &&
        task['owned'] == true &&
        ['running', 'approval'].contains(task['status'])) {
      if (await command({'action': 'mode', 'id': task['id'], 'mode': value}) ==
          null) {
        return;
      }
    }
    if (task != null && task['owned'] == true) task['mode'] = value;
    mode = value;
    _emit();
  }

  DesktopLink? link;
  List<Json> library = [];
  final _offset = <bool, int>{};
  final _more = <bool, bool>{};
  bool hasMore(bool archived) => _more[archived] ?? false;
  bool byTime = false,
      recentFirst = false,
      hideKeyboard = true,
      showContext = false,
      wrapCode = false,
      canRead = false;
  Future<void> preferences() async {
    final prefs = SharedPreferencesAsync();
    byTime = await prefs.getBool('byTime') ?? false;
    recentFirst = await prefs.getBool('recentFirst') ?? false;
    hideKeyboard = await prefs.getBool('hideKeyboard') ?? true;
    showContext = await prefs.getBool('showContext') ?? false;
    wrapCode = await prefs.getBool('wrapCode') ?? false;
    _emit();
  }

  Future<void> loadLibrary({bool archived = false, bool append = false}) async {
    if (!canRead || !online) return;
    final offset = append ? _offset[archived] ?? 0 : 0;
    final page = await command({
      'action': 'library',
      'offset': offset,
      'archived': archived,
    });
    if (page == null || page['conversations'] is! List) return;
    if (!append) library.removeWhere((c) => c['archived'] == archived);
    library.addAll((page['conversations'] as List).cast<Json>());
    _offset[archived] = offset + 30;
    _more[archived] = page['more'] == true;
    _emit();
  }

  Future<void> manage(
    String action,
    Json c,
    bool value, {
    String? title,
  }) async {
    final cid = c['conversationId'] ?? c['id'];
    if (await command({
          'action': action,
          'workspaceId': c['workspaceId'],
          'conversationId': cid,
          'value': value,
          'text': ?title,
        }) ==
        null) {
      return;
    }
    for (final item in [...tasks, ...conversations, ...library, ?history]) {
      if ((item['conversationId'] ?? item['id']) == cid) {
        if (title != null) item['title'] = title;
        if (action == 'pin') item['pinned'] = value;
        if (action == 'archive') item['archived'] = value;
      }
    }
    pages.clear();
    more.clear();
    if (action == 'archive') navigate();
    await loadLibrary();
    if (action == 'archive') await loadLibrary(archived: true);
    await poll();
  }

  List<Json> tasks = [], conversations = [];
  final pages = <String, List<Json>>{};
  final more = <String, bool>{};
  Json? history;
  Json? get focused =>
      history ?? tasks.where((t) => t['id'] == selected).firstOrNull;
  String workspace = '';
  List<Json> workspaces = [];
  String? workspaceId, targetWorkspaceId;
  String? get targetName => targetWorkspaceId == null
      ? workspace
      : workspaces
            .where((s) => s['id'] == targetWorkspaceId)
            .firstOrNull?['name'];
  String? error;
  String? selected;
  String? _pendingId;
  String? _pendingText;
  bool busy = false, loading = true, online = false, creating = false;
  bool _paused = false, _polling = false, _disposed = false;
  Timer? _timer;

  void _emit() {
    if (!_disposed) notifyListeners();
  }

  Future<void> restore() async {
    try {
      final saved = await _storage.read(key: _key);
      if (saved != null) {
        final device = DesktopLink.restore(saved);
        if (device.remember ||
            device.expires > DateTime.now().millisecondsSinceEpoch) {
          link = device;
        } else {
          await _storage.delete(key: _key);
        }
      }
    } catch (_) {
      error = '无法恢复设备连接，请重新扫码。';
    }
    loading = false;
    _emit();
    await poll();
  }

  void pause(bool value) {
    _paused = value;
    if (value) {
      _events?.cancel();
      _events = null;
    }
    _timer?.cancel();
    if (!value) unawaited(poll());
  }

  Future<void> pair(Pairing qr) async {
    if (busy || link != null) return;
    busy = true;
    error = null;
    _emit();
    final generation = ++_pairGeneration;
    try {
      final result = await DesktopLink.pair(qr);
      if (_disposed || _pairGeneration != generation) {
        try {
          await result.request('/disconnect');
        } finally {
          result.close();
        }
        return;
      }
      link = result;
    } catch (e) {
      if (_pairGeneration != generation) return;
      error = e is LinkFailure
          ? e.message
          : qr.address.lan
          ? '当前为局域网模式，断开 Wi-Fi 将无法使用。请检查网络与防火墙。'
          : '无法连接公网后端，请检查网络和服务器。';
    } finally {
      busy = false;
      _emit();
    }
    await poll();
  }

  Future<void> disconnect({bool revoke = true, String? reason}) async {
    final device = link;
    link = null;
    _stopEvents();
    _epoch = null;
    _sequence = 0;
    models = [];
    modelId = effort = null;
    mode = ceiling = 'ask';
    webSearch = webAvailable = false;
    research = true;
    uploads.clear();
    skills.clear();
    channels.clear();
    customChannels = false;
    suspended = offline = false;
    busy = true;
    _timer?.cancel();
    _pendingText = _pendingId = selected = null;
    online = creating = false;
    error = reason;
    workspace = '';
    workspaces = [];
    targetWorkspaceId = workspaceId = null;
    tasks = [];
    library.clear();
    _offset.clear();
    _more.clear();
    canRead = false;
    conversations = [];
    pages.clear();
    more.clear();
    history = null;
    _emit();
    try {
      if (revoke && device != null) {
        await device.request('/disconnect').timeout(const Duration(seconds: 4));
      }
    } catch (_) {
      error = '已从手机移除连接，电脑暂时离线。请在电脑端断开授权。';
    } finally {
      device?.close();
      try {
        await _storage.delete(key: _key);
      } catch (_) {
        error = '请在电脑端断开授权。';
      }
      busy = false;
      _emit();
    }
  }

  void _schedule() {
    _timer?.cancel();
    if (!_disposed && !_paused && !suspended && link != null) {
      _timer = Timer(
        Duration(
          seconds: link!.code != null
              ? 1
              : online
              ? 2
              : 5,
        ),
        poll,
      );
    }
  }

  Future<void> poll() async {
    final device = link;
    if (device == null || _disposed || _paused || suspended) return;
    if (_polling || busy) {
      _schedule();
      return;
    }
    _polling = true;
    final viewed = selected;
    try {
      final data = await device.request('/state', {'focus': ?viewed});
      if (device != link || suspended || _disposed || _paused) return;
      if (viewed != selected) {
        scheduleMicrotask(poll);
        return;
      }
      if (data['pending'] == true) {
        error = null;
        return;
      }
      models = (data['models'] as List?)?.cast<Json>() ?? [];
      if (!models.any((m) => m['id'] == modelId)) {
        modelId = data['defaultModel'];
        effort = null;
      }
      ceiling = data['ceiling'] ?? 'ask';
      if (ceiling == 'ask' || mode == 'full' && ceiling != 'full') mode = 'ask';
      webAvailable = data['webSearch'] == true;
      final seq = data['seq'] as int? ?? 0;
      final restarted = _epoch != null && _epoch != device.epoch;
      if (_epoch != device.epoch) {
        _sequence = 0;
        if (_epoch != null) {
          uploads.clear();
          pages.clear();
          more.clear();
        }
        _epoch = device.epoch;
      }
      if (_stream != data['stream']) _stopEvents();
      final previous = focused;
      _listen(device, data['stream']);
      workspace = data['workspace'] as String;
      workspaceId = data['workspaceId'] as String?;
      workspaces = (data['workspaces'] as List?)?.cast<Json>() ?? [];
      tasks = (data['tasks'] as List).cast<Json>().toList();
      if (seq < _sequence &&
          previous != null &&
          previous['id'] == viewed &&
          viewed == selected &&
          focused != null &&
          previous['result'] != null) {
        focused!['result'] = previous['result'];
      }
      _sequence = max(_sequence, seq);
      conversations = (data['conversations'] as List?)?.cast<Json>() ?? [];
      bool hidden(String id) =>
          data['canRead'] != true || !workspaces.any((s) => s['id'] == id);
      final justConnected = restarted || !canRead || !online;
      canRead = data['canRead'] == true;
      library.removeWhere((c) => hidden(c['workspaceId']));
      pages.removeWhere((id, _) => hidden(id));
      more.removeWhere((id, _) => hidden(id));
      if (history != null && hidden(history!['workspaceId'])) {
        history = null;
        selected = null;
      }
      if (viewed != null && selected == viewed && focused == null && !busy) {
        selected = null;
      }
      if (!online) error = null;
      online = true;
      offline = false;
      if (justConnected && canRead) unawaited(loadLibrary());
      if (device.code != null) {
        device.code = null;
        device.expires = data['expires'] as int;
        try {
          await _storage.write(key: _key, value: device.encode());
        } catch (_) {
          error = '当前连接仅本次有效，请勿关闭应用。';
        }
      }
    } catch (e) {
      if (link != device || suspended || _disposed || _paused) return;
      if (e is LinkFailure && e.expired ||
          !device.remember &&
              device.expires > 0 &&
              device.expires < DateTime.now().millisecondsSinceEpoch) {
        await disconnect(revoke: false, reason: '电脑授权已结束，请重新扫码。');
      } else {
        online = false;
        _stopEvents();
        if (device.code == null) {
          offline = true;
          error = null;
          device.nextAddress();
        } else {
          error = e is LinkFailure ? e.message : '正在等待电脑回复。';
        }
      }
    } finally {
      _polling = false;
      _emit();
      _schedule();
    }
  }

  void navigate({String? id, bool compose = false}) {
    // Keep the destination fixed if the desktop switches projects mid-draft.
    if (compose && !creating) {
      targetWorkspaceId = workspaceId;
      _pendingText = _pendingId = null;
    }
    if (!compose) targetWorkspaceId = null;
    if (selected != id || !compose) {
      uploads.clear();
      skills.clear();
      channels.clear();
      customChannels = false;
    }
    history = null;
    creating = compose;
    if (!compose) _pendingText = _pendingId = null;
    selected = id;
    if (online) error = null;
    _emit();
  }

  void chooseWorkspace(String id) {
    if (busy ||
        !creating ||
        targetWorkspaceId == id ||
        !workspaces.any((s) => s['id'] == id)) {
      return;
    }
    targetWorkspaceId = id;
    _pendingText = _pendingId = null;
    error = null;
    _emit();
  }

  Future<void> browse(Json space, [Json? conversation]) async {
    final device = link;
    if (busy || device == null || !online) return;
    busy = true;
    error = null;
    _emit();
    final String workspaceId = space['id'];
    final offset = pages[workspaceId]?.length ?? 0;
    final previous = selected;
    try {
      final data = await device.request('/command', {
        'action': conversation == null ? 'list' : 'history',
        'workspaceId': workspaceId,
        if (conversation == null) 'offset': offset,
        if (conversation != null) 'conversationId': conversation['id'],
      });
      if (link != device ||
          previous != selected ||
          !workspaces.any((s) => s['id'] == workspaceId)) {
        return;
      }
      if (conversation == null) {
        (pages[workspaceId] ??= []).addAll(
          (data['conversations'] as List).cast<Json>(),
        );
        more[workspaceId] = data['more'] == true;
      } else {
        navigate(id: 'chat-${conversation['id']}');
        history = {
          'id': selected,
          'workspace': space['name'],
          'workspaceId': workspaceId,
          'conversationId': conversation['id'],
          'title': conversation['title'],
          'messages': data['messages'],
          'pinned': data['pinned'] ?? conversation['pinned'] ?? false,
          'status': 'history',
        };
      }
    } catch (e) {
      if (link == device) error = e is LinkFailure ? e.message : '无法加载对话，请重试。';
    } finally {
      if (link == device) {
        busy = false;
        _emit();
      }
    }
  }

  Future<bool> send(
    String action, {
    String? text,
    String? approval,
    bool? allow,
  }) async {
    final device = link;
    if (!online || busy || device == null) return false;
    final thread = focused;
    final startingFrom = selected;
    final destination =
        thread?['workspaceId'] ?? targetWorkspaceId ?? workspaceId;
    if (action == 'start' &&
        (targetName == null ||
            (thread != null && thread['conversationId'] == null))) {
      return false;
    }
    busy = true;
    error = null;
    _emit();
    // Reuse the same id when a lost response leaves delivery uncertain.
    if (action == 'start' && text != _pendingText) {
      _pendingText = text;
      _pendingId = taskId();
    }
    final id = action == 'start' ? _pendingId : selected;
    try {
      await device.request('/command', {
        'action': action,
        'id': id,
        if (action == 'start') ...{
          'model': ?currentModel?['id'],
          'effort': ?effort,
          'mode': mode,
          'webSearch': webAvailable && webSearch,
          'research': research,
          if (customChannels) 'channels': channels.keys.toList(),
          if (skills.isNotEmpty) 'skills': skills.keys.toList(),
          'files': uploads.map((a) => a['id']).toList(),
        },
        if (action == 'start' && destination != null)
          'workspaceId': destination,
        if (action == 'start' && thread != null)
          'conversationId': thread['conversationId'],
        'text': ?text,
        'approval': ?approval,
        'allow': ?allow,
      });
      if (link != device) return false;
      if (action == 'start' && selected == startingFrom) {
        if (!tasks.any((t) => t['id'] == id)) {
          tasks.insert(0, {
            'id': id,
            'title': text,
            'owned': true,
            'status': 'running',
            'workspaceId': destination,
            'workspace': thread?['workspace'] ?? targetName,
            'phase': '正在同步…',
            'mode': mode,
            'steps': 0,
            'started': DateTime.now().millisecondsSinceEpoch,
          });
        }
        navigate(id: id);
      }
    } catch (e) {
      if (link == device) {
        error = e is LinkFailure ? e.message : '未收到电脑确认，请查看进度后重试。';
      }
      return false;
    } finally {
      if (link == device) {
        busy = false;
        _emit();
        await poll();
      }
    }
    return true;
  }

  @override
  void dispose() {
    _disposed = true;
    _events?.cancel();
    _timer?.cancel();
    link?.close();
    super.dispose();
  }
}
