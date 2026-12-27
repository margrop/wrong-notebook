/**
 * AI 提供商官方接入文档链接：除 MiniMax Code OAuth 外都有，国内站和国际站分别列出
 */
import { describe, expect, it } from 'vitest';
import { getProviderDocs } from '@/lib/ai/provider-docs';
import { VENDOR_PROVIDER_IDS } from '@/lib/ai/vendor-presets';

const isHttps = (url: string | undefined) => !url || url.startsWith('https://');

describe('官方接入文档', () => {
    it('国产大模型渠道都有国内站或国际站文档，链接为 https', () => {
        for (const id of VENDOR_PROVIDER_IDS) {
            const docs = getProviderDocs(id);
            expect(docs?.cn ?? docs?.intl, id).toMatch(/^https:\/\//);
            expect(isHttps(docs?.intl), id).toBe(true);
        }
    });

    it('同时有国内站和国际站的渠道两个都提供', () => {
        expect(getProviderDocs('minimax')).toMatchObject({
            cn: 'https://platform.minimax.cn/docs/api-reference/api-overview',
            intl: 'https://platform.minimax.io/docs/api-reference/api-overview',
        });
        expect(getProviderDocs('kimi')?.intl).toContain('moonshot.ai');
        expect(getProviderDocs('deepseek')?.intl).toBeUndefined();
        expect(getProviderDocs('siliconflow')).toMatchObject({
            cn: 'https://docs.siliconflow.cn/cn/userguide/quickstart',
            intl: 'https://docs.siliconflow.com/en/userguide/quickstart',
        });
        expect(getProviderDocs('siliconflow-global')?.cn).toBeUndefined();
        expect(getProviderDocs('siliconflow-global')?.intl).toContain('siliconflow.com');
        expect(getProviderDocs('xai')?.cn).toBeUndefined();
        expect(getProviderDocs('xai')?.intl).toBe('https://docs.x.ai/developers/quickstart');
        expect(getProviderDocs('openrouter')?.cn).toBeUndefined();
        expect(getProviderDocs('openrouter')?.intl).toBe('https://openrouter.ai/docs/quickstart');
        expect(getProviderDocs('trustedrouter')?.cn).toBeUndefined();
        expect(getProviderDocs('trustedrouter')?.intl).toContain('https://trustedrouter.com/docs');
        expect(getProviderDocs('mimo')?.cn).toContain('platform.xiaomimimo.com');
        expect(getProviderDocs('mimo')?.intl).toBeUndefined();
        expect(getProviderDocs('hunyuan')).toMatchObject({
            cn: 'https://cloud.tencent.com/document/product/1729',
            intl: 'https://www.tencentcloud.com/document/product/1278',
        });
        expect(getProviderDocs('qianfan')?.cn).toContain('cloud.baidu.com');
        expect(getProviderDocs('qianfan')?.intl).toBeUndefined();
    });

    it('海外提供商只有一个入口；MiniMax Code OAuth 没有', () => {
        for (const id of ['openai', 'anthropic', 'azure', 'gemini'] as const) {
            expect(getProviderDocs(id)?.cn, id).toBeUndefined();
            expect(getProviderDocs(id)?.intl, id).toMatch(/^https:\/\//);
        }
        expect(getProviderDocs('minimax-code')).toBeNull();
    });

    it('每个提供商都附有获取 API Key 的说明和模型列表', () => {
        for (const id of [...VENDOR_PROVIDER_IDS, 'openai', 'anthropic', 'azure', 'gemini'] as const) {
            const docs = getProviderDocs(id);
            expect(docs?.apiKey, id).toMatch(/^https:\/\//);
            expect(docs?.models, id).toMatch(/^https:\/\//);
        }
    });
});
