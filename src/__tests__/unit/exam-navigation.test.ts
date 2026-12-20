import { describe, expect, it } from 'vitest';
import {
    buildExamDetailHref,
    buildExamPrintHref,
    resolveExamBackUrl,
    resolvePrintPreviewBackUrl,
    sanitizeReturnTo,
} from '@/lib/exam/exam-navigation';

describe('sanitizeReturnTo', () => {
    it('允许站内相对路径并去除首尾空白', () => {
        expect(sanitizeReturnTo(' /notebooks/math-1/exams ')).toBe('/notebooks/math-1/exams');
        expect(sanitizeReturnTo('/exams/p1?returnTo=%2Fnotebooks%2Fmath-1%2Fexams')).toBe('/exams/p1?returnTo=%2Fnotebooks%2Fmath-1%2Fexams');
    });

    it('拒绝外链、协议相对路径与空值', () => {
        expect(sanitizeReturnTo(null)).toBeNull();
        expect(sanitizeReturnTo('')).toBeNull();
        expect(sanitizeReturnTo('https://evil.example/exams')).toBeNull();
        expect(sanitizeReturnTo('//evil.example/exams')).toBeNull();
        expect(sanitizeReturnTo('notebooks/math-1/exams')).toBeNull();
    });
});

describe('resolveExamBackUrl', () => {
    it('优先返回安全的 returnTo 路径', () => {
        expect(resolveExamBackUrl('["other"]', '/notebooks/math-1/exams')).toBe('/notebooks/math-1/exams');
    });

    it('未传 returnTo 时，单一错题本试卷返回对应错题本的组卷打印页', () => {
        expect(resolveExamBackUrl('["math-1"]')).toBe('/notebooks/math-1/exams');
        expect(resolveExamBackUrl('["math-1"]', '//evil.example')).toBe('/notebooks/math-1/exams');
    });

    it('多错题本、空列表或非法 JSON 时兜底返回 /exams', () => {
        expect(resolveExamBackUrl('["math-1","eng-2"]')).toBe('/exams');
        expect(resolveExamBackUrl('[]')).toBe('/exams');
        expect(resolveExamBackUrl('invalid-json')).toBe('/exams');
        expect(resolveExamBackUrl(undefined)).toBe('/exams');
    });
});

describe('resolvePrintPreviewBackUrl', () => {
    it('优先使用 URL 中的 subjectId 返回来源错题本', () => {
        expect(resolvePrintPreviewBackUrl('math-1', [])).toBe('/notebooks/math-1');
    });

    it('无 subjectId 参数但题目均来自同一错题本时，返回该错题本', () => {
        expect(resolvePrintPreviewBackUrl(null, [{ subjectId: 'math-1' }, { subjectId: 'math-1' }])).toBe('/notebooks/math-1');
    });

    it('题目跨多个错题本或无归属时兜底返回 /notebooks', () => {
        expect(resolvePrintPreviewBackUrl(null, [{ subjectId: 'math-1' }, { subjectId: 'eng-2' }])).toBe('/notebooks');
        expect(resolvePrintPreviewBackUrl(null, [])).toBe('/notebooks');
    });
});

describe('buildExamDetailHref / buildExamPrintHref', () => {
    it('安全 returnTo 会编码拼接，非法 returnTo 自动忽略', () => {
        expect(buildExamDetailHref('p1', '/notebooks/math-1/exams')).toBe('/exams/p1?returnTo=%2Fnotebooks%2Fmath-1%2Fexams');
        expect(buildExamDetailHref('p1', 'https://evil.example')).toBe('/exams/p1');
        expect(buildExamPrintHref('p1', '/notebooks/math-1/exams')).toBe('/exams/p1/print?returnTo=%2Fnotebooks%2Fmath-1%2Fexams');
        expect(buildExamPrintHref('p1')).toBe('/exams/p1/print');
    });
});
