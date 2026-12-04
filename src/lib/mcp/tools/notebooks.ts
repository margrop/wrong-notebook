import "server-only";

import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessibleSubjectWhere, isNotebookShareRole } from "@/lib/notebook-access";
import type { NotebookRole } from "@/lib/notebook-access";
import type { NotebookStage, NotebookSubject } from "@/lib/notebook-scope";
import { createNotebookSchema } from "@/lib/schemas/notebooks";
import { McpToolError } from "./shared";

export interface NotebookSummary {
    id: string;
    name: string;
    stage: string;
    subjectKey: string | null;
    tagSet: string;
    questionCount: number;
    createdAt: Date;
    role: NotebookRole | null;
}

export async function listNotebooks(userId: string): Promise<NotebookSummary[]> {
    const notebooks = await prisma.subject.findMany({
        where: accessibleSubjectWhere(userId),
        select: {
            id: true,
            name: true,
            stage: true,
            subjectKey: true,
            tagSet: true,
            createdAt: true,
            userId: true,
            shares: {
                where: { memberId: userId, status: "active" },
                select: { role: true },
                take: 1,
            },
            _count: { select: { errorItems: true } },
        },
        orderBy: { createdAt: "desc" },
    });
    return notebooks.map(({ _count, userId: ownerId, shares, ...notebook }) => {
        const shareRole = shares[0]?.role;
        return {
            ...notebook,
            questionCount: _count.errorItems,
            role: ownerId === userId ? "owner" : isNotebookShareRole(shareRole) ? shareRole : null,
        };
    });
}

export interface CreateNotebookInput {
    name: string;
    stage: NotebookStage;
    subjectKey: NotebookSubject;
    tagSet?: string;
}

export async function createNotebook(user: User, input: CreateNotebookInput): Promise<NotebookSummary> {
    const parsed = createNotebookSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid notebook name, stage or subject");
    }
    const { name, stage, subjectKey } = parsed.data;
    const tagSet = parsed.data.tagSet?.trim() || "default";

    const existing = await prisma.subject.findUnique({
        where: { name_userId: { name: name.trim(), userId: user.id } },
    });
    if (existing) {
        throw new McpToolError(`Notebook "${name.trim()}" already exists`);
    }

    const notebook = await prisma.subject.create({
        data: { name: name.trim(), stage, subjectKey, tagSet, userId: user.id },
        include: { _count: { select: { errorItems: true } } },
    });
    const { _count, ...created } = notebook;
    return { ...created, questionCount: _count.errorItems, role: "owner" };
}
