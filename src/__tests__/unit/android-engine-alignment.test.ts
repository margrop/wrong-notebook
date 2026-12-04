// @vitest-environment node
/**
 * 安卓单机版 16KB 页对齐：Prisma 引擎交叉编译必须按 api 26 链接并传入
 * -Wl,-z,max-page-size=16384；打包阶段解析 ELF LOAD 段确认 p_align ≥ 0x4000。
 * 启动轮询只认当前目标版本的 /api/health。
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadSegmentAlignments } from "../../../scripts/package/android-runtime.mjs";

const root = process.cwd();
const buildScript = readFileSync(join(root, "scripts/package/build-android-prisma-engines.sh"), "utf8");
const runtimeScript = readFileSync(join(root, "scripts/package/android-runtime.mjs"), "utf8");
const localServer = readFileSync(
    join(root, "packaging/android/app/src/main/java/com/margrop/wrongnotebook/LocalServer.java"),
    "utf8",
);
const tempDirs: string[] = [];

afterEach(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
    tempDirs.length = 0;
});

/** 取出编译脚本中的 LOAD 对齐检查循环块，用 mock llvm-readelf 实测多行与异常分支 */
function runAlignmentCheck(readelfOutput: string): { status: number | null; stderr: string } {
    const start = buildScript.indexOf('for file in "$out/libquery_engine.so"');
    const end = buildScript.indexOf("echo \"[engines] 已输出到 $out\"", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const block = buildScript.slice(start, end);

    const dir = mkdtempSync(join(tmpdir(), "wn-readelf-"));
    tempDirs.push(dir);
    const binDir = join(dir, "bin");
    const outDir = join(dir, "out");
    mkdirSync(binDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "libquery_engine.so"), "");
    writeFileSync(join(outDir, "schema-engine"), "");
    const readelf = join(binDir, "llvm-readelf");
    writeFileSync(readelf, `#!/usr/bin/env bash\ncat <<'EOF'\n${readelfOutput}\nEOF\n`);
    chmodSync(readelf, 0o755);

    const result = spawnSync("bash", ["-euo", "pipefail", "-c", `bin="${binDir}"\nout="${outDir}"\n${block}`], {
        encoding: "utf8",
    });
    return { status: result.status, stderr: result.stderr };
}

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

    it("交叉编译脚本支持多行 LOAD 段输出并拦截未对齐或空结果", () => {
        const ok = runAlignmentCheck([
            "  LOAD           0x000000 0x0000000000000000 0x0000000000000000 0x100000 0x100000 R   0x4000",
            "  LOAD           0x100000 0x0000000000104000 0x0000000000104000 0x020000 0x020000 RW  0x4000",
        ].join("\n"));
        expect(ok.status, ok.stderr).toBe(0);

        const bad = runAlignmentCheck([
            "  LOAD           0x000000 0x0000000000000000 0x0000000000000000 0x100000 0x100000 R   0x4000",
            "  LOAD           0x100000 0x0000000000104000 0x0000000000104000 0x020000 0x020000 RW  0x1000",
        ].join("\n"));
        expect(bad.status).toBe(1);
        expect(bad.stderr).toContain("小于 16KB");

        const empty = runAlignmentCheck("  NOTE           0x000000 0x0000000000000000 0x0000000000000000 0x000020 0x000020 R   0x4");
        expect(empty.status).toBe(1);
        expect(empty.stderr).toContain("未找到 ELF LOAD 段");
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
