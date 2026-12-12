import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, conflict, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { createNotebookSchema } from "@/lib/schemas/notebooks";
import { stageFromEducationStage, STAGE_SUBJECTS, type NotebookSubject } from "@/lib/notebook-scope";
import { accessibleSubjectWhere, isNotebookShareRole } from "@/lib/notebook-access";
import { runNotebookCreateHooks } from "@/lib/notebook-hooks";
import { getAppTimeZone } from "@/lib/config";
import { countDueReviewBySubject } from "@/lib/review-due";

const logger = createLogger('api:notebooks');

/** 列表返回的错题本：所有者信息、当前账号角色与（仅所有者可见）成员列表 */
interface NotebookListRow {
    id: string;
    name: string;
    stage: string;
    subjectKey: string | null;
    tagSet: string;
    userId: string;
    createdAt: Date;
    updatedAt: Date;
    ownerName: string | null;
    role: string;
    shares?: Array<{
        id: string;
        memberId: string;
        memberName: string | null;
        role: string;
        status: string;
        createdAt: Date;
    }>;
    dueReviewCount: number;
    _count: { errorItems: number };
}

/** 读取当前账号可访问的错题本（自有 + 已接受共享），带所有者与成员信息 */
async function fetchAccessibleNotebooks(userId: string): Promise<NotebookListRow[]> {
    const [rows, dueCounts] = await Promise.all([
        prisma.subject.findMany({
        where: accessibleSubjectWhere(userId),
        include: {
            _count: { select: { errorItems: true } },
            user: { select: { name: true, email: true } },
            shares: {
                include: { member: { select: { name: true, email: true } } },
                orderBy: { createdAt: 'asc' },
            },
        },
        orderBy: { createdAt: 'desc' },
    }),
        countDueReviewBySubject(userId, { timeZone: getAppTimeZone() }),
    ]);

    return rows.map(({ user: owner, shares, ...subject }) => {
        const isOwner = subject.userId === userId;
        const share = shares.find((entry) => entry.memberId === userId && entry.status === 'active');
        const role = isOwner ? 'owner' : isNotebookShareRole(share?.role) ? share.role : 'read';
        return {
            ...subject,
            ownerName: owner?.name || owner?.email || null,
            dueReviewCount: dueCounts.get(subject.id) ?? 0,
            role,
            // 成员名单只给所有者，避免把其他成员账号暴露给普通共享成员
            ...(isOwner ? {
                shares: shares.map(({ member, ...entry }) => ({
                    id: entry.id,
                    memberId: entry.memberId,
                    memberName: member?.name || member?.email || null,
                    role: entry.role,
                    status: entry.status,
                    createdAt: entry.createdAt,
                })),
            } : {}),
        };
    });
}

/**
 * GET /api/notebooks
 * 获取当前账号可访问的错题本：自有错题本与已接受共享的错题本，附当前角色
 */
async function handleGet(_req: Request, { user }: AuthenticatedContext) {
    let notebooks = await fetchAccessibleNotebooks(user.id);

    // 没有任何可访问错题本时创建默认错题本（学段取用户的教育阶段）
    if (notebooks.length === 0) {
        const stage = stageFromEducationStage(user.educationStage);
        const defaults: { name: string; subjectKey: NotebookSubject }[] = [
            { name: "数学", subjectKey: "math" },
            { name: "英语", subjectKey: "english" },
        ];
        const defaultSubjects = defaults.filter((subject) => STAGE_SUBJECTS[stage].includes(subject.subjectKey));

        const createdSubjects = await Promise.all(defaultSubjects.map(({ name, subjectKey }) =>
            prisma.subject.create({
                data: {
                    name,
                    stage,
                    subjectKey,
                    userId: user.id,
                }
            })
        ));

        for (const created of createdSubjects) {
            await runNotebookCreateHooks({
                userId: user.id,
                subjectId: created.id,
                name: created.name,
                stage: created.stage,
                subjectKey: created.subjectKey,
                origin: "auto-default",
            });
        }

        notebooks = await fetchAccessibleNotebooks(user.id);
    }

    return NextResponse.json(notebooks);
}

export const GET = withUser(async (req, ctx) => {
    try {
        return await handleGet(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error fetching notebooks');
        return internalError("Failed to fetch notebooks");
    }
});

/**
 * POST /api/notebooks
 * 创建新错题本；同名唯一性按所有者范围检查
 */
async function handlePost(req: Request, { user }: AuthenticatedContext) {
    const parsed = createNotebookSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        if (issue?.path[0] === 'name') {
            return badRequest("Notebook name is required");
        }
        return badRequest("A valid stage and subject are required");
    }
    const { name, stage, subjectKey } = parsed.data;
    // 标签体系：非空字符串，默认 default
    const finalTagSet = parsed.data.tagSet?.trim() || 'default';

    // 检查当前所有者是否已存在同名错题本
    const existing = await prisma.subject.findUnique({
        where: {
            name_userId: {
                name: name.trim(),
                userId: user.id,
            },
        },
    });

    if (existing) {
        return conflict("Notebook with this name already exists");
    }

    const notebook = await prisma.subject.create({
        data: {
            name: name.trim(),
            stage,
            subjectKey,
            tagSet: finalTagSet,
            userId: user.id,
        },
        include: {
            _count: {
                select: {
                    errorItems: true,
                },
            },
        },
    });

    await runNotebookCreateHooks({
        userId: user.id,
        subjectId: notebook.id,
        name: notebook.name,
        stage: notebook.stage,
        subjectKey: notebook.subjectKey,
        origin: "manual",
    });

    return NextResponse.json({ ...notebook, role: 'owner' }, { status: 201 });
}

export const POST = withUser(async (req, ctx) => {
    try {
        return await handlePost(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error creating notebook');
        return internalError("Failed to create notebook");
    }
});
