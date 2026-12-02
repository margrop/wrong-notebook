import { describe, expect, it } from 'vitest';
import { PAGE_SIZE_OPTIONS, clampPage, parsePageSizeOption } from '@/lib/constants/pagination';

describe('clampPage', () => {
    it('把跳页值夹紧到合法页码', () => {
        expect(clampPage(7, 10, 1)).toBe(7);
        expect(clampPage(0, 10, 1)).toBe(1);
        expect(clampPage(99, 10, 1)).toBe(10);
        expect(clampPage(3.9, 10, 1)).toBe(3);
    });

    it('非法数字或总页数为 0 时保持当前页', () => {
        expect(clampPage(Number.NaN, 10, 4)).toBe(4);
        expect(clampPage(Number.POSITIVE_INFINITY, 10, 4)).toBe(4);
        expect(clampPage(2, 0, 4)).toBe(4);
    });
});

describe('parsePageSizeOption', () => {
    it('只接受预置的每页条数', () => {
        expect(parsePageSizeOption('50')).toBe(50);
        expect(parsePageSizeOption(String(PAGE_SIZE_OPTIONS[0]))).toBe(PAGE_SIZE_OPTIONS[0]);
        expect(parsePageSizeOption('19')).toBeNull();
        expect(parsePageSizeOption(null)).toBeNull();
    });
});
