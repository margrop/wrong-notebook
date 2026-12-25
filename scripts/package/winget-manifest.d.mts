export const WINGET_PACKAGE_IDENTIFIER: string;
export function winSetupFileName(version: string): string;
export function resolveWinSetupChecksum(
    version: string,
    checksumsContent: string,
): { version: string; x64Sha256: string };
export function renderWingetManifests(input: {
    version: string;
    x64Sha256: string;
}): Record<string, string>;
