import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:cryptography/cryptography.dart';

typedef Json = Map<String, dynamic>;

class LinkFailure implements Exception {
  const LinkFailure(this.message, {this.expired = false});
  final String message;
  final bool expired;
  @override
  String toString() => message;
}

String taskId() {
  final random = Random.secure();
  return List.generate(
    16,
    (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
  ).join();
}

class DesktopAddress {
  const DesktopAddress(this.api, this.room, this.key);
  final Uri api;
  final String room;
  final String key;

  static bool _local(String host) {
    final ip = InternetAddress.tryParse(host);
    if (ip == null) return host.endsWith('.local');
    final b = ip.rawAddress;
    return ip.type == InternetAddressType.IPv4 &&
        (b[0] == 10 ||
            b[0] == 100 && b[1] >= 64 && b[1] <= 127 ||
            b[0] == 172 && b[1] >= 16 && b[1] <= 31 ||
            b[0] == 192 && b[1] == 168);
  }

  bool get lan => _local(api.host);

  factory DesktopAddress.parse(Json data) {
    final raw = data['api'];
    final uri = raw is String ? Uri.tryParse(raw) : null;
    if (uri == null ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty ||
        uri.hasQuery ||
        uri.hasFragment ||
        uri.port < 1 ||
        uri.port > 65535 ||
        uri.host == 'localhost' ||
        uri.host == '0.0.0.0' ||
        InternetAddress.tryParse(uri.host)?.isLoopback == true ||
        !(uri.scheme == 'https' || uri.scheme == 'http' && _local(uri.host))) {
      throw const FormatException('无效的后端地址');
    }
    return DesktopAddress(uri, _secret(data['room']), _secret(data['key']));
  }
}

String _secret(dynamic value) {
  if (value is! String || !RegExp(r'^[A-Za-z0-9_-]{43}$').hasMatch(value)) {
    throw const FormatException('无效的连接凭据');
  }
  return value;
}

class Pairing {
  const Pairing(this.address, this.ticket, [this.candidates = const []]);
  final List<DesktopAddress> candidates;
  final DesktopAddress address;
  final String ticket;
  factory Pairing.decode(String input) {
    if (input.length > 1024) throw const FormatException();
    final data = jsonDecode(input);
    if (data is! Json || data['cognia'] != 2) throw const FormatException();
    final primary = DesktopAddress.parse(data);
    final choices = <DesktopAddress>[primary];
    if (primary.lan && data['hosts'] is List) {
      for (final host in (data['hosts'] as List).take(12)) {
        if (host is! String ||
            host == primary.api.host ||
            InternetAddress.tryParse(host)?.type != InternetAddressType.IPv4 ||
            !DesktopAddress._local(host) ||
            choices.any((a) => a.api.host == host)) {
          continue;
        }
        choices.add(
          DesktopAddress(
            primary.api.replace(host: host),
            primary.room,
            primary.key,
          ),
        );
      }
    }
    return Pairing(primary, _secret(data['ticket']), choices);
  }
}

class DesktopLink {
  DesktopLink(this.address, this._token, this.name) {
    if (address.lan) _client.findProxy = (_) => 'DIRECT';
  }
  DesktopAddress address;
  List<String> _hosts = const [];
  bool remember = false;
  String? epoch;
  String _token;

  void nextAddress() {
    if (_hosts.length < 2) return;
    final next = (_hosts.indexOf(address.api.host) + 1) % _hosts.length;
    address = DesktopAddress(
      address.api.replace(host: _hosts[next]),
      address.room,
      address.key,
    );
  }

  String name;
  String? code;
  int expires = 0;

  static Future<DesktopLink> pair(Pairing pairing) async {
    var address = pairing.address;
    if (pairing.candidates.length > 1) {
      final winner = Completer<DesktopAddress>();
      final probes = <DesktopLink>[];
      int left = pairing.candidates.length;
      Future<void> check(DesktopAddress candidate, int order) async {
        await Future<void>.delayed(Duration(milliseconds: order * 100));
        if (winner.isCompleted) return;
        final test = DesktopLink(candidate, pairing.ticket, '');
        probes.add(test);
        try {
          final reply = await test
              .request('/probe')
              .timeout(const Duration(seconds: 5));
          if (reply['reachable'] == true && !winner.isCompleted) {
            winner.complete(candidate);
          }
        } catch (_) {
          // The first authenticated reply wins. A failed interface is not fatal.
        } finally {
          test.close();
          if (--left == 0 && !winner.isCompleted) {
            winner.completeError(
              const LinkFailure('所有网络地址均未握手成功。请刷新电脑二维码，检查同一局域网和防火墙。'),
            );
          }
        }
      }

      for (final (index, item) in pairing.candidates.indexed) {
        unawaited(check(item, index));
      }
      try {
        address = await winner.future;
      } finally {
        for (final p in probes) {
          p.close();
        }
      }
    }
    final link = DesktopLink(address, pairing.ticket, '');
    try {
      final data = await link.request('/pair', {
        'remember': true,
        'device': Platform.isIOS ? 'iOS' : 'Android',
      });
      link._token = _secret(data['token']);
      link.epoch = data['epoch'];
      if (address.lan) {
        link._hosts = {
          address.api.host,
          ...pairing.candidates.where((a) => a.lan).map((a) => a.api.host),
        }.toList();
      }
      link.name = data['computer'] as String;
      link.code = data['code'] as String;
      link.expires = DateTime.now().millisecondsSinceEpoch + 60000;
      return link;
    } catch (_) {
      link.close();
      rethrow;
    }
  }

  factory DesktopLink.restore(String saved) {
    final data = jsonDecode(saved) as Json;
    final address = DesktopAddress.parse(data);
    final hosts =
        (data['hosts'] as List?)?.whereType<String>().take(12) ??
        const <String>[];
    return DesktopLink(address, _secret(data['token']), data['name'] as String)
      ..expires = data['expires'] as int
      ..remember = data['remember'] == true
      .._hosts = address.lan
          ? {address.api.host, ...hosts.where(DesktopAddress._local)}.toList()
          : const [];
  }

  String encode() => jsonEncode({
    'api': address.api.toString(),
    'room': address.room,
    'key': address.key,
    'token': _token,
    'name': name,
    'expires': expires,
    'remember': remember,
    if (_hosts.length > 1) 'hosts': _hosts,
  });

  final _cipher = AesGcm.with256bits();
  late final _key = SecretKey(
    base64Url.decode(base64Url.normalize(address.key)),
  );
  final HttpClient _client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 6);

  Future<Json> request(String path, [Json body = const {}]) async {
    try {
      return await _exchange(path, body);
    } on HandshakeException {
      throw LinkFailure('无法验证 ${address.api.authority} 的 HTTPS 证书。');
    } on TimeoutException {
      throw LinkFailure('连接 ${address.api.authority} 超时。请检查网络及桌面端是否在线。');
    } on SocketException {
      throw LinkFailure(
        address.lan
            ? '无法访问 ${address.api.authority}。请连接同一 Wi-Fi，允许局域网访问，并检查防火墙和无线设备隔离。'
            : '无法访问 ${address.api.authority}。请检查网络和后端地址。',
      );
    }
  }

  Future<Json> _exchange(String path, Json body) async {
    final api = address.api.toString().replaceFirst(RegExp(r'/+$'), '');
    final uri = Uri.parse('$api/mobile/call');
    final box = await _cipher.encrypt(
      utf8.encode(
        jsonEncode({
          'path': path,
          'token': _token,
          'epoch': ?epoch,
          'body': body,
        }),
      ),
      secretKey: _key,
      aad: utf8.encode('cognia/v2/request'),
    );
    final bytes = ascii.encode(base64.encode(box.concatenation()));
    final request = await _client
        .postUrl(uri)
        .timeout(const Duration(seconds: 8));
    request.followRedirects = false;
    request.headers.set(HttpHeaders.contentTypeHeader, 'text/plain');
    request.headers.set('X-Cognia-Room', address.room);
    if (body['action'] == 'upload') request.headers.set('X-Cognia-Upload', '1');
    request.contentLength = bytes.length;
    request.add(bytes);
    final response = await request.close().timeout(const Duration(seconds: 20));
    if (response.statusCode != 200) {
      final status = response.statusCode;
      await response.timeout(const Duration(seconds: 5)).drain<void>();
      if (status == 410 && remember) throw const LinkFailure('电脑不在线');
      if (status == 409 && remember) {
        throw const LinkFailure('电脑已撤销授权。', expired: true);
      }
      if (status == 410) throw const LinkFailure('配对已失效，请重新扫码。', expired: true);
      if (status == 429) throw const LinkFailure('电脑正在处理请求，请稍后重试。');
      final reason = switch (status) {
        401 || 403 => '手机请求被拦截，请检查后端访问策略。',
        404 => '未找到手机控制接口，请检查后端版本和 API 路径。',
        504 => '电脑暂时未响应。',
        502 || 503 => '后端不可用，请检查网络代理和服务状态。',
        >= 300 && < 400 => '地址发生跳转，请检查网络登录和 API 地址。',
        _ => '手机控制请求失败，请检查后端日志。',
      };
      throw LinkFailure('${address.api.authority}（HTTP $status）$reason');
    }
    final data = await response
        .timeout(const Duration(seconds: 5))
        .fold<List<int>>([], (buffer, chunk) {
          if (buffer.length + chunk.length > 2097152) {
            throw const FormatException();
          }
          return buffer..addAll(chunk);
        });
    final reply = SecretBox.fromConcatenation(
      base64.decode(ascii.decode(data)),
      nonceLength: 12,
      macLength: 16,
    );
    final plain = await _cipher.decrypt(
      reply,
      secretKey: _key,
      aad: [...utf8.encode('cognia/v2/reply'), ...box.nonce],
    );
    final result = jsonDecode(utf8.decode(plain)) as Json;
    if (result['status'] == 401) {
      throw const LinkFailure('配对已失效，请重新扫码。', expired: true);
    }
    if (result['status'] == 409) throw const LinkFailure('正在恢复连接，请稍后重试。');
    if (result['status'] != null) throw const LinkFailure('电脑拒绝了该请求。');
    if (result['error'] is String) throw LinkFailure(result['error']);
    if (path == '/state' && result['pending'] != true) {
      epoch = result['epoch'];
      remember = result['remember'] == true;
    }
    return result;
  }

  Stream<Json> events(String capability) async* {
    final path = address.api.path.replaceFirst(RegExp(r'/+$'), '');
    final req = await _client.getUrl(
      address.api.replace(path: '$path/mobile/events'),
    );
    req.followRedirects = false;
    req.headers.set('Accept', 'text/event-stream');
    req.headers.set('X-Cognia-Room', address.room);
    req.headers.set('X-Cognia-Stream', capability);
    final response = await req.close().timeout(const Duration(seconds: 8));
    if (response.statusCode != 200) {
      await response.drain<void>();
      return;
    }
    await for (final line
        in response
            .transform(utf8.decoder)
            .transform(const LineSplitter())
            .timeout(const Duration(seconds: 70))) {
      if (!line.startsWith('data:') || line.length > 524300) continue;
      final box = SecretBox.fromConcatenation(
        base64.decode(line.substring(5).trim()),
        nonceLength: 12,
        macLength: 16,
      );
      final plain = await _cipher.decrypt(
        box,
        secretKey: _key,
        aad: utf8.encode('cognia/v2/event'),
      );
      final event = jsonDecode(utf8.decode(plain)) as Json;
      if (event['epoch'] == epoch) yield event;
    }
  }

  void close() => _client.close(force: true);
}
