import "server-only";

import { prisma } from "@/lib/prisma";

/** 试卷状态汇总与刷新。 */

/** 根据原题全部生成完成情况得出试卷状态 */
export function summarizePaperStatus(statuses: string[]): 'generating' | 'ready' | 'partial' | 'failed' {
    if (statuses.some((status) => status === 'pending')) return 'generating';
    const ready = statuses.filter((status) => status === 'ready').length;
    if (ready === statuses.length) return 'ready';
    return ready === 0 ? 'failed' : 'partial';
}


export async function refreshPaperStatus(paperId: string): Promise<void> {
    const questions = await prisma.examQuestion.findMany({ where: { paperId }, select: { status: true } });
    await prisma.examPaper.update({ where: { id: paperId }, data: { status: summarizePaperStatus(questions.map((question) => question.status)) } });
}
