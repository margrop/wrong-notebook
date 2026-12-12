"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ErrorListView } from "@/components/error-list/error-list-view";
import { useLanguage } from "@/contexts/LanguageContext";
import { useErrorListBatch } from "@/lib/hooks/use-error-list-batch";
import { useErrorListFilters } from "@/lib/hooks/use-error-list-filters";
import { useErrorListPosition } from "@/lib/hooks/use-error-list-position";
import { useStudentSimpleMode } from "@/lib/hooks/use-student-simple-mode";
import { toast } from "@/lib/feedback";
import { locateByShortId } from "@/lib/short-id/short-id-client";
import { isShortId } from "@/lib/short-id/short-id-format";
import { parseSeqNoQuery } from "@/lib/seq-no/seq-no-format";
import type { MasteryStatus } from "@/lib/mastery-status";

interface ErrorListContentProps {
    subjectId?: string;
    subjectName?: string;
    tagSet?: string;
    /** 只读共享错题本：隐藏多选与批量操作入口 */
    readOnly?: boolean;
    /** 仅所有者或管理员可批量删除 */
    canDelete?: boolean;
    /** 首次进入时的初始筛选（由外层从 URL 解析后传入），之后改筛选不回写 */
    initialMastery?: MasteryStatus;
    initialTag?: string;
}

export function ErrorListContent({ subjectId, subjectName, tagSet = 'default', readOnly = false, canDelete = true, initialMastery, initialTag }: ErrorListContentProps) {
    const { t } = useLanguage();
    const { isSimpleMode } = useStudentSimpleMode();
    const router = useRouter();
    const pathname = usePathname() || (subjectId ? `/notebooks/${subjectId}` : "/notebooks");

    // 筛选 Hook 先于分页 Hook 创建，重置页码经 ref 指向分页 Hook 的 setPage
    const resetPageRef = useRef<() => void>(() => {});
    const resetPage = useCallback(() => resetPageRef.current(), []);
    const filters = useErrorListFilters({ subjectId, initialMastery, initialTag, resetPage });
    const position = useErrorListPosition({
        subjectId,
        initialMastery,
        initialTag,
        filters: filters.filters,
        applyFilters: filters.applyFilters,
        pathname,
    });
    useEffect(() => {
        resetPageRef.current = position.resetPage;
    }, [position.resetPage]);
    const batch = useErrorListBatch({ filters: filters.filters, fetchItems: position.fetchItems });

    /** 输入完整短 ID 或流水号后回车，直接打开对应题目 */
    const submitSearch = async (value: string) => {
        if (!value) return;
        const seqNo = parseSeqNoQuery(value);
        if (!isShortId(value) && seqNo === null) return;
        const id = await locateByShortId(seqNo !== null ? String(seqNo) : value);
        if (id) router.push(`/error-items/${id}`);
        else toast.info(t.shortId.notFound);
    };

    return (
        <ErrorListView
            filters={filters}
            position={position}
            batch={batch}
            subjectName={subjectName}
            tagSet={tagSet}
            readOnly={readOnly}
            canDelete={canDelete}
            simpleMode={isSimpleMode}
            onSearchSubmit={submitSearch}
            onPrint={(params) => router.push(`/print-preview?${params.toString()}`)}
        />
    );
}
