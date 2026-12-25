// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewSession } from "@/components/review/review-session";
import { zh } from "@/lib/i18n/zh";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { mockGet, mockPost, mockToastSuccess } = vi.hoisted(() => ({
    mockGet: vi.fn(),
    mockPost: vi.fn(),
    mockToastSuccess: vi.fn(),
}));

vi.mock("@/contexts/LanguageContext", () => ({
    useLanguage: () => ({ t: zh, language: "zh" }),
}));

vi.mock("@/lib/api-client", () => ({
    apiClient: {
        get: mockGet,
        post: mockPost,
    },
}));

vi.mock("@/lib/feedback", () => ({
    toast: {
        success: mockToastSuccess,
        error: vi.fn(),
    },
}));

vi.mock("@/components/markdown-renderer", () => ({
    MarkdownRenderer: ({ content }: { content: string }) => <div data-testid="md">{content}</div>,
}));

vi.mock("@/components/error-detail/image-viewer", () => ({
    ImageViewer: () => null,
}));

describe("ReviewSession 核心复习组件测试 (#383)", () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        mockGet.mockReset();
        mockPost.mockReset();
        mockToastSuccess.mockReset();
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => {
            root.unmount();
        });
        container.remove();
    });

    it("加载到期题目，展开答案后点击快捷错因标签并提交做错记录，完成后展示完成卡片", async () => {
        mockGet.mockResolvedValueOnce({
            items: [
                {
                    id: "item-1",
                    questionText: "求解方程 $x^2 - 4 = 0$",
                    answerText: "$x = \\pm 2$",
                    analysis: "移项开方即可",
                    hasOriginalImage: false,
                    hasFigure: false,
                    updatedAt: "2026-12-25T00:00:00.000Z",
                },
            ],
            total: 1,
            page: 1,
            pageSize: 20,
            totalPages: 1,
        });
        mockPost.mockResolvedValueOnce({ ok: true });

        const onClose = vi.fn();
        await act(async () => {
            root.render(<ReviewSession onClose={onClose} />);
        });
        await act(async () => {
            await Promise.resolve();
        });

        expect(container.textContent).toContain("求解方程");

        // 点击查看答案
        const revealBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes(zh.review.sessionReveal),
        );
        expect(revealBtn).toBeTruthy();
        await act(async () => {
            revealBtn!.click();
        });

        expect(container.textContent).toContain("$x = \\pm 2$");

        // 点击「做错了」进入错因填写
        const wrongBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes(zh.review.sessionWrong),
        );
        await act(async () => {
            wrongBtn!.click();
        });

        // 点击快捷错因标签
        const quickChip = container.querySelector<HTMLButtonElement>('[data-testid="quick-reason-chip"]');
        expect(quickChip).toBeTruthy();
        await act(async () => {
            quickChip!.click();
        });

        // 提交错因
        const saveWrongBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes(zh.review.sessionSaveWrong),
        );
        await act(async () => {
            saveWrongBtn!.click();
        });

        expect(mockPost).toHaveBeenCalledWith(
            "/api/practice/record",
            expect.objectContaining({
                errorItemId: "item-1",
                result: "wrong",
                source: "review",
                mistakeAnalysis: zh.review.quickReasons[0],
            }),
        );
        expect(container.textContent).toContain(zh.review.sessionCompleted);
    });

    it("加载失败时展示错误与重试按钮", async () => {
        mockGet.mockRejectedValueOnce(new Error("network"));

        await act(async () => {
            root.render(<ReviewSession onClose={vi.fn()} />);
        });
        await act(async () => {
            await Promise.resolve();
        });

        expect(container.textContent).toContain(zh.review.sessionLoadFailed);
        const retryBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes(zh.review.sessionRetry),
        );
        expect(retryBtn).toBeTruthy();
    });
});
