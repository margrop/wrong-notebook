import fs from "fs";
import os from "os";
import path from "path";
import { describe, it, expect, afterEach } from "vitest";
import { resolveMediaStorageDriver } from "@/lib/media/storage";
import { sweepOrphanLocalMediaFiles } from "@/lib/media/gc";
import { buildBackupZipArchive, isZipBuffer, unpackBackupZipArchive } from "@/lib/backup/zip-archive";
import { migrateBackupToCanonical } from "@/lib/backup/migrations";

describe("外部媒体默认化、孤儿 GC 与 ZIP 备份演进 (#379)", () => {
    const tempDirs: string[] = [];

    afterEach(() => {
        for (const dir of tempDirs.splice(0)) {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it("自托管生产环境未显式配置时默认使用 local 媒体存储，测试与 Vercel 环境保持 inline", () => {
        expect(resolveMediaStorageDriver({ NODE_ENV: "production" })).toBe("local");
        expect(resolveMediaStorageDriver({ NODE_ENV: "production", VERCEL: "1" })).toBe("inline");
        expect(resolveMediaStorageDriver({ NODE_ENV: "test" })).toBe("inline");
        expect(resolveMediaStorageDriver({ NODE_ENV: "production", MEDIA_STORAGE_DRIVER: "inline" })).toBe("inline");
        expect(resolveMediaStorageDriver({ NODE_ENV: "test", MEDIA_STORAGE_DRIVER: "local" })).toBe("local");
    });

    it("sweepOrphanLocalMediaFiles 清理超时未引用的孤儿文件并保留活跃引用与新文件", async () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), "wn-media-gc-"));
        tempDirs.push(root);
        const subDir = path.join(root, "aa");
        fs.mkdirSync(subDir, { recursive: true });

        const activeHash = "a".repeat(64);
        const orphanOldHash = "b".repeat(64);
        const orphanFreshHash = "c".repeat(64);

        const activePath = path.join(subDir, `${activeHash}.png`);
        const orphanOldPath = path.join(subDir, `${orphanOldHash}.png`);
        const orphanFreshPath = path.join(subDir, `${orphanFreshHash}.png`);

        fs.writeFileSync(activePath, Buffer.from("active-img"));
        fs.writeFileSync(orphanOldPath, Buffer.from("orphan-old-img"));
        fs.writeFileSync(orphanFreshPath, Buffer.from("orphan-fresh-img"));

        // 将旧孤儿文件的 mtime 设为 2 小时前
        const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
        fs.utimesSync(orphanOldPath, twoHoursAgo, twoHoursAgo);

        const result = await sweepOrphanLocalMediaFiles({
            dir: root,
            minAgeMs: 60 * 60 * 1000,
            referencedRefs: [`media:${activeHash}.png`],
        });

        expect(result.scanned).toBe(3);
        expect(result.orphans).toBe(1);
        expect(result.deleted).toBe(1);
        expect(fs.existsSync(activePath)).toBe(true);
        expect(fs.existsSync(orphanFreshPath)).toBe(true);
        expect(fs.existsSync(orphanOldPath)).toBe(false);
    });

    it("ZIP 媒体备份包支持打包与解包往返并正确还原 media: 引用为 data URL", () => {
        const hash = "d".repeat(64);
        const ref = `media:${hash}.png`;
        const imgBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const backupObj = {
            version: 33,
            errorItems: [{ id: "e1", originalImageUrl: ref }],
        };
        const jsonBytes = new TextEncoder().encode(JSON.stringify(backupObj));
        const zip = buildBackupZipArchive(jsonBytes, new Map([[ref, imgBytes]]));

        expect(isZipBuffer(zip)).toBe(true);
        const unpacked = unpackBackupZipArchive(zip, 1024 * 1024) as {
            version: number;
            errorItems: Array<{ id: string; originalImageUrl: string }>;
        };
        expect(unpacked.version).toBe(33);
        expect(unpacked.errorItems[0].originalImageUrl).toBe(`data:image/png;base64,${imgBytes.toString("base64")}`);
    });

    it("migrateBackupToCanonical 将旧版 v1 备份统一迁移到规范结构且不伪造缺失的用户偏好", () => {
        const legacy = {
            version: 1,
            user: { id: "u1", email: "a@b.com" },
            subjects: [{ id: "s1", name: "数学" }],
        };
        const canonical = migrateBackupToCanonical(legacy) as {
            version: number;
            user: Record<string, unknown>;
            subjects: Array<{ tagSet: string }>;
            notebookShares: unknown[];
            paperGroups: unknown[];
            customQuestionTypes: unknown[];
            extensions: Record<string, unknown>;
        };
        expect(canonical.user.confirmBeforeImport).toBeUndefined();
        expect(canonical.user.mobileNavFourth).toBeUndefined();
        expect(canonical.subjects[0].tagSet).toBe("default");
        expect(canonical.notebookShares).toEqual([]);
        expect(canonical.paperGroups).toEqual([]);
        expect(canonical.customQuestionTypes).toEqual([]);
        expect(canonical.extensions).toEqual({});
    });
});
