import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import { getAiAccountProvider } from "@/lib/ai/account-provider";
import type { UserAccountCapabilities } from "@/lib/ai/account";
import { createLogger } from "@/lib/logger";
import { getErrorMessage } from "@/lib/error-message";

const logger = createLogger("api:account:capabilities");

/**
 * GET /api/account/capabilities
 * 查询当前登录用户的账号扩展能力（如是否隐藏 AI 设置、是否隐藏自助注销、自定义只读元数据）。
 * 默认实现未提供 getCapabilities 时返回空对象 `{}`；扩展抛错时降级返回 `{}` 并记录警告日志。
 */
export const GET = withUser(async (_req, { user }) => {
    const provider = getAiAccountProvider();
    if (typeof provider.getCapabilities !== "function") {
        return NextResponse.json<UserAccountCapabilities>({});
    }

    try {
        const capabilities = await provider.getCapabilities(user.id, _req);
        return NextResponse.json<UserAccountCapabilities>(capabilities ?? {});
    } catch (error) {
        logger.warn(
            { userId: user.id, err: getErrorMessage(error) },
            "获取账号扩展能力失败，已降级返回默认空对象"
        );
        return NextResponse.json<UserAccountCapabilities>({});
    }
}, { principalOnly: true });
