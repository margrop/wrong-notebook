/**
 * 桌面端全自动更新模块：
 *   - 并发探测官方 GitHub Releases 与 CNB（cnb.cool）国内镜像，根据网络连通性与延迟自动择优，
 *     并在主源下载失败时自动回退到备用源；
 *   - 强制校验 Release 中的 SHA256SUMS.txt，仅放行哈希完全匹配的安装包；
 *   - 支持零人工干预的静默更新：后台自动检查、静默下载并校验，退出应用（或手动点击重启更新）时
 *     自动完成静默安装/原子替换（Windows NSIS / Portable、macOS .app、Linux AppImage）。
 *
 * 纯 Node.js 内置模块实现，无额外第三方依赖，便于单元测试与打包。
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const GITHUB_REPO = 'margrop/wrong-notebook';
const CNB_REPO = 'margrop/wrong-notebook';

const UPDATE_SOURCES = Object.freeze({
    github: Object.freeze({
        id: 'github',
        latestUrl: `https://github.com/${GITHUB_REPO}/releases/latest`,
        downloadBaseUrl: `https://github.com/${GITHUB_REPO}/releases/download`,
    }),
    cnb: Object.freeze({
        id: 'cnb',
        latestUrl: `https://cnb.cool/${CNB_REPO}/-/releases/latest`,
        downloadBaseUrl: `https://cnb.cool/${CNB_REPO}/-/releases/download`,
    }),
});

const DEFAULT_CHECK_DELAY_MS = 15_000;
const DEFAULT_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const PROBE_TIMEOUT_MS = 8_000;
const PROBE_RACE_GRACE_MS = 1_500;
const CHECKSUM_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_CHECKSUM_BYTES = 256 * 1024;
const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const AUTO_UPDATE_SETTINGS_FILENAME = 'auto-update.json';
const UPDATES_DIR_NAME = 'updates';

const CALVER_PATTERN = /^v?(\d{4})\.(\d{1,2})\.(\d{1,2})(?:-(\d+))?$/;
const STABLE_TAG_IN_PATH_PATTERN = /\/releases\/tag\/(v\d{4}\.\d{1,2}\.\d{1,2})(?:[/?#]|$)/;
const SHA256_LINE_PATTERN = /^([a-fA-F0-9]{64})\s+\*?(.+)$/;

/** 环境变量 UPDATE_CHECK_DISABLED=true/1 时禁用自动更新 */
function isAutoUpdateEnvDisabled(env = process.env) {
    const raw = String((env && env.UPDATE_CHECK_DISABLED) || '').trim().toLowerCase();
    return raw === 'true' || raw === '1';
}

/** 解析项目日期版本号（YYYY.M.D 或 YYYY.M.D-N，允许可选前缀 v） */
function parseCalverVersion(raw) {
    if (typeof raw !== 'string') return null;
    const match = CALVER_PATTERN.exec(raw.trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const prerelease = match[4] !== undefined ? Number(match[4]) : null;
    if (year < 2020 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { year, month, day, prerelease };
}

/** 比较两个日期版本号：a > b 返回正数，相等返回 0，a < b 返回负数；非法返回 null */
function compareCalverVersions(a, b) {
    const left = parseCalverVersion(a);
    const right = parseCalverVersion(b);
    if (!left || !right) return null;
    if (left.year !== right.year) return left.year - right.year;
    if (left.month !== right.month) return left.month - right.month;
    if (left.day !== right.day) return left.day - right.day;
    if (left.prerelease === right.prerelease) return 0;
    if (left.prerelease === null) return 1;
    if (right.prerelease === null) return -1;
    return left.prerelease - right.prerelease;
}

/** 判断 latest 是否严格高于 current；任一版本号非法（如开发态 0.0.0）时返回 false */
function isNewerVersion(current, latest) {
    const diff = compareCalverVersions(latest, current);
    return diff !== null && diff > 0;
}

/** 从 /releases/latest 的重定向 Location 或最终 URL 中提取正式版标签（vYYYY.M.D） */
function parseReleaseTagFromLocation(location) {
    if (typeof location !== 'string' || !location.trim()) return null;
    const match = STABLE_TAG_IN_PATH_PATTERN.exec(location.trim());
    if (!match) return null;
    const tag = match[1];
    const parsed = parseCalverVersion(tag);
    if (!parsed || parsed.prerelease !== null) return null;
    return tag;
}

/** 解析 SHA256SUMS.txt 为 Map<文件名, 小写64位十六进制哈希> */
function parseSha256Sums(content) {
    const sums = new Map();
    if (typeof content !== 'string') return sums;
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const match = SHA256_LINE_PATTERN.exec(line);
        if (!match) continue;
        const hash = match[1].toLowerCase();
        const fileName = match[2].trim().replace(/^\.\//, '');
        if (fileName) sums.set(fileName, hash);
    }
    return sums;
}

/** 从 macOS 可执行文件路径推导外层 .app 包路径 */
function resolveMacAppBundlePath(execPath) {
    if (typeof execPath !== 'string' || !execPath) return null;
    const normalized = path.posix.normalize(execPath.replace(/\\/g, '/'));
    const marker = '.app/Contents/MacOS/';
    const idx = normalized.indexOf(marker);
    if (idx === -1) return null;
    return normalized.slice(0, idx + 4);
}

/** 检测路径（或其父目录）是否可写，用于判断 macOS / AppImage 能否直接原地替换 */
function isPathWritable(targetPath, accessSync = fs.accessSync) {
    if (!targetPath) return false;
    try {
        accessSync(path.dirname(targetPath), fs.constants.W_OK);
        return true;
    } catch {
        return false;
    }
}

/** 根据当前平台、架构与运行形态解析目标更新包名称及安装策略 */
function resolveUpdateTarget({
    platform = process.platform,
    arch = process.arch,
    execPath = process.execPath,
    env = process.env,
    version,
    accessSync = fs.accessSync,
}) {
    const cleanVersion = String(version || '').replace(/^v/, '');
    if (!cleanVersion) return null;

    if (platform === 'win32') {
        if (arch !== 'x64') return null;
        const portableFile = env && typeof env.PORTABLE_EXECUTABLE_FILE === 'string'
            ? env.PORTABLE_EXECUTABLE_FILE.trim()
            : '';
        if (portableFile) {
            return {
                installType: 'win-portable',
                assetName: `WrongNotebook-Win-Portable-${cleanVersion}-x64.exe`,
                targetPath: portableFile,
                autoInstallSupported: true,
            };
        }
        return {
            installType: 'win-nsis',
            assetName: `WrongNotebook-Win-Setup-${cleanVersion}-x64.exe`,
            targetPath: execPath || '',
            autoInstallSupported: true,
        };
    }

    if (platform === 'darwin') {
        if (arch !== 'arm64' && arch !== 'x64') return null;
        const appBundlePath = resolveMacAppBundlePath(execPath);
        const writable = Boolean(appBundlePath) && isPathWritable(appBundlePath, accessSync);
        return {
            installType: 'mac-zip',
            assetName: `WrongNotebook-Mac-${cleanVersion}-${arch}.zip`,
            targetPath: appBundlePath || '',
            autoInstallSupported: writable,
        };
    }

    if (platform === 'linux') {
        const appImagePath = env && typeof env.APPIMAGE === 'string' ? env.APPIMAGE.trim() : '';
        if (appImagePath) {
            const appImageArch = arch === 'arm64' ? 'arm64' : (arch === 'x64' ? 'x86_64' : null);
            if (!appImageArch) return null;
            return {
                installType: 'linux-appimage',
                assetName: `WrongNotebook-Linux-${cleanVersion}-${appImageArch}.AppImage`,
                targetPath: appImagePath,
                autoInstallSupported: isPathWritable(appImagePath, accessSync),
            };
        }
        const debArch = arch === 'arm64' ? 'arm64' : (arch === 'x64' ? 'amd64' : null);
        if (!debArch) return null;
        return {
            installType: 'linux-deb',
            assetName: `WrongNotebook-Linux-${cleanVersion}-${debArch}.deb`,
            targetPath: execPath || '',
            autoInstallSupported: false,
        };
    }

    return null;
}

function autoUpdateSettingsPath(dataDir) {
    return path.join(dataDir, 'config', AUTO_UPDATE_SETTINGS_FILENAME);
}

/** 读取自动更新设置；默认开启，文件不存在或损坏时安全回退到开启 */
function readAutoUpdateSettings(dataDir) {
    if (!dataDir) return { enabled: true };
    try {
        const raw = fs.readFileSync(autoUpdateSettingsPath(dataDir), 'utf8');
        const parsed = JSON.parse(raw);
        return {
            enabled: parsed && typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        };
    } catch {
        return { enabled: true };
    }
}

/** 持久化自动更新开关 */
function writeAutoUpdateSettings(dataDir, settings) {
    const configDir = path.join(dataDir, 'config');
    fs.mkdirSync(configDir, { recursive: true });
    const payload = JSON.stringify({
        enabled: settings && typeof settings.enabled === 'boolean' ? settings.enabled : true,
    }, null, 2);
    fs.writeFileSync(autoUpdateSettingsPath(dataDir), `${payload}\n`, { mode: 0o600 });
}

/** 校验并规范化外部下载链接，只允许 https 协议 */
function assertHttpsUrl(rawUrl, baseUrl) {
    const parsed = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
        throw new Error(`Refusing non-HTTPS update URL: ${parsed.protocol}`);
    }
    return parsed.toString();
}

/** 仅允许 https 重定向的 fetch 封装 */
async function fetchHttpsWithRedirects(initialUrl, {
    method = 'GET',
    headers = {},
    signal,
    fetchImpl = fetch,
    maxRedirects = MAX_REDIRECTS,
} = {}) {
    let currentUrl = assertHttpsUrl(initialUrl);
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
        const response = await fetchImpl(currentUrl, {
            method,
            headers,
            redirect: 'manual',
            signal,
        });
        if (response.status >= 300 && response.status < 400) {
            const location = response.headers && response.headers.get('location');
            if (!location) {
                throw new Error(`Redirect (${response.status}) without Location header from ${currentUrl}`);
            }
            // 释放重定向响应体，避免连接泄漏
            if (response.body && typeof response.body.cancel === 'function') {
                response.body.cancel().catch(() => {});
            }
            currentUrl = assertHttpsUrl(location, currentUrl);
            continue;
        }
        return { response, finalUrl: currentUrl };
    }
    throw new Error(`Too many redirects fetching ${initialUrl}`);
}

/** 探测单个更新源的最新正式版标签与响应耗时 */
async function probeSingleSource(source, {
    timeoutMs = PROBE_TIMEOUT_MS,
    signal,
    fetchImpl = fetch,
    now = () => Date.now(),
} = {}) {
    const startedAt = now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Probe timeout')), timeoutMs);
    const onExternalAbort = () => controller.abort(signal.reason);
    if (signal) {
        if (signal.aborted) {
            clearTimeout(timer);
            return { source, ok: false, tag: null, version: null, latencyMs: 0, error: 'aborted' };
        }
        signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
        let response = await fetchImpl(source.latestUrl, {
            method: 'HEAD',
            redirect: 'manual',
            signal: controller.signal,
        });
        if (response.status === 405) {
            response = await fetchImpl(source.latestUrl, {
                method: 'GET',
                redirect: 'manual',
                signal: controller.signal,
            });
        }
        const location = (response.headers && response.headers.get('location')) || response.url || '';
        if (response.body && typeof response.body.cancel === 'function') {
            response.body.cancel().catch(() => {});
        }
        const tag = parseReleaseTagFromLocation(location);
        const latencyMs = Math.max(0, now() - startedAt);
        if (!tag) {
            return {
                source,
                ok: false,
                tag: null,
                version: null,
                latencyMs,
                error: `HTTP ${response.status} without valid release tag`,
            };
        }
        return {
            source,
            ok: true,
            tag,
            version: tag.replace(/^v/, ''),
            latencyMs,
            error: null,
        };
    } catch (error) {
        return {
            source,
            ok: false,
            tag: null,
            version: null,
            latencyMs: Math.max(0, now() - startedAt),
            error: String((error && error.message) || error),
        };
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
}

/**
 * 从多个探测结果中选择最优更新源：
 *   1. 优先选择版本号最新的源（应对刚发布时 CNB 同步有几分钟延迟的场景）；
 *   2. 版本号相同时，选择网络延迟更低的源为主源，另一个可用源作为下载失败时的自动回退源。
 */
function selectBestSource(probes) {
    const valid = (probes || []).filter((item) => item && item.ok && item.tag && item.version);
    if (valid.length === 0) return null;

    valid.sort((a, b) => {
        const versionDiff = compareCalverVersions(b.version, a.version);
        if (versionDiff !== null && versionDiff !== 0) return versionDiff;
        return a.latencyMs - b.latencyMs;
    });

    const primary = valid[0];
    const fallbacks = valid
        .slice(1)
        .filter((item) => item.tag === primary.tag)
        .map((item) => item.source);

    return {
        tag: primary.tag,
        version: primary.version,
        primarySource: primary.source,
        fallbackSources: fallbacks,
        latencyMs: primary.latencyMs,
        probes,
    };
}

/**
 * 并发探测 GitHub 与 CNB，先成功的一方触发宽限倒计时（默认 1.5 秒），
 * 既能比较双源延迟/版本，又不会因为某一方被墙或超时拖慢检查速度。
 */
async function probeLatestRelease({
    sources = [UPDATE_SOURCES.cnb, UPDATE_SOURCES.github],
    timeoutMs = PROBE_TIMEOUT_MS,
    graceMs = PROBE_RACE_GRACE_MS,
    fetchImpl = fetch,
    now = () => Date.now(),
} = {}) {
    const controllers = sources.map(() => new AbortController());
    let graceTimer = null;
    let firstSucceeded = false;

    const triggerGraceAbort = () => {
        if (firstSucceeded) return;
        firstSucceeded = true;
        graceTimer = setTimeout(() => {
            for (const controller of controllers) {
                if (!controller.signal.aborted) {
                    controller.abort(new Error('Grace window elapsed'));
                }
            }
        }, graceMs);
    };

    try {
        const probes = await Promise.all(
            sources.map((source, idx) =>
                probeSingleSource(source, {
                    timeoutMs,
                    signal: controllers[idx].signal,
                    fetchImpl,
                    now,
                }).then((result) => {
                    if (result.ok) triggerGraceAbort();
                    return result;
                }),
            ),
        );
        return selectBestSource(probes);
    } finally {
        if (graceTimer) clearTimeout(graceTimer);
    }
}

/** 计算本地文件的 SHA-256（小写十六进制） */
function computeFileSha256(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

/** 拉取并解析指定版本的 SHA256SUMS.txt，支持主源失败时自动切换备用源 */
async function fetchSha256Sums({
    tag,
    sources,
    timeoutMs = CHECKSUM_TIMEOUT_MS,
    fetchImpl = fetch,
    onLog = () => {},
}) {
    let lastError = null;
    for (const source of sources) {
        const url = `${source.downloadBaseUrl}/${tag}/SHA256SUMS.txt`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(new Error('SHA256SUMS timeout')), timeoutMs);
        try {
            const { response } = await fetchHttpsWithRedirects(url, {
                method: 'GET',
                signal: controller.signal,
                fetchImpl,
            });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status} fetching ${url}`);
            }
            const text = await response.text();
            if (Buffer.byteLength(text, 'utf8') > MAX_CHECKSUM_BYTES) {
                throw new Error('SHA256SUMS.txt exceeded size limit');
            }
            const sums = parseSha256Sums(text);
            if (sums.size === 0) {
                throw new Error('SHA256SUMS.txt contained no valid entries');
            }
            return { sums, source };
        } catch (error) {
            lastError = error;
            onLog(`[updater] 从 ${source.id} 拉取 SHA256SUMS.txt 失败：${String((error && error.message) || error)}`);
        } finally {
            clearTimeout(timer);
        }
    }
    throw lastError || new Error('Failed to fetch SHA256SUMS.txt from all sources');
}

/** 下载单个文件并流式校验 SHA-256；校验失败时立即删除临时文件 */
async function downloadFileWithSha256({
    url,
    destPath,
    expectedSha256,
    maxBytes = MAX_DOWNLOAD_BYTES,
    timeoutMs = DOWNLOAD_TIMEOUT_MS,
    fetchImpl = fetch,
}) {
    const expected = String(expectedSha256 || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expected)) {
        throw new Error('Invalid expected SHA-256 digest');
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const partPath = `${destPath}.part`;
    try {
        fs.rmSync(partPath, { force: true });
    } catch {
        // 忽略清理失败
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Download timeout')), timeoutMs);

    try {
        const { response } = await fetchHttpsWithRedirects(url, {
            method: 'GET',
            signal: controller.signal,
            fetchImpl,
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} downloading ${url}`);
        }
        const contentLength = Number((response.headers && response.headers.get('content-length')) || '0');
        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
            throw new Error(`Asset too large: ${contentLength} bytes`);
        }

        const hash = crypto.createHash('sha256');
        const out = fs.createWriteStream(partPath, { mode: 0o600 });
        let downloadedBytes = 0;

        try {
            if (response.body && typeof response.body.getReader === 'function') {
                const reader = response.body.getReader();
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (!value) continue;
                    downloadedBytes += value.byteLength;
                    if (downloadedBytes > maxBytes) {
                        await reader.cancel().catch(() => {});
                        throw new Error('Download exceeded maximum allowed size');
                    }
                    hash.update(value);
                    if (!out.write(value)) {
                        await new Promise((resolve, reject) => {
                            out.once('drain', resolve);
                            out.once('error', reject);
                        });
                    }
                }
            } else {
                const buf = Buffer.from(await response.arrayBuffer());
                downloadedBytes = buf.byteLength;
                if (downloadedBytes > maxBytes) {
                    throw new Error('Download exceeded maximum allowed size');
                }
                hash.update(buf);
                out.write(buf);
            }
            await new Promise((resolve, reject) => {
                out.on('error', reject);
                out.end(resolve);
            });
        } catch (streamError) {
            out.destroy();
            throw streamError;
        }

        const actual = hash.digest('hex');
        if (actual !== expected) {
            throw new Error(`SHA-256 mismatch: expected ${expected}, got ${actual}`);
        }

        fs.renameSync(partPath, destPath);
        return { destPath, sha256: actual, bytes: downloadedBytes };
    } catch (error) {
        try {
            fs.rmSync(partPath, { force: true });
        } catch {
            // 忽略清理失败
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

/** 按主源→备用源顺序下载安装包；若本地已存在且 SHA-256 匹配则直接复用 */
async function downloadUpdateAsset({
    tag,
    assetName,
    expectedSha256,
    sources,
    destDir,
    fetchImpl = fetch,
    timeoutMs = DOWNLOAD_TIMEOUT_MS,
    onLog = () => {},
}) {
    const destPath = path.join(destDir, assetName);
    if (fs.existsSync(destPath)) {
        try {
            const existingHash = await computeFileSha256(destPath);
            if (existingHash === expectedSha256.toLowerCase()) {
                onLog(`[updater] 复用本地已校验安装包：${assetName}`);
                return { destPath, source: sources[0], reused: true };
            }
            fs.rmSync(destPath, { force: true });
        } catch {
            // 无法校验则重新下载
        }
    }

    let lastError = null;
    for (const source of sources) {
        const url = `${source.downloadBaseUrl}/${tag}/${encodeURIComponent(assetName)}`;
        onLog(`[updater] 开始从 ${source.id} 下载更新包：${assetName}`);
        try {
            await downloadFileWithSha256({
                url,
                destPath,
                expectedSha256,
                timeoutMs,
                fetchImpl,
            });
            onLog(`[updater] 更新包下载并校验成功（来源：${source.id}）`);
            return { destPath, source, reused: false };
        } catch (error) {
            lastError = error;
            onLog(`[updater] 从 ${source.id} 下载失败：${String((error && error.message) || error)}`);
        }
    }
    throw lastError || new Error('Failed to download update asset from all sources');
}

/** POSIX sh 单引号安全转义 */
function shellQuote(value) {
    return `'${String(value).replace(/'/g, "'\\''")}'`;
}

/** PowerShell 单引号安全转义 */
function psQuote(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * 为各平台生成独立的后台安装脚本，在主进程完全退出后执行静默升级/原子替换：
 *   - Windows NSIS：等待 PID 退出 → 静默执行 /S 覆盖安装 → 按需重启
 *   - Windows Portable：等待 PID 退出 → 重试备份替换 .exe（失败回滚）→ 按需重启
 *   - macOS .zip：等待 PID 退出 → ditto 解压 → 原子替换 .app（失败回滚）→ 清理隔离属性 → 按需重启
 *   - Linux AppImage：等待 PID 退出 → chmod +x → 原子替换 $APPIMAGE（失败回滚）→ 按需重启
 */
function buildInstallScript({
    installType,
    downloadedPath,
    targetPath,
    pid,
    relaunch = false,
    updatesDir,
}) {
    const safePid = Number.isInteger(pid) && pid > 0 ? pid : 0;

    if (installType === 'win-nsis') {
        const scriptPath = path.join(updatesDir, 'apply-update.ps1');
        const relaunchBlock = relaunch && targetPath
            ? `if (Test-Path -LiteralPath ${psQuote(targetPath)}) {\n    Start-Process -FilePath ${psQuote(targetPath)}\n}\n`
            : '';
        const content = [
            '$ErrorActionPreference = "SilentlyContinue"',
            safePid > 0 ? `Wait-Process -Id ${safePid} -Timeout 60 -ErrorAction SilentlyContinue` : '',
            'Start-Sleep -Milliseconds 800',
            `$proc = Start-Process -FilePath ${psQuote(downloadedPath)} -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden`,
            'if ($proc -and $proc.ExitCode -eq 0) {',
            `    Remove-Item -LiteralPath ${psQuote(downloadedPath)} -Force -ErrorAction SilentlyContinue`,
            relaunchBlock ? `    ${relaunchBlock.trim().replace(/\n/g, '\n    ')}` : '',
            '}',
            `Remove-Item -LiteralPath ${psQuote(scriptPath)} -Force -ErrorAction SilentlyContinue`,
        ].filter(Boolean).join('\r\n') + '\r\n';
        return {
            scriptPath,
            content: `\uFEFF${content}`,
            command: 'powershell.exe',
            args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
        };
    }

    if (installType === 'win-portable') {
        const scriptPath = path.join(updatesDir, 'apply-update.ps1');
        const backupPath = `${targetPath}.old`;
        const relaunchBlock = relaunch
            ? `Start-Process -FilePath ${psQuote(targetPath)}`
            : '';
        const content = [
            '$ErrorActionPreference = "Stop"',
            safePid > 0 ? `Wait-Process -Id ${safePid} -Timeout 60 -ErrorAction SilentlyContinue` : '',
            'Start-Sleep -Milliseconds 800',
            `$target = ${psQuote(targetPath)}`,
            `$source = ${psQuote(downloadedPath)}`,
            `$backup = ${psQuote(backupPath)}`,
            '$replaced = $false',
            'for ($i = 0; $i -lt 30; $i++) {',
            '    try {',
            '        if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue }',
            '        if (Test-Path -LiteralPath $target) { Move-Item -LiteralPath $target -Destination $backup -Force }',
            '        Move-Item -LiteralPath $source -Destination $target -Force',
            '        $replaced = $true',
            '        break',
            '    } catch {',
            '        if ((-not (Test-Path -LiteralPath $target)) -and (Test-Path -LiteralPath $backup)) {',
            '            Move-Item -LiteralPath $backup -Destination $target -Force -ErrorAction SilentlyContinue',
            '        }',
            '        Start-Sleep -Milliseconds 500',
            '    }',
            '}',
            'if ($replaced) {',
            '    Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue',
            relaunchBlock ? `    ${relaunchBlock}` : '',
            '}',
            `Remove-Item -LiteralPath ${psQuote(scriptPath)} -Force -ErrorAction SilentlyContinue`,
        ].filter(Boolean).join('\r\n') + '\r\n';
        return {
            scriptPath,
            content: `\uFEFF${content}`,
            command: 'powershell.exe',
            args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
        };
    }

    if (installType === 'mac-zip') {
        const scriptPath = path.join(updatesDir, 'apply-update.sh');
        const extractDir = path.join(updatesDir, 'extract');
        const backupPath = `${targetPath}.backup`;
        const content = [
            '#!/bin/sh',
            'set -u',
            `PID=${safePid}`,
            'WAIT=0',
            'while [ "$PID" -gt 0 ] && kill -0 "$PID" 2>/dev/null && [ "$WAIT" -lt 120 ]; do',
            '  sleep 0.5',
            '  WAIT=$((WAIT + 1))',
            'done',
            `EXTRACT_DIR=${shellQuote(extractDir)}`,
            `ZIP_FILE=${shellQuote(downloadedPath)}`,
            `TARGET_APP=${shellQuote(targetPath)}`,
            `BACKUP_APP=${shellQuote(backupPath)}`,
            'rm -rf "$EXTRACT_DIR"',
            'mkdir -p "$EXTRACT_DIR"',
            'if /usr/bin/ditto -xk "$ZIP_FILE" "$EXTRACT_DIR"; then',
            '  NEW_APP=$(find "$EXTRACT_DIR" -maxdepth 2 -name "*.app" -type d | head -n 1)',
            '  if [ -n "$NEW_APP" ] && [ -d "$NEW_APP" ]; then',
            '    rm -rf "$BACKUP_APP"',
            '    if [ -d "$TARGET_APP" ]; then mv "$TARGET_APP" "$BACKUP_APP"; fi',
            '    if mv "$NEW_APP" "$TARGET_APP"; then',
            '      /usr/bin/xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true',
            '      rm -rf "$BACKUP_APP" "$ZIP_FILE" "$EXTRACT_DIR"',
            relaunch ? '      /usr/bin/open -n "$TARGET_APP" >/dev/null 2>&1 || true' : '',
            '    else',
            '      if [ -d "$BACKUP_APP" ] && [ ! -d "$TARGET_APP" ]; then mv "$BACKUP_APP" "$TARGET_APP"; fi',
            '      rm -rf "$EXTRACT_DIR"',
            '    fi',
            '  fi',
            'fi',
            `rm -f ${shellQuote(scriptPath)}`,
        ].filter(Boolean).join('\n') + '\n';
        return {
            scriptPath,
            content,
            command: '/bin/sh',
            args: [scriptPath],
        };
    }

    if (installType === 'linux-appimage') {
        const scriptPath = path.join(updatesDir, 'apply-update.sh');
        const backupPath = `${targetPath}.old`;
        const content = [
            '#!/bin/sh',
            'set -u',
            `PID=${safePid}`,
            'WAIT=0',
            'while [ "$PID" -gt 0 ] && kill -0 "$PID" 2>/dev/null && [ "$WAIT" -lt 120 ]; do',
            '  sleep 0.5',
            '  WAIT=$((WAIT + 1))',
            'done',
            `NEW_FILE=${shellQuote(downloadedPath)}`,
            `TARGET_FILE=${shellQuote(targetPath)}`,
            `BACKUP_FILE=${shellQuote(backupPath)}`,
            'chmod 0755 "$NEW_FILE"',
            'rm -f "$BACKUP_FILE"',
            'if [ -f "$TARGET_FILE" ]; then mv -f "$TARGET_FILE" "$BACKUP_FILE"; fi',
            'if mv -f "$NEW_FILE" "$TARGET_FILE"; then',
            '  rm -f "$BACKUP_FILE"',
            relaunch ? '  nohup "$TARGET_FILE" >/dev/null 2>&1 &' : '',
            'else',
            '  if [ -f "$BACKUP_FILE" ] && [ ! -f "$TARGET_FILE" ]; then mv -f "$BACKUP_FILE" "$TARGET_FILE"; fi',
            'fi',
            `rm -f ${shellQuote(scriptPath)}`,
        ].filter(Boolean).join('\n') + '\n';
        return {
            scriptPath,
            content,
            command: '/bin/sh',
            args: [scriptPath],
        };
    }

    return null;
}

/** 清理更新缓存目录中低于等于当前版本或不再需要的旧版本子目录 */
function cleanupStaleUpdateDirs(updatesDir, currentVersion, keepVersion = null) {
    if (!updatesDir || !fs.existsSync(updatesDir)) return;
    let entries = [];
    try {
        entries = fs.readdirSync(updatesDir, { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (keepVersion && entry.name === keepVersion) continue;
        if (entry.name === 'extract') {
            fs.rmSync(path.join(updatesDir, entry.name), { recursive: true, force: true });
            continue;
        }
        const diff = compareCalverVersions(entry.name, currentVersion);
        if (diff !== null && diff <= 0) {
            fs.rmSync(path.join(updatesDir, entry.name), { recursive: true, force: true });
        }
    }
}

/**
 * 创建桌面端自动更新控制器：
 *   - 负责定时检查、双源择优、后台静默下载校验以及退出时零干预安装。
 */
function createAutoUpdater({
    currentVersion,
    dataDir,
    isPackaged = false,
    platform = process.platform,
    arch = process.arch,
    execPath = process.execPath,
    env = process.env,
    pid = process.pid,
    sources = [UPDATE_SOURCES.cnb, UPDATE_SOURCES.github],
    checkDelayMs = DEFAULT_CHECK_DELAY_MS,
    checkIntervalMs = DEFAULT_CHECK_INTERVAL_MS,
    fetchImpl = fetch,
    spawnImpl = spawn,
    onLog = () => {},
    onStateChange = () => {},
    onUpdateReady = () => {},
}) {
    const updatesDir = path.join(dataDir, UPDATES_DIR_NAME);
    let enabled = !isAutoUpdateEnvDisabled(env) && readAutoUpdateSettings(dataDir).enabled;
    let pendingUpdate = null;
    let inFlight = null;
    let startupTimer = null;
    let intervalTimer = null;
    let applied = false;

    const getState = () => ({
        enabled,
        envDisabled: isAutoUpdateEnvDisabled(env),
        checking: Boolean(inFlight),
        pendingUpdate: pendingUpdate ? { ...pendingUpdate } : null,
    });

    const notifyState = () => {
        try {
            onStateChange(getState());
        } catch {
            // 忽略监听回调异常
        }
    };

    /** 执行一次完整的“双源探测 → SHA256SUMS 校验 → 静默下载”流程 */
    async function checkAndDownload({ manual = false } = {}) {
        if (inFlight) return inFlight;

        const run = async () => {
            if (!manual && (!enabled || !isPackaged || isAutoUpdateEnvDisabled(env))) {
                return { status: 'skipped', reason: 'disabled-or-unpackaged' };
            }
            if (!parseCalverVersion(currentVersion)) {
                onLog(`[updater] 当前版本（${currentVersion}）非正式日期版本号，跳过自动更新`);
                return { status: 'skipped', reason: 'non-calver-version' };
            }

            onLog(`[updater] 开始检查更新（当前版本 v${currentVersion}）`);
            const probe = await probeLatestRelease({ sources, fetchImpl });
            if (!probe) {
                onLog('[updater] GitHub 与 CNB 均不可达，本次检查结束');
                return { status: 'error', reason: 'network-unavailable' };
            }

            onLog(
                `[updater] 最新版本 v${probe.version}，自动选择更新源：${probe.primarySource.id}` +
                `（延迟 ${probe.latencyMs}ms，备用源：${probe.fallbackSources.map((s) => s.id).join(',') || '无'}）`,
            );

            if (!isNewerVersion(currentVersion, probe.version)) {
                cleanupStaleUpdateDirs(updatesDir, currentVersion);
                return {
                    status: 'up-to-date',
                    currentVersion,
                    latestVersion: probe.version,
                    source: probe.primarySource.id,
                };
            }

            if (pendingUpdate && pendingUpdate.version === probe.version && fs.existsSync(pendingUpdate.downloadedPath)) {
                return { status: 'ready', update: { ...pendingUpdate } };
            }

            const target = resolveUpdateTarget({
                platform,
                arch,
                execPath,
                env,
                version: probe.version,
            });
            if (!target) {
                onLog(`[updater] 当前平台 ${platform}/${arch} 暂无匹配的安装包`);
                return {
                    status: 'unsupported',
                    latestVersion: probe.version,
                    source: probe.primarySource.id,
                };
            }

            const orderedSources = [probe.primarySource, ...probe.fallbackSources];
            const releaseUrl = `${probe.primarySource.downloadBaseUrl.replace(/\/download$/, '/tag')}/${probe.tag}`;

            if (!target.autoInstallSupported) {
                onLog(`[updater] 检测到新版本 v${probe.version}，当前安装形态（${target.installType}）不支持静默覆盖，需手动升级`);
                return {
                    status: 'manual-required',
                    latestVersion: probe.version,
                    tag: probe.tag,
                    installType: target.installType,
                    assetName: target.assetName,
                    source: probe.primarySource.id,
                    releaseUrl,
                };
            }

            const { sums } = await fetchSha256Sums({
                tag: probe.tag,
                sources: orderedSources,
                fetchImpl,
                onLog,
            });
            const expectedSha256 = sums.get(target.assetName);
            if (!expectedSha256) {
                onLog(`[updater] SHA256SUMS.txt 中缺少 ${target.assetName}，等待镜像同步完成`);
                return { status: 'error', reason: 'asset-missing-in-checksums' };
            }

            const versionDir = path.join(updatesDir, probe.version);
            const downloadResult = await downloadUpdateAsset({
                tag: probe.tag,
                assetName: target.assetName,
                expectedSha256,
                sources: orderedSources,
                destDir: versionDir,
                fetchImpl,
                onLog,
            });

            cleanupStaleUpdateDirs(updatesDir, currentVersion, probe.version);

            pendingUpdate = {
                version: probe.version,
                tag: probe.tag,
                source: downloadResult.source.id,
                installType: target.installType,
                assetName: target.assetName,
                downloadedPath: downloadResult.destPath,
                targetPath: target.targetPath,
                sha256: expectedSha256,
                autoInstallSupported: true,
                releaseUrl,
            };

            onLog(`[updater] 新版本 v${probe.version} 已就绪，将在退出或重启时自动安装`);
            try {
                onUpdateReady({ ...pendingUpdate });
            } catch {
                // 忽略回调异常
            }
            return { status: 'ready', update: { ...pendingUpdate } };
        };

        inFlight = run()
            .catch((error) => {
                onLog(`[updater] 检查或下载更新失败：${String((error && error.message) || error)}`);
                return { status: 'error', reason: String((error && error.message) || error) };
            })
            .finally(() => {
                inFlight = null;
                notifyState();
            });
        notifyState();
        return inFlight;
    }

    /** 启动后台定时自动检查（默认延迟 15 秒，之后每 4 小时检查一次） */
    function start() {
        stop();
        cleanupStaleUpdateDirs(updatesDir, currentVersion);
        if (!enabled || !isPackaged || isAutoUpdateEnvDisabled(env)) return;

        startupTimer = setTimeout(() => {
            startupTimer = null;
            void checkAndDownload({ manual: false });
        }, checkDelayMs);
        if (typeof startupTimer.unref === 'function') startupTimer.unref();

        intervalTimer = setInterval(() => {
            void checkAndDownload({ manual: false });
        }, checkIntervalMs);
        if (typeof intervalTimer.unref === 'function') intervalTimer.unref();
    }

    function stop() {
        if (startupTimer) {
            clearTimeout(startupTimer);
            startupTimer = null;
        }
        if (intervalTimer) {
            clearInterval(intervalTimer);
            intervalTimer = null;
        }
    }

    function setEnabled(nextEnabled) {
        if (isAutoUpdateEnvDisabled(env)) return false;
        enabled = Boolean(nextEnabled);
        writeAutoUpdateSettings(dataDir, { enabled });
        if (enabled) start();
        else stop();
        notifyState();
        return enabled;
    }

    /** 在应用退出前派生独立的静默安装进程，零人工干预完成更新 */
    function applyPendingUpdate({ relaunch = false } = {}) {
        if (applied || !pendingUpdate || !pendingUpdate.autoInstallSupported) return false;
        if (!fs.existsSync(pendingUpdate.downloadedPath)) return false;

        const scriptSpec = buildInstallScript({
            installType: pendingUpdate.installType,
            downloadedPath: pendingUpdate.downloadedPath,
            targetPath: pendingUpdate.targetPath,
            pid,
            relaunch,
            updatesDir,
        });
        if (!scriptSpec) return false;

        fs.mkdirSync(updatesDir, { recursive: true });
        fs.writeFileSync(scriptSpec.scriptPath, scriptSpec.content, { mode: 0o700 });
        const child = spawnImpl(scriptSpec.command, scriptSpec.args, {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
        });
        if (child && typeof child.unref === 'function') child.unref();
        applied = true;
        onLog(`[updater] 已启动后台静默安装（v${pendingUpdate.version}，relaunch=${relaunch}）`);
        return true;
    }

    return {
        start,
        stop,
        getState,
        setEnabled,
        checkAndDownload,
        applyPendingUpdate,
        getPendingUpdate: () => (pendingUpdate ? { ...pendingUpdate } : null),
    };
}

module.exports = {
    GITHUB_REPO,
    CNB_REPO,
    UPDATE_SOURCES,
    DEFAULT_CHECK_DELAY_MS,
    DEFAULT_CHECK_INTERVAL_MS,
    PROBE_TIMEOUT_MS,
    PROBE_RACE_GRACE_MS,
    AUTO_UPDATE_SETTINGS_FILENAME,
    isAutoUpdateEnvDisabled,
    parseCalverVersion,
    compareCalverVersions,
    isNewerVersion,
    parseReleaseTagFromLocation,
    parseSha256Sums,
    resolveMacAppBundlePath,
    resolveUpdateTarget,
    readAutoUpdateSettings,
    writeAutoUpdateSettings,
    probeSingleSource,
    selectBestSource,
    probeLatestRelease,
    computeFileSha256,
    fetchSha256Sums,
    downloadFileWithSha256,
    downloadUpdateAsset,
    shellQuote,
    psQuote,
    buildInstallScript,
    cleanupStaleUpdateDirs,
    createAutoUpdater,
};
