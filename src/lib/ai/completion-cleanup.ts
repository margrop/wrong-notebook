/**
 * AI 用量明细（AiCompletion）的保留期清理。
 *
 * AiCompletion 每次 AI 调用写入一条 token 用量记录，长期运行的 NAS/桌面实例会持续增长。
 * 默认保留 180 天，只删除过期明细，不影响 AiUsage / AiDailyUsage 的额度与汇总统计。
 * 清理不依赖用户打开任何页面：服务启动后先清理一次，之后每 6 小时一次。
 */

import "server-only";

import { serializeWrite } from "@/lib/db-write-queue";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const logger = createLogger('ai:completion-cleanup');

const DAY_MS = 24 * 60 * 60 * 1000;
/** 默认保留天数：覆盖年度统计所需的历史明细 */
export const DEFAULT_AI_COMPLETION_RETENTION_DAYS = 180;
/** 环境变量允许的最大保留天数，避免误填极端值导致永不清理 */
const MAX_RETENTION_DAYS = 3650;
/** 定时清理间隔：6 小时，与导入任务、遥测清理一致 */
const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** 启动后先等一分钟，避开启动时的迁移与初始化 */
const FIRST_PURGE_DELAY_MS = 60 * 1000;

const scheduler = globalThis as typeof globalThis & { __aiCompletionCleanupStarted?: boolean };

/** 读取 AI_COMPLETION_RETENTION_DAYS；未设置或非法时用默认值，超出范围时收敛到边界 */
export function aiCompletionRetentionDays(): number {
  const raw = process.env.AI_COMPLETION_RETENTION_DAYS?.trim();
  if (!raw) return DEFAULT_AI_COMPLETION_RETENTION_DAYS;
  const days = Number(raw);
  if (!Number.isFinite(days) || days <= 0) return DEFAULT_AI_COMPLETION_RETENTION_DAYS;
  return Math.min(Math.floor(days), MAX_RETENTION_DAYS);
}

/**
 * 删除超过保留期的 AiCompletion 明细。
 * userId 为空时清理所有用户（定时任务）；给出时只清理该用户。
 * 经写入队列串行执行，避免与业务写入争用 SQLite 写锁。
 */
export async function purgeAiCompletions(now = new Date(), userId?: string): Promise<number> {
  const cutoff = new Date(now.getTime() - aiCompletionRetentionDays() * DAY_MS);
  const scope = userId ? { userId } : {};
  try {
    const result = await serializeWrite(() => prisma.aiCompletion.deleteMany({
      where: { ...scope, createdAt: { lt: cutoff } },
    }));
    return result.count;
  } catch (error) {
    logger.warn({ error, userId }, 'Failed to purge expired AI completions');
    return 0;
  }
}

/** 常驻进程中启动 AiCompletion 的定期清理：启动一分钟后清理一次，之后每 6 小时一次 */
export function startAiCompletionCleanupScheduler(): void {
  if (scheduler.__aiCompletionCleanupStarted) return;
  scheduler.__aiCompletionCleanupStarted = true;
  const purge = () => {
    void purgeAiCompletions().then((count) => {
      if (count > 0) logger.info({ count }, 'Purged expired AI completions');
    }).catch(() => undefined);
  };
  setTimeout(() => {
    purge();
    setInterval(purge, PURGE_INTERVAL_MS).unref();
  }, FIRST_PURGE_DELAY_MS).unref();
}
