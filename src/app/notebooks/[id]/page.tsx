"use client";

import { useSession } from "next-auth/react";
import { ErrorList } from "@/components/error-list";
import { useNotebookWorkspace } from "@/contexts/NotebookWorkspaceContext";

export default function NotebookDetailPage() {
    const { data: session } = useSession();
    const isAdmin = session?.user?.role === "admin";
    const { notebook, listVersion } = useNotebookWorkspace();

    const role = notebook.role ?? "owner";
    const isOwner = role === "owner";

    return (
        <ErrorList
            key={listVersion}
            subjectId={notebook.id}
            subjectName={notebook.name}
            tagSet={notebook.tagSet || "default"}
            readOnly={role === "read"}
            canDelete={isOwner || isAdmin}
        />
    );
}
