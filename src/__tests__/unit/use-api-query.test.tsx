// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearApiQueryCache, invalidateApiQuery, useApiQuery } from "@/lib/hooks/use-api-query";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { mockGet } = vi.hoisted(() => ({
    mockGet: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
    apiClient: {
        get: mockGet,
    },
}));

describe("useApiQuery 客户端服务端状态层 (#384)", () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        clearApiQueryCache();
        mockGet.mockReset();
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

    it("缓存新鲜数据并去重同一 key 的并发请求", async () => {
        mockGet.mockResolvedValue({ count: 42 });

        function Probe() {
            const a = useApiQuery<{ count: number }>("/api/stats", { staleTime: 10000 });
            const b = useApiQuery<{ count: number }>("/api/stats", { staleTime: 10000 });
            return (
                <div>
                    <span data-testid="a">{a.data?.count ?? "loading"}</span>
                    <span data-testid="b">{b.data?.count ?? "loading"}</span>
                </div>
            );
        }

        await act(async () => {
            root.render(<Probe />);
        });
        await act(async () => {
            await Promise.resolve();
        });

        expect(mockGet).toHaveBeenCalledTimes(1);
        expect(mockGet).toHaveBeenCalledWith("/api/stats", expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(container.querySelector('[data-testid="a"]')?.textContent).toBe("42");
        expect(container.querySelector('[data-testid="b"]')?.textContent).toBe("42");
    });

    it("支持乐观 mutate 与按前缀 invalidateApiQuery", async () => {
        mockGet.mockResolvedValueOnce({ name: "v1" }).mockResolvedValueOnce({ name: "v2" });

        let latestMutate: ((u?: { name: string }) => Promise<unknown>) | null = null;
        let latestRefetch: (() => Promise<unknown>) | null = null;

        function Probe() {
            const { data, mutate, refetch } = useApiQuery<{ name: string }>("/api/exams/1", { staleTime: 60000 });
            latestMutate = mutate;
            latestRefetch = refetch;
            return <span data-testid="name">{data?.name ?? "loading"}</span>;
        }

        await act(async () => {
            root.render(<Probe />);
        });
        await act(async () => {
            await Promise.resolve();
        });
        expect(container.querySelector('[data-testid="name"]')?.textContent).toBe("v1");

        await act(async () => {
            await latestMutate?.({ name: "optimistic" });
        });
        expect(container.querySelector('[data-testid="name"]')?.textContent).toBe("optimistic");

        act(() => { invalidateApiQuery("/api/exams/"); });
        await act(async () => {
            await latestRefetch?.();
        });
        expect(container.querySelector('[data-testid="name"]')?.textContent).toBe("v2");
    });

    it("组件卸载时通过 AbortSignal 取消未完成请求，防止旧响应覆盖", async () => {
        let capturedSignal: AbortSignal | undefined;
        mockGet.mockImplementation((_url: string, opts?: { signal?: AbortSignal }) => {
            capturedSignal = opts?.signal;
            return new Promise(() => {
                // never resolves
            });
        });

        function Probe() {
            useApiQuery("/api/slow");
            return null;
        }

        await act(async () => {
            root.render(<Probe />);
        });
        expect(capturedSignal?.aborted).toBe(false);

        act(() => {
            root.unmount();
        });
        expect(capturedSignal?.aborted).toBe(true);
    });
});
