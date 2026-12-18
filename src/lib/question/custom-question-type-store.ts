import "server-only";

/**
 * 用户自定义题型的读写：分配稳定 key、维护名称唯一性，供 API、AI 提示词与备份导入使用。
 * 自定义题型按用户隔离；支持绑定学科（subjectKey 为 null 表示通用题型）；
 * 停用只影响新增下拉，历史题目的 key 仍可解析出名称。
 */

import { prisma } from "@/lib/prisma";
import { isNotebookSubject } from "@/lib/notebook-scope";
import {
    CUSTOM_QUESTION_TYPE_KEY_PATTERN,
    isCustomQuestionTypeKey,
    resolveCustomTypeSubjectKey,
} from "./custom-question-type";
import type { CustomQuestionTypeInfo } from "./custom-question-type";

/** 自定义题型输入：key 由服务端分配，调用方提供名称、适用学科与说明 */
export interface CustomQuestionTypeInput {
    nameZh: string;
    nameEn?: string | null;
    subjectKey?: string | null;
    instructions?: string | null;
    isActive?: boolean;
}

/** 自定义题型更新：key 创建后不变 */
export type CustomQuestionTypeUpdate = Partial<CustomQuestionTypeInput>;

/** 名称重复错误：调用方按 validationError 返回 */
export class CustomQuestionTypeNameConflictError extends Error {
    constructor(readonly name: string) {
        super(`Custom question type name already exists: ${name}`);
        this.name = "CustomQuestionTypeNameConflictError";
    }
}

/** 规范化适用学科 key：合法学科原样保留，空值或非法值存为 null（通用题型） */
export function normalizeCustomTypeSubjectKey(value: string | null | undefined): string | null {
    const trimmed = value?.trim();
    if (!trimmed) return null;
    return isNotebookSubject(trimmed) ? trimmed : null;
}

/** 全部自定义题型，按用户设置顺序返回；activeOnly 用于下拉与提示词 */
export async function listCustomQuestionTypes(userId: string, activeOnly = false): Promise<CustomQuestionTypeInfo[]> {
    const rows = await prisma.customQuestionType.findMany({
        where: { userId, ...(activeOnly ? { isActive: true } : {}) },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        select: { id: true, key: true, nameZh: true, nameEn: true, subjectKey: true, instructions: true, isActive: true },
    });
    return rows;
}

/** 仅启用的自定义题型：AI 提示词与新增下拉使用；传入 subject 时仅返回通用题型与匹配该学科的题型 */
export async function getActiveCustomQuestionTypes(
    userId: string,
    subject?: string | null,
): Promise<CustomQuestionTypeInfo[]> {
    const all = await listCustomQuestionTypes(userId, true);
    const targetSubject = resolveCustomTypeSubjectKey(subject);
    if (!targetSubject) return all;
    return all.filter((type) => !type.subjectKey || type.subjectKey === targetSubject);
}

/** 为当前用户分配下一个未使用的 key（custom_1、custom_2…），删除后不回收 */
async function nextCustomQuestionTypeKey(userId: string): Promise<string> {
    const existing = await prisma.customQuestionType.findMany({
        where: { userId },
        select: { key: true },
    });
    const used = new Set(existing.map((row) => row.key));
    for (let index = 1; index <= 999999; index += 1) {
        const key = `custom_${index}`;
        if (!used.has(key)) return key;
    }
    throw new Error("CUSTOM_QUESTION_TYPE_KEY_EXHAUSTED");
}

/** 校验自定义题型 key 合法，避免备份或外部数据写入异常值 */
export function normalizeCustomQuestionTypeKey(value: string | null | undefined): string | null {
    if (!value) return null;
    const key = value.trim();
    return isCustomQuestionTypeKey(key) ? key : null;
}

/** 同一用户内名称唯一：中文名或英文名与现有题型冲突时抛错 */
async function ensureNameUnique(userId: string, nameZh: string, nameEn: string | null, excludeId?: string): Promise<void> {
    const rows = await prisma.customQuestionType.findMany({
        where: { userId, ...(excludeId ? { id: { not: excludeId } } : {}) },
        select: { nameZh: true, nameEn: true },
    });
    const normalizedZh = nameZh.trim();
    const normalizedEn = nameEn?.trim() || null;
    const conflict = rows.some((row) =>
        row.nameZh.trim() === normalizedZh || (normalizedEn !== null && row.nameEn?.trim() === normalizedEn));
    if (conflict) throw new CustomQuestionTypeNameConflictError(normalizedZh);
}

/** 新建自定义题型，返回完整记录 */
export async function createCustomQuestionType(userId: string, input: CustomQuestionTypeInput) {
    const nameZh = input.nameZh.trim();
    const nameEn = input.nameEn?.trim() || null;
    await ensureNameUnique(userId, nameZh, nameEn);
    const key = await nextCustomQuestionTypeKey(userId);
    const maxOrder = await prisma.customQuestionType.aggregate({
        where: { userId },
        _max: { order: true },
    });
    return prisma.customQuestionType.create({
        data: {
            userId,
            key,
            nameZh,
            nameEn,
            subjectKey: normalizeCustomTypeSubjectKey(input.subjectKey),
            instructions: input.instructions?.trim() || null,
            isActive: input.isActive ?? true,
            order: (maxOrder._max.order ?? -1) + 1,
        },
    });
}

/** 更新当前用户的自定义题型；非本人记录返回 null */
export async function updateCustomQuestionType(userId: string, id: string, input: CustomQuestionTypeUpdate) {
    const existing = await prisma.customQuestionType.findUnique({ where: { id } });
    if (!existing || existing.userId !== userId) return null;

    const nameZh = input.nameZh?.trim() ?? existing.nameZh;
    const nameEn = input.nameEn !== undefined ? input.nameEn?.trim() || null : existing.nameEn;
    if (nameZh !== existing.nameZh || nameEn !== existing.nameEn) {
        await ensureNameUnique(userId, nameZh, nameEn, id);
    }

    return prisma.customQuestionType.update({
        where: { id },
        data: {
            ...(input.nameZh !== undefined ? { nameZh } : {}),
            ...(input.nameEn !== undefined ? { nameEn } : {}),
            ...(input.subjectKey !== undefined ? { subjectKey: normalizeCustomTypeSubjectKey(input.subjectKey) } : {}),
            ...(input.instructions !== undefined ? { instructions: input.instructions?.trim() || null } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
    });
}

/** 删除当前用户的自定义题型；历史错题的 key 保留，显示时回退原始 key */
export async function deleteCustomQuestionType(userId: string, id: string): Promise<boolean> {
    const existing = await prisma.customQuestionType.findUnique({ where: { id } });
    if (!existing || existing.userId !== userId) return false;
    await prisma.customQuestionType.delete({ where: { id } });
    return true;
}

/** 按 key 查找当前用户的自定义题型，用于备份导入去重 */
export async function findCustomQuestionTypeByKey(userId: string, key: string) {
    if (!CUSTOM_QUESTION_TYPE_KEY_PATTERN.test(key)) return null;
    return prisma.customQuestionType.findUnique({ where: { userId_key: { userId, key } } });
}
