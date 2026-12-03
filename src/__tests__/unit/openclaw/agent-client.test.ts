// @vitest-environment node
/**
 * Openclaw 智能体客户端：URL 尾斜杠规范化，以及响应体读取阶段的超时保护。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { callOpenclawAgent } from "@/lib/openclaw/agent-client";

const originalUrl = process.env.OPENCLAW_API_URL;

afterEach(() => {
    vi.unstubAllGlobals();
    if (originalUrl === undefined) delete process.env.OPENCLAW_API_URL;
    else process.env.OPENCLAW_API_URL = originalUrl;
});

describe("callOpenclawAgent", () => {
    it("去掉 OPENCLAW_API_URL 末尾斜杠后再拼接识别接口", async () => {
        process.env.OPENCLAW_API_URL = "http://agent.local/";
        const fetchMock = vi.fn(async () => ({
            ok: true,
            status: 200,
            json: async () => ({ success: true }),
        }) as unknown as Response);
        vi.stubGlobal("fetch", fetchMock);

        await expect(callOpenclawAgent("base64", "image/png", 1000)).resolves.toEqual({ success: true });
        expect(fetchMock).toHaveBeenCalledWith("http://agent.local/api/recognize", expect.anything());
    });

    it("响应头已返回但响应体卡死时按 timeout 中止", async () => {
        const fetchMock = vi.fn((_url: string, init?: RequestInit) => Promise.resolve({
            ok: true,
            status: 200,
            json: () => {
                const { promise, reject } = Promise.withResolvers<unknown>();
                init?.signal?.addEventListener("abort", () => {
                    const error = new Error("aborted");
                    error.name = "AbortError";
                    reject(error);
                });
                return promise;
            },
        }) as unknown as Response);
        vi.stubGlobal("fetch", fetchMock);

        await expect(callOpenclawAgent("base64", "image/png", 20)).resolves.toMatchObject({
            success: false,
            error: "识别服务超时",
        });
    });
});
