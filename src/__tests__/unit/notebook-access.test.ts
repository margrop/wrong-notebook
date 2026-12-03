import { describe, expect, it } from 'vitest';
import {
    accessibleErrorItemOwnerOrShareWhere,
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
        // 成员被移除后，即使题是其录入的（item.userId 相同）也按错题本归属判定，不再升格为 owner
        expect(resolveErrorItemRole('creator', { ...item, subject: { userId: 'owner', shares: [] } })).toBeNull();
        expect(resolveErrorItemRole('creator', { ...item, subjectId: 'notebook', subject: null })).toBeNull();
        expect(canWriteNotebook('owner')).toBe(true);
        expect(canWriteNotebook('edit')).toBe(true);
        expect(canWriteNotebook('read')).toBe(false);
        expect(canWriteNotebook(null)).toBe(false);
    });

    it('无错题本的旧数据按创建者判定', () => {
        expect(resolveErrorItemRole('creator', { userId: 'creator', subjectId: null })).toBe('owner');
        expect(resolveErrorItemRole('other', { userId: 'creator', subjectId: null })).toBeNull();
    });

    it('可读条件只把创建者用于无错题本的旧数据，并覆盖自有/共享错题本', () => {
        expect(accessibleErrorItemWhere('u1', [])).toEqual({ userId: 'u1', subjectId: null });
        expect(accessibleErrorItemWhere('u1', ['n1', 'n2'])).toEqual({
            OR: [{ userId: 'u1', subjectId: null }, { subjectId: { in: ['n1', 'n2'] } }],
        });
        expect(accessibleErrorItemOwnerOrShareWhere('u1')).toEqual({
            OR: [
                { userId: 'u1', subjectId: null },
                { subject: { userId: 'u1' } },
                { subject: { shares: { some: { memberId: 'u1', status: 'active' } } } },
            ],
        });
        expect(writableErrorItemWhere('u1', [])).toEqual({
            OR: [{ userId: 'u1', subjectId: null }],
        });
        expect(writableErrorItemWhere('u1', ['n1'])).toEqual({
            OR: [{ userId: 'u1', subjectId: null }, { subjectId: { in: ['n1'] } }],
        });
    });
});
