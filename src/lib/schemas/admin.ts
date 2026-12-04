import { z } from "zod";

/** PATCH /api/admin/users/[id] 的请求体：启用或禁用用户 */
export const adminUserUpdateSchema = z.object({
    isActive: z.boolean(),
});

/** POST /api/admin/users 的请求体：管理员集中创建孩子/学生账户（固定为普通用户） */
export const adminUserCreateSchema = z.object({
    email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+$/, "Invalid email format"),
    password: z.string().min(6).max(128),
    name: z.string().trim().min(1).max(100),
    educationStage: z.enum(["primary", "junior_high", "senior_high", "university"]).optional(),
    enrollmentYear: z.number().int().optional(),
});
