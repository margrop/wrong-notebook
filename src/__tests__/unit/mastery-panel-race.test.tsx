// @vitest-environment jsdom
/**
 * 掌握面板随详情页切题保持挂载：上一题的晚到记录不能覆盖当前题的掌握状态。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MasteryPanel } from "@/components/mastery-panel";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { PracticeHistoryResponse } from "@/types/api";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    confirmDialog: vi.fn(),
}));
vi.mock("@/contexts/TimeZoneContext", () => ({ useTimeZone: () => ({ timeZone: "Asia/Shanghai" }) }));

interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
    const { promise, resolve } = Promise.withResolvers<T>();
    return { promise, resolve };
}

function response(status: PracticeHistoryResponse["masteryStatus"]): PracticeHistoryResponse {
    return {
        masteryLevel: status === "mastered" ? 2 : 0,
        masteryStatus: status,
        masteryProbability: status === "mastered" ? 0.8 : null,
        masteryReason: null,
        masterySource: null,
        masteryEvaluatedAt: "2026-12-01T00:00:00.000Z",
        masteryThreshold: 50,
        records: [],
    };
}

const pending = new Map<string, Deferred<PracticeHistoryResponse>>();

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
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    pending.clear();
    mocks.get.mockImplementation((url: string) => {
        const id = url.slice("/api/error-items/".length, url.indexOf("/practice-records"));
        const item = deferred<PracticeHistoryResponse>();
        pending.set(id, item);
        return item.promise;
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("掌握面板切题竞态", () => {
    it("上一题晚到的记录不覆盖当前题的掌握状态", async () => {
        const onChange = vi.fn();
        await act(async () => root.render(
            <LanguageProvider>
                <MasteryPanel errorItemId="e1" onMasteryStatusChange={onChange} />
            </LanguageProvider>,
        ));

        await act(async () => root.render(
            <LanguageProvider>
                <MasteryPanel errorItemId="e2" onMasteryStatusChange={onChange} />
            </LanguageProvider>,
        ));

        pending.get("e2")!.resolve(response("mastered"));
        await flush();
        expect(onChange).toHaveBeenCalledWith("mastered");

        onChange.mockClear();
        pending.get("e1")!.resolve(response("new"));
        await flush();
        expect(onChange).not.toHaveBeenCalled();
    });
});
