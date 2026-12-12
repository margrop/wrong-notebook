import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
    buildFtsTrigramQuery,
    ensureErrorItemFtsIndex,
    searchErrorItemIdsByFts,
    type FtsRawQueryClient,
} from "@/lib/error-list/error-item-fts";

function createSqliteAdapter(db: DatabaseSync): FtsRawQueryClient {
    return {
        async $executeRawUnsafe(query: string, ...values: unknown[]) {
            if (values.length === 0) {
                db.exec(query);
                return 0;
            }
            return db.prepare(query).run(...(values as never[]));
        },
        async $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]) {
            return db.prepare(query).all(...(values as never[])) as T;
        },
    };
}

describe("SQLite FTS5 ErrorItem full-text search (#246)", () => {
    it("formats trigram phrase queries and returns null for short queries (< 3 chars)", () => {
        expect(buildFtsTrigramQuery("一元二次")).toBe('"一元二次"');
        expect(buildFtsTrigramQuery('foo "bar"')).toBe('"foo" """bar"""');
        expect(buildFtsTrigramQuery("函数")).toBeNull();
        expect(buildFtsTrigramQuery("a b")).toBeNull();
    });

    it("backfills existing ErrorItems and syncs inserts, updates, and deletes via triggers", async () => {
        const db = new DatabaseSync(":memory:");
        db.exec(`
            CREATE TABLE "ErrorItem" (
                id TEXT PRIMARY KEY,
                questionText TEXT,
                analysis TEXT,
                wrongAnswerText TEXT,
                mistakeAnalysis TEXT,
                knowledgePoints TEXT
            );
            INSERT INTO "ErrorItem" VALUES
                ('item-1', '求解一元二次方程的实数根', '使用求根公式判别式', NULL, NULL, '["一元二次方程"]'),
                ('item-2', '证明两个全等三角形对应边相等', '利用 SAS 判定定理', NULL, '忽略夹角条件', '["全等三角形"]');
        `);

        const client = createSqliteAdapter(db);
        expect(await ensureErrorItemFtsIndex(client)).toBe(true);

        // Initial backfill matches Chinese & English substrings
        expect(await searchErrorItemIdsByFts(client, "一元二次")).toEqual(["item-1"]);
        expect(await searchErrorItemIdsByFts(client, "SAS")).toEqual(["item-2"]);
        expect(await searchErrorItemIdsByFts(client, "夹角条件")).toEqual(["item-2"]);

        // INSERT trigger
        db.exec(`INSERT INTO "ErrorItem" VALUES ('item-3', 'Solve quadratic formula problem', 'discriminant >= 0', NULL, NULL, NULL)`);
        expect(await searchErrorItemIdsByFts(client, "quadratic")).toEqual(["item-3"]);

        // UPDATE trigger
        db.exec(`UPDATE "ErrorItem" SET questionText = '抛物线顶点坐标求解' WHERE id = 'item-3'`);
        expect(await searchErrorItemIdsByFts(client, "quadratic")).toEqual([]);
        expect(await searchErrorItemIdsByFts(client, "抛物线")).toEqual(["item-3"]);

        // DELETE trigger
        db.exec(`DELETE FROM "ErrorItem" WHERE id = 'item-1'`);
        expect(await searchErrorItemIdsByFts(client, "一元二次")).toEqual([]);

        // Special characters safely escaped
        expect(await searchErrorItemIdsByFts(client, '"抛物线"')).toEqual([]);

        db.close();
    });
});
