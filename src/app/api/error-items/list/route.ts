import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { internalError, validationError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { ERROR_ITEM_LIST_SELECT, ERROR_ITEM_PRINT_SELECT, printImageUrl } from "@/lib/error-list/error-list-select";
import { parseErrorListQueryParams, buildErrorListWhere } from "@/lib/error-list/error-list-query";
import { masteryStatusOf } from "@/lib/mastery-status";
import { getNotebookAccessSets } from "@/lib/notebook-access";
import { toClientMediaUrl } from "@/lib/media/persist";

const logger = createLogger('api:error-items:list');

const printByIdsSchema = z.object({
    ids: z.array(z.string().trim().min(1)).min(1).max(2000),
});

export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    const { searchParams } = new URL(req.url);
    const params = parseErrorListQueryParams(searchParams);

    try {
        const access = await getNotebookAccessSets(user.id);
        const whereClause = await buildErrorListWhere(params, user.id, user.masteryThreshold, prisma, access.readIds);

        // 获取总数
        const total = await prisma.errorItem.count({
            where: whereClause,
        });

        // 批量操作先取筛选结果的全部 id：只读 id，不加载题干、图片等字段
        if (searchParams.get("idsOnly") === "true") {
            const ids = await findAllIds(whereClause, MAX_SELECTABLE_IDS);
            return NextResponse.json({ ids, total, truncated: total > ids.length });
        }

        // 分页查询
        const pageArgs = { where: whereClause, orderBy: { createdAt: "desc" as const }, skip: (params.page - 1) * params.pageSize, take: params.pageSize };
        const items = params.view === "print"
            ? await findPrintItems(pageArgs)
            : await prisma.errorItem.findMany({ ...pageArgs, select: ERROR_ITEM_LIST_SELECT });

        const totalPages = Math.ceil(total / params.pageSize);

        return NextResponse.json({
            items: items.map(({ _count, ...item }) => ({
                ...item,
                masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, user.masteryThreshold, item.masterySource, item.masteryLevel),
            })),
            total,
            page: params.page,
            pageSize: params.pageSize,
            totalPages,
        });
    } catch (error) {
        logger.error({ error }, 'Error fetching items');
        return internalError("Failed to fetch error items");
    }
});

/**
 * POST /api/error-items/list
 * 按指定错题 ID 列表读取打印视图（多选后「打印已选题目」使用，避免 URL 参数过长），
 * 仅返回当前用户有读取权限的题目，并尽量保持传入顺序。
 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = printByIdsSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid item ids", parsed.error.issues);
        }
        const uniqueIds = Array.from(new Set(parsed.data.ids));
        const access = await getNotebookAccessSets(user.id);
        const accessWhere: Prisma.ErrorItemWhereInput = access.readIds.length === 0
            ? { userId: user.id, subjectId: null }
            : { OR: [{ userId: user.id, subjectId: null }, { subjectId: { in: access.readIds } }] };

        const byId = new Map<string, Awaited<ReturnType<typeof findPrintItems>>[number]>();
        for (let start = 0; start < uniqueIds.length; start += PRINT_IMAGE_BATCH_SIZE) {
            const batchIds = uniqueIds.slice(start, start + PRINT_IMAGE_BATCH_SIZE);
            const batchRows = await findPrintItems({
                where: { AND: [accessWhere, { id: { in: batchIds } }] },
            });
            for (const row of batchRows) byId.set(row.id, row);
        }

        const ordered = uniqueIds
            .map((id) => byId.get(id))
            .filter((row): row is NonNullable<typeof row> => Boolean(row));

        return NextResponse.json({
            items: ordered.map(({ _count, ...item }) => ({
                ...item,
                masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, user.masteryThreshold, item.masterySource, item.masteryLevel),
            })),
            total: ordered.length,
            page: 1,
            pageSize: ordered.length,
            totalPages: 1,
        });
    } catch (error) {
        logger.error({ error }, 'Error fetching print items by ids');
        return internalError("Failed to fetch error items");
    }
});

/**
 * 打印视图：读取解答与配图；base64 原图换成懒加载的图片接口链接，外部链接原样返回。
 * 原图类型只在 SQLite 中按前缀判断，不把 base64 读入服务端内存，也不随列表返回。
 */
async function findPrintItems(args: Pick<Prisma.ErrorItemFindManyArgs, "where" | "orderBy" | "skip" | "take">) {
    const rows = await prisma.errorItem.findMany({ ...args, select: ERROR_ITEM_PRINT_SELECT });
    const inlineIds = new Set<string>();
    const externalUrls = new Map<string, string>();
    // 原图分两类：内嵌 base64 换成本地图片接口，外部链接原样返回。
    // 按批查询：单个查询绑定过多 id 时 Prisma 需要拆分，而拆分会因「非内嵌」这类否定条件失败并触发
    // SQLite 参数上限；每批 500 条远低于该上限，既保留在 SQL 里按前缀判断、不把 base64 读进内存。
    for (let start = 0; start < rows.length; start += PRINT_IMAGE_BATCH_SIZE) {
        const ids = rows.slice(start, start + PRINT_IMAGE_BATCH_SIZE).map((row) => row.id);
        const isStoredImage = {
            OR: [
                { originalImageUrl: { startsWith: "data:" } },
                { originalImageUrl: { startsWith: "media:" } },
            ],
        };
        const [inline, external] = await Promise.all([
            prisma.errorItem.findMany({ where: { id: { in: ids }, ...isStoredImage }, select: { id: true } }),
            prisma.errorItem.findMany({
                where: { id: { in: ids }, originalImageUrl: { not: "" }, NOT: isStoredImage },
                select: { id: true, originalImageUrl: true },
            }),
        ]);
        for (const row of inline) inlineIds.add(row.id);
        for (const row of external) externalUrls.set(row.id, row.originalImageUrl);
    }
    return rows.map(({ updatedAt, ...row }) => ({
        ...row,
        originalImageUrl: inlineIds.has(row.id) ? printImageUrl(row.id, updatedAt) : externalUrls.get(row.id) ?? "",
        figureImage: toClientMediaUrl(row.figureImage),
        figureUploadImage: toClientMediaUrl(row.figureUploadImage),
    }));
}

/** 每批 id 数：低于 SQLite 单条查询的参数上限，避免 Prisma 拆分带否定条件的查询 */
const PRINT_IMAGE_BATCH_SIZE = 500;

/** 全选筛选结果时最多返回的 id 数，与题目导出接口的单次上限一致；超出时由 truncated 标记 */
const MAX_SELECTABLE_IDS = 2000;
/** 全选 id 的分页读取大小，只读 id 字段 */
const BULK_ID_BATCH_SIZE = 1000;

/** 按 id 游标分批读取筛选结果的 id，不一次性查询全部行 */
async function findAllIds(where: Prisma.ErrorItemWhereInput, limit: number): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | undefined;
    while (ids.length < limit) {
        const take = Math.min(BULK_ID_BATCH_SIZE, limit - ids.length);
        const rows = await prisma.errorItem.findMany({
            where,
            orderBy: { id: "asc" },
            take,
            select: { id: true },
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        ids.push(...rows.map((row) => row.id));
        if (rows.length < take) break;
        cursor = rows[rows.length - 1].id;
    }
    return ids;
}
