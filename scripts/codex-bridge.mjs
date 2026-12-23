// 仅供可信的本机单用户使用，按需启动，独立于 Next.js 进程。
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants, fstatSync } from 'node:fs';
import { mkdir, open, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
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

const turn = z.object({
    type: z.literal('turn.completed'),
    usage: z.object({
        input_tokens: z.int().nonnegative(),
        cached_input_tokens: z.int().nonnegative().optional(),
        output_tokens: z.int().nonnegative(),
    }),
});

async function complete(messages, signal) {
    const dir = await mkdtemp(join(tmpdir(), 'wrong-notebook-'));
    try {
        const args = ['exec', '--json', '--ignore-user-config', '--ignore-rules', '--ephemeral',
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
        let usage;
        await new Promise((resolve, reject) => {
            // 只传递 CLI 登录及联网需要的环境变量，避免继承应用密钥。
            const env = {};
            for (const name of ['HOME', 'PATH', 'CODEX_HOME', 'HTTPS_PROXY', 'HTTP_PROXY',
                'ALL_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'all_proxy', 'no_proxy']) {
                if (process.env[name]) env[name] = process.env[name];
            }
            const child = spawn('codex', [...args, '-'], {
                cwd: dir, detached: true, env, stdio: ['pipe', 'pipe', 'ignore'],
            });
            // 仅提取最终用量，不保存 CLI 事件里的题目和回答。
            createInterface({ input: child.stdout }).on('line', line => {
                let event;
                try { event = JSON.parse(line); } catch { return; }
                const parsed = turn.safeParse(event);
                if (!parsed.success) return;
                const { input_tokens, cached_input_tokens, output_tokens } = parsed.data.usage;
                usage = {
                    prompt_tokens: input_tokens,
                    completion_tokens: output_tokens,
                    total_tokens: input_tokens + output_tokens,
                    prompt_tokens_details: { cached_tokens: cached_input_tokens },
                };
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
        return { content: text, usage };
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

export function createBridge(key) {
    if (!key || key.trim().length < 24) throw new Error('请提供至少 24 位的随机口令');
    let active = 0;
    const waiting = new Set();
    function release() {
        const next = waiting.values().next().value;
        if (next) next();
        else active--;
    }
    return createServer(async (req, res) => {
        const send = (status, payload) => {
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(typeof payload === 'string' ? { error: { message: payload } } : payload));
        };
        if (req.headers.authorization !== 'Bearer ' + key) return send(401, 'Unauthorized');
        if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return send(404, 'Not found');
        const controller = new AbortController();
        res.on('close', () => controller.abort());
        // 排队时不读取大图。按到达顺序移交执行名额，断开的请求直接移出队列。
        if (active < 2) {
            active++;
        } else {
            if (waiting.size >= 8) return send(503, 'Codex busy');
            const acquired = await new Promise(resolve => {
                const start = () => {
                    waiting.delete(start);
                    controller.signal.removeEventListener('abort', cancel);
                    resolve(true);
                };
                const cancel = () => {
                    waiting.delete(start);
                    resolve(false);
                };
                waiting.add(start);
                controller.signal.addEventListener('abort', cancel, { once: true });
            });
            if (!acquired) return;
        }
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
            const { content, usage } = await complete(parsed.data.messages, signal);
            send(200, { model: 'codex', usage, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }] });
        } catch (error) {
            if (!res.destroyed) {
                if (error instanceof SyntaxError) send(400, 'Invalid JSON');
                else send(502, 'Codex CLI failed. Check CLI version and login.');
            }
        } finally {
            release();
        }
    });
}

// 独占创建，避免覆盖已有口令。遇到空文件或权限错误时保留原文件并报错。
export async function loadBridgeKey(file) {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    const key = randomBytes(32).toString('hex');
    try {
        await writeFile(file, key + '\n', { flag: 'wx', mode: 0o600 });
        return key;
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
    }
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const stat = await handle.stat();
        if (!stat.isFile() || (stat.mode & 0o077) || stat.size > 4096) {
            throw new Error('请使用仅当前用户可读写的普通口令文件（chmod 600）');
        }
        const saved = (await handle.readFile('utf8')).trim();
        if (saved.length < 24) throw new Error('已有口令不足 24 位，请检查口令文件');
        return saved;
    } finally {
        await handle.close();
    }
}

async function startupKey() {
    const { values } = parseArgs({ options: { 'key-file': { type: 'string' } } });
    if (values['key-file']) return loadBridgeKey(values['key-file']);
    // 兼容旧的管道和文件重定向，后台启动时 /dev/null 不应阻止使用口令文件。
    const stdin = fstatSync(0);
    if (stdin.isFIFO() || stdin.isFile() || stdin.isSocket()) {
        let input = '';
        for await (const chunk of process.stdin) input += chunk;
        if (input.trim()) return input.trim();
    }
    return loadBridgeKey(join(process.env.CONFIG_DIR || 'config', 'codex-bridge.key'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.platform === 'win32') throw new Error('请在 Linux 或 macOS 运行');
    const key = await startupKey();
    createBridge(key).listen(39301, '127.0.0.1', () => {
        process.stderr.write('Codex CLI bridge listening on http://127.0.0.1:39301/v1\n');
    });
}
