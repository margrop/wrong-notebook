/**
 * 错题试卷逻辑与打印导出单元测试
 */
import { describe, it, expect, vi } from 'vitest';
import { masteryStatusWhere } from '@/lib/mastery-status';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/ai', () => ({ getAIService: vi.fn() }));

import { buildSourceWhere, pickLeastPracticed, sampleItems, snapshotOriginalQuestion, summarizePaperStatus, EXAM_MODES, NO_ITEM_SOURCE } from '@/lib/exam/exam';
import { buildExamHtmlDocument, examFileName, KATEX_CSS_URL } from '@/lib/exam/exam-print';
import { KATEX_INLINE_CSS, KATEX_INLINE_VERSION } from '@/lib/exam/katex-inline-css';
import { regionFromPoints } from '@/lib/image-crop';

describe('buildSourceWhere', () => {
    const MASTERED = masteryStatusWhere('mastered', 50);

    it('未掌握范围选待复习和复习中的题', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'unmastered', count: 5 });
        expect(where).toMatchObject({
            userId: 'u1',
            subjectId: { in: ['s1'] },
            AND: [{ OR: [masteryStatusWhere('new', 50), masteryStatusWhere('reviewing', 50)] }],
            shortId: { not: null },
        });
    });

    it('原题直出要求题干非空，其他模式不加该条件', () => {
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, requireQuestionText: true }).questionText).toEqual({ not: null });
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5 }).questionText).toBeUndefined();
    });

    it('已掌握范围选已掌握的题，并可按知识点过滤', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1', 's2'], scope: 'mastered', count: 5, tagNames: ['函数'] });
        expect(where.AND).toEqual([MASTERED]);
        expect(where.tags).toEqual({ some: { name: { in: ['函数'] } } });
    });

    it('按用户的已掌握阈值划分掌握范围', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'mastered', count: 5 }, 80);
        expect(where.AND).toEqual([masteryStatusWhere('mastered', 80)]);
    });

    it('全部范围不限制掌握状态', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5 });
        expect(where).not.toHaveProperty('NOT');
        expect(where).not.toHaveProperty('AND');
        expect(where).not.toHaveProperty('tags');
    });

    it('按掌握状态多选筛选（待复习 / 复习中 / 已掌握）', () => {
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', masteryStatuses: ['new'], count: 5 }).AND)
            .toEqual([masteryStatusWhere('new', 50)]);
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', masteryStatuses: ['reviewing'], count: 5 }).AND)
            .toEqual([masteryStatusWhere('reviewing', 50)]);
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', masteryStatuses: ['new', 'reviewing'], count: 5 }).AND)
            .toEqual([{ OR: [masteryStatusWhere('new', 50), masteryStatusWhere('reviewing', 50)] }]);
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', masteryStatuses: ['new', 'mastered'], count: 5 }, 70).AND)
            .toEqual([{ OR: [masteryStatusWhere('new', 70), masteryStatusWhere('mastered', 70)] }]);
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'unmastered', masteryStatuses: [], count: 5 }))
            .not.toHaveProperty('AND');
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'unmastered', masteryStatuses: ['new', 'reviewing', 'mastered'], count: 5 }))
            .not.toHaveProperty('AND');
    });

    it('按题型多选过滤：只选具体题型时按 in 过滤', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, questionTypes: ['single_choice', 'solution'] });
        expect(where.AND).toEqual([{ OR: [{ questionType: { in: ['single_choice', 'solution'] } }] }]);
    });

    it('按题型多选过滤：只选 none 时筛未设置题型的题', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, questionTypes: ['none'] });
        expect(where.AND).toEqual([{ OR: [{ questionType: null }] }]);
    });

    it('按题型多选过滤：题型与 none 混合时 OR 合并', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, questionTypes: ['fill_blank', 'none'] });
        expect(where.AND).toEqual([{ OR: [{ questionType: { in: ['fill_blank'] } }, { questionType: null }] }]);
    });

    it('题型筛选与掌握范围条件共存', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'mastered', count: 5, questionTypes: ['solution'] });
        expect(where.AND).toEqual([
            MASTERED,
            { OR: [{ questionType: { in: ['solution'] } }] },
        ]);
    });

    it('questionTypes 未设置或为空数组时不加筛选条件', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, questionTypes: [] });
        expect(where).not.toHaveProperty('AND');
    });

    it('未知题型 key 被忽略', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, questionTypes: ['unknown_type'] });
        expect(where).not.toHaveProperty('AND');
    });

    it('未知题型 key 与已知题型混合时仅保留已知值', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, questionTypes: ['unknown_type', 'solution'] });
        expect(where.AND).toEqual([{ OR: [{ questionType: { in: ['solution'] } }] }]);
    });

    it('按来源多选过滤：具体来源去重去空白后按 in 过滤', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, itemSources: [' 期中试卷 ', '期末试卷', '期中试卷'] });
        expect(where.AND).toEqual([{ OR: [{ source: { in: ['期中试卷', '期末试卷'] } }] }]);
    });

    it('按来源多选过滤：仅选 __none__ 时匹配未设置（null 或空串）', () => {
        const where = buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, itemSources: [NO_ITEM_SOURCE] });
        expect(where.AND).toEqual([{ OR: [{ source: null }, { source: '' }] }]);
    });

    it('按来源多选过滤：具体来源与 __none__ 混合，且与掌握范围、题型共存', () => {
        const where = buildSourceWhere('u1', {
            subjectIds: ['s1'],
            scope: 'mastered',
            count: 5,
            questionTypes: ['solution'],
            itemSources: ['期中试卷', NO_ITEM_SOURCE],
        });
        expect(where.AND).toEqual([
            MASTERED,
            { OR: [{ questionType: { in: ['solution'] } }] },
            { OR: [{ source: { in: ['期中试卷'] } }, { source: null }, { source: '' }] },
        ]);
    });

    it('itemSources 仅含空串或为空数组时不加筛选条件', () => {
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, itemSources: [] })).not.toHaveProperty('AND');
        expect(buildSourceWhere('u1', { subjectIds: ['s1'], scope: 'all', count: 5, itemSources: ['   '] })).not.toHaveProperty('AND');
    });
});

describe('sampleItems', () => {
    it('不足题量时返回全部且不重复', () => {
        const result = sampleItems([1, 2, 3], 10);
        expect([...result].sort()).toEqual([1, 2, 3]);
    });

    it('按题量截取', () => {
        expect(sampleItems([1, 2, 3, 4, 5], 2)).toHaveLength(2);
    });
});

describe('pickLeastPracticed', () => {
    const items = [
        { id: 'a', practiceCount: 3 },
        { id: 'b', practiceCount: 0 },
        { id: 'c', practiceCount: 1 },
        { id: 'd', practiceCount: 0 },
    ];

    it('按练习次数从少到多选取', () => {
        const picked = pickLeastPracticed(items, 3);
        expect(picked.slice(0, 2).map((item) => item.id).sort()).toEqual(['b', 'd']);
        expect(picked[2].id).toBe('c');
    });

    it('练习次数相同的题目之间随机', () => {
        const first = new Set(Array.from({ length: 50 }, () => pickLeastPracticed(items, 1)[0].id));
        expect(first).toEqual(new Set(['b', 'd']));
    });

    it('练习次数相同时优先选择未出现在已有试卷中的题目', () => {
        const candidates = [
            { id: 'in-exam-0', practiceCount: 0, inExam: true },
            { id: 'fresh-0', practiceCount: 0, inExam: false },
            { id: 'in-exam-1', practiceCount: 1, examCount: 2 },
            { id: 'fresh-1', practiceCount: 1, examCount: 0 },
        ];
        const picked = pickLeastPracticed(candidates, 4);
        expect(picked.map((item) => item.id)).toEqual(['fresh-0', 'in-exam-0', 'fresh-1', 'in-exam-1']);
    });

    it('同练习次数且都未进过试卷（或都进过试卷）时保持随机', () => {
        const candidates = [
            { id: 'used-a', practiceCount: 1, inExam: true },
            { id: 'used-b', practiceCount: 1, inExam: true },
            { id: 'fresh-a', practiceCount: 1, inExam: false },
            { id: 'fresh-b', practiceCount: 1, inExam: false },
        ];
        const firstChoice = new Set(Array.from({ length: 50 }, () => pickLeastPracticed(candidates, 1)[0].id));
        expect(firstChoice).toEqual(new Set(['fresh-a', 'fresh-b']));
        const thirdChoice = new Set(Array.from({ length: 50 }, () => pickLeastPracticed(candidates, 3)[2].id));
        expect(thirdChoice).toEqual(new Set(['used-a', 'used-b']));
    });

    it('不足题量时返回全部', () => {
        expect(pickLeastPracticed(items, 10)).toHaveLength(4);
    });
});

describe('summarizePaperStatus', () => {
    it('存在待生成题目时为生成中', () => {
        expect(summarizePaperStatus(['ready', 'pending'])).toBe('generating');
    });

    it('全部成功、部分失败、全部失败', () => {
        expect(summarizePaperStatus(['ready', 'ready'])).toBe('ready');
        expect(summarizePaperStatus(['ready', 'failed'])).toBe('partial');
        expect(summarizePaperStatus(['failed', 'failed'])).toBe('failed');
    });
});

describe('EXAM_MODES', () => {
    it('包含 generate 和 original', () => {
        expect(EXAM_MODES).toEqual(['generate', 'original']);
    });
});

describe('snapshotOriginalQuestion', () => {
    it('复制原题全部快照字段并置为 ready', () => {
        const item = {
            questionText: '求解 x + 2 = 5',
            answerText: 'x = 3',
            analysis: '移项',
            figureSvg: '<svg/>',
            figureImage: 'data:image/png;base64,QUJD',
            figureUploadImage: null,
            figureSource: 'image',
            figureScale: 65,
            figureAlign: 'left',
            answerSpacePx: 240,
            questionType: 'solution',
        };
        expect(snapshotOriginalQuestion(item)).toEqual({
            questionText: '求解 x + 2 = 5',
            answerText: 'x = 3',
            analysis: '移项',
            figureSvg: '<svg/>',
            figureImage: 'data:image/png;base64,QUJD',
            figureUploadImage: null,
            figureSource: 'image',
            figureScale: 65,
            figureAlign: 'left',
            answerSpacePx: 240,
            questionType: 'solution',
            status: 'ready',
        });
    });
});

describe('exam-print', () => {
    it('导出文档内嵌 KaTeX 样式与字体并转义标题', () => {
        const html = buildExamHtmlDocument('<数学> & 物理', '<div class="exam-sheet">内容</div>', 'zh-CN', KATEX_INLINE_CSS);
        expect(html.startsWith('<!doctype html>')).toBe(true);
        expect(html).toContain('<style>');
        expect(html).toContain('.katex-mathml');
        expect(html).toContain('@font-face');
        expect(html).toContain('data:font/woff2;base64,');
        expect(html).not.toContain('url(fonts/');
        expect(html).not.toContain(KATEX_CSS_URL);
        expect(html).toContain('<title>&lt;数学&gt; &amp; 物理</title>');
        expect(html).toContain('<div class="exam-sheet">内容</div>');
    });

    it('未提供内嵌样式时回退外链 KaTeX 样式', () => {
        const html = buildExamHtmlDocument('试卷', '<div class="exam-sheet">内容</div>');
        expect(html).toContain(`<link rel="stylesheet" href="${KATEX_CSS_URL}">`);
        expect(html).not.toContain('@font-face');
    });

    it('KaTeX 样式版本与安装的 katex 一致，避免类名前缀不匹配', async () => {
        const { version } = (await import('katex')).default;
        expect(KATEX_CSS_URL).toContain(`katex@${version}/`);
        expect(KATEX_INLINE_VERSION).toBe(version);
        expect(KATEX_INLINE_CSS).toContain('.katex-mathml');
        expect(KATEX_INLINE_CSS).not.toContain('url(fonts/');
    });

    it('文件名去掉非法字符', () => {
        expect(examFileName('数学 2026/10/18 测试')).toBe('数学_2026_10_18_测试.html');
        expect(examFileName('')).toBe('exam.html');
    });
});

describe('regionFromPoints', () => {
    it('任意方向拖动都得到正向矩形并限制在图片内', () => {
        expect(regionFromPoints(0.8, 0.9, 0.2, 0.1)).toEqual({ x: 0.2, y: 0.1, width: expect.closeTo(0.6), height: expect.closeTo(0.8) });
        expect(regionFromPoints(-0.5, 0.5, 1.5, 0.6)).toMatchObject({ x: 0, width: 1 });
    });
});
