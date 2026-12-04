import "server-only";

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** 服务端外联地址的安全选项 */
export interface SafeOutboundUrlOptions {
    /** 允许回环与 RFC1918 私有地址（自托管模型如 Ollama）；链路本地与元数据地址始终拦截 */
    allowPrivateAddresses?: boolean;
    /** 可信来源：与该 origin 完全相同的地址跳过地址检查（上游返回的音频地址等） */
    trustedOrigins?: readonly string[];
}

interface AddressKind {
    loopback: boolean;
    private: boolean;
    linkLocal: boolean;
    metadata: boolean;
}

function ipv4Kind(address: string): AddressKind {
    const parts = address.split(".").map(Number);
    const [a, b] = parts;
    const metadata = a === 169 && b === 254 && parts[2] === 169 && parts[3] === 254;
    return {
        loopback: a === 127,
        private: a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127),
        linkLocal: a === 169 && b === 254,
        metadata,
    };
}

/** 把 IPv6 展开为 8 组 16 位数值；兼容末尾的点分 IPv4 写法 */
function expandIpv6(address: string): number[] {
    let host = address.toLowerCase().split("%")[0];
    if (host.includes(".")) {
        const lastColon = host.lastIndexOf(":");
        const ipv4 = host.slice(lastColon + 1).split(".").map(Number);
        const high = (ipv4[0] << 8) | ipv4[1];
        const low = (ipv4[2] << 8) | ipv4[3];
        host = `${host.slice(0, lastColon + 1)}${high.toString(16)}:${low.toString(16)}`;
    }
    const [left, right] = host.split("::");
    const leftGroups = left ? left.split(":") : [];
    const rightGroups = right ? right.split(":") : [];
    const missing = 8 - leftGroups.length - rightGroups.length;
    return [...leftGroups, ...Array(missing).fill("0"), ...rightGroups].map((group) => Number.parseInt(group || "0", 16));
}

function ipv6Kind(address: string): AddressKind {
    const groups = expandIpv6(address);
    const loopback = groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1;
    const mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
    if (mapped) return ipv4Kind(`${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`);
    // 云元数据 IPv6 地址 fd00:ec2::254
    const metadata = groups[0] === 0xfd00 && groups[1] === 0xec2 && groups[7] === 0x254
        && groups.slice(2, 7).every((group) => group === 0);
    return {
        loopback,
        private: (groups[0] & 0xfe00) === 0xfc00,
        linkLocal: (groups[0] & 0xffc0) === 0xfe80,
        metadata,
    };
}

function unsafeAddressReason(address: string, options: SafeOutboundUrlOptions): string | null {
    const kind = isIP(address) === 6 ? ipv6Kind(address) : ipv4Kind(address);
    if (kind.metadata) return "cloud metadata address";
    if (kind.linkLocal) return "link-local address";
    if (!options.allowPrivateAddresses && kind.private) return "private address";
    if (!options.allowPrivateAddresses && kind.loopback) return "loopback address";
    return null;
}

/**
 * 校验服务端主动请求的外部地址：只接受 http/https，拒绝回环、私有、链路本地与云元数据地址。
 * 主机名会先解析 DNS，按解析出的每个地址检查；allowPrivateAddresses 供自托管本地模型使用。
 */
export async function assertSafeExternalUrl(value: string, options: SafeOutboundUrlOptions = {}): Promise<URL> {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new Error(`Invalid outbound URL: ${value}`);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error(`Unsafe outbound URL: protocol must be http or https: ${value}`);
    }
    if (options.trustedOrigins?.includes(url.origin)) return url;

    const hostname = url.hostname.startsWith("[") && url.hostname.endsWith("]")
        ? url.hostname.slice(1, -1)
        : url.hostname;
    if (isIP(hostname)) {
        const reason = unsafeAddressReason(hostname, options);
        if (reason) throw new Error(`Unsafe outbound URL: ${reason}: ${value}`);
        return url;
    }
    if (hostname === "localhost" || hostname.endsWith(".localhost")) {
        if (!options.allowPrivateAddresses) throw new Error(`Unsafe outbound URL: loopback address: ${value}`);
        return url;
    }

    const resolved = await lookup(hostname, { all: true, verbatim: true });
    if (resolved.length === 0) throw new Error(`Unable to resolve outbound host: ${hostname}`);
    for (const entry of resolved) {
        const reason = unsafeAddressReason(entry.address, options);
        if (reason) throw new Error(`Unsafe outbound URL: ${reason}: ${value}`);
    }
    return url;
}
