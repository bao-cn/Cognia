import 'package:cryptography/cryptography.dart';

// Started by cognia-ui/tests/mobile-desktop.cjs. QR credentials stay on stdin.
import 'dart:io';

import 'package:cognia_mobile/link.dart';

void check(bool condition, String message) {
  if (!condition) throw StateError(message);
}

Future<void> mustReject(Future<dynamic> Function() action) async {
  try {
    await action();
  } on LinkFailure {
    return;
  } on SecretBoxAuthenticationError {
    return;
  } on IOException {
    return;
  }
  throw StateError('Unexpected access');
}

Future<Json> waitFor(DesktopLink link, bool Function(Json state) ready) async {
  for (var i = 0; i < 80; i++) {
    final state = await link.request('/state');
    if (ready(state)) return state;
    await Future<void>.delayed(const Duration(milliseconds: 100));
  }
  throw StateError('Desktop timed out');
}

Future<void> main() async {
  final qr = Pairing.decode(stdin.readLineSync()!);
  final address = qr.address;
  final bad = DesktopAddress(address.api, address.room, '0' * 43);
  await mustReject(() => DesktopLink.pair(Pairing(bad, qr.ticket)));
  final link = await DesktopLink.pair(qr);
  await mustReject(() => DesktopLink.pair(qr));
  check((await link.request('/state'))['pending'] == true, 'Pending');
  final id = taskId();
  final start = {'id': id, 'action': 'start', 'text': '创建测试文件'};
  await mustReject(() => link.request('/command', start));
  stdout.writeln(link.code);
  final state = await waitFor(link, (s) => s['workspace'] != null);
  link.expires = state['expires'];
  final phone = DesktopLink.restore(link.encode());
  link.close();
  await mustReject(
    () => phone.request('/command', {'id': id, 'action': 'shell'}),
  );
  await phone.request('/command', start);
  await phone.request('/command', start);
  Future<Json> job(String key, String status) async {
    final state = await waitFor(phone, (s) {
      final items = (s['tasks'] as List).where((t) => t['id'] == key);
      if (items.isEmpty) return false;
      if (items.single['status'] == 'failed') {
        throw StateError(items.single['result']);
      }
      return items.single['status'] == status;
    });
    return (state['tasks'] as List).singleWhere((t) => t['id'] == key);
  }

  final task = await job(id, 'approval');
  check(task['approval']['name'] == 'write_file', 'Unexpected approval');
  final allow = {
    'action': 'decide',
    'id': id,
    'allow': true,
    'approval': task['approval']['id'],
  };
  await mustReject(
    () => phone.request('/command', {...allow, 'approval': 'expired'}),
  );
  await phone.request('/command', {
    'action': 'guide',
    'id': id,
    'text': '请简短回复',
  });
  await phone.request('/command', allow);
  check((await job(id, 'done'))['result'] == '已完成', 'Result');
  final second = taskId();
  await phone.request('/command', {...start, 'id': second});
  await job(second, 'approval');
  await phone.request('/command', {'action': 'stop', 'id': second});
  await job(second, 'stopped');
  await phone.request('/disconnect');
  await mustReject(() => phone.request('/command', start));
  phone.close();
}
