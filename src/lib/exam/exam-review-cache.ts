import { z } from "zod";

const verdict = z.enum(["correct", "partial", "wrong"]);
const percent = z.number().min(0).max(100);
const schema = z.object({
    verdict, scorePercent: percent, score: z.number().nullable(), comment: z.string().max(5000),
    parts: z.array(z.object({
        index: z.number().int(), verdict, score: percent, comment: z.string().max(5000),
    })).max(100),
    confirmed: z.boolean(),
});

// 由切图自身标识归属，不在内容中重复保存会在备份恢复时变化的题号和切图 ID。
export function readReview(raw?: string | null) {
    if (!raw) return null;
    try {
        return schema.parse(JSON.parse(raw));
    } catch {
        return null;
    }
}

export function normalizeReview(raw?: string | null) {
    const review = readReview(raw);
    return review ? JSON.stringify(review) : null;
}
