import { NextResponse } from "next/server";
import { withAdmin } from "@/lib/api-handler";
import { checkForUpdates } from "@/lib/update-check";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/update-check：检查最新正式版本（仅管理员可访问）。
 * 传 ?force=1 可忽略 6 小时缓存手动刷新（受 60 秒冷却限制）。
 */
export const GET = withAdmin(async (req: Request) => {
    const force = new URL(req.url).searchParams.get("force") === "1";
    const result = await checkForUpdates({ force });
    return NextResponse.json(result, {
        headers: { "Cache-Control": "no-store" },
    });
});
