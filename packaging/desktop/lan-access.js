/**
 * 桌面壳局域网访问模块：私有网段校验、配置持久化、本机局域网地址探测与受限 HTTP 转发网关。
 *
 * 安全设计：
 *   - 内置 Next.js 服务始终只监听 127.0.0.1，不直接暴露到 0.0.0.0；
 *   - 局域网访问默认关闭，仅在用户完成管理员初始化并显式开启后，才在 0.0.0.0 上启动转发网关；
 *   - 网关在 TCP/HTTP 入口校验不可伪造的 socket.remoteAddress，只放行回环与私有局域网段；
 *   - 网关拦截 /initialize 与 /api/initialize，并覆盖所有可伪造的代理头，将真实来源 IP 传给限流器；
 *   - 关闭局域网访问时立即销毁所有活跃连接，无需重启内置服务端。
 */
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const PREFERRED_LAN_PORT = 39301;
const DESKTOP_SETTINGS_FILENAME = 'desktop-settings.json';
const PROXY_TIMEOUT_MS = 300_000; // 5 分钟，与 AI 分析及 https-server.js 保持一致
const SETUP_TOKEN_PATTERN = /^[\w-]{16,128}$/;

/** 常见虚拟网卡名称特征；展示局域网地址时排在物理网卡之后 */
const VIRTUAL_IFACE_PATTERN = /(vethernet|wsl|hyper-v|docker|vmware|virtualbox|vbox|utun|tailscale|wireguard|^wg\d*|^zt|^br-|^virbr|^tun\d*|^tap\d*)/i;

/** 客户端可伪造的转发头，转发前全部剥离 */
const STRIPPED_PROXY_HEADERS = [
    'x-forwarded-for',
    'x-forwarded-proto',
    'x-forwarded-host',
    'x-real-ip',
    'cf-connecting-ip',
    'true-client-ip',
    'forwarded',
];

/** 规整远端 IP：去掉 IPv6 区域后缀（%eth0）与 IPv4 映射前缀（::ffff:） */
function normalizeIp(address) {
    if (typeof address !== 'string') return '';
    let value = address.trim();
    const zoneIndex = value.indexOf('%');
    if (zoneIndex !== -1) value = value.slice(0, zoneIndex);
    if (/^::ffff:/i.test(value)) {
        const mapped = value.slice(7);
        if (net.isIPv4(mapped)) return mapped;
    }
    return value;
}

/** 判定 IPv4 是否为 RFC1918 私有局域网地址（供展示本机局域网访问地址用） */
function isRfc1918Ipv4(ip) {
    if (!net.isIPv4(ip)) return false;
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
}

/** 判定来源 IP 是否属于本机回环、RFC1918、链路本地或 IPv6 私有网段 */
function isPrivateOrLoopbackIp(address) {
    const ip = normalizeIp(address);
    if (!ip) return false;

    if (net.isIPv4(ip)) {
        const parts = ip.split('.').map(Number);
        if (parts[0] === 127) return true; // 127.0.0.0/8 回环
        if (parts[0] === 10) return true; // RFC1918 A 类私有网段
        if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true; // RFC1918 B 类私有网段
        if (parts[0] === 192 && parts[1] === 168) return true; // RFC1918 C 类私有网段
        if (parts[0] === 169 && parts[1] === 254) return true; // 169.254.0.0/16 链路本地
        return false;
    }

    if (net.isIPv6(ip)) {
        const lower = ip.toLowerCase();
        if (lower === '::1') return true;
        const firstHextet = lower.split(':')[0];
        if (!firstHextet) return false;
        const value = parseInt(firstHextet, 16);
        if (Number.isNaN(value)) return false;
        // fc00::/7（ULA 私有地址：fc00..fdff）
        if ((value & 0xfe00) === 0xfc00) return true;
        // fe80::/10（链路本地：fe80..febf）
        if ((value & 0xffc0) === 0xfe80) return true;
        return false;
    }

    return false;
}

/** 局域网网关禁止访问首次初始化路径，强制在本机完成管理员创建 */
function isBlockedLanPath(urlPath) {
    if (typeof urlPath !== 'string' || !urlPath) return false;
    // 直接截取路径段，避免 //initialize 被 new URL 解析为协议相对主机名
    const pathname = urlPath.split(/[?#]/, 1)[0];
    let decoded = pathname;
    try {
        decoded = decodeURIComponent(pathname);
    } catch {
        // 非法编码保持原样继续匹配
    }
    const normalized = decoded.replace(/\/+/g, '/').toLowerCase();
    return (
        normalized === '/initialize' ||
        normalized.startsWith('/initialize/') ||
        normalized === '/api/initialize' ||
        normalized.startsWith('/api/initialize/')
    );
}

/** 检测数据目录是否仍有未消费的一次性初始化令牌 */
function hasPendingSetupToken(dataDir) {
    if (!dataDir) return false;
    try {
        const token = fs.readFileSync(path.join(dataDir, 'config', 'setup-token'), 'utf8').trim();
        return SETUP_TOKEN_PATTERN.test(token);
    } catch {
        return false;
    }
}

function settingsFilePath(dataDir) {
    return path.join(dataDir, 'config', DESKTOP_SETTINGS_FILENAME);
}

/** 读取桌面壳本地设置；文件不存在或损坏时安全回退到默认关闭 */
function readDesktopSettings(dataDir) {
    if (!dataDir) return { lanAccess: false };
    try {
        const raw = fs.readFileSync(settingsFilePath(dataDir), 'utf8');
        const parsed = JSON.parse(raw);
        return {
            lanAccess: Boolean(parsed && parsed.lanAccess === true),
        };
    } catch {
        return { lanAccess: false };
    }
}

/** 持久化桌面壳本地设置 */
function writeDesktopSettings(dataDir, settings) {
    const configDir = path.join(dataDir, 'config');
    fs.mkdirSync(configDir, { recursive: true });
    const payload = JSON.stringify({ lanAccess: Boolean(settings && settings.lanAccess) }, null, 2);
    fs.writeFileSync(settingsFilePath(dataDir), `${payload}\n`, { mode: 0o600 });
}

/** 对局域网地址排序：物理网卡优先，192.168 > 10 > 172.16-31 */
function lanAddressRank(entry) {
    let score = entry.isVirtual ? 100 : 0;
    if (entry.address.startsWith('192.168.')) score += 1;
    else if (entry.address.startsWith('10.')) score += 2;
    else score += 3;
    return score;
}

/** 枚举本机可用的私有 IPv4 局域网地址 */
function listLanAddresses(networkInterfaces = os.networkInterfaces()) {
    const seen = new Set();
    const list = [];
    for (const [name, entries] of Object.entries(networkInterfaces || {})) {
        if (!Array.isArray(entries)) continue;
        for (const item of entries) {
            const isV4 = item && (item.family === 'IPv4' || item.family === 4);
            if (!isV4 || item.internal) continue;
            if (!isRfc1918Ipv4(item.address)) continue;
            if (seen.has(item.address)) continue;
            seen.add(item.address);
            list.push({
                name,
                address: item.address,
                isVirtual: VIRTUAL_IFACE_PATTERN.test(name),
            });
        }
    }
    list.sort((a, b) => lanAddressRank(a) - lanAddressRank(b) || a.address.localeCompare(b.address));
    return list;
}

/** 格式化局域网访问 URL 列表 */
function formatLanUrls(addresses, port) {
    return (addresses || []).map((item) => `http://${item.address}:${port}`);
}

/** 清洗转发请求头：剥离客户端可伪造的代理头并写入真实来源 IP 与 HTTP 协议 */
function sanitizeForwardHeaders(headers, remoteAddress, targetPort) {
    const cleaned = {};
    for (const [key, value] of Object.entries(headers || {})) {
        const lower = key.toLowerCase();
        if (STRIPPED_PROXY_HEADERS.includes(lower)) continue;
        cleaned[key] = value;
    }
    const remoteIp = normalizeIp(remoteAddress);
    cleaned.host = (headers && headers.host) || `127.0.0.1:${targetPort}`;
    cleaned['x-forwarded-proto'] = 'http';
    if (remoteIp) cleaned['x-forwarded-for'] = remoteIp;
    return cleaned;
}

function findFreeLanPort(startPort, excludePort, attempts = 50) {
    return new Promise((resolve, reject) => {
        const candidate = startPort === excludePort ? startPort + 1 : startPort;
        const probe = net.createServer();
        probe.unref();
        probe.once('error', () => {
            if (attempts <= 1) reject(new Error('No available LAN port'));
            else resolve(findFreeLanPort(candidate + 1, excludePort, attempts - 1));
        });
        probe.listen(candidate, '0.0.0.0', () => probe.close(() => resolve(candidate)));
    });
}

/**
 * 启动仅限私有局域网的 HTTP 转发网关，转发至本机回环上的 Next.js 服务。
 * 绑定 IPv4 0.0.0.0，避免宿主机公网 IPv6 地址被直接暴露。
 */
async function createLanProxy({
    targetPort,
    targetHost = '127.0.0.1',
    preferredPort = PREFERRED_LAN_PORT,
    attempts = 50,
    onLog = () => {},
}) {
    const listenPort = await findFreeLanPort(preferredPort, targetPort, attempts);

    const server = http.createServer((req, res) => {
        const remoteAddress = req.socket && req.socket.remoteAddress;
        if (!isPrivateOrLoopbackIp(remoteAddress)) {
            onLog(`[lan-proxy] 拒绝非私有网段访问：${normalizeIp(remoteAddress) || 'unknown'}`);
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Forbidden: LAN access only');
            return;
        }
        if (isBlockedLanPath(req.url)) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Forbidden: initialization is only allowed on localhost');
            return;
        }

        const proxyReq = http.request({
            hostname: targetHost,
            port: targetPort,
            path: req.url,
            method: req.method,
            headers: sanitizeForwardHeaders(req.headers, remoteAddress, targetPort),
            timeout: PROXY_TIMEOUT_MS,
        }, (proxyRes) => {
            res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
            proxyRes.pipe(res);
        });

        req.setTimeout(PROXY_TIMEOUT_MS);
        res.setTimeout(PROXY_TIMEOUT_MS);

        proxyReq.on('timeout', () => {
            proxyReq.destroy();
            if (!res.headersSent) {
                res.writeHead(504, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Gateway Timeout');
            }
        });

        proxyReq.on('error', (error) => {
            const safeMessage = String((error && error.message) || error).replace(/\r|\n/g, ' ');
            onLog(`[lan-proxy] 转发错误：${safeMessage}`);
            if (!res.headersSent) {
                res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Bad Gateway');
            }
        });

        res.on('close', () => {
            if (!res.writableEnded) proxyReq.destroy();
        });

        req.pipe(proxyReq);
    });

    server.timeout = PROXY_TIMEOUT_MS;
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(listenPort, '0.0.0.0', () => {
            server.removeListener('error', reject);
            resolve();
        });
    });

    return {
        port: listenPort,
        close() {
            return new Promise((resolve) => {
                server.close(() => resolve());
                if (typeof server.closeAllConnections === 'function') {
                    server.closeAllConnections();
                }
            });
        },
    };
}

module.exports = {
    PREFERRED_LAN_PORT,
    DESKTOP_SETTINGS_FILENAME,
    normalizeIp,
    isRfc1918Ipv4,
    isPrivateOrLoopbackIp,
    isBlockedLanPath,
    hasPendingSetupToken,
    readDesktopSettings,
    writeDesktopSettings,
    listLanAddresses,
    formatLanUrls,
    sanitizeForwardHeaders,
    createLanProxy,
};
