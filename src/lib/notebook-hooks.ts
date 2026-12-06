import "server-only";

import { createLogger } from "@/lib/logger";
import { getErrorMessage } from "@/lib/error-message";

const logger = createLogger("notebook:hooks");

/** 错题本创建的触发来源 */
export type NotebookCreateOrigin =
    /** 用户手动创建（POST /api/notebooks） */
    | "manual"
    /** 首次访问时系统自动初始化默认错题本（GET /api/notebooks） */
    | "auto-default";

/** 错题本创建后事件 */
export interface NotebookCreateEvent {
    userId: string;
    subjectId: string;
    name: string;
    stage: string;
    subjectKey: string | null;
    origin: NotebookCreateOrigin;
}

export type NotebookCreateHook = (event: NotebookCreateEvent) => Promise<void>;

/** 已注册的错题本创建钩子列表（按注册顺序执行） */
export const NOTEBOOK_CREATE_HOOKS: NotebookCreateHook[] = [];

/** 注册一个错题本创建后钩子；返回取消注册函数 */
export function registerNotebookCreateHook(hook: NotebookCreateHook): () => void {
    NOTEBOOK_CREATE_HOOKS.push(hook);
    return () => {
        const index = NOTEBOOK_CREATE_HOOKS.indexOf(hook);
        if (index >= 0) NOTEBOOK_CREATE_HOOKS.splice(index, 1);
    };
}

/**
 * 按注册顺序依次执行所有错题本创建后钩子。
 * 单个钩子抛出异常时仅记录 logger.error 并继续执行后续钩子，不影响错题本创建主流程。
 */
export async function runNotebookCreateHooks(event: NotebookCreateEvent): Promise<void> {
    for (const hook of [...NOTEBOOK_CREATE_HOOKS]) {
        try {
            await hook(event);
        } catch (error) {
            logger.error(
                {
                    err: getErrorMessage(error),
                    userId: event.userId,
                    subjectId: event.subjectId,
                    origin: event.origin,
                },
                "错题本创建钩子执行失败，已跳过并继续"
            );
        }
    }
}

/** 仅供测试：清空所有已注册的错题本创建钩子 */
export function clearNotebookCreateHooksForTest(): void {
    NOTEBOOK_CREATE_HOOKS.length = 0;
}
