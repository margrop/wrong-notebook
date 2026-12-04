/**
 * 遥测调度器：重复启动或模块重载时不叠加定时器
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/telemetry/outbox', () => ({ flushOutbox: vi.fn(async () => undefined) }));
vi.mock('@/lib/telemetry/server', () => ({ purgeTelemetry: vi.fn(async () => 0) }));
vi.mock('@/lib/logger', () => ({
    createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import { startTelemetryScheduler } from '@/lib/telemetry/scheduler';

const scheduler = globalThis as typeof globalThis & { __telemetrySchedulerStarted?: boolean };

describe('startTelemetryScheduler', () => {
    beforeEach(() => {
        delete scheduler.__telemetrySchedulerStarted;
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        delete scheduler.__telemetrySchedulerStarted;
    });

    it('重复调用只注册一组清理与外发定时器', () => {
        const intervalSpy = vi.spyOn(globalThis, 'setInterval');

        startTelemetryScheduler();
        expect(intervalSpy).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(60 * 1000);
        expect(intervalSpy).toHaveBeenCalledTimes(2);

        startTelemetryScheduler();
        startTelemetryScheduler();
        vi.advanceTimersByTime(60 * 1000);
        expect(intervalSpy).toHaveBeenCalledTimes(2);
    });
});
