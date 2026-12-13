// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorListSelectionBar } from "@/components/error-list-selection-bar";
import { ErrorListToolbar } from "@/components/error-list/error-list-toolbar";
import { QuestionSummary } from "@/components/error-list/question-summary";
import { LanguageProvider, useLanguage } from "@/contexts/LanguageContext";
import type { ErrorListFilters } from "@/lib/error-list/error-list-filters";
import type { BatchRunnerState } from "@/lib/hooks/use-batch-runner";
import { translations } from "@/lib/translations";

const mocks = vi.hoisted(() => ({
    push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/components/question-similarity-dialog", () => ({
    QuestionSimilarityDialog: () => <button type="button" data-testid="mock-similarity">sim</button>,
}));
vi.mock("@/components/error-list/export-questions-dialog", () => ({
    ExportQuestionsDialog: () => null,
}));
vi.mock("@/components/error-list/move-to-notebook-dialog", () => ({
    MoveToNotebookDialog: () => null,
}));
vi.mock("@/components/error-list/batch-edit-dialog", () => ({
    BatchEditDialog: () => null,
}));
vi.mock("@/lib/print/print-preview-selection", () => ({
    savePrintSelection: () => "tok-123",
}));

const EMPTY_FILTERS: ErrorListFilters = {
    search: "",
    mastery: "all",
    timeRange: "all",
    tag: null,
    gradeSemester: "",
    chapter: "",
    paperLevel: "all",
    questionTypes: [],
};

const IDLE_BATCH: BatchRunnerState = {
    running: false,
    cancelled: false,
    total: 0,
    done: 0,
    failed: [],
};

function LangProbe() {
    const { language, setLanguage } = useLanguage();
    return (
        <div>
            <span data-testid="lang">{language}</span>
            <button type="button" data-testid="to-en" onClick={() => setLanguage("en")}>en</button>
            <button type="button" data-testid="to-zh" onClick={() => setLanguage("zh")}>zh</button>
        </div>
    );
}

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    document.documentElement.lang = "";
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("防自动翻译与手机端多选打印", () => {
    it("LanguageProvider 默认将 html lang 同步为 zh-CN，切换英文后同步为 en", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <LangProbe />
                </LanguageProvider>,
            );
        });
        await flush();

        expect(document.documentElement.lang).toBe("zh-CN");

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="to-en"]')!.click();
        });
        await flush();
        expect(document.documentElement.lang).toBe("en");

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="to-zh"]')!.click();
        });
        await flush();
        expect(document.documentElement.lang).toBe("zh-CN");
    });

    it("QuestionSummary 带有 translate=no 和 notranslate 标记防止英语题干被浏览器自动翻译", async () => {
        await act(async () => {
            root.render(<QuestionSummary text="The T-shirt is too small for me." maxLength={100} />);
        });

        const el = container.firstElementChild as HTMLElement;
        expect(el.getAttribute("translate")).toBe("no");
        expect(el.className).toContain("notranslate");
        expect(el.textContent).toContain("The T-shirt is too small for me.");
    });

    it("学生极简模式下工具栏仍保留「更多」菜单，可进入多选勾选部分题目打印", async () => {
        const onToggleSelectMode = vi.fn();
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ErrorListToolbar
                        search=""
                        onSearchChange={vi.fn()}
                        onSearchSubmit={vi.fn()}
                        mastery="all"
                        timeRange="all"
                        onMasteryChange={vi.fn()}
                        onTimeRangeChange={vi.fn()}
                        filters={EMPTY_FILTERS}
                        activeFilterCount={0}
                        desktopFiltersOpen={false}
                        onToggleDesktopFilters={vi.fn()}
                        onPrint={vi.fn()}
                        selectMode={false}
                        onToggleSelectMode={onToggleSelectMode}
                        simpleMode
                        onOpenMobileFilters={vi.fn()}
                        savedViews={[]}
                        onApplySavedView={vi.fn()}
                        onSaveSavedView={vi.fn()}
                        onDeleteSavedView={vi.fn()}
                        pageSize={20}
                        onPageSizeChange={vi.fn()}
                    />
                </LanguageProvider>,
            );
        });

        const moreBtn = container.querySelector<HTMLButtonElement>(`button[aria-label="${translations.zh.notebook.moreActions}"]`)!;
        expect(moreBtn).not.toBeNull();

        await act(async () => {
            moreBtn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
            moreBtn.click();
        });
        await flush();

        const selectItem = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
            item.textContent?.includes(translations.zh.notebook.selectMode),
        );
        expect(selectItem).toBeDefined();
        await act(async () => {
            selectItem!.click();
        });
        expect(onToggleSelectMode).toHaveBeenCalledTimes(1);
    });

    it("手机端多选操作栏直接展示「打印所选」按钮并在极简模式隐藏高级批量入口", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ErrorListSelectionBar
                        selectedIds={["item-1", "item-2"]}
                        deleting={false}
                        onCancel={vi.fn()}
                        canDelete
                        onDelete={vi.fn()}
                        onMoved={vi.fn()}
                        onEdited={vi.fn()}
                        onSelectAll={vi.fn()}
                        simpleMode
                        batchState={IDLE_BATCH}
                        onCancelBatch={vi.fn()}
                        onRetryBatch={vi.fn()}
                    />
                </LanguageProvider>,
            );
        });

        const mobilePrintBtn = container.querySelector<HTMLButtonElement>('[data-testid="mobile-print-selected"]')!;
        expect(mobilePrintBtn).not.toBeNull();
        expect(mobilePrintBtn.textContent).toContain(translations.zh.notebook.printSelected);
        expect(container.querySelector('[data-testid="mock-similarity"]')).toBeNull();

        await act(async () => {
            mobilePrintBtn.click();
        });
        expect(mocks.push).toHaveBeenCalledWith("/print-preview?selection=tok-123");
    });
});
