// @vitest-environment node
/**
 * 桌面壳外链策略：同源按 origin 严格比对（防伪造前缀域名），交给系统浏览器仅放行 http/https
 */
import { describe, expect, it } from 'vitest';
import { isSameOrigin, isSafeExternalUrl } from '../../../packaging/desktop/url-policy.js';

describe('桌面壳外链策略', () => {
    it('同源按 origin 比对，忽略路径与协议大小写', () => {
        expect(isSameOrigin('http://127.0.0.1:39300/notebooks/1', 'http://127.0.0.1:39300')).toBe(true);
        expect(isSameOrigin('HTTP://127.0.0.1:39300/a', 'http://127.0.0.1:39300')).toBe(true);
        expect(isSameOrigin('http://127.0.0.1:39300.evil.com/a', 'http://127.0.0.1:39300')).toBe(false);
        expect(isSameOrigin('http://127.0.0.1:39301/a', 'http://127.0.0.1:39300')).toBe(false);
        expect(isSameOrigin('https://127.0.0.1:39300/a', 'http://127.0.0.1:39300')).toBe(false);
        expect(isSameOrigin('data:text/html,hi', 'http://127.0.0.1:39300')).toBe(false);
    });

    it('非法地址不视为同源', () => {
        expect(isSameOrigin('not a url', 'http://127.0.0.1:39300')).toBe(false);
        expect(isSameOrigin('http://127.0.0.1:39300/a', 'not a url')).toBe(false);
    });

    it('仅 http/https 外链可交给系统浏览器', () => {
        expect(isSafeExternalUrl('https://example.com/a')).toBe(true);
        expect(isSafeExternalUrl('http://example.com')).toBe(true);
        expect(isSafeExternalUrl('file:///etc/passwd')).toBe(false);
        expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
        expect(isSafeExternalUrl('smb://server/share')).toBe(false);
        expect(isSafeExternalUrl('ms-msdt:/id PCWDiagnostic')).toBe(false);
        expect(isSafeExternalUrl('not a url')).toBe(false);
    });
});
