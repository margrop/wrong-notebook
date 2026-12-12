import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalMediaStorage, loadLocalMediaConfigFromEnv } from "@/lib/media/local-storage";
import { persistImageValue, resolveImageToDataUrl } from "@/lib/media/persist";
import {
    resetMediaStorageForTest,
    resolveMediaStorageDriver,
    setMediaStorageForTest,
} from "@/lib/media/storage";

// 1x1 透明 PNG
const TINY_PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64"
);

describe("LocalMediaStorage (#240)", () => {
    let tmpDir: string;

    beforeEach(async () => {
        tmpDir = await mkdtemp(path.join(os.tmpdir(), "wn-local-media-"));
    });

    afterEach(async () => {
        resetMediaStorageForTest();
        await rm(tmpDir, { recursive: true, force: true });
    });

    it("resolves local driver and MEDIA_LOCAL_DIR from env", () => {
        expect(resolveMediaStorageDriver({ NODE_ENV: "test", MEDIA_STORAGE_DRIVER: "local" })).toBe("local");
        expect(loadLocalMediaConfigFromEnv({ NODE_ENV: "test", MEDIA_LOCAL_DIR: tmpDir }).baseDir).toBe(path.resolve(tmpDir));
    });

    it("puts, deduplicates, reads, checks existence, and deletes files on local disk", async () => {
        const storage = new LocalMediaStorage({ baseDir: tmpDir });

        const first = await storage.put(TINY_PNG, "image/png");
        expect(first.ref).toMatch(/^media:[0-9a-f]{64}\.png$/);
        expect(first.deduplicated).toBe(false);
        expect(await storage.exists(first.ref)).toBe(true);
        expect(await storage.getSignedReadUrl()).toBeNull();

        const second = await storage.put(TINY_PNG, "image/png");
        expect(second.ref).toBe(first.ref);
        expect(second.deduplicated).toBe(true);

        const loaded = await storage.get(first.ref);
        expect(loaded).not.toBeNull();
        expect(loaded!.mimeType).toBe("image/png");
        expect(loaded!.buffer.equals(TINY_PNG)).toBe(true);

        await storage.delete(first.ref);
        expect(await storage.exists(first.ref)).toBe(false);
        expect(await storage.get(first.ref)).toBeNull();
    });

    it("persists data URL to media ref and resolves back to data URL via LocalMediaStorage", async () => {
        const storage = new LocalMediaStorage({ baseDir: tmpDir });
        setMediaStorageForTest(storage);

        const dataUrl = `data:image/png;base64,${TINY_PNG.toString("base64")}`;
        const ref = await persistImageValue(dataUrl, { archiveCompress: false });
        expect(ref).toMatch(/^media:[0-9a-f]{64}\.png$/);

        const resolved = await resolveImageToDataUrl(ref);
        expect(resolved).toBe(dataUrl);
    });
});
