export const OAUTH_TOKEN_URL: string;
export const XPAN_FILE_URL: string;
export const PCS_UPLOAD_URL: string;
export const CHUNK_SIZE_BYTES: number;
export const DEFAULT_BAIDU_ASSET_PATTERNS: RegExp[] | null;

export function normalizeBaiduDir(rawDir: string): string;
export function selectBaiduAssets(assetsDir: string, patterns?: RegExp[] | null): string[];
export function computeBlockMd5List(filePath: string, chunkSize?: number): { size: number; blocks: string[] };

export function refreshAccessToken(options: {
    appKey: string;
    secretKey: string;
    refreshToken: string;
    fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }>;

export function uploadBaiduFile(options: {
    accessToken: string;
    remoteDir: string;
    filePath: string;
    chunkSize?: number;
    fetchImpl?: typeof fetch;
    retries?: number;
    retryDelayMs?: number;
}): Promise<{ name: string; path: string; size: number; rapidUpload: boolean }>;

export function pruneOldBaiduFiles(options: {
    accessToken: string;
    remoteDir: string;
    keepFileNames: string[];
    fetchImpl?: typeof fetch;
}): Promise<{ deleted: string[] }>;

export function syncBaiduPanRelease(options: {
    appKey: string;
    secretKey: string;
    refreshToken: string;
    remoteDir: string;
    assetsDir: string;
    pruneOld?: boolean;
    chunkSize?: number;
    fetchImpl?: typeof fetch;
    retries?: number;
    retryDelayMs?: number;
    onRefreshToken?: (nextToken: string) => void | Promise<void>;
    log?: (msg: string) => void;
}): Promise<{
    dir: string;
    uploaded: Array<{ name: string; path: string; size: number; rapidUpload: boolean }>;
    deleted: string[];
}>;
