export function winPortableFileName(version: string): string;
export function resolveWinPortableChecksum(
    version: string,
    checksumsContent: string,
): { version: string; x64Sha256: string };
export function renderScoopManifest(input: {
    version: string;
    x64Sha256: string;
}): string;
