/**
 * 按指定题号组卷：解析用户输入的流水号、6 位短 ID 或 CUID，供前后端共用。
 * 输入可用空格、逗号、分号分隔；同一题号重复出现时只保留第一次。
 */
import { isShortId } from "@/lib/short-id/short-id-format";
import { parseSeqNoQuery } from "@/lib/seq-no/seq-no-format";

export type QuestionIdEntry =
    | { kind: "seqNo"; value: number }
    | { kind: "shortId"; value: string }
    | { kind: "id"; value: string };

/** 按空格、中英文逗号与分号拆分题号输入，去掉空项 */
export function splitQuestionIdInput(text: string): string[] {
    return text.split(/[\s,，;；]+/).map((token) => token.trim()).filter(Boolean);
}

/**
 * 把题号 token 解析为可查询的条目，保持输入顺序并去重。
 * 流水号支持「#1001」「＃1001」「1001」；6 位 base58 视为短 ID；其余视为 CUID。
 */
export function parseQuestionIdEntries(tokens: string[]): QuestionIdEntry[] {
    const entries: QuestionIdEntry[] = [];
    const seen = new Set<string>();
    for (const token of tokens) {
        const seqNo = parseSeqNoQuery(token);
        const entry: QuestionIdEntry = seqNo !== null
            ? { kind: "seqNo", value: seqNo }
            : isShortId(token)
                ? { kind: "shortId", value: token }
                : { kind: "id", value: token };
        const key = `${entry.kind}:${entry.value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push(entry);
    }
    return entries;
}

/** 把条目拆成查询所需的数组；不产生空数组条件 */
export function questionIdQueryParts(entries: QuestionIdEntry[]): {
    seqNos: number[];
    shortIds: string[];
    ids: string[];
} {
    return {
        seqNos: entries.filter((entry) => entry.kind === "seqNo").map((entry) => entry.value),
        shortIds: entries.filter((entry) => entry.kind === "shortId").map((entry) => entry.value),
        ids: entries.filter((entry) => entry.kind === "id").map((entry) => entry.value),
    };
}

/** 按解析条目找出对应的题目，保持用户输入顺序 */
export function orderByQuestionIds<T extends { id: string; shortId?: string | null; seqNo?: number | null }>(
    items: T[],
    entries: QuestionIdEntry[],
): T[] {
    const byKey = new Map<string, T>();
    for (const item of items) {
        byKey.set(`id:${item.id}`, item);
        if (item.shortId) byKey.set(`shortId:${item.shortId}`, item);
        if (typeof item.seqNo === "number") byKey.set(`seqNo:${item.seqNo}`, item);
    }
    const ordered: T[] = [];
    const pickedIds = new Set<string>();
    for (const entry of entries) {
        const item = byKey.get(`${entry.kind}:${entry.value}`);
        if (!item || pickedIds.has(item.id)) continue;
        pickedIds.add(item.id);
        ordered.push(item);
    }
    return ordered;
}
