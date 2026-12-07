import { describe, expect, it } from 'vitest';
import {
    resolveQuestionDifficulty,
    resolveQuestionMode,
    summarizePaperModes,
} from '@/lib/exam/exam-types';

describe('exam question mode helpers', () => {
    it('单题 mode 优先，缺省或非法值回退整卷 mode', () => {
        expect(resolveQuestionMode('original', 'generate')).toBe('original');
        expect(resolveQuestionMode('generate', 'original')).toBe('generate');
        expect(resolveQuestionMode(null, 'original')).toBe('original');
        expect(resolveQuestionMode(undefined, 'generate')).toBe('generate');
        expect(resolveQuestionMode('invalid', 'original')).toBe('original');
    });

    it('单题变式难度优先，缺省回退整卷难度，原题卷默认 medium', () => {
        expect(resolveQuestionDifficulty('hard', 'easy')).toBe('hard');
        expect(resolveQuestionDifficulty(null, 'harder')).toBe('harder');
        expect(resolveQuestionDifficulty(null, 'original')).toBe('medium');
        expect(resolveQuestionDifficulty('invalid', 'original')).toBe('medium');
    });

    it('汇总卷内原题与变式数量并识别混合卷', () => {
        expect(summarizePaperModes([{ mode: 'original' }, { mode: 'generate' }, { mode: null }], 'original')).toEqual({
            originalCount: 2,
            generateCount: 1,
            isMixed: true,
        });
        expect(summarizePaperModes([{ mode: null }, { mode: 'original' }], 'original')).toEqual({
            originalCount: 2,
            generateCount: 0,
            isMixed: false,
        });
        expect(summarizePaperModes([{ mode: 'generate' }], 'generate')).toEqual({
            originalCount: 0,
            generateCount: 1,
            isMixed: false,
        });
    });
});
