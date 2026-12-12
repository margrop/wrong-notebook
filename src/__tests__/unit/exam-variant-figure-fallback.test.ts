// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeFigureSource } from '@/lib/figure-scale';

const mocks = vi.hoisted(() => ({
    findUniquePaper: vi.fn(),
    findUniqueQuestion: vi.fn(),
    findManyQuestion: vi.fn(),
    updateQuestion: vi.fn(),
    updateManyQuestion: vi.fn(),
    updatePaper: vi.fn(),
    generateSimilarQuestion: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        examPaper: { findUnique: mocks.findUniquePaper, update: mocks.updatePaper },
        examQuestion: {
            findUnique: mocks.findUniqueQuestion,
            findMany: mocks.findManyQuestion,
            update: mocks.updateQuestion,
            updateMany: mocks.updateManyQuestion,
        },
    },
}));
vi.mock('@/lib/ai', () => ({
    getAIService: async () => ({ generateSimilarQuestion: mocks.generateSimilarQuestion }),
}));
vi.mock('@/lib/background-tasks', () => ({
    startBackgroundTask: () => ({ setProgress: vi.fn(), succeed: vi.fn(), fail: vi.fn(), cancel: vi.fn() }),
}));
vi.mock('@/contexts/LanguageContext', () => ({
    useLanguage: () => ({ t: { figure: { alt: 'figure' } } }),
}));

import { generateExamPaper } from '@/lib/exam/exam-generation';
import { QuestionFigure } from '@/components/question-figure';

describe('exam variant figure fallback (#237)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('normalizeFigureSource 保留显式 none 而不回退到原图或上传图', () => {
        expect(normalizeFigureSource('none', {
            svg: '<svg></svg>',
            image: 'data:image/png;base64,AAA',
            upload: 'data:image/png;base64,BBB',
        })).toBe('none');
    });

    it('QuestionFigure 在 source="none" 时不渲染旧配图', async () => {
        const container = document.createElement('div');
        const root = createRoot(container);
        await act(async () => {
            root.render(
                React.createElement(QuestionFigure, {
                    svg: null,
                    image: 'data:image/png;base64,AAA',
                    uploadImage: 'data:image/png;base64,BBB',
                    source: 'none',
                }),
            );
        });
        expect(container.querySelector('img')).toBeNull();
        await act(async () => { root.unmount(); });
    });

    it('举一反三未生成新 figureSvg 时保留原图快照但将 figureSource 设为 none', async () => {
        mocks.findUniquePaper.mockResolvedValue({
            userId: 'u1',
            title: '测试卷',
            difficulty: 'same',
            mode: 'generate',
            questions: [{ id: 'q1' }],
        });
        mocks.findUniqueQuestion.mockResolvedValue({
            bankQuestionId: null,
            errorItem: {
                questionText: '原题：数轴从左向右递增',
                knowledgePoints: '["数轴"]',
                gradeSemester: '七年级上',
                figureSvg: '<svg>old</svg>',
                figureImage: 'data:image/png;base64,OLDIMG',
                figureUploadImage: 'data:image/png;base64,OLDUPLOAD',
                figureSource: 'image',
                questionType: 'choice',
                tags: [{ name: '数轴' }],
            },
        });
        mocks.generateSimilarQuestion.mockResolvedValue({
            questionText: '变式题：数轴从右向左递增',
            answerText: 'B',
            analysis: '解析',
            figureSvg: null,
        });
        mocks.findManyQuestion.mockResolvedValue([{ status: 'ready' }]);

        await generateExamPaper('paper-1', 'zh');

        expect(mocks.updateQuestion).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 'q1' },
            data: expect.objectContaining({
                status: 'ready',
                figureSvg: null,
                figureImage: 'data:image/png;base64,OLDIMG',
                figureUploadImage: 'data:image/png;base64,OLDUPLOAD',
                figureSource: 'none',
            }),
        }));
    });
});
