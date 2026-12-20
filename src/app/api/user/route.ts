import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { z } from "zod";
import { compare, hash } from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { notFound, badRequest, forbidden, conflict, validationError, internalError } from "@/lib/api-errors";
import { notifyAiAccountUsersDeleted } from "@/lib/ai/account-provider";
import { cleanupOrphanMediaRefs, collectUserMediaRefs } from "@/lib/media/lifecycle";
import { createLogger } from "@/lib/logger";
import { isDefaultAdminPassword, DEFAULT_ADMIN_PASSWORD } from "@/lib/default-admin";
import { syncMasteryLevels } from "@/lib/mastery";
import { MAX_MASTERY_THRESHOLD, MIN_MASTERY_THRESHOLD } from "@/lib/mastery-status";
import { THEME_PREFERENCES } from "@/lib/theme";
import { GRADE_RECOGNITION_MODES } from "@/lib/question/question-grade";
import { GRADE_SEMESTERS } from "@/lib/grade-options";
import { MOBILE_NAV_FOURTH_OPTIONS } from "@/lib/mobile-nav";
import { loginAccountLimiter } from "@/lib/rate-limit";

const logger = createLogger('api:user');

const userUpdateSchema = z.object({
    name: z.string().max(100).optional(),
    email: z.string().trim().toLowerCase().max(254).optional(),
    password: z.string().max(128).optional(),
    /** 修改密码时必须提供并校验当前密码；管理员首次修改默认密码除外 */
    currentPassword: z.string().optional(),
    educationStage: z.preprocess((val) => (val === '' ? undefined : val), z.enum(["primary", "junior_high", "senior_high", "university"]).optional()),
    enrollmentYear: z.number().optional().nullable(),
    gradeRecognitionMode: z.enum(GRADE_RECOGNITION_MODES).optional(),
    fixedGradeSemester: z.enum(GRADE_SEMESTERS).nullable().optional(),
    confirmBeforeImport: z.boolean().optional(),
    enableGeogebra: z.boolean().optional(),
    enableSvgAnimation: z.boolean().optional(),
    themePreference: z.enum(THEME_PREFERENCES).optional(),
    mobileNavFourth: z.enum(MOBILE_NAV_FOURTH_OPTIONS).optional(),
    adminOwnNotebookEnabled: z.boolean().optional(),
    questionDuplicateThreshold: z.number().min(1).max(100).multipleOf(0.01).optional(),
    masteryThreshold: z.number().int().min(MIN_MASTERY_THRESHOLD).max(MAX_MASTERY_THRESHOLD).optional(),
});

/**
 * GET /api/user
 * 获取当前用户资料；账号停用或不存在时返回 401，view-as 模式下返回目标账号资料
 */
export const GET = withUser(async (_req: Request, { user, session }: AuthenticatedContext) => {
    try {
        const profile = await prisma.user.findUnique({
            where: { id: user.id },
            select: {
                name: true,
                email: true,
                educationStage: true,
                enrollmentYear: true,
                gradeRecognitionMode: true,
                fixedGradeSemester: true,
                confirmBeforeImport: true,
                enableGeogebra: true,
                enableSvgAnimation: true,
                themePreference: true,
                mobileNavFourth: true,
                adminOwnNotebookEnabled: user.role === 'admin' && user.id === session.user.id,
                questionDuplicateThreshold: true,
                masteryThreshold: true,
                aiDataConsentAt: true,
                // Do not return password
            }
        });

        if (!profile) {
            return notFound("User not found");
        }

        logger.debug({ user: profile }, 'Returning user profile');

        return NextResponse.json(profile);
    } catch (error) {
        logger.error({ error }, 'Failed to fetch user profile');
        return internalError("Failed to fetch user profile");
    }
});

async function handlePatch(req: Request, { session, user }: AuthenticatedContext) {
    try {
        const body = await req.json();
        const { name, email, password, currentPassword, educationStage, enrollmentYear, gradeRecognitionMode, fixedGradeSemester, confirmBeforeImport, enableGeogebra, enableSvgAnimation, themePreference, mobileNavFourth, adminOwnNotebookEnabled, questionDuplicateThreshold, masteryThreshold } = userUpdateSchema.parse(body);

        // 管理员以他人身份查看（view-as）时，普通偏好可按目标账号更新，但账号凭据不能误改
        const emailChanged = Boolean(email && email.trim() && email.trim() !== user.email);
        if (session.user.id !== user.id && (emailChanged || (password && password.length > 0))) {
            return forbidden("Cannot modify credentials while viewing another account");
        }

        const updateData: Prisma.UserUpdateInput = {};
        const ownAdminProfile = user.role === 'admin' && user.id === session.user.id;
        if (adminOwnNotebookEnabled !== undefined) {
            if (!ownAdminProfile) return forbidden("Only administrators can change their own notebook navigation");
            updateData.adminOwnNotebookEnabled = adminOwnNotebookEnabled;
        }
        if (gradeRecognitionMode !== undefined) updateData.gradeRecognitionMode = gradeRecognitionMode;
        if (fixedGradeSemester !== undefined) updateData.fixedGradeSemester = fixedGradeSemester;

        // 只有非空字符串才会触发更新
        if (name && name.trim()) updateData.name = name.trim();
        if (educationStage && educationStage.trim()) updateData.educationStage = educationStage.trim();
        if (typeof enrollmentYear === 'number' && !isNaN(enrollmentYear)) {
            updateData.enrollmentYear = enrollmentYear;
        }
        if (typeof confirmBeforeImport === 'boolean') {
            updateData.confirmBeforeImport = confirmBeforeImport;
        }
        if (typeof enableGeogebra === 'boolean') {
            updateData.enableGeogebra = enableGeogebra;
        }
        if (typeof enableSvgAnimation === 'boolean') {
            updateData.enableSvgAnimation = enableSvgAnimation;
        }
        if (themePreference) {
            updateData.themePreference = themePreference;
        }
        if (mobileNavFourth) {
            updateData.mobileNavFourth = mobileNavFourth;
        }
        if (typeof questionDuplicateThreshold === 'number') {
            updateData.questionDuplicateThreshold = questionDuplicateThreshold;
        }
        if (typeof masteryThreshold === 'number') {
            updateData.masteryThreshold = masteryThreshold;
        }

        // 验证邮箱格式（如果提供了邮箱）
        // 支持标准邮箱和本地邮箱（如 admin@localhost）
        if (email && email.trim()) {
            const emailRegex = /^[^\s@]+@[^\s@]+$/;
            if (!emailRegex.test(email.trim())) {
                return badRequest("Invalid email format");
            }
            updateData.email = email.trim();
        }

        // 验证密码长度（如果提供了密码）
        if (password && password.length > 0) {
            if (password.length < 6) {
                return badRequest("Password must be at least 6 characters");
            }
            if (isDefaultAdminPassword(session.user.role, password)) {
                return badRequest("New password must not be the default password");
            }
            // 管理员仍使用安装时的默认密码时，允许首次改密不校验旧密码
            const stillUsingDefaultAdminPassword = session.user.role === 'admin'
                && user.role === 'admin'
                && await compare(DEFAULT_ADMIN_PASSWORD, user.password);
            if (!stillUsingDefaultAdminPassword) {
                if (!currentPassword) {
                    return badRequest("Current password is required");
                }
                if (!(await compare(currentPassword, user.password))) {
                    return badRequest("Incorrect current password");
                }
            }
            updateData.password = await hash(password, 10);
        }

        const updatedUser = await runSerializedTransaction(async (tx) => {
            const updated = await tx.user.update({
                where: { id: user.id },
                data: updateData,
                select: {
                    id: true,
                    name: true,
                    email: true,
                    educationStage: true,
                    enrollmentYear: true,
                    gradeRecognitionMode: true,
                    fixedGradeSemester: true,
                    confirmBeforeImport: true,
                    enableGeogebra: true,
                    enableSvgAnimation: true,
                    themePreference: true,
                    mobileNavFourth: true,
                    adminOwnNotebookEnabled: ownAdminProfile,
                    questionDuplicateThreshold: true,
                    masteryThreshold: true,
                }
            });
            // 阈值变化后同步已存的 masteryLevel，与按阈值推导的复习状态保持一致
            if (typeof masteryThreshold === 'number') {
                await syncMasteryLevels(tx, updated.id, masteryThreshold);
            }
            return updated;
        });

        if (password && password.length > 0) {
            // 改密成功后立即解除该账号的登录失败锁定，避免旧密码试错阻塞新密码登录
            const newAccountKey = updatedUser.email.trim().toLowerCase();
            const oldAccountKey = user.email.trim().toLowerCase();
            loginAccountLimiter.reset(newAccountKey);
            if (oldAccountKey !== newAccountKey) {
                loginAccountLimiter.reset(oldAccountKey);
            }
        }

        const { id: _id, ...profile } = updatedUser;
        return NextResponse.json(profile);
    } catch (error) {
        logger.error({ error }, 'Failed to update user profile');
        if (error instanceof z.ZodError) {
            return validationError("Invalid input", error.issues);
        }
        // 并发或改邮箱撞上唯一约束时返回 409，而不是 500
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
            return conflict("Email already exists");
        }
        return internalError("Failed to update user profile");
    }
}

export const PATCH = withUser(handlePatch);

const deleteAccountSchema = z.object({
    password: z.string().min(1),
    /** 二次确认：输入本人邮箱或用户名，防止误触 */
    confirmEmail: z.string().trim().min(1).max(254),
});

/**
 * DELETE /api/user
 * 管理员注销自己的账号：校验账号名二次确认与密码后删除用户，名下数据由数据库级联删除。
 * 学生账号不能自助注销，由管理员在用户管理中删除。
 */
async function handleDelete(req: Request, { user, session }: AuthenticatedContext) {
    if (session.user.id !== user.id) {
        return forbidden("Cannot delete another account while viewing as it");
    }
    if (user.role !== 'admin') {
        return forbidden("Student accounts cannot self-delete");
    }

    const parsed = deleteAccountSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
        return validationError("Invalid input", parsed.error.issues);
    }

    const confirmation = parsed.data.confirmEmail.toLowerCase();
    const matchesAccount = confirmation === user.email.toLowerCase()
        || (user.name ? confirmation === user.name.toLowerCase() : false);
    if (!matchesAccount) {
        return badRequest("Account confirmation does not match");
    }

    if (!(await compare(parsed.data.password, user.password))) {
        return badRequest("Incorrect password");
    }

    const userMediaRefs = await collectUserMediaRefs(user.id).catch(() => [] as string[]);
    await prisma.user.delete({ where: { id: user.id } });
    await cleanupOrphanMediaRefs(userMediaRefs);
    logger.info({ userId: user.id }, 'User deleted own account');
    await notifyAiAccountUsersDeleted([user.id]);

    return NextResponse.json({ success: true });
}

export const DELETE = withUser(handleDelete);
