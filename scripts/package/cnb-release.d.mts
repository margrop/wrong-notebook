export const DEFAULT_CNB_API_BASE: string;

export function normalizeRepoSlug(rawRepo: string): string;
export function normalizeTagName(rawTag: string): string;
export function resolveVerifyUrl(apiBase: string, verifyUrl: string): string;

export function ensureCnbRelease(options: {
    apiBase?: string;
    repo: string;
    token: string;
    tag: string;
    name?: string;
    body?: string;
    targetCommitish?: string;
    prerelease?: boolean;
    fetchImpl?: typeof fetch;
}): Promise<{ release: { id: string; tag_name?: string }; created: boolean }>;

export function uploadCnbAsset(options: {
    apiBase?: string;
    repo: string;
    token: string;
    releaseId: string;
    filePath: string;
    overwrite?: boolean;
    fetchImpl?: typeof fetch;
    retries?: number;
    retryDelayMs?: number;
}): Promise<{ name: string; size: number }>;

export function syncCnbRelease(options: {
    apiBase?: string;
    repo: string;
    token: string;
    tag: string;
    name?: string;
    body?: string;
    targetCommitish?: string;
    prerelease?: boolean;
    assetsDir: string;
    overwrite?: boolean;
    fetchImpl?: typeof fetch;
    retries?: number;
    retryDelayMs?: number;
    log?: (msg: string) => void;
}): Promise<{
    releaseId: string;
    tag: string;
    created: boolean;
    uploaded: Array<{ name: string; size: number }>;
    count: number;
}>;
