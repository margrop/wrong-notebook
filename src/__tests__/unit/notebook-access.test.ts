import { describe, expect, it } from 'vitest';
import {
    accessibleErrorItemWhere,
    canWriteNotebook,
    resolveErrorItemRole,
    writableErrorItemWhere,
} from '@/lib/notebook-access';

describe('错题本共享权限', () => {
    it('错题本所有者始终可写，共享成员按角色，非成员无权', () => {
        const item = {
            userId: 'creator',
            subjectId: 'notebook',
            subject: { userId: 'owner', shares: [{ role: 'read' }] },
        };
        expect(resolveErrorItemRole('owner', item)).toBe('owner');
        expect(resolveErrorItemRole('creator', item)).toBe('read');
        // 查询按当前用户过滤共享关系后，非成员得到空 shares
        expect(resolveErrorItemRole('stranger', { ...item, subject: { userId: 'owner', shares: [] } })).toBeNull();
        expect(canWriteNotebook('owner')).toBe(true);
        expect(canWriteNotebook('edit')).toBe(true);
        expect(canWriteNotebook('read')).toBe(false);
        expect(canWriteNotebook(null)).toBe(false);
    });

    it('无错题本的旧数据按创建者判定', () => {
        expect(resolveErrorItemRole('creator', { userId: 'creator', subjectId: null })).toBe('owner');
        expect(resolveErrorItemRole('other', { userId: 'creator', subjectId: null })).toBeNull();
    });

    it('可读条件包含自建题与可访问错题本；可写条件排除只读错题本', () => {
        expect(accessibleErrorItemWhere('u1', [])).toEqual({ userId: 'u1' });
        expect(accessibleErrorItemWhere('u1', ['n1', 'n2'])).toEqual({
            OR: [{ userId: 'u1' }, { subjectId: { in: ['n1', 'n2'] } }],
        });
        expect(writableErrorItemWhere('u1', [])).toEqual({
            OR: [{ userId: 'u1', subjectId: null }],
        });
        expect(writableErrorItemWhere('u1', ['n1'])).toEqual({
            OR: [{ userId: 'u1', subjectId: null }, { subjectId: { in: ['n1'] } }],
        });
    });
});
