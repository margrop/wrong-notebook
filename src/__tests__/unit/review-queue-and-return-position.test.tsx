// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewQueueNav } from "@/components/review-queue-nav";
import { listPositionKey, readListPosition, writeListPosition } from "@/lib/error-list/list-position";
import type { ErrorListFilters } from "@/lib/error-list/error-list-filters";
import { findReturnAnchorElement, scrollToReturnTarget } from "@/lib/hooks/use-list-return-position";
import {
    readSimpleListPosition,
    simpleListPositionKey,
    updateSimpleListPositionItem,
    writeSimpleListPosition,
} from "@/lib/navigation/list-return-position";
import {
    getReviewQueuePosition,
    readReviewQueue,
    removeFromReviewQueue,
    syncQueuePositionAnchor,
    writeReviewQueue,
} from "@/lib/navigation/review-queue";
import { translations } from "@/lib/translations";

vi.mock("@/contexts/LanguageContext", () => ({
    useLanguage: () => ({ t: translations.zh, language: "zh" }),
}));

const sampleFilters: ErrorListFilters = {
    search: "",
    mastery: "all",
    timeRange: "all",
    tag: null,
    gradeSemester: "",
    chapter: "",
    paperLevel: "all",
    questionTypes: [],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
});

describe("simpleListPosition", () => {
    it("写入后能恢复滚动位置、锚点与筛选态，并可单独更新锚点", () => {
        const key = simpleListPositionKey("import-tasks");
        writeSimpleListPosition(sessionStorage, key, { scrollY: 320.4, itemId: "task-2", filter: "review" });
        expect(readSimpleListPosition(sessionStorage, key)).toEqual({
            scrollY: 320,
            itemId: "task-2",
            filter: "review",
        });

        updateSimpleListPositionItem(sessionStorage, key, "task-3");
        expect(readSimpleListPosition(sessionStorage, key)).toEqual({
            scrollY: 320,
            itemId: "task-3",
            filter: "review",
        });
    });

    it("非法数据返回 null", () => {
        const key = simpleListPositionKey("import-batch:b1");
        sessionStorage.setItem(key, JSON.stringify({ scrollY: -5 }));
        expect(readSimpleListPosition(sessionStorage, key)).toBeNull();
        sessionStorage.setItem(key, "bad-json");
        expect(readSimpleListPosition(sessionStorage, key)).toBeNull();
    });
});

describe("reviewQueue", () => {
    it("能写入、计算相邻题目，并在移除后推进到下一题且同步列表锚点", () => {
        const posKey = listPositionKey("math");
        writeListPosition(sessionStorage, posKey, { page: 2, scrollY: 600, filters: sampleFilters, itemId: "q2" });
        writeReviewQueue(sessionStorage, {
            kind: "error-item",
            returnHref: "/notebooks/math",
            positionKey: posKey,
            ids: ["q1", "q2", "q3"],
        });

        const queue = readReviewQueue(sessionStorage, "error-item");
        expect(getReviewQueuePosition(queue, "q2")).toEqual({
            index: 1,
            total: 3,
            prevId: "q1",
            nextId: "q3",
            returnHref: "/notebooks/math",
            positionKey: posKey,
        });
        expect(getReviewQueuePosition(queue, "not-in-list")).toBeNull();

        const removed = removeFromReviewQueue(sessionStorage, "error-item", "q2");
        expect(removed).toEqual({ nextId: "q3", returnHref: "/notebooks/math" });
        expect(readListPosition(sessionStorage, posKey)?.itemId).toBe("q3");
        expect(readReviewQueue(sessionStorage, "error-item")?.ids).toEqual(["q1", "q3"]);
    });

    it("拒绝外部 URL 作为返回路径", () => {
        writeReviewQueue(sessionStorage, {
            kind: "error-item",
            returnHref: "https://evil.example/phish",
            ids: ["q1"],
        });
        expect(readReviewQueue(sessionStorage, "error-item")).toBeNull();
    });

    it("syncQueuePositionAnchor 同时支持错题列表键与通用列表键", () => {
        const simpleKey = simpleListPositionKey("import-batch:b1");
        writeSimpleListPosition(sessionStorage, simpleKey, { scrollY: 120, itemId: "t1" });
        syncQueuePositionAnchor(sessionStorage, simpleKey, "t2");
        expect(readSimpleListPosition(sessionStorage, simpleKey)?.itemId).toBe("t2");
    });
});

describe("scrollToReturnTarget", () => {
    it("找到锚点元素时优先调用 scrollIntoView，不再回退 window.scrollTo", () => {
        const el = document.createElement("div");
        el.dataset.returnItemId = "item-42";
        const scrollIntoView = vi.fn();
        el.scrollIntoView = scrollIntoView;
        document.body.appendChild(el);
        const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});

        expect(findReturnAnchorElement("item-42")).toBe(el);
        expect(scrollToReturnTarget({ itemId: "item-42", scrollY: 900 })).toBe(true);
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(scrollTo).not.toHaveBeenCalled();
    });

    it("找不到锚点元素时降级使用 scrollY", () => {
        const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
        expect(scrollToReturnTarget({ itemId: "deleted-item", scrollY: 720 })).toBe(false);
        expect(scrollTo).toHaveBeenCalledWith(0, 720);
    });
});

describe("ReviewQueueNav", () => {
    it("展示当前序号、按钮状态并响应点击与 Alt+方向键", async () => {
        const onNavigate = vi.fn();
        await act(async () => {
            root.render(
                <div>
                    <input aria-label="editor-input" />
                    <ReviewQueueNav
                        position={{
                            index: 1,
                            total: 3,
                            prevId: "q1",
                            nextId: "q3",
                            returnHref: "/notebooks/math",
                        }}
                        onNavigate={onNavigate}
                    />
                </div>,
            );
        });

        expect(container.textContent).toContain("2 / 3");
        const prevButton = container.querySelector<HTMLButtonElement>('button[aria-label="上一题"]');
        const nextButton = container.querySelector<HTMLButtonElement>('button[aria-label="下一题"]');
        expect(prevButton).not.toBeNull();
        expect(nextButton).not.toBeNull();

        await act(async () => {
            prevButton?.click();
        });
        expect(onNavigate).toHaveBeenLastCalledWith("q1");

        await act(async () => {
            nextButton?.click();
        });
        expect(onNavigate).toHaveBeenLastCalledWith("q3");

        await act(async () => {
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, bubbles: true }));
        });
        expect(onNavigate).toHaveBeenCalledTimes(3);

        // 输入框内按快捷键不误触发切题
        const input = container.querySelector<HTMLInputElement>('input[aria-label="editor-input"]');
        await act(async () => {
            input?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true }));
        });
        expect(onNavigate).toHaveBeenCalledTimes(3);
    });
});
