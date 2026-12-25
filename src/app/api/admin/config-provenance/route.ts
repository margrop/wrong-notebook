import { NextResponse } from "next/server";
import { withAdmin } from "@/lib/api-handler";
import { getEffectiveConfigProvenance } from "@/lib/config/provenance";

export const dynamic = "force-dynamic";

/** GET /api/admin/config-provenance — 返回脱敏后的生效配置及来源 */
export const GET = withAdmin(async () => {
    return NextResponse.json({ entries: getEffectiveConfigProvenance() });
});
