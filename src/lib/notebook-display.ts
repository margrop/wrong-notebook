/**
 * 错题本展示名称格式化工具（前后端通用）。
 *
 * 当用户同时拥有自有错题本与多个他人共享的同名错题本（如多个孩子的「数学」错题本）时，
 * 为共享错题本附加所属人标识，便于在下拉框、多选器与筛选栏中直观区分。
 */

export interface NotebookDisplayTarget {
    name: string;
    role?: string | null;
    ownerName?: string | null;
}

export interface FormatNotebookDisplayNameOptions {
    /**
     * 可选的共享后缀：
     * - 含 `{name}` 占位符时按模板替换（如 `"来自 {name}"`）
     * - 普通字符串时附加在所属人之后
     */
    sharedSuffix?: string;
}

/** 判断错题本是否为他人共享的错题本（role 为 read 或 edit） */
export function isSharedNotebook(notebook: Pick<NotebookDisplayTarget, "role">): boolean {
    return notebook.role === "read" || notebook.role === "edit";
}

/**
 * 格式化错题本展示名称：
 * - 自有错题本（`role === "owner"` 或未传 `role`）或缺少 `ownerName`：原样返回 `name`；
 * - 共享错题本（`role === "read" || role === "edit"`）且存在 `ownerName`：返回 `数学 · 大宝`（或按 `sharedSuffix` 拼接）。
 */
export function formatNotebookDisplayName(
    notebook: NotebookDisplayTarget,
    options?: FormatNotebookDisplayNameOptions
): string {
    if (!isSharedNotebook(notebook)) {
        return notebook.name;
    }
    const owner = notebook.ownerName?.trim();
    if (!owner) {
        return notebook.name;
    }
    const suffix = options?.sharedSuffix?.trim();
    if (!suffix) {
        return `${notebook.name} · ${owner}`;
    }
    const ownerLabel = suffix.includes("{name}")
        ? suffix.replace("{name}", owner)
        : `${owner} ${suffix}`;
    return `${notebook.name} · ${ownerLabel}`;
}
