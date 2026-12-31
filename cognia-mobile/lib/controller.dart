import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'link.dart';

/// The computer owns task state. Only a confirmed device credential survives a
/// phone restart. Never cache prompts, results, QR tickets or approval details.
class Companion extends ChangeNotifier {
  static const _storage = FlutterSecureStorage();
  static const _key = 'cognia.desktop.v1';
  DesktopLink? link;
  List<Json> tasks = [];
  String workspace = '';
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
        if (device.expires > DateTime.now().millisecondsSinceEpoch) {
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
    _timer?.cancel();
    if (!value) unawaited(poll());
  }

  Future<void> pair(Pairing qr) async {
    if (busy || link != null) return;
    busy = true;
    error = null;
    _emit();
    try {
      link = await DesktopLink.pair(qr);
    } catch (e) {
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
    busy = true;
    _timer?.cancel();
    _pendingText = _pendingId = selected = null;
    online = creating = false;
    error = reason;
    workspace = '';
    tasks = [];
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
    if (!_disposed && !_paused && link != null) {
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
    if (device == null || _disposed || _paused) return;
    if (_polling || busy) {
      _schedule();
      return;
    }
    _polling = true;
    final viewed = selected;
    try {
      final data = await device.request('/state');
      if (device != link) return;
      if (data['pending'] == true) {
        error = null;
        return;
      }
      workspace = data['workspace'] as String;
      tasks = (data['tasks'] as List).cast<Json>();
      if (viewed != null &&
          selected == viewed &&
          !tasks.any((t) => t['id'] == selected) &&
          !busy) {
        selected = null;
      }
      if (!online) error = null;
      online = true;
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
      if (link != device) return;
      if (e is LinkFailure && e.expired ||
          device.expires > 0 &&
              device.expires < DateTime.now().millisecondsSinceEpoch) {
        await disconnect(revoke: false, reason: '电脑授权已结束，请重新扫码。');
      } else {
        online = false;
        error = '暂时无法连接电脑，正在重试。请确认桌面端和后端在线。';
      }
    } finally {
      _polling = false;
      _emit();
      _schedule();
    }
  }

  void navigate({String? id, bool compose = false}) {
    creating = compose;
    if (!compose) _pendingText = _pendingId = null;
    selected = id;
    if (online) error = null;
    _emit();
  }

  Future<bool> send(
    String action, {
    String? text,
    String? approval,
    bool? allow,
  }) async {
    final device = link;
    if (!online || busy || device == null) return false;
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
        'text': ?text,
        'approval': ?approval,
        'allow': ?allow,
      });
      if (link != device) return false;
      if (action == 'start') navigate(id: id);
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
    _timer?.cancel();
    link?.close();
    super.dispose();
  }
}
