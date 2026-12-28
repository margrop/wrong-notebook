#!/usr/bin/env node
/**
 * 将正式版全量各平台安装包与校验和自动上传至百度网盘开放平台（xpan）固定共享目录，
 * 并在新版全部上传成功后清理旧版文件。
 *
 * 用法：
 *   BAIDU_PAN_APP_KEY=xxx BAIDU_PAN_SECRET_KEY=xxx BAIDU_PAN_REFRESH_TOKEN=xxx \
 *   node scripts/package/baidu-pan-upload.mjs \
 *     --dir "/apps/小马错题本/最新正式版" \
 *     --assets-dir assets \
 *     [--prune-old]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const OAUTH_TOKEN_URL = 'https://openapi.baidu.com/oauth/2.0/token';
export const XPAN_FILE_URL = 'https://pan.baidu.com/rest/2.0/xpan/file';
export const PCS_UPLOAD_URL = 'https://d.pcs.baidu.com/rest/2.0/pcs/superfile2';
export const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4 MiB：兼容普通用户与 SVIP，165 MB 约 42 片

/** 默认上传全部正式版产物（传入 patterns 时可按正则筛选） */
export const DEFAULT_BAIDU_ASSET_PATTERNS = null;

/** 校验并规范化百度网盘目标目录（必须位于 /apps/<应用名>/ 下） */
export function normalizeBaiduDir(rawDir) {
    const cleaned = String(rawDir || '').trim().replace(/\/+$/, '');
    if (!cleaned.startsWith('/apps/') || cleaned.split('/').filter(Boolean).length < 2) {
        throw new Error(`Invalid Baidu Pan directory (must be under /apps/<app>/): ${rawDir}`);
    }
    if (cleaned.includes('..')) {
        throw new Error(`Invalid Baidu Pan directory: ${rawDir}`);
    }
    return cleaned;
}

/** 扫描需要同步到百度网盘目录的全部安装包文件（SHA256SUMS.txt 排最后上传） */
export function selectBaiduAssets(assetsDir, patterns = DEFAULT_BAIDU_ASSET_PATTERNS) {
    if (!assetsDir || !fs.existsSync(assetsDir)) {
        throw new Error(`Assets directory does not exist: ${assetsDir}`);
    }
    return fs.readdirSync(assetsDir)
        .filter((name) => !patterns || patterns.some((re) => re.test(name)))
        .map((name) => path.join(assetsDir, name))
        .filter((fullPath) => fs.statSync(fullPath).isFile())
        .sort((a, b) => {
            const nameA = path.basename(a);
            const nameB = path.basename(b);
            if (nameA === 'SHA256SUMS.txt' && nameB !== 'SHA256SUMS.txt') return 1;
            if (nameB === 'SHA256SUMS.txt' && nameA !== 'SHA256SUMS.txt') return -1;
            return nameA < nameB ? -1 : nameA > nameB ? 1 : 0;
        });
}

/** 计算文件按 4 MiB 切分后的各分片 MD5 列表 */
export function computeBlockMd5List(filePath, chunkSize = CHUNK_SIZE_BYTES) {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
        throw new Error(`Not a regular file: ${filePath}`);
    }
    const fd = fs.openSync(filePath, 'r');
    const blocks = [];
    const buf = Buffer.allocUnsafe(Math.min(chunkSize, Math.max(stat.size, 1)));
    try {
        let offset = 0;
        if (stat.size === 0) {
            blocks.push(crypto.createHash('md5').update(Buffer.alloc(0)).digest('hex'));
            return { size: 0, blocks };
        }
        while (offset < stat.size) {
            const toRead = Math.min(chunkSize, stat.size - offset);
            const bytesRead = fs.readSync(fd, buf, 0, toRead, offset);
            if (bytesRead <= 0) break;
            blocks.push(crypto.createHash('md5').update(buf.subarray(0, bytesRead)).digest('hex'));
            offset += bytesRead;
        }
        return { size: stat.size, blocks };
    } finally {
        fs.closeSync(fd);
    }
}

function readChunkBuffer(filePath, partSeq, chunkSize, fileSize) {
    const offset = partSeq * chunkSize;
    const toRead = Math.min(chunkSize, fileSize - offset);
    const buf = Buffer.allocUnsafe(toRead);
    const fd = fs.openSync(filePath, 'r');
    try {
        const bytesRead = fs.readSync(fd, buf, 0, toRead, offset);
        return buf.subarray(0, bytesRead);
    } finally {
        fs.closeSync(fd);
    }
}

/** 使用 refresh_token 刷新百度网盘 access_token */
export async function refreshAccessToken({
    appKey,
    secretKey,
    refreshToken,
    fetchImpl = fetch,
}) {
    if (!appKey || !secretKey || !refreshToken) {
        throw new Error('Missing BAIDU_PAN_APP_KEY, BAIDU_PAN_SECRET_KEY, or BAIDU_PAN_REFRESH_TOKEN');
    }
    const params = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: appKey,
        client_secret: secretKey,
    });
    const resp = await fetchImpl(`${OAUTH_TOKEN_URL}?${params.toString()}`, { method: 'GET' });
    const data = await resp.json();
    if (!resp.ok || data.error || !data.access_token) {
        throw new Error(`Baidu OAuth refresh failed: ${data.error_description || data.error || resp.status}`);
    }
    return {
        accessToken: String(data.access_token),
        refreshToken: String(data.refresh_token || refreshToken),
        expiresIn: Number(data.expires_in || 0),
    };
}

/** 构造表单 POST 请求（xpan 接口要求 application/x-www-form-urlencoded） */
async function xpanPost(method, accessToken, formFields, fetchImpl, extraQuery = {}) {
    const query = new URLSearchParams({ method, access_token: accessToken, ...extraQuery });
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(formFields)) {
        body.set(k, String(v));
    }
    const resp = await fetchImpl(`${XPAN_FILE_URL}?${query.toString()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
    });
    const data = await resp.json();
    if (!resp.ok || (typeof data.errno === 'number' && data.errno !== 0)) {
        throw new Error(`Baidu xpan ${method} failed (errno=${data.errno ?? resp.status}): ${JSON.stringify(data).slice(0, 300)}`);
    }
    return data;
}

/** 上传单个文件（precreate -> superfile2 分片上传 -> create） */
export async function uploadBaiduFile({
    accessToken,
    remoteDir,
    filePath,
    chunkSize = CHUNK_SIZE_BYTES,
    fetchImpl = fetch,
    retries = 3,
    retryDelayMs = 2000,
}) {
    const dir = normalizeBaiduDir(remoteDir);
    const fileName = path.basename(filePath);
    const remotePath = `${dir}/${fileName}`;
    const { size, blocks } = computeBlockMd5List(filePath, chunkSize);
    const blockListJson = JSON.stringify(blocks);

    // rtype=3 表示覆盖同名文件
    const pre = await xpanPost('precreate', accessToken, {
        path: remotePath,
        size: String(size),
        isdir: '0',
        autoinit: '1',
        rtype: '3',
        block_list: blockListJson,
    }, fetchImpl);

    // return_type=2 表示云端秒传成功，无需上传分片
    if (pre.return_type === 2) {
        return { name: fileName, path: remotePath, size, rapidUpload: true };
    }

    const uploadId = pre.uploadid;
    if (!uploadId) {
        throw new Error(`Baidu precreate missing uploadid for ${fileName}`);
    }

    const neededParts = Array.isArray(pre.block_list) && pre.block_list.length > 0
        ? pre.block_list.map(Number)
        : blocks.map((_, idx) => idx);

    const maxAttempts = Math.max(1, Number(retries) || 1);
    for (const partSeq of neededParts) {
        let lastErr;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                const chunk = readChunkBuffer(filePath, partSeq, chunkSize, size);
                const form = new FormData();
                form.append('file', new Blob([chunk], { type: 'application/octet-stream' }), fileName);
                const query = new URLSearchParams({
                    method: 'upload',
                    access_token: accessToken,
                    type: 'tmpfile',
                    path: remotePath,
                    uploadid: String(uploadId),
                    partseq: String(partSeq),
                });
                const upResp = await fetchImpl(`${PCS_UPLOAD_URL}?${query.toString()}`, {
                    method: 'POST',
                    body: form,
                });
                const upData = await upResp.json();
                if (!upResp.ok || upData.error_code) {
                    throw new Error(`PCS part ${partSeq} failed (${upData.error_code ?? upResp.status}): ${upData.error_msg || ''}`);
                }
                lastErr = null;
                break;
            } catch (err) {
                lastErr = err;
                if (attempt < maxAttempts && retryDelayMs > 0) {
                    await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
                }
            }
        }
        if (lastErr) throw lastErr;
    }

    await xpanPost('create', accessToken, {
        path: remotePath,
        size: String(size),
        isdir: '0',
        rtype: '3',
        uploadid: String(uploadId),
        block_list: blockListJson,
    }, fetchImpl);

    return { name: fileName, path: remotePath, size, rapidUpload: false };
}

/** 清理目标目录中不属于本次新版文件列表的旧文件 */
export async function pruneOldBaiduFiles({
    accessToken,
    remoteDir,
    keepFileNames,
    fetchImpl = fetch,
}) {
    const dir = normalizeBaiduDir(remoteDir);
    const keep = new Set(keepFileNames);
    const query = new URLSearchParams({
        method: 'list',
        access_token: accessToken,
        dir,
        limit: '1000',
    });
    const listResp = await fetchImpl(`${XPAN_FILE_URL}?${query.toString()}`, { method: 'GET' });
    const listData = await listResp.json();
    // errno=-9 表示目录暂不存在，无需清理
    if (listData.errno === -9) {
        return { deleted: [] };
    }
    if (!listResp.ok || (typeof listData.errno === 'number' && listData.errno !== 0)) {
        throw new Error(`Baidu xpan list failed (errno=${listData.errno ?? listResp.status})`);
    }
    const stalePaths = (listData.list || [])
        .filter((item) => item && item.isdir === 0 && !keep.has(item.server_filename))
        .map((item) => item.path);

    if (stalePaths.length === 0) {
        return { deleted: [] };
    }

    await xpanPost(
        'filemanager',
        accessToken,
        {
            async: '0',
            filelist: JSON.stringify(stalePaths),
        },
        fetchImpl,
        { opera: 'delete' },
    );
    return { deleted: stalePaths };
}

/** 完整流程：刷新 token -> 上传新版常用安装包 -> 全部成功后清理旧版文件 */
export async function syncBaiduPanRelease({
    appKey,
    secretKey,
    refreshToken,
    remoteDir,
    assetsDir,
    pruneOld = true,
    chunkSize = CHUNK_SIZE_BYTES,
    fetchImpl = fetch,
    retries = 3,
    retryDelayMs = 2000,
    onRefreshToken,
    log = (msg) => console.log(msg),
}) {
    const dir = normalizeBaiduDir(remoteDir);
    const files = selectBaiduAssets(assetsDir);
    if (files.length === 0) {
        throw new Error(`No matching Baidu Pan release assets found in ${assetsDir}`);
    }

    const tokenData = await refreshAccessToken({
        appKey,
        secretKey,
        refreshToken,
        fetchImpl,
    });
    const { accessToken } = tokenData;
    // 百度网盘 refresh_token 为一次性轮转：在开始上传前立即回调持久化新令牌，避免中途失败导致令牌丢失
    if (typeof onRefreshToken === 'function' && tokenData.refreshToken) {
        await onRefreshToken(tokenData.refreshToken);
    }

    const uploaded = [];
    for (const filePath of files) {
        const res = await uploadBaiduFile({
            accessToken,
            remoteDir: dir,
            filePath,
            chunkSize,
            fetchImpl,
            retries,
            retryDelayMs,
        });
        uploaded.push(res);
        log(`已上传百度网盘: ${res.name} (${(res.size / (1024 * 1024)).toFixed(1)} MB${res.rapidUpload ? '，秒传' : ''})`);
    }

    let deleted = [];
    if (pruneOld) {
        const pruned = await pruneOldBaiduFiles({
            accessToken,
            remoteDir: dir,
            keepFileNames: uploaded.map((u) => u.name),
            fetchImpl,
        });
        deleted = pruned.deleted;
        if (deleted.length > 0) {
            log(`已清理旧版文件 ${deleted.length} 个`);
        }
    }

    return { dir, uploaded, deleted };
}

function parseArgs(argv) {
    const options = { pruneOld: true };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--dir' || arg === '--assets-dir' || arg === '--save-refresh-token-file') {
            options[arg.slice(2)] = argv[++i];
        } else if (arg === '--no-prune-old') {
            options.pruneOld = false;
        } else if (arg === '--prune-old') {
            options.pruneOld = true;
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const opts = parseArgs(process.argv.slice(2));
    const appKey = process.env.BAIDU_PAN_APP_KEY || '';
    const secretKey = process.env.BAIDU_PAN_SECRET_KEY || '';
    const refreshToken = process.env.BAIDU_PAN_REFRESH_TOKEN || '';
    if (!opts.dir || !opts['assets-dir'] || !appKey || !secretKey || !refreshToken) {
        console.error(
            'Usage: BAIDU_PAN_APP_KEY=... BAIDU_PAN_SECRET_KEY=... BAIDU_PAN_REFRESH_TOKEN=... node scripts/package/baidu-pan-upload.mjs --dir /apps/<app>/latest --assets-dir <dir> [--save-refresh-token-file <path>]',
        );
        process.exit(1);
    }
    const saveRefreshFile = opts['save-refresh-token-file'] || '';
    syncBaiduPanRelease({
        appKey,
        secretKey,
        refreshToken,
        remoteDir: opts.dir,
        assetsDir: opts['assets-dir'],
        pruneOld: opts.pruneOld,
        onRefreshToken: saveRefreshFile
            ? (nextToken) => {
                fs.writeFileSync(saveRefreshFile, nextToken, { encoding: 'utf8', mode: 0o600 });
            }
            : undefined,
    }).catch((err) => {
        console.error(err instanceof Error ? err.message : String(err));
        process.exit(1);
    });
}
