// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
    LIST_POSITION_STORAGE_PREFIX,
    listPositionKey,
    readListPosition,
    updateListPositionItem,
    writeListPosition,
} from '@/lib/error-list/list-position';
import type { ErrorListFilters } from '@/lib/error-list/error-list-filters';

const filters: ErrorListFilters = {
    search: '方程',
    mastery: 'reviewing',
    timeRange: 'month',
    tag: null,
    gradeSemester: '七年级下',
    chapter: '方程',
    paperLevel: 'paper-a',
    questionTypes: ['calculation'],
};

describe('listPositionKey', () => {
    it('每个错题本使用独立键', () => {
        expect(listPositionKey('math')).toBe(`${LIST_POSITION_STORAGE_PREFIX}math`);
        expect(listPositionKey('all')).not.toBe(listPositionKey('math'));
    });
});

describe('readListPosition / writeListPosition', () => {
    it('写入后能恢复页码、滚动位置与筛选', () => {
        const key = listPositionKey('math');
        writeListPosition(sessionStorage, key, { page: 3, scrollY: 812.6, filters });
        expect(readListPosition(sessionStorage, key)).toEqual({ page: 3, scrollY: 813, filters });
    });

    it('页码、滚动距离或筛选非法时返回 null', () => {
        const key = listPositionKey('math');
        sessionStorage.setItem(key, JSON.stringify({ page: 0, scrollY: 10, filters }));
        expect(readListPosition(sessionStorage, key)).toBeNull();
        sessionStorage.setItem(key, JSON.stringify({ page: 2, scrollY: -1, filters }));
        expect(readListPosition(sessionStorage, key)).toBeNull();
        sessionStorage.setItem(key, JSON.stringify({ page: 2, scrollY: 10, filters: { ...filters, mastery: 'bad' } }));
        expect(readListPosition(sessionStorage, key)).toBeNull();
        sessionStorage.setItem(key, 'not json');
        expect(readListPosition(sessionStorage, key)).toBeNull();
        expect(readListPosition(sessionStorage, 'missing-key')).toBeNull();
    });

    it('支持记录与更新锚点题目 ID', () => {
        const key = listPositionKey('physics');
        writeListPosition(sessionStorage, key, { page: 2, scrollY: 450, filters, itemId: 'item-3' });
        expect(readListPosition(sessionStorage, key)).toEqual({ page: 2, scrollY: 450, filters, itemId: 'item-3' });

        updateListPositionItem(sessionStorage, key, 'item-4');
        expect(readListPosition(sessionStorage, key)?.itemId).toBe('item-4');
    });

    it('写入失败不抛错', () => {
        const failingStorage = { setItem: () => { throw new Error('quota'); } };
        expect(() => writeListPosition(failingStorage, 'key', { page: 1, scrollY: 0, filters })).not.toThrow();
    });
});
