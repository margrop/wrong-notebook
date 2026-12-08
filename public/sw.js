/*
 * 错题本 PWA Service Worker
 *
 * - 页面导航：始终走网络，断网时返回离线页 /offline.html
 * - /_next/static：文件名带哈希，缓存优先
 * - /icons：图标内容可能更新，在线时向服务器重新验证，断网时使用缓存
 * - API 与其他请求不经过缓存，保证数据始终来自服务器
 */
const VERSION = 'v2';
const STATIC_CACHE = `wrong-notebook-static-${VERSION}`;
const OFFLINE_URL = '/offline.html';
const PRECACHE = [OFFLINE_URL, '/icons/icon-192.png', '/icons/icon-512.png'];
/** 静态缓存最多保留的条目数，超出后删除最早写入的 */
const MAX_STATIC_ENTRIES = 300;

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(STATIC_CACHE)
            .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys
                    .filter((key) => key.startsWith('wrong-notebook-') && key !== STATIC_CACHE)
                    .map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

async function trimCache(cache) {
    const keys = await cache.keys();
    const excess = keys.length - MAX_STATIC_ENTRIES;
    for (let i = 0; i < excess; i++) {
        if (!keys[i].url.endsWith(OFFLINE_URL)) await cache.delete(keys[i]);
    }
}

async function fetchAndCache(request, options) {
    const response = await fetch(request, options);
    if (response.ok && response.type === 'basic') {
        try {
            const cache = await caches.open(STATIC_CACHE);
            await cache.put(request, response.clone());
            await trimCache(cache);
        } catch {
            // 浏览器限制缓存写入时，仍返回网络响应。
        }
    }
    return response;
}

async function cacheFirst(request) {
    const cached = await caches.match(request);
    return cached ?? fetchAndCache(request);
}

async function networkFirstIcon(request) {
    try {
        return await fetchAndCache(request, { cache: 'no-cache' });
    } catch (error) {
        const cached = await caches.match(request, { cacheName: STATIC_CACHE });
        if (cached) return cached;
        throw error;
    }
}

async function networkWithOfflineFallback(request) {
    try {
        return await fetch(request);
    } catch (error) {
        const offline = await caches.match(OFFLINE_URL);
        if (offline) return offline;
        throw error;
    }
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
        event.respondWith(networkWithOfflineFallback(request));
        return;
    }

    if (url.pathname.startsWith('/icons/')) {
        event.respondWith(networkFirstIcon(request));
        return;
    }

    if (url.pathname.startsWith('/_next/static/')) {
        event.respondWith(cacheFirst(request));
    }
});
