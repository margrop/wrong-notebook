// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const source = resolve('prisma');
const groupMigration = '20261031195209_add_paper_group';
const scaleMigration = '20261031204515_add_question_figure_scale';
const relationMigration = '20261101000000_add_paper_group_relation';
const bankNameMigration = '20261210000000_question_bank_name_unique';
const migrations = readdirSync(join(source, 'migrations'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const relatedTables = ['User', 'Subject', 'KnowledgeTag', '_ErrorItemToKnowledgeTag', 'ReviewSchedule', 'PracticeRecord', 'ExamPaper', 'ExamQuestion'];

let directory: string;
let databasePath: string;
let schemaPath: string;
let database: DatabaseSync | undefined;

function deploy(names = migrations) {
    for (const name of names) {
        cpSync(join(source, 'migrations', name), join(directory, 'migrations', name), { recursive: true });
    }
    return execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--schema', schemaPath], {
        env: { ...process.env, DATABASE_URL: 'file:' + databasePath },
        encoding: 'utf8', stdio: 'pipe', timeout: 120000,
    });
}

function openDatabase() {
    database = new DatabaseSync(databasePath);
    database.exec('PRAGMA foreign_keys=ON');
    return database;
}

function closeDatabase() {
    database?.close();
    database = undefined;
}

function rows(table: string) {
    return database!.prepare('SELECT * FROM "' + table + '" ORDER BY rowid').all();
}

function seedLegacyData() {
    database!.exec(`
        INSERT INTO "User" (id, email, password, updatedAt) VALUES
            ('user-1', 'migration-one@example.com', 'test-only', '2026-10-01'),
            ('user-2', 'migration-two@example.com', 'test-only', '2026-10-02');
        INSERT INTO "Subject" (id, name, userId, updatedAt) VALUES ('math', '数学', 'user-1', '2026-10-01');
        INSERT INTO "KnowledgeTag" (id, name, subject, userId, updatedAt) VALUES ('tag', '方程', 'math', 'user-1', '2026-10-01');
        INSERT INTO "ErrorItem" (id, shortId, userId, subjectId, originalImageUrl, questionText, paperLevel, updatedAt) VALUES
            ('item-a', 'ShortA', 'user-1', 'math', 'image-a', '题目 A', 'a', '2026-10-01'),
            ('item-b', 'ShortB', 'user-1', 'math', 'image-b', '题目 B', 'b', '2026-10-02'),
            ('item-other', NULL, 'user-1', 'math', 'image-other', '其他题目', 'other', '2026-10-03'),
            ('item-invalid', NULL, 'user-1', 'math', 'image-invalid', '未知卷别', 'unknown', '2026-10-04'),
            ('item-null', NULL, 'user-1', 'math', 'image-null', '未分类', NULL, '2026-10-05'),
            ('item-user-2', NULL, 'user-2', NULL, 'image-two', '另一用户的题目', 'a', '2026-10-06');
        UPDATE "ErrorItem" SET answerText='答案', analysis='解析', wrongAnswerText='错误答案', mistakeAnalysis='错因',
            userNotes='保留笔记', difficultyStars=4, hasFigure=true, figureSvg='<svg/>', svgAnimation='<svg>动画</svg>',
            svgAnimationEn='<svg>animation</svg>', lastPractice='{"questionText":"变式题"}', masteryProbability=0.65,
            masteryReason='复习记录', masterySource='ai', masteryEvaluatedAt='2026-10-20';
        INSERT INTO "_ErrorItemToKnowledgeTag" (A, B) VALUES ('item-a', 'tag');
        INSERT INTO "ReviewSchedule" (id, errorItemId, scheduledFor) VALUES ('review', 'item-a', '2026-11-01');
        INSERT INTO "ExamPaper" (id, userId, title, scope, difficulty, requestedCount, subjectIds, updatedAt)
            VALUES ('exam', 'user-1', '迁移前的试卷', 'all', 'medium', 1, '["math"]', '2026-10-01');
        INSERT INTO "ExamQuestion" (id, paperId, "order", errorItemId, sourceShortId)
            VALUES ('exam-question', 'exam', 0, 'item-a', 'ShortA');
        INSERT INTO "PracticeRecord" (id, userId, errorItemId, examQuestionId, result, source, wrongAnswerText)
            VALUES ('practice', 'user-1', 'item-a', 'exam-question', 'wrong', 'duplicate_import', '原始作答');
    `);
}

function expectConstraints() {
    expect(database!.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(database!.prepare('PRAGMA foreign_key_list("ErrorItem")').all())
        .toContainEqual(expect.objectContaining({ table: 'PaperGroup', from: 'paperLevel', on_delete: 'SET NULL' }));
    expect(database!.prepare('PRAGMA index_list("ErrorItem")').all().map((index) => index.name))
        .toEqual(expect.arrayContaining([
            'ErrorItem_shortId_key',
            'ErrorItem_userId_createdAt_idx',
            'ErrorItem_subjectId_createdAt_idx',
            'ErrorItem_userId_subjectId_createdAt_idx',
            'ErrorItem_userId_paperLevel_createdAt_idx',
            'ErrorItem_userId_questionType_createdAt_idx',
            'ErrorItem_paperLevel_idx',
            'ErrorItem_userId_masteryEvaluatedAt_idx',
            'ErrorItem_createdAt_idx',
        ]));
    expect(database!.prepare('PRAGMA index_list("KnowledgeTag")').all().map((index) => index.name))
        .toEqual(expect.arrayContaining([
            'KnowledgeTag_name_idx',
            'KnowledgeTag_subject_tagSet_isSystem_idx',
            'KnowledgeTag_userId_idx',
        ]));
    expect(database!.prepare('PRAGMA index_list("BankQuestion")').all().map((index) => index.name))
        .toContain('BankQuestion_bankId_createdAt_idx');
    expect(database!.prepare('PRAGMA index_list("AiUsage")').all().map((index) => index.name))
        .toContain('AiUsage_createdAt_idx');
    expect(database!.prepare('PRAGMA index_list("PaperGroup")').all().map((index) => index.name))
        .toEqual(expect.arrayContaining(['PaperGroup_userId_key_key', 'PaperGroup_userId_name_key', 'PaperGroup_userId_order_idx']));
    // 删除错题置空试卷外键时按 errorItemId 定位，不再全表扫描
    expect(database!.prepare('PRAGMA index_list("ExamQuestion")').all().map((index) => index.name))
        .toContain('ExamQuestion_errorItemId_idx');
    // AiDailyUsage 只保留唯一索引；AiCompletion 保留按创建时间清理用的索引
    expect(database!.prepare('PRAGMA index_list("AiDailyUsage")').all().map((index) => index.name))
        .not.toContain('AiDailyUsage_userId_day_idx');
    expect(database!.prepare('PRAGMA index_list("AiCompletion")').all().map((index) => index.name))
        .toContain('AiCompletion_createdAt_idx');
    // 共享错题本按 subjectId + createdAt DESC 查询时命中复合索引，无临时排序
    const plan = database!.prepare('EXPLAIN QUERY PLAN SELECT id FROM "ErrorItem" WHERE "subjectId" = ? ORDER BY "createdAt" DESC')
        .all('math') as { detail: string }[];
    expect(plan.map((row) => row.detail).join('\n')).not.toContain('USE TEMP B-TREE FOR ORDER BY');
    // 掌握度评估队列、题库分页与标签筛选均命中新增索引
    const plans = [
        ['SELECT id FROM "ErrorItem" WHERE "userId" = ? AND "masteryEvaluatedAt" IS NOT NULL ORDER BY "masteryEvaluatedAt"', ['user-1']],
        ['SELECT id FROM "BankQuestion" WHERE "bankId" = ? ORDER BY "createdAt"', ['bank-1']],
        ['SELECT id FROM "KnowledgeTag" WHERE "subject" = ? AND "tagSet" = ? AND "isSystem" = 1', ['math', 'default']],
    ] as const;
    for (const [sql, params] of plans) {
        const detail = (database!.prepare('EXPLAIN QUERY PLAN ' + sql).all(...params) as { detail: string }[])
            .map((row) => row.detail).join('\n');
        expect(detail).toContain('USING');
        expect(detail).not.toContain('USE TEMP B-TREE FOR ORDER BY');
    }
}

beforeEach(() => {
    // 迁移文件、Prisma 迁移记录和数据都写入系统临时目录。
    directory = mkdtempSync(join(tmpdir(), 'wrong-notebook-migrations-'));
    databasePath = join(directory, 'test.db');
    schemaPath = join(directory, 'schema.prisma');
    mkdirSync(join(directory, 'migrations'));
    cpSync(join(source, 'schema.prisma'), schemaPath);
    cpSync(join(source, 'migrations/migration_lock.toml'), join(directory, 'migrations/migration_lock.toml'));
});

afterEach(() => {
    closeDatabase();
    rmSync(directory, { recursive: true, force: true });
});

describe('真实 Prisma 数据库迁移', () => {
    it('全新数据库完整迁移后与 Prisma 模型一致，重复部署不再修改数据库', () => {
        deploy();
        openDatabase();
        expectConstraints();
        expect(database!.prepare('PRAGMA table_info("ErrorItem")').all())
            .toEqual(expect.arrayContaining([
                expect.objectContaining({ name: 'figureScale', dflt_value: '100' }),
                expect.objectContaining({ name: 'figureAlign', dflt_value: "'center'" }),
                expect.objectContaining({ name: 'answerSpacePx', notnull: 0, dflt_value: null }),
                expect.objectContaining({ name: 'questionType', notnull: 0, dflt_value: null }),
            ]));
        expect(database!.prepare('PRAGMA table_info("ExamQuestion")').all())
            .toEqual(expect.arrayContaining([
                expect.objectContaining({ name: 'figureScale', dflt_value: '100' }),
                expect.objectContaining({ name: 'figureAlign', dflt_value: "'center'" }),
                expect.objectContaining({ name: 'answerSpacePx', notnull: 0, dflt_value: null }),
                expect.objectContaining({ name: 'bankQuestionId', notnull: 0, dflt_value: null }),
                expect.objectContaining({ name: 'printRegions', notnull: 0, dflt_value: null }),
                expect.objectContaining({ name: 'qrMarkers', notnull: 0, dflt_value: null }),
            ]));
        closeDatabase();

        expect(() => execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'diff',
            '--from-url', 'file:' + databasePath, '--to-schema-datamodel', schemaPath, '--exit-code'], { stdio: 'pipe' })).not.toThrow();
        expect(deploy()).toContain('No pending migrations');
    }, 120000);

    it.each([false, true])('旧库升级保留全部数据与关联（已应用配图比例迁移：%s）', (hasScale) => {
        // 模拟卷别分支合入前，主线已先发布时间戳更晚的配图比例迁移。
        deploy(migrations.filter((name) => name < groupMigration || (hasScale && name <= scaleMigration && name !== groupMigration)));
        openDatabase();
        seedLegacyData();
        if (hasScale) database!.exec('UPDATE "ErrorItem" SET figureScale=65');
        interface LegacyRow { [key: string]: unknown; userId?: string; paperLevel?: string; id?: string; createdAt?: unknown; }
        const beforeItems = rows('ErrorItem').map((row) => ({ ...(row as LegacyRow), questionType: (row as LegacyRow).questionType ?? null }));
        // 流水号按用户、创建时间（同时间按 id）从 1000 起补齐；用户计数器为已分配的最大编号
        const expectedSeqNo = new Map<string, number>();
        const seqCounts = new Map<string, number>();
        for (const item of [...beforeItems].sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)) || String(left.id).localeCompare(String(right.id)))) {
            const count = (seqCounts.get(String(item.userId)) ?? 0) + 1;
            seqCounts.set(String(item.userId), count);
            expectedSeqNo.set(String(item.id), 999 + count);
        }
        const beforeRelated = relatedTables.map((table) => rows(table).map((row) => {
            // 新增的用户偏好列：旧用户升级后按默认值补齐；AI 数据授权仍为空，识别默认改为先人工核对
            if (table === 'User') return { ...row, aiDataConsentAt: row.aiDataConsentAt ?? null, confirmBeforeImport: 1, errorItemSeq: 999 + (seqCounts.get(String(row.id)) ?? 0), mobileNavFourth: row.mobileNavFourth ?? 'exams', adminOwnNotebookEnabled: 1 };
            if (table === 'Subject' || table === 'KnowledgeTag') return { ...row, tagSet: row.tagSet ?? 'default' };
            if (table === 'ExamQuestion') return { ...row, bankQuestionId: null, mode: null, difficulty: null, figureImage: null, figureUploadImage: null, figureSource: 'svg', figureScale: row.figureScale ?? 100, figureAlign: row.figureAlign ?? 'center', answerSpacePx: null, score: null, questionType: null, printRegions: null, qrMarkers: null };
            if (table === 'ExamPaper') return { ...row, mode: row.mode ?? 'generate', groupByType: row.groupByType ?? 0 };
            if (table === 'PracticeRecord') return { ...row, practiceQuestionId: null, subResults: null, score: null };
            return row;
        }));
        closeDatabase();

        deploy();
        openDatabase();
        expectConstraints();
        const groups = rows('PaperGroup');
        expect(groups).toHaveLength(4);
        for (const item of beforeItems) {
            const group = groups.find((entry) => entry.userId === item.userId && entry.key === item.paperLevel);
            expect(rows('ErrorItem').find((entry) => entry.id === item.id)).toEqual({
                ...item, paperLevel: group?.id ?? null, figureScale: hasScale ? 65 : 100, figureAlign: 'center', answerSpacePx: null,
                figureImage: null, figureUploadImage: null, figureSource: 'svg', analysisFigureSvg: null, seqNo: expectedSeqNo.get(String(item.id)),
                subQuestions: null, normalizedHash: null, normalizedLength: null, nextReviewAt: null, reviewStage: null, reviewTimeZone: null,
            });
        }
        expect(relatedTables.map(rows)).toEqual(beforeRelated);
        expect(() => database!.exec('UPDATE "ErrorItem" SET paperLevel=\'missing-group\' WHERE id=\'item-a\''))
            .toThrow(/FOREIGN KEY/);
        expect(() => database!.exec('UPDATE "ErrorItem" SET shortId=\'ShortA\' WHERE id=\'item-b\''))
            .toThrow(/UNIQUE/);
        // 同一用户的流水号唯一
        expect(() => database!.exec('UPDATE "ErrorItem" SET seqNo=1000 WHERE id=\'item-b\''))
            .toThrow(/UNIQUE/);
        const group = groups.find((entry) => entry.userId === 'user-1' && entry.key === 'a')!;
        database!.prepare('DELETE FROM "PaperGroup" WHERE id=?').run(group.id);
        expect(database!.prepare('SELECT paperLevel FROM "ErrorItem" WHERE id=\'item-a\'').get()).toEqual({ paperLevel: null });
        expect(relatedTables.map(rows)).toEqual(beforeRelated);
    }, 120000);

    it('题库名称唯一约束迁移兼容历史重名并保留题目', () => {
        deploy(migrations.filter((name) => name < bankNameMigration));
        openDatabase();
        database!.exec(`
            INSERT INTO "QuestionBank" (id, name, stage, questionCount, createdAt, updatedAt) VALUES
                ('bank-old', '同名题库', 'primary', 1, '2026-10-01', '2026-10-01'),
                ('bank-new', '同名题库', 'primary', 1, '2026-10-02', '2026-10-02');
            INSERT INTO "BankQuestion" (id, bankId, stage, text) VALUES
                ('q-old', 'bank-old', 'primary', '旧题目'),
                ('q-new', 'bank-new', 'primary', '新题目');
        `);
        closeDatabase();

        deploy();
        openDatabase();

        expect(database!.prepare('PRAGMA index_list("QuestionBank")').all().map((index) => index.name))
            .toContain('QuestionBank_name_key');
        // 保留最早题库原名，后来的重名题库追加唯一 ID 后缀，题目仍归属各自题库
        expect(rows('QuestionBank').map((bank) => bank.name)).toEqual([
            '同名题库',
            '同名题库（重复-bank-new）',
        ]);
        expect(rows('BankQuestion').map((question) => `${question.bankId}:${question.text}`).sort()).toEqual([
            'bank-new:新题目',
            'bank-old:旧题目',
        ]);
        expect(() => database!.exec('INSERT INTO "QuestionBank" (id, name, stage, updatedAt) VALUES (\'bank-dup\', \'同名题库\', \'primary\', \'2026-10-03\')'))
            .toThrow(/UNIQUE/);
    }, 120000);

    it('补齐外键时保留已有的自定义分组、停用状态和配图比例', () => {
        deploy(migrations.filter((name) => name < relationMigration));
        openDatabase();
        database!.exec(`
            INSERT INTO "User" (id, email, password, updatedAt) VALUES ('existing-user', 'existing@example.com', 'test-only', '2026-10-01');
            INSERT INTO "PaperGroup" (id, userId, key, name, "order", isActive, updatedAt) VALUES
                ('custom-group', 'existing-user', NULL, '期中考试', 5, false, '2026-10-01');
            INSERT INTO "ErrorItem" (id, userId, originalImageUrl, paperLevel, figureScale, updatedAt)
                VALUES ('existing-item', 'existing-user', 'original', 'custom-group', 175, '2026-10-01');
        `);
        interface LegacyRow { [key: string]: unknown; questionType?: unknown; }
        const beforeItems = rows('ErrorItem').map((item) => ({ ...(item as LegacyRow), figureAlign: 'center', answerSpacePx: null, figureImage: null, figureUploadImage: null, figureSource: 'svg', questionType: (item as LegacyRow).questionType ?? null, analysisFigureSvg: null, seqNo: 1000, subQuestions: null, normalizedHash: null, normalizedLength: null, nextReviewAt: null, reviewStage: null, reviewTimeZone: null }));
        const beforeGroups = rows('PaperGroup');
        closeDatabase();

        deploy();
        openDatabase();
        expectConstraints();
        expect(rows('ErrorItem')).toEqual(beforeItems);
        expect(rows('PaperGroup')).toEqual(beforeGroups);
    }, 120000);

    it('升级迁移将存量管理员账号的 adminOwnNotebookEnabled 统一重置为 false', () => {
        const disableMigration = '20261213000000_disable_existing_admin_own_notebook';
        deploy(migrations.filter((name) => name < disableMigration));
        openDatabase();
        database!.exec(`
            INSERT INTO "User" (id, email, password, role, adminOwnNotebookEnabled, updatedAt) VALUES
                ('legacy-admin', 'legacy-admin@example.com', 'test-only', 'admin', 1, '2026-10-01'),
                ('legacy-user', 'legacy-user@example.com', 'test-only', 'user', 1, '2026-10-01');
        `);
        closeDatabase();

        deploy();
        openDatabase();
        const users = rows('User');
        expect(users.find((user) => user.id === 'legacy-admin')?.adminOwnNotebookEnabled).toBe(0);
        expect(users.find((user) => user.id === 'legacy-user')?.adminOwnNotebookEnabled).toBe(1);
    }, 120000);
});
