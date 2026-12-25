export function renderPackagesEntry(
    controlText: string,
    meta: { filename: string; size: number; sha256: string },
): string;
export function renderReleaseFile(
    indexFiles: Array<{ relativePath: string; content: Buffer | string }>,
    date?: Date,
): string;
export function writeAptRepository(input: {
    outputDir: string;
    packages: Array<{ arch: 'amd64' | 'arm64'; control: string; filename: string; size: number; sha256: string }>;
    date?: Date;
}): { distRoot: string; releaseText: string };
