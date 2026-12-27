#!/usr/bin/env node
/**
 * 将 GitHub Release 产物同步到 CNB（cnb.cool）同名 Tag Release。
 * 用法：
 *   CNB_TOKEN=xxx node scripts/package/cnb-release.mjs \
 *     --repo margrop/wrong-notebook \
 *     --tag v2026.12.26 \
 *     --assets-dir release-assets \
 *     [--body-file release-notes.md] \
 *     [--target-commitish main] \
 *     [--api-base https://api.cnb.cool]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_CNB_API_BASE = 'https://api.cnb.cool';
const REPO_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;
const TAG_RE = /^v[0-9A-Za-z][0-9A-Za-z.+-]*$/;

/** 规范化并校验 CNB 仓库 slug（如 margrop/wrong-notebook 或 org/group/repo） */
export function normalizeRepoSlug(rawRepo) {
    const cleaned = String(rawRepo || '')
        .trim()
        .replace(/^https?:\/\/(?:api\.)?cnb\.cool\//i, '')
        .replace(/\.git$/i, '')
        .replace(/^\/+|\/+$/g, '');
    const segments = cleaned.split('/').filter(Boolean);
    if (segments.length < 2 || segments.some((s) => s === '.' || s === '..' || !REPO_SEGMENT_RE.test(s))) {
        throw new Error(`Invalid CNB repository slug: ${rawRepo}`);
    }
    return segments.join('/');
}

/** 校验 Release 标签名 */
export function normalizeTagName(rawTag) {
    const tag = String(rawTag || '').trim();
    if (!TAG_RE.test(tag)) {
        throw new Error(`Invalid release tag: ${rawTag}`);
    }
    return tag;
}

/** 规范化 CNB 附件确认 URL，并在缺失 ttl 参数时补齐 ttl=0（永久保留） */
export function resolveVerifyUrl(apiBase, verifyUrl) {
    const raw = String(verifyUrl || '').trim();
    if (!raw) {
        throw new Error('Missing verify_url in CNB asset upload response');
    }
    const base = String(apiBase || DEFAULT_CNB_API_BASE).replace(/\/+$/, '');
    const resolved = /^https?:\/\//i.test(raw)
        ? new URL(raw)
        : new URL(raw.startsWith('/') ? `${base}${raw}` : `${base}/${raw}`);
    if (!resolved.searchParams.has('ttl')) {
        resolved.searchParams.set('ttl', '0');
    }
    return resolved.toString();
}

async function readErrorBody(resp) {
    try {
        const text = await resp.text();
        return text.slice(0, 400);
    } catch {
        return '';
    }
}

/** 查询同名 Tag Release；不存在时自动创建 */
export async function ensureCnbRelease({
    apiBase = DEFAULT_CNB_API_BASE,
    repo,
    token,
    tag,
    name,
    body = '',
    targetCommitish = 'main',
    prerelease = false,
    fetchImpl = fetch,
}) {
    const slug = normalizeRepoSlug(repo);
    const cleanTag = normalizeTagName(tag);
    if (!token) throw new Error('Missing CNB_TOKEN');
    const base = String(apiBase || DEFAULT_CNB_API_BASE).replace(/\/+$/, '');
    const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
    };

    const getUrl = `${base}/${slug}/-/releases/tags/${encodeURIComponent(cleanTag)}`;
    const getResp = await fetchImpl(getUrl, { method: 'GET', headers });
    if (getResp.ok) {
        const existing = await getResp.json();
        if (!existing?.id) {
            throw new Error(`CNB existing release missing id for tag ${cleanTag}`);
        }
        return { release: existing, created: false };
    }
    if (getResp.status !== 404) {
        throw new Error(`CNB GET release failed (${getResp.status}): ${await readErrorBody(getResp)}`);
    }

    const createUrl = `${base}/${slug}/-/releases`;
    const payload = {
        tag_name: cleanTag,
        target_commitish: targetCommitish,
        name: name || cleanTag,
        body,
        draft: false,
        prerelease: Boolean(prerelease),
        make_latest: prerelease ? 'false' : 'true',
    };
    const createResp = await fetchImpl(createUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
    });
    if (!createResp.ok) {
        throw new Error(`CNB POST release failed (${createResp.status}): ${await readErrorBody(createResp)}`);
    }
    const createdRelease = await createResp.json();
    if (!createdRelease?.id) {
        throw new Error(`CNB created release missing id for tag ${cleanTag}`);
    }
    return { release: createdRelease, created: true };
}

/** 单次执行：申请预签名 URL -> 无鉴权 PUT 二进制 -> 携带 Bearer Token 确认提交 */
async function uploadCnbAssetOnce({
    apiBase,
    slug,
    token,
    releaseId,
    filePath,
    overwrite,
    fetchImpl,
}) {
    const base = String(apiBase || DEFAULT_CNB_API_BASE).replace(/\/+$/, '');
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
        throw new Error(`Not a regular file: ${filePath}`);
    }
    const assetName = path.basename(filePath);
    const authHeaders = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
    };

    const urlEndpoint = `${base}/${slug}/-/releases/${encodeURIComponent(String(releaseId))}/asset-upload-url`;
    const urlResp = await fetchImpl(urlEndpoint, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
            asset_name: assetName,
            overwrite: Boolean(overwrite),
            size: stat.size,
            ttl: 0,
        }),
    });
    if (!urlResp.ok) {
        throw new Error(`CNB asset-upload-url failed for ${assetName} (${urlResp.status}): ${await readErrorBody(urlResp)}`);
    }
    const uploadMeta = await urlResp.json();
    if (!uploadMeta?.upload_url || !uploadMeta?.verify_url) {
        throw new Error(`CNB asset-upload-url response incomplete for ${assetName}`);
    }

    // 预签名 COS URL 禁止附带 Authorization 头；openAsBlob 按句柄流式上传，避免大文件占满内存
    const fileBlob = await fs.openAsBlob(filePath, { type: 'application/octet-stream' });
    const putResp = await fetchImpl(uploadMeta.upload_url, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(stat.size),
        },
        body: fileBlob,
    });
    if (!putResp.ok) {
        throw new Error(`CNB asset PUT failed for ${assetName} (${putResp.status}): ${await readErrorBody(putResp)}`);
    }

    const verifyUrl = resolveVerifyUrl(base, uploadMeta.verify_url);
    const verifyResp = await fetchImpl(verifyUrl, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
        },
    });
    if (!verifyResp.ok) {
        throw new Error(`CNB asset verify failed for ${assetName} (${verifyResp.status}): ${await readErrorBody(verifyResp)}`);
    }

    return { name: assetName, size: stat.size };
}

/** 上传单个 Release 附件（带失败重试） */
export async function uploadCnbAsset({
    apiBase = DEFAULT_CNB_API_BASE,
    repo,
    token,
    releaseId,
    filePath,
    overwrite = true,
    fetchImpl = fetch,
    retries = 3,
    retryDelayMs = 2000,
}) {
    const slug = normalizeRepoSlug(repo);
    if (!token) throw new Error('Missing CNB_TOKEN');
    if (!releaseId) throw new Error('Missing releaseId');

    const maxAttempts = Math.max(1, Number(retries) || 1);
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await uploadCnbAssetOnce({
                apiBase,
                slug,
                token,
                releaseId,
                filePath,
                overwrite,
                fetchImpl,
            });
        } catch (err) {
            lastError = err;
            if (attempt < maxAttempts && retryDelayMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
            }
        }
    }
    throw lastError;
}

/** 同步指定目录下所有文件到 CNB Release */
export async function syncCnbRelease({
    apiBase = DEFAULT_CNB_API_BASE,
    repo,
    token,
    tag,
    name,
    body = '',
    targetCommitish = 'main',
    prerelease = false,
    assetsDir,
    overwrite = true,
    fetchImpl = fetch,
    retries = 3,
    retryDelayMs = 2000,
    log = (msg) => console.log(msg),
}) {
    const slug = normalizeRepoSlug(repo);
    const cleanTag = normalizeTagName(tag);
    if (!assetsDir || !fs.existsSync(assetsDir)) {
        throw new Error(`Assets directory does not exist: ${assetsDir}`);
    }
    const files = fs.readdirSync(assetsDir)
        .map((entry) => path.join(assetsDir, entry))
        .filter((fullPath) => fs.statSync(fullPath).isFile())
        .sort((a, b) => {
            const nameA = path.basename(a);
            const nameB = path.basename(b);
            // SHA256SUMS.txt 放最后上传，便于外部监听方以校验和文件出现作为全部产物就绪信号
            if (nameA === 'SHA256SUMS.txt' && nameB !== 'SHA256SUMS.txt') return 1;
            if (nameB === 'SHA256SUMS.txt' && nameA !== 'SHA256SUMS.txt') return -1;
            return nameA < nameB ? -1 : nameA > nameB ? 1 : 0;
        });

    if (files.length === 0) {
        throw new Error(`No release asset files found in ${assetsDir}`);
    }

    const { release, created } = await ensureCnbRelease({
        apiBase,
        repo: slug,
        token,
        tag: cleanTag,
        name: name || cleanTag,
        body,
        targetCommitish,
        prerelease,
        fetchImpl,
    });
    log(`CNB Release ${cleanTag} (${created ? '已创建' : '已存在'}) id=${release.id}`);

    const uploaded = [];
    for (const filePath of files) {
        const result = await uploadCnbAsset({
            apiBase,
            repo: slug,
            token,
            releaseId: release.id,
            filePath,
            overwrite,
            fetchImpl,
            retries,
            retryDelayMs,
        });
        uploaded.push(result);
        log(`已同步附件: ${result.name} (${(result.size / (1024 * 1024)).toFixed(1)} MB)`);
    }

    return {
        releaseId: String(release.id),
        tag: cleanTag,
        created,
        uploaded,
        count: uploaded.length,
    };
}

function parseArgs(argv) {
    const options = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (
            arg === '--repo'
            || arg === '--tag'
            || arg === '--name'
            || arg === '--assets-dir'
            || arg === '--body-file'
            || arg === '--target-commitish'
            || arg === '--api-base'
        ) {
            options[arg.slice(2)] = argv[++i];
        } else if (arg === '--prerelease') {
            options.prerelease = true;
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const opts = parseArgs(process.argv.slice(2));
    const token = process.env.CNB_TOKEN || '';
    if (!opts.repo || !opts.tag || !opts['assets-dir'] || !token) {
        console.error(
            'Usage: CNB_TOKEN=<token> node scripts/package/cnb-release.mjs --repo <slug> --tag <vX.Y.Z> --assets-dir <dir> [--body-file <file>] [--target-commitish main]',
        );
        process.exit(1);
    }
    const body = opts['body-file'] && fs.existsSync(opts['body-file'])
        ? fs.readFileSync(opts['body-file'], 'utf8')
        : '';
    syncCnbRelease({
        apiBase: opts['api-base'] || DEFAULT_CNB_API_BASE,
        repo: opts.repo,
        token,
        tag: opts.tag,
        name: opts.name || opts.tag,
        body,
        targetCommitish: opts['target-commitish'] || 'main',
        prerelease: Boolean(opts.prerelease),
        assetsDir: opts['assets-dir'],
    }).catch((err) => {
        console.error(err instanceof Error ? err.message : String(err));
        process.exit(1);
    });
}
