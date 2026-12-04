// @vitest-environment node
/**
 * 安卓单机版 16KB 页对齐：Prisma 引擎交叉编译必须按 api 26 链接并传入
 * -Wl,-z,max-page-size=16384；打包阶段解析 ELF LOAD 段确认 p_align ≥ 0x4000。
 * 启动轮询只认当前目标版本的 /api/health。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadSegmentAlignments } from "../../../scripts/package/android-runtime.mjs";

const root = process.cwd();
const buildScript = readFileSync(join(root, "scripts/package/build-android-prisma-engines.sh"), "utf8");
const runtimeScript = readFileSync(join(root, "scripts/package/android-runtime.mjs"), "utf8");
const localServer = readFileSync(
    join(root, "packaging/android/app/src/main/java/com/margrop/wrongnotebook/LocalServer.java"),
    "utf8",
);

/** 构造最小的 ELF64 小端文件，每个 LOAD 段使用给定 p_align */
function elfWithLoadAlignments(alignments: number[]): Buffer {
    const phoff = 64;
    const phentsize = 56;
    const buffer = Buffer.alloc(phoff + phentsize * alignments.length);
    buffer[0] = 0x7f;
    buffer[1] = 0x45;
    buffer[2] = 0x4c;
    buffer[3] = 0x46;
    buffer[4] = 2;
    buffer[5] = 1;
    buffer.writeBigUInt64LE(BigInt(phoff), 32);
    buffer.writeUInt16LE(phentsize, 54);
    buffer.writeUInt16LE(alignments.length, 56);
    alignments.forEach((alignment, index) => {
        const offset = phoff + index * phentsize;
        buffer.writeUInt32LE(1, offset);
        buffer.writeBigUInt64LE(BigInt(alignment), offset + 48);
    });
    return buffer;
}

describe("安卓 Prisma 引擎 16KB 页对齐", () => {
    it("交叉编译按单机版 minSdk 26 并传入 16KB 链接参数", () => {
        expect(buildScript).toContain("api=26");
        expect(buildScript).toContain("max-page-size=16384");
        expect(buildScript).toContain("llvm-readelf");
    });

    it("解析 ELF64 LOAD 段对齐值", () => {
        expect(loadSegmentAlignments(elfWithLoadAlignments([0x4000, 0x4000]))).toEqual([0x4000, 0x4000]);
        expect(loadSegmentAlignments(elfWithLoadAlignments([0x1000, 0x10000]))).toEqual([0x1000, 0x10000]);
    });

    it("打包阶段校验所有内置 .so 的 LOAD 段不小于 0x4000", () => {
        expect(runtimeScript).toContain("MIN_LOAD_ALIGN = 16384");
        expect(runtimeScript).toContain("smallest < MIN_LOAD_ALIGN");
        expect(runtimeScript).toContain("16KB 页设备无法加载");
    });
});

describe("安卓启动轮询版本校验", () => {
    it("只在 /api/health 返回当前目标 version 时判定就绪", () => {
        const start = localServer.indexOf("static synchronized void ensureRunning(");
        expect(start).toBeGreaterThanOrEqual(0);
        const body = localServer.slice(start, localServer.indexOf("\n    }", start));
        expect(body).toContain("if (version.equals(healthyVersion())) return;");
        expect(body).not.toContain("if (healthyVersion() != null) return;");
    });
});
