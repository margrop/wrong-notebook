/**
 * 桌面壳外链策略：站内导航按 origin 严格比对，交给系统浏览器前只放行 http/https。
 * 纯函数，便于单元测试；main.js 通过 require 复用同一套判定。
 */

/** 解析 URL；非法地址返回 null，避免把异常字符串交给 shell.openExternal */
function parseUrl(value) {
    try {
        return new URL(value);
    } catch {
        return null;
    }
}

/** 与启动地址同源（忽略端口、协议大小写与路径差异） */
function isSameOrigin(url, baseUrl) {
    const target = parseUrl(url);
    const base = parseUrl(baseUrl);
    return Boolean(target && base && target.origin === base.origin);
}

/** 可交给系统浏览器的外链：仅 http/https */
function isSafeExternalUrl(url) {
    const parsed = parseUrl(url);
    return Boolean(parsed && (parsed.protocol === 'http:' || parsed.protocol === 'https:'));
}

module.exports = { parseUrl, isSameOrigin, isSafeExternalUrl };
