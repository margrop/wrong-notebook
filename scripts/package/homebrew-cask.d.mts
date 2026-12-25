export function parseSha256Sums(content: string): Map<string, string>;
export function macDmgFileName(version: string, arch: 'arm64' | 'x64'): string;
export function resolveMacDmgChecksums(
    version: string,
    checksumsContent: string,
): { version: string; arm64Sha256: string; x64Sha256: string };
export function renderHomebrewCask(input: {
    version: string;
    arm64Sha256: string;
    x64Sha256: string;
}): string;
