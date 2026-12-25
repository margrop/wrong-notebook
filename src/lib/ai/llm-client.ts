import "server-only";

import type { CompletionObserver } from './completion';
import type { ConcurrencyScheduleOptions } from './concurrency';

/**
 * 单次 AI 调用（含 SDK 内部重试）的总时限，与 SDK 单次请求的默认超时相同。
 * SDK 超时后还会再重试 2 次，推理模型看大图时最坏要等 30 分钟以上才失败，后台分题与识别任务会一直停在「识别中」；
 * 加上总时限后，超时即按 AI_TIMEOUT_ERROR 失败，可重试。
 */
export const AI_CALL_DEADLINE_MS = 10 * 60 * 1000;

/** Vercel 上的总时限：函数最长运行 300 秒（vercel.json 的 maxDuration），须在函数被强制结束前超时，才能返回明确的超时错误 */
export const VERCEL_AI_CALL_DEADLINE_MS = 280 * 1000;

/** 当前部署环境下单次 AI 调用的总时限 */
export function aiCallDeadlineMs(): number {
    return process.env.VERCEL ? VERCEL_AI_CALL_DEADLINE_MS : AI_CALL_DEADLINE_MS;
}

/** Vercel 上多次 AI 调用共用一次函数时长，返回流程的截止时刻；其他部署环境每次调用各自计时，返回 undefined */
export function flowDeadline(startedAt: number): number | undefined {
    return process.env.VERCEL ? startedAt + VERCEL_AI_CALL_DEADLINE_MS : undefined;
}

/** 一次补全请求：system 为系统提示词，user 为用户提示词，image 为可选图片 */
export interface CompletionImage {
    base64: string;
    mimeType?: string;
}

export type CompletionTask =
    | 'analyze'
    | 'similar'
    | 'reanswer'
    | 'geogebra'
    | 'mastery'
    | 'recognize-grade'
    | 'grading'
    | 'tag-suggest'
    | 'figure'
    | 'latex-fix'
    | 'svg-animation'
    | 'svg-narration'
    | 'question-split'
    | 'text-fix';

export interface CompletionRequest {
    task: CompletionTask;
    system: string;
    user: string;
    image?: CompletionImage;
    /** 多张图片（多页 PDF 分题），按页码顺序发送；与 image 互斥 */
    images?: CompletionImage[];
    /** 附加在图片后的额外文字（如配图重绘时的提示） */
    extraUserText?: string;
    /** 总时限到期时中止请求；由传输层设置，各提供商透传给 SDK */
    signal?: AbortSignal;
    /** 同一业务流程的截止时刻（毫秒时间戳）；多次调用共用 Vercel 函数时长时，本次调用不得超过它 */
    deadlineAt?: number;
    /** 可选流式增量回调：提供且底层渠道支持流式时实时推送文本片段 */
    onDelta?: (chunk: string) => void;
}

/**
 * 纯粹的 LLM 传输层接口：领域 Service 通过组合调用本接口发起补全，不耦合具体 SDK 与继承树。
 * 并发限流、超时中止与补全用量观察均下沉在传输层的 run() 内执行，非 AI 处理阶段不占用模型并发槽位。
 */
export interface LLMClient {
    /** 渠道名称（日志用） */
    getProviderName(): string;
    /** 发送一次补全并返回正文，内部负责并发槽位获取/释放、超时中止与用量上报 */
    run(request: CompletionRequest): Promise<string>;
    /** 将底层异常归类为标准 AI 错误码并抛出 */
    normalizeError(error: unknown): never;
    /** 设置补全观察者 */
    observeCompletions(observer: CompletionObserver | undefined): void;
    /** 为传输层调用配置模型并发限流（仅包裹底层 complete 请求） */
    setConcurrencyLimit(key: string, options?: ConcurrencyScheduleOptions): void;
}
