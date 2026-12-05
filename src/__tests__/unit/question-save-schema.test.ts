/**
 * 题目入库校验：原题图片地址只接受位图 Data URI 或站内相对路径，
 * GeoGebra 命令与图片地址都有长度上限。
 */
import { describe, expect, it } from 'vitest';
import { MAX_FIGURE_IMAGE_LENGTH } from '@/lib/figure-image';
import { importSchema } from '@/lib/question/question-save';
import { MAX_GEOGEBRA_COMMANDS_LENGTH } from '@/lib/question/input-limits';

const parse = (input: Record<string, unknown>) => importSchema.safeParse({ questionText: '题目', subjectId: 'math', ...input });

describe('importSchema 原题图片地址', () => {
    it('缺省或空串表示无图', () => {
        expect(importSchema.parse({ questionText: '题目' }).originalImageUrl).toBe('');
        expect(parse({ originalImageUrl: '' }).success).toBe(true);
        expect(parse({ originalImageUrl: '   ' }).success).toBe(true);
    });

    it.each([
        'data:image/png;base64,QUJD',
        'data:image/jpeg;base64,QUJD',
        'data:image/jpg;base64,QUJD',
        'data:image/webp;base64,QUJD',
        'data:image/gif;base64,QUJD',
        'data:image/avif;base64,QUJD',
        '/uploads/questions/1.png',
    ])('接受合法位图 Data URI 或站内路径 %s', (originalImageUrl) => {
        expect(parse({ originalImageUrl }).success).toBe(true);
    });

    it.each([
        'javascript:alert(1)',
        'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        'data:text/html;base64,PGh0bWw+',
        'https://tracker.example.com/pixel.png',
        '//evil.example.com/x.png',
        '/uploads/a.png?tracking=1',
        'relative/path.png',
    ])('拒绝可执行协议或外链 %s', (originalImageUrl) => {
        expect(parse({ originalImageUrl }).success).toBe(false);
    });

    it('超过图片地址长度上限时拒绝', () => {
        const oversized = `data:image/png;base64,${'A'.repeat(20 * 1024 * 1024)}`;
        expect(parse({ originalImageUrl: oversized }).success).toBe(false);
    });
});

describe('importSchema GeoGebra 命令长度', () => {
    it('上限内接受，超限拒绝', () => {
        expect(parse({ geogebraCommands: 'A=(0,0)'.repeat(Math.floor(MAX_GEOGEBRA_COMMANDS_LENGTH / 8)) }).success).toBe(true);
        expect(parse({ geogebraCommands: 'x'.repeat(MAX_GEOGEBRA_COMMANDS_LENGTH + 1) }).success).toBe(false);
    });

    it('null 与缺省均表示无演示', () => {
        expect(parse({ geogebraCommands: null }).success).toBe(true);
        expect(parse({}).success).toBe(true);
    });
});

describe('importSchema 裁剪原配图长度', () => {
    it('接受 2MB 以上且在上限内的 PNG 原配图，超限时拒绝', () => {
        const prefix = 'data:image/png;base64,';
        const over2M = prefix + 'A'.repeat(2_500_000);
        expect(parse({ figureImage: over2M }).success).toBe(true);
        const oversized = prefix + 'A'.repeat(MAX_FIGURE_IMAGE_LENGTH);
        expect(parse({ figureImage: oversized }).success).toBe(false);
    });
});
