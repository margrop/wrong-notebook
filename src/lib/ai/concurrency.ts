/**
 * AI 模型调用并发限制：同一模型（同一渠道、地址和模型名）同时进行的调用不超过上限，
 * 超出的调用按「交互优先 + 同优先级内按用户公平轮询」调度，避免单用户批量导入饿死其他用户的单题请求。
 * 支持排队超时（deadlineAt）、客户端取消（AbortSignal）立即退队与最大队列长度保护。
 * 上限每次取号时从配置读取，管理员修改后对之后的排队立即生效。
 */

import { parseConcurrencyLimit } from '../ai-concurrency-limit';
import { getAppConfig } from '../config';
import { createLogger } from '../logger';

const logger = createLogger('ai:concurrency');

export type ConcurrencyPriority = 'interactive' | 'background';

export const DEFAULT_MAX_QUEUE_SIZE = 100;

export interface ConcurrencyScheduleOptions {
    /** 交互式单题请求优先于后台/批量任务，默认 interactive */
    priority?: ConcurrencyPriority;
    /** 归属用户 ID；同优先级内按用户轮询，防止单个用户批量任务占满队列 */
    userId?: string;
    /** 绝对截止时间戳（ms）；排队超时后立即退队并拒绝 */
    deadlineAt?: number;
    /** 外部取消信号；触发后立即退队并拒绝 */
    signal?: AbortSignal;
    /** 单模型最大排队上限，超出时快速拒绝，默认 100 */
    maxQueueSize?: number;
}

interface Waiter {
    userKey: string;
    grant: () => void;
}

interface PriorityLane {
    userOrder: string[];
    byUser: Map<string, Waiter[]>;
    count: number;
}

interface ModelQueue {
    active: number;
    interactive: PriorityLane;
    background: PriorityLane;
}

const DEFAULT_USER_KEY = '__anonymous__';
const queues = new Map<string, ModelQueue>();

function createLane(): PriorityLane {
    return { userOrder: [], byUser: new Map(), count: 0 };
}

function enqueueInLane(lane: PriorityLane, waiter: Waiter): void {
    let list = lane.byUser.get(waiter.userKey);
    if (!list) {
        list = [];
        lane.byUser.set(waiter.userKey, list);
        lane.userOrder.push(waiter.userKey);
    }
    list.push(waiter);
    lane.count += 1;
}

function removeFromLane(lane: PriorityLane, waiter: Waiter): boolean {
    const list = lane.byUser.get(waiter.userKey);
    if (!list) return false;
    const idx = list.indexOf(waiter);
    if (idx === -1) return false;
    list.splice(idx, 1);
    lane.count -= 1;
    if (list.length === 0) {
        lane.byUser.delete(waiter.userKey);
        const orderIdx = lane.userOrder.indexOf(waiter.userKey);
        if (orderIdx !== -1) lane.userOrder.splice(orderIdx, 1);
    }
    return true;
}

function dequeueFromLane(lane: PriorityLane): Waiter | undefined {
    while (lane.userOrder.length > 0) {
        const userKey = lane.userOrder.shift()!;
        const list = lane.byUser.get(userKey);
        if (!list || list.length === 0) {
            lane.byUser.delete(userKey);
            continue;
        }
        const next = list.shift()!;
        lane.count -= 1;
        if (list.length > 0) {
            lane.userOrder.push(userKey);
        } else {
            lane.byUser.delete(userKey);
        }
        return next;
    }
    return undefined;
}

function totalWaiting(queue: ModelQueue): number {
    return queue.interactive.count + queue.background.count;
}

function dequeueNext(queue: ModelQueue): Waiter | undefined {
    if (queue.interactive.count > 0) return dequeueFromLane(queue.interactive);
    if (queue.background.count > 0) return dequeueFromLane(queue.background);
    return undefined;
}

function getLimit(): number {
    try {
        return parseConcurrencyLimit(getAppConfig().aiConcurrencyLimit);
    } catch {
        // 读取配置失败（或测试中模拟的配置模块未提供）时使用默认上限
        return parseConcurrencyLimit(undefined);
    }
}

function cleanupIfIdle(key: string, queue: ModelQueue): void {
    if (queue.active === 0 && totalWaiting(queue) === 0) {
        queues.delete(key);
    }
}

/** 在空位允许时依次放行排队的调用（交互优先，同优先级按用户轮询） */
function dispatch(key: string, queue: ModelQueue): void {
    const limit = getLimit();
    while (queue.active < limit && totalWaiting(queue) > 0) {
        const next = dequeueNext(queue);
        if (!next) break;
        queue.active += 1;
        next.grant();
    }
    cleanupIfIdle(key, queue);
}

function createAbortError(signal?: AbortSignal): Error {
    if (signal?.reason instanceof Error) return signal.reason;
    const err = new Error('AI request aborted while queued');
    err.name = 'AbortError';
    return err;
}

/** 取得一个调用名额，超出上限时排队等待；支持超时与取消立即退队 */
function acquire(key: string, options?: ConcurrencyScheduleOptions): Promise<void> {
    if (options?.signal?.aborted) {
        return Promise.reject(createAbortError(options.signal));
    }
    if (options?.deadlineAt !== undefined && options.deadlineAt <= Date.now()) {
        return Promise.reject(new Error('AI_TIMEOUT_ERROR'));
    }

    let queue = queues.get(key);
    if (!queue) {
        queue = { active: 0, interactive: createLane(), background: createLane() };
        queues.set(key, queue);
    }
    if (queue.active < getLimit() && totalWaiting(queue) === 0) {
        queue.active += 1;
        return Promise.resolve();
    }

    const maxQueueSize = options?.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE;
    if (maxQueueSize >= 0 && totalWaiting(queue) >= maxQueueSize) {
        cleanupIfIdle(key, queue);
        logger.warn({ model: key, active: queue.active, waiting: totalWaiting(queue), maxQueueSize }, 'AI concurrency queue is full');
        return Promise.reject(new Error('AI_SERVICE_UNAVAILABLE: AI concurrency queue is full'));
    }

    const priority: ConcurrencyPriority = options?.priority === 'background' ? 'background' : 'interactive';
    const userKey = options?.userId?.trim() || DEFAULT_USER_KEY;
    const lane = priority === 'background' ? queue.background : queue.interactive;

    logger.info(
        { model: key, active: queue.active, waiting: totalWaiting(queue) + 1, priority, userId: userKey },
        'AI call queued by concurrency limit',
    );

    return new Promise<void>((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const cleanupListeners = () => {
            if (timer !== undefined) {
                clearTimeout(timer);
                timer = undefined;
            }
            if (options?.signal) {
                options.signal.removeEventListener('abort', onAbort);
            }
        };

        const waiter: Waiter = {
            userKey,
            grant: () => {
                if (settled) return;
                settled = true;
                cleanupListeners();
                resolve();
            },
        };

        const cancelWaiter = (error: Error) => {
            if (settled) return;
            settled = true;
            cleanupListeners();
            removeFromLane(lane, waiter);
            cleanupIfIdle(key, queue);
            reject(error);
        };

        const onAbort = () => {
            cancelWaiter(createAbortError(options?.signal));
        };

        enqueueInLane(lane, waiter);

        if (options?.signal) {
            options.signal.addEventListener('abort', onAbort, { once: true });
        }
        if (options?.deadlineAt !== undefined) {
            const remainingMs = Math.max(0, options.deadlineAt - Date.now());
            timer = setTimeout(() => {
                cancelWaiter(new Error('AI_TIMEOUT_ERROR'));
            }, remainingMs);
        }
    });
}

function release(key: string): void {
    const queue = queues.get(key);
    if (!queue) return;
    queue.active = Math.max(0, queue.active - 1);
    dispatch(key, queue);
}

/** 在模型的并发上限内执行一次 AI 调用 */
export async function runWithModelConcurrency<T>(
    key: string,
    task: () => Promise<T>,
    options?: ConcurrencyScheduleOptions,
): Promise<T> {
    await acquire(key, options);
    try {
        return await task();
    } finally {
        release(key);
    }
}

/** 当前各模型的进行中和排队数量（用于日志与测试） */
export function getModelConcurrencyState(key: string): { active: number; waiting: number } {
    const queue = queues.get(key);
    return { active: queue?.active ?? 0, waiting: queue ? totalWaiting(queue) : 0 };
}

/**
 * 包装 AI 服务：每个方法调用都受同一模型的并发上限约束。
 * 方法内部通过 this 调用的其他方法不再重复排队，避免互相等待。
 */
export function limitModelConcurrency<T extends object>(
    service: T,
    key: string,
    options?: ConcurrencyScheduleOptions,
): T {
    return new Proxy(service, {
        get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== 'function' || prop === 'constructor') return value;
            return (...args: unknown[]) => runWithModelConcurrency(key, () => Promise.resolve(value.apply(target, args)), options);
        },
    });
}
