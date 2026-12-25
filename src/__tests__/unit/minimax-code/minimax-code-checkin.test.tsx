// @vitest-environment jsdom
/**
 * MiniMaxCodeCheckin 组件：服务端实时状态优先于本地缓存，防止假成功记录隐藏立即签到入口
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MiniMaxCodeCheckin } from '@/components/settings/minimax-code-checkin';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { TimeZoneProvider } from '@/contexts/TimeZoneContext';
import type { MiniMaxCodeStatus } from '@/lib/minimax-code/status';

let container: HTMLDivElement;
let root: Root;

async function renderCheckin(checkin: MiniMaxCodeStatus['checkin'], onCheckin = vi.fn()) {
    await act(async () => root.render(
        <LanguageProvider>
            <TimeZoneProvider>
                <MiniMaxCodeCheckin
                    checkin={checkin}
                    autoCheckin={checkin.autoCheckin}
                    onAutoCheckinChange={vi.fn()}
                    busy={false}
                    onCheckin={onCheckin}
                />
            </TimeZoneProvider>
        </LanguageProvider>,
    ));
}

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe('MiniMaxCodeCheckin', () => {
    it('服务端明确返回今日未签到时，即使本地缓存为已签到仍显示未签到和立即签到按钮', async () => {
        const onCheckin = vi.fn();
        await renderCheckin({
            autoCheckin: true,
            today: { checkedToday: false, streakDays: 3, points: 400, bonusPoints: 0 },
            last: {
                date: '2026-12-25',
                status: 'checked-in',
                trigger: 'auto',
                points: 400,
                streakDays: 3,
                at: '2026-12-25T01:03:36.957Z',
            },
        }, onCheckin);

        const buttons = [...container.querySelectorAll('button')].filter((b) => b.getAttribute('role') !== 'switch');
        expect(buttons).toHaveLength(1);
        expect(container.textContent).not.toContain('+400');

        await act(async () => {
            buttons[0].click();
        });
        expect(onCheckin).toHaveBeenCalledTimes(1);
    });

    it('服务端状态查询失败（today 为 null）时回退展示本地今日成功记录', async () => {
        await renderCheckin({
            autoCheckin: true,
            today: null,
            last: {
                date: '2026-12-25',
                status: 'checked-in',
                trigger: 'auto',
                points: 400,
                streakDays: 3,
                at: '2026-12-25T01:03:36.957Z',
            },
        });

        const buttons = [...container.querySelectorAll('button')].filter((b) => b.getAttribute('role') !== 'switch');
        expect(buttons).toHaveLength(0);
        expect(container.textContent).toContain('+400');
    });

    it('服务端确认今日已签到时隐藏立即签到按钮', async () => {
        await renderCheckin({
            autoCheckin: true,
            today: { checkedToday: true, streakDays: 3, points: 400, bonusPoints: 0 },
            last: null,
        });

        const buttons = [...container.querySelectorAll('button')].filter((b) => b.getAttribute('role') !== 'switch');
        expect(buttons).toHaveLength(0);
        expect(container.textContent).toContain('+400');
    });
});
