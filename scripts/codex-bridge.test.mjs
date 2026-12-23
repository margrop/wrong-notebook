import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBridge } from './codex-bridge.mjs';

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
    const { choices } = await res.json();
    assert.equal(choices[0].message.role, 'assistant');
    assert.equal(existsSync(choices[0].message.content), false);
});
