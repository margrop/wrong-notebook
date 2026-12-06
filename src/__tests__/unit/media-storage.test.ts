// @vitest-environment node
import { createHash } from "node:crypto";
import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
} from "@aws-sdk/client-s3";
import type { S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({
    createLogger: () => ({
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    }),
}));

import { InlineDataUrlStorage } from "@/lib/media/inline-storage";
import {
    S3MediaStorage,
    buildS3ObjectKey,
    loadS3ConfigFromEnv,
} from "@/lib/media/s3-storage";
import type { MediaStorage } from "@/lib/media/storage";
import {
    getMediaStorage,
    isDataUrl,
    isMediaRef,
    normalizeAllowedMimeType,
    parseMediaRef,
    resetMediaStorageForTest,
} from "@/lib/media/storage";

const SAMPLE_PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const SAMPLE_SHA256 = createHash("sha256").update(SAMPLE_PNG).digest("hex");

describe("media refs & MIME 校验", () => {
    it("严格校验 media:<sha256>.<ext> 格式并拒绝路径穿越与非白名单后缀", () => {
        const validRef = `media:${SAMPLE_SHA256}.webp`;
        expect(isMediaRef(validRef)).toBe(true);
        expect(parseMediaRef(validRef)).toEqual({
            ref: validRef,
            hash: SAMPLE_SHA256,
            ext: "webp",
            mimeType: "image/webp",
        });

        expect(isMediaRef("media:../secret.png")).toBe(false);
        expect(isMediaRef(`media:${SAMPLE_SHA256}.svg`)).toBe(false);
        expect(isMediaRef(`media:${SAMPLE_SHA256.toUpperCase()}.png`)).toBe(false);
        expect(isMediaRef("media:short.jpg")).toBe(false);
        expect(parseMediaRef(`media:${SAMPLE_SHA256}.exe`)).toBeNull();
    });

    it("仅允许 jpg/png/webp/gif，拒绝 svg 与任意二进制类型", () => {
        expect(normalizeAllowedMimeType("image/jpeg")).toBe("image/jpeg");
        expect(normalizeAllowedMimeType("image/jpg")).toBe("image/jpeg");
        expect(normalizeAllowedMimeType("image/png; charset=utf-8")).toBe("image/png");
        expect(normalizeAllowedMimeType("image/webp")).toBe("image/webp");
        expect(normalizeAllowedMimeType("image/gif")).toBe("image/gif");

        expect(normalizeAllowedMimeType("image/svg+xml")).toBeNull();
        expect(normalizeAllowedMimeType("application/octet-stream")).toBeNull();
        expect(normalizeAllowedMimeType("text/html")).toBeNull();
    });

    it("正确识别 base64 data URL", () => {
        expect(isDataUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
        expect(isDataUrl("https://example.com/a.png")).toBe(false);
        expect(isDataUrl(`media:${SAMPLE_SHA256}.png`)).toBe(false);
    });

    it("按 SHA-256 前两位两级打散生成 S3 对象键", () => {
        expect(buildS3ObjectKey(SAMPLE_SHA256, "webp")).toBe(
            `${SAMPLE_SHA256.slice(0, 2)}/${SAMPLE_SHA256}.webp`
        );
        expect(buildS3ObjectKey(SAMPLE_SHA256, "jpg", "/uploads/media/")).toBe(
            `uploads/media/${SAMPLE_SHA256.slice(0, 2)}/${SAMPLE_SHA256}.jpg`
        );
    });
});

describe("InlineDataUrlStorage", () => {
    const storage: MediaStorage = new InlineDataUrlStorage();

    it("put/get/exists/getSignedReadUrl 行为与内联 data URL 完全一致", async () => {
        const result = await storage.put(SAMPLE_PNG, "image/png");
        expect(result.ref).toBe(`data:image/png;base64,${SAMPLE_PNG.toString("base64")}`);
        expect(result.bytes).toBe(SAMPLE_PNG.byteLength);
        expect(result.mimeType).toBe("image/png");

        const loaded = await storage.get(result.ref);
        expect(loaded?.mimeType).toBe("image/png");
        expect(loaded?.buffer.equals(SAMPLE_PNG)).toBe(true);

        expect(await storage.exists(result.ref)).toBe(true);
        expect(await storage.getSignedReadUrl(result.ref)).toBeNull();
        await expect(storage.delete(result.ref)).resolves.toBeUndefined();
    });

    it("拒绝不支持的 MIME 类型（如 image/svg+xml）", async () => {
        await expect(storage.put(Buffer.from("<svg/>"), "image/svg+xml")).rejects.toThrow(
            /Unsupported media MIME type/
        );
    });
});

describe("getMediaStorage 工厂与环境变量校验", () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        resetMediaStorageForTest();
        delete process.env.MEDIA_STORAGE_DRIVER;
        delete process.env.MEDIA_S3_BUCKET;
        delete process.env.MEDIA_S3_REGION;
        delete process.env.MEDIA_S3_ACCESS_KEY_ID;
        delete process.env.MEDIA_S3_SECRET_ACCESS_KEY;
    });

    afterEach(() => {
        resetMediaStorageForTest();
        process.env = { ...originalEnv };
    });

    it("默认未配置环境变量时返回 inline 实现", () => {
        const storage = getMediaStorage();
        expect(storage.kind).toBe("inline");
    });

    it("MEDIA_STORAGE_DRIVER=s3 缺少必填项时抛出清晰配置错误", () => {
        process.env.MEDIA_STORAGE_DRIVER = "s3";
        process.env.MEDIA_S3_BUCKET = "my-bucket";
        expect(() => getMediaStorage()).toThrow(/MEDIA_S3_REGION/);
        expect(() => loadS3ConfigFromEnv(process.env)).toThrow(/MEDIA_S3_ACCESS_KEY_ID/);
    });

    it("配置非法驱动名称时抛出错误", () => {
        process.env.MEDIA_STORAGE_DRIVER = "ftp";
        expect(() => getMediaStorage()).toThrow(/Unsupported MEDIA_STORAGE_DRIVER/);
    });
});

describe("S3MediaStorage（mock S3Client）", () => {
    const baseConfig = {
        bucket: "wrong-notebook-media",
        region: "cn-beijing",
        accessKeyId: "ak-test",
        secretAccessKey: "sk-test",
        endpoint: "https://oss-cn-beijing-internal.aliyuncs.com",
        publicEndpoint: "https://media.example.com",
        keyPrefix: "prod/images",
        forcePathStyle: true,
    };

    it("首次 put 先 HeadObject（404）后 PutObject，并返回 media:<sha256>.<ext>", async () => {
        const send = vi.fn(async (command: unknown) => {
            if (command instanceof HeadObjectCommand) {
                const err = new Error("NotFound") as Error & { name: string; $metadata: { httpStatusCode: number } };
                err.name = "NotFound";
                err.$metadata = { httpStatusCode: 404 };
                throw err;
            }
            if (command instanceof PutObjectCommand) {
                return {};
            }
            throw new Error("Unexpected command");
        });

        const storage = new S3MediaStorage(baseConfig, {
            client: { send } as unknown as S3Client,
        });

        const result = await storage.put(SAMPLE_PNG, "image/png");
        expect(result).toEqual({
            ref: `media:${SAMPLE_SHA256}.png`,
            bytes: SAMPLE_PNG.byteLength,
            mimeType: "image/png",
            deduplicated: false,
        });

        expect(send).toHaveBeenCalledTimes(2);
        const putCmd = send.mock.calls[1][0] as PutObjectCommand;
        expect(putCmd).toBeInstanceOf(PutObjectCommand);
        expect(putCmd.input.Bucket).toBe("wrong-notebook-media");
        expect(putCmd.input.Key).toBe(`prod/images/${SAMPLE_SHA256.slice(0, 2)}/${SAMPLE_SHA256}.png`);
        expect(putCmd.input.ContentType).toBe("image/png");
        expect(putCmd.input.CacheControl).toBe("private, max-age=31536000, immutable");
    });

    it("HeadObject 命中时跳过上传并返回 deduplicated: true", async () => {
        const send = vi.fn(async (command: unknown) => {
            if (command instanceof HeadObjectCommand) {
                return { ContentLength: SAMPLE_PNG.byteLength };
            }
            throw new Error("Should not call PutObject");
        });

        const storage = new S3MediaStorage(baseConfig, {
            client: { send } as unknown as S3Client,
        });

        const result = await storage.put(SAMPLE_PNG, "image/png");
        expect(result.deduplicated).toBe(true);
        expect(result.ref).toBe(`media:${SAMPLE_SHA256}.png`);
        expect(send).toHaveBeenCalledTimes(1);
    });

    it("getSignedReadUrl 使用 publicClient 生成签名 URL 并设置缓存响应头", async () => {
        const internalClient = { send: vi.fn() } as unknown as S3Client;
        const publicClient = { send: vi.fn() } as unknown as S3Client;
        const signUrl = vi.fn(async (_client: S3Client, cmd: GetObjectCommand, opts: { expiresIn: number }) => {
            expect(_client).toBe(publicClient);
            expect(cmd.input.Key).toBe(`prod/images/${SAMPLE_SHA256.slice(0, 2)}/${SAMPLE_SHA256}.png`);
            expect(cmd.input.ResponseCacheControl).toBe("private, max-age=31536000, immutable");
            expect(opts.expiresIn).toBe(600);
            return "https://media.example.com/signed-url";
        });

        const storage = new S3MediaStorage(baseConfig, {
            client: internalClient,
            publicClient,
            signUrl,
        });

        const url = await storage.getSignedReadUrl(`media:${SAMPLE_SHA256}.png`, 600);
        expect(url).toBe("https://media.example.com/signed-url");
        expect(await storage.getSignedReadUrl("media:invalid")).toBeNull();
    });

    it("get、exists 与 delete 正确处理对象读取、存在性检查与 404", async () => {
        const send = vi.fn(async (command: unknown) => {
            if (command instanceof GetObjectCommand) {
                return {
                    ContentType: "image/png",
                    Body: {
                        transformToByteArray: async () => new Uint8Array(SAMPLE_PNG),
                    },
                };
            }
            if (command instanceof HeadObjectCommand) {
                return {};
            }
            if (command instanceof DeleteObjectCommand) {
                return {};
            }
            throw new Error("Unexpected command");
        });

        const storage = new S3MediaStorage(baseConfig, {
            client: { send } as unknown as S3Client,
        });

        const ref = `media:${SAMPLE_SHA256}.png`;
        const loaded = await storage.get(ref);
        expect(loaded?.mimeType).toBe("image/png");
        expect(loaded?.buffer.equals(SAMPLE_PNG)).toBe(true);

        expect(await storage.exists(ref)).toBe(true);
        await expect(storage.delete(ref)).resolves.toBeUndefined();
    });
});
