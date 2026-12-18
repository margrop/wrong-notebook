"use client";

import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

interface MobileHeaderContextValue {
    slot: HTMLDivElement | null;
    setSlot: (node: HTMLDivElement | null) => void;
}

const MobileHeaderContext = createContext<MobileHeaderContextValue>({
    slot: null,
    setSlot: () => undefined,
});

/** 为手机端顶部导航栏提供 Portal 挂载容器，避免页面标题与操作按钮占用正文垂直空间 */
export function MobileHeaderProvider({ children }: { children: ReactNode }) {
    const [slot, setSlot] = useState<HTMLDivElement | null>(null);
    const value = useMemo(() => ({ slot, setSlot }), [slot]);
    return (
        <MobileHeaderContext.Provider value={value}>
            {children}
        </MobileHeaderContext.Provider>
    );
}

export function useMobileHeaderSlot(): MobileHeaderContextValue {
    return useContext(MobileHeaderContext);
}
