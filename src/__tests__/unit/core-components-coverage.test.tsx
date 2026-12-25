// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExamStatusBadge, getExamDisplayStatus } from "@/components/exam/exam-status-badge";
import { ExamModeToggle } from "@/components/exam/exam-mode-toggle";
import { BatchProgress } from "@/components/error-list/batch-progress";
import { zh } from "@/lib/i18n/zh";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/contexts/LanguageContext", () => ({
    useLanguage: () => ({ t: zh, language: "zh" }),
}));

describe("核心试卷与错题列表交互组件覆盖率测试 (#383)", () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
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

    it("ExamStatusBadge 正确区分生成中、已完成与失败状态", () => {
        expect(getExamDisplayStatus("ready", 5, 5)).toBe("completed");
        expect(getExamDisplayStatus("partial", 3, 3)).toBe("completed");
        expect(getExamDisplayStatus("generating", 5, 5)).toBe("generating");
        expect(getExamDisplayStatus("failed", 0, 0)).toBe("failed");

        act(() => {
            root.render(<ExamStatusBadge status="ready" gradedCount={4} totalCount={4} />);
        });
        expect(container.textContent).toContain(zh.exam.status.completed);
    });

    it("ExamModeToggle 支持在举一反三与原题直出模式间切换并显示原题提示", () => {
        const onChange = vi.fn();
        act(() => {
            root.render(<ExamModeToggle value="generate" onChange={onChange} />);
        });
        const buttons = container.querySelectorAll("button");
        expect(buttons).toHaveLength(2);
        expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
        expect(container.textContent).not.toContain(zh.exam.originalHint);

        act(() => {
            buttons[1].click();
        });
        expect(onChange).toHaveBeenCalledWith("original");

        act(() => {
            root.render(<ExamModeToggle value="original" onChange={onChange} />);
        });
        expect(container.textContent).toContain(zh.exam.originalHint);
    });

    it("BatchProgress 渲染进度百分比、取消与失败重试按钮", () => {
        const onCancel = vi.fn();
        const onRetry = vi.fn();

        act(() => {
            root.render(
                <BatchProgress done={3} total={10} running={true} cancelled={false} failedCount={0} onCancel={onCancel} />,
            );
        });
        expect(container.textContent).toContain("30%");
        const cancelBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes(zh.notebook.batchCancel),
        );
        act(() => {
            cancelBtn!.click();
        });
        expect(onCancel).toHaveBeenCalledTimes(1);

        act(() => {
            root.render(
                <BatchProgress done={8} total={10} running={false} cancelled={true} failedCount={2} onRetry={onRetry} />,
            );
        });
        expect(container.textContent).toContain(zh.notebook.batchCancelled);
        const retryBtn = Array.from(container.querySelectorAll("button")).find((b) =>
            b.textContent?.includes(zh.notebook.batchRetry),
        );
        act(() => {
            retryBtn!.click();
        });
        expect(onRetry).toHaveBeenCalledTimes(1);
    });
});
