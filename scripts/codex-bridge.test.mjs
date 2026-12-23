import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBridge, loadBridgeKey } from './codex-bridge.mjs';

test('本机桥接只接受授权的 Chat Completions 请求', { skip: process.platform === 'win32' }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'bridge-test-'));
    const path = process.env.PATH;
    const key = randomUUID();
    const server = createBridge(key);
    t.after(async () => {
        process.env.PATH = path;
        server.close();
        await rm(dir, { recursive: true, force: true });
    });
    // 用替身验证命令行、标准输入和图片，无需登录或联网。
    await writeFile(join(dir, 'codex'), `#!/bin/sh
set -eu
test "$1" = exec
test "$(cat | tail -1)" = '[Image 1]'
test "$(cat 1.png)" = test
sleep 0.1
echo '{"type":"turn.completed","usage":{"input_tokens":123,"cached_input_tokens":40,"output_tokens":16}}'
pwd > answer.txt
`, { mode: 0o700 });
    process.env.PATH = dir + ':' + path;
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const send = (content, token = key) => fetch(
        'http://127.0.0.1:' + server.address().port + '/v1/chat/completions', {
            method: 'POST', headers: { Authorization: 'Bearer ' + token },
            body: JSON.stringify({ model: 'codex', messages: [{ role: 'user', content }] }),
        });
    assert.equal((await send('hello', 'wrong')).status, 401);
    const image = url => [{ type: 'image_url', image_url: { url } }];
    assert.equal((await send(image('file:///etc/passwd'))).status, 400);
    assert.equal((await send('hello')).status, 502);
    const res = await send(image('data:image/png;base64,dGVzdA=='));
    assert.equal(res.status, 200);
    const { choices, usage } = await res.json();
    assert.deepEqual(usage, {
        prompt_tokens: 123, completion_tokens: 16, total_tokens: 139,
        prompt_tokens_details: { cached_tokens: 40 },
    });
    const batch = await Promise.all(Array.from({ length: 5 }, () => send(image('data:image/png;base64,dGVzdA=='))));
    assert.deepEqual(batch.map(response => response.status), [200, 200, 200, 200, 200]);
    assert.equal(choices[0].message.role, 'assistant');
    assert.equal(existsSync(choices[0].message.content), false);
});

test('首次启动生成私有口令，重启复用，异常文件不会被覆盖', { skip: process.platform === 'win32' }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'bridge-key-test-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const file = join(dir, 'config', 'codex-bridge.key');
    const first = await loadBridgeKey(file);
    assert.match(first, /^[a-f0-9]{64}$/);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.equal(await loadBridgeKey(file), first);
    const link = join(dir, 'link');
    await symlink(file, link);
    await assert.rejects(loadBridgeKey(link));
    await chmod(file, 0o644);
    await assert.rejects(loadBridgeKey(file), /chmod 600/);
    await chmod(file, 0o600);
    await writeFile(file, '');
    await assert.rejects(loadBridgeKey(file), /不足/);
    assert.equal((await stat(file)).size, 0);
});
