import "server-only";

/**
 * 进程内数据库写入队列（SQLite）。
 *
 * SQLite 同一时刻只有一个写事务。Prisma 查询引擎在少量工作线程（约等于 CPU 核数）上同步执行 SQLite 语句，
 * 等待写锁的语句会在 busy_timeout 内占住线程：若多个后台任务同时做单条写入，而另一个交互事务正持有写锁，
 * 等锁的语句可能占满全部工作线程，持锁事务拿不到线程执行下一条语句或提交，互相等待直到超时（P1008），
 * 核数少的机器（CI、NAS、低配服务器）上尤其明显。
 *
 * 所有数据库写事务与高并发单条写入均经由本队列串行提交：同一时刻只有一个写操作在等锁或持锁，读操作和 AI 调用不受影响。
 * 通过 AsyncLocalStorage 支持同调用链重入（例如外层已进入 serializeWrite 时，内层调用直接执行，避免自死锁）。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const inWriteQueue = new AsyncLocalStorage<boolean>();
let queue: Promise<unknown> = Promise.resolve();

export interface SerializedTransactionOptions {
    maxWait?: number;
    timeout?: number;
}

/** 按顺序执行一个数据库写操作（单条语句或一组不含交互事务的写入）；同一调用链重入时直接执行 */
export function serializeWrite<T>(operation: () => Promise<T>): Promise<T> {
    if (inWriteQueue.getStore()) {
        return operation();
    }
    const run = queue.then(() => inWriteQueue.run(true, operation));
    queue = run.catch(() => undefined);
    return run;
}

function isRetryableWriteConflict(error: unknown): boolean {
    const code = (error as { code?: string })?.code;
    const message = error instanceof Error ? error.message : String(error);
    return code === 'P2034' || code === 'P1008' || /database is locked|SQLITE_BUSY/i.test(message);
}

/**
 * 在写入队列中执行交互事务；遇到写锁冲突时整体回滚后重试（最多 3 次）。
 * 事务内只能使用传入的 tx，不能调用全局 prisma 写入。
 */
export function runSerializedTransaction<T>(
    operation: (client: Prisma.TransactionClient) => Promise<T>,
    options?: SerializedTransactionOptions,
): Promise<T> {
    return serializeWrite(async () => {
        for (let attempt = 0; ; attempt++) {
            try {
                return await prisma.$transaction(operation, {
                    maxWait: options?.maxWait ?? 10000,
                    timeout: options?.timeout ?? 30000,
                });
            } catch (error) {
                if (attempt >= 2 || !isRetryableWriteConflict(error)) throw error;
            }
        }
    });
}

/**
 * 在写入队列中执行批量数组事务；遇到写锁冲突时重试（最多 3 次）。
 * 通过工厂函数在每次尝试时构建 PrismaPromise 数组，保证重试安全。
 */
export function runSerializedBatchTransaction<P extends Prisma.PrismaPromise<unknown>[]>(
    createQueries: () => [...P],
): Promise<{ [K in keyof P]: Awaited<P[K]> }> {
    return serializeWrite(async () => {
        for (let attempt = 0; ; attempt++) {
            try {
                return (await prisma.$transaction(createQueries())) as { [K in keyof P]: Awaited<P[K]> };
            } catch (error) {
                if (attempt >= 2 || !isRetryableWriteConflict(error)) throw error;
            }
        }
    });
}
