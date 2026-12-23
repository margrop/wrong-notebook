// 仅供可信的本机单用户使用，按需启动，独立于 Next.js 进程。
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

const image = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const part = z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), text: z.string() }),
    z.object({ type: z.literal('image_url'), image_url: z.object({ url: z.string().regex(image) }) }),
]);
const request = z.object({
    model: z.literal('codex'),
    stream: z.literal(false).optional(),
    messages: z.array(z.object({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.union([z.string(), z.array(part).min(1).max(64)]),
    })).min(1),
});

async function complete(messages, signal) {
    const dir = await mkdtemp(join(tmpdir(), 'wrong-notebook-'));
    try {
        const args = ['exec', '--ignore-user-config', '--ignore-rules', '--ephemeral',
            '--skip-git-repo-check', '--sandbox', 'read-only', '--disable', 'shell_tool',
            '--disable', 'unified_exec', '--disable', 'multi_agent', '-c', 'web_search="disabled"',
            '--output-last-message', 'answer.txt'];
        const lines = ['仅回答下列任务，不调用工具。按要求的格式直接输出结果。'];
        let count = 0;
        for (const { role, content } of messages) {
            lines.push(role + ':');
            if (typeof content === 'string') {
                lines.push(content);
                continue;
            }
            for (const item of content) {
                if (item.type === 'text') {
                    lines.push(item.text);
                } else {
                    const [, ext, data] = image.exec(item.image_url.url);
                    const file = join(dir, ++count + '.' + ext);
                    await writeFile(file, Buffer.from(data, 'base64'));
                    args.push('--image', file);
                    lines.push('[Image ' + count + ']');
                }
            }
        }
        signal.throwIfAborted();
        await new Promise((resolve, reject) => {
            // 只传递 CLI 登录及联网需要的环境变量，避免继承应用密钥。
            const env = {};
            for (const name of ['HOME', 'PATH', 'CODEX_HOME', 'HTTPS_PROXY', 'HTTP_PROXY',
                'ALL_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'all_proxy', 'no_proxy']) {
                if (process.env[name]) env[name] = process.env[name];
            }
            const child = spawn('codex', [...args, '-'], {
                cwd: dir, detached: true, env, stdio: ['pipe', 'ignore', 'ignore'],
            });
            const stop = () => {
                if (!child.pid) return;
                try { process.kill(-child.pid, 'SIGKILL'); } catch { /* 进程已退出 */ }
            };
            signal.addEventListener('abort', stop, { once: true });
            child.on('error', reject);
            child.on('close', code => {
                signal.removeEventListener('abort', stop);
                if (code === 0) resolve();
                else reject(new Error('Codex CLI failed'));
            });
            child.stdin.on('error', stop);
            child.stdin.end(lines.join('\n'));
        });
        const text = (await readFile(join(dir, 'answer.txt'), 'utf8')).trim();
        if (!text) throw new Error('Empty Codex response');
        return text;
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

export function createBridge(key) {
    if (!key || key.trim().length < 24) throw new Error('请通过标准输入提供至少 24 位的随机口令');
    let active = 0;
    return createServer(async (req, res) => {
        const send = (status, payload) => {
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(typeof payload === 'string' ? { error: { message: payload } } : payload));
        };
        if (req.headers.authorization !== 'Bearer ' + key) return send(401, 'Unauthorized');
        if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return send(404, 'Not found');
        if (active >= 2) return send(429, 'Codex busy');
        active++;
        const controller = new AbortController();
        res.on('close', () => controller.abort());
        try {
            const chunks = [];
            let size = 0;
            for await (const chunk of req) {
                size += chunk.length;
                if (size > 32 * 1024 * 1024) return send(413, 'Request too large');
                chunks.push(chunk);
            }
            const parsed = request.safeParse(JSON.parse(Buffer.concat(chunks).toString()));
            if (!parsed.success) return send(400, 'Expected non-streaming codex messages with text or inline images');
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
            const content = await complete(parsed.data.messages, signal);
            send(200, { model: 'codex', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }] });
        } catch (error) {
            if (!res.destroyed) {
                if (error instanceof SyntaxError) send(400, 'Invalid JSON');
                else send(502, 'Codex CLI failed. Check CLI version and login.');
            }
        } finally {
            active--;
        }
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.platform === 'win32') throw new Error('请在 Linux 或 macOS 运行');
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const key = input.trim();
    createBridge(key).listen(39301, '127.0.0.1', () => {
        process.stderr.write('Codex CLI bridge listening on http://127.0.0.1:39301/v1\n');
    });
}
