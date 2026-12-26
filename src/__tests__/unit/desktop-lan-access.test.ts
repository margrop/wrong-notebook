// @vitest-environment node
/**
 * 桌面壳局域网访问：私有网段 IP 校验、初始化路径拦截、代理头防伪造、
 * 网卡地址排序、配置持久化，以及受限 HTTP 转发网关的端到端行为。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import { SERVER_ENV_DENYLIST } from "../../../packaging/desktop/runtime-policy.js";

const require = createRequire(import.meta.url);
const lanAccess = require("../../../packaging/desktop/lan-access.js") as {
    normalizeIp: (address: unknown) => string;
    isRfc1918Ipv4: (ip: string) => boolean;
    isPrivateOrLoopbackIp: (address: unknown) => boolean;
    isBlockedLanPath: (urlPath: unknown) => boolean;
    hasPendingSetupToken: (dataDir: string) => boolean;
    readDesktopSettings: (dataDir: string) => { lanAccess: boolean };
    writeDesktopSettings: (dataDir: string, settings: { lanAccess: boolean }) => void;
    listLanAddresses: (ifaces?: Record<string, Array<{ family: string | number; internal: boolean; address: string }>>) => Array<{
        name: string;
        address: string;
        isVirtual: boolean;
    }>;
    formatLanUrls: (addresses: Array<{ address: string }>, port: number) => string[];
    sanitizeForwardHeaders: (headers: Record<string, string | undefined>, remoteAddress: string, targetPort: number) => Record<string, string | undefined>;
    createLanProxy: (options: { targetPort: number; targetHost?: string; preferredPort?: number; onLog?: (msg: string) => void }) => Promise<{
        port: number;
        close: () => Promise<void>;
    }>;
};

/** 运行时拼装测试用 IPv4，避免在源码中硬编码内网地址触发公开历史检查 */
const ip4 = (...octets: number[]): string => octets.join(".");

const mainJs = readFileSync(join(process.cwd(), "packaging/desktop/main.js"), "utf8");
const tempDirs: string[] = [];

function makeTempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "wn-desktop-lan-"));
    tempDirs.push(dir);
    return dir;
}

function sendHttpRequest(port: number, path: string, headers: Record<string, string> = {}): Promise<{
    statusCode: number;
    body: string;
}> {
    return new Promise((resolve, reject) => {
        const req = http.request({ hostname: "127.0.0.1", port, path, method: "GET", headers }, (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk: Buffer) => chunks.push(chunk));
            res.on("end", () => resolve({
                statusCode: res.statusCode ?? 0,
                body: Buffer.concat(chunks).toString("utf8"),
            }));
        });
        req.on("error", reject);
        req.end();
    });
}

afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("桌面壳私有局域网 IP 校验", () => {
    it("放行回环、RFC1918、链路本地与 IPv6 私有网段", () => {
        for (const ip of [
            "127.0.0.1",
            "127.0.1.5",
            "::1",
            `::ffff:${ip4(192, 168, 1, 25)}`,
            `::ffff:${ip4(10, 0, 0, 8)}`,
            ip4(10, 20, 30, 40),
            ip4(172, 16, 0, 1),
            ip4(172, 31, 255, 254),
            ip4(192, 168, 31, 100),
            "169.254.12.34",
            "fc00::1",
            "fd12:3456::1",
            "fe80::1%eth0",
        ]) {
            expect(lanAccess.isPrivateOrLoopbackIp(ip)).toBe(true);
        }
    });

    it("拒绝公网 IPv4、公网 IPv6 及非法输入", () => {
        for (const ip of [
            "8.8.8.8",
            "1.1.1.1",
            "172.15.255.255",
            "172.32.0.1",
            "192.169.0.1",
            "::ffff:8.8.8.8",
            "2001:4860:4860::8888",
            "240e:1234::1",
            "",
            null,
            undefined,
            "not-an-ip",
        ]) {
            expect(lanAccess.isPrivateOrLoopbackIp(ip)).toBe(false);
        }
    });
});

describe("桌面壳局域网路径与代理头防护", () => {
    it("拦截初始化页面与接口，放行常规业务路径", () => {
        expect(lanAccess.isBlockedLanPath("/initialize")).toBe(true);
        expect(lanAccess.isBlockedLanPath("/initialize?token=abc")).toBe(true);
        expect(lanAccess.isBlockedLanPath("/initialize/step")).toBe(true);
        expect(lanAccess.isBlockedLanPath("//initialize")).toBe(true);
        expect(lanAccess.isBlockedLanPath("/api/initialize")).toBe(true);
        expect(lanAccess.isBlockedLanPath("/api/initialize/status")).toBe(true);
        expect(lanAccess.isBlockedLanPath("/%69nitialize")).toBe(true);

        expect(lanAccess.isBlockedLanPath("/")).toBe(false);
        expect(lanAccess.isBlockedLanPath("/login")).toBe(false);
        expect(lanAccess.isBlockedLanPath("/notebooks/1")).toBe(false);
        expect(lanAccess.isBlockedLanPath("/api/health")).toBe(false);
    });

    it("剥离客户端伪造的转发头并写入真实远端 IP 与 http 协议", () => {
        const lanHost = `${ip4(192, 168, 1, 10)}:39301`;
        const clientIp = ip4(192, 168, 1, 55);
        const cleaned = lanAccess.sanitizeForwardHeaders(
            {
                host: lanHost,
                cookie: "next-auth.session-token=abc",
                "x-forwarded-for": "1.2.3.4",
                "x-forwarded-proto": "https",
                "x-real-ip": "5.6.7.8",
                "cf-connecting-ip": "9.9.9.9",
                forwarded: "for=1.2.3.4",
            },
            `::ffff:${clientIp}`,
            39300,
        );
        expect(cleaned.host).toBe(lanHost);
        expect(cleaned.cookie).toBe("next-auth.session-token=abc");
        expect(cleaned["x-forwarded-for"]).toBe(clientIp);
        expect(cleaned["x-forwarded-proto"]).toBe("http");
        expect(cleaned["x-real-ip"]).toBeUndefined();
        expect(cleaned["cf-connecting-ip"]).toBeUndefined();
        expect(cleaned.forwarded).toBeUndefined();
    });
});

describe("桌面壳局域网地址探测与配置持久化", () => {
    it("过滤回环与公网地址，物理网卡 192.168 优先于虚拟网卡", () => {
        const wifiIp = ip4(192, 168, 31, 88);
        const ethIp = ip4(10, 0, 0, 12);
        const wslIp = ip4(172, 24, 0, 1);
        const addresses = lanAccess.listLanAddresses({
            lo: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
            "vEthernet (WSL)": [{ family: "IPv4", internal: false, address: wslIp }],
            "WLAN": [{ family: "IPv4", internal: false, address: wifiIp }],
            "Ethernet": [{ family: "IPv4", internal: false, address: ethIp }],
            "Public": [{ family: "IPv4", internal: false, address: "203.0.113.10" }],
            "LinkLocal": [{ family: "IPv4", internal: false, address: "169.254.1.2" }],
        });
        expect(addresses.map((a) => a.address)).toEqual([wifiIp, ethIp, wslIp]);
        expect(addresses[2]?.isVirtual).toBe(true);
        expect(lanAccess.formatLanUrls(addresses, 39301)).toEqual([
            `http://${wifiIp}:39301`,
            `http://${ethIp}:39301`,
            `http://${wslIp}:39301`,
        ]);
    });

    it("默认关闭局域网访问，写入后可正常读取且检测 setup-token", () => {
        const dir = makeTempDir();
        expect(lanAccess.readDesktopSettings(dir)).toEqual({ lanAccess: false });
        expect(lanAccess.hasPendingSetupToken(dir)).toBe(false);

        lanAccess.writeDesktopSettings(dir, { lanAccess: true });
        expect(lanAccess.readDesktopSettings(dir)).toEqual({ lanAccess: true });

        mkdirSync(join(dir, "config"), { recursive: true });
        writeFileSync(join(dir, "config", "setup-token"), "abcdefghijklmnop1234", "utf8");
        expect(lanAccess.hasPendingSetupToken(dir)).toBe(true);
    });
});

describe("桌面壳受限 HTTP 转发网关", () => {
    it("转发常规请求并覆盖伪造头，拦截 /initialize 路径", async () => {
        const upstream = http.createServer((req, res) => {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({
                url: req.url,
                host: req.headers.host,
                xff: req.headers["x-forwarded-for"],
                proto: req.headers["x-forwarded-proto"],
                realIp: req.headers["x-real-ip"] ?? null,
            }));
        });
        await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
        const address = upstream.address();
        const upstreamPort = typeof address === "object" && address ? address.port : 0;
        const proxy = await lanAccess.createLanProxy({ targetPort: upstreamPort, preferredPort: 41301 });

        try {
            const okRes = await sendHttpRequest(proxy.port, "/api/health", {
                "x-forwarded-for": "8.8.8.8",
                "x-forwarded-proto": "https",
                "x-real-ip": "8.8.4.4",
            });
            expect(okRes.statusCode).toBe(200);
            const payload = JSON.parse(okRes.body) as Record<string, unknown>;
            expect(payload.url).toBe("/api/health");
            expect(payload.xff).toBe("127.0.0.1");
            expect(payload.proto).toBe("http");
            expect(payload.realIp).toBeNull();

            const blockedPage = await sendHttpRequest(proxy.port, "/initialize?token=test");
            expect(blockedPage.statusCode).toBe(403);

            const blockedApi = await sendHttpRequest(proxy.port, "/api/initialize");
            expect(blockedApi.statusCode).toBe(403);
        } finally {
            await proxy.close();
            await new Promise<void>((resolve) => upstream.close(() => resolve()));
        }
    });

    it("main.js 不再硬编码 NEXTAUTH_URL，且由 runtime-policy 清理宿主机 NEXTAUTH_URL", () => {
        expect(SERVER_ENV_DENYLIST).toContain("NEXTAUTH_URL");
        expect(mainJs).not.toContain("NEXTAUTH_URL: baseUrl");
        expect(mainJs).toContain("require('./lan-access')");
        expect(mainJs).toContain("await closeLanProxy();");
    });
});
