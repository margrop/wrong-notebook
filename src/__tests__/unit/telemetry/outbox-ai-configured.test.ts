/**
 * 外发遥测的 AI 配置判定：与渠道分工共用 isProviderConfigured，覆盖 Ollama 与 MiniMax Code 登录态
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '@/lib/config/defaults';
import type { AppConfig } from '@/lib/config/types';
import type { MiniMaxCodeState } from '@/lib/minimax-code/store';

const mocks = vi.hoisted(() => ({
    config: {} as AppConfig,
    minimax: {} as MiniMaxCodeState,
    readMiniMaxCodeState: vi.fn(),
}));

vi.mock('@/lib/config', () => ({ getAppConfig: () => mocks.config, updateAppConfig: vi.fn() }));
vi.mock('@/lib/minimax-code/store', () => ({
    readMiniMaxCodeState: (site: string) => {
        mocks.readMiniMaxCodeState(site);
        return mocks.minimax;
    },
}));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/app-version', () => ({ getAppVersion: () => 'test' }));
vi.mock('@/lib/logger', () => ({
    createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));
vi.mock('@/lib/telemetry/server', () => ({ OUTBOX_MAX_AGE_DAYS: 7, recordEvent: vi.fn() }));
vi.mock('@/lib/telemetry/state', () => ({ getTelemetryState: vi.fn(), isValidTelemetryEndpoint: vi.fn(() => true) }));
vi.mock('@/lib/telemetry/ingest-contract', () => ({ MAX_BATCH_ITEMS: 100, utcDay: (date: Date) => date.toISOString().slice(0, 10) }));

import { isAiConfigured } from '@/lib/telemetry/outbox';

const account = {
    accessToken: 'token',
    refreshToken: null,
    expiresAt: '2099-01-01',
    userId: null,
    name: null,
    email: null,
    loggedInAt: '2026-12-04',
};

describe('isAiConfigured', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.config = { ...DEFAULT_CONFIG };
        mocks.minimax = {};
    });

    it('本地 Ollama 使用内置占位 Key，即使未填写 apiKey 也算已配置', () => {
        mocks.config = { ...DEFAULT_CONFIG, aiProvider: 'ollama' };
        expect(isAiConfigured()).toBe(true);
    });

    it('OpenAI 仅当活动实例有 apiKey 时为已配置', () => {
        mocks.config = {
            ...DEFAULT_CONFIG,
            aiProvider: 'openai',
            openai: { instances: [{ id: 'a', name: 'A', apiKey: '', baseUrl: '', model: '' }], activeInstanceId: 'a' },
        };
        expect(isAiConfigured()).toBe(false);

        mocks.config = {
            ...DEFAULT_CONFIG,
            aiProvider: 'openai',
            openai: { instances: [{ id: 'a', name: 'A', apiKey: 'sk-test', baseUrl: '', model: '' }], activeInstanceId: 'a' },
        };
        expect(isAiConfigured()).toBe(true);
    });

    it('MiniMax Code 以服务端登录凭据判断，未登录时为未配置', () => {
        mocks.config = { ...DEFAULT_CONFIG, aiProvider: 'minimax-code' };
        expect(isAiConfigured()).toBe(false);
        expect(mocks.readMiniMaxCodeState).toHaveBeenCalledWith('cn');

        mocks.minimax = { account };
        expect(isAiConfigured()).toBe(true);
    });

    it('MiniMax Code 国际版读取国际站凭据', () => {
        mocks.config = { ...DEFAULT_CONFIG, aiProvider: 'minimax-code-global' };
        mocks.minimax = { account };
        expect(isAiConfigured()).toBe(true);
        expect(mocks.readMiniMaxCodeState).toHaveBeenCalledWith('global');
    });
});
