import "server-only";

import { existsSync } from "node:fs";
import { z } from "zod";
import { getAppVersion } from "@/lib/app-version";
import { createLogger } from "@/lib/logger";
import { assertSafeExternalUrl } from "@/lib/outbound-url";
import { isNewerVersion } from "@/lib/update-check-version";
import type { DeploymentType, UpdateCheckResult } from "@/lib/update-check-version";

const logger = createLogger("update-check");

const TRUSTED_MANIFEST_ORIGINS = [
    "https://www.ponynote.com",
    "https://wrong-notebook.margrop.net",
] as const;

export const DEFAULT_MANIFEST_URLS = [
    "https://www.ponynote.com/latest.json",
    "https://wrong-notebook.margrop.net/latest.json",
] as const;

export const DEFAULT_DOWNLOAD_URL = "https://www.ponynote.com/download/";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FORCE_COOLDOWN_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const MAX_RESPONSE_BYTES = 64 * 1024;

const manifestSchema = z.object({
    version: z.string().trim().min(1).max(64),
    tag: z.string().trim().min(1).max(64).optional(),
    publishedAt: z.string().trim().max(64).optional(),
    downloadUrl: z.string().trim().max(500).optional(),
    releaseUrl: z.string().trim().max(500).optional(),
    highlights: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
});

interface CachedEntry {
    result: UpdateCheckResult;
    fetchedAtMs: number;
}

let cachedEntry: CachedEntry | null = null;

/** 环境变量 UPDATE_CHECK_DISABLED=true 时强制关闭更新检测（适用于云端版、演示站与离线内网） */
export function isUpdateCheckDisabled(): boolean {
    const raw = process.env.UPDATE_CHECK_DISABLED?.trim().toLowerCase();
    return raw === "true" || raw === "1";
}

/** 识别当前服务的运行形态，用于展示对应平台的升级方式 */
export function detectDeploymentType(): DeploymentType {
    if (process.env.ELECTRON_RUN_AS_NODE) return "desktop";
    if (process.env.ANDROID_ROOT || process.env.ANDROID_DATA || process.platform === "android") {
        return "android";
    }
    if (existsSync("/.dockerenv")) return "docker";
    if (process.env.WRONG_NOTEBOOK_HOME) return "npm";
    return "source";
}

function sanitizeHttpsUrl(value: string | undefined): string | null {
    if (!value) return null;
    try {
        const parsed = new URL(value);
        return parsed.protocol === "https:" ? parsed.toString() : null;
    } catch {
        return null;
    }
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
    const contentLength = Number(response.headers.get("content-length") || "0");
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new Error(`Manifest response too large: ${contentLength} bytes`);
    }
    if (!response.body) {
        const text = await response.text();
        if (Buffer.byteLength(text, "utf8") > maxBytes) {
            throw new Error("Manifest response exceeded size limit");
        }
        return text;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error("Manifest response exceeded size limit");
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
}

async function fetchManifestFromUrl(rawUrl: string): Promise<z.infer<typeof manifestSchema>> {
    const parsedUrl = await assertSafeExternalUrl(rawUrl, {
        trustedOrigins: TRUSTED_MANIFEST_ORIGINS,
    });
    if (parsedUrl.protocol !== "https:") {
        throw new Error(`Update manifest URL must use https: ${rawUrl}`);
    }

    const response = await fetch(parsedUrl.toString(), {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        cache: "no-store",
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} fetching ${parsedUrl.origin}`);
    }
    const text = await readBoundedText(response, MAX_RESPONSE_BYTES);
    const json: unknown = JSON.parse(text);
    return manifestSchema.parse(json);
}

function getCandidateManifestUrls(): string[] {
    const override = process.env.UPDATE_CHECK_URL?.trim();
    if (override) return [override];
    return [...DEFAULT_MANIFEST_URLS];
}

/** 仅用于测试重置内存缓存 */
export function resetUpdateCheckCache(): void {
    cachedEntry = null;
}

/**
 * 检查是否有新的正式版本发布。
 * 默认使用 6 小时内存缓存；force=true 时允许手动刷新（带 60 秒冷却）。
 */
export async function checkForUpdates(options: { force?: boolean; now?: number } = {}): Promise<UpdateCheckResult> {
    const currentVersion = getAppVersion();
    const deploymentType = detectDeploymentType();

    if (isUpdateCheckDisabled()) {
        return {
            enabled: false,
            status: "disabled",
            currentVersion,
            latestVersion: null,
            latestTag: null,
            hasUpdate: false,
            publishedAt: null,
            downloadUrl: DEFAULT_DOWNLOAD_URL,
            releaseUrl: null,
            highlights: [],
            deploymentType,
            checkedAt: null,
            cached: false,
        };
    }

    const now = options.now ?? Date.now();
    const force = options.force === true;

    if (cachedEntry && cachedEntry.result.currentVersion === currentVersion) {
        const age = now - cachedEntry.fetchedAtMs;
        if (!force && age < CACHE_TTL_MS) {
            return { ...cachedEntry.result, cached: true };
        }
        if (force && age < FORCE_COOLDOWN_MS) {
            return { ...cachedEntry.result, cached: true };
        }
    }

    const urls = getCandidateManifestUrls();
    let lastError: unknown = null;

    for (const url of urls) {
        try {
            const manifest = await fetchManifestFromUrl(url);
            const latestVersion = manifest.version.replace(/^v/, "");
            const latestTag = manifest.tag || `v${latestVersion}`;
            const result: UpdateCheckResult = {
                enabled: true,
                status: "ok",
                currentVersion,
                latestVersion,
                latestTag,
                hasUpdate: isNewerVersion(currentVersion, latestVersion),
                publishedAt: manifest.publishedAt || null,
                downloadUrl: sanitizeHttpsUrl(manifest.downloadUrl) || DEFAULT_DOWNLOAD_URL,
                releaseUrl: sanitizeHttpsUrl(manifest.releaseUrl),
                highlights: manifest.highlights ?? [],
                deploymentType,
                checkedAt: new Date(now).toISOString(),
                cached: false,
            };
            cachedEntry = { result, fetchedAtMs: now };
            return result;
        } catch (error) {
            lastError = error;
            logger.warn({ url, err: error instanceof Error ? error.message : String(error) }, "Update manifest fetch failed");
        }
    }

    logger.warn({ err: lastError instanceof Error ? lastError.message : String(lastError) }, "All update manifest endpoints failed");
    return {
        enabled: true,
        status: "error",
        currentVersion,
        latestVersion: cachedEntry?.result.latestVersion ?? null,
        latestTag: cachedEntry?.result.latestTag ?? null,
        hasUpdate: false,
        publishedAt: cachedEntry?.result.publishedAt ?? null,
        downloadUrl: DEFAULT_DOWNLOAD_URL,
        releaseUrl: cachedEntry?.result.releaseUrl ?? null,
        highlights: [],
        deploymentType,
        checkedAt: new Date(now).toISOString(),
        cached: false,
    };
}
