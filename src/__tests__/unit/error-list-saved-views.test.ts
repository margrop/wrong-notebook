// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
    MAX_SAVED_FILTER_VIEWS,
    SAVED_FILTER_VIEWS_STORAGE_KEY,
    countActiveFilters,
    createSavedFilterView,
    filtersSignature,
    mergeSavedFilterView,
    parseSavedFilterViews,
    readSavedFilterViews,
    removeSavedFilterView,
    sanitizeErrorListFilters,
    writeSavedFilterViews,
} from '@/lib/error-list/saved-filter-views';
import type { SavedFilterView } from '@/lib/error-list/saved-filter-views';
import type { ErrorListFilters } from '@/lib/error-list/error-list-filters';

const filters: ErrorListFilters = {
    search: '二次函数',
    mastery: 'new',
    timeRange: 'week',
    tag: '二次函数',
    gradeSemester: '八年级上',
    chapter: '函数',
    paperLevel: 'all',
    questionTypes: ['single_choice', 'none'],
};

const emptyFilters: ErrorListFilters = {
    search: '',
    mastery: 'all',
    timeRange: 'all',
    tag: null,
    gradeSemester: '',
    chapter: '',
    paperLevel: 'all',
    questionTypes: [],
};

describe('sanitizeErrorListFilters', () => {
    it('保留合法筛选并带上可选的错题本', () => {
        expect(sanitizeErrorListFilters({ ...filters, subjectId: 'math' })).toEqual({ ...filters, subjectId: 'math' });
    });

    it('非法状态、时间范围、标签与题型数组返回 null', () => {
        expect(sanitizeErrorListFilters({ ...filters, mastery: 'unknown' })).toBeNull();
        expect(sanitizeErrorListFilters({ ...filters, timeRange: 'year' })).toBeNull();
        expect(sanitizeErrorListFilters({ ...filters, tag: 42 })).toBeNull();
        expect(sanitizeErrorListFilters({ ...filters, questionTypes: ['single_choice', 1] })).toBeNull();
        expect(sanitizeErrorListFilters({ ...filters, search: null })).toBeNull();
        expect(sanitizeErrorListFilters(null)).toBeNull();
    });
});

describe('parseSavedFilterViews / 读写', () => {
    it('跳过损坏条目并按上限截断', () => {
        const views = Array.from({ length: MAX_SAVED_FILTER_VIEWS + 2 }, (_, index) => ({
            id: `view-${index}`,
            name: `视图 ${index}`,
            filters,
            createdAt: index,
        }));
        const parsed = parseSavedFilterViews(JSON.stringify([
            ...views,
            { id: 'bad', name: '坏数据', filters: { ...filters, mastery: 'unknown' }, createdAt: 1 },
        ]));
        expect(parsed).toHaveLength(MAX_SAVED_FILTER_VIEWS);
        expect(parsed.map((view) => view.id)).toEqual(views.slice(0, MAX_SAVED_FILTER_VIEWS).map((view) => view.id));
    });

    it('不是数组、JSON 损坏或空字符串时返回空列表', () => {
        expect(parseSavedFilterViews(null)).toEqual([]);
        expect(parseSavedFilterViews('')).toEqual([]);
        expect(parseSavedFilterViews('{')).toEqual([]);
        expect(parseSavedFilterViews('{"id":"x"}')).toEqual([]);
    });

    it('写入后能按同一存储键读回', () => {
        writeSavedFilterViews(localStorage, [createSavedFilterView('复习', filters, [], 1)]);
        expect(localStorage.getItem(SAVED_FILTER_VIEWS_STORAGE_KEY)).toContain('复习');
        expect(readSavedFilterViews(localStorage).map((view) => view.name)).toEqual(['复习']);
    });
});

describe('视图合并与删除', () => {
    const existing = createSavedFilterView('待复习', filters, [], 100);
    const other = createSavedFilterView('其他', emptyFilters, [], 200);

    it('同一筛选重复保存时复用 id，并替换同名视图', () => {
        const renamed = createSavedFilterView('改名', filters, [existing], 300);
        expect(renamed.id).toBe(existing.id);
        const merged = mergeSavedFilterView([other, existing], renamed);
        expect(merged.map((view) => view.name)).toEqual(['改名', '其他']);
    });

    it('删除只移除指定视图', () => {
        const merged = mergeSavedFilterView([other, existing], existing);
        expect(removeSavedFilterView(merged, other.id).map((view) => view.name)).toEqual(['待复习']);
    });

    it('超出上限时保留最新保存的视图', () => {
        let views: SavedFilterView[] = [];
        for (let index = 0; index < MAX_SAVED_FILTER_VIEWS + 3; index++) {
            views = mergeSavedFilterView(views, createSavedFilterView(`视图 ${index}`, {
                ...emptyFilters,
                search: `题 ${index}`,
            }, views, 1000 + index));
        }
        expect(views).toHaveLength(MAX_SAVED_FILTER_VIEWS);
        expect(views[0].name).toBe(`视图 ${MAX_SAVED_FILTER_VIEWS + 2}`);
        expect(views.some((view) => view.name === '视图 0')).toBe(false);
    });
});

describe('筛选签名与计数', () => {
    it('签名只随筛选值变化，顺序稳定', () => {
        expect(filtersSignature(filters)).toBe(filtersSignature({ ...filters }));
        expect(filtersSignature({ ...filters, search: '方程' })).not.toBe(filtersSignature(filters));
    });

    it('统计已启用的筛选条件，空筛选为 0', () => {
        expect(countActiveFilters(emptyFilters)).toBe(0);
        expect(countActiveFilters(filters)).toBe(7);
        expect(countActiveFilters({ ...emptyFilters, questionTypes: ['none'] })).toBe(1);
    });
});
