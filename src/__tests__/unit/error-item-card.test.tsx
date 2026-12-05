// @vitest-environment jsdom
/**
 * 错题卡片缩略配图占位：有配图显示缩略图，无配图显示等高占位，保证网格卡片尺寸一致。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorItemCard } from "@/components/error-list/error-item-card";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { QuestionNumberingProvider } from "@/contexts/QuestionNumberingContext";
import { TimeZoneProvider } from "@/contexts/TimeZoneContext";
import type { ErrorItemSummary } from "@/types/api";

vi.mock("@/lib/hooks/use-question-types", () => ({
    useQuestionTypes: () => ({ types: [] }),
}));

function makeItem(overrides: Partial<ErrorItemSummary> = {}): ErrorItemSummary {
    return {
        id: "item-1",
        shortId: "ABC123",
        seqNo: 1,
        questionText: "已知线段 AB 长 5 厘米，求中点位置。",
        mistakeStatus: "wrong",
        knowledgePoints: null,
        difficultyStars: 2,
        masteryStatus: "new",
        masteryProbability: null,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        hasFigure: false,
        questionType: null,
        tags: [{ name: "长度单位" }],
        ...overrides,
    };
}

let container: HTMLDivElement;
let root: Root;

function mount(item: ErrorItemSummary) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(
        <LanguageProvider>
            <TimeZoneProvider>
                <QuestionNumberingProvider>
                    <ErrorItemCard
                        item={item}
                        selectMode={false}
                        selected={false}
                        onToggleSelect={() => undefined}
                        selectedTag={null}
                        onTagClick={() => undefined}
                    />
                </QuestionNumberingProvider>
            </TimeZoneProvider>
        </LanguageProvider>,
    ));
}

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    vi.unstubAllGlobals();
});

describe("ErrorItemCard 卡片尺寸统一与无配图占位", () => {
    it("无配图时在固定高度区域显示「此题无配图」占位", () => {
        mount(makeItem({ hasFigure: false }));

        expect(container.querySelector("img")).toBeNull();
        expect(container.textContent).toContain("此题无配图");
        const placeholder = [...container.querySelectorAll("div")].find((el) => el.textContent === "此题无配图");
        expect(placeholder?.className).toContain("h-24");
    });

    it("有配图时显示固定高度的缩略图，加载失败时回退为「此题无配图」占位", () => {
        mount(makeItem({ hasFigure: true }));

        const img = container.querySelector("img");
        expect(img).not.toBeNull();
        expect(img?.className).toContain("h-24");
        expect(container.textContent).not.toContain("此题无配图");

        act(() => {
            img!.dispatchEvent(new Event("error"));
        });

        expect(container.querySelector("img")).toBeNull();
        expect(container.textContent).toContain("此题无配图");
    });
});
