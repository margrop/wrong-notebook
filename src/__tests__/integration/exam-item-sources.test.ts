// @vitest-environment node
import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
    directory: "",
    databaseUrl: "",
    userEmail: "exam-source@example.com",
}));

vi.mock("@/lib/prisma", async () => {
    const { PrismaClient } = await import("@prisma/client");
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    state.directory = mkdtempSync(join(tmpdir(), "exam-item-sources-"));
    state.databaseUrl = `file:${join(state.directory, "test.db")}`;
    return { prisma: new PrismaClient({ datasources: { db: { url: state.databaseUrl } } }) };
});
vi.mock("next-auth", () => ({
    getServerSession: vi.fn(async () => ({ user: { email: state.userEmail }, expires: "2099-01-01" })),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai-quota", () => ({ consumeAiQuota: vi.fn(async () => null) }));
vi.mock("@/lib/config", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/config")>()),
    getAppTimeZone: vi.fn(() => "Asia/Shanghai"),
}));
vi.mock("@/lib/mastery", () => ({ getMasteryThreshold: vi.fn(async () => 50) }));

import { GET as GET_SOURCES } from "@/app/api/exams/sources/route";
import { POST as CREATE_EXAM } from "@/app/api/exams/route";
import { NO_ITEM_SOURCE } from "@/lib/exam/exam-types";
import { prisma } from "@/lib/prisma";

const getSources = (query: string) => GET_SOURCES(new Request(`http://localhost/api/exams/sources?${query}`));
const createExam = (body: object) =>
    new Request("http://localhost/api/exams", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
    });

describe("组卷按来源（source）筛选与可用来源查询（真实 SQLite）", () => {
    beforeAll(async () => {
        execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "db", "push", "--skip-generate"], {
            env: { ...process.env, DATABASE_URL: state.databaseUrl },
            stdio: "pipe",
        });

        await prisma.user.createMany({
            data: [
                { id: "u-owner", email: "exam-source@example.com", name: "Owner", password: "hash" },
                { id: "u-other", email: "other@example.com", name: "Other", password: "hash" },
            ],
        });

        await prisma.subject.createMany({
            data: [
                { id: "sub-own", name: "数学", userId: "u-owner", stage: "junior_high", subjectKey: "math" },
                { id: "sub-shared", name: "物理共享", userId: "u-other", stage: "junior_high", subjectKey: "physics" },
                { id: "sub-private", name: "他人私有", userId: "u-other", stage: "senior_high", subjectKey: "math" },
            ],
        });

        await prisma.notebookShare.create({
            data: { subjectId: "sub-shared", memberId: "u-owner", invitedById: "u-other", role: "read", status: "active" },
        });

        await prisma.errorItem.createMany({
            data: [
                { id: "e-mid-1", userId: "u-owner", subjectId: "sub-own", shortId: "MID001", seqNo: 1001, originalImageUrl: "x", questionText: "期中题1", questionType: "calculation", source: "期中试卷" },
                { id: "e-mid-2", userId: "u-owner", subjectId: "sub-own", shortId: "MID002", seqNo: 1002, originalImageUrl: "x", questionText: "期中题2", questionType: "solution", source: "期中试卷" },
                { id: "e-fin-1", userId: "u-owner", subjectId: "sub-own", shortId: "FIN001", seqNo: 1003, originalImageUrl: "x", questionText: "期末题1", questionType: "calculation", source: "期末考试" },
                { id: "e-null", userId: "u-owner", subjectId: "sub-own", shortId: "NUL001", seqNo: 1004, originalImageUrl: "x", questionText: "无来源1", questionType: "calculation", source: null },
                { id: "e-empty", userId: "u-owner", subjectId: "sub-own", shortId: "EMP001", seqNo: 1005, originalImageUrl: "x", questionText: "无来源2", questionType: "solution", source: "" },
                { id: "e-no-short", userId: "u-owner", subjectId: "sub-own", shortId: null, originalImageUrl: "x", questionText: "无短ID", source: "未入库草稿" },
                { id: "e-shared-1", userId: "u-other", subjectId: "sub-shared", shortId: "SHR001", seqNo: 2001, originalImageUrl: "x", questionText: "共享来源题", source: "共享月考" },
                { id: "e-priv-1", userId: "u-other", subjectId: "sub-private", shortId: "PRV001", seqNo: 2002, originalImageUrl: "x", questionText: "私有题", source: "不可见来源" },
            ],
        });

        await prisma.questionBank.create({
            data: { id: "bank-1", name: "初中数学真题库", stage: "junior_high", subjectKey: "math", source: "cn-math" },
        });
        await prisma.bankQuestion.createMany({
            data: [
                { id: "bq-1", bankId: "bank-1", externalId: "B1", stage: "junior_high", subjectKey: "math", grade: 7, text: "真题1", source: "2024海淀一模", questionType: "calculation" },
                { id: "bq-2", bankId: "bank-1", externalId: "B2", stage: "junior_high", subjectKey: "math", grade: 8, text: "真题2", source: "2024海淀一模", questionType: "solution" },
                { id: "bq-3", bankId: "bank-1", externalId: "B3", stage: "junior_high", subjectKey: "math", grade: 9, text: "真题3", source: null, questionType: "calculation" },
            ],
        });
    });

    beforeEach(() => {
        state.userEmail = "exam-source@example.com";
    });

    afterAll(async () => {
        await prisma.$disconnect();
        await rm(state.directory, { recursive: true, force: true });
    });

    describe("GET /api/exams/sources", () => {
        it("按题数倒序返回错题本可用来源，并将 null 与空字符串汇总为 unsetCount", async () => {
            const res = await getSources("subjectIds=sub-own&source=error-items");
            expect(res.status).toBe(200);
            const data = await res.json();
            expect(data).toEqual({
                items: [
                    { source: "期中试卷", count: 2 },
                    { source: "期末考试", count: 1 },
                ],
                unsetCount: 2,
            });
        });

        it("支持已共享错题本来源并隔离无权限的他人私有错题本", async () => {
            const res = await getSources("subjectIds=sub-own,sub-shared,sub-private");
            expect(res.status).toBe(200);
            const data = await res.json();
            expect(data.items).toEqual([
                { source: "期中试卷", count: 2 },
                { source: "共享月考", count: 1 },
                { source: "期末考试", count: 1 },
            ]);
            expect(data.unsetCount).toBe(2);
        });

        it("支持真题库（question-bank）按所选错题本学段学科查询可用来源", async () => {
            const res = await getSources("subjectIds=sub-own&source=question-bank");
            expect(res.status).toBe(200);
            const data = await res.json();
            expect(data).toEqual({
                items: [{ source: "2024海淀一模", count: 2 }],
                unsetCount: 1,
            });
        });

        it("未传 subjectIds 返回空列表，未知 source 返回 400", async () => {
            const emptyRes = await getSources("subjectIds=");
            expect(emptyRes.status).toBe(200);
            expect(await emptyRes.json()).toEqual({ items: [], unsetCount: 0 });

            const badRes = await getSources("subjectIds=sub-own&source=unknown");
            expect(badRes.status).toBe(400);
        });
    });

    describe("POST /api/exams itemSources 筛选", () => {
        it("按单个及多个来源精准选出原题", async () => {
            const singleRes = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                itemSources: ["期中试卷"],
            }));
            expect(singleRes.status).toBe(201);
            const singleBody = await singleRes.json();
            const singlePaper = await prisma.examPaper.findUnique({
                where: { id: singleBody.id },
                select: { questions: { select: { errorItemId: true } } },
            });
            expect(singlePaper?.questions.map((q) => q.errorItemId).sort()).toEqual(["e-mid-1", "e-mid-2"]);

            const multiRes = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own", "sub-shared"], scope: "all", count: 10, mode: "original",
                itemSources: ["期末考试", "共享月考"],
            }));
            expect(multiRes.status).toBe(201);
            const multiBody = await multiRes.json();
            const multiPaper = await prisma.examPaper.findUnique({
                where: { id: multiBody.id },
                select: { questions: { select: { errorItemId: true } } },
            });
            expect(multiPaper?.questions.map((q) => q.errorItemId).sort()).toEqual(["e-fin-1", "e-shared-1"]);
        });

        it("支持 __none__ 筛选未设置来源（含 null 与空字符串），并可与具体来源、题型组合", async () => {
            const noneRes = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                itemSources: [NO_ITEM_SOURCE],
            }));
            expect(noneRes.status).toBe(201);
            const noneBody = await noneRes.json();
            const nonePaper = await prisma.examPaper.findUnique({
                where: { id: noneBody.id },
                select: { questions: { select: { errorItemId: true } } },
            });
            expect(nonePaper?.questions.map((q) => q.errorItemId).sort()).toEqual(["e-empty", "e-null"]);

            const comboRes = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                itemSources: ["期中试卷", NO_ITEM_SOURCE],
                questionTypes: ["calculation"],
            }));
            expect(comboRes.status).toBe(201);
            const comboBody = await comboRes.json();
            const comboPaper = await prisma.examPaper.findUnique({
                where: { id: comboBody.id },
                select: { questions: { select: { errorItemId: true } } },
            });
            expect(comboPaper?.questions.map((q) => q.errorItemId).sort()).toEqual(["e-mid-1", "e-null"]);
        });

        it("真题库模式也支持按 itemSources 筛选", async () => {
            const res = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                source: "question-bank",
                itemSources: ["2024海淀一模"],
            }));
            expect(res.status).toBe(201);
            const body = await res.json();
            const paper = await prisma.examPaper.findUnique({
                where: { id: body.id },
                select: { questions: { select: { bankQuestionId: true } } },
            });
            expect(paper?.questions.map((q) => q.bankQuestionId).sort()).toEqual(["bq-1", "bq-2"]);
        });

        it("来源无匹配题目时返回 NO_SOURCE_ITEMS，指定题号模式忽略 itemSources", async () => {
            const emptyRes = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                itemSources: ["不存在的来源"],
            }));
            expect(emptyRes.status).toBe(400);
            expect((await emptyRes.json()).message).toBe("NO_SOURCE_ITEMS");

            const explicitRes = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                questionIds: ["#1003"],
                itemSources: ["不存在的来源"],
            }));
            expect(explicitRes.status).toBe(201);
            const explicitBody = await explicitRes.json();
            expect(explicitBody.questionCount).toBe(1);
        });

        it("真题库模式支持按年级 grades 过滤来源与组卷选题", async () => {
            const srcRes = await getSources("subjectIds=sub-own&source=question-bank&grades=7");
            expect(srcRes.status).toBe(200);
            expect(await srcRes.json()).toEqual({
                items: [{ source: "2024海淀一模", count: 1 }],
                unsetCount: 0,
            });

            const grade7Res = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                source: "question-bank",
                grades: [7],
            }));
            expect(grade7Res.status).toBe(201);
            const grade7Body = await grade7Res.json();
            const grade7Paper = await prisma.examPaper.findUnique({
                where: { id: grade7Body.id },
                select: { questions: { select: { bankQuestionId: true } } },
            });
            expect(grade7Paper?.questions.map((q) => q.bankQuestionId)).toEqual(["bq-1"]);

            const multiGradeRes = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                source: "question-bank",
                grades: [7, 9],
            }));
            expect(multiGradeRes.status).toBe(201);
            const multiGradeBody = await multiGradeRes.json();
            const multiGradePaper = await prisma.examPaper.findUnique({
                where: { id: multiGradeBody.id },
                select: { questions: { select: { bankQuestionId: true } } },
            });
            expect(multiGradePaper?.questions.map((q) => q.bankQuestionId).sort()).toEqual(["bq-1", "bq-3"]);

            const emptyGradeRes = await CREATE_EXAM(createExam({
                subjectIds: ["sub-own"], scope: "all", count: 10, mode: "original",
                source: "question-bank",
                grades: [1],
            }));
            expect(emptyGradeRes.status).toBe(400);
            expect((await emptyGradeRes.json()).message).toBe("NO_SOURCE_ITEMS");
        });
    });
});
