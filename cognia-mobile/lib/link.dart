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
  const Pairing(this.address, this.ticket);
  final DesktopAddress address;
  final String ticket;
  factory Pairing.decode(String input) {
    if (input.length > 1024) throw const FormatException();
    final data = jsonDecode(input);
    if (data is! Json || data['cognia'] != 2) throw const FormatException();
    return Pairing(DesktopAddress.parse(data), _secret(data['ticket']));
  }
}

class DesktopLink {
  DesktopLink(this.address, this._token, this.name);
  final DesktopAddress address;
  String _token;
  String name;
  String? code;
  int expires = 0;

  static Future<DesktopLink> pair(Pairing pairing) async {
    final link = DesktopLink(pairing.address, pairing.ticket, '');
    try {
      final data = await link.request('/pair', {
        'device': Platform.isIOS ? 'iOS' : 'Android',
      });
      link._token = _secret(data['token']);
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
    return DesktopLink(
      DesktopAddress.parse(data),
      _secret(data['token']),
      data['name'] as String,
    )..expires = data['expires'] as int;
  }

  String encode() => jsonEncode({
    'api': address.api.toString(),
    'room': address.room,
    'key': address.key,
    'token': _token,
    'name': name,
    'expires': expires,
  });

  final _cipher = AesGcm.with256bits();
  late final _key = SecretKey(
    base64Url.decode(base64Url.normalize(address.key)),
  );
  final HttpClient _client = HttpClient()
    ..connectionTimeout = const Duration(seconds: 6);

  Future<Json> request(String path, [Json body = const {}]) async {
    final api = address.api.toString().replaceFirst(RegExp(r'/+$'), '');
    final uri = Uri.parse('$api/mobile/call');
    final box = await _cipher.encrypt(
      utf8.encode(jsonEncode({'path': path, 'token': _token, 'body': body})),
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
    request.contentLength = bytes.length;
    request.add(bytes);
    final response = await request.close().timeout(const Duration(seconds: 20));
    final data = await response
        .timeout(const Duration(seconds: 5))
        .fold<List<int>>([], (buffer, chunk) {
          if (buffer.length + chunk.length > 2097152) {
            throw const FormatException();
          }
          return buffer..addAll(chunk);
        });
    if (response.statusCode == 410) {
      throw const LinkFailure('配对已失效，请重新扫码。', expired: true);
    }
    if (response.statusCode == 429) throw const LinkFailure('电脑正在处理请求，请稍后重试。');
    if (response.statusCode != 200) {
      throw const LinkFailure('无法连接到电脑，请检查桌面端和后端。');
    }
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
    if (result['status'] != null) throw const LinkFailure('电脑拒绝了该请求。');
    if (result['error'] is String) throw LinkFailure(result['error']);
    return result;
  }

  void close() => _client.close(force: true);
}
