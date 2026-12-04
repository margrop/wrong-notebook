/**
 * 飞牛OS 套件运维脚本测试：停服等待进程退出、日志轮转、无 curl 健康检查与安装向导协议版本一致。
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, spawnSync } from 'child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EULA_VERSION } from '@/lib/eula';

const root = path.join(__dirname, '../../../packaging/fnos');
const MAIN = path.join(root, 'cmd/main');
const WIZARD = path.join(root, 'wizard/install');

let dir: string;

/** 复制脚本依赖的核心命令，但不放 curl，用于验证 Node fetch 回退 */
function coreCommands(bin: string) {
    const targets: Record<string, string> = {
        awk: '/usr/bin/awk',
        cat: '/bin/cat',
        kill: '/bin/kill',
        mkdir: '/bin/mkdir',
        mv: '/bin/mv',
        nohup: '/usr/bin/nohup',
        pkill: '/usr/bin/pkill',
        seq: '/usr/bin/seq',
        wc: '/usr/bin/wc',
        rm: '/bin/rm',
        node: process.execPath,
    };
    for (const [name, target] of Object.entries(targets)) {
        if (fs.existsSync(target)) fs.symlinkSync(target, path.join(bin, name));
    }
    // 等待循环不真正 sleep，保持测试在秒级完成
    fs.writeFileSync(path.join(bin, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
}

function runMain(command: string, env: Record<string, string>) {
    return spawnSync('/bin/bash', [MAIN, command], {
        encoding: 'utf8',
        env: { ...process.env, ...env, PATH: path.join(dir, 'bin') },
    });
}

function appEnv(extra: Record<string, string> = {}) {
    return {
        TRIM_APPDEST: path.join(dir, 'app'),
        TRIM_PKGVAR: path.join(dir, 'data'),
        TRIM_SERVICE_PORT: '39399',
        ...extra,
    };
}

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wn-fnos-'));
    fs.mkdirSync(path.join(dir, 'bin'));
    fs.mkdirSync(path.join(dir, 'app/server'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
});

afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
});

describe('fnos package', () => {
    it('脚本语法正确', () => {
        expect(spawnSync('bash', ['-n', MAIN]).status).toBe(0);
    });

    it('manifest、UI 配置与运维脚本中的包名及显示名称一致', () => {
        const manifest = fs.readFileSync(path.join(root, 'manifest'), 'utf8');
        const appname = /^appname\s*=\s*(\S+)/m.exec(manifest)?.[1];
        const displayName = /^display_name\s*=\s*(.+)$/m.exec(manifest)?.[1]?.trim();
        const launchName = /^desktop_applaunchname\s*=\s*(\S+)/m.exec(manifest)?.[1];
        expect(appname).toBe('com.margrop.wrongnotebook');
        expect(displayName).toBe('小马AI错题本');
        expect(launchName).toBe(`${appname}.app`);
        // fnpack 1.3+ 要求入口 ID 不超过 32 个字符
        expect(launchName!.length).toBeLessThanOrEqual(32);

        const uiConfig = JSON.parse(fs.readFileSync(path.join(root, 'app/ui/config'), 'utf8')) as {
            '.url': Record<string, { title?: string }>;
        };
        expect(uiConfig['.url'][launchName!]?.title).toBe(displayName);

        for (const script of ['cmd/main', 'cmd/install_callback']) {
            const content = fs.readFileSync(path.join(root, script), 'utf8');
            expect(content).toContain(`TRIM_APPNAME:-${appname}`);
        }
    });

    it('安装向导的协议版本与 EULA_VERSION 一致', () => {
        const wizard = JSON.parse(fs.readFileSync(WIZARD, 'utf8')) as Array<{
            items: Array<{ field?: string; options?: Array<{ value?: string }> }>;
        }>;
        const field = wizard.flatMap((step) => step.items).find((item) => item.field === 'wizard_eula_accepted');
        expect(field?.options?.[0]?.value).toBe(EULA_VERSION);
    });

    it('stop 等待进程退出，超时后 SIGKILL 并清理 PID', async () => {
        coreCommands(path.join(dir, 'bin'));
        // 忽略 SIGTERM 的进程，验证 20 秒超时后补 SIGKILL
        const child = spawn('sh', ['-c', 'trap "" TERM; exec /bin/sleep 60'], { stdio: 'ignore' });
        const { promise: exited, resolve: onExit } = Promise.withResolvers<void>();
        child.once('exit', onExit);
        const pid = child.pid;
        expect(Number.isInteger(pid) && (pid ?? 0) > 0).toBe(true);
        fs.writeFileSync(path.join(dir, 'data/wrong-notebook.pid'), `${pid}\n`);

        const result = runMain('stop', appEnv());
        expect(result.status).toBe(0);
        expect(fs.existsSync(path.join(dir, 'data/wrong-notebook.pid'))).toBe(false);
        await exited;
        expect(spawnSync('kill', ['-0', String(pid)]).status).not.toBe(0);
    });

    it('start 在日志超过 10 MB 时轮转，并在无 curl 时用 Node fetch 探活', () => {
        coreCommands(path.join(dir, 'bin'));
        const log = path.join(dir, 'data/wrong-notebook.log');
        fs.writeFileSync(log, Buffer.alloc(10 * 1024 * 1024 + 1));
        // 假 Node：-e 探活直接成功，启动服务时长期存活
        fs.rmSync(path.join(dir, 'bin', 'node'), { force: true });
        fs.writeFileSync(path.join(dir, 'bin', 'node'), `#!/bin/sh
echo "$*" >> "${path.join(dir, 'node-calls')}"
case "$1" in
  -e) exit 0 ;;
  *) exec /bin/sleep 60 ;;
esac
`, { mode: 0o755 });

        const result = runMain('start', appEnv());
        expect(result.status).toBe(0);
        expect(fs.existsSync(`${log}.1`)).toBe(true);
        expect(fs.statSync(log).size).toBeLessThan(1024);
        expect(fs.readFileSync(path.join(dir, 'node-calls'), 'utf8')).toContain('-e fetch(');

        const pid = fs.readFileSync(path.join(dir, 'data/wrong-notebook.pid'), 'utf8').trim();
        spawnSync('kill', ['-9', pid]);
    });
});
