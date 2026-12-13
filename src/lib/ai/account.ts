/**
 * AI 账户扩展接口：决定能否调用 AI、用哪套 AI 配置、用量记到哪里，以及用户删除后的清理。
 *
 * 默认实现（account-default.ts）即本项目自带的行为：全站共用一套 AI 配置、按每日次数限额、用量写入本地数据库。
 * 部署方可在构建时用环境变量 AI_ACCOUNT_EXTENSION 换成自己的实现，详见 doc/FORK_EXTENSION_POINTS.md。
 */

import type { AiLimitCode } from "@/lib/ai-limit-message";
import type { CompletionEvent } from "./completion";
import type { AiCallScope } from "./usage";

/** 调用前检查所需的信息：用户、操作和角色 */
export interface AiAuthorizeScope extends AiCallScope {
    role?: string | null;
}

/**
 * 拒绝调用的原因，接口返回 429，前端统一提示额度用完：
 * AI_DAILY_LIMIT_EXCEEDED 为每日次数上限，AI_QUOTA_INSUFFICIENT 为额度不足（如按量计费的余额用完）。
 * details 随错误响应返回。
 */
export interface AiAccessDenial {
    code: AiLimitCode;
    details?: Record<string, unknown>;
}

/** 账号扩展覆盖支持的接口协议：默认 OpenAI Chat Completions，可选 Anthropic Messages 或 OpenAI Responses API */
export type AiProviderOverrideProtocol = "openai" | "anthropic" | "openai-responses";

/** 为某个用户单独指定的 AI 配置 */
export interface AiProviderOverride {
    /** 记入用量的渠道名 */
    provider: string;
    /** 接口协议，缺省为 openai（Chat Completions） */
    protocol?: AiProviderOverrideProtocol;
    /** 可选的服务端请求实现，供扩展限制出站网络访问。 */
    fetch?: typeof fetch;
    baseUrl: string;
    apiKey: string;
    model: string;
}

/** 账号扩展能力：供下游托管版本动态控制前端入口可见性与透传只读元数据 */
export interface UserAccountCapabilities {
    /** 非管理员复用账号菜单和查看提示条，授权由服务端单独校验。 */
    viewAs?: {
        endpoint: string;
        accountsUrl: string;
        ownerLabel: string;
        returnLabel: string;
        target: { id: string; name: string | null; email: string } | null;
    };
    /** 是否在前端隐藏系统/个人 AI 配置入口 */
    hideAiSettings?: boolean;
    /** 是否隐藏账号注销入口（例如受控子账号由主账号管理） */
    hideSelfDelete?: boolean;
    /** 是否关闭本人错题录入与管理（例如家长账号仅保留首页与真题库，切换查看子女时仍显示完整导航） */
    hideOwnNotebook?: boolean;
    /** 透传给扩展前端组件的只读元数据（如套餐名、角色标识） */
    meta?: Record<string, unknown>;
}

export interface AiAccountProvider {
    /**
     * 调用前判断能否调用：返回 null 放行，否则返回拒绝原因。
     * AI 数据授权在此之前已检查，扩展不能跳过；抛错时按放行处理并记日志。
     */
    authorize(scope: AiAuthorizeScope): Promise<AiAccessDenial | null>;
    /** 返回该用户使用的 AI 配置；返回 null 时使用全站配置 */
    resolveConfig(scope: AiCallScope): Promise<AiProviderOverride | null>;
    /** 每次补全结束（成功或失败）后调用；出错只记日志，不影响业务 */
    record(scope: AiCallScope, provider: string, event: CompletionEvent): Promise<void>;
    /** 用户被删除后调用（自助注销、管理员删除、系统初始化）；出错只记日志 */
    onUserDeleted(userId: string): Promise<void>;
    /** 可选：返回当前用户的账号扩展能力与只读元数据；未实现时前端按默认能力展示 */
    getCapabilities?(userId: string, request?: Request): Promise<UserAccountCapabilities>;
    /** 校验当前请求的代理身份。无选择时返回 null，失效时返回 false，禁止回退到本人写入。 */
    resolveActingUserId?(principalId: string, request: Request): Promise<string | null | false>;
}
