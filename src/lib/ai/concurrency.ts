/**
 * AI 模型调用并发限制：同一模型（同一渠道、地址和模型名）同时进行的调用不超过上限，
 * 超出的调用按「交互优先 + 同优先级内按用户公平轮询」调度，避免单用户批量导入饿死其他用户的单题请求。
 * 上限每次取号时从配置读取，管理员修改后对之后的排队立即生效。
 */

import { parseConcurrencyLimit } from '../ai-concurrency-limit';
import { getAppConfig } from '../config';
import { createLogger } from '../logger';

const logger = createLogger('ai:concurrency');

export type ConcurrencyPriority = 'interactive' | 'background';

export interface ConcurrencyScheduleOptions {
    /** 交互式单题请求优先于后台/批量任务，默认 interactive */
    priority?: ConcurrencyPriority;
    /** 归属用户 ID；同优先级内按用户轮询，防止单个用户批量任务占满队列 */
    userId?: string;
}

interface PriorityLane {
    userOrder: string[];
    byUser: Map<string, Array<() => void>>;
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

function enqueueInLane(lane: PriorityLane, userKey: string, resolve: () => void): void {
    let list = lane.byUser.get(userKey);
    if (!list) {
        list = [];
        lane.byUser.set(userKey, list);
        lane.userOrder.push(userKey);
    }
    list.push(resolve);
    lane.count += 1;
}

function dequeueFromLane(lane: PriorityLane): (() => void) | undefined {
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

function dequeueNext(queue: ModelQueue): (() => void) | undefined {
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

/** 在空位允许时依次放行排队的调用（交互优先，同优先级按用户轮询） */
function dispatch(key: string, queue: ModelQueue): void {
    const limit = getLimit();
    while (queue.active < limit && totalWaiting(queue) > 0) {
        const next = dequeueNext(queue);
        if (!next) break;
        queue.active += 1;
        next();
    }
    if (queue.active === 0 && totalWaiting(queue) === 0) queues.delete(key);
}

/** 取得一个调用名额，超出上限时排队等待 */
function acquire(key: string, options?: ConcurrencyScheduleOptions): Promise<void> {
    let queue = queues.get(key);
    if (!queue) {
        queue = { active: 0, interactive: createLane(), background: createLane() };
        queues.set(key, queue);
    }
    if (queue.active < getLimit() && totalWaiting(queue) === 0) {
        queue.active += 1;
        return Promise.resolve();
    }
    const priority: ConcurrencyPriority = options?.priority === 'background' ? 'background' : 'interactive';
    const userKey = options?.userId?.trim() || DEFAULT_USER_KEY;
    const lane = priority === 'background' ? queue.background : queue.interactive;
    logger.info(
        { model: key, active: queue.active, waiting: totalWaiting(queue) + 1, priority, userId: userKey },
        'AI call queued by concurrency limit',
    );
    return new Promise<void>((resolve) => enqueueInLane(lane, userKey, resolve));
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
