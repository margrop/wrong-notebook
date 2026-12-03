/**
 * NAS 套件容器控制脚本（packaging/docker/docker-container.sh）的镜像准备逻辑测试
 * 用假的 docker 命令记录调用，覆盖本地已有、内置归档、联网拉取和断网几种情况
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = path.join(__dirname, '../../../packaging/docker/docker-container.sh');
const QNAP_ROUTINES = path.join(__dirname, '../../../packaging/qnap/package_routines');
const QNAP_CFG = path.join(__dirname, '../../../packaging/qnap/qpkg.cfg');
const IMAGE = 'ghcr.io/margrop/wrong-notebook';

// 镜像列表保存在 $STUB/images，每次调用追加到 $STUB/calls；退出码取各分支最后一条命令
const FAKE_DOCKER = `#!/bin/sh
echo "$*" >> "$STUB/calls"
case "$1 $2" in
  "image inspect") grep -qx "$3" "$STUB/images" ;;
  "load -i") [ -n "\${STUB_LOAD_FAIL:-}" ] && exit 1; cat "$3" >> "$STUB/images" ;;
  "pull --quiet") [ -n "\${STUB_PULL_FAIL:-}" ] && exit 1; echo "$3" >> "$STUB/images" ;;
  "images --format") cat "$STUB/images" ;;
  "rmi "*) grep -vx "$2" "$STUB/images" > "$STUB/next"; mv "$STUB/next" "$STUB/images" ;;
  "inspect -f")
    case "$3" in
      *Health*) printf '%s\n' "\${STUB_HEALTH:-}" ;;
      *Running*) printf '%s\n' "\${STUB_RUNNING:-false}" ;;
      *) : ;;
    esac ;;
  "logs --tail") [ -n "\${STUB_LOGS_FAIL:-}" ] && exit 1; : ;;
  *) : ;;
esac
`;

const RUNNER = `set -eu
WN_IMAGE_TAG=2.0
WN_DATA_DIR="$STUB/data"
WN_CONFIG_DIR="$STUB/config"
WN_IMAGE_ARCHIVE="$STUB/image.tar.gz"
. "$1"
wn_wait_health() { :; }
wn_start_container
`;

const HEALTH_RUNNER = `set -eu
WN_IMAGE_TAG=2.0
WN_DATA_DIR="$STUB/data"
WN_CONFIG_DIR="$STUB/config"
WN_HOST_PORT=39300
. "$1"
wn_wait_health
`;

let dir: string;

function start(options: { images?: string[]; archive?: string; env?: Record<string, string> }) {
    fs.writeFileSync(path.join(dir, 'images'), (options.images ?? []).map((name) => `${name}\n`).join(''));
    if (options.archive !== undefined) fs.writeFileSync(path.join(dir, 'image.tar.gz'), options.archive);
    const result = spawnSync('sh', [path.join(dir, 'run.sh'), SCRIPT], {
        encoding: 'utf8',
        env: { ...process.env, ...options.env, STUB: dir, PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}` },
    });
    const calls = fs.existsSync(path.join(dir, 'calls')) ? fs.readFileSync(path.join(dir, 'calls'), 'utf8') : '';
    return {
        status: result.status,
        // 只看改变镜像或容器的调用
        actions: calls.split('\n').map((line) => line.split(' ')[0]).filter((name) => ['load', 'pull', 'run', 'rmi'].includes(name)),
        calls,
        images: fs.readFileSync(path.join(dir, 'images'), 'utf8').split('\n').filter(Boolean),
    };
}

describe('nas docker-container.sh', () => {
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wn-nas-docker-'));
        fs.mkdirSync(path.join(dir, 'bin'));
        fs.writeFileSync(path.join(dir, 'bin', 'docker'), FAKE_DOCKER, { mode: 0o755 });
        fs.writeFileSync(path.join(dir, 'run.sh'), RUNNER);
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('本地已有该版本镜像时不联网，断网也能启动', () => {
        const result = start({ images: [`${IMAGE}:2.0`], env: { STUB_PULL_FAIL: '1' } });
        expect(result.status).toBe(0);
        expect(result.actions).toEqual(['run']);
    });

    it('加载套件内置的归档，并清理旧版本镜像', () => {
        const result = start({ images: [`${IMAGE}:1.0`], archive: `${IMAGE}:2.0\n`, env: { STUB_PULL_FAIL: '1' } });
        expect(result.status).toBe(0);
        expect(result.actions).toEqual(['load', 'run', 'rmi']);
        expect(result.images).toEqual([`${IMAGE}:2.0`]);
    });

    it('没有内置归档时联网拉取', () => {
        const result = start({});
        expect(result.status).toBe(0);
        expect(result.actions).toEqual(['pull', 'run']);
    });

    it('归档加载失败时回退到联网拉取', () => {
        const result = start({ archive: 'broken', env: { STUB_LOAD_FAIL: '1' } });
        expect(result.status).toBe(0);
        expect(result.actions).toEqual(['load', 'pull', 'run']);
    });

    it('既没有镜像也拉取不到时启动失败，不创建容器', () => {
        const result = start({ env: { STUB_PULL_FAIL: '1' } });
        expect(result.status).not.toBe(0);
        expect(result.actions).toEqual(['pull']);
    });

    function runQnapInstall(shareDirs: string[]): { status: number | null; stdout: string; stderr: string; qpkgDir: string; share: string } {
        const qpkgDir = path.join(dir, 'qpkg');
        fs.mkdirSync(qpkgDir);
        fs.copyFileSync(SCRIPT, path.join(qpkgDir, 'docker-container.sh'));
        fs.writeFileSync(path.join(qpkgDir, 'image-tag'), '2.0\n');
        const share = path.join(dir, 'share');
        for (const name of shareDirs) fs.mkdirSync(path.join(share, name), { recursive: true });

        const result = spawnSync(
            'sh',
            [
                '-c',
                `SYS_QPKG_DIR="$1"
err_log() { echo "ERR_LOG: $*" >&2; exit 1; }
. "$2"
pkg_install
case "$-" in
  *e*|*u*) echo "shell flags polluted: $-" >&2; exit 2 ;;
esac
# 模拟 qinstall.sh 在 75% 之后的 post_install 读取未定义配置项
if [ -n "$QPKG_FORCE_VISIBLE" ]; then
  echo "unexpected" >&2
  exit 3
fi
echo "ok"`,
                '--',
                qpkgDir,
                QNAP_ROUTINES,
            ],
            { encoding: 'utf8', env: { ...process.env, WN_SHARE_ROOT: share } },
        );
        return { status: result.status, stdout: result.stdout, stderr: result.stderr, qpkgDir, share };
    }

    it('威联通 pkg_install 不污染 qinstall.sh 的 shell 选项，安装 75% 后的 post_install 可正常继续', () => {
        const result = runQnapInstall(['Container']);
        expect(result.status).toBe(0);
        expect(result.stdout.trim()).toBe('ok');
        expect(fs.existsSync(path.join(result.share, 'Container', 'wrong-notebook', 'config', 'nextauth-secret'))).toBe(true);
        expect(fs.existsSync(path.join(result.qpkgDir, 'data-root'))).toBe(false);
    });

    it('无 Container 共享目录时回退 Public，数据不落入会被卸载删除的 QPKG_DIR', () => {
        const result = runQnapInstall(['Public']);
        expect(result.status).toBe(0);
        expect(fs.existsSync(path.join(result.share, 'Public', 'wrong-notebook', 'config', 'nextauth-secret'))).toBe(true);
        expect(fs.existsSync(path.join(result.qpkgDir, 'data-root'))).toBe(false);
    });

    it('Container 与 Public 都不存在时明确失败，不静默落入 QPKG_DIR', () => {
        const result = runQnapInstall([]);
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain('未找到 Container 或 Public 共享目录');
        expect(fs.existsSync(path.join(result.qpkgDir, 'data-root'))).toBe(false);
    });

    it('容器健康状态为 healthy 时无需 curl 即可判定就绪', () => {
        fs.writeFileSync(path.join(dir, 'run-health.sh'), HEALTH_RUNNER);
        const result = spawnSync('sh', [path.join(dir, 'run-health.sh'), SCRIPT], {
            encoding: 'utf8',
            env: { ...process.env, STUB: dir, STUB_HEALTH: 'healthy', PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}` },
        });
        expect(result.status).toBe(0);
        const calls = fs.readFileSync(path.join(dir, 'calls'), 'utf8');
        expect(calls).toContain('inspect -f {{.State.Health.Status}}');
    });

    it('容器健康状态为 unhealthy 时失败并输出最近日志', () => {
        fs.writeFileSync(path.join(dir, 'run-health.sh'), HEALTH_RUNNER);
        const result = spawnSync('sh', [path.join(dir, 'run-health.sh'), SCRIPT], {
            encoding: 'utf8',
            env: { ...process.env, STUB: dir, STUB_HEALTH: 'unhealthy', PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}` },
        });
        expect(result.status).not.toBe(0);
        expect(fs.readFileSync(path.join(dir, 'calls'), 'utf8')).toContain('logs --tail 20 wrong-notebook');
    });

    it('启动容器带日志轮转、平台标识与密钥文件路径，不在命令行明文传密钥', () => {
        const result = start({ images: [`${IMAGE}:2.0`] });
        expect(result.status).toBe(0);
        const run = result.calls.split('\n').find((line) => line.startsWith('run ')) ?? '';
        expect(run).toContain('--log-opt max-size=10m');
        expect(run).toContain('--log-opt max-file=3');
        expect(run).toContain('WN_PLATFORM=qnap');
        expect(run).toContain('NEXTAUTH_SECRET_FILE=/app/config/nextauth-secret');
        expect(run).not.toContain('NEXTAUTH_SECRET=');
    });

    it('威联通 qpkg.cfg 定义了合法的数字 QPKG_RC_NUM，避免 link_start_stop_script 计算关机序号报错', () => {
        const cfg = fs.readFileSync(QNAP_CFG, 'utf8');
        expect(cfg).toMatch(/^QPKG_RC_NUM="\d{3}"$/m);
    });
});
