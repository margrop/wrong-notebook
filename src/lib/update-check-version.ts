/** 运行部署形态，用于向管理员展示对应的升级方式 */
export type DeploymentType = "docker" | "desktop" | "android" | "npm" | "source";

/** /api/admin/update-check 返回的版本检查结果 */
export interface UpdateCheckResult {
    enabled: boolean;
    status: "ok" | "disabled" | "error";
    currentVersion: string;
    latestVersion: string | null;
    latestTag: string | null;
    hasUpdate: boolean;
    publishedAt: string | null;
    downloadUrl: string;
    releaseUrl: string | null;
    highlights: string[];
    deploymentType: DeploymentType;
    checkedAt: string | null;
    cached: boolean;
}

interface ParsedCalver {
    year: number;
    month: number;
    day: number;
    /** 预览版序号；正式版为 null */
    prerelease: number | null;
}

const CALVER_PATTERN = /^v?(\d{4})\.(\d{1,2})\.(\d{1,2})(?:-(\d+))?$/;

/**
 * 解析项目使用的日期版本号（YYYY.M.D 或 YYYY.M.D-N，允许可选前缀 v）。
 * 无法解析时（如本地开发占位版本）返回 null。
 */
export function parseCalverVersion(raw: string): ParsedCalver | null {
    const trimmed = raw.trim();
    const match = CALVER_PATTERN.exec(trimmed);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const prerelease = match[4] !== undefined ? Number(match[4]) : null;
    if (year < 2020 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { year, month, day, prerelease };
}

/**
 * 比较两个日期版本号：a > b 返回正数，相等返回 0，a < b 返回负数；
 * 任一版本号不符合日期版本格式时返回 null。
 * 同日期下，正式版（无 -N 后缀）大于预览版（-N）。
 */
export function compareCalverVersions(a: string, b: string): number | null {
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

/** 判断 latest 是否严格高于 current；任一版本不可解析时返回 false */
export function isNewerVersion(current: string, latest: string): boolean {
    const diff = compareCalverVersions(latest, current);
    return diff !== null && diff > 0;
}
