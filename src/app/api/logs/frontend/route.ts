import { NextResponse } from 'next/server';
import { createLogger } from '@/lib/logger';
import { withUser } from '@/lib/api-handler';
import type { AuthenticatedContext } from '@/lib/api-handler';
import { badRequest, createErrorResponse, tooManyRequests } from '@/lib/api-errors';
import { frontendLogUserLimiter } from '@/lib/rate-limit';
import { frontendLogsSchema, parseFrontendLogEntry } from '@/lib/schemas/logs';

const logger = createLogger('frontend-logs');

// 单次最多接收的日志条数与单条消息长度，防止刷爆日志
const MAX_LOGS_PER_REQUEST = 50;
const MAX_MESSAGE_LENGTH = 2000;
/** 单次请求体上限，避免一次上传大量日志撑爆内存与磁盘 */
const MAX_BODY_BYTES = 512 * 1024;
/** 单条日志 context 序列化上限，超出时只保留截断标记 */
const MAX_CONTEXT_LENGTH = 8 * 1024;

export const runtime = 'nodejs';

/**
 * POST /api/logs/frontend
 *
 * Receives frontend logs and writes them to backend logger
 * Supports both single log and batch log formats.
 */
export const POST = withUser(async (request: Request, { user }: AuthenticatedContext) => {
  try {
    // 按用户限流，避免已登录账号无限制地上报日志
    const retryAfter = frontendLogUserLimiter.retryAfter(user.id);
    if (retryAfter > 0) return tooManyRequests(retryAfter);
    frontendLogUserLimiter.hit(user.id);

    const rawText = await request.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
      return createErrorResponse('Payload too large', 413);
    }
    let rawBody: unknown;
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return badRequest('Invalid log payload');
    }
    const parsed = frontendLogsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return badRequest('Invalid log payload');
    }

    // 支持批量日志格式 { logs: [...] } 和单条日志格式
    const rawLogs: unknown[] = Array.isArray(parsed.data.logs)
      ? parsed.data.logs
      : [parsed.data];
    const logs = rawLogs.slice(0, MAX_LOGS_PER_REQUEST);

    for (const raw of logs) {
      const entry = parseFrontendLogEntry(raw);
      if (!entry) continue;

      const { level, prefix, context = {}, timestamp, url, userAgent } = entry;
      const message = entry.message.slice(0, MAX_MESSAGE_LENGTH);

      // Build log context
      const serializedContext = JSON.stringify(context);
      const boundedContext = serializedContext.length > MAX_CONTEXT_LENGTH
        ? { truncated: true, size: serializedContext.length }
        : context;
      const logContext = {
        source: 'frontend',
        prefix,
        url: url || request.headers.get('referer'),
        userAgent: userAgent || request.headers.get('user-agent'),
        clientTime: timestamp,
        ...boundedContext,
        userId: user.id, // 放在最后，避免被前端传入的 context 覆盖
      };

      // Log to backend using appropriate level
      switch (level) {
        case 'error':
          logger.error(logContext, message);
          break;
        case 'warn':
          logger.warn(logContext, message);
          break;
        case 'info':
        default:
          logger.info(logContext, message);
          break;
      }
    }

    return NextResponse.json({ success: true, count: logs.length });
  } catch (error) {
    logger.error({ error }, 'Failed to process frontend log');
    return NextResponse.json({ success: false }, { status: 500 });
  }
});
