import 'package:cryptography/cryptography.dart';

// Started by cognia-ui/tests/mobile-desktop.cjs. QR credentials stay on stdin.
import 'dart:io';
import 'dart:convert';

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

// Let Electron assert what it actually rendered while the turn is still pending.
Future<void> desktopCheckpoint(String step) async {
  stdout.writeln(step);
  await stdout.flush();
  check(stdin.readLineSync() == 'ready', 'Desktop did not acknowledge $step');
}

Future<void> main() async {
  final qr = Pairing.decode(stdin.readLineSync()!);
  final address = qr.address;
  final bad = DesktopAddress(address.api, address.room, '0' * 43);
  await mustReject(() => DesktopLink.pair(Pairing(bad, qr.ticket)));
  // The first endpoint responds but cannot authenticate. Only a verified
  // probe may consume the ticket on the working endpoint.
  final link = await DesktopLink.pair(
    Pairing(bad, qr.ticket, [bad, ...qr.candidates]),
  );
  check(link.address.key == address.key, 'Authenticated fallback');
  await mustReject(() => DesktopLink.pair(qr));
  check((await link.request('/state'))['pending'] == true, 'Pending');
  final id = taskId();
  final start = {'id': id, 'action': 'start', 'text': '创建测试文件'};
  await mustReject(() => link.request('/command', start));
  stdout.writeln(link.code);
  final state = await waitFor(link, (s) => s['workspace'] != null);
  final spaces = (state['workspaces'] as List).cast<Json>();
  check(
    spaces.length == 2 && state['workspaceId'] == 'default',
    'Workspace scope',
  );
  check(
    spaces.every(
      (s) => s.length == 2 && s.containsKey('name') && s.containsKey('id'),
    ),
    'Private paths',
  );
  final project = spaces.singleWhere((s) => s['name'] == '测试项目')['id'];
  for (final invalid in ['archived', '../bad', 'missing']) {
    await mustReject(
      () => link.request('/command', {...start, 'workspaceId': invalid}),
    );
  }
  link.expires = state['expires'];
  final phone = DesktopLink.restore(link.encode());
  link.close();
  await phone.request('/state');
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

  final received = phone
      .events(state['stream'])
      .firstWhere((e) => e['update']['id'] == id)
      .timeout(const Duration(seconds: 8));
  await Future<void>.delayed(const Duration(milliseconds: 350));
  await phone.request('/state', {'focus': id});
  check((await received)['seq'] > 0, 'SSE update');
  final task = await job(id, 'approval');
  check(task['approval']['name'] == 'write_file', 'Unexpected approval');
  await desktopCheckpoint('new-task');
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
  final output = (await phone.request('/state', {
    'focus': id,
  }))['tasks'][0]['files'][0];
  final file = await phone.request('/command', {
    'action': 'file',
    'id': output['id'],
    'offset': 0,
  });
  check(file['data'] == 'ZnJvbSBwaG9uZQ==', 'Encrypted output');
  await mustReject(
    () => phone.request('/command', {
      'action': 'file',
      'id': taskId(),
      'offset': 0,
    }),
  );
  final second = taskId();
  await phone.request('/command', {
    ...start,
    'id': second,
    'workspaceId': project,
  });
  final other = await job(second, 'approval');
  check(
    other['workspace'] == '测试项目' && other['workspaceId'] == project,
    'Wrong workspace',
  );
  check(
    (await job(id, 'done'))['workspaceId'] == 'default',
    'Missing default task',
  );
  await phone.request('/command', {'action': 'stop', 'id': second});
  await job(second, 'stopped');
  final previews =
      (await waitFor(
            phone,
            (s) => (s['conversations'] as List).isNotEmpty,
          ))['conversations']
          as List;
  final previous = previews.single['id'];
  final detail = {
    'action': 'history',
    'workspaceId': project,
    'conversationId': previous,
  };
  await mustReject(
    () => phone.request('/command', {...detail, 'workspaceId': 'default'}),
  );
  final history = await phone.request('/command', detail);
  check(
    history['messages'][1]['text'] == '以前的回答' &&
        !history.toString().contains('private'),
    'History',
  );
  check(
    history['messages'][1]['citations'][0]['page'] == 2,
    'Citation metadata',
  );
  final saved = history['messages'][0]['files'][0];
  final bytes = await phone.request('/command', {
    'action': 'file',
    'id': saved['id'],
    'offset': 0,
  });
  check(
    utf8.decode(base64Decode(bytes['data'])) == 'sample',
    'Recovered attachment',
  );
  Future<List> library(bool archived) async {
    final page = await phone.request('/command', {
      'action': 'library',
      'archived': archived,
      'offset': 0,
    });
    return page['conversations'];
  }

  await phone.request('/command', {
    ...detail,
    'action': 'rename',
    'text': '重命名测试',
  });
  await phone.request('/command', {...detail, 'action': 'pin', 'value': true});
  final item = (await library(false)).single;
  check(
    item['title'] == '重命名测试' && item['pinned'] == true,
    'Manage conversation',
  );
  await phone.request('/command', {
    ...detail,
    'action': 'archive',
    'value': true,
  });
  await mustReject(() => phone.request('/command', detail));
  check((await library(true)).single['id'] == previous, 'Archive');
  await phone.request('/command', {
    ...detail,
    'action': 'archive',
    'value': false,
  });
  final upload = taskId();
  Future<Json> chunk(int offset, String text, bool last) =>
      phone.request('/command', {
        'action': 'upload',
        'id': upload,
        'name': 'note.txt',
        'offset': offset,
        'data': base64.encode(utf8.encode(text)),
        'last': last,
      });
  await mustReject(() => chunk(1, 'bad', true));
  check(
    (await chunk(0, 'A' * 196608, false))['offset'] == 196608,
    'First encrypted chunk',
  );
  check(
    (await chunk(196608, 'test', true))['offset'] == 196612,
    'Final encrypted chunk',
  );
  await desktopCheckpoint('open-history');
  final next = taskId();
  await phone.request('/command', {
    ...start,
    'id': next,
    'text': '手机追加的任务',
    'files': [upload],
    'model': '1',
    'effort': 'high',
    'workspaceId': project,
    'conversationId': previous,
  });
  await job(next, 'approval');
  await phone.request('/command', {
    'action': 'mode',
    'id': next,
    'mode': 'auto',
  });
  final focused = await phone.request('/state', {'focus': next});
  final current = (focused['tasks'] as List).first;
  check(current['mode'] == 'auto', 'Change permission mode');
  check(
    current['messages'][2]['files'][0]['name'] == 'note.txt',
    'Sent attachment',
  );
  check(
    (focused['tasks'] as List).first['messages'][1]['text'] == '以前的回答',
    'Follow up',
  );
  await desktopCheckpoint('follow-up');
  await phone.request('/command', {
    'action': 'decide',
    'approval': current['approval']['id'],
    'id': next,
    'allow': false,
  });
  await job(next, 'done');
  await desktopCheckpoint('answered');
  if (Platform.environment['COGNIA_TEST_RECONNECT'] == '1') {
    final epoch = phone.epoch;
    check(phone.remember && epoch != null, 'Remembered pairing');
    await desktopCheckpoint('relay');
    check((await phone.request('/state'))['workspace'] != null, 'Relay resume');
    await desktopCheckpoint('restart');
    await mustReject(() => phone.request('/command', {'action': 'options'}));
    final resumed = await phone.request('/state');
    check(
      phone.epoch != epoch && resumed['workspace'] != null,
      'Desktop restart',
    );
    await phone.request('/command', {'action': 'options'});
  }
  await phone.request('/disconnect');
  await mustReject(() => phone.request('/command', start));
  phone.close();
}
