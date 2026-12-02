"use client";

/**
 * 读取当前用户的自定义题型：题型下拉、筛选与试卷分组共用。
 * 停用的题型仍返回，由调用方按 isActive 过滤，历史题目仍可显示名称。
 */

import { useCallback, useEffect, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import type { CustomQuestionTypeInfo } from "@/lib/question/custom-question-type";

export function useQuestionTypes(): {
    types: CustomQuestionTypeInfo[];
    loading: boolean;
    refresh: () => Promise<void>;
} {
    const [types, setTypes] = useState<CustomQuestionTypeInfo[]>([]);
    const [loading, setLoading] = useState(true);

    const refresh = useCallback(async () => {
        setLoading(true);
        try {
            const loaded = await apiClient.get<CustomQuestionTypeInfo[]>("/api/question-types");
            // 测试桩或异常响应可能不是数组，回退空列表避免下拉崩溃
            setTypes(Array.isArray(loaded) ? loaded : []);
        } catch (error) {
            frontendLogger.error('[useQuestionTypes]', 'Failed to load custom question types', { error });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：首次进入组件时加载用户题型
        void refresh();
    }, [refresh]);

    return { types, loading, refresh };
}
