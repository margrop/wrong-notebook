// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    sessionRole: "user" as "user" | "admin",
}));

vi.mock("next-auth/react", () => ({
    useSession: () => ({
        status: "authenticated",
        data: { user: { id: "u1", name: "Student", email: "student@example.test", role: mocks.sessionRole } },
    }),
}));

import {
    STUDENT_ADVANCED_TOOLS_STORAGE_KEY,
    useStudentSimpleMode,
} from "@/lib/hooks/use-student-simple-mode";

function Probe() {
    const { isStudent, advancedToolsEnabled, isSimpleMode, setAdvancedToolsEnabled } = useStudentSimpleMode();
    return (
        <div>
            <span data-testid="is-student">{String(isStudent)}</span>
            <span data-testid="advanced">{String(advancedToolsEnabled)}</span>
            <span data-testid="simple">{String(isSimpleMode)}</span>
            <button data-testid="enable" onClick={() => setAdvancedToolsEnabled(true)}>enable</button>
            <button data-testid="disable" onClick={() => setAdvancedToolsEnabled(false)}>disable</button>
        </div>
    );
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.sessionRole = "user";
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("useStudentSimpleMode", () => {
    it("学生账号默认开启极简模式，手动开启高级工具后退出极简模式并持久化", async () => {
        await act(async () => {
            root.render(<Probe />);
        });

        expect(container.querySelector('[data-testid="is-student"]')?.textContent).toBe("true");
        expect(container.querySelector('[data-testid="advanced"]')?.textContent).toBe("false");
        expect(container.querySelector('[data-testid="simple"]')?.textContent).toBe("true");

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="enable"]')?.click();
        });

        expect(localStorage.getItem(STUDENT_ADVANCED_TOOLS_STORAGE_KEY)).toBe("true");
        expect(container.querySelector('[data-testid="advanced"]')?.textContent).toBe("true");
        expect(container.querySelector('[data-testid="simple"]')?.textContent).toBe("false");

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="disable"]')?.click();
        });

        expect(localStorage.getItem(STUDENT_ADVANCED_TOOLS_STORAGE_KEY)).toBe("false");
        expect(container.querySelector('[data-testid="simple"]')?.textContent).toBe("true");
    });

    it("管理员账号始终不启用学生极简模式", async () => {
        mocks.sessionRole = "admin";
        await act(async () => {
            root.render(<Probe />);
        });

        expect(container.querySelector('[data-testid="is-student"]')?.textContent).toBe("false");
        expect(container.querySelector('[data-testid="simple"]')?.textContent).toBe("false");
    });
});
