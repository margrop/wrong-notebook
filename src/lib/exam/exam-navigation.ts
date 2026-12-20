/** 仅允许站内相对路径，防止开放重定向 */
export function sanitizeReturnTo(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
    return trimmed;
}

/**
 * 解析试卷详情页的返回目标：
 * 1. 优先使用 URL 中的安全 returnTo（如 /notebooks/<id>/exams）
 * 2. 若试卷归属单一错题本，返回该错题本的「组卷打印」页
 * 3. 兜底返回 /exams
 */
export function resolveExamBackUrl(
    subjectIdsRaw: string | null | undefined,
    returnTo?: string | null,
): string {
    const safeReturnTo = sanitizeReturnTo(returnTo);
    if (safeReturnTo) return safeReturnTo;

    if (subjectIdsRaw) {
        try {
            const parsed = JSON.parse(subjectIdsRaw);
            if (Array.isArray(parsed)) {
                const ids = parsed.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
                if (ids.length === 1) {
                    return `/notebooks/${encodeURIComponent(ids[0])}/exams`;
                }
            }
        } catch {
            // 非法 JSON 时走兜底
        }
    }

    return "/exams";
}

/**
 * 解析错题打印预览页的返回目标：
 * 1. 优先使用 URL 中的 subjectId
 * 2. 若本次加载的所有题目归属同一错题本，返回该错题本
 * 3. 兜底返回 /notebooks
 */
export function resolvePrintPreviewBackUrl(
    subjectIdParam: string | null | undefined,
    items: readonly { subjectId?: string | null }[],
): string {
    const direct = subjectIdParam?.trim();
    if (direct) return `/notebooks/${encodeURIComponent(direct)}`;

    const subjectIds = new Set(
        items
            .map((item) => item.subjectId?.trim())
            .filter((id): id is string => Boolean(id)),
    );
    if (subjectIds.size === 1) {
        const [onlyId] = subjectIds;
        return `/notebooks/${encodeURIComponent(onlyId)}`;
    }

    return "/notebooks";
}

/** 构造试卷详情链接，按需附带 returnTo 参数 */
export function buildExamDetailHref(paperId: string, returnTo?: string | null): string {
    const safe = sanitizeReturnTo(returnTo);
    const base = `/exams/${encodeURIComponent(paperId)}`;
    return safe ? `${base}?returnTo=${encodeURIComponent(safe)}` : base;
}

/** 构造试卷打印链接，按需附带 returnTo 参数 */
export function buildExamPrintHref(paperId: string, returnTo?: string | null): string {
    const safe = sanitizeReturnTo(returnTo);
    const base = `/exams/${encodeURIComponent(paperId)}/print`;
    return safe ? `${base}?returnTo=${encodeURIComponent(safe)}` : base;
}
