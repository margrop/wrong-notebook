/**
 * 错题全文检索（SQLite FTS5 + trigram 分词器）。
 *
 * - trigram 原生支持中英文任意连续子串（>= 3 字符）索引检索，无需外部分词插件；
 * - 通过 SQLite 触发器自动同步 ErrorItem 的增删改，避免应用层双写漂移；
 * - 查询词长度 < 3 或底层不支持 FTS5 时返回 null，由调用方无感回退到原有 LIKE 查询。
 */

export interface FtsRawQueryClient {
    $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<unknown>;
    $queryRawUnsafe?: <T = unknown>(query: string, ...values: unknown[]) => Promise<T>;
}

const initializedClients = new WeakSet<object>();
const initializingClients = new WeakMap<object, Promise<boolean>>();

const FTS_TABLE = "ErrorItemFts";

/**
 * 构造 FTS5 trigram 短语查询串：
 * 每个空格分隔的关键词长度均需 >= 3（trigram 最小长度），并转义双引号防止语法注入。
 * 不满足条件时返回 null，提示调用方回退到 LIKE 查询。
 */
export function buildFtsTrigramQuery(rawQuery: string): string | null {
    const trimmed = rawQuery.trim();
    if (!trimmed) return null;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return null;
    // trigram 分词器要求每个词至少 3 个字符，否则无法命中三元组索引
    if (tokens.some((token) => Array.from(token).length < 3)) {
        return null;
    }
    return tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(" ");
}

/**
 * 幂等初始化 SQLite FTS5 虚拟表、增删改同步触发器，并在首次建表时回填已有错题。
 */
function hasRawQueryMethods(client: FtsRawQueryClient): client is Required<FtsRawQueryClient> {
    return typeof client.$executeRawUnsafe === "function" && typeof client.$queryRawUnsafe === "function";
}

export async function ensureErrorItemFtsIndex(client: FtsRawQueryClient): Promise<boolean> {
    if (!hasRawQueryMethods(client)) return false;
    if (initializedClients.has(client)) return true;

    const inflight = initializingClients.get(client);
    if (inflight) return inflight;

    const task = (async () => {
        try {
            const existing = await client.$queryRawUnsafe<{ name: string }[]>(
                `SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${FTS_TABLE}'`,
            );
            const alreadyExists = Array.isArray(existing) && existing.length > 0;

            await client.$executeRawUnsafe(
                `CREATE VIRTUAL TABLE IF NOT EXISTS "${FTS_TABLE}" USING fts5(
                    itemId UNINDEXED,
                    questionText,
                    analysis,
                    wrongAnswerText,
                    mistakeAnalysis,
                    knowledgePoints,
                    tokenize='trigram'
                )`,
            );

            await client.$executeRawUnsafe(
                `CREATE TRIGGER IF NOT EXISTS "ErrorItem_fts_ai" AFTER INSERT ON "ErrorItem" BEGIN
                    INSERT INTO "${FTS_TABLE}"(itemId, questionText, analysis, wrongAnswerText, mistakeAnalysis, knowledgePoints)
                    VALUES (new.id, COALESCE(new.questionText, ''), COALESCE(new.analysis, ''), COALESCE(new.wrongAnswerText, ''), COALESCE(new.mistakeAnalysis, ''), COALESCE(new.knowledgePoints, ''));
                END`,
            );

            await client.$executeRawUnsafe(
                `CREATE TRIGGER IF NOT EXISTS "ErrorItem_fts_ad" AFTER DELETE ON "ErrorItem" BEGIN
                    DELETE FROM "${FTS_TABLE}" WHERE itemId = old.id;
                END`,
            );

            await client.$executeRawUnsafe(
                `CREATE TRIGGER IF NOT EXISTS "ErrorItem_fts_au" AFTER UPDATE OF questionText, analysis, wrongAnswerText, mistakeAnalysis, knowledgePoints ON "ErrorItem" BEGIN
                    DELETE FROM "${FTS_TABLE}" WHERE itemId = old.id;
                    INSERT INTO "${FTS_TABLE}"(itemId, questionText, analysis, wrongAnswerText, mistakeAnalysis, knowledgePoints)
                    VALUES (new.id, COALESCE(new.questionText, ''), COALESCE(new.analysis, ''), COALESCE(new.wrongAnswerText, ''), COALESCE(new.mistakeAnalysis, ''), COALESCE(new.knowledgePoints, ''));
                END`,
            );

            if (!alreadyExists) {
                await client.$executeRawUnsafe(
                    `INSERT INTO "${FTS_TABLE}"(itemId, questionText, analysis, wrongAnswerText, mistakeAnalysis, knowledgePoints)
                    SELECT id, COALESCE(questionText, ''), COALESCE(analysis, ''), COALESCE(wrongAnswerText, ''), COALESCE(mistakeAnalysis, ''), COALESCE(knowledgePoints, '')
                    FROM "ErrorItem"`,
                );
            }

            initializedClients.add(client);
            return true;
        } catch {
            return false;
        } finally {
            initializingClients.delete(client);
        }
    })();

    initializingClients.set(client, task);
    return task;
}

/**
 * 使用 SQLite FTS5 trigram 虚拟表检索匹配的 ErrorItem.id 列表。
 * 若查询词不足 3 字符、环境未启用 FTS5 或执行失败，返回 null 供调用方回退到 LIKE。
 */
export async function searchErrorItemIdsByFts(
    client: FtsRawQueryClient,
    rawQuery: string,
    limit = 2000,
): Promise<string[] | null> {
    const ftsQuery = buildFtsTrigramQuery(rawQuery);
    if (!ftsQuery) return null;

    const ready = await ensureErrorItemFtsIndex(client);
    if (!ready || !client.$queryRawUnsafe) return null;

    try {
        const rows = await client.$queryRawUnsafe<{ itemId: string }[]>(
            `SELECT itemId FROM "${FTS_TABLE}" WHERE "${FTS_TABLE}" MATCH ? LIMIT ?`,
            ftsQuery,
            limit,
        );
        return rows.map((row) => row.itemId);
    } catch {
        return null;
    }
}
