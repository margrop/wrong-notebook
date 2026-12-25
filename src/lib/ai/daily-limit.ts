import "server-only";

import { getAppConfig, getAppTimeZone } from "@/lib/config";
import { getDayRange } from "@/lib/date-time";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { runSerializedTransaction, serializeWrite } from "@/lib/db-write-queue";
import type { AiAccessDenial, AiAuthorizeScope } from "./account";
import type { AiUsageKind } from "@/lib/ai-quota";
import { parseErrorCode } from "./error-classification";

const logger = createLogger('ai:daily-limit');
const METERED_USAGE_KIND_MAP: Record<AiUsageKind, true> = {
    analyze: true,
    split: true,
    reanswer: true,
    practice: true,
    grade: true,
    figure: true,
    latex: true,
    geogebra: true,
    animation: true,
    exam: true,
    retag: true,
};

export function isMeteredAiUsageKind(kind: string): kind is AiUsageKind {
    return Object.prototype.hasOwnProperty.call(METERED_USAGE_KIND_MAP, kind);
}


/** 用户在应用时区的今天已发起的 AI 调用次数 */
export async function countTodayAiUsage(userId: string, now = new Date()): Promise<number> {
    const { start, end } = getDayRange(now, getAppTimeZone());
    return prisma.aiUsage.count({ where: { userId, createdAt: { gte: start, lt: end } } });
}

/**
 * 原子预占一次 AI 用量：先把旧 AiUsage 明细迁入当天计数，再在同一事务内递增计数并写入明细。
 * 事务失败时沿用旧行为放行，避免额度统计故障阻断正常 AI 功能。
 */
export async function reserveDailyAiUsage(
    user: { id: string; role?: string | null },
    kind: AiUsageKind,
): Promise<AiAccessDenial | null> {
    const limit = getAppConfig().aiDailyLimit ?? 0;
    if (limit <= 0 || user.role === 'admin') {
        try {
            await serializeWrite(() => prisma.aiUsage.create({ data: { userId: user.id, kind } }));
        } catch (error) {
            logger.error({ error, userId: user.id, kind }, 'Failed to record AI usage');
        }
        return null;
    }

    const { start, end } = getDayRange(new Date(), getAppTimeZone());
    const day = start.toISOString();
    try {
        const reserved = await runSerializedTransaction(async (tx) => {
            const current = await tx.aiDailyUsage.findUnique({
                where: { userId_day: { userId: user.id, day } },
                select: { count: true },
            });
            let count = current?.count ?? 0;
            if (!current) {
                // 首次启用新计数表时继承当天已有的明细，避免升级瞬间重置额度。
                count = await tx.aiUsage.count({ where: { userId: user.id, createdAt: { gte: start, lt: end } } });
            }
            if (count >= limit) return false;

            if (current) {
                await tx.aiDailyUsage.update({
                    where: { userId_day: { userId: user.id, day } },
                    data: { count: { increment: 1 } },
                });
            } else {
                await tx.aiDailyUsage.create({ data: { userId: user.id, day, count: count + 1 } });
            }
            await tx.aiUsage.create({ data: { userId: user.id, kind } });
            return true;
        });
        if (reserved) return null;
        logger.info({ userId: user.id, kind, limit }, 'AI daily limit reached');
        return { code: 'AI_DAILY_LIMIT_EXCEEDED', details: { limit } };
    } catch (error) {
        logger.error({ error, userId: user.id, kind }, 'Failed to reserve AI daily usage');
        return null;
    }
}

/**
 * 每日次数上限：普通用户超出管理员设置的每日次数时拒绝，管理员和未设上限时不限制。
 * 读取配置或统计失败时放行，避免统计问题影响正常使用。
 */
export async function checkDailyLimit(scope: AiAuthorizeScope): Promise<AiAccessDenial | null> {
    try {
        const limit = getAppConfig().aiDailyLimit ?? 0;
        if (limit > 0 && scope.role !== 'admin' && await countTodayAiUsage(scope.userId) >= limit) {
            logger.info({ userId: scope.userId, kind: scope.kind, limit }, 'AI daily limit reached');
            return { code: 'AI_DAILY_LIMIT_EXCEEDED', details: { limit } };
        }
    } catch (error) {
        logger.error({ error, userId: scope.userId, kind: scope.kind }, 'Failed to check AI daily limit');
    }
    return null;
}

const REFUNDABLE_UPSTREAM_ERROR_CODES = new Set([
    'AI_SERVICE_UNAVAILABLE',
    'AI_TIMEOUT_ERROR',
    'AI_CONNECTION_FAILED',
]);

/** 判断失败是否明确属于上游服务不可用/超时/断连（此类故障应退还本次预占额度） */
export function isRefundableUpstreamError(error: unknown): boolean {
    return REFUNDABLE_UPSTREAM_ERROR_CODES.has(parseErrorCode(error));
}

/**
 * 上游 5xx / 超时故障时退还一次当天预占额度：
 * 原子将 AiDailyUsage 当天计数减 1（不低于 0），并删除最近一条匹配的当天 AiUsage 明细保持统计一致。
 */
export async function refundDailyAiUsage(
    userId: string,
    kind: AiUsageKind,
    now = new Date(),
): Promise<boolean> {
    try {
        const limit = getAppConfig().aiDailyLimit ?? 0;
        if (limit <= 0) return false;
        const { start, end } = getDayRange(now, getAppTimeZone());
        const day = start.toISOString();
        return await runSerializedTransaction(async (tx) => {
            const current = await tx.aiDailyUsage.findUnique({
                where: { userId_day: { userId, day } },
                select: { count: true },
            });
            if (!current || current.count <= 0) return false;
            await tx.aiDailyUsage.update({
                where: { userId_day: { userId, day } },
                data: { count: { decrement: 1 } },
            });
            const latestUsage = await tx.aiUsage.findFirst({
                where: { userId, kind, createdAt: { gte: start, lt: end } },
                orderBy: { createdAt: 'desc' },
                select: { id: true },
            });
            if (latestUsage) {
                await tx.aiUsage.delete({ where: { id: latestUsage.id } });
            }
            logger.info({ userId, kind, day }, 'Refunded AI daily usage after upstream failure');
            return true;
        });
    } catch (error) {
        logger.error({ error, userId, kind }, 'Failed to refund AI daily usage');
        return false;
    }
}
