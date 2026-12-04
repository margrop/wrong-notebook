import { describe, expect, it } from 'vitest';
import { parseImagePayload } from '@/lib/ai/image-data-url';

describe('parseImagePayload 解析图片 data URL', () => {
    it('data URL 声明类型优先于传入的 mimeType', () => {
        expect(parseImagePayload('data:image/png;base64,iVBORw0KGgo=', 'image/jpeg'))
            .toEqual({ mimeType: 'image/png', data: 'iVBORw0KGgo=' });
    });

    it('兼容含 + / - 的 MIME 子类型', () => {
        expect(parseImagePayload('data:image/svg+xml;base64,PHN2Zz4='))
            .toEqual({ mimeType: 'image/svg+xml', data: 'PHN2Zz4=' });
        expect(parseImagePayload('data:image/x-png;base64,AAAA'))
            .toEqual({ mimeType: 'image/x-png', data: 'AAAA' });
    });

    it('纯 base64 使用传入的 mimeType，缺省回退 image/jpeg', () => {
        expect(parseImagePayload('QUJD', 'image/webp')).toEqual({ mimeType: 'image/webp', data: 'QUJD' });
        expect(parseImagePayload('QUJD')).toEqual({ mimeType: 'image/jpeg', data: 'QUJD' });
    });
});
