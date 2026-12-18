"use client";

import { createContext, useContext } from "react";
import type { Notebook } from "@/types/api";

export interface NotebookWorkspaceContextValue {
    notebook: Notebook;
    listVersion: number;
    refreshNotebook: () => Promise<void>;
}

const NotebookWorkspaceContext = createContext<NotebookWorkspaceContextValue | null>(null);

export function NotebookWorkspaceProvider({
    value,
    children,
}: {
    value: NotebookWorkspaceContextValue;
    children: React.ReactNode;
}) {
    return (
        <NotebookWorkspaceContext.Provider value={value}>
            {children}
        </NotebookWorkspaceContext.Provider>
    );
}

export function useNotebookWorkspace(): NotebookWorkspaceContextValue {
    const ctx = useContext(NotebookWorkspaceContext);
    if (!ctx) {
        throw new Error("useNotebookWorkspace must be used within NotebookWorkspaceProvider");
    }
    return ctx;
}
