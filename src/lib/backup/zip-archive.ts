import { zipSync, unzipSync } from "fflate";
import { EXT_TO_MIME, parseMediaRef } from "@/lib/media/refs";

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;

/** 判断缓冲是否为标准 ZIP 文件（PK\x03\x04 魔数） */
export function isZipBuffer(buf: Uint8Array): boolean {
    return (
        buf.length >= 4 &&
        buf[0] === ZIP_MAGIC[0] &&
        buf[1] === ZIP_MAGIC[1] &&
        buf[2] === ZIP_MAGIC[2] &&
        buf[3] === ZIP_MAGIC[3]
    );
}

/**
 * 打包「元数据 backup.json + 外部媒体文件 media/<sha256>.<ext>」为标准 ZIP 归档。
 */
export function buildBackupZipArchive(
    backupJson: Uint8Array,
    mediaFiles: ReadonlyMap<string, Uint8Array>,
): Uint8Array {
    const entries: Record<string, Uint8Array> = {
        "backup.json": backupJson,
    };
    for (const [ref, bytes] of mediaFiles) {
        const parsed = parseMediaRef(ref);
        if (!parsed) continue;
        entries[`media/${parsed.hash}.${parsed.ext}`] = bytes;
    }
    return zipSync(entries, { level: 6 });
}

function replaceMediaRefsInValue(value: unknown, mediaDataUrls: ReadonlyMap<string, string>): unknown {
    if (typeof value === "string") {
        return mediaDataUrls.get(value) ?? value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => replaceMediaRefsInValue(item, mediaDataUrls));
    }
    if (value && typeof value === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value)) {
            out[k] = replaceMediaRefsInValue(v, mediaDataUrls);
        }
        return out;
    }
    return value;
}

/**
 * 解压含媒体的 ZIP 备份包，校验解压后总字节上限，并将包内 media/* 还原到对应的 media: 引用字段，
 * 以便导入流水线无缝兼容当前目标实例的任意存储驱动（inline / local / s3）。
 */
export function unpackBackupZipArchive(zipBytes: Uint8Array, maxBytes: number): unknown {
    const files = unzipSync(zipBytes);
    let totalBytes = 0;
    for (const bytes of Object.values(files)) {
        totalBytes += bytes.byteLength;
        if (totalBytes > maxBytes) {
            const err = new Error("ZIP_DECOMPRESSED_TOO_LARGE") as NodeJS.ErrnoException;
            err.code = "ERR_BUFFER_TOO_LARGE";
            throw err;
        }
    }

    const jsonBytes = files["backup.json"];
    if (!jsonBytes) {
        throw new Error("MISSING_BACKUP_JSON");
    }

    const parsedJson: unknown = JSON.parse(new TextDecoder().decode(jsonBytes));
    const mediaDataUrls = new Map<string, string>();
    for (const [entryName, bytes] of Object.entries(files)) {
        if (!entryName.startsWith("media/")) continue;
        const filename = entryName.slice("media/".length);
        const ref = `media:${filename}`;
        const parsedRef = parseMediaRef(ref);
        if (!parsedRef) continue;
        const mime = EXT_TO_MIME[parsedRef.ext];
        mediaDataUrls.set(ref, `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`);
    }

    if (mediaDataUrls.size === 0) {
        return parsedJson;
    }
    return replaceMediaRefsInValue(parsedJson, mediaDataUrls);
}
