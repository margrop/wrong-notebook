/**
 * 按指定题号组卷的输入解析与排序。
 */
import { describe, it, expect } from 'vitest';
import {
    orderByQuestionIds,
    parseQuestionIdEntries,
    questionIdQueryParts,
    splitQuestionIdInput,
} from '@/lib/exam/exam-question-ids';

describe('splitQuestionIdInput', () => {
    it('按空格、中英文逗号与分号拆分并去掉空项', () => {
        expect(splitQuestionIdInput('1001, 1002；A3B4C5\n 1003')).toEqual(['1001', '1002', 'A3B4C5', '1003']);
    });
});

describe('parseQuestionIdEntries', () => {
    it('区分流水号、短 ID 与题目 ID，并保持输入顺序', () => {
        expect(parseQuestionIdEntries(['#1001', 'A3B4C5', 'cabcdefghijklmnopqrstuvwx'])).toEqual([
            { kind: 'seqNo', value: 1001 },
            { kind: 'shortId', value: 'A3B4C5' },
            { kind: 'id', value: 'cabcdefghijklmnopqrstuvwx' },
        ]);
    });

    it('同一题号重复出现时只保留第一次', () => {
        expect(parseQuestionIdEntries(['1001', '1001', '#1001', 'A3B4C5', 'A3B4C5'])).toEqual([
            { kind: 'seqNo', value: 1001 },
            { kind: 'shortId', value: 'A3B4C5' },
        ]);
    });

    it('按条目拆出查询数组，不产生空数组', () => {
        expect(questionIdQueryParts(parseQuestionIdEntries(['1001', 'A3B4C5']))).toEqual({
            seqNos: [1001],
            shortIds: ['A3B4C5'],
            ids: [],
        });
    });
});

describe('orderByQuestionIds', () => {
    it('按输入顺序排列，忽略未找到的题号并去重', () => {
        const items = [
            { id: 'e1', shortId: 'AAAAAA', seqNo: 1001 },
            { id: 'e2', shortId: 'BBBBBB', seqNo: 1002 },
        ];
        const entries = parseQuestionIdEntries(['BBBBBB', '1001', '#1001', '9999']);
        expect(orderByQuestionIds(items, entries).map((item) => item.id)).toEqual(['e2', 'e1']);
    });
});
